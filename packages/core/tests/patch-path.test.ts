import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ComponentMountAdapter, createGrid } from '../src/index.js';

type Row = Record<string, string | number>;

const COLS = 100;

// jsdom has no layout: give the body's center zone a width so the column window applies
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('st-body-center') ? 400 : 0;
    },
  });
});
afterAll(() => {
  if (originalClientWidth) {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
  }
});

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function host(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

function wideRows(n: number, bump = 0): Row[] {
  return Array.from({ length: n }, (_, r) => {
    const row: Row = { id: `r${r}` };
    for (let c = 0; c < COLS; c++) row[`c${c}`] = r * 1000 + c + bump;
    return row;
  });
}

/** Counts querySelector(All) calls whose selector looks a row or cell up by its row id. */
function spyRowLookups(): { count: () => number } {
  const selectors: string[] = [];
  for (const proto of [Element.prototype, Document.prototype, DocumentFragment.prototype]) {
    const qs = proto.querySelector;
    const qsa = proto.querySelectorAll;
    vi.spyOn(proto, 'querySelector').mockImplementation(function (this: ParentNode, s: string) {
      if (s.includes('data-st-row-id')) selectors.push(s);
      return qs.call(this, s);
    } as typeof qs);
    vi.spyOn(proto, 'querySelectorAll').mockImplementation(function (this: ParentNode, s: string) {
      if (s.includes('data-st-row-id')) selectors.push(s);
      return qsa.call(this, s);
    } as typeof qsa);
  }
  return { count: () => selectors.length };
}

describe('live-update patch path', () => {
  it('patches wide rows from the row pool, without row-id subtree queries', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: wideRows(20),
      columnDefs: Array.from({ length: COLS }, (_, c) => ({ field: `c${c}`, width: 100 })),
      getRowId: ({ data }) => String(data.id),
    });
    const centerCells = (rowId: string) =>
      el.querySelectorAll(`.st-body-center .st-row[data-st-row-id="${rowId}"] .st-cell`);
    // The column window is on: far fewer cells than columns
    expect(centerCells('r0').length).toBeLessThan(20);

    const cellSelector =
      '.st-body-center .st-row[data-st-row-id="r3"] .st-cell[data-st-col-id="c1"]';
    const before = el.querySelector<HTMLElement>(cellSelector);
    const lookups = spyRowLookups();
    // Every value of every row changes, so every data cell of each rendered row is patched
    api.applyTransaction({ update: wideRows(20, 7) });
    expect(lookups.count()).toBe(0);
    vi.restoreAllMocks();

    const cell = el.querySelector<HTMLElement>(cellSelector);
    // Patched in place: the same cell element, with the new value
    expect(cell).toBe(before);
    expect(cell?.textContent).toBe(String(3000 + 1 + 7));
  });

  it('patches single changed cells without row-id subtree queries', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: wideRows(20),
      columnDefs: Array.from({ length: COLS }, (_, c) => ({ field: `c${c}`, width: 100 })),
      getRowId: ({ data }) => String(data.id),
    });
    const lookups = spyRowLookups();
    // One rendered column and one column outside the column window change on every row
    api.applyTransaction({
      update: wideRows(20).map((r) => ({ ...r, c0: 'x', c90: 'y' })),
    });
    expect(lookups.count()).toBe(0);
    vi.restoreAllMocks();
    expect(
      el.querySelector('.st-row[data-st-row-id="r5"] .st-cell[data-st-col-id="c0"]')?.textContent,
    ).toBe('x');
  });
});

describe('cell component handles mounted by a live patch', () => {
  it('are registered with their row, destroyed when it leaves the window and on destroy', () => {
    const el = host();
    let allow = false;
    const live = new Set<string>();
    const adapter: ComponentMountAdapter = {
      canMount: () => allow,
      mount: (container, _renderer, params) => {
        const id = params.node.id;
        live.add(id);
        container.textContent = `c-${id}`;
        return { destroy: () => live.delete(id) };
      },
    };
    const api = createGrid<{ id: number; v: number }>(el, {
      columnDefs: [{ field: 'v' }],
      rowData: Array.from({ length: 500 }, (_, i) => ({ id: i, v: i })),
      getRowId: ({ data }) => String(data.id),
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
      componentMountAdapter: adapter,
    });
    const viewport = el.querySelector<HTMLDivElement>('.st-body-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    const scrollTo = (top: number) => {
      const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(0);
        return 1;
      });
      viewport.scrollTop = top;
      viewport.dispatchEvent(new Event('scroll'));
      raf.mockRestore();
    };
    api.refreshCells();
    // Brings the rendered window in line with the viewport, so the next update patches in place
    api.applyTransaction({ update: [{ id: 0, v: 998 }] });

    // A cell renderer becomes mountable later (e.g. a Vue `#cell-v` slot that appears)
    allow = true;
    api.applyTransaction({ update: [{ id: 0, v: 999 }] });
    expect(
      el.querySelector('.st-row[data-st-row-id="0"] .st-cell[data-st-col-id="v"]')?.textContent,
    ).toBe('c-0');
    expect(live.has('0')).toBe(true);

    scrollTo(8000);
    expect(el.querySelector('.st-row[data-st-row-id="0"]')).toBeNull();
    expect(live.has('0')).toBe(false);

    scrollTo(0);
    api.applyTransaction({ update: [{ id: 1, v: 5 }] });
    expect(live.size).toBeGreaterThan(0);
    api.destroy();
    expect(live.size).toBe(0);
  });
});
