import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ComponentMountAdapter, createGrid } from '../src/index.js';
import { VirtualHeightIndex } from '../src/renderer/virtual-height-index.js';
import { COLS, makeHost, type Product } from './fixtures/products.js';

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
  vi.useRealTimers();
});

function setViewportHeight(el: HTMLElement, height: number): HTMLDivElement {
  const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: height, configurable: true });
  return viewport;
}

function triggerScroll(viewport: HTMLDivElement, scrollTop: number): void {
  viewport.scrollTop = scrollTop;
  viewport.dispatchEvent(new Event('scroll'));
}

describe('VirtualHeightIndex', () => {
  it('computes prefix sums, updates, and binary-lifting offset lookups across uneven heights', () => {
    const idx = new VirtualHeightIndex();
    // Heights: [40, 100, 40, 200, 40] -> offsets: [0, 40, 140, 180, 380], total = 420
    const heights = [40, 100, 40, 200, 40];
    idx.build(heights.length, (i) => heights[i]!);

    expect(idx.getTotalHeight()).toBe(420);
    expect(idx.getRowOffset(0)).toBe(0);
    expect(idx.getRowOffset(1)).toBe(40);
    expect(idx.getRowOffset(2)).toBe(140);
    expect(idx.getRowOffset(3)).toBe(180);
    expect(idx.getRowOffset(4)).toBe(380);
    expect(idx.getRowOffset(5)).toBe(420);

    expect(idx.findRowAtOffset(0)).toBe(0);
    expect(idx.findRowAtOffset(39)).toBe(0);
    expect(idx.findRowAtOffset(40)).toBe(1);
    expect(idx.findRowAtOffset(139)).toBe(1);
    expect(idx.findRowAtOffset(140)).toBe(2);
    expect(idx.findRowAtOffset(180)).toBe(3);
    expect(idx.findRowAtOffset(379)).toBe(3);
    expect(idx.findRowAtOffset(380)).toBe(4);
    expect(idx.findRowAtOffset(999)).toBe(4);

    // Update row 1 from 100 -> 160 (+60)
    expect(idx.updateHeight(1, 160)).toBe(60);
    expect(idx.getTotalHeight()).toBe(480);
    expect(idx.getRowOffset(2)).toBe(200);
    expect(idx.getRowOffset(3)).toBe(240);
    expect(idx.findRowAtOffset(199)).toBe(1);
    expect(idx.findRowAtOffset(200)).toBe(2);
  });

  it('clamps stale scrollTop and covers the last row at the bottom for 10k variable rows', () => {
    const idx = new VirtualHeightIndex();
    idx.build(10_000, (i) => (i % 10 === 0 ? 120 : 40));
    const total = idx.getTotalHeight();
    expect(total).toBe(1000 * 120 + 9000 * 40);

    const atBottom = idx.computeRange(total + 5000, 480, 6);
    expect(atBottom.end).toBe(10_000);
    expect(atBottom.padBottom).toBe(0);
    expect(atBottom.start).toBeLessThan(10_000 - 5);
    expect(atBottom.padTop).toBe(idx.getRowOffset(atBottom.start));
  });

  // Ported from the removed `computeVirtualRange` helper (C19): these guard the windowing path
  // the renderer actually uses.
  describe('computeRange with uniform rows', () => {
    const viewport = 560;
    const overscan = 8;
    function uniform(count: number): VirtualHeightIndex {
      const idx = new VirtualHeightIndex();
      idx.build(count, () => 40);
      return idx;
    }

    it('covers the last rows when scrolled to the bottom', () => {
      // 1000 rows, viewport shows 14; max scrollTop is 1000*40-560 = 39440
      const range = uniform(1000).computeRange(39_440, viewport, overscan);
      expect(range.end).toBe(1000);
      expect(range.start).toBeLessThanOrEqual(986);
      expect(range.padBottom).toBe(0);
    });

    it('clamps a stale scroll offset to the new row count', () => {
      // A filter shrank 1000 rows to 271 while scrollTop was 20000.
      const range = uniform(271).computeRange(20_000, viewport, overscan);
      expect(range.clampedScrollTop).toBe(271 * 40 - viewport);
      expect(range.end).toBe(271);
      expect(range.start).toBeLessThanOrEqual(271 - 14);
      expect(range.padBottom).toBe(0);
    });

    it('renders every row of a list shorter than the viewport, even with a stale offset', () => {
      for (const scrollTop of [0, 20_000]) {
        const range = uniform(5).computeRange(scrollTop, viewport, overscan);
        expect(range).toEqual({
          start: 0,
          end: 5,
          padTop: 0,
          padBottom: 0,
          totalHeight: 200,
          clampedScrollTop: 0,
        });
      }
    });

    it('starts at 0 at the top', () => {
      const range = uniform(1000).computeRange(0, viewport, overscan);
      expect(range.start).toBe(0);
      expect(range.end).toBe(23);
      expect(range.padTop).toBe(0);
    });

    it('is the only windowing implementation (the duplicate helper is gone)', async () => {
      const mod: Record<string, unknown> = await import('../src/renderer/dom-renderer.js');
      expect(mod.computeVirtualRange).toBeUndefined();
    });
  });
});

describe('keyed row pool during virtual scrolling (#2)', () => {
  it('reuses staying row DOM nodes and only mutates entering/leaving edges on scroll', async () => {
    const el = host();
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      id: i,
      name: `User ${i}`,
      score: i * 10,
    }));

    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', pinned: 'left', width: 80 },
        { field: 'name', width: 160 },
        { field: 'score', pinned: 'right', width: 100 },
      ],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });

    const viewport = setViewportHeight(el, 400); // 10 visible + 4 overscan -> [0..15)
    // Trigger initial render at 400px viewport
    api.refreshCells();

    const leftZone = el.querySelector('.st-body-left') as HTMLElement;
    const centerZone = el.querySelector('.st-body-center-inner') as HTMLElement;
    const rightZone = el.querySelector('.st-body-right') as HTMLElement;

    const stayingRowLeftBefore = leftZone.querySelector('[data-st-row-id="8"]');
    const stayingRowCenterBefore = centerZone.querySelector('[data-st-row-id="8"]');
    const stayingRowRightBefore = rightZone.querySelector('[data-st-row-id="8"]');
    expect(stayingRowLeftBefore).not.toBeNull();
    expect(stayingRowCenterBefore).not.toBeNull();
    expect(stayingRowRightBefore).not.toBeNull();

    const addedIds: string[] = [];
    const removedIds: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (node instanceof HTMLElement && node.dataset.stRowId) {
            addedIds.push(node.dataset.stRowId);
          }
        }
        for (const node of rec.removedNodes) {
          if (node instanceof HTMLElement && node.dataset.stRowId) {
            removedIds.push(node.dataset.stRowId);
          }
        }
      }
    });
    observer.observe(centerZone, { childList: true });

    // Scroll down by 3 rows (120px): rows 0..2 leave (actually window shifts by 3 rows)
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    triggerScroll(viewport, 280); // firstVisible = 7 -> start = 3, end = 22
    rafSpy.mockRestore();

    // Flush MutationObserver queue
    await Promise.resolve();
    observer.disconnect();

    // Staying row 8 kept exact DOM identity across all 3 zones!
    expect(leftZone.querySelector('[data-st-row-id="8"]')).toBe(stayingRowLeftBefore);
    expect(centerZone.querySelector('[data-st-row-id="8"]')).toBe(stayingRowCenterBefore);
    expect(rightZone.querySelector('[data-st-row-id="8"]')).toBe(stayingRowRightBefore);

    // Staying row 8 was never removed or re-added
    expect(removedIds).not.toContain('8');
    expect(addedIds).not.toContain('8');
    // Edge rows 0, 1, 2 were removed; new rows entered at the bottom
    expect(removedIds).toEqual(['0', '1', '2']);
    expect(addedIds.length).toBeGreaterThan(0);
    expect(addedIds.every((id) => Number(id) >= 15)).toBe(true);

    // ARIA linking remains intact on both reused and newly entered rows
    const reusedPrimary = leftZone.querySelector('[data-st-row-id="8"]') as HTMLElement;
    expect(reusedPrimary.getAttribute('role')).toBe('row');
    expect(reusedPrimary.getAttribute('aria-rowindex')).toBe('10'); // header(1) + rowIdx(8) + 1
    const ownedIds = reusedPrimary.getAttribute('aria-owns')?.split(' ') ?? [];
    expect(ownedIds.length).toBe(2);
    for (const id of ownedIds) {
      expect(document.getElementById(id)?.getAttribute('role')).toBe('gridcell');
    }

    api.destroy();
  });

  it('does not destroy or remount custom cell components on staying rows during scroll', () => {
    const el = host();
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i, v: i }));
    const mounted = new Map<string, number>();
    const destroyed = new Map<string, number>();

    const CUSTOM = { custom: true };
    const adapter: ComponentMountAdapter = {
      canMount: (renderer) => renderer === CUSTOM,
      mount: (container, _renderer, params) => {
        const id = params.node.id;
        mounted.set(id, (mounted.get(id) ?? 0) + 1);
        container.textContent = `cell-${id}`;
        return {
          destroy: () => {
            destroyed.set(id, (destroyed.get(id) ?? 0) + 1);
          },
        };
      },
    };

    const api = createGrid(el, {
      columnDefs: [{ field: 'v', cellRenderer: CUSTOM }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
      componentMountAdapter: adapter,
    });

    const viewport = setViewportHeight(el, 400);
    api.refreshCells();

    const mountsBeforeRow10 = mounted.get('10');
    expect(mountsBeforeRow10).toBe(2); // initial + refreshCells

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    triggerScroll(viewport, 280); // window shifts from [0..15) to [3..22); row 10 stays!
    rafSpy.mockRestore();

    // Row 10 was NOT remounted or destroyed during the scroll step
    expect(mounted.get('10')).toBe(mountsBeforeRow10);
    expect(destroyed.get('10')).toBe(1); // only from refreshCells, not from scroll
    // Row 0 left the window and was destroyed
    expect(destroyed.get('0')).toBe(2);

    api.destroy();
  });
});

describe('variable-height virtualization (#3)', () => {
  it('stays virtualized in a 10,000-row grid with an expanded Master-Detail row', () => {
    const el = host();
    const rows = Array.from({ length: 10_000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', pinned: 'left', width: 80 },
        { field: 'name', width: 200 },
      ],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      detailRowHeight: 150,
      detailCellRenderer: ({ data }) => `Detail for ${data.name}`,
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 6, threshold: 50 },
    });

    setViewportHeight(el, 480);
    api.setRowExpanded('2', true);

    const renderedRows = el.querySelectorAll('.st-body-center-inner .st-row').length;
    expect(renderedRows).toBeLessThan(40);
    expect(renderedRows).toBeGreaterThan(8);
    expect(el.querySelector('.st-detail-row[data-st-detail-for="2"]')).not.toBeNull();

    // Total height includes the 150px detail panel in paddingBottom
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    const expectedPadBottom = (10_000 - renderedRows) * 40;
    expect(center.style.paddingBottom).toBe(`${expectedPadBottom}px`);

    api.destroy();
  });

  it('stays virtualized with wrapText + autoHeight and reaches the last row at the bottom', () => {
    const el = host();
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      id: i,
      notes: `Long wrapped text for row ${i}`,
    }));
    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', width: 80 },
        { field: 'notes', width: 240, wrapText: true, autoHeight: true },
      ],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 6, threshold: 50 },
    });

    const viewport = setViewportHeight(el, 480);
    const renderedTop = el.querySelectorAll('.st-body-center-inner .st-row').length;
    expect(renderedTop).toBeLessThan(40);

    // Scroll all the way to the bottom
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    triggerScroll(viewport, 10_000 * 40);
    rafSpy.mockRestore();

    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    expect(center.querySelector('[data-st-row-id="9999"]')).not.toBeNull();
    expect(center.style.paddingBottom).toBe('');

    api.destroy();
  });

  it('anchors scrollTop when expanding or collapsing a detail row above the viewport', () => {
    const el = host();
    const rows = Array.from({ length: 1_000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const api = createGrid(el, {
      columnDefs: [{ field: 'name', width: 200 }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      detailRowHeight: 160,
      detailCellRenderer: ({ data }) => `Detail ${data.id}`,
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });

    const viewport = setViewportHeight(el, 400);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    // Scroll to row 100 (offset = 4000px)
    triggerScroll(viewport, 4000);
    rafSpy.mockRestore();
    expect(viewport.scrollTop).toBe(4000);

    // Expanding row 0 (strictly above viewport) shifts scrollTop by +160px so row 100 stays put
    api.setRowExpanded('0', true);
    expect(viewport.scrollTop).toBe(4160);
    expect(el.querySelector('.st-body-center-inner [data-st-row-id="100"]')).not.toBeNull();

    // Collapsing row 0 shifts scrollTop back to 4000px
    api.setRowExpanded('0', false);
    expect(viewport.scrollTop).toBe(4000);
    expect(el.querySelector('.st-body-center-inner [data-st-row-id="100"]')).not.toBeNull();

    api.destroy();
  });

  it('navigates to the last row via Ctrl+End when detail rows are expanded', () => {
    const el = host();
    const rows = Array.from({ length: 1_000 }, (_, i) => ({ id: i, name: `Row ${i}` }));
    const api = createGrid(el, {
      columnDefs: [{ field: 'name', width: 200 }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      detailRowHeight: 140,
      detailCellRenderer: ({ data }) => `Detail ${data.id}`,
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });

    setViewportHeight(el, 400);
    api.setRowExpanded('0', true);
    api.setRowExpanded('1', true);

    const firstCell = el.querySelector(
      '[data-st-row-index="0"][data-st-col-index="0"]',
    ) as HTMLElement;
    firstCell.focus();
    firstCell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', ctrlKey: true, bubbles: true }),
    );

    const lastCell = el.querySelector('[data-st-row-index="999"][data-st-col-index="1"]');
    expect(lastCell).not.toBeNull();
    expect(document.activeElement).toBe(lastCell);

    api.destroy();
  });
});

describe('responsive pinning collapse on narrow viewports', () => {
  it('auto-unpins columns on narrow viewports and restores pinning when widened without losing state', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', pinned: 'left', width: 100 },
        { field: 'name', pinned: 'left', width: 180 },
        { field: 'dept', width: 150 },
        { field: 'salary', width: 150 },
      ],
      rowData: [{ id: 1, name: 'Alice', dept: 'Eng', salary: 120000 }],
      getRowId: ({ data }) => String(data.id),
    });

    const surface = el.querySelector('.st-grid-surface') as HTMLElement;
    // Simulate narrow mobile width (360px): pinnedWidth = 280px, remaining = 80px < 220px
    Object.defineProperty(surface, 'clientWidth', { value: 360, configurable: true });
    api.updateOptions({ responsivePinning: { enabled: true, minCenterWidth: 220 } });
    // Trigger resize path via a fresh grid mounted at 360px
    api.destroy();

    const narrowHost = host();
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('st-grid-surface') ? 360 : 0;
      },
    });
    try {
      const narrowApi = createGrid(narrowHost, {
        columnDefs: [
          { field: 'id', pinned: 'left', width: 100 },
          { field: 'name', pinned: 'left', width: 180 },
          { field: 'dept', width: 150 },
          { field: 'salary', width: 150 },
        ],
        rowData: [{ id: 1, name: 'Alice', dept: 'Eng', salary: 120000 }],
        getRowId: ({ data }) => String(data.id),
      });

      // All 4 columns collapsed into the scrollable center zone
      expect(
        narrowHost.querySelectorAll('.st-header-root .st-zone-left .st-header-cell').length,
      ).toBe(0);
      expect(
        narrowHost.querySelectorAll('.st-header-root .st-zone-center-inner .st-header-cell').length,
      ).toBe(4);
      // Configured pinned state is preserved in getState()
      expect(narrowApi.getState().columns.find((c) => c.colId === 'id')?.pinned).toBe('left');
      expect(narrowApi.getState().columns.find((c) => c.colId === 'name')?.pinned).toBe('left');

      // Opting out with responsivePinning: false restores pinned left zone even at 360px
      narrowApi.updateOptions({ responsivePinning: false });
      expect(
        narrowHost.querySelectorAll('.st-header-root .st-zone-left .st-header-cell').length,
      ).toBe(2);
      expect(
        narrowHost.querySelectorAll('.st-header-root .st-zone-center-inner .st-header-cell').length,
      ).toBe(2);

      narrowApi.destroy();
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        value: 0,
      });
    }
  });
});

const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));

interface Row {
  id: number;
  name: string;
  qty: number;
  price: number;
  locked: boolean;
}

const rows = (): Row[] => [
  { id: 1, name: 'a', qty: 2, price: 10, locked: false },
  { id: 2, name: 'b', qty: 3, price: 5, locked: false },
];

describe('virtualization row height', () => {
  it('uses --st-row-height when a theme overrides it', () => {
    const el = host();
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows });
    (el.querySelector('.st-grid') as HTMLElement).style.setProperty('--st-row-height', '25px');
    api.refreshCells();
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    const rendered = center.querySelectorAll('.st-row').length;
    expect(center.style.paddingBottom).toBe(`${(500 - rendered) * 25}px`);
    api.destroy();
  });

  it('does not read a rem token as pixels', () => {
    const el = host();
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows });
    (el.querySelector('.st-grid') as HTMLElement).style.setProperty('--st-row-height', '2.5rem');
    api.refreshCells();
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    const rendered = center.querySelectorAll('.st-row').length;
    // jsdom has no layout, so the configured 40px is used rather than 2.5px
    expect(center.style.paddingBottom).toBe(`${(500 - rendered) * 40}px`);
    api.destroy();
  });
});

describe('variable-height virtualization at the bottom', () => {
  it('stays at the bottom when the last rows measure taller than estimated', () => {
    const proto = HTMLElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get() {
        return this.classList?.contains('st-row') ? 80 : 0;
      },
    });
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    try {
      const el = host();
      const data = Array.from({ length: 2000 }, (_, i) => ({ id: i, text: `row ${i}` }));
      const api = createGrid(el, {
        rowData: data,
        getRowId: ({ data: d }) => String(d.id),
        rowHeight: 40,
        columnDefs: [{ field: 'text', wrapText: true, autoHeight: true }],
        virtualization: { enabled: true, overscan: 4, threshold: 50 },
      });
      const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
      Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });

      // Jump to the bottom (the grid clamps the offset to its estimated total height)
      viewport.scrollTop = 1e9;
      viewport.dispatchEvent(new Event('scroll'));

      const center = el.querySelector('.st-body-center-inner') as HTMLElement;
      const rendered = center.querySelectorAll('.st-row');
      expect(rendered[rendered.length - 1]?.getAttribute('data-st-row-id')).toBe('1999');
      // Content bottom = padTop + rendered rows (80px each); the viewport must end there
      const padTop = Number.parseFloat(center.style.paddingTop || '0');
      const contentBottom = padTop + rendered.length * 80;
      expect(viewport.scrollTop + 400).toBe(contentBottom);
      api.destroy();
    } finally {
      raf.mockRestore();
      if (original) Object.defineProperty(proto, 'offsetHeight', original);
    }
  });
});

describe('keyboard navigation', () => {
  it('Ctrl+End renders and focuses the last row of a virtualized grid', () => {
    const el = host();
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows });
    const first = el.querySelector('[data-st-row-index="0"][data-st-col-index="0"]') as HTMLElement;
    first.focus();
    key(first, 'End', { ctrlKey: true });
    const last = el.querySelector('[data-st-row-index="999"][data-st-col-index="0"]');
    expect(last).not.toBeNull();
    expect(document.activeElement).toBe(last);
    expect(el.querySelectorAll('.st-body-viewport [tabindex="0"]').length).toBe(1);
    api.destroy();
  });

  it('PageDown moves focus down a viewport when pagination is off', () => {
    const el = host();
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows, rowHeight: 40 });
    const first = el.querySelector('[data-st-row-index="0"][data-st-col-index="0"]') as HTMLElement;
    first.focus();
    key(first, 'PageDown');
    const focused = document.activeElement as HTMLElement;
    expect(Number(focused.dataset.stRowIndex)).toBeGreaterThan(0);
    api.destroy();
  });
});

describe('responsive pinning', () => {
  const narrow = (width: number) => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('st-grid-surface') ? width : 0;
      },
    });
  };
  const restore = () =>
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 0 });

  const cols = () => [
    { field: 'id', width: 100 },
    { field: 'name', width: 150 },
    { field: 'qty', width: 150 },
  ];
  const leftHeaders = (el: HTMLElement) =>
    el.querySelectorAll('.st-header-root .st-zone-left .st-header-cell').length;

  it('re-evaluates the collapse when applyState pins a wide column', () => {
    narrow(400);
    try {
      const el = host();
      const api = createGrid<Row>(el, {
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        columnDefs: cols(),
      });
      api.applyState({
        columns: [
          { colId: 'id', width: 300, pinned: 'left', hide: false },
          { colId: 'name', width: 150, pinned: null, hide: false },
          { colId: 'qty', width: 150, pinned: null, hide: false },
        ],
      });
      // 400 - 300 < 220: the pinned column must fold into the center zone
      expect(leftHeaders(el)).toBe(0);
      expect(api.getState().columns.find((c) => c.colId === 'id')?.pinned).toBe('left');
      api.destroy();
    } finally {
      restore();
    }
  });

  it('dropping a column while collapsed reorders it without pinning it', () => {
    narrow(360);
    try {
      const el = host();
      const api = createGrid<Row>(el, {
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        columnDefs: [{ field: 'id', width: 200, pinned: 'left' }, ...cols().slice(1)],
      });
      expect(leftHeaders(el)).toBe(0);
      const header = (colId: string) =>
        el.querySelector(
          `.st-header-root .st-header-cell[data-st-col-id="${colId}"]`,
        ) as HTMLElement;
      // A pointer drag from the qty header to the far left
      const pointer = (type: string, clientX: number) =>
        new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 5 });
      header('qty').dispatchEvent(pointer('pointerdown', 300));
      window.dispatchEvent(pointer('pointermove', 200));
      window.dispatchEvent(pointer('pointermove', 0));
      window.dispatchEvent(pointer('pointerup', 0));

      const state = api.getState().columns;
      expect(state.find((c) => c.colId === 'qty')?.pinned ?? null).toBeNull();
      expect(state.map((c) => c.colId).indexOf('qty')).toBeLessThan(
        state.map((c) => c.colId).indexOf('name'),
      );
      api.destroy();
    } finally {
      restore();
    }
  });

  it('disables the pin menu items while collapsed', () => {
    narrow(360);
    try {
      const el = host();
      const api = createGrid<Row>(el, {
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        columnDefs: [{ field: 'id', width: 200, pinned: 'left' }, ...cols().slice(1)],
      });
      (
        el.querySelector('.st-header-cell[data-st-col-id="name"] .st-menu-btn') as HTMLElement
      ).click();
      const items = [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
      // The item also holds the reason as a note, so match on its label
      const pinLeft = items.find(
        (b) => b.querySelector('.st-menu-item-label')?.textContent === 'Pin Left',
      );
      expect(pinLeft?.disabled).toBe(true);
      expect(items.find((b) => b.textContent === 'Hide Column')?.disabled).toBe(false);
      api.destroy();
    } finally {
      restore();
    }
  });
});

describe('large datasets', () => {
  it('virtualizes large datasets so only a windowed slice of DOM rows is rendered', () => {
    const bigData: Product[] = Array.from({ length: 5000 }, (_, i) => ({
      id: i + 1,
      name: `Product ${i + 1}`,
      category: i % 2 === 0 ? 'Hardware' : 'Software',
      price: 100 + (i % 500),
    }));

    const el = makeHost();
    const api = createGrid<Product>(el, {
      rowData: bigData,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      pagination: false,
      virtualization: { enabled: true, overscan: 5, threshold: 50 },
    });

    const renderedCenterRows = el.querySelectorAll('.st-body-center .st-row');
    expect(api.getDisplayedRows()).toHaveLength(5000);
    // Viewport defaults to 480px / 40px = 12 visible + 10 overscan = 22 rows (far fewer than 5000!)
    expect(renderedCenterRows.length).toBeGreaterThan(10);
    expect(renderedCenterRows.length).toBeLessThan(60);

    // Bottom spacer accounts for remaining unrendered rows
    const centerInner = el.querySelector<HTMLElement>('.st-body-center-inner')!;
    expect(Number.parseInt(centerInner.style.paddingBottom, 10)).toBeGreaterThan(150000);

    api.destroy();
  });
});
