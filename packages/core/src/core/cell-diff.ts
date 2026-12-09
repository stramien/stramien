import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { getRawCellValue, sameCellValue } from '../pipeline/filter-engine.js';
import {
  ALL_ROWS_CHANGED,
  type CellChangePatch,
  type CellFlashDirection,
} from '../renderer/dom-renderer.js';

/** Cell values and data objects of all rows, captured before a data update. */
export interface CellSnapshot<TData> {
  /** Column ids, in the order of each row's `values`. */
  colIds: string[];
  rows: Map<string, { data: TData; values: unknown[] }>;
}

/**
 * A data update that changes more cells than this stops comparing and refreshes every
 * rendered cell instead, without change flashes. Listing every change of a large data set
 * costs far more than redrawing the rows on screen. Rows that are only new objects (a refetch)
 * do not count, so a refetch that changes a few values still flashes them.
 */
export const MAX_DIFFED_CHANGES = 20_000;

/**
 * The columns whose cells a data change is diffed over, out of all the grid's columns.
 * Pivot-generated columns are left out: data rows hold nothing in them (group rows are
 * rebuilt), and with hundreds of pivot keys they would make every transaction read every row
 * hundreds of times.
 */
export function diffedColumns<TData>(
  allColumns: readonly ResolvedColDef<TData, unknown>[],
): ResolvedColDef<TData, unknown>[] {
  return allColumns.filter((c) => !isUtilityColumn(c) && c.pivotRole === undefined);
}

/** The cell values of `nodes`, to diff after a data change. */
export function snapshotCellValues<TData>(
  nodes: readonly RowNode<TData>[],
  allColumns: readonly ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
): CellSnapshot<TData> {
  const dataCols = diffedColumns(allColumns);
  const rows = new Map<string, { data: TData; values: unknown[] }>();
  for (const node of nodes) {
    const values = new Array<unknown>(dataCols.length);
    for (let i = 0; i < dataCols.length; i++) {
      values[i] = getRawCellValue(node, dataCols[i]!, api);
    }
    rows.set(node.id, { data: node.data, values });
  }
  return { colIds: dataCols.map((c) => c.colId), rows };
}

/**
 * Adds a row-level entry (empty column id) for a row whose data changed. The renderer then
 * re-renders that row's cells that can read other fields of the row (see `dependsOnRowData`
 * in the renderer) and its open detail panel. Only rendered rows are expanded to cells, so a
 * full data replacement stays cheap.
 */
export function markRowChanged<TData>(
  changes: Map<string, CellChangePatch>,
  node: RowNode<TData>,
): void {
  const key = `${node.id}\u0001`;
  if (!changes.has(key)) changes.set(key, {});
}

/**
 * The cells (and rows) of `nodes` whose values differ from the snapshot. Past
 * `MAX_DIFFED_CHANGES` it stops and returns only `ALL_ROWS_CHANGED`: the renderer then
 * refreshes every rendered cell. `defaultFlash` is the grid's `enableCellChangeFlash`, for
 * columns that do not set their own.
 */
export function computeCellChanges<TData>(
  prevSnapshot: CellSnapshot<TData>,
  nodes: readonly RowNode<TData>[],
  allColumns: readonly ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  defaultFlash: boolean | undefined,
): Map<string, CellChangePatch> {
  const changes = new Map<string, CellChangePatch>();
  if (prevSnapshot.rows.size === 0) return changes;

  const dataCols = diffedColumns(allColumns);
  // The columns are the ones of the snapshot, unless they changed in between
  const sameCols =
    dataCols.length === prevSnapshot.colIds.length &&
    dataCols.every((c, i) => c.colId === prevSnapshot.colIds[i]);
  const prevIndexById = sameCols
    ? null
    : new Map(prevSnapshot.colIds.map((id, i) => [id, i] as const));
  const flashEnabled = dataCols.map((col) => col.enableCellChangeFlash ?? defaultFlash ?? false);

  let changedCells = 0;
  for (const node of nodes) {
    const prev = prevSnapshot.rows.get(node.id);
    if (!prev) continue;
    let rowChanged = prev.data !== node.data;
    for (let i = 0; i < dataCols.length; i++) {
      const col = dataCols[i]!;
      const prevIdx = prevIndexById ? prevIndexById.get(col.colId) : i;
      if (prevIdx === undefined) continue;
      const prevVal = prev.values[prevIdx];
      const nextVal = getRawCellValue(node, col, api);
      if (sameCellValue(prevVal, nextVal)) continue;
      let flash: CellFlashDirection | undefined;
      if (flashEnabled[i]) {
        flash = 'change';
        const [a, b] = [prevVal, nextVal].map((v) => (v instanceof Date ? v.getTime() : v));
        if (typeof a === 'number' && typeof b === 'number') {
          flash = b > a ? 'up' : 'down';
        }
      }
      changes.set(`${node.id}\u0001${col.colId}`, { flash });
      changedCells++;
      rowChanged = true;
    }
    if (rowChanged) markRowChanged(changes, node);
    if (changedCells > MAX_DIFFED_CHANGES) return new Map([[ALL_ROWS_CHANGED, {}]]);
  }
  return changes;
}
