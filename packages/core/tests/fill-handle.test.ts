import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillSeries } from '../src/editing/fill-series.js';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';
import { fillTarget } from '../src/renderer/fill-handle-view.js';

type Row = {
  id: number;
  name: string;
  qty: number | null;
  price: number;
  due: string;
  done: boolean;
};

const make = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: `N${i + 1}`,
    qty: (i + 1) * 10,
    price: 1.5,
    due: `2026-01-0${i + 1}`,
    done: false,
  }));

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: make(6),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name', editable: true },
      { field: 'qty', dataType: 'number', editable: true },
      { field: 'price', dataType: 'number', editable: true },
      { field: 'due', dataType: 'date', editable: true },
      { field: 'done', dataType: 'boolean' },
    ],
    cellSelection: { handle: { mode: 'fill' } },
    ...options,
  });
  return { el, api };
}

const cell = (el: HTMLElement, row: number, colId: string) =>
  el.querySelector<HTMLElement>(`.st-cell[data-st-row-index="${row}"][data-st-col-id="${colId}"]`)!;

const col = (api: GridApi<Row>, field: keyof Row) =>
  api.getDisplayedRows().map((n) => n.data[field]);

/** Drags the fill handle to a cell and drops it there. */
function drag(el: HTMLElement, row: number, colId: string, alt = false) {
  const handle = el.querySelector<HTMLElement>('.st-fill-handle')!;
  expect(handle).not.toBeNull();
  handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
  const target = cell(el, row, colId);
  target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, altKey: alt }));
  const preview = el.querySelectorAll('.st-fill-preview, .st-fill-clear').length;
  target.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, altKey: alt }));
  return preview;
}

describe('fillSeries', () => {
  it('continues number and date series, copies otherwise', () => {
    expect(fillSeries([1, 3], 3)).toEqual([5, 7, 9]);
    expect(fillSeries([0.1, 0.2], 2)).toEqual([0.3, 0.4]);
    expect(fillSeries([5], 2)).toEqual([5, 5]);
    expect(fillSeries([5], 2, { alt: true })).toEqual([6, 7]);
    expect(fillSeries([1, 3], 2, { alt: true })).toEqual([1, 3]);
    expect(fillSeries([1, 2, 4], 4)).toEqual([1, 2, 4, 1]);
    expect(fillSeries(['a', 'b'], 3)).toEqual(['a', 'b', 'a']);
    expect(fillSeries(['2026-01-30', '2026-01-31'], 2)).toEqual(['2026-02-01', '2026-02-02']);
    const dates = fillSeries([new Date(2026, 2, 28), new Date(2026, 2, 29)], 1) as Date[];
    expect([dates[0]!.getFullYear(), dates[0]!.getMonth(), dates[0]!.getDate()]).toEqual([
      2026, 2, 30,
    ]);
  });

  it('finds where the handle makes the selection', () => {
    const src = { top: 2, bottom: 3, left: 1, right: 2 };
    expect(fillTarget(src, { rowIndex: 6, colIndex: 3 }, 'xy')).toEqual({ ...src, bottom: 6 });
    expect(fillTarget(src, { rowIndex: 3, colIndex: 5 }, 'xy')).toEqual({ ...src, right: 5 });
    expect(fillTarget(src, { rowIndex: 0, colIndex: 2 }, 'xy')).toEqual({ ...src, top: 0 });
    expect(fillTarget(src, { rowIndex: 3, colIndex: 5 }, 'y')).toEqual(src);
    expect(fillTarget(src, { rowIndex: 2, colIndex: 2 }, 'xy')).toEqual({ ...src, bottom: 2 });
  });
});

describe('fill handle', () => {
  it('continues a series down and is one undo step', () => {
    const changed = vi.fn();
    const { el, api } = setup({ onCellValueChanged: changed });
    api.applyTransaction({ update: [{ ...make(2)[1]!, qty: 15, due: '2026-01-08' }] });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'qty', endColId: 'due' });
    expect(cell(el, 1, 'due').querySelector('.st-fill-handle')).not.toBeNull();
    // qty, price and due: price (1.5, 1.5) stays the same
    expect(drag(el, 4, 'due')).toBe(9);
    expect(col(api, 'qty')).toEqual([10, 15, 20, 25, 30, 60]);
    expect(col(api, 'due').slice(0, 5)).toEqual([
      '2026-01-01',
      '2026-01-08',
      '2026-01-15',
      '2026-01-22',
      '2026-01-29',
    ]);
    expect(changed).toHaveBeenCalledTimes(6);
    expect(changed.mock.calls.every(([e]) => e.source === 'fill')).toBe(true);
    api.undoCellEditing();
    expect(col(api, 'qty')).toEqual([10, 15, 30, 40, 50, 60]);
    api.redoCellEditing();
    expect(col(api, 'qty')).toEqual([10, 15, 20, 25, 30, 60]);
    expect(api.getCellRange()).toEqual({
      startRowIndex: 0,
      endRowIndex: 4,
      colIds: ['qty', 'price', 'due'],
    });
    // The handle moved to the new corner
    expect(cell(el, 4, 'due').querySelector('.st-fill-handle')).not.toBeNull();
  });

  it('copies a single value, counts with Alt, and fills sideways through text', () => {
    const { el, api } = setup();
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'qty', endColId: 'qty' });
    drag(el, 2, 'qty');
    expect(col(api, 'qty').slice(0, 3)).toEqual([10, 10, 10]);
    api.undoCellEditing();
    expect(col(api, 'qty').slice(0, 3)).toEqual([10, 20, 30]);
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'qty', endColId: 'qty' });
    drag(el, 2, 'qty', true);
    expect(col(api, 'qty').slice(0, 3)).toEqual([10, 11, 12]);

    // Sideways: qty 40 → price, through text
    api.setCellRange({ startRowIndex: 3, endRowIndex: 3, startColId: 'qty', endColId: 'qty' });
    drag(el, 3, 'price');
    expect(api.getDisplayedRows()[3]!.data.price).toBe(40);
  });

  it('clears the cells a shrink leaves, unless suppressed, and skips what it must', () => {
    const { el, api } = setup();
    api.setCellRange({ startRowIndex: 0, endRowIndex: 3, startColId: 'name', endColId: 'qty' });
    expect(drag(el, 1, 'qty')).toBe(4);
    expect(col(api, 'qty').slice(0, 4)).toEqual([10, 20, null, null]);
    expect(col(api, 'name').slice(0, 4)).toEqual(['N1', 'N2', '', '']);
    expect(api.getCellRange()?.endRowIndex).toBe(1);

    const { el: el2, api: api2 } = setup({
      cellSelection: { handle: { mode: 'fill', suppressClearOnFillReduction: true } },
    });
    api2.setCellRange({ startRowIndex: 0, endRowIndex: 3, startColId: 'qty', endColId: 'qty' });
    drag(el2, 1, 'qty');
    expect(col(api2, 'qty').slice(0, 4)).toEqual([10, 20, 30, 40]);
    expect(api2.getCellRange()?.endRowIndex).toBe(1);

    // Not editable (done) and suppressFillHandle (price) are left alone
    const { el: el3, api: api3 } = setup({
      columnDefs: [
        { field: 'qty', dataType: 'number', editable: true },
        { field: 'price', dataType: 'number', editable: true, suppressFillHandle: true },
        { field: 'done', dataType: 'boolean' },
      ],
    });
    api3.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'price', endColId: 'done' });
    api3.applyTransaction({ update: [{ ...make(1)[0]!, price: 9, done: true }] });
    drag(el3, 2, 'done');
    expect(col(api3, 'price').slice(0, 3)).toEqual([9, 1.5, 1.5]);
    expect(col(api3, 'done').slice(0, 3)).toEqual([true, false, false]);
  });

  it('uses setFillValue and respects the direction', () => {
    const { el, api } = setup({
      cellSelection: {
        handle: {
          mode: 'fill',
          direction: 'y',
          setFillValue: ({ colDef, currentIndex, initialValues }) =>
            colDef.colId === 'name' ? `${initialValues[0]}-${currentIndex}` : false,
        },
      },
    });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'name', endColId: 'qty' });
    drag(el, 2, 'qty');
    expect(col(api, 'name').slice(0, 3)).toEqual(['N1', 'N1-0', 'N1-1']);
    expect(col(api, 'qty').slice(0, 3)).toEqual([10, 10, 10]);
    // 'y' only: sideways does nothing
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'qty', endColId: 'qty' });
    drag(el, 0, 'due');
    expect(api.getDisplayedRows()[0]!.data.due).toBe('2026-01-01');
  });

  it('leaves cells a span covers alone', () => {
    const { el, api } = setup({
      columnDefs: [
        { field: 'name', editable: true, colSpan: ({ data }) => (data.id === 3 ? 2 : 1) },
        { field: 'qty', dataType: 'number', editable: true },
      ],
    });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'qty', endColId: 'qty' });
    drag(el, 3, 'qty');
    expect(col(api, 'qty').slice(0, 4)).toEqual([10, 10, 30, 10]);
  });

  it('has no handle without the option', () => {
    const { el, api } = setup({ cellSelection: true });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'qty', endColId: 'qty' });
    expect(el.querySelector('.st-fill-handle')).toBeNull();
  });
});
