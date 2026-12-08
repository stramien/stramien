import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type {
  CellRange,
  CellRangeSummary,
  CellSelectionChangedEvent,
  GridApi,
  GridOptions,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { spanOwnerIndex } from '../columns/col-span.js';
import type { ColumnZones } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { Translate } from '../i18n/locale-text.js';
import {
  averageForFormatter,
  isCountedCell,
  isNumericCell,
  roundAggregate,
} from '../pipeline/aggregate.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import { getNumberFormat } from '../values/cell-value.js';

/** The selected block as inclusive display indices, with its fixed corner. */
export interface CellRangeBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
  anchor: GridFocusPosition;
}

/** What the selected block shows on screen: the drawn block, and the screen reader notice. */
export interface CellRangeViewPort {
  syncCellRange(): void;
  announce(message: string): void;
}

/** What the selected block of cells needs from the grid. */
export interface CellRangeHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  getApi(): GridApi<TData>;
  getView(): CellRangeViewPort;
  t: Translate;
  getDisplayedRows(): RowNode<TData>[];
  getDisplayedColumns(): ResolvedColDef<TData, unknown>[];
  getColumnsByZone(): ColumnZones<TData>;
  emitCellSelectionChanged(payload: CellSelectionChangedEvent<TData>): void;
}

/**
 * The selected block of body cells (`cellSelection`): its bounds, its totals for the summary
 * bar and the API, setting and clearing it (with the `cellSelectionChanged` event), and which
 * cells a column span covers.
 */
export class CellRangeController<TData> {
  /** Selected block of body cells (`cellSelection`): fixed corner and moving corner. */
  private cellRange: { anchor: GridFocusPosition; focus: GridFocusPosition } | null = null;

  constructor(private readonly host: CellRangeHost<TData>) {}

  /** Whether a block is held, whatever `cellSelection` is now. */
  hasRange(): boolean {
    return this.cellRange !== null;
  }

  /**
   * Drops the block without drawing or an event (`cellSelection` switched off: the grid
   * fires the event itself once the options are applied). Returns whether there was one.
   */
  drop(): boolean {
    const had = this.cellRange !== null;
    this.cellRange = null;
    return had;
  }

  /** The selected block as inclusive display indices, or `null`. */
  getBounds(): CellRangeBounds | null {
    const r = this.cellRange;
    if (!r || !this.host.options().cellSelection) return null;
    return {
      top: Math.min(r.anchor.rowIndex, r.focus.rowIndex),
      bottom: Math.max(r.anchor.rowIndex, r.focus.rowIndex),
      left: Math.min(r.anchor.colIndex, r.focus.colIndex),
      right: Math.max(r.anchor.colIndex, r.focus.colIndex),
      anchor: r.anchor,
    };
  }

  /** `cellSelection` with `cellSelectionSummary` on: the renderer reserves the status strip. */
  isSummaryEnabled(): boolean {
    const options = this.host.options();
    return Boolean(options.cellSelection) && options.cellSelectionSummary !== false;
  }

  /** Totals of the selected block of cells (two or more), for the summary bar and the API. */
  computeSummary(): CellRangeSummary | null {
    const b = this.getBounds();
    if (!b || (b.bottom === b.top && b.right === b.left)) return null;
    const api = this.host.getApi();
    const rows = this.host.getDisplayedRows().slice(b.top, b.bottom + 1);
    const cols = this.host
      .getDisplayedColumns()
      .slice(b.left, b.right + 1)
      .filter((c) => !isUtilityColumn(c));
    let count = 0;
    let numberCount = 0;
    let sum = 0;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    const numberCols = new Set<ResolvedColDef<TData, unknown>>();
    for (const node of rows) {
      if (node.isGroupRow) continue;
      for (const col of cols) {
        const raw = getRawCellValue(node, col, api);
        if (!isCountedCell(raw)) continue;
        count++;
        if (!isNumericCell(raw, col)) continue;
        const n = Number(raw);
        numberCount++;
        sum += n;
        if (n < min) min = n;
        if (n > max) max = n;
        numberCols.add(col);
      }
    }
    const out: CellRangeSummary = { count, numberCount, formatted: {} };
    if (numberCount === 0) return out;
    out.sum = sum;
    out.avg = sum / numberCount;
    out.min = min;
    out.max = max;
    // One column, or columns sharing a formatter: format the totals like their cells
    const formatters = new Set([...numberCols].map((c) => c.valueFormatter));
    const col = formatters.size === 1 ? [...numberCols][0]! : null;
    const plain = getNumberFormat(this.host.options().locale);
    const dummyNode: RowNode<TData> = {
      id: '__st_range_summary__',
      data: {} as TData,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };
    const format = (value: number) => {
      if (col?.valueFormatter) {
        try {
          return getFormattedCellValue(dummyNode, col, value, api);
        } catch {
          // fall through
        }
      }
      return plain(value);
    };
    // Two decimals (€133.33, not €133.33333333333334), unless the formatter fixes its own
    const avg = col ? averageForFormatter(col, out.avg, true) : roundAggregate(out.avg);
    out.formatted = { sum: format(sum), avg: format(avg), min: format(min), max: format(max) };
    return out;
  }

  getRange(): CellRange | null {
    const b = this.getBounds();
    if (!b) return null;
    const flat = this.host.getDisplayedColumns();
    return {
      startRowIndex: b.top,
      endRowIndex: b.bottom,
      colIds: flat.slice(b.left, b.right + 1).map((c) => c.colId),
    };
  }

  /**
   * Sets the selected block (`focus` defaults to `anchor`) or clears it with `null`.
   * Returns whether there was a block before.
   */
  set(
    anchor: GridFocusPosition | null,
    focus: GridFocusPosition = anchor ?? { rowIndex: 0, colIndex: 0 },
    render = true,
  ): boolean {
    const had = this.cellRange !== null;
    const prev = this.getRange();
    this.cellRange = anchor && this.host.options().cellSelection ? { anchor, focus } : null;
    const next = this.getRange();
    if (render) this.host.getView().syncCellRange();
    const same =
      prev === next ||
      (prev !== null &&
        next !== null &&
        prev.startRowIndex === next.startRowIndex &&
        prev.endRowIndex === next.endRowIndex &&
        prev.colIds.join('\u0001') === next.colIds.join('\u0001'));
    if (!same) {
      if (next && (next.endRowIndex > next.startRowIndex || next.colIds.length > 1)) {
        this.host.getView().announce(
          this.host.t('cellsSelected', {
            rows: next.endRowIndex - next.startRowIndex + 1,
            columns: next.colIds.length,
          }),
        );
      }
      const payload = { api: this.host.getApi(), range: next };
      this.host.emitCellSelectionChanged(payload);
    }
    return had;
  }

  /**
   * Whether a cell is covered by another cell's column span (`colSpan`), so it is not shown:
   * a test by flat displayed column index. Paste, fill and find all leave covered cells
   * alone. Build it once per pass; it is always false when no displayed column spans.
   */
  spanCoverage(): (node: RowNode<TData>, flatIndex: number) => boolean {
    const cols = this.host.getDisplayedColumns();
    if (!cols.some((c) => c.colSpan !== undefined)) return () => false;
    const byZone = this.host.getColumnsByZone();
    const zones = [byZone.left, byZone.center, byZone.right];
    return (node, flatIndex) =>
      spanOwnerIndex(node, zones, flatIndex, this.host.getApi()) !== flatIndex;
  }
}
