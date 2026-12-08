/**
 * Fenwick-tree (Binary Indexed Tree) offset index for variable-height virtual scrolling.
 *
 * Stores one total slot height per displayed row (row height + expanded detail height if any),
 * supporting:
 * - O(n) initial build (under 1ms for 100k rows)
 * - O(log n) single-row height update
 * - O(log n) prefix-sum offset lookup (`getRowOffset`)
 * - O(log n) offset-to-row-index binary lifting (`findRowAtOffset`)
 * - Clamped visible window calculation (`computeRange`)
 */
export interface VirtualRangeResult {
  start: number;
  end: number;
  padTop: number;
  padBottom: number;
  totalHeight: number;
  clampedScrollTop: number;
}

export class VirtualHeightIndex {
  private count = 0;
  private heights = new Float64Array(0);
  /** 1-indexed Fenwick tree of `heights`. */
  private bit = new Float64Array(1);
  private totalHeight = 0;
  /** Highest power of two <= count, cached for O(log n) binary lifting. */
  private maxPow2 = 1;

  getCount(): number {
    return this.count;
  }

  getTotalHeight(): number {
    return this.totalHeight;
  }

  getRowHeight(index: number): number {
    if (index < 0 || index >= this.count) return 0;
    return this.heights[index]!;
  }

  /**
   * Rebuilds the height index in O(n) for `count` rows using `heightForIndex(i)`.
   */
  build(count: number, heightForIndex: (index: number) => number): void {
    this.count = Math.max(0, count);
    if (this.heights.length < this.count) {
      this.heights = new Float64Array(this.count);
      this.bit = new Float64Array(this.count + 1);
    } else {
      this.bit.fill(0, 0, this.count + 1);
    }

    let total = 0;
    for (let i = 0; i < this.count; i++) {
      const h = Math.max(1, heightForIndex(i));
      this.heights[i] = h;
      total += h;
      const idx = i + 1;
      this.bit[idx] = this.bit[idx]! + h;
      const parent = idx + (idx & -idx);
      if (parent <= this.count) {
        this.bit[parent] = this.bit[parent]! + this.bit[idx]!;
      }
    }

    this.totalHeight = total;
    let p = 1;
    while (p * 2 <= this.count) p *= 2;
    this.maxPow2 = p;
  }

  /**
   * Updates row `index`'s height in O(log n). Returns `delta = newHeight - oldHeight`.
   */
  updateHeight(index: number, nextHeight: number): number {
    if (index < 0 || index >= this.count) return 0;
    const clamped = Math.max(1, nextHeight);
    const prev = this.heights[index]!;
    const delta = clamped - prev;
    if (delta === 0) return 0;

    this.heights[index] = clamped;
    this.totalHeight += delta;
    for (let i = index + 1; i <= this.count; i += i & -i) {
      this.bit[i] = this.bit[i]! + delta;
    }
    return delta;
  }

  /**
   * Sum of heights of rows `[0 .. index - 1]` (i.e. top pixel offset of row `index`).
   * For `index >= count`, returns `totalHeight`.
   */
  getRowOffset(index: number): number {
    if (index <= 0 || this.count === 0) return 0;
    if (index >= this.count) return this.totalHeight;
    let sum = 0;
    for (let i = index; i > 0; i -= i & -i) {
      sum += this.bit[i]!;
    }
    return sum;
  }

  /**
   * Returns the index of the row spanning `offset` (largest `i` with `getRowOffset(i) <= offset`),
   * clamped to `[0, count - 1]`. Returns 0 when empty.
   */
  findRowAtOffset(offset: number): number {
    if (this.count === 0 || offset <= 0) return 0;
    if (offset >= this.totalHeight) return this.count - 1;

    // Binary lifting: find largest prefix length `pos` with prefixSum(pos) <= offset.
    // Because all heights >= 1, row `pos` starts at prefixSum(pos) <= offset and ends > offset.
    let pos = 0;
    let acc = 0;
    for (let step = this.maxPow2; step > 0; step >>= 1) {
      const next = pos + step;
      if (next <= this.count && acc + this.bit[next]! <= offset) {
        acc += this.bit[next]!;
        pos = next;
      }
    }
    return Math.min(this.count - 1, pos);
  }

  /**
   * Computes the visible row range `[start, end)` and top/bottom padding for `scrollTop`.
   * Clamps `scrollTop` to `[0, max(0, totalHeight - viewportHeight)]` so a stale scroll
   * offset (e.g. after filtering shrinks the dataset) never renders a blank viewport.
   */
  computeRange(scrollTop: number, viewportHeight: number, overscan: number): VirtualRangeResult {
    if (this.count === 0) {
      return {
        start: 0,
        end: 0,
        padTop: 0,
        padBottom: 0,
        totalHeight: 0,
        clampedScrollTop: 0,
      };
    }

    const safeViewport = Math.max(1, viewportHeight);
    const maxScrollTop = Math.max(0, this.totalHeight - safeViewport);
    const clampedScrollTop = Math.min(Math.max(0, scrollTop), maxScrollTop);

    const firstVisible = this.findRowAtOffset(clampedScrollTop);
    const lastVisible = this.findRowAtOffset(clampedScrollTop + safeViewport);

    const start = Math.max(0, firstVisible - overscan);
    // Keep +1 past lastVisible so a partially visible bottom row is always covered
    const end = Math.min(this.count, lastVisible + 1 + overscan);
    const padTop = this.getRowOffset(start);
    const endOffset = this.getRowOffset(end);
    const padBottom = Math.max(0, this.totalHeight - endOffset);

    return {
      start,
      end,
      padTop,
      padBottom,
      totalHeight: this.totalHeight,
      clampedScrollTop,
    };
  }
}

/**
 * Tallest body (px) the grid lays out. Browsers cap element heights (about 17.9M px in
 * Firefox, 33.5M px in Chromium and WebKit), so rows past that could never be scrolled to.
 * Taller rows make the body "stretched": see `computeScrollStretch`.
 */
export const MAX_BODY_SCROLL_HEIGHT = 15_000_000;

/**
 * Scroll pixels at each end of a stretched body that scroll one to one with the rows, so a
 * window of rows near either end always fits between the body's top and bottom.
 */
export const STRETCH_EDGE = 10_000;

/**
 * How a body's scroll position (scroll px) maps onto the rows' own offsets (content px).
 *
 * Unstretched, both are the same. Stretched (rows taller than the cap), the body is
 * `scrollHeight` tall and the scroll range maps onto the content range: one to one for the
 * first and last `edge` px, linearly in between, so the last scroll position shows the last
 * row. The rendered rows are placed relative to the viewport (see `stretchWindow`).
 */
export interface ScrollStretch {
  stretched: boolean;
  /** Height of all rows (content px). */
  contentHeight: number;
  /** Height the body scrolls through (scroll px): `contentHeight`, capped. */
  scrollHeight: number;
  viewportHeight: number;
  /** Scroll px at each end that map one to one. */
  edge: number;
}

/** The stretch for `contentHeight` px of rows seen through `viewportHeight` px. */
export function computeScrollStretch(
  contentHeight: number,
  viewportHeight: number,
  maxHeight = MAX_BODY_SCROLL_HEIGHT,
  edge = STRETCH_EDGE,
): ScrollStretch {
  const viewport = Math.max(1, viewportHeight);
  const maxScroll = maxHeight - viewport;
  const stretched = contentHeight > maxHeight && maxScroll > 2 * edge;
  return {
    stretched,
    contentHeight,
    scrollHeight: stretched ? maxHeight : contentHeight,
    viewportHeight: viewport,
    edge,
  };
}

/**
 * Content offset shown at scroll position `scrollTop`. The identity (unclamped) when
 * unstretched; stretched, clamped to the scroll range.
 */
export function scrollToContentOffset(scrollTop: number, s: ScrollStretch): number {
  if (!s.stretched) return scrollTop;
  const maxScroll = s.scrollHeight - s.viewportHeight;
  const maxContent = s.contentHeight - s.viewportHeight;
  const p = Math.min(Math.max(0, scrollTop), maxScroll);
  if (p <= s.edge) return p;
  if (p >= maxScroll - s.edge) return p + (maxContent - maxScroll);
  return s.edge + ((p - s.edge) * (maxContent - 2 * s.edge)) / (maxScroll - 2 * s.edge);
}

/** Inverse of `scrollToContentOffset`: the scroll position that shows content offset `top`. */
export function contentToScrollOffset(top: number, s: ScrollStretch): number {
  if (!s.stretched) return top;
  const maxScroll = s.scrollHeight - s.viewportHeight;
  const maxContent = s.contentHeight - s.viewportHeight;
  const c = Math.min(Math.max(0, top), maxContent);
  if (c <= s.edge) return c;
  if (c >= maxContent - s.edge) return c - (maxContent - maxScroll);
  return s.edge + ((c - s.edge) * (maxScroll - 2 * s.edge)) / (maxContent - 2 * s.edge);
}

/**
 * Lays out a window of rows for a (possibly stretched) body: the padding above and below
 * the rendered rows, in scroll px, and the scroll position. `win` is in content px, as
 * `computeRange` returns it (`clampedScrollTop` is the content offset at the viewport top).
 *
 * Stretched, the rows are placed so the viewport shows them at their content offsets, and
 * the paddings add up to `scrollHeight`. Overscan rows that would reach past the body's top
 * or bottom are left out (unless `trim` is false, for a window that must stay as it is).
 * Unstretched (or `s` null), the window comes back unchanged.
 */
export function stretchWindow(
  index: VirtualHeightIndex,
  win: Pick<VirtualRangeResult, 'start' | 'end' | 'padTop' | 'padBottom' | 'clampedScrollTop'>,
  s: ScrollStretch | null,
  trim = true,
): { start: number; end: number; padTop: number; padBottom: number; scrollTop: number } {
  let { start, end } = win;
  if (!s?.stretched) {
    return {
      start,
      end,
      padTop: win.padTop,
      padBottom: win.padBottom,
      scrollTop: win.clampedScrollTop,
    };
  }
  const scrollTop = contentToScrollOffset(win.clampedScrollTop, s);
  // How far the rows move up: content px above the viewport top that the scroll px don't hold
  const shift = win.clampedScrollTop - scrollTop;
  let padTop = win.padTop - shift;
  let padBottom = win.padBottom + shift - (s.contentHeight - s.scrollHeight);
  if (trim) {
    const firstVisible = index.findRowAtOffset(win.clampedScrollTop);
    const lastVisible = index.findRowAtOffset(win.clampedScrollTop + s.viewportHeight);
    while (padTop < 0 && start < firstVisible) {
      padTop += index.getRowHeight(start);
      start++;
    }
    while (padBottom < 0 && end > lastVisible + 1) {
      end--;
      padBottom += index.getRowHeight(end);
    }
  }
  if (padTop < 0) {
    // A row taller than the edge: it moves down a little, the body keeps its height
    padBottom += padTop;
    padTop = 0;
  }
  return { start, end, padTop, padBottom: Math.max(0, padBottom), scrollTop };
}
