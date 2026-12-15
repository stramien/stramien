/*
 * Column facets and insights: the filter panel's columns and checkbox counts, the values a set
 * filter offers, and a column's summary for `api.getColumnInsights` and the column menu.
 * Functions over the rows, columns and filter state the grid passes in (the grid core's
 * columns and rows, for a set filter's values); they keep no state of their own. Only the
 * filter panel module (features/filter-ui.ts) uses the panel's two.
 */
import type {
  ColumnFilterModel,
  ColumnInsights,
  FilterModel,
  GridApi,
  GridOptions,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { averageForFormatter, isNumericCell } from '../pipeline/aggregate.js';
import {
  filterRowNodes,
  getCellSetKey,
  getFormattedCellValue,
  getRawCellValue,
  matchesColumnFilter,
  parseLocalDate,
  type QuickFilterCache,
  resolveColumnFilterType,
} from '../pipeline/filter-engine.js';
import type { GridCoreInternals } from './grid-core-internals.js';

/** The kind of control a column's section in the filter panel gets. */
export type FacetKind = 'set' | 'number' | 'date' | 'text';

/** A column with a section in the filter panel, and the kind of control it gets. */
export interface FilterPanelColumn<TData> {
  col: ResolvedColDef<TData, unknown>;
  kind: FacetKind;
}

/** A checkbox value of the filter panel with its row count (null: not known). */
export interface FacetValue {
  key: string;
  count: number | null;
}

/**
 * The rows facet counts come from. Client-side: every row node and the app's external filter
 * while it is present. Otherwise: the known values of a column (null: none known yet).
 */
export type FacetRows<TData> =
  | {
      clientSide: true;
      nodes: RowNode<TData>[];
      externalFilter: ((node: RowNode<TData>) => boolean) | null;
    }
  | {
      clientSide: false;
      distinctValues: ((col: ResolvedColDef<TData, unknown>) => readonly string[]) | null;
    };

/** The search as the grid applies it. */
export interface FacetQuickFilter<TData> {
  text: string;
  /** `searchSyntax !== false`. */
  searchSyntax: boolean;
  locale?: string;
  cache?: QuickFilterCache<TData> | null;
}

/** `filterPanel`: the columns with a section, and the kind of control each gets. */
export function filterPanelColumns<TData>(
  filterPanel: GridOptions<TData>['filterPanel'],
  allColumns: ResolvedColDef<TData, unknown>[],
): FilterPanelColumn<TData>[] {
  const f = filterPanel;
  const listed = typeof f === 'object' && f.columns ? f.columns : null;
  const all = allColumns;
  const pick = listed
    ? listed
        .map((id) => all.find((c) => c.colId === id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c))
    : all;
  const out: FilterPanelColumn<TData>[] = [];
  for (const col of pick) {
    if (isUtilityColumn(col)) continue;
    const type = resolveColumnFilterType(col);
    if (!type) continue;
    if (type === 'text' && !listed) continue;
    out.push({
      col,
      kind: type === 'set' || type === 'number' || type === 'date' ? type : 'text',
    });
  }
  return out;
}

/**
 * `filterPanel` checkboxes: each value of these columns with the number of rows that pass
 * the search and every other column's filter (a column's own filter doesn't narrow its own
 * counts). One pass over the rows: a row failing no filter counts for every column, a row
 * failing only one column's filter counts for that column. Server-side rows give the
 * values the set filter offers (as `columnFilterValues`) without counts.
 */
export function computeFacetValues<TData>(
  colIds: string[],
  allColumns: ResolvedColDef<TData, unknown>[],
  rows: FacetRows<TData>,
  filterModel: FilterModel,
  quickFilter: FacetQuickFilter<TData>,
  api: GridApi<TData>,
): Record<string, FacetValue[]> {
  const cols = colIds
    .map((id) => allColumns.find((c) => c.colId === id))
    .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
  const out: Record<string, FacetValue[]> = {};
  if (!rows.clientSide) {
    const { distinctValues } = rows;
    for (const col of cols) {
      // Without the loaded values (no renderer yet) only a filterValues list is known
      const values = distinctValues
        ? offeredFilterValues(col, () => distinctValues(col), api)
        : Array.isArray(col.filterValues)
          ? col.filterValues
          : [];
      out[col.colId] = values.map((key) => ({ key, count: null }));
    }
    return out;
  }
  const allCols = allColumns;
  const external = rows.externalFilter;
  const nodes = rows.nodes.filter((n) => !n.isGroupRow && (!external || external(n)));
  const searched = quickFilter.text.trim()
    ? filterRowNodes(
        nodes,
        allCols,
        {},
        quickFilter.text,
        api,
        quickFilter.searchSyntax,
        null,
        quickFilter.locale,
        quickFilter.cache,
      )
    : nodes;
  const active = Object.entries(filterModel)
    .map(([colId, model]) => ({ colId, col: allCols.find((c) => c.colId === colId), model }))
    .filter(
      (e): e is { colId: string; col: ResolvedColDef<TData, unknown>; model: ColumnFilterModel } =>
        Boolean(e.col && e.model),
    );
  const counts = new Map<string, Map<string, number>>(cols.map((c) => [c.colId, new Map()]));
  const keyOf = (node: RowNode<TData>, col: ResolvedColDef<TData, unknown>) =>
    getCellSetKey(node, col, getRawCellValue(node, col, api), api);
  for (const node of searched) {
    let failedCol: string | null = null;
    let failures = 0;
    for (const { colId, col, model } of active) {
      if (!matchesColumnFilter(node, col, model, api)) {
        failures++;
        failedCol = colId;
        if (failures > 1) break;
      }
    }
    if (failures > 1) continue;
    for (const col of cols) {
      if (failures === 1 && failedCol !== col.colId) continue;
      const key = keyOf(node, col);
      const m = counts.get(col.colId)!;
      m.set(key, (m.get(key) ?? 0) + 1);
    }
  }
  for (const col of cols) {
    const m = counts.get(col.colId)!;
    // Values the set filter offers (filterValues) show too, with 0 when no row has them
    const fv = col.filterValues;
    const offered = Array.isArray(fv)
      ? fv
      : typeof fv === 'function'
        ? fv({ values: [...m.keys()], colDef: col, api })
        : [];
    for (const v of offered) if (!m.has(v)) m.set(v, 0);
    out[col.colId] = [...m.entries()].map(([key, count]) => ({ key, count }));
  }
  return out;
}

/**
 * The values a column's set filter offers (the cell editor's select, the floating filter's
 * select, the filter's checkbox list): `filterValues` when it is a list, else the column's
 * distinct values, passed through `filterValues` when it is a function. [] for an unknown
 * column.
 */
export function columnFilterValues<TData>(
  host: Pick<GridCoreInternals<TData>, 'columnController' | 'rowModel' | 'api' | 'options'>,
  colId: string,
): readonly string[] {
  const col = host.columnController.getColumn(colId);
  if (!col) return [];
  return offeredFilterValues(
    col,
    () => host.rowModel.getDistinctValues(col, host.api, Boolean(host.options.treeData)),
    host.api,
  );
}

/**
 * The values a set filter offers: `filterValues` when it is a list (`distinct` is not
 * called), else the column's distinct values, passed through `filterValues` when it is a
 * function.
 */
function offeredFilterValues<TData>(
  col: ResolvedColDef<TData, unknown>,
  distinct: () => readonly string[],
  api: GridApi<TData>,
): readonly string[] {
  const fv = col.filterValues;
  if (Array.isArray(fv)) return fv;
  // The row model's cached list, not a copy: only the app's own function gets one
  const values = distinct();
  return typeof fv === 'function' ? fv({ values: [...values], colDef: col, api }) : values;
}

/**
 * `api.getColumnInsights` and the column menu's summary. `filteredNodes`: the rows that pass
 * the filters (client-side rows only; null otherwise). `isFiltered`: whether a filter, the
 * search or the external filter is active, asked once the rows are summed up.
 */
export function computeColumnInsights<TData>(
  colId: string,
  allColumns: ResolvedColDef<TData, unknown>[],
  filteredNodes: RowNode<TData>[] | null,
  isFiltered: () => boolean,
  api: GridApi<TData>,
): ColumnInsights | null {
  if (!filteredNodes) return null;
  const col = allColumns.find((c) => c.colId === colId);
  if (!col || isUtilityColumn(col)) return null;
  const nodes = filteredNodes.filter((n) => !n.isGroupRow);
  const distinct = new Set<string>();
  let empty = 0;
  let numCount = 0;
  let sum = 0;
  let min: { key: number; raw: unknown } | null = null;
  let max: { key: number; raw: unknown } | null = null;
  const isDate = col.dataType === 'date';
  const toKey = (raw: unknown): number | null => {
    if (isDate) {
      if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
      if (typeof raw === 'number') return raw;
      if (typeof raw === 'string') {
        const d = parseLocalDate(raw) ?? new Date(raw);
        return Number.isNaN(d.getTime()) ? null : d.getTime();
      }
      return null;
    }
    return isNumericCell(raw, col) ? Number(raw) : null;
  };
  for (const node of nodes) {
    const raw = getRawCellValue(node, col, api);
    if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && !raw.length)) {
      empty++;
      continue;
    }
    distinct.add(
      raw instanceof Date
        ? String(raw.getTime())
        : typeof raw === 'object'
          ? JSON.stringify(raw)
          : String(raw),
    );
    const key = toKey(raw);
    if (key === null) continue;
    numCount++;
    sum += key;
    if (!min || key < min.key) min = { key, raw };
    if (!max || key > max.key) max = { key, raw };
  }
  const filtered = isFiltered();
  const out: ColumnInsights = {
    rowCount: nodes.length,
    emptyCount: empty,
    distinctCount: distinct.size,
    filtered,
  };
  // Numbers and dates only when (nearly) all values are: a text column with one number
  // in it is not a number column
  const nonEmpty = nodes.length - empty;
  if (min && max && numCount >= Math.max(1, nonEmpty * 0.9)) {
    const dummyNode: RowNode<TData> = {
      id: '__st_insights__',
      data: {} as TData,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };
    const format = (raw: unknown) => {
      try {
        return getFormattedCellValue(dummyNode, col, raw, api);
      } catch {
        return String(raw);
      }
    };
    out.min = format(min.raw);
    out.max = format(max.raw);
    if (!isDate) {
      const avg = sum / numCount;
      out.avg = format(averageForFormatter(col, avg));
    }
  }
  return out;
}
