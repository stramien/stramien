import type { ResolvedColDef, RowNode } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { RowDecorator } from './render-types.js';
import type { RendererContext } from './renderer-context.js';
import { DRAG_ICON, svgIcon } from './svg-icon.js';

/** The parts of a rendered body row that row dragging reads. */
interface DraggedRow {
  rowIdx: number;
  leftEl: HTMLElement | null;
  centerEl: HTMLElement | null;
  rightEl: HTMLElement | null;
  /** The row's elements in every zone (left, center, right). */
  linkedRows: HTMLElement[];
}

/** What row dragging needs from the grid. */
export interface RowDragDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    'getDisplayedRows' | 'getDisplayedColumnsFlat' | 'getApi'
  > {
  /** `rowDrag`: why rows can't be dragged now (sorted, filtered…), or null when they can. */
  getRowDragBlockedReason: () => string | null;
  /** `rowDrag`: a row was dropped at another displayed index. */
  onRowDragEnd: (rowId: string, fromIndex: number, toIndex: number) => void;
  bodyViewportEl: HTMLElement;
  /** The rendered body rows, by row id (read when a gesture or key runs). */
  rowPool: Pick<ReadonlyMap<string, DraggedRow>, 'get' | 'values'>;
  /** Whether the page (or a scrolling ancestor) scrolls the rows, not the body. */
  isPageScroll(): boolean;
  /** The rendered body cell of `rowId` and `colId`, or null when it is not rendered. */
  findBodyCell(rowId: string, colId: string): HTMLDivElement | null;
  /** Makes `target` the body's tab stop (roving tabindex). */
  setOwnTabStop(target: HTMLElement): void;
  /** The click that ends this gesture must not select or expand a row. */
  suppressNextRowClick(): void;
}

/**
 * `ColDef.rowDrag`: the grip that drags a row to another place, by pointer or with
 * Alt+Arrow Up/Down, and its disabled state while sorting, filtering or grouping block it.
 */
export class RowDragController<TData> implements RowDecorator<TData> {
  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      'rootEl' | 't' | 'announce' | 'signal' | 'trackGesture' | 'isDestroyed' | 'setNavPosition'
    >,
    private readonly deps: RowDragDeps<TData>,
  ) {}

  /**
   * Marks a row drag grip disabled, with the reason as its tooltip, while sorting, filtering
   * or grouping blocks managed row dragging.
   */
  syncRowDragHandle(btn: HTMLButtonElement, blocked: string | null): void {
    if (blocked) {
      btn.setAttribute('aria-disabled', 'true');
      btn.title = blocked;
    } else {
      btn.removeAttribute('aria-disabled');
      btn.title = this.ctx.t('rowDragHandle');
    }
  }

  /** ColDef.rowDrag: a grip that drags the row to another place (Alt+Arrow keys too) */
  decorateCell(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
  ): void {
    if (col.rowDrag && !node.isGroupRow && !cell.querySelector(':scope > .st-row-drag-handle')) {
      cell.prepend(this.createRowDragHandle(node.id));
    }
  }

  /**
   * A render reuses rendered rows: when a displayed column has grips, their blocked state is
   * synced on each reused row element (read once for the render).
   */
  syncReusedRows(
    cols: readonly ResolvedColDef<TData, unknown>[],
  ): ((rowEl: HTMLElement) => void) | null {
    if (!cols.some((c) => c.rowDrag)) return null;
    const rowDragBlocked = this.deps.getRowDragBlockedReason();
    return (rowEl) => {
      const grip = rowEl.querySelector<HTMLButtonElement>('.st-row-drag-handle');
      if (grip) this.syncRowDragHandle(grip, rowDragBlocked);
    };
  }

  /** The grip of a `rowDrag` cell. */
  createRowDragHandle(rowId: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-row-drag-handle';
    btn.tabIndex = -1;
    btn.replaceChildren(svgIcon(DRAG_ICON));
    btn.setAttribute('aria-label', this.ctx.t('rowDragHandle'));
    this.syncRowDragHandle(btn, this.deps.getRowDragBlockedReason());
    btn.addEventListener('pointerdown', (e) => this.startRowDrag(rowId, e));
    // A click on the grip is not a row click (selection, expand)
    btn.addEventListener('click', (e) => e.stopPropagation());
    return btn;
  }

  /**
   * Alt+Arrow Up/Down on a cell with a `rowDrag` grip (or on the grip): moves the row one
   * place and keeps focus on the moved row. Returns true when handled.
   */
  handleRowDragKeys(event: KeyboardEvent): boolean {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return false;
    if (event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const target = event.target as HTMLElement | null;
    // In an editor or form control, Alt/Option+arrows belong to it (caret, select list)
    if (target?.closest('input, select, textarea, .st-cell-editing')) return false;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    const rowId = cell?.closest<HTMLElement>('.st-row')?.dataset.stRowId;
    const entry = rowId !== undefined ? this.deps.rowPool.get(rowId) : undefined;
    // Any cell of a row with a grip (often in a narrow column of its own)
    const handle = entry?.linkedRows
      .map((r) => r.querySelector<HTMLButtonElement>('.st-row-drag-handle'))
      .find(Boolean);
    if (!cell || !handle) return false;
    event.preventDefault();
    event.stopPropagation();
    if (this.deps.getRowDragBlockedReason()) {
      this.ctx.announce(this.deps.getRowDragBlockedReason()!);
      return true;
    }
    const rows = this.deps.getDisplayedRows();
    const from = Number(cell.dataset.stRowIndex);
    const node = rows[from];
    const to = from + (event.key === 'ArrowUp' ? -1 : 1);
    if (!node || to < 0 || to >= rows.length) return true;
    const colId = cell.dataset.stColId!;
    const onHandle = target?.classList.contains('st-row-drag-handle') ?? false;
    this.deps.onRowDragEnd(node.id, from, to);
    const moved = this.deps.findBodyCell(node.id, colId);
    if (moved) {
      const focusEl = onHandle
        ? moved.querySelector<HTMLButtonElement>('.st-row-drag-handle')
        : (moved as HTMLElement);
      if (!onHandle) {
        this.ctx.setNavPosition({ rowIndex: to, colIndex: Number(moved.dataset.stColIndex) });
        this.deps.setOwnTabStop(moved as HTMLElement);
      }
      focusEl?.focus({ preventScroll: true });
    }
    return true;
  }

  /**
   * Pointer drag of a row by its grip: a ghost follows the pointer, a line shows where the
   * row goes, the body scrolls near its edges, Escape cancels. Rows are found by their
   * position on screen, so recycled (virtual) rows don't matter.
   */
  private startRowDrag(rowId: string, down: PointerEvent): void {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    if (this.deps.getRowDragBlockedReason()) return;
    const rows = this.deps.getDisplayedRows();
    const fromIndex = rows.findIndex((n) => n.id === rowId);
    if (fromIndex < 0) return;
    const handle = down.currentTarget as HTMLElement;
    const startY = down.clientY;
    const rootEl = this.ctx.rootEl;
    const bodyViewportEl = this.deps.bodyViewportEl;
    const rowPool = this.deps.rowPool;
    let started = false;
    let boundary = fromIndex;
    let ghost: HTMLDivElement | null = null;
    let line: HTMLDivElement | null = null;
    let autoScrollRaf: number | null = null;
    let lastY = startY;

    const sourceEls = () => rowPool.get(rowId)?.linkedRows ?? [];
    const boundaryAt = (clientY: number): number => {
      const entries = [...rowPool.values()].sort((a, b) => a.rowIdx - b.rowIdx);
      let best = -1;
      for (const entry of entries) {
        const el = entry.centerEl ?? entry.leftEl ?? entry.rightEl;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (clientY < r.top + r.height / 2) return entry.rowIdx;
        best = entry.rowIdx + 1;
      }
      return best < 0 ? fromIndex : best;
    };
    const placeLine = () => {
      if (!line) return;
      const vp = bodyViewportEl.getBoundingClientRect();
      const entry = [...rowPool.values()].find((e) => e.rowIdx === boundary);
      const prev = [...rowPool.values()].find((e) => e.rowIdx === boundary - 1);
      const ref = (entry ?? prev)?.centerEl ?? (entry ?? prev)?.leftEl;
      if (!ref) return;
      const r = ref.getBoundingClientRect();
      const y = entry ? r.top : r.bottom;
      line.style.top = `${Math.round(Math.min(Math.max(y, vp.top), vp.bottom)) - 1}px`;
      line.style.left = `${Math.round(vp.left)}px`;
      line.style.width = `${Math.round(vp.width)}px`;
    };
    const autoScroll = () => {
      autoScrollRaf = null;
      if (!started) return;
      const vp = bodyViewportEl.getBoundingClientRect();
      const top = Math.max(vp.top, 0);
      const bottom = Math.min(vp.bottom, window.innerHeight);
      const edge = 40;
      let dy = 0;
      if (lastY < top + edge) dy = -Math.ceil((top + edge - lastY) / 4);
      else if (lastY > bottom - edge) dy = Math.ceil((lastY - (bottom - edge)) / 4);
      if (dy !== 0) {
        if (this.deps.isPageScroll()) window.scrollBy(0, dy);
        else bodyViewportEl.scrollTop += dy;
        boundary = boundaryAt(lastY);
        placeLine();
      }
      autoScrollRaf = requestAnimationFrame(autoScroll);
    };
    const onMove = (e: PointerEvent) => {
      lastY = e.clientY;
      if (!started) {
        if (Math.abs(e.clientY - startY) < 4) return;
        started = true;
        rootEl.classList.add('st-row-dragging-active');
        for (const el of sourceEls()) el.classList.add('st-row-drag-source');
        ghost = document.createElement('div');
        ghost.className = 'st-row-drag-ghost';
        ghost.textContent = this.rowDragLabel(rows[fromIndex]!);
        rootEl.appendChild(ghost);
        line = document.createElement('div');
        line.className = 'st-row-drop-line';
        rootEl.appendChild(line);
        autoScrollRaf = requestAnimationFrame(autoScroll);
      }
      if (ghost) {
        ghost.style.left = `${e.clientX + 12}px`;
        ghost.style.top = `${e.clientY - 14}px`;
      }
      boundary = boundaryAt(e.clientY);
      placeLine();
    };
    const finish = (commit: boolean) => {
      untrackGesture();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      if (autoScrollRaf !== null) cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
      ghost?.remove();
      line?.remove();
      rootEl.classList.remove('st-row-dragging-active');
      for (const el of sourceEls()) el.classList.remove('st-row-drag-source');
      if (!commit || !started || this.ctx.isDestroyed()) return;
      const toIndex = boundary > fromIndex ? boundary - 1 : boundary;
      if (toIndex !== fromIndex) this.deps.onRowDragEnd(rowId, fromIndex, toIndex);
      // The drag ends with a click on whatever is under the pointer: not a row click
      this.deps.suppressNextRowClick();
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    /** Ends the drag without moving the row; destroy() calls it for a drag in progress. */
    const cancelGesture = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    const signal = this.ctx.signal;
    window.addEventListener('pointermove', onMove, { signal });
    window.addEventListener('pointerup', onUp, { signal });
    window.addEventListener('pointercancel', onCancel, { signal });
    window.addEventListener('keydown', onKey, { capture: true, signal });
    const untrackGesture = this.ctx.trackGesture(cancelGesture);
    handle.focus({ preventScroll: true });
  }

  /** Text of the drag ghost: the row's first value that has text. */
  private rowDragLabel(node: RowNode<TData>): string {
    const api = this.deps.getApi();
    for (const col of this.deps.getDisplayedColumnsFlat()) {
      if (isUtilityColumn(col)) continue;
      const text = getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
      if (text) return text;
    }
    return this.ctx.t('rowDragHandle');
  }
}
