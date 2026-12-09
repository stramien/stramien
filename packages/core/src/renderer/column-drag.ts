import type { PinnedDirection, ResolvedColDef } from '../api/types.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { escapeAttr } from './dom-utils.js';
import type { RendererContext } from './renderer-context.js';

/** What column dragging needs from the grid. */
export interface ColumnDragDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'previewColumnMove'
    | 'onMoveColumn'
    | 'isPinningCollapsed'
    | 'getDisplayedColumnsFlat'
    | 'getColumnsByZone'
  > {
  headerRootEl: HTMLElement;
  /** The header group rows; the drop line starts at the first header row. */
  headerGroupsRootEl: HTMLElement;
  headerLeftEl: HTMLElement;
  headerCenterEl: HTMLElement;
  headerRightEl: HTMLElement;
  bodyViewportEl: HTMLElement;
  bodyCenterEl: HTMLElement;
  /** `api.setScrollPosition`: the auto-scroll near the center's edges. */
  setScrollPosition(position: { top?: number; left?: number }): void;
  /** Closes the open popover, if any (a drag that starts closes it). */
  closePopovers(): void;
}

/**
 * `ColDef.movable`: moving a column by dragging its header cell, with its ghost, drop line
 * and auto-scroll.
 */
export class ColumnDragController<TData> {
  /** The column a header drag is moving, while it runs. */
  private columnDragColId: string | null = null;

  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      'rootEl' | 'signal' | 'trackGesture' | 'isDestroyed' | 'ownQuery'
    >,
    private readonly deps: ColumnDragDeps<TData>,
  ) {}

  /**
   * The column a header drag is moving, or null. The header renders again during a drag
   * (auto-scroll, data) and keeps this column's cell marked.
   */
  get draggingColId(): string | null {
    return this.columnDragColId;
  }

  /**
   * Moves a column by dragging its header. It starts once the pointer has moved a few pixels
   * (a touch first holds still), so a click still sorts. Where it lands comes from the
   * pointer's x anywhere on the page, worked out from the column model rather than the header
   * cells, which render again during the drag. The drop line shows the landing that
   * `moveColumn` will give, and nothing when the drop would change nothing. The center
   * scrolls when the pointer nears its edges; Escape cancels.
   */
  startColumnDrag(colId: string, down: PointerEvent): void {
    if (down.button !== 0 || this.columnDragColId !== null) return;
    const target = down.target instanceof Element ? down.target : null;
    if (target?.closest('.st-header-icon-btn, .st-resize-handle, input, select, textarea, a')) {
      return;
    }
    const source = this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!source) return;
    const touch = down.pointerType === 'touch';
    const startX = down.clientX;
    const startY = down.clientY;
    let lastX = startX;
    let started = false;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    let ghost: HTMLDivElement | null = null;
    let line: HTMLDivElement | null = null;
    let raf: number | null = null;
    let landing: { index: number; pinned: PinnedDirection | undefined; noOp: boolean } | null =
      null;

    /** Where each displayed column is on screen, from the zones and the column widths. */
    const layout = () => {
      const zones = this.deps.getColumnsByZone();
      const leftR = this.deps.headerLeftEl.getBoundingClientRect();
      const centerR = this.deps.headerCenterEl.getBoundingClientRect();
      const rightR = this.deps.headerRightEl.getBoundingClientRect();
      const pos = new Map<string, { left: number; right: number }>();
      const place = (cols: ResolvedColDef<TData, unknown>[], x: number) => {
        for (const c of cols) {
          pos.set(c.colId, { left: x, right: x + c.width });
          x += c.width;
        }
      };
      place(zones.left, leftR.left);
      place(zones.center, centerR.left - this.deps.headerCenterEl.scrollLeft);
      place(zones.right, rightR.left);
      return { zones, pos, leftR, centerR, rightR };
    };

    const landingAt = (clientX: number) => {
      const { zones, pos, leftR, rightR } = layout();
      const collapsed = this.deps.isPinningCollapsed();
      let zone: 'left' | 'center' | 'right' = 'center';
      if (!collapsed && zones.left.length > 0 && clientX < leftR.right) zone = 'left';
      else if (!collapsed && zones.right.length > 0 && clientX >= rightR.left) zone = 'right';
      const zoneCols = zones[zone];
      const flatWithout = this.deps.getDisplayedColumnsFlat().filter((c) => c.colId !== colId);
      // The first column whose middle is right of the pointer: the column lands before it
      let b = zoneCols.findIndex((c) => {
        const p = pos.get(c.colId)!;
        return clientX < (p.left + p.right) / 2;
      });
      if (b === -1) b = zoneCols.length;
      const anchor = zoneCols.slice(b).find((c) => c.colId !== colId);
      const last = [...zoneCols].reverse().find((c) => c.colId !== colId);
      let index: number;
      if (anchor) index = flatWithout.indexOf(anchor);
      else if (last) index = flatWithout.indexOf(last) + 1;
      else if (zone === 'left') index = 0;
      else if (zone === 'right') index = flatWithout.length;
      else index = flatWithout.filter((c) => c.pinned === 'left').length;
      const pinned: PinnedDirection | undefined = collapsed
        ? undefined
        : zone === 'center'
          ? null
          : zone;
      const preview = this.deps.previewColumnMove(colId, index, pinned);
      if (!preview) return null;
      const current = this.deps.getDisplayedColumnsFlat().map((c) => c.colId);
      const noOp =
        preview.pinned === (source.pinned ?? null) &&
        preview.order.length === current.length &&
        preview.order.every((id, i) => id === current[i]);
      return { index, pinned, noOp, order: preview.order, zone };
    };

    const placeLine = (l: ReturnType<typeof landingAt>) => {
      if (!line) return;
      if (!l || l.noOp) {
        line.hidden = true;
        return;
      }
      const { zones, pos, leftR, centerR, rightR } = layout();
      const zoneIds = new Set(zones[l.zone].map((c) => c.colId));
      const i = l.order.indexOf(colId);
      const next = l.order.slice(i + 1).find((id) => id !== colId && zoneIds.has(id));
      const prevId = [...l.order.slice(0, i)].reverse().find((id) => zoneIds.has(id));
      const zoneRect = l.zone === 'left' ? leftR : l.zone === 'right' ? rightR : centerR;
      let x = next ? pos.get(next)!.left : prevId ? pos.get(prevId)!.right : zoneRect.left;
      x = Math.min(Math.max(x, zoneRect.left), zoneRect.right);
      // The header stack has no box of its own (display: contents): from the first header row
      const groups = this.deps.headerGroupsRootEl.getBoundingClientRect();
      const top =
        groups.height > 0 ? groups.top : this.deps.headerRootEl.getBoundingClientRect().top;
      const bottom = Math.min(
        this.deps.bodyViewportEl.getBoundingClientRect().bottom,
        window.innerHeight,
      );
      line.hidden = false;
      line.style.left = `${Math.round(x) - 1}px`;
      line.style.top = `${Math.round(top)}px`;
      line.style.height = `${Math.max(0, Math.round(bottom - top))}px`;
    };

    const update = () => {
      const l = landingAt(lastX);
      landing = l ? { index: l.index, pinned: l.pinned, noOp: l.noOp } : null;
      placeLine(l);
    };

    const markSource = (on: boolean) => {
      // This grid's own header cell, not one of a grid nested in it with the same column id
      const el = this.ctx.ownQuery<HTMLElement>(
        this.deps.headerRootEl,
        `.st-header-cell[data-st-col-id="${escapeAttr(colId)}"]`,
      );
      el?.classList.toggle('st-dragging', on);
    };

    // Near the edges of the center, the center scrolls so the far columns come into reach
    const autoScroll = () => {
      raf = null;
      if (!started) return;
      const centerR = this.deps.headerCenterEl.getBoundingClientRect();
      const zones = this.deps.getColumnsByZone();
      const rightR = this.deps.headerRightEl.getBoundingClientRect();
      const leftR = this.deps.headerLeftEl.getBoundingClientRect();
      const edge = 40;
      let dx = 0;
      const pastLeft = zones.left.length === 0 || lastX > leftR.right;
      const pastRight = zones.right.length === 0 || lastX < rightR.left;
      if (lastX < centerR.left + edge && pastLeft) {
        dx = -Math.min(30, Math.ceil((centerR.left + edge - lastX) / 4));
      } else if (lastX > centerR.right - edge && pastRight) {
        dx = Math.min(30, Math.ceil((lastX - (centerR.right - edge)) / 4));
      }
      if (dx !== 0) {
        const before = this.deps.bodyCenterEl.scrollLeft;
        this.deps.setScrollPosition({ left: before + dx });
        if (this.deps.bodyCenterEl.scrollLeft !== before) update();
      }
      raf = requestAnimationFrame(autoScroll);
    };

    const begin = () => {
      started = true;
      this.columnDragColId = colId;
      this.deps.closePopovers();
      this.ctx.rootEl.classList.add('st-column-dragging-active');
      markSource(true);
      window.getSelection?.()?.removeAllRanges();
      ghost = document.createElement('div');
      ghost.className = 'st-column-drag-ghost';
      ghost.textContent = source.headerName;
      this.ctx.rootEl.appendChild(ghost);
      line = document.createElement('div');
      line.className = 'st-column-drop-line';
      line.hidden = true;
      this.ctx.rootEl.appendChild(line);
      raf = requestAnimationFrame(autoScroll);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      lastX = e.clientX;
      if (!started) {
        const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (touch) {
          // A touch that moves before the hold is a scroll, not a drag
          if (moved > 8) finish(false);
          return;
        }
        if (moved < 4) return;
        begin();
      }
      if (ghost) {
        ghost.style.left = `${e.clientX + 12}px`;
        ghost.style.top = `${e.clientY - 14}px`;
      }
      update();
    };
    // Once a touch drag runs, the page must not scroll under it
    const onTouchMove = (e: TouchEvent) => {
      if (started && e.cancelable) e.preventDefault();
    };
    const finish = (commit: boolean) => {
      untrackGesture();
      if (holdTimer !== null) clearTimeout(holdTimer);
      holdTimer = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('touchmove', onTouchMove);
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      ghost?.remove();
      line?.remove();
      this.ctx.rootEl.classList.remove('st-column-dragging-active');
      if (!started) return;
      started = false;
      markSource(false);
      this.columnDragColId = null;
      if (this.ctx.isDestroyed()) return;
      // The drag ends with a click on whatever is under the pointer: not a sort
      const swallow = (e: MouseEvent) => {
        window.removeEventListener('click', swallow, true);
        if (!(e.target instanceof Node) || !this.ctx.rootEl.contains(e.target)) return;
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, signal: this.ctx.signal });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (commit && landing && !landing.noOp) {
        this.deps.onMoveColumn(colId, landing.index, landing.pinned);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (started) {
        lastX = e.clientX;
        update();
      }
      finish(true);
    };
    const onCancel = () => finish(false);
    /** Ends the drag without moving the column; destroy() calls it for a drag in progress. */
    const cancelGesture = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !started) return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    const signal = this.ctx.signal;
    window.addEventListener('pointermove', onMove, { signal });
    window.addEventListener('pointerup', onUp, { signal });
    window.addEventListener('pointercancel', onCancel, { signal });
    window.addEventListener('keydown', onKey, { capture: true, signal });
    window.addEventListener('touchmove', onTouchMove, { passive: false, signal });
    const untrackGesture = this.ctx.trackGesture(cancelGesture);
    if (touch) {
      holdTimer = setTimeout(() => {
        holdTimer = null;
        begin();
        update();
      }, 350);
    }
  }
}
