import type { RendererCallbacks } from './dom-renderer.js';
import type { RenderBodyMode } from './render-types.js';

/** Where each rendered row was on screen, keyed by row id (see captureRowPositions). */
export type RowPositions = Map<string, { top: number; left: number }>;

/** The parts of a rendered body row the animator reads. */
interface AnimatedRow {
  rowId: string;
  leftEl: HTMLElement | null;
  centerEl: HTMLElement | null;
  rightEl: HTMLElement | null;
  /** The row's elements in every zone (left, center, right). */
  linkedRows: HTMLElement[];
}

/** What the row animator needs from the grid. */
export interface RowAnimatorDeps extends Pick<RendererCallbacks<unknown>, 'isAnimateRows'> {
  /** Whether a master row's detail panel is open (false without master-detail). */
  hasExpandedRows(): boolean;
  bodyViewportEl: HTMLElement;
  /** The loading / no-rows overlay: rows don't animate while it shows. */
  overlayEl: HTMLElement;
  /** The rendered body rows, by row id. */
  rowPool: ReadonlyMap<string, AnimatedRow>;
  /** Row ids of the rendered body rows, in display order. */
  renderedRowIds(): readonly string[];
  /** Whether a cell editor is open. */
  isEditing(): boolean;
}

/**
 * `animateRows`: slides rows from where they were to where a render (sort, filter, new data)
 * put them, and fades in rows that came into view.
 */
export class RowAnimator {
  /** `animateRows`: running row animations, cancelled by the next render. */
  private rowAnimations: Animation[] = [];

  constructor(private readonly deps: RowAnimatorDeps) {}

  /**
   * `animateRows`: where each rendered row is on screen before a render that can move rows
   * (sort, filter, new data), keyed by row id. `null` when there is nothing to animate:
   * scrolling, expanding, no rows, reduced motion, an open detail panel or an editor.
   */
  captureRowPositions(mode: RenderBodyMode): RowPositions | null {
    // A new render cancels the previous animations; rows were measured where they are now
    for (const a of this.rowAnimations) a.cancel();
    this.rowAnimations = [];
    if (mode === 'scroll' || mode === 'expand' || this.deps.rowPool.size === 0) return null;
    if (!this.deps.isAnimateRows() || !this.deps.overlayEl.hidden) return null;
    if (this.deps.hasExpandedRows() || this.deps.isEditing()) return null;
    if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
      return null;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
    const tops: RowPositions = new Map();
    for (const entry of this.deps.rowPool.values()) {
      const el = entry.centerEl ?? entry.leftEl ?? entry.rightEl;
      if (!el?.isConnected) continue;
      const r = el.getBoundingClientRect();
      tops.set(entry.rowId, { top: r.top, left: r.left });
    }
    return tops.size > 0 ? tops : null;
  }

  /**
   * Slides rows that moved from their old to their new place (all zones of a row together),
   * and fades in rows that came into view, when some rows stayed (not a page change).
   */
  animateRowMoves(from: RowPositions): void {
    const maxShift = Math.max(this.deps.bodyViewportEl.clientHeight, 400) * 1.5;
    const moves: Array<[HTMLElement[], number, number]> = [];
    const entering: HTMLElement[][] = [];
    // In display order: reused rows keep their place in the pool from earlier renders
    for (const rowId of this.deps.renderedRowIds()) {
      const entry = this.deps.rowPool.get(rowId);
      if (!entry) continue;
      const el = entry.centerEl ?? entry.leftEl ?? entry.rightEl;
      if (!el) continue;
      const before = from.get(entry.rowId);
      if (before === undefined) {
        entering.push(entry.linkedRows);
        continue;
      }
      const now = el.getBoundingClientRect();
      const delta = before.top - now.top;
      // Gallery cards also move sideways
      const dx = before.left - now.left;
      if ((Math.abs(delta) >= 1 || Math.abs(dx) >= 1) && Math.abs(delta) <= maxShift) {
        moves.push([entry.linkedRows, delta, dx]);
      }
    }
    // Nothing stayed in view (a page change, a new data set): no animation
    if (entering.length > 0 && entering.length === this.deps.rowPool.size) return;
    const timing: KeyframeAnimationOptions = {
      duration: 260,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    };
    for (const [els, delta, dx] of moves) {
      // Rows only move down or up (pinned zones line up); cards in a gallery move both ways
      const from = dx ? `translate(${dx}px, ${delta}px)` : `translateY(${delta}px)`;
      const to = dx ? 'translate(0, 0)' : 'translateY(0)';
      for (const el of els) {
        this.rowAnimations.push(el.animate([{ transform: from }, { transform: to }], timing));
      }
    }
    for (const els of entering) {
      for (const el of els) {
        this.rowAnimations.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 }));
      }
    }
  }
}
