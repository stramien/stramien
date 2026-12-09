import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { RendererContext } from './renderer-context.js';

/** A block of cells as inclusive display indices. */
export type CellBounds = { top: number; bottom: number; left: number; right: number };

/**
 * Where the fill handle, dragged from `src`'s bottom-right corner to the cell at `pos`, makes
 * the selection: grown up, down or sideways (whichever the pointer is further out), or, with
 * the pointer inside, shrunk from the bottom or right edge.
 */
export function fillTarget(
  src: CellBounds,
  pos: { rowIndex: number; colIndex: number },
  direction: 'x' | 'y' | 'xy',
): CellBounds {
  const allowY = direction !== 'x';
  const allowX = direction !== 'y';
  const below = pos.rowIndex - src.bottom;
  const above = src.top - pos.rowIndex;
  const right = pos.colIndex - src.right;
  const left = src.left - pos.colIndex;
  const outY = allowY ? Math.max(below, above, 0) : 0;
  const outX = allowX ? Math.max(right, left, 0) : 0;
  if (outY > 0 && outY >= outX) {
    return below > 0 ? { ...src, bottom: pos.rowIndex } : { ...src, top: pos.rowIndex };
  }
  if (outX > 0) {
    return right > 0 ? { ...src, right: pos.colIndex } : { ...src, left: pos.colIndex };
  }
  const inY = allowY && pos.rowIndex >= src.top ? src.bottom - pos.rowIndex : 0;
  const inX = allowX && pos.colIndex >= src.left ? src.right - pos.colIndex : 0;
  if (inY > 0 && inY >= inX) return { ...src, bottom: pos.rowIndex };
  if (inX > 0) return { ...src, right: pos.colIndex };
  return src;
}

/** What the fill handle needs from the grid. */
export interface FillHandleDeps {
  /** The fill handle's directions (`cellSelection.handle`), or null without one. */
  getFillHandleDirection(): 'x' | 'y' | 'xy' | null;
  /** The fill handle was dropped: fill (or clear) from `source` to `target`. */
  onFillRange(source: CellBounds, target: CellBounds, alt: boolean): void;
  /** The selected cell block as inclusive display indices, or null. */
  getCellRangeBounds(): CellBounds | null;
  bodyViewportEl: HTMLElement;
  /** The rendered body rows, with their cells. */
  rowPool: { values(): Iterable<{ cellElsByColId: Map<string, HTMLDivElement> }> };
  /** Whether `cellSelection` is on in the current layout (see CellRangeView.isCellSelectionOn). */
  isCellSelectionOn(): boolean;
  /** The display position of the body cell under `target`, or null. */
  bodyCellPosition(target: EventTarget | null): GridFocusPosition | null;
  /** The click that ends this gesture must not select or expand a row. */
  suppressNextRowClick(): void;
}

/**
 * The fill handle (`cellSelection.handle`): the square on the bottom-right cell of the
 * selection that, dragged, fills (or clears) the cells it grows (or shrinks) the block over.
 */
export class FillHandleView<TData> {
  private fillHandleEl: HTMLElement | null = null;
  private fillHandleCell: HTMLElement | null = null;
  private fillDrag: {
    source: CellBounds;
    target: CellBounds;
    alt: boolean;
    direction: 'x' | 'y' | 'xy';
    cleanup: () => void;
  } | null = null;

  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      'rootEl' | 't' | 'signal' | 'ownQuery' | 'ownsCell'
    >,
    private readonly deps: FillHandleDeps,
  ) {}

  /** Puts the fill handle on the bottom-right cell of the selection, when it is rendered. */
  sync(b: CellBounds | null): void {
    if (this.fillDrag) return;
    const direction = this.deps.isCellSelectionOn() ? this.deps.getFillHandleDirection() : null;
    const cell =
      direction && b
        ? this.ctx.ownQuery(
            this.deps.bodyViewportEl,
            `.st-cell[data-st-row-index="${b.bottom}"][data-st-col-index="${b.right}"]:not(.st-cell-span-covered)`,
          )
        : null;
    if (this.fillHandleCell && this.fillHandleCell !== cell) {
      this.fillHandleCell.classList.remove('st-fill-handle-cell');
    }
    this.fillHandleCell = cell;
    if (!cell) {
      this.fillHandleEl?.remove();
      return;
    }
    const handle = this.fillHandleEl ?? this.createFillHandle();
    cell.classList.add('st-fill-handle-cell');
    if (handle.parentElement !== cell) cell.appendChild(handle);
  }

  /** After a cell's content was rebuilt: puts the handle back when the cell holds it. */
  reattach(cell: HTMLElement): void {
    // New content replaced the fill handle
    if (cell === this.fillHandleCell && this.fillHandleEl) cell.appendChild(this.fillHandleEl);
  }

  private createFillHandle(): HTMLElement {
    const handle = document.createElement('div');
    handle.className = 'st-fill-handle';
    handle.setAttribute('aria-hidden', 'true');
    handle.title = this.ctx.t('fillHandle');
    // Not the cell's own mousedown (a new selection, a row drag, a row click)
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    handle.addEventListener('click', (e) => e.stopPropagation());
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const b = this.deps.getCellRangeBounds();
      const direction = this.deps.getFillHandleDirection();
      if (!b || !direction) return;
      e.preventDefault();
      e.stopPropagation();
      const source = { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      const move = (ev: PointerEvent) => {
        const drag = this.fillDrag;
        if (!drag) return;
        const hit =
          typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(ev.clientX, ev.clientY)
            : (ev.target as Element | null);
        const pos = this.deps.bodyCellPosition(hit);
        drag.alt = ev.altKey;
        if (!pos) return;
        drag.target = fillTarget(drag.source, pos, drag.direction);
        this.syncFillPreview();
      };
      const up = (ev: PointerEvent) => {
        const drag = this.fillDrag;
        if (!drag) return;
        drag.alt = drag.alt || ev.altKey;
        this.endDrag();
        const t = drag.target;
        const s = drag.source;
        if (t.top !== s.top || t.bottom !== s.bottom || t.left !== s.left || t.right !== s.right) {
          this.deps.onFillRange(s, t, drag.alt);
        }
        this.deps.suppressNextRowClick();
      };
      const cancel = () => this.endDrag();
      const signal = this.ctx.signal;
      document.addEventListener('pointermove', move, { signal });
      document.addEventListener('pointerup', up, { signal });
      document.addEventListener('pointercancel', cancel, { signal });
      this.fillDrag = {
        source,
        target: source,
        alt: e.altKey,
        direction,
        cleanup: () => {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          document.removeEventListener('pointercancel', cancel);
        },
      };
      this.ctx.rootEl.classList.add('st-fill-dragging');
      window.getSelection?.()?.removeAllRanges();
    });
    this.fillHandleEl = handle;
    return handle;
  }

  /** Ends a fill drag in progress without filling (also run by destroy()). */
  endDrag(): void {
    const drag = this.fillDrag;
    if (!drag) return;
    drag.cleanup();
    this.fillDrag = null;
    this.ctx.rootEl.classList.remove('st-fill-dragging');
    // This grid's own cells: a grid nested in a detail panel keeps its own fill preview
    for (const cell of this.ctx.rootEl.querySelectorAll('.st-fill-preview, .st-fill-clear')) {
      if (this.ctx.ownsCell(cell)) cell.classList.remove('st-fill-preview', 'st-fill-clear');
    }
    this.sync(this.deps.getCellRangeBounds());
  }

  /** While dragging the fill handle: the cells it will fill, or clear. */
  private syncFillPreview(): void {
    const drag = this.fillDrag;
    if (!drag) return;
    const { source: s, target: t } = drag;
    for (const entry of this.deps.rowPool.values()) {
      for (const cell of entry.cellElsByColId.values()) {
        const r = Number(cell.dataset.stRowIndex);
        const c = Number(cell.dataset.stColIndex);
        const inS = r >= s.top && r <= s.bottom && c >= s.left && c <= s.right;
        const inT = r >= t.top && r <= t.bottom && c >= t.left && c <= t.right;
        cell.classList.toggle('st-fill-preview', inT && !inS);
        cell.classList.toggle('st-fill-clear', inS && !inT);
      }
    }
  }
}
