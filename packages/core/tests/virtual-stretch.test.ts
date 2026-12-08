import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';
import {
  computeScrollStretch,
  contentToScrollOffset,
  MAX_BODY_SCROLL_HEIGHT,
  type ScrollStretch,
  scrollToContentOffset,
  stretchWindow,
  VirtualHeightIndex,
} from '../src/renderer/virtual-height-index.js';

// C83: browsers cap element heights (about 17.9M px in Firefox, 33.5M px in Chromium and
// WebKit). Past MAX_BODY_SCROLL_HEIGHT the body is "stretched": its scroll height is capped
// and a scroll position maps onto the rows' own (content) offsets.

const VIEWPORT = 600;

function bigIndex(): VirtualHeightIndex {
  const idx = new VirtualHeightIndex();
  idx.build(2_000_000, () => 32);
  return idx;
}

/** Physical top of row `i` in a window laid out with padding. */
function physicalRowTop(
  idx: VirtualHeightIndex,
  win: { start: number; padTop: number },
  i: number,
) {
  return win.padTop + idx.getRowOffset(i) - idx.getRowOffset(win.start);
}

describe('scroll stretching (pure mapping)', () => {
  it('caps the scroll height of 2M rows x 32px', () => {
    const idx = bigIndex();
    const s = computeScrollStretch(idx.getTotalHeight(), VIEWPORT);
    expect(idx.getTotalHeight()).toBe(64_000_000);
    expect(s.stretched).toBe(true);
    expect(s.scrollHeight).toBeLessThanOrEqual(MAX_BODY_SCROLL_HEIGHT);
    expect(s.contentHeight).toBe(64_000_000);
  });

  it('is the identity below the cap', () => {
    const s = computeScrollStretch(1_000_000, VIEWPORT);
    expect(s.stretched).toBe(false);
    expect(s.scrollHeight).toBe(1_000_000);
    for (const v of [0, 1, 1234.5, 999_400, 2_000_000]) {
      expect(scrollToContentOffset(v, s)).toBe(v);
      expect(contentToScrollOffset(v, s)).toBe(v);
    }
  });

  it('maps the maximum scroll position to the last row', () => {
    const idx = bigIndex();
    const s = computeScrollStretch(idx.getTotalHeight(), VIEWPORT);
    const maxScroll = s.scrollHeight - VIEWPORT;
    const maxContent = s.contentHeight - VIEWPORT;
    expect(scrollToContentOffset(maxScroll, s)).toBe(maxContent);
    expect(contentToScrollOffset(maxContent, s)).toBe(maxScroll);
    // Past the end clamps to the end
    expect(scrollToContentOffset(maxScroll + 5000, s)).toBe(maxContent);
    const range = idx.computeRange(scrollToContentOffset(maxScroll, s), VIEWPORT, 6);
    expect(range.end).toBe(2_000_000);
    const win = stretchWindow(idx, range, s);
    expect(win.end).toBe(2_000_000);
    expect(win.scrollTop).toBe(maxScroll);
    // The last row ends at the bottom of the capped body
    expect(physicalRowTop(idx, win, 2_000_000)).toBe(s.scrollHeight);
    expect(win.padBottom).toBe(0);
  });

  it('is monotonic and invertible, also through whole-pixel scroll positions', () => {
    const idx = bigIndex();
    const s = computeScrollStretch(idx.getTotalHeight(), VIEWPORT);
    const maxScroll = s.scrollHeight - VIEWPORT;
    const ratio = (s.contentHeight - VIEWPORT) / maxScroll;
    let prev = -1;
    for (let p = 0; p <= maxScroll; p += 997) {
      const c = scrollToContentOffset(p, s);
      expect(c).toBeGreaterThanOrEqual(prev);
      prev = c;
      expect(contentToScrollOffset(c, s)).toBeCloseTo(p, 6);
    }
    let prevScroll = -1;
    for (let c = 0; c <= s.contentHeight - VIEWPORT; c += 31_337) {
      const p = contentToScrollOffset(c, s);
      expect(p).toBeGreaterThanOrEqual(prevScroll);
      prevScroll = p;
      // A browser keeps whole (or device) pixels: off by at most one pixel's worth of rows
      const back = scrollToContentOffset(Math.round(p), s);
      expect(Math.abs(back - c)).toBeLessThanOrEqual(ratio);
    }
  });

  it('lays out every window inside the capped body, with the rows where the viewport shows them', () => {
    const idx = bigIndex();
    const s: ScrollStretch = computeScrollStretch(idx.getTotalHeight(), VIEWPORT);
    const maxScroll = s.scrollHeight - VIEWPORT;
    const positions = [
      ...Array.from({ length: 400 }, (_, i) => i),
      9_990,
      10_010,
      123_456,
      7_000_000,
      maxScroll - 10_010,
      maxScroll - 9_990,
      ...Array.from({ length: 400 }, (_, i) => maxScroll - i),
    ];
    for (const p of positions) {
      const content = scrollToContentOffset(p, s);
      const range = idx.computeRange(content, VIEWPORT, 6);
      const win = stretchWindow(idx, range, s);
      expect(win.padTop).toBeGreaterThanOrEqual(0);
      expect(win.padBottom).toBeGreaterThanOrEqual(0);
      const rendered = idx.getRowOffset(win.end) - idx.getRowOffset(win.start);
      expect(win.padTop + rendered + win.padBottom).toBeCloseTo(s.scrollHeight, 3);
      expect(win.scrollTop).toBeCloseTo(p, 6);
      // The row at the viewport top is drawn where the content offset says it is
      const first = idx.findRowAtOffset(range.clampedScrollTop);
      expect(first).toBeGreaterThanOrEqual(win.start);
      expect(first).toBeLessThan(win.end);
      expect(physicalRowTop(idx, win, first) - win.scrollTop).toBeCloseTo(
        idx.getRowOffset(first) - range.clampedScrollTop,
        3,
      );
      // And the rows reach the viewport bottom
      expect(physicalRowTop(idx, win, win.end)).toBeGreaterThanOrEqual(
        Math.min(win.scrollTop + VIEWPORT, s.scrollHeight) - 0.001,
      );
    }
  });

  it('leaves an unstretched window as it is', () => {
    const idx = new VirtualHeightIndex();
    idx.build(10_000, () => 40);
    const s = computeScrollStretch(idx.getTotalHeight(), VIEWPORT);
    const range = idx.computeRange(20_000, VIEWPORT, 6);
    const win = stretchWindow(idx, range, s);
    expect(win).toEqual({
      start: range.start,
      end: range.end,
      padTop: range.padTop,
      padBottom: range.padBottom,
      scrollTop: range.clampedScrollTop,
    });
  });
});

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function px(value: string): number {
  return value ? Number.parseFloat(value) : 0;
}

/** Taller than a row, so a row fits in view. */
const GRID_VIEWPORT = 2400;

/** 20k rows of 1000px: 20M px of rows, past the cap. */
function tallGrid() {
  const el = host();
  const rows = Array.from({ length: 20_000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
  const api = createGrid(el, {
    columnDefs: [{ field: 'name', width: 200 }],
    rowData: rows,
    getRowId: ({ data }) => String(data.id),
    rowHeight: 1000,
    virtualization: { enabled: true, overscan: 2, threshold: 50 },
  });
  const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: GRID_VIEWPORT, configurable: true });
  const center = el.querySelector('.st-body-center-inner') as HTMLElement;
  const layoutHeight = () =>
    px(center.style.paddingTop) +
    center.querySelectorAll('[data-st-row-id]').length * 1000 +
    px(center.style.paddingBottom);
  return { el, api, viewport, center, layoutHeight };
}

describe('scroll stretching in the grid', () => {
  it('keeps the body no taller than the cap', () => {
    const { api, layoutHeight } = tallGrid();
    api.refreshCells();
    expect(layoutHeight()).toBeLessThanOrEqual(MAX_BODY_SCROLL_HEIGHT);
    api.destroy();
  });

  it('reaches the last row with Ctrl+End, inside the capped body', () => {
    const { el, api, viewport, center, layoutHeight } = tallGrid();
    const firstCell = el.querySelector(
      '[data-st-row-index="0"][data-st-col-index="0"]',
    ) as HTMLElement;
    firstCell.focus();
    firstCell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', ctrlKey: true, bubbles: true }),
    );
    const lastCell = el.querySelector('[data-st-row-index="19999"][data-st-col-index="0"]');
    expect(lastCell).not.toBeNull();
    expect(document.activeElement).toBe(lastCell);
    expect(viewport.scrollTop).toBeLessThanOrEqual(MAX_BODY_SCROLL_HEIGHT - GRID_VIEWPORT);
    expect(layoutHeight()).toBeLessThanOrEqual(MAX_BODY_SCROLL_HEIGHT);
    // The last row sits at the bottom of the viewport
    const rowsAbove = [...center.querySelectorAll('[data-st-row-id]')].indexOf(
      center.querySelector('[data-st-row-id="19999"]')!,
    );
    expect(px(center.style.paddingTop) + rowsAbove * 1000 + 1000).toBeCloseTo(
      viewport.scrollTop + GRID_VIEWPORT,
      3,
    );
    // Positions stay in row pixels
    expect(api.getScrollPosition().top).toBe(20_000 * 1000 - GRID_VIEWPORT);
    api.destroy();
  });

  it('renders the last row when the scrollbar is dragged to the end', () => {
    const { el, api, viewport, layoutHeight } = tallGrid();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    viewport.scrollTop = layoutHeight() - GRID_VIEWPORT;
    viewport.dispatchEvent(new Event('scroll'));
    expect(el.querySelector('[data-st-row-id="19999"]')).not.toBeNull();
    expect(layoutHeight()).toBeLessThanOrEqual(MAX_BODY_SCROLL_HEIGHT);
    api.destroy();
  });

  it('moves the rows on every scroll, also when the window keeps the same rows', () => {
    const { api, viewport, center } = tallGrid();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    api.ensureIndexVisible(10_000, 'start');
    const top = viewport.scrollTop;
    const before = px(center.style.paddingTop);
    const firstId = center.querySelector('[data-st-row-id]')?.getAttribute('data-st-row-id');
    // Less than a row's worth of content: the same rows stay, shifted up
    viewport.scrollTop = top + 10;
    viewport.dispatchEvent(new Event('scroll'));
    expect(center.querySelector('[data-st-row-id]')?.getAttribute('data-st-row-id')).toBe(firstId);
    const shifted = before - px(center.style.paddingTop);
    // Ten physical pixels show more than ten pixels of rows
    expect(shifted).toBeGreaterThan(0);
    expect(api.getScrollPosition().top - 10_000 * 1000).toBeGreaterThan(10);
    api.destroy();
  });

  it('scrolls a stretched body itself when the arrow keys move focus off screen', () => {
    // The browser's own focus scroll moves the body in scroll px, which a stretched body
    // turns into more px of rows: the grid reveals the row itself, in row px
    const { el, api } = tallGrid();
    api.ensureIndexVisible(10_000, 'start');
    const cell = el.querySelector(
      '[data-st-row-index="10000"][data-st-col-index="0"]',
    ) as HTMLElement;
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');
    cell.focus();
    for (let i = 0; i < 3; i++) {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
      );
    }
    const next = el.querySelector('[data-st-row-index="10003"][data-st-col-index="0"]');
    expect(document.activeElement).toBe(next);
    // Row 10003 ends at 10_004_000: the least scroll that shows it
    expect(api.getScrollPosition().top).toBe(10_004_000 - GRID_VIEWPORT);
    const lastCall = focusSpy.mock.calls.at(-1);
    expect(lastCall?.[0]).toEqual({ preventScroll: true });
    api.destroy();
  });

  it('keeps the rows in view in place when a row above them opens its detail', () => {
    const el = host();
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const api = createGrid(el, {
      columnDefs: [{ field: 'name', width: 200 }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      rowHeight: 1000,
      masterDetail: true,
      detailRowHeight: 500,
      detailCellRenderer: ({ data }) => `Detail ${data.id}`,
      virtualization: { enabled: true, overscan: 2, threshold: 50 },
    });
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: GRID_VIEWPORT, configurable: true });
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    api.ensureIndexVisible(10_000, 'start');
    expect(api.getScrollPosition().top).toBe(10_000_000);
    api.setRowExpanded('5', true);
    // Row 10000 is still at the top, 500px further down the rows
    expect(api.getScrollPosition().top).toBe(10_000_500);
    const ids = [...center.querySelectorAll('[data-st-row-id]')].map((r) =>
      r.getAttribute('data-st-row-id'),
    );
    const above = ids.indexOf('10000');
    expect(above).toBeGreaterThanOrEqual(0);
    expect(px(center.style.paddingTop) + above * 1000).toBeCloseTo(viewport.scrollTop, 3);
    expect(
      px(center.style.paddingTop) + ids.length * 1000 + px(center.style.paddingBottom),
    ).toBeLessThanOrEqual(MAX_BODY_SCROLL_HEIGHT);
    api.destroy();
  });

  it('keeps a scroll of less than a pixel the user made', () => {
    const { api, viewport } = tallGrid();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    api.ensureIndexVisible(10_000, 'start');
    const top = viewport.scrollTop;
    viewport.scrollTop = top + 0.6;
    viewport.dispatchEvent(new Event('scroll'));
    expect(viewport.scrollTop).toBe(top + 0.6);
    expect(api.getScrollPosition().top).toBeGreaterThan(10_000_000);
    api.destroy();
  });

  it('keeps a row taller than the viewport where it is while focus moves along it', () => {
    const { el, api, viewport } = tallGrid();
    Object.defineProperty(viewport, 'clientHeight', { value: 600, configurable: true });
    const firstCell = el.querySelector(
      '[data-st-row-index="0"][data-st-col-index="0"]',
    ) as HTMLElement;
    firstCell.focus();
    firstCell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', ctrlKey: true, bubbles: true }),
    );
    expect(api.getScrollPosition().top).toBe(20_000 * 1000 - 600);
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowLeft']) {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      );
      expect(api.getScrollPosition().top).toBe(20_000 * 1000 - 600);
    }
    api.destroy();
  });

  it('keeps the top row in place when a detail panel in view measures taller', () => {
    const el = host();
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const api = createGrid(el, {
      columnDefs: [{ field: 'name', width: 200 }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      rowHeight: 1000,
      masterDetail: true,
      detailCellRenderer: ({ data }) => `Detail ${data.id}`,
      virtualization: { enabled: true, overscan: 2, threshold: 50 },
    });
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: GRID_VIEWPORT, configurable: true });
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    // Detail panels measure 700px, not the 110px estimate
    const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')!;
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('st-detail-row') ? 700 : offsetHeight.get!.call(this);
      },
    });
    try {
      api.ensureIndexVisible(10_000, 'start');
      api.setRowExpanded('10001', true);
      expect(api.getScrollPosition().top).toBe(10_000_000);
      const ids = [...center.querySelectorAll('[data-st-row-id]')].map((r) =>
        r.getAttribute('data-st-row-id'),
      );
      const spacers = center.querySelectorAll('.st-detail-spacer');
      expect(spacers.length).toBe(1);
      expect((spacers[0] as HTMLElement).style.height).toBe('700px');
      // Row 10000 is drawn at the viewport top
      const above = ids.indexOf('10000');
      expect(px(center.style.paddingTop) + above * 1000).toBeCloseTo(viewport.scrollTop, 3);
      expect(
        px(center.style.paddingTop) + ids.length * 1000 + 700 + px(center.style.paddingBottom),
      ).toBeCloseTo(MAX_BODY_SCROLL_HEIGHT, 3);
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
    }
    api.destroy();
  });

  it('keeps ensureIndexVisible exact in row pixels', () => {
    const { api } = tallGrid();
    api.ensureIndexVisible(12_345, 'start');
    expect(api.getScrollPosition().top).toBe(12_345 * 1000);
    api.setScrollPosition({ top: 7_654_321 });
    expect(api.getScrollPosition().top).toBe(7_654_321);
    api.destroy();
  });
});
