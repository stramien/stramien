import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_DIFFED_CHANGES } from '../src/core/st-grid.js';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Row = Record<string, string | number>;

const COLS = 10;
const ROW_HEIGHT = 40;
/** Rows enough that changing every cell passes the cap. */
const BIG = Math.ceil(MAX_DIFFED_CHANGES / COLS) + 100;

const value = (id: number, c: number, version: number) => `r${id}c${c}v${version}`;

function makeRows(count: number, version: number): Row[] {
  return Array.from({ length: count }, (_, id) => {
    const row: Row = { id };
    for (let c = 0; c < COLS; c++) row[`c${c}`] = value(id, c, version);
    return row;
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(rowCount: number, extra: Partial<GridOptions<Row>> = {}) {
  const { el, api } = mountGrid<Row>({
    columnDefs: Array.from({ length: COLS }, (_, c) => ({ field: `c${c}`, width: 100 })),
    rowData: makeRows(rowCount, 0),
    getRowId: ({ data }) => String(data.id),
    rowHeight: ROW_HEIGHT,
    enableCellChangeFlash: true,
    virtualization: { enabled: true, overscan: 4, threshold: 50 },
    ...extra,
  });
  const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
  const scrollTo = (top: number) => {
    // Run the frame the scroll schedules once the handler has stored its id
    let frame: FrameRequestCallback | undefined;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frame = cb;
      return 1;
    });
    viewport.scrollTop = top;
    viewport.dispatchEvent(new Event('scroll'));
    raf.mockRestore();
    frame?.(0);
  };
  scrollTo(0);
  const cell = (rowId: number, c: number) =>
    el.querySelector<HTMLElement>(`.st-row[data-st-row-id="${rowId}"] [data-st-col-id="c${c}"]`);
  /** Every rendered data cell shows the value of this version. */
  const expectRendered = (version: number) => {
    const cells = el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id] [data-st-col-id]');
    expect(cells.length).toBeGreaterThan(0);
    for (const c of cells) {
      const rowId = Number(c.closest<HTMLElement>('.st-row')!.dataset.stRowId);
      const col = Number(c.dataset.stColId!.slice(1));
      expect(c.textContent).toBe(value(rowId, col, version));
    }
  };
  const flashing = () => el.querySelectorAll('[class*="st-cell-flash"]').length;
  return { el, api, viewport, scrollTo, cell, expectRendered, flashing };
}

describe('replacing all row data', () => {
  it('patches the changed cells in place and flashes them while under the cap', () => {
    const { api, cell, expectRendered, flashing } = setup(100);
    const before = cell(3, 1);
    api.setRowData(makeRows(100, 1));
    expect(cell(3, 1)).toBe(before);
    expectRendered(1);
    expect(flashing()).toBeGreaterThan(0);
  });

  it('still flashes a few changed values when every row is a new object', () => {
    // More rows than the cap, all of them new objects
    const count = MAX_DIFFED_CHANGES + 5000;
    const { api, cell, flashing } = setup(count);
    const rows = makeRows(count, 0);
    rows[3] = { ...rows[3]!, c1: 'changed' };
    api.setRowData(rows);
    expect(cell(3, 1)!.textContent).toBe('changed');
    expect(flashing()).toBe(1);
  });

  it('refreshes the rendered cells in place without flashing past the cap', () => {
    const { api, cell, expectRendered, flashing } = setup(BIG);
    const before = cell(3, 1)!;
    before.focus();
    api.setRowData(makeRows(BIG, 1));
    expect(cell(3, 1)).toBe(before);
    expect(document.activeElement).toBe(before);
    expectRendered(1);
    expect(flashing()).toBe(0);
  });

  it('keeps the scroll position, and rows scrolled to later show the new data', () => {
    const { api, viewport, scrollTo, cell, expectRendered } = setup(BIG);
    scrollTo(1000 * ROW_HEIGHT);
    const before = cell(1002, 4);
    expect(before).not.toBeNull();
    api.setRowData(makeRows(BIG, 1));
    expect(viewport.scrollTop).toBe(1000 * ROW_HEIGHT);
    expect(cell(1002, 4)).toBe(before);
    expectRendered(1);
    scrollTo((BIG - 10) * ROW_HEIGHT);
    expect(cell(BIG - 1, 0)).not.toBeNull();
    expectRendered(1);
  });

  it('leaves an open editor alone past the cap', () => {
    const { el, api, cell } = setup(BIG, {
      defaultColDef: { editable: true },
    });
    api.startEditingCell({ rowId: '3', colId: 'c1' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = 'typed';
    api.setRowData(makeRows(BIG, 1));
    expect(el.querySelector('.st-cell-editor-input')).toBe(input);
    expect(input.value).toBe('typed');
    expect(cell(3, 2)!.textContent).toBe(value(3, 2, 1));
  });

  it('renders an open detail panel again with the new data past the cap', () => {
    const { el, api } = setup(BIG, {
      masterDetail: true,
      detailRowHeight: 100,
      detailCellRenderer: ({ data }) => `Detail ${data.c0}`,
    });
    api.setRowExpanded('2', true);
    const detail = () => el.querySelector('.st-detail-row[data-st-detail-for="2"]')!.textContent;
    expect(detail()).toBe(`Detail ${value(2, 0, 0)}`);
    api.setRowData(makeRows(BIG, 1));
    expect(detail()).toBe(`Detail ${value(2, 0, 1)}`);
  });

  it('updates group aggregates past the cap', () => {
    const withNumbers = (version: number) =>
      makeRows(BIG, version).map((r, i) => ({ ...r, team: `T${i % 3}`, n: i + version }));
    const { el, api } = setup(BIG, {
      rowData: withNumbers(0),
      columnDefs: [
        { field: 'team', rowGroup: true },
        // The group label goes in the first visible column
        ...Array.from({ length: COLS }, (_, c) => ({ field: `c${c}` })),
        { field: 'n', aggFunc: 'sum' },
      ],
    });
    const sums = () =>
      [...el.querySelectorAll<HTMLElement>('.st-row [data-st-col-id="n"]')].map((c) =>
        Number(c.textContent!.replace(/\D/g, '')),
      );
    const before = sums();
    expect(before).toHaveLength(3);
    api.setRowData(withNumbers(1));
    // Every row's n grew by one: each group's sum grows by its row count
    const counts = [0, 1, 2].map((t) => Math.ceil((BIG - t) / 3));
    expect(sums()).toEqual(before.map((s, i) => s + counts[i]!));
  });

  it('uses the cap for updateOptions and applyTransaction as well', () => {
    const { api, expectRendered, flashing } = setup(BIG);
    api.updateOptions({ rowData: makeRows(BIG, 1) });
    expectRendered(1);
    expect(flashing()).toBe(0);
    api.applyTransaction({ update: makeRows(BIG, 2) });
    expectRendered(2);
    expect(flashing()).toBe(0);
  });
});
