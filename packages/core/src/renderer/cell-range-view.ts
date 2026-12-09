import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { CellRangeSummary, ResolvedColDef } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { CellRangeBounds } from '../core/cell-range-port.js';
import type { RendererContext } from './renderer-context.js';

/** What the cell range view needs from the grid. */
export interface CellRangeViewDeps<TData> {
  /** Whether `cellSelection` is set. */
  isCellSelectionEnabled(): boolean;
  /** The selected cell block as inclusive display indices, with its fixed corner. */
  getCellRangeBounds(): CellRangeBounds | null;
  onSetCellRange(anchor: GridFocusPosition, focus: GridFocusPosition): void;
  /** Whether clicking a row number selects the row's cells (`rowNumbers`). */
  isRowNumberCellSelection(): boolean;
  getDisplayedColumnsFlat(): ResolvedColDef<TData, unknown>[];
  /** Totals of the selected block of cells, or null for no summary bar. */
  getCellRangeSummary(): CellRangeSummary | null;
  /** Pastes clipboard text into the block, or from the focused cell. */
  onPasteCells(text: string, focused: GridFocusPosition | null): void;
  bodyViewportEl: HTMLElement;
  /**
   * Strip below the rows (above the pagination footer) that holds the selection summary, so
   * it never covers a cell (the cell selection module's footer slot).
   */
  statusStripEl: HTMLElement;
  /** The rendered body rows, with their cells. */
  rowPool: { values(): Iterable<{ cellElsByColId: Map<string, HTMLDivElement> }> };
  /** Whether rows show as cards (`cardLayout`). */
  isCardMode(): boolean;
  /** The display position of the body cell under `target`, or null. */
  bodyCellPosition(target: EventTarget | null): GridFocusPosition | null;
  /** The click that ends this gesture must not select or expand a row. */
  suppressNextRowClick(): void;
}

/**
 * `cellSelection`: selecting blocks of cells with the mouse (drag, Shift+click, row numbers),
 * pasting into them, drawing the selected block on the rendered body cells and the
 * `cellSelectionSummary` bar in the status strip.
 */
export class CellRangeView<TData> {
  /** Mouse drag selecting a cell block. */
  private rangeDrag: { anchor: GridFocusPosition; moved: boolean; wholeRows?: boolean } | null =
    null;
  /** `cellSelectionSummary` bar in the status strip, created on first use. */
  private rangeSummaryEl: HTMLDivElement | null = null;
  private rangeSummaryRafId: number | null = null;

  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      'rootEl' | 't' | 'signal' | 'ownsCell' | 'isDestroyed'
    >,
    private readonly deps: CellRangeViewDeps<TData>,
  ) {}

  /**
   * Mouse selection of cell blocks (drag, Shift+click) and paste (`cellSelection`). The click
   * capture that swallows the row click after a gesture stays with DomRenderer.
   */
  attachListeners(): void {
    const { bodyViewportEl } = this.deps;
    bodyViewportEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.isCellSelectionOn()) return;
      const target = e.target as HTMLElement;
      if (target.closest('button, a, input, select, textarea, .st-cell-editing')) return;
      const pos = this.deps.bodyCellPosition(target);
      if (!pos) return;
      const bounds = this.deps.getCellRangeBounds();
      const rowSpan = this.rowNumberRangeColumns(target);
      if (rowSpan) {
        // A row number: the whole row, from the last column to the first data column (the
        // focus end, so the grid does not scroll sideways); Shift or a drag adds rows
        e.preventDefault();
        const focus = { rowIndex: pos.rowIndex, colIndex: rowSpan.first };
        const anchor =
          e.shiftKey && bounds
            ? { rowIndex: bounds.anchor.rowIndex, colIndex: rowSpan.last }
            : { rowIndex: pos.rowIndex, colIndex: rowSpan.last };
        this.deps.onSetCellRange(anchor, focus);
        if (e.shiftKey) {
          this.deps.suppressNextRowClick();
          return;
        }
        this.rangeDrag = { anchor, moved: false, wholeRows: true };
        return;
      }
      if (e.shiftKey && bounds) {
        // Extend from the fixed corner; no text selection, no row range selection
        e.preventDefault();
        this.deps.onSetCellRange(bounds.anchor, pos);
        this.deps.suppressNextRowClick();
        return;
      }
      this.rangeDrag = { anchor: pos, moved: false };
      this.deps.onSetCellRange(pos, pos);
    });
    bodyViewportEl.addEventListener('mouseover', (e) => {
      const drag = this.rangeDrag;
      if (!drag) return;
      let pos = this.deps.bodyCellPosition(e.target);
      if (!pos) return;
      if (drag.wholeRows) {
        const first = this.rowNumberRangeColumns(null)?.first ?? pos.colIndex;
        pos = { rowIndex: pos.rowIndex, colIndex: first };
        if (!drag.moved && pos.rowIndex === drag.anchor.rowIndex) return;
      }
      if (
        !drag.moved &&
        (pos.rowIndex !== drag.anchor.rowIndex || pos.colIndex !== drag.anchor.colIndex)
      ) {
        drag.moved = true;
        this.ctx.rootEl.classList.add('st-range-dragging');
        window.getSelection?.()?.removeAllRanges();
      }
      this.deps.onSetCellRange(drag.anchor, pos);
    });
    document.addEventListener(
      'mouseup',
      () => {
        const drag = this.rangeDrag;
        if (!drag) return;
        this.rangeDrag = null;
        this.ctx.rootEl.classList.remove('st-range-dragging');
        // The click that follows a drag across cells must not select or expand the row
        if (drag.moved) this.deps.suppressNextRowClick();
      },
      { signal: this.ctx.signal },
    );
    this.ctx.rootEl.addEventListener('paste', (e) => {
      if (!this.isCellSelectionOn()) return;
      const target = e.target as HTMLElement;
      // Not a paste into a detail panel (or a grid nested in one)
      if (!bodyViewportEl.contains(target) || !this.ctx.ownsCell(target)) return;
      if (target.closest('input, textarea, select, [contenteditable="true"], .st-cell-editing')) {
        return;
      }
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text) return;
      e.preventDefault();
      this.deps.onPasteCells(text, this.deps.bodyCellPosition(target));
    });
  }

  /**
   * For a mousedown on a row number (or `null` to just ask): the first data column and the
   * last column of a whole-row selection, or `null` when row numbers don't select cells.
   */
  private rowNumberRangeColumns(
    target: HTMLElement | null,
  ): { first: number; last: number } | null {
    if (target && !target.closest('.st-cell-row-number')) return null;
    if (!this.deps.isRowNumberCellSelection()) return null;
    const cols = this.deps.getDisplayedColumnsFlat();
    const first = cols.findIndex((c) => !isUtilityColumn(c));
    if (first === -1) return null;
    return { first, last: cols.length - 1 };
  }

  /** Draws the selected cell block on the rendered body cells. */
  syncCellRange(): void {
    const b = this.deps.getCellRangeBounds();
    const multi = b && (b.bottom > b.top || b.right > b.left) ? b : null;
    this.scheduleRangeSummary();
    const rootEl = this.ctx.rootEl;
    if (!multi && !rootEl.classList.contains('st-has-cell-range')) return;
    rootEl.classList.toggle('st-has-cell-range', multi !== null);
    for (const entry of this.deps.rowPool.values()) {
      for (const cell of entry.cellElsByColId.values()) {
        const r = Number(cell.dataset.stRowIndex);
        const c = Number(cell.dataset.stColIndex);
        const inside =
          multi !== null &&
          r >= multi.top &&
          r <= multi.bottom &&
          c >= multi.left &&
          c <= multi.right;
        cell.classList.toggle('st-cell-range', inside);
        cell.classList.toggle('st-range-top', inside && r === multi!.top);
        cell.classList.toggle('st-range-bottom', inside && r === multi!.bottom);
        cell.classList.toggle('st-range-left', inside && c === multi!.left);
        cell.classList.toggle('st-range-right', inside && c === multi!.right);
        if (inside) cell.setAttribute('aria-selected', 'true');
        else cell.removeAttribute('aria-selected');
      }
    }
  }

  /** Updates the selection summary bar once per frame (a drag changes the range often). */
  scheduleRangeSummary(): void {
    if (this.rangeSummaryRafId !== null) return;
    if (typeof requestAnimationFrame === 'undefined') {
      this.renderRangeSummary();
      return;
    }
    this.rangeSummaryRafId = requestAnimationFrame(() => {
      this.rangeSummaryRafId = null;
      this.renderRangeSummary();
    });
  }

  /** Cancels a pending summary update (destroy()). */
  cancelRangeSummary(): void {
    if (this.rangeSummaryRafId !== null) cancelAnimationFrame(this.rangeSummaryRafId);
  }

  /**
   * `cellSelectionSummary`: Sum · Avg · Min · Max · Count of the selected cells, in the status
   * strip below the rows (it used to float over the last rows and hide their cells).
   */
  private renderRangeSummary(): void {
    if (this.ctx.isDestroyed()) return;
    const { statusStripEl } = this.deps;
    const summary = statusStripEl.hidden ? null : this.deps.getCellRangeSummary();
    if (!summary || summary.count === 0) {
      if (this.rangeSummaryEl) this.rangeSummaryEl.hidden = true;
      return;
    }
    if (!this.rangeSummaryEl) {
      this.rangeSummaryEl = document.createElement('div');
      this.rangeSummaryEl.className = 'st-range-summary';
      statusStripEl.appendChild(this.rangeSummaryEl);
    }
    const el = this.rangeSummaryEl;
    el.replaceChildren();
    const add = (label: string, value: string) => {
      const part = document.createElement('span');
      part.className = 'st-range-summary-item';
      const l = document.createElement('span');
      l.className = 'st-range-summary-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'st-range-summary-value';
      v.textContent = value;
      part.append(l, v);
      el.appendChild(part);
    };
    const f = summary.formatted;
    if (summary.numberCount > 0) {
      add(this.ctx.t('selectionSum'), f.sum ?? '');
      add(this.ctx.t('selectionAvg'), f.avg ?? '');
      add(this.ctx.t('selectionMin'), f.min ?? '');
      add(this.ctx.t('selectionMax'), f.max ?? '');
    }
    add(this.ctx.t('selectionCount'), String(summary.count));
    el.hidden = false;
  }

  /** `cellSelection`, except in cards (blocks of cells don't map onto cards). */
  isCellSelectionOn(): boolean {
    return this.deps.isCellSelectionEnabled() && !this.deps.isCardMode();
  }
}
