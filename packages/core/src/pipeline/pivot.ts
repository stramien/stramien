import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { getRawCellValue } from '../values/cell-value.js';
import { aggregate as aggregateColumn } from './aggregate.js';
import { BLANK_SET_KEY, getCellSetKey } from './filter-engine.js';

export const PIVOT_GROUP_COL_ID = '__st_pivot_group__';
const RESULT_PREFIX = '__st_pivot__:';
const TOTAL_PREFIX = '__st_pivot_total__:';
const KEY_SEP = '\u0001';

export interface PivotBuildInput<TData> {
  /** The rows that pass the filters (data rows only). */
  rows: RowNode<TData>[];
  pivotColumns: ResolvedColDef<TData, unknown>[];
  /** Columns with an `aggFunc`; none gives a row count per key. */
  valueColumns: ResolvedColDef<TData, unknown>[];
  groupColumns: ResolvedColDef<TData, unknown>[];
  api: GridApi<TData>;
  rowTotals?: 'before' | 'after';
  maxColumns: number;
  text: {
    blank: string;
    /**
     * The text a key of `col` shows (`(Blank)`, a `booleanColumn()` key in the grid's
     * language). Default: `blank` for `(Blank)`, other keys as they are.
     */
    keyLabel?: (col: ResolvedColDef<TData, unknown> | undefined, key: string) => string;
    count: string;
    total: string;
    /** "Sum of Sales" for a value column. */
    valueHeader: (col: ResolvedColDef<TData, unknown>) => string;
    /** "Total Sum of Sales", or "Total" with one value column. */
    totalHeader: (valueHeader: string, single: boolean) => string;
  };
}

export interface PivotBuild<TData> {
  columns: ResolvedColDef<TData, unknown>[];
  /** Changes when the generated columns change (keys, value columns, totals). */
  signature: string;
  /** Pivot keys left out by `maxColumns`. */
  droppedColumns: number;
  /**
   * The rows' key paths, read by the columns' `aggFunc`. When a rebuild gives the same
   * signature, the grid keeps the old columns and moves the new map into their holder.
   */
  keys: { keyOf: Map<RowNode<TData>, string> };
}

/** One group's rows split by key path, and the key map and row count it was made from. */
interface Buckets<TData> {
  keyOf: Map<RowNode<TData>, string>;
  length: number;
  byPath: Map<string, RowNode<TData>[]>;
}

interface KeyLevel<TData> {
  key: string;
  label: string;
  raw: unknown;
  node: RowNode<TData>;
}

function isBlank(value: unknown): boolean {
  return (
    value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
  );
}

/** Orders pivot keys: the column's comparator, or numbers, dates and text; blanks last. */
function compareLevel<TData>(
  col: ResolvedColDef<TData, unknown>,
  a: KeyLevel<TData>,
  b: KeyLevel<TData>,
): number {
  const aBlank = isBlank(a.raw);
  const bBlank = isBlank(b.raw);
  if (aBlank || bBlank) return aBlank === bBlank ? 0 : aBlank ? 1 : -1;
  if (col.comparator) {
    return col.comparator(a.raw, b.raw, a.node, b.node);
  }
  if (typeof a.raw === 'number' && typeof b.raw === 'number') return a.raw - b.raw;
  if (a.raw instanceof Date && b.raw instanceof Date) return a.raw.getTime() - b.raw.getTime();
  return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
}

/** A pivot key as part of a column id: printable, without the characters ids avoid. */
const encodeKey = (keys: string[]) => keys.map((k) => encodeURIComponent(k)).join('/');

const isPivotColId = (colId: string) =>
  colId === PIVOT_GROUP_COL_ID || colId.startsWith(RESULT_PREFIX) || colId.startsWith(TOTAL_PREFIX);

export { isPivotColId };

/**
 * A column the grid adds for the row keys: pivot mode's group column, or the automatic group
 * column of row grouping. Group rows show their key path (in copies, exports and sorting too);
 * data rows leave it blank.
 */
export function buildGroupColumn<TData>(
  colId: string,
  headerName: string,
  keyLabel: (key: string, level: number) => string,
): ResolvedColDef<TData, unknown> {
  return {
    colId,
    field: colId,
    headerName,
    width: 220,
    minWidth: 80,
    maxWidth: 1000,
    resizable: true,
    movable: false,
    sortable: true,
    pinned: 'left',
    hide: false,
    searchable: false,
    wrapText: false,
    autoHeight: false,
    filter: false,
    editable: false,
    headerGroupPath: [],
    pivotRole: 'group',
    // The key of each level, with its ancestors' keys for copies and exports
    valueFormatter: ({ node }) =>
      node?.isGroupRow
        ? (node.treePath ?? []).map((key, level) => keyLabel(key, level)).join(' › ')
        : '',
    comparator: (a, b) =>
      String(a ?? '').localeCompare(String(b ?? ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      }),
  };
}

/**
 * The columns of a pivot table: a group column for the row keys, the total columns, and one
 * column per pivot key and value column. Each carries an `aggFunc` that aggregates only the
 * rows with its key (read from the group's rows split by key once, not rescanned per column), so the row grouping tree fills the group rows, and `pinnedBottomSummary`
 * the grand totals, without knowing about pivoting.
 */
export function buildPivotColumns<TData>(input: PivotBuildInput<TData>): PivotBuild<TData> {
  const { rows, pivotColumns, groupColumns, api, text } = input;
  const countColumn = {
    colId: '__st_pivot_count__',
    headerName: text.count,
    aggFunc: 'count',
  } as ResolvedColDef<TData, unknown>;
  const valueColumns = input.valueColumns.length > 0 ? input.valueColumns : [countColumn];
  const isCount = input.valueColumns.length === 0;
  const labelOf =
    text.keyLabel ??
    ((_col: ResolvedColDef<TData, unknown> | undefined, key: string) =>
      key === BLANK_SET_KEY ? text.blank : key);

  // Every row's key path, and the distinct paths in order
  const keyOf = new Map<RowNode<TData>, string>();
  const keys = { keyOf };
  const levelsByPath = new Map<string, KeyLevel<TData>[]>();
  for (const node of rows) {
    const levels: KeyLevel<TData>[] = pivotColumns.map((col) => {
      const raw = getRawCellValue(node, col, api);
      // Keys match set-filter keys: the raw number, not its display format
      const key = getCellSetKey(node, col, raw, api);
      return {
        key,
        label: labelOf(col, key),
        raw,
        node,
      };
    });
    const path = levels.map((l) => l.key).join(KEY_SEP);
    keyOf.set(node, path);
    if (!levelsByPath.has(path)) levelsByPath.set(path, levels);
  }
  const paths = [...levelsByPath.entries()].sort(([, a], [, b]) => {
    for (let i = 0; i < pivotColumns.length; i++) {
      const c = compareLevel(pivotColumns[i]!, a[i]!, b[i]!);
      if (c !== 0) return c;
    }
    return 0;
  });

  // Each group's rows split by key path in one pass, shared by all result columns. The row
  // grouping tree and the summary row pass one array per group per recompute, so the array
  // is the cache key; a new key map (a rebuild with the same columns) or a changed length
  // makes a new split.
  const bucketCache = new WeakMap<RowNode<TData>[], Buckets<TData>>();
  const bucketOf = (nodes: RowNode<TData>[], path: string): RowNode<TData>[] => {
    const keyOf = keys.keyOf;
    let cached = bucketCache.get(nodes);
    if (!cached || cached.keyOf !== keyOf || cached.length !== nodes.length) {
      const byPath = new Map<string, RowNode<TData>[]>();
      for (const n of nodes) {
        const p = keyOf.get(n);
        if (p === undefined) continue;
        const bucket = byPath.get(p);
        if (bucket) bucket.push(n);
        else byPath.set(p, [n]);
      }
      cached = { keyOf, length: nodes.length, byPath };
      bucketCache.set(nodes, cached);
    }
    return cached.byPath.get(path) ?? [];
  };

  const aggregate = (valueCol: ResolvedColDef<TData, unknown>, nodes: RowNode<TData>[]) => {
    // A group without rows for a key shows an empty cell, not a zero
    if (nodes.length === 0) return undefined;
    if (isCount) return nodes.length;
    return aggregateColumn(valueCol, nodes, api);
  };

  const single = valueColumns.length === 1;
  const base = (
    valueCol: ResolvedColDef<TData, unknown>,
  ): Omit<ResolvedColDef<TData, unknown>, 'colId' | 'headerName' | 'headerGroupPath'> => ({
    width: Math.max(valueCol.minWidth ?? 60, Math.min(valueCol.width ?? 130, 160)),
    minWidth: valueCol.minWidth ?? 60,
    maxWidth: valueCol.maxWidth ?? 1000,
    resizable: true,
    movable: false,
    sortable: true,
    pinned: null,
    hide: false,
    searchable: false,
    wrapText: false,
    autoHeight: false,
    filter: false,
    editable: false,
    align: valueCol.align ?? 'right',
    dataType: isCount ? 'number' : (valueCol.dataType ?? 'number'),
    valueFormatter: isCount ? undefined : valueCol.valueFormatter,
    cellClass: isCount ? undefined : valueCol.cellClass,
    summaryFormatter: isCount ? undefined : valueCol.summaryFormatter,
    excelNumberFormat: isCount ? undefined : valueCol.excelNumberFormat,
    pivotValueColId: isCount ? undefined : valueCol.colId,
  });

  // Without pivot columns there is one column per value, which is its own total
  const totals: ResolvedColDef<TData, unknown>[] =
    input.rowTotals && pivotColumns.length > 0
      ? valueColumns.map((valueCol, i) => {
          const header = isCount ? text.count : text.valueHeader(valueCol);
          return {
            ...base(valueCol),
            colId: `${TOTAL_PREFIX}${valueCol.colId}`,
            field: `__st_pivot_t${i}`,
            headerName: text.totalHeader(header, single),
            headerGroupPath: [],
            aggFunc: ({ nodes }) => aggregate(valueCol, nodes),
            pivotRole: 'total' as const,
          };
        })
      : [];

  const results: ResolvedColDef<TData, unknown>[] = [];
  const limit = Math.max(0, Math.floor(input.maxColumns));
  let dropped = 0;
  let fieldIdx = 0;
  for (const [path, levels] of paths) {
    for (const valueCol of valueColumns) {
      if (results.length >= limit) {
        dropped++;
        continue;
      }
      const pathKeys = levels.map((l) => l.key);
      const labels = levels.map((l) => l.label);
      // One value column: the last key is the column's own header, not a group above it
      const groupLevels = single ? levels.length - 1 : levels.length;
      const headerGroupPath = levels.slice(0, groupLevels).map((l, i) => ({
        groupId: `__st_pivot_g__:${encodeKey(pathKeys.slice(0, i + 1))}`,
        headerName: l.label,
      }));
      results.push({
        ...base(valueCol),
        colId: `${RESULT_PREFIX}${encodeKey(pathKeys)}:${valueCol.colId}`,
        field: `__st_pivot_${fieldIdx++}`,
        headerName:
          single && labels.length > 0
            ? labels[labels.length - 1]!
            : isCount
              ? text.count
              : text.valueHeader(valueCol),
        headerGroupPath,
        aggFunc: ({ nodes }) => aggregate(valueCol, bucketOf(nodes, path)),
        pivotRole: 'result' as const,
        pivotKeys: labels,
      });
    }
  }

  const groupHeader = groupColumns.map((c) => c.headerName).join(' › ');
  // Group key paths start with "Total" when there are no group columns
  const groupCol = buildGroupColumn<TData>(
    PIVOT_GROUP_COL_ID,
    groupHeader || text.total,
    (key, level) => labelOf(groupColumns[level], key),
  );

  const columns = [
    groupCol,
    ...(input.rowTotals === 'before' ? totals : []),
    ...results,
    ...(input.rowTotals === 'after' ? totals : []),
  ];
  return {
    columns,
    signature: [
      groupHeader,
      input.rowTotals ?? '',
      // The labels too: a language switch renames the group headers above the columns
      ...columns.map(
        (c) => `${c.colId}\u0002${c.headerName}\u0002${c.pivotKeys?.join('\u0003') ?? ''}`,
      ),
    ].join(KEY_SEP),
    droppedColumns: dropped,
    keys,
  };
}
