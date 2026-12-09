import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';

// Less layout work per render: one detail ResizeObserver (C26), auto heights measured only
// for new or patched rows (C89), page-scroll layout reads cached between resizes (C90)

interface Row {
  id: number;
  name: string;
  notes: string;
}

const makeRows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i, name: `Row ${i}`, notes: `Notes ${i}` }));

let hosts: HTMLElement[] = [];
const restores: Array<() => void> = [];

function host(parent: HTMLElement = document.body): HTMLDivElement {
  const el = document.createElement('div');
  parent.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const restore of restores.splice(0)) restore();
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

let frames: FrameRequestCallback[] = [];

/** Queues requestAnimationFrame callbacks for `flushFrames`. */
function syncFrames(): void {
  frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
}

function flushFrames(): void {
  for (const cb of frames.splice(0)) cb(0);
}

function setViewportHeight(el: HTMLElement, height: number): HTMLDivElement {
  const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: height, configurable: true });
  return viewport;
}

function scrollBody(viewport: HTMLDivElement, top: number): void {
  viewport.scrollTop = top;
  viewport.dispatchEvent(new Event('scroll'));
  flushFrames();
}

/** Replaces a prototype getter for the test. */
function stubGetter(proto: object, name: string, get: (this: HTMLElement) => number): void {
  const original = Object.getOwnPropertyDescriptor(proto, name)!;
  Object.defineProperty(proto, name, { configurable: true, get });
  restores.push(() => Object.defineProperty(proto, name, original));
}

describe('detail panel ResizeObserver', () => {
  type Callback = (entries: Array<{ target: Element }>) => void;
  const observers: FakeResizeObserver[] = [];
  class FakeResizeObserver {
    observed = new Set<Element>();
    observeCalls: Element[] = [];
    unobserveCalls: Element[] = [];
    constructor(readonly callback: Callback) {
      observers.push(this);
    }
    observe(el: Element): void {
      this.observeCalls.push(el);
      this.observed.add(el);
    }
    unobserve(el: Element): void {
      this.unobserveCalls.push(el);
      this.observed.delete(el);
    }
    disconnect(): void {
      this.observed.clear();
    }
  }

  function setup() {
    observers.length = 0;
    const original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
    restores.push(() => {
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = original;
    });
    const el = host();
    const api = createGrid<Row>(el, {
      columnDefs: [{ field: 'name', width: 200 }],
      rowData: makeRows(1000),
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      detailCellRenderer: ({ data }) => `Detail ${data.id}`,
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });
    const viewport = setViewportHeight(el, 400);
    const panel = (id: string) =>
      el.querySelector<HTMLElement>(`.st-detail-row[data-st-detail-for="${id}"]`);
    const detailObservers = () =>
      observers.filter((o) => o.observeCalls.some((t) => t.matches('.st-detail-row')));
    return { el, api, viewport, panel, detailObservers };
  }

  it('is created once across many renders, observing each panel once', () => {
    const { api, viewport, panel, detailObservers } = setup();
    syncFrames();
    api.setRowExpanded('1', true);
    const constructed = observers.length;
    api.setRowExpanded('3', true);
    scrollBody(viewport, 80);
    scrollBody(viewport, 400);
    scrollBody(viewport, 0);
    api.applyTransaction({ update: [{ id: 1, name: 'Renamed', notes: '' }] });
    api.setRowExpanded('5', true);

    expect(observers.length).toBe(constructed);
    expect(detailObservers()).toHaveLength(1);
    const observer = detailObservers()[0]!;
    // Every observed element is a panel that is still rendered
    for (const target of observer.observed) expect(target.isConnected).toBe(true);
    const panel5 = panel('5')!;
    expect(observer.observeCalls.filter((t) => t === panel5)).toHaveLength(1);

    api.setRowExpanded('5', false);
    expect(observer.unobserveCalls).toContain(panel5);
    expect(observer.observed.has(panel5)).toBe(false);

    // A full render builds the panels again and keeps the observer
    api.updateOptions({ columnDefs: [{ field: 'name', width: 220 }] });
    expect(observers.length).toBe(constructed);
    const panel1 = panel('1')!;
    expect(panel1).not.toBeNull();
    expect(observer.observed.has(panel1)).toBe(true);
    for (const target of observer.observed) expect(target.isConnected).toBe(true);
    api.destroy();
  });

  it('positions the panels when one changes size, and does nothing for the same size', () => {
    const { el, api, panel, detailObservers } = setup();
    api.setRowExpanded('1', true);
    const observer = detailObservers()[0]!;
    const detail = panel('1')!;
    const spacer = el.querySelector<HTMLElement>('.st-detail-spacer[data-st-detail-for="1"]')!;
    const before = spacer.style.height;
    expect(before).not.toBe('');

    const offsetTop = vi.fn(() => 0);
    stubGetter(HTMLElement.prototype, 'offsetTop', offsetTop);
    observer.callback([{ target: detail }]);
    // Unchanged: no positioning pass (which reads offsetTop)
    expect(offsetTop).not.toHaveBeenCalled();
    expect(spacer.style.height).toBe(before);

    Object.defineProperty(detail, 'offsetHeight', { value: 300, configurable: true });
    observer.callback([{ target: detail }]);
    expect(spacer.style.height).toBe('300px');
    api.destroy();
  });
});

describe('autoHeight measuring', () => {
  function setup() {
    const measured: HTMLElement[] = [];
    // Every row is 72px tall; count the rows measured
    stubGetter(Element.prototype, 'scrollHeight', function () {
      if (this.classList.contains('st-row')) {
        measured.push(this);
        return 72;
      }
      return 0;
    });
    const el = host();
    const api = createGrid<Row>(el, {
      columnDefs: [
        { field: 'name', width: 120, pinned: 'left' },
        { field: 'notes', width: 240, wrapText: true, autoHeight: true },
      ],
      rowData: makeRows(1000),
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });
    const viewport = setViewportHeight(el, 400);
    const renderedIds = () =>
      [...el.querySelectorAll<HTMLElement>('.st-body-center-inner .st-row')].map(
        (r) => r.dataset.stRowId!,
      );
    const measuredIds = () => new Set(measured.map((r) => r.dataset.stRowId!));
    return { el, api, viewport, measured, renderedIds, measuredIds };
  }

  it('measures only the rows that entered the window on scroll', () => {
    const { el, viewport, measured, renderedIds, measuredIds } = setup();
    syncFrames();
    scrollBody(viewport, 72 * 4);
    const before = renderedIds();
    measured.length = 0;
    scrollBody(viewport, 72 * 12);
    const after = renderedIds();
    const entered = after.filter((id) => !before.includes(id));
    expect(entered.length).toBeGreaterThan(0);
    expect(entered.length).toBeLessThan(after.length);
    expect([...measuredIds()].sort()).toEqual([...entered].sort());
    // One element per row, its pinned cells included
    expect(measured).toHaveLength(entered.length);
    // Rows that stayed keep their written height
    for (const id of after) {
      const rowEls = el.querySelectorAll<HTMLElement>(`.st-row[data-st-row-id="${id}"]`);
      expect(rowEls).toHaveLength(1);
      expect(rowEls[0]!.style.height).toBe('72px');
    }
  });

  it('measures only the patched row on a data update', () => {
    const { api, measured, renderedIds, measuredIds } = setup();
    const id = renderedIds()[2]!;
    measured.length = 0;
    api.applyTransaction({ update: [{ id: Number(id), name: 'Changed', notes: 'Longer notes' }] });
    expect([...measuredIds()]).toEqual([id]);
    expect(measured).toHaveLength(1);
  });

  it('measures every rendered row again when widths changed during a resize drag', () => {
    const { viewport, api, measured, renderedIds, measuredIds } = setup();
    syncFrames();
    // Mid-drag width updates skip measuring; a scroll render meanwhile measures every row
    api.setColumnWidth('notes', 300, false);
    measured.length = 0;
    scrollBody(viewport, 72 * 8);
    expect([...measuredIds()].sort()).toEqual([...renderedIds()].sort());
  });

  it('measures every rendered row again after a column resize', () => {
    const { api, measured, renderedIds, measuredIds } = setup();
    measured.length = 0;
    api.setColumnWidth('notes', 300);
    expect([...measuredIds()].sort()).toEqual([...renderedIds()].sort());
  });

  it('measures rows rendered while the grid was hidden once it is shown', () => {
    // A grid in an inactive tab or closed dialog: no layout, so every size reads 0
    let hidden = true;
    const measuredShown = new Set<string>();
    stubGetter(Element.prototype, 'scrollHeight', function () {
      if (hidden || !this.classList.contains('st-row')) return 0;
      measuredShown.add((this as HTMLElement).dataset.stRowId!);
      return 72;
    });
    syncFrames();
    const el = host();
    const api = createGrid<Row>(el, {
      columnDefs: [
        { field: 'name', width: 120, pinned: 'left' },
        { field: 'notes', width: 240, wrapText: true, autoHeight: true },
      ],
      rowData: makeRows(1000),
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });
    const viewport = setViewportHeight(el, 0);
    scrollBody(viewport, 0);
    const rowZero = () => [...el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id="0"]')];
    expect(rowZero().length).toBe(1);
    // Nothing measured while hidden is written as a height
    for (const rowEl of rowZero()) expect(rowEl.style.height).not.toBe('40px');

    hidden = false;
    setViewportHeight(el, 400);
    scrollBody(viewport, 72);
    expect(measuredShown.has('0')).toBe(true);
    for (const rowEl of rowZero()) expect(rowEl.style.height).toBe('72px');
    api.destroy();
  });
});

describe('page-scroll layout reads', () => {
  function setup() {
    // A few plain ancestors between the grid and the page
    let parent: HTMLElement = document.body;
    for (let i = 0; i < 4; i++) parent = host(parent);
    const el = host(parent);
    const api = createGrid<Row>(el, {
      columnDefs: [{ field: 'name', width: 200 }],
      rowData: makeRows(1000),
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      heightMode: 'content',
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });
    // Layout jsdom lacks: the row height probe and the body's place on the page
    const probe = el.querySelector<HTMLElement>('.st-row-height-probe')!;
    probe.getBoundingClientRect = () => ({ height: 40 }) as DOMRect;
    const viewport = el.querySelector<HTMLElement>('.st-body-viewport')!;
    let bodyTop = 0;
    viewport.getBoundingClientRect = () => ({ top: bodyTop, height: 40_000 }) as DOMRect;
    const scrollPage = (y: number) => {
      bodyTop = -y;
      window.dispatchEvent(new Event('scroll'));
      flushFrames();
    };
    const renderedIds = () =>
      [...el.querySelectorAll<HTMLElement>('.st-body-center-inner .st-row')].map(
        (r) => r.dataset.stRowId!,
      );
    return { api, scrollPage, renderedIds };
  }

  it('makes no getComputedStyle calls on scroll frames after the first', () => {
    const { api, scrollPage, renderedIds } = setup();
    syncFrames();
    scrollPage(400);
    const spy = vi.spyOn(globalThis, 'getComputedStyle');
    scrollPage(4000);
    expect(renderedIds()).toContain('100');
    scrollPage(8000);
    expect(renderedIds()).toContain('200');
    expect(spy).not.toHaveBeenCalled();
    api.destroy();
  });

  it('reads the layout again after a window resize', () => {
    const { api, scrollPage } = setup();
    syncFrames();
    scrollPage(400);
    const spy = vi.spyOn(globalThis, 'getComputedStyle');
    window.dispatchEvent(new Event('resize'));
    scrollPage(4000);
    expect(spy).toHaveBeenCalled();
    spy.mockClear();
    scrollPage(8000);
    expect(spy).not.toHaveBeenCalled();
    api.destroy();
  });
});
