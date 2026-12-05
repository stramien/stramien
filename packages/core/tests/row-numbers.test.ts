import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; age: number };

const make = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `P${i + 1}`, age: 50 - i }));

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: make(5),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'name' }, { field: 'age', dataType: 'number', filter: 'number' }],
    rowNumbers: true,
    ...options,
  });
  return { el, api };
}

/** Row number and name of each rendered row, top to bottom. */
const shown = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.st-cell-row-number')]
    .map((cell) => {
      const rowIdx = cell.dataset.stRowIndex!;
      const name = el.querySelector(
        `.st-cell[data-st-row-index="${rowIdx}"][data-st-col-id="name"]`,
      )?.textContent;
      return { idx: Number(rowIdx), text: `${cell.textContent}:${name}` };
    })
    .sort((a, b) => a.idx - b.idx)
    .map((r) => r.text);

describe('rowNumbers', () => {
  it('numbers the displayed rows and follows sorting and filtering', () => {
    const { el, api } = setup();
    expect(api.getColumns()[0]!.isRowNumberColumn).toBe(true);
    expect(shown(el)).toEqual(['1:P1', '2:P2', '3:P3', '4:P4', '5:P5']);
    api.setSortModel([{ colId: 'age', sort: 'asc' }]);
    expect(shown(el)).toEqual(['1:P5', '2:P4', '3:P3', '4:P2', '5:P1']);
    api.setColumnFilter('age', { filterType: 'number', operator: 'lessThan', value: 49 });
    expect(shown(el)).toEqual(['1:P5', '2:P4', '3:P3']);
  });

  it('counts over pages', () => {
    const { el, api } = setup({ rowData: make(12), pagination: true, paginationPageSize: 5 });
    api.goToNextPage();
    expect(shown(el)[0]).toBe('6:P6');
  });

  it('grows with the digits of the row count, unless given a width', () => {
    const { api } = setup();
    const width = () => api.getColumns()[0]!.width;
    const two = width();
    api.setRowData(make(150));
    expect(width()).toBeGreaterThan(two);
    const { api: fixed } = setup({ rowNumbers: { width: 60 }, rowData: make(1500) });
    expect(fixed.getColumns()[0]!.width).toBe(60);
  });

  it('turns on and off through updateOptions, and is never exported', () => {
    const { api } = setup({ rowNumbers: false });
    expect(api.getColumns().some((c) => c.isRowNumberColumn)).toBe(false);
    api.updateOptions({ rowNumbers: true });
    expect(api.getColumns()[0]!.isRowNumberColumn).toBe(true);
    expect(api.getDataAsCsv().split(/\r?\n/)[0]).toBe('Name,Age');
    expect(api.getState().columns?.some((c) => c.colId.includes('row_number'))).toBe(false);
  });

  it('selects a row of cells with cellSelection, and more rows with Shift', () => {
    const { el, api } = setup({ cellSelection: true });
    const numberCell = (row: number) =>
      el.querySelector<HTMLElement>(`.st-cell-row-number[data-st-row-index="${row}"]`)!;
    numberCell(1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(api.getCellRange()).toEqual({
      startRowIndex: 1,
      endRowIndex: 1,
      colIds: ['name', 'age'],
    });
    numberCell(3).dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true }),
    );
    expect(api.getCellRange()).toEqual({
      startRowIndex: 1,
      endRowIndex: 3,
      colIds: ['name', 'age'],
    });
    // Turned off: a row number click selects nothing
    api.updateOptions({ rowNumbers: { suppressCellSelectionIntegration: true } });
    api.setCellRange(null);
    el.querySelector<HTMLElement>('.st-cell-row-number[data-st-row-index="0"]')!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0 }),
    );
    expect(api.getCellRange()?.colIds ?? []).not.toContain('age');
  });
});
