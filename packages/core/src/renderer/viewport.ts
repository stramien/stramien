import type { RowNode, ScrollAlign } from '../api/types.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { RenderBodyMode } from './render-types.js';
import type { RendererContext } from './renderer-context.js';
import type { RowHeights } from './row-heights.js';
import {
  computeScrollStretch,
  contentToScrollOffset,
  type ScrollStretch,
  scrollToContentOffset,
  stretchWindow,
} from './virtual-height-index.js';

/** The rendered range of displayed rows (`end` exclusive). */
export interface RenderedVirtualRange {
  start: number;
  end: number;
  virtualized: boolean;
}

/** The rows a body laid out at a scroll position renders (see Viewport.computeVirtualWindow). */
export interface VirtualWindow {
  start: number;
  end: number;
  virtualized: boolean;
  rowHeight: number;
  padTop: number;
  padBottom: number;
  clampedScrollTop: number;
  /** Scroll position for `clampedScrollTop`; padding is in scroll px too (see stretch). */
  scrollTop: number;
  stretch: ScrollStretch | null;
}

/** What the viewport needs from the grid. */
export interface ViewportDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getVirtualizationConfig'
    | 'onVisibleRowsEnd'
    | 'wantsVisibleRowsEnd'
    | 'getDisplayedRows'
    | 'getLoading'
  > {
  bodyViewportEl: HTMLDivElement;
  /** Everything above the body; sticky as one block in page-scroll mode. */
  headerStackEl: HTMLDivElement;
  heights: RowHeights<TData>;
  /** The rendered body rows, by row id: whether each has its detail panel open. */
  rowPool: ReadonlyMap<string, { readonly expanded: boolean }>;
  /** Cards per gallery line: more than 1 only for a gallery of several cards per line. */
  galleryColumns(): number;
  /** Renders the body again (see DomRenderer.renderBody). */
  renderBody(mode: RenderBodyMode): void;
  setZoneVirtualPadding(padTop: number, padBottom: number): void;
  /** Moves the rendered detail panels to their rows' spacers (the padding above changed). */
  syncDetailOffsets(): void;
  /** Closes the context menu without moving focus: the rows it was opened on scrolled. */
  closeContextMenu(): void;
  /** The center columns' horizontal scroll offset. */
  getScrollLeft(): number;
  /** Scrolls the center columns sideways; the header and other zones follow. */
  setScrollLeft(left: number): void;
}

/**
 * The body's vertical scrolling: its own scroll position or the page's (`heightMode:
 * 'content'` without `maxHeight`), the stretch of a body taller than the browser lets an
 * element be (C83), the sticky header's inset and the window of virtual rows.
 */
export class Viewport<TData> {
  /**
   * Layout reads of page-scroll mode that only change with a resize or a layout option: the
   * scroll parent (null: the window), its top padding and the sticky header's `top` (null:
   * not read yet). Null when not read since the last `invalidatePageLayout`.
   */
  private pageLayout: {
    scrollParent: HTMLElement | null;
    paddingTop: number;
    headerTop: number | null;
  } | null = null;
  private renderedVirtualRange: RenderedVirtualRange = {
    start: 0,
    end: 0,
    virtualized: false,
  };
  /** How the rendered body maps scroll px onto row px: null until stretched (see C83). */
  private bodyStretch: ScrollStretch | null = null;
  /**
   * The content offset the grid last scrolled a stretched body to, and the body's `scrollTop`
   * after it. One scroll px holds several px of rows: reading the content offset back from
   * `scrollTop` (rounded by the browser) would land up to that many px off.
   */
  private stretchAnchor: { scrollTop: number; contentTop: number } | null = null;
  private scrollRafId: number | null = null;
  private pendingScrollTopValue: number | null = null;
  /** Content height without `maxHeight`: the page (or a scrolling ancestor) scrolls the rows. */
  private pageScroll = false;
  private pageScrollHandler: (() => void) | null = null;
  private nearEndRafId: number | null = null;
  private pageResizeHandler: (() => void) | null = null;
  private lastViewportHeight = 0;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: ViewportDeps<TData>,
  ) {}

  /** Content height without `maxHeight`: the page (or a scrolling ancestor) scrolls the rows. */
  isPageScroll(): boolean {
    return this.pageScroll;
  }

  /** Whether the rendered body is stretched. */
  isStretched(): boolean {
    return this.bodyStretch !== null;
  }

  /** Sets how the rendered body maps scroll px onto row px (the anchor is kept). */
  setStretch(stretch: ScrollStretch | null): void {
    this.bodyStretch = stretch;
  }

  /** The rendered range of displayed rows. */
  get renderedRange(): RenderedVirtualRange {
    return this.renderedVirtualRange;
  }

  setRenderedRange(range: RenderedVirtualRange): void {
    this.renderedVirtualRange = range;
  }

  /** The body shows no rows (an overlay): no window, no stretch. */
  resetWindow(): void {
    this.renderedVirtualRange = { start: 0, end: 0, virtualized: false };
    this.bodyStretch = null;
    this.stretchAnchor = null;
  }

  /** The scroll offset the body is being rendered for, while the DOM may not report it yet. */
  get pendingScrollTop(): number | null {
    return this.pendingScrollTopValue;
  }

  /** Renders the body for an explicit scroll offset (the DOM may not report it yet). */
  renderBodyAt(scrollTop: number, mode: RenderBodyMode = 'scroll'): void {
    this.pendingScrollTopValue = scrollTop;
    try {
      this.deps.renderBody(mode);
    } finally {
      this.pendingScrollTopValue = null;
    }
  }

  /**
   * Turns page scrolling on or off (see `applyLayout`): with it on, the grid listens to the
   * page's scrolling and resizing.
   */
  setPageScroll(pageScroll: boolean): void {
    if (pageScroll === this.pageScroll) return;
    this.pageScroll = pageScroll;
    if (pageScroll) {
      // Scroll events do not bubble; a capturing listener on the window sees the page and
      // any scrolling ancestor
      this.pageScrollHandler = () => {
        this.deps.closeContextMenu();
        this.rewindowIfNeeded();
        this.scheduleVisibleEndCheck();
      };
      this.pageResizeHandler = () => {
        // A responsive layout may change the scroll container's padding
        this.syncStickyInset();
        this.rewindowIfNeeded();
      };
      const signal = this.ctx.signal;
      window.addEventListener('scroll', this.pageScrollHandler, {
        capture: true,
        passive: true,
        signal,
      });
      window.addEventListener('resize', this.pageResizeHandler, { passive: true, signal });
    } else {
      this.removePageScrollListeners();
    }
  }

  private removePageScrollListeners(): void {
    if (!this.pageScrollHandler) return;
    window.removeEventListener('scroll', this.pageScrollHandler, { capture: true });
    if (this.pageResizeHandler) window.removeEventListener('resize', this.pageResizeHandler);
    this.pageScrollHandler = null;
    this.pageResizeHandler = null;
  }

  /**
   * Sets `--st-sticky-inset` to the top padding of the scroll container the sticky header
   * sticks in, which CSS would otherwise add to the header's `top`. The window has none.
   */
  syncStickyInset(): void {
    const rootEl = this.ctx.rootEl;
    // Called on everything that can move the grid or change its scroll container's layout
    this.invalidatePageLayout();
    const padding = rootEl.hasAttribute('data-st-sticky') ? this.readPageLayout().paddingTop : 0;
    const value = padding > 0 ? `${padding}px` : '';
    if (rootEl.style.getPropertyValue('--st-sticky-inset') === value) return;
    if (value) rootEl.style.setProperty('--st-sticky-inset', value);
    else rootEl.style.removeProperty('--st-sticky-inset');
  }

  /** The body viewport was resized to `height` px (floored). */
  handleBodyViewportResize(height: number): void {
    // A taller (or shorter) viewport needs a different set of virtual rows
    if (height !== this.lastViewportHeight) {
      this.lastViewportHeight = height;
      this.rewindowIfNeeded();
    }
  }

  /**
   * Offset of the body's visible top from its first row, in row px (also when the body is
   * stretched). With page scrolling (content height without `maxHeight`) that is how far the
   * page has scrolled past the body's top.
   */
  getBodyScrollTop(): number {
    if (!this.pageScroll) {
      const scrollTop = this.deps.bodyViewportEl.scrollTop;
      const stretch = this.bodyStretch;
      if (!stretch?.stretched) return scrollTop;
      const anchor = this.stretchAnchor;
      if (anchor && scrollTop === anchor.scrollTop) return anchor.contentTop;
      return scrollToContentOffset(scrollTop, stretch);
    }
    const view = this.getPageViewport();
    const rect = this.deps.bodyViewportEl.getBoundingClientRect();
    return Math.max(0, view.top + this.stickyHeaderHeight() - rect.top);
  }

  /** Height of the part of the page (or scroll container) the body can be seen through. */
  getBodyViewportHeight(): number {
    if (!this.pageScroll) return this.deps.bodyViewportEl.clientHeight || 480;
    const view = this.getPageViewport();
    return Math.max(1, view.height - this.stickyHeaderHeight()) || 480;
  }

  /** Height the sticky header covers at the top of the page viewport. */
  private stickyHeaderHeight(): number {
    if (!this.ctx.rootEl.hasAttribute('data-st-sticky')) return 0;
    const layout = this.readPageLayout();
    const headerStackEl = this.deps.headerStackEl;
    // Read after syncStickyInset, as its `top` subtracts the inset
    layout.headerTop ??= Number.parseFloat(getComputedStyle(headerStackEl).top) || 0;
    // A sticky `top` counts from the scroll container's content box, below its top padding
    return Math.max(0, layout.paddingTop + layout.headerTop + headerStackEl.offsetHeight);
  }

  /** The nearest scrolling ancestor (or the window) the grid scrolls with in page mode. */
  private getScrollParent(): HTMLElement | null {
    return this.readPageLayout().scrollParent;
  }

  /**
   * The page-scroll layout reads (see `pageLayout`), from the cache when it is still about
   * the grid's current place. Page scrolling reads them several times per frame; walking
   * the ancestors with getComputedStyle each time would cost a style read per ancestor.
   */
  private readPageLayout(): {
    scrollParent: HTMLElement | null;
    paddingTop: number;
    headerTop: number | null;
  } {
    const rootEl = this.ctx.rootEl;
    const cached = this.pageLayout;
    if (
      cached &&
      (cached.scrollParent ? cached.scrollParent.contains(rootEl) : rootEl.isConnected)
    ) {
      return cached;
    }
    const scrollParent = this.findScrollParent();
    const layout = {
      scrollParent,
      paddingTop: scrollParent
        ? Number.parseFloat(getComputedStyle(scrollParent).paddingTop) || 0
        : 0,
      headerTop: null,
    };
    // A grid outside the document has no layout to keep
    this.pageLayout = rootEl.isConnected ? layout : null;
    return layout;
  }

  /** Forgets the page-scroll layout reads: on resize and layout option changes. */
  invalidatePageLayout(): void {
    this.pageLayout = null;
  }

  private findScrollParent(): HTMLElement | null {
    let el = this.ctx.rootEl.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      const { overflowY } = getComputedStyle(el);
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return el;
      el = el.parentElement;
    }
    return null;
  }

  private getPageViewport(): { top: number; height: number } {
    const parent = this.getScrollParent();
    if (!parent) {
      return { top: 0, height: window.innerHeight || document.documentElement.clientHeight };
    }
    const rect = parent.getBoundingClientRect();
    return { top: rect.top + parent.clientTop, height: parent.clientHeight };
  }

  /** `api.getScrollPosition`. */
  getScrollPosition(): { top: number; left: number } {
    return { top: Math.round(this.getBodyScrollTop()), left: this.deps.getScrollLeft() };
  }

  /** `api.setScrollPosition`. */
  setScrollPosition(position: { top?: number; left?: number }): void {
    if (position.left !== undefined && Number.isFinite(position.left)) {
      this.deps.setScrollLeft(Math.max(0, position.left));
    }
    if (position.top !== undefined && Number.isFinite(position.top)) {
      this.scrollBodyTo(position.top);
    }
  }

  /**
   * Scrolls a displayed row (index on the current page) into view: see `ScrollAlign`.
   * False when there is no such row.
   */
  scrollRowIntoView(rowIndex: number, align: ScrollAlign): boolean {
    const heights = this.deps.heights;
    if (rowIndex < 0 || rowIndex >= this.deps.getDisplayedRows().length) return false;
    // The index may predate a page change or new data: measure against the current rows
    if (heights.index.getCount() !== this.deps.getDisplayedRows().length) {
      heights.rebuildHeightIndex(this.deps.getDisplayedRows());
    }
    const viewHeight = this.getBodyViewportHeight();
    const rowTop = heights.index.getRowOffset(rowIndex);
    const rowHeight = heights.index.getRowHeight(rowIndex) || heights.rowHeightPx;
    // In page-scroll mode the body's top may still be below the visible area (negative)
    const current = this.pageScroll ? this.getPageScrollPastBody() : this.getBodyScrollTop();
    let next: number;
    if (align === 'start') next = rowTop;
    else if (align === 'end') next = rowTop + rowHeight - viewHeight;
    else if (align === 'center') next = rowTop + rowHeight / 2 - viewHeight / 2;
    else if (rowTop >= current && rowTop + rowHeight <= current + viewHeight) return true;
    else next = rowTop < current ? rowTop : rowTop + rowHeight - viewHeight;
    this.scrollBodyTo(next, current);
    return true;
  }

  /**
   * Scrolls the least that brings a displayed row's own line (without its open detail panel)
   * into view, as the browser's focus scroll would. A line taller than the viewport that is
   * partly in view stays where it is, so moving focus along it doesn't jump.
   */
  revealRowLine(rowIndex: number): void {
    const heights = this.deps.heights;
    const rows = this.deps.getDisplayedRows();
    if (heights.index.getCount() !== rows.length) heights.rebuildHeightIndex(rows);
    const viewHeight = this.getBodyViewportHeight();
    const current = this.getBodyScrollTop();
    const top = heights.index.getRowOffset(rowIndex);
    let height = heights.index.getRowHeight(rowIndex) || heights.rowHeightPx;
    const id = rows[rowIndex]?.id;
    if (id !== undefined && this.deps.rowPool.get(id)?.expanded) {
      const detail = heights.detailHeight(id);
      height = Math.max(1, height - detail);
    }
    const bottom = top + height;
    let next: number;
    if (height > viewHeight) {
      if (top < current + viewHeight && bottom > current) return;
      next = top;
    } else if (top >= current && bottom <= current + viewHeight) {
      return;
    } else {
      next = top < current ? top : bottom - viewHeight;
    }
    this.scrollBodyTo(next, current);
  }

  /** Scrolls so the body shows from `top` px below its first row. */
  private scrollBodyTo(
    top: number,
    current = this.pageScroll ? this.getPageScrollPastBody() : this.getBodyScrollTop(),
  ): void {
    if (this.pageScroll) {
      // The page clamps it; the body may not start at the top of the page
      this.scrollPageBy(top - current);
      this.renderBodyAt(Math.max(0, this.getBodyScrollTop()), 'scroll');
      return;
    }
    const max = Math.max(
      0,
      this.deps.heights.index.getTotalHeight() - this.getBodyViewportHeight(),
    );
    const next = Math.min(max, Math.max(0, Math.round(top)));
    this.setBodyScrollTop(next);
    this.renderBodyAt(next, 'scroll');
  }

  /**
   * The stretch for a body laid out now: `virtualized` rows taller than the browser lets an
   * element be scroll through a capped height (C83). Never with page scrolling: the page's
   * own scroll position can't be remapped.
   */
  currentStretch(virtualized: boolean): ScrollStretch | null {
    if (this.pageScroll || !virtualized) return null;
    const stretch = computeScrollStretch(
      this.deps.heights.index.getTotalHeight(),
      this.getBodyViewportHeight(),
    );
    return stretch.stretched ? stretch : null;
  }

  /**
   * Scrolls the body (not the page) so its top shows `contentTop` px of rows, at scroll
   * position `scrollTop`: the same number unless the body is stretched.
   */
  setBodyScrollTop(
    contentTop: number,
    scrollTop = this.bodyStretch ? contentToScrollOffset(contentTop, this.bodyStretch) : contentTop,
  ): void {
    if (this.pageScroll) return;
    const bodyViewportEl = this.deps.bodyViewportEl;
    if (!this.bodyStretch) {
      this.stretchAnchor = null;
      bodyViewportEl.scrollTop = scrollTop;
      return;
    }
    // Most renders keep the position: don't write (and so scroll) for nothing
    if (Math.abs(bodyViewportEl.scrollTop - scrollTop) >= 0.5) {
      bodyViewportEl.scrollTop = scrollTop;
    }
    // The position as the browser keeps it (rounded): a scroll the user makes from there,
    // however small, reads as a new position
    this.stretchAnchor = { scrollTop: bodyViewportEl.scrollTop, contentTop };
  }

  /** Scrolls the body back to the first row (not the page in page-scroll mode). */
  resetBodyScroll(): void {
    this.setBodyScrollTop(0);
  }

  /** Like `getBodyScrollTop` in page-scroll mode, but negative while the body is below. */
  private getPageScrollPastBody(): number {
    const view = this.getPageViewport();
    const rect = this.deps.bodyViewportEl.getBoundingClientRect();
    return view.top + this.stickyHeaderHeight() - rect.top;
  }

  scrollPageBy(delta: number): void {
    if (Math.abs(delta) < 1) return;
    const parent = this.getScrollParent();
    if (parent) parent.scrollTop += delta;
    else window.scrollBy(0, delta);
  }

  computeVirtualWindow(
    rows: RowNode<TData>[],
    scrollTop = this.getBodyScrollTop(),
    reuseHeightIndex = false,
  ): VirtualWindow {
    const heights = this.deps.heights;
    const cfg = this.deps.getVirtualizationConfig();
    const rowHeight = heights.rowHeightPx;
    const totalRows = rows.length;
    if (!cfg.enabled || totalRows <= cfg.threshold) {
      if (!reuseHeightIndex) heights.rebuildHeightIndex(rows);
      return {
        start: 0,
        end: totalRows,
        virtualized: false,
        rowHeight,
        padTop: 0,
        padBottom: 0,
        clampedScrollTop: Math.max(0, scrollTop),
        scrollTop: Math.max(0, scrollTop),
        stretch: null,
      };
    }
    if (!reuseHeightIndex || heights.index.getCount() !== totalRows) {
      heights.rebuildHeightIndex(rows);
    }
    const range = heights.index.computeRange(scrollTop, this.getBodyViewportHeight(), cfg.overscan);
    const stretch = this.currentStretch(true);
    const galleryCols = this.deps.galleryColumns();
    if (galleryCols > 1) {
      // Whole lines of cards: the window starts and ends at a line, and a short last line
      // still takes a full line's height
      const n = galleryCols;
      const start = Math.floor(range.start / n) * n;
      const end = Math.min(totalRows, Math.ceil(range.end / n) * n);
      // A short last line takes a full line: once rendered it does so itself, before that
      // the padding holds the missing part (so the height stays the same near the end)
      const missing = end < totalRows ? (n - (totalRows % n)) % n : 0;
      // Lines stay whole: no trimming of a stretched window
      const win = stretchWindow(
        heights.index,
        {
          start,
          end,
          padTop: heights.index.getRowOffset(start),
          padBottom:
            heights.index.getTotalHeight() - heights.index.getRowOffset(end) + missing * rowHeight,
          clampedScrollTop: range.clampedScrollTop,
        },
        stretch,
        false,
      );
      return {
        ...win,
        virtualized: true,
        rowHeight,
        clampedScrollTop: range.clampedScrollTop,
        stretch,
      };
    }
    const win = stretchWindow(heights.index, range, stretch);
    return {
      ...win,
      virtualized: true,
      rowHeight,
      clampedScrollTop: range.clampedScrollTop,
      stretch,
    };
  }

  handleVerticalScroll(): void {
    this.deps.closeContextMenu();
    this.rewindowIfNeeded();
    this.scheduleVisibleEndCheck();
  }

  /** Reports the last visible row once per frame (see `onVisibleRowsEnd`). */
  scheduleVisibleEndCheck(): void {
    if (this.nearEndRafId !== null || !this.deps.wantsVisibleRowsEnd()) return;
    this.nearEndRafId = requestAnimationFrame(() => {
      this.nearEndRafId = null;
      this.reportVisibleRowsEnd();
    });
  }

  private reportVisibleRowsEnd(): void {
    if (this.ctx.isDestroyed() || this.deps.getLoading()) return;
    const rowCount = this.deps.getDisplayedRows().length;
    if (rowCount === 0) {
      this.deps.onVisibleRowsEnd(-1, 0);
      return;
    }
    const heights = this.deps.heights;
    if (heights.index.getCount() !== rowCount) return;
    const top = this.pageScroll ? this.getPageScrollPastBody() : this.getBodyScrollTop();
    const bottom = top + this.getBodyViewportHeight();
    // In page-scroll mode the body can still be below the fold
    if (bottom <= 0) return;
    const last = heights.index.findRowAtOffset(Math.max(0, bottom - 1));
    this.deps.onVisibleRowsEnd(last, rowCount);
  }

  /** Re-renders the body when the visible row range changed (scroll or viewport resize). */
  rewindowIfNeeded(): void {
    if (!this.renderedVirtualRange.virtualized) return;
    if (this.scrollRafId !== null) return;
    this.scrollRafId = requestAnimationFrame(() => {
      this.scrollRafId = null;
      const rows = this.deps.getDisplayedRows();
      const next = this.computeVirtualWindow(rows, this.getBodyScrollTop(), true);
      if (
        next.start !== this.renderedVirtualRange.start ||
        next.end !== this.renderedVirtualRange.end ||
        !next.stretch !== !this.bodyStretch
      ) {
        this.deps.renderBody('scroll');
      } else if (next.stretch) {
        // Stretched, a scroll px moves the rows further than one px: the same rows move up
        this.bodyStretch = next.stretch;
        this.deps.setZoneVirtualPadding(next.padTop, next.padBottom);
        // A resized viewport maps the same rows to another scroll position
        this.setBodyScrollTop(next.clampedScrollTop, next.scrollTop);
        this.deps.syncDetailOffsets();
      }
    });
  }

  /** Cancels the scroll and visible-end frames still to come (destroy). */
  cancelFrames(): void {
    if (this.scrollRafId !== null) cancelAnimationFrame(this.scrollRafId);
    if (this.nearEndRafId !== null) cancelAnimationFrame(this.nearEndRafId);
  }

  /** Removes the page-scroll listeners (destroy). */
  destroy(): void {
    this.removePageScrollListeners();
  }
}
