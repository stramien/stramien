import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';

/**
 * How many columns each cell of one row covers, within one pinned zone (`colSpan`): the
 * spanning cell gets its count, the cells it covers `0`, all others `1`. `null` when no cell
 * of the zone spans. A span stops at the zone's edge; a callback that throws or returns
 * something other than a number of at least 2 spans nothing.
 */
export function computeZoneSpans<TData>(
  node: RowNode<TData>,
  cols: readonly ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
): number[] | null {
  let spans: number[] | null = null;
  for (let i = 0; i < cols.length; ) {
    const col = cols[i]!;
    let span = 1;
    if (col.colSpan !== undefined) {
      let raw: unknown;
      try {
        raw =
          typeof col.colSpan === 'function'
            ? col.colSpan({ node, data: node.data, colDef: col, api })
            : col.colSpan;
      } catch {
        raw = 1;
      }
      const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 1;
      span = Math.max(1, Math.min(n, cols.length - i));
    }
    if (span > 1) {
      spans ??= cols.map(() => 1);
      spans[i] = span;
      for (let k = 1; k < span; k++) spans[i + k] = 0;
    }
    i += span;
  }
  return spans;
}

/**
 * The cell that shows a covered cell's place: the flat index of the spanning cell over
 * `flatIndex`, or `flatIndex` itself when nothing covers it. `zones` are the displayed
 * columns per zone, left to right.
 */
export function spanOwnerIndex<TData>(
  node: RowNode<TData>,
  zones: readonly (readonly ResolvedColDef<TData, unknown>[])[],
  flatIndex: number,
  api: GridApi<TData>,
): number {
  let offset = 0;
  for (const cols of zones) {
    if (flatIndex < offset + cols.length) {
      const local = flatIndex - offset;
      const spans = computeZoneSpans(node, cols, api);
      if (spans?.[local] !== 0) return flatIndex;
      let owner = local;
      while (owner > 0 && spans[owner] === 0) owner--;
      return offset + owner;
    }
    offset += cols.length;
  }
  return flatIndex;
}

/** The displayed columns, flat and per zone, as {@link spanCoverage} reads them. */
export interface SpanCoverageColumns<TData> {
  getDisplayedColumnsFlat(): ResolvedColDef<TData, unknown>[];
  getDisplayedColumnsByZone(): {
    left: ResolvedColDef<TData, unknown>[];
    center: ResolvedColDef<TData, unknown>[];
    right: ResolvedColDef<TData, unknown>[];
  };
}

/**
 * Whether a cell is covered by another cell's column span (`colSpan`), so it is not shown:
 * a test by flat displayed column index. Paste, fill and find all leave covered cells
 * alone. Build it once per pass; it is always false when no displayed column spans.
 */
export function spanCoverage<TData>(
  columns: SpanCoverageColumns<TData>,
  getApi: () => GridApi<TData>,
): (node: RowNode<TData>, flatIndex: number) => boolean {
  const cols = columns.getDisplayedColumnsFlat();
  if (!cols.some((c) => c.colSpan !== undefined)) return () => false;
  const byZone = columns.getDisplayedColumnsByZone();
  const zones = [byZone.left, byZone.center, byZone.right];
  return (node, flatIndex) => spanOwnerIndex(node, zones, flatIndex, getApi()) !== flatIndex;
}
