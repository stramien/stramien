import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type ColDef, createGrid, type GridOptions } from '../src/index.js';

type Row = Record<string, string | number>;

const COLS = 30;
const VIEWPORT = 400;

// jsdom has no layout: give the body's center zone a width so the column window applies
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('st-body-center') ? VIEWPORT : 0;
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
});

function rows(n: number): Row[] {
  return Array.from({ length: n }, (_, r) => {
    const row: Row = { id: `r${r}` };
    for (let c = 0; c < COLS; c++) row[`c${c}`] = `${r}:${c}`;
    return row;
  });
}

function setup(options: Partial<GridOptions<Row>> = {}, colOverrides: Partial<ColDef<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows(5),
    columnDefs: Array.from({ length: COLS }, (_, c) => ({
      field: `c${c}`,
      headerName: `C${c}`,
      width: 100,
      editable: true,
      ...colOverrides,
    })),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const center = el.querySelector<HTMLElement>('.st-body-center')!;
  let left = 0;
  Object.defineProperty(center, 'scrollLeft', {
    configurable: true,
    get: () => left,
    set: (v: number) => {
      left = v;
    },
  });
  const scrollTo = (x: number) => {
    center.scrollLeft = x;
    center.dispatchEvent(new Event('scroll'));
  };
  const centerRow = (rowId = 'r0') =>
    el.querySelector<HTMLElement>(`.st-body-center .st-row[data-st-row-id="${rowId}"]`)!;
  const renderedCols = (rowId = 'r0') =>
    [...centerRow(rowId).querySelectorAll<HTMLElement>('.st-cell')].map((c) => c.dataset.stColId);
  return { el, api, center, scrollTo, centerRow, renderedCols };
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `c${from + i}`);

describe('column virtualization', () => {
  it('renders only the center columns near the visible area; the header keeps them all', () => {
    const { el, renderedCols, centerRow } = setup();
    // 400px viewport + 240px buffer each side: columns starting before 640px
    expect(renderedCols()).toEqual(range(0, 7));
    expect(centerRow().style.paddingInlineStart).toBe('');
    expect(el.querySelectorAll('.st-header-cell')).toHaveLength(COLS);
    const cells = [...centerRow().querySelectorAll<HTMLElement>('.st-cell')];
    expect(cells.map((c) => c.getAttribute('aria-colindex'))).toEqual(
      range(0, 7).map((_, i) => String(i + 1)),
    );
    expect(
      el.querySelector('[role="treegrid"], [role="grid"]')!.getAttribute('aria-colcount'),
    ).toBe(String(COLS));
  });

  it('moves the window on horizontal scroll and pads the skipped columns', () => {
    const { scrollTo, renderedCols, centerRow } = setup();
    scrollTo(1500);
    // Visible 1500–1900, rendered from 1260 to 2140
    expect(renderedCols()).toEqual(range(12, 22));
    expect(renderedCols('r4')).toEqual(range(12, 22));
    expect(centerRow().style.paddingInlineStart).toBe('1200px');
    const first = centerRow().querySelector<HTMLElement>('.st-cell')!;
    expect(first.getAttribute('aria-colindex')).toBe('13');
    expect(first.dataset.stColIndex).toBe('12');
    expect(first.textContent).toContain('0:12');

    scrollTo(0);
    expect(renderedCols()).toEqual(range(0, 7));
    expect(centerRow().style.paddingInlineStart).toBe('');
  });

  it('keeps pinned columns fully rendered', () => {
    const { el, scrollTo, renderedCols } = setup({
      columnDefs: Array.from({ length: COLS }, (_, c) => ({
        field: `c${c}`,
        width: 100,
        pinned: c === 0 ? ('left' as const) : undefined,
      })),
    });
    scrollTo(2000);
    expect(el.querySelector('.st-body-left .st-cell[data-st-col-id="c0"]')).toBeTruthy();
    expect(renderedCols()).not.toContain('c1');
  });

  it('renders all columns when turned off, with autoHeight columns, or with few columns', () => {
    expect(setup({ virtualization: { columns: false } }).renderedCols()).toHaveLength(COLS);
    expect(setup({ virtualization: false }).renderedCols()).toHaveLength(COLS);
    expect(setup({}, { autoHeight: true }).renderedCols()).toHaveLength(COLS);
    const few = setup({
      columnDefs: Array.from({ length: 6 }, (_, c) => ({ field: `c${c}`, width: 300 })),
    });
    expect(few.renderedCols()).toHaveLength(6);
  });

  it('keyboard End renders and focuses the last column', () => {
    const { el } = setup();
    const first = el.querySelector<HTMLElement>(
      '.st-cell[data-st-row-index="0"][data-st-col-index="0"]',
    )!;
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    const active = document.activeElement as HTMLElement;
    expect(active.dataset.stColId).toBe(`c${COLS - 1}`);
    expect(active.dataset.stRowIndex).toBe('0');
  });

  it('keeps focus on a cell when the window moves past columns before it', () => {
    const { el, scrollTo } = setup();
    const cell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="r0"] [data-st-col-id="c5"]',
    )!;
    cell.tabIndex = 0;
    cell.focus();
    scrollTo(400); // c0–c1 leave the window, c5 stays
    expect(document.activeElement).toBe(cell);
  });

  it('keeps the focused and the edited cell rendered while scrolling away', () => {
    const { el, api, scrollTo, renderedCols } = setup();
    api.startEditingCell({ rowId: 'r1', colId: 'c1' });
    expect(el.querySelector('.st-cell-editing')).toBeTruthy();
    scrollTo(2000);
    expect(renderedCols('r1')).toContain('c1');
    expect(el.querySelector('.st-cell-editing[data-st-col-id="c1"]')).toBeTruthy();
    api.stopEditing();
  });

  it('shows current values in cells that scroll in after a data update', () => {
    const { el, api, scrollTo } = setup();
    api.applyTransaction({ update: [{ ...rows(1)[0]!, c3: 'new-3', c20: 'new-20' }] });
    expect(
      el.querySelector('.st-row[data-st-row-id="r0"] [data-st-col-id="c3"]')!.textContent,
    ).toContain('new-3');
    scrollTo(1700);
    expect(
      el.querySelector('.st-row[data-st-row-id="r0"] [data-st-col-id="c20"]')!.textContent,
    ).toContain('new-20');
  });

  it('re-windows after a column width change', () => {
    const { api, renderedCols } = setup();
    api.setColumnWidth('c0', 700);
    // c0 now spans 0–700, so fewer columns fit before 640px
    expect(renderedCols()).toEqual(['c0']);
  });

  it('autoSizeAllColumns measures with every column rendered, then windows again', () => {
    const { api, renderedCols } = setup();
    api.autoSizeAllColumns();
    expect(renderedCols().length).toBeLessThan(COLS);
  });

  it('destroys a component mounted in a cell that scrolled in when its row leaves', () => {
    const FW = { fw: true };
    const live = new Set<string>();
    const { api, scrollTo } = setup(
      {
        componentMountAdapter: {
          canMount: (r) => r === FW,
          mount: (_el, _r, p) => {
            const key = `${p.node.id}:${p.colDef.field}`;
            live.add(key);
            return { destroy: () => live.delete(key) };
          },
        },
      },
      { cellRenderer: FW as never },
    );
    expect(live.has('r0:c15')).toBe(false);
    scrollTo(1500);
    expect(live.has('r0:c15')).toBe(true);

    // r0 leaves the rendered rows: every component of its cells goes with it
    api.setQuickFilter('1:');
    expect([...live].filter((k) => k.startsWith('r0:'))).toEqual([]);
    expect(live.has('r1:c15')).toBe(true);
    api.destroy();
    expect(live.size).toBe(0);
  });
});
