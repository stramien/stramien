import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CellValueChangedEvent,
  type ColDef,
  createGrid,
  type GridApi,
  type GridOptions,
} from '../src/index.js';

type Row = { id: string; name: string; qty: number; note?: string };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}, columnDefs?: ColDef<Row>[]) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const rows: Row[] = [
    { id: 'a', name: 'Apple', qty: 1 },
    { id: 'b', name: 'Banana', qty: 2 },
    { id: 'c', name: 'Cherry', qty: 3 },
  ];
  const changes: CellValueChangedEvent<Row>[] = [];
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: rows,
    columnDefs: columnDefs ?? [
      { field: 'name', editable: true },
      { field: 'qty', editable: true, dataType: 'number' },
    ],
    getRowId: ({ data }) => data.id,
    cellSelection: true,
    onCellValueChanged: (e) => changes.push(e),
    ...options,
  });
  const cell = (row: number, col: number) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-cell[data-st-row-index="${row}"][data-st-col-index="${col}"]`,
    )!;
  const mouse = (type: string, target: HTMLElement) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
  const drag = (from: [number, number], to: [number, number]) => {
    mouse('mousedown', cell(...from));
    mouse('mouseover', cell(...to));
    mouse('mouseup', cell(...to));
  };
  /** Ctrl+C on the current block: the text the grid puts on the clipboard. */
  const copy = (target: HTMLElement) => {
    let copied = '';
    const writeText = vi.fn((text: string) => {
      copied = text;
      return Promise.resolve();
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
    return copied;
  };
  const paste = (target: HTMLElement, text: string) => {
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(ev);
  };
  const live = () => el.querySelector('.st-sr-only[role="status"]')!.textContent;
  return { el, api, rows, changes, cell, mouse, drag, copy, paste, live };
}

describe('paste targets skip utility columns (C68)', () => {
  it('copy then paste round-trips when the range starts on the selection column', () => {
    const { api, rows, cell, mouse, drag, copy, paste } = setup({ rowSelection: 'multiple' });
    expect(api.getColumns()[0]!.colId).toBe('__st_selection__');
    drag([0, 0], [0, 2]);
    const text = copy(cell(0, 0));
    expect(text).toBe('Apple\t1');
    // Anchor the paste on the selection cell of the next row
    mouse('mousedown', cell(1, 0));
    mouse('mouseup', cell(1, 0));
    expect(api.getCellRange()?.colIds).toEqual(['__st_selection__']);
    paste(cell(1, 0), text);
    expect(rows[1]).toEqual({ id: 'b', name: 'Apple', qty: 1 });
  });

  it('a block of data columns pasted with the anchor on the selection column lands on the data', () => {
    const { rows, cell, drag, paste, live, api } = setup({ rowSelection: 'multiple' });
    drag([1, 0], [2, 0]);
    paste(cell(1, 0), 'Kiwi\t7\nLime\t8');
    expect(rows[1]).toEqual({ id: 'b', name: 'Kiwi', qty: 7 });
    expect(rows[2]).toEqual({ id: 'c', name: 'Lime', qty: 8 });
    expect(live()).toBe('Pasted 4 cells');
    // What was pasted is selected
    expect(api.getCellRange()?.colIds).toEqual(['name', 'qty']);
  });

  it('a single value filling a block that includes the selection column fills only data cells', () => {
    const { rows, cell, drag, paste, live } = setup({ rowSelection: 'multiple' });
    drag([0, 0], [1, 1]);
    paste(cell(0, 0), 'Fig');
    expect(rows[0]!.name).toBe('Fig');
    expect(rows[1]!.name).toBe('Fig');
    expect(live()).toBe('Pasted 2 cells');
  });

  it('copy then paste round-trips with rowNumbers on', () => {
    const { rows, cell, mouse, drag, copy, paste } = setup({ rowNumbers: true });
    drag([0, 0], [0, 2]);
    const text = copy(cell(0, 1));
    expect(text).toBe('Apple\t1');
    mouse('mousedown', cell(1, 1));
    mouse('mouseup', cell(1, 1));
    paste(cell(1, 1), text);
    expect(rows[1]).toEqual({ id: 'b', name: 'Apple', qty: 1 });
  });

  it('a paste anchored on the row-number column lands on the data columns', () => {
    const { api, rows, cell, mouse, paste } = setup({
      rowNumbers: { suppressCellSelectionIntegration: true },
    });
    const first = api.getColumns()[0]!.colId;
    expect(first).not.toBe('name');
    mouse('mousedown', cell(1, 0));
    mouse('mouseup', cell(1, 0));
    expect(api.getCellRange()?.colIds).toEqual([first]);
    paste(cell(1, 0), 'Apple\t1');
    expect(rows[1]).toEqual({ id: 'b', name: 'Apple', qty: 1 });
  });
});

describe('paste skips cells a column span covers (C42)', () => {
  const spanCols: ColDef<Row>[] = [
    { field: 'name', editable: true, colSpan: ({ data }) => (data?.id === 'a' ? 2 : 1) },
    { field: 'qty', editable: true, dataType: 'number' },
    { field: 'note', editable: true },
  ];

  it('leaves a covered cell unchanged and reports it as skipped', () => {
    const { rows, changes, cell, drag, paste, live } = setup({}, spanCols);
    drag([0, 0], [1, 0]);
    paste(cell(0, 0), 'X\t9\tN1\nY\t8\tN2');
    // Row a: qty is covered by name's span
    expect(rows[0]).toEqual({ id: 'a', name: 'X', qty: 1, note: 'N1' });
    expect(rows[1]).toEqual({ id: 'b', name: 'Y', qty: 8, note: 'N2' });
    expect(changes.some((c) => c.node.id === 'a' && c.colDef.colId === 'qty')).toBe(false);
    expect(live()).toBe('Pasted 5 cells, skipped 1');
  });

  it('a single value filling a block skips covered cells', () => {
    const { rows, cell, drag, paste, live } = setup({}, spanCols);
    drag([0, 1], [1, 1]);
    paste(cell(0, 1), '5');
    expect(rows[0]!.qty).toBe(1);
    expect(rows[1]!.qty).toBe(5);
    expect(live()).toBe('Pasted 1 cell, skipped 1');
  });
});
