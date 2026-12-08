import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseClipboardTable, parsePastedNumber } from '../src/editing/clipboard.js';
import {
  type CellSelectionChangedEvent,
  type CellValueChangedEvent,
  createGrid,
  type GridOptions,
} from '../src/index.js';

interface Row {
  id: string;
  name: string;
  qty: number;
  price: number;
  code: string;
  done: boolean;
}

function data(): Row[] {
  return [
    { id: 'a', name: 'Apple', qty: 1, price: 10, code: 'A1', done: false },
    { id: 'b', name: 'Banana', qty: 2, price: 20, code: 'B2', done: false },
    { id: 'c', name: 'Cherry', qty: 3, price: 30, code: 'C3', done: true },
    { id: 'd', name: 'Date', qty: 4, price: 40, code: 'D4', done: false },
  ];
}

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const ranges: CellSelectionChangedEvent<Row>[] = [];
  const changes: CellValueChangedEvent<Row>[] = [];
  const rowClicks: string[] = [];
  const rows = data();
  const api = createGrid<Row>(el, {
    rowData: rows,
    columnDefs: [
      { field: 'name', editable: true },
      { field: 'qty', editable: true, dataType: 'number' },
      {
        field: 'price',
        editable: true,
        dataType: 'number',
        validator: ({ value }) => ((value as number) < 0 ? 'No negatives' : null),
      },
      { field: 'code' },
      { field: 'done', editable: true, dataType: 'boolean' },
    ],
    getRowId: ({ data }) => data.id,
    cellSelection: true,
    onCellSelectionChanged: (e) => ranges.push(e),
    onCellValueChanged: (e) => changes.push(e),
    onRowClicked: (e) => rowClicks.push(e.node.id),
    ...options,
  });
  const cell = (row: number, col: number) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-cell[data-st-row-index="${row}"][data-st-col-index="${col}"]`,
    )!;
  const mouse = (type: string, target: HTMLElement, init: MouseEventInit = {}) =>
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }),
    );
  const drag = (from: [number, number], to: [number, number]) => {
    mouse('mousedown', cell(...from));
    mouse('mouseover', cell(...to));
    mouse('mouseup', cell(...to));
  };
  const key = (target: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
  const paste = (target: HTMLElement, text: string) => {
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(ev);
    return ev;
  };
  const live = () => el.querySelector('.st-sr-only[role="status"]')!.textContent;
  return { el, api, rows, ranges, changes, rowClicks, cell, mouse, drag, key, paste, live };
}

describe('parseClipboardTable', () => {
  it('splits rows and tabs, drops a trailing line break, reads quoted cells', () => {
    expect(parseClipboardTable('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(parseClipboardTable('"x\ty"\t"say ""hi"""\n"two\nlines"\tz')).toEqual([
      ['x\ty', 'say "hi"'],
      ['two\nlines', 'z'],
    ]);
    expect(parseClipboardTable('single')).toEqual([['single']]);
    expect(parseClipboardTable('a\t\tc')).toEqual([['a', '', 'c']]);
    expect(parseClipboardTable('5" screen')).toEqual([['5" screen']]);
  });
});

describe('parsePastedNumber', () => {
  it('reads formatted numbers', () => {
    // Separators read in the locale; en-US here so the test does not depend on the machine
    expect(parsePastedNumber('1250', 'en-US')).toBe(1250);
    expect(parsePastedNumber('$1,250.50', 'en-US')).toBe(1250.5);
    expect(parsePastedNumber('(1,250)', 'en-US')).toBe(-1250);
    expect(parsePastedNumber('€ 1.250,75', 'en-US')).toBe(1250.75);
    expect(parsePastedNumber('3,5', 'en-US')).toBe(3.5);
    expect(parsePastedNumber('12 %', 'en-US')).toBe(12);
    expect(parsePastedNumber('abc', 'en-US')).toBeNull();
  });
});

describe('cell selection', () => {
  it('drag selects a block, draws it and reports it', () => {
    const { api, ranges, cell, drag } = setup();
    drag([0, 1], [2, 3]);
    expect(api.getCellRange()).toEqual({
      startRowIndex: 0,
      endRowIndex: 2,
      colIds: ['qty', 'price', 'code'],
    });
    expect(ranges.at(-1)!.range).toEqual(api.getCellRange());
    expect(cell(1, 2).classList.contains('st-cell-range')).toBe(true);
    expect(cell(1, 2).getAttribute('aria-selected')).toBe('true');
    expect(cell(0, 1).classList.contains('st-range-top')).toBe(true);
    expect(cell(0, 1).classList.contains('st-range-left')).toBe(true);
    expect(cell(2, 3).classList.contains('st-range-bottom')).toBe(true);
    expect(cell(2, 3).classList.contains('st-range-right')).toBe(true);
    expect(cell(3, 1).classList.contains('st-cell-range')).toBe(false);
    expect(cell(0, 0).classList.contains('st-cell-range')).toBe(false);
  });

  it('the click that ends a drag does not count as a row click', () => {
    const { rowClicks, cell, mouse, drag } = setup();
    drag([0, 0], [1, 1]);
    mouse('click', cell(1, 1));
    expect(rowClicks).toEqual([]);
    // A plain click still does
    mouse('mousedown', cell(2, 0));
    mouse('mouseup', cell(2, 0));
    mouse('click', cell(2, 0));
    expect(rowClicks).toEqual(['c']);
  });

  it('Shift+click extends from the fixed corner', () => {
    const { api, cell, mouse } = setup();
    mouse('mousedown', cell(1, 0));
    mouse('mouseup', cell(1, 0));
    mouse('mousedown', cell(3, 2), { shiftKey: true });
    expect(api.getCellRange()).toEqual({
      startRowIndex: 1,
      endRowIndex: 3,
      colIds: ['name', 'qty', 'price'],
    });
  });

  it('Shift+arrows extend, plain arrows collapse, Escape clears', () => {
    const { api, cell, key } = setup();
    const start = cell(0, 0);
    start.focus();
    key(start, 'ArrowDown', { shiftKey: true });
    key(document.activeElement as HTMLElement, 'ArrowRight', { shiftKey: true });
    expect(api.getCellRange()).toEqual({
      startRowIndex: 0,
      endRowIndex: 1,
      colIds: ['name', 'qty'],
    });
    key(document.activeElement as HTMLElement, 'Escape');
    expect(api.getCellRange()).toBeNull();

    const again = cell(2, 2);
    again.focus();
    key(again, 'ArrowUp', { shiftKey: true });
    key(document.activeElement as HTMLElement, 'ArrowDown');
    // Collapsed to the newly focused cell
    expect(api.getCellRange()).toEqual({ startRowIndex: 2, endRowIndex: 2, colIds: ['price'] });
  });

  it('Ctrl+C copies the block as tab-separated text', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { cell, drag, key } = setup();
    drag([1, 0], [2, 2]);
    key(cell(2, 2), 'c', { ctrlKey: true });
    expect(writeText).toHaveBeenCalledWith('Banana\t2\t20\nCherry\t3\t30');
  });

  it('pastes a block into editable cells, parsing values, as one undo step', () => {
    const { api, rows, changes, cell, mouse, paste, live } = setup({ locale: 'en-US' });
    mouse('mousedown', cell(0, 0));
    mouse('mouseup', cell(0, 0));
    const ev = paste(cell(0, 0), 'Avocado\t$1,200\t-5\tX9\nBlueberry\t7\t25\tY9\n');
    expect(ev.defaultPrevented).toBe(true);
    expect(rows[0]).toMatchObject({ name: 'Avocado', qty: 1200, price: 10, code: 'A1' });
    expect(rows[1]).toMatchObject({ name: 'Blueberry', qty: 7, price: 25, code: 'B2' });
    expect(changes.every((c) => c.source === 'paste')).toBe(true);
    expect(changes).toHaveLength(5);
    // -5 fails the validator, code is not editable
    expect(live()).toBe('Pasted 5 cells, skipped 3');
    expect(api.getCellRange()).toEqual({
      startRowIndex: 0,
      endRowIndex: 1,
      colIds: ['name', 'qty', 'price', 'code'],
    });

    api.undoCellEditing();
    expect(rows[0]).toMatchObject({ name: 'Apple', qty: 1, price: 10 });
    expect(rows[1]).toMatchObject({ name: 'Banana', qty: 2, price: 20 });
    expect(api.canUndo()).toBe(false);
    api.redoCellEditing();
    expect(rows[1]!.name).toBe('Blueberry');
  });

  it('a single value fills the whole block; booleans and bad numbers are handled', () => {
    const { rows, cell, drag, paste, live } = setup();
    drag([0, 1], [2, 1]);
    paste(cell(0, 1), '9');
    expect(rows.slice(0, 3).map((r) => r.qty)).toEqual([9, 9, 9]);
    expect(rows[3]!.qty).toBe(4);

    drag([0, 4], [1, 4]);
    paste(cell(0, 4), 'yes');
    expect(rows[0]!.done).toBe(true);
    expect(rows[1]!.done).toBe(true);

    drag([3, 1], [3, 1]);
    paste(cell(3, 1), 'lots');
    expect(rows[3]!.qty).toBe(4);
    expect(live()).toBe('Pasted 0 cells, skipped 1');
  });

  it('is off by default: no block, paste ignored', () => {
    const { api, rows, cell, drag, paste } = setup({ cellSelection: undefined });
    drag([0, 0], [1, 1]);
    expect(api.getCellRange()).toBeNull();
    expect(cell(0, 0).classList.contains('st-cell-range')).toBe(false);
    const ev = paste(cell(0, 0), 'X');
    expect(ev.defaultPrevented).toBe(false);
    expect(rows[0]!.name).toBe('Apple');
  });

  it('cellSelection: { paste: false } selects but does not paste', () => {
    const { api, rows, cell, drag, paste } = setup({ cellSelection: { paste: false } });
    drag([0, 0], [1, 1]);
    expect(api.getCellRange()).not.toBeNull();
    paste(cell(0, 0), 'X');
    expect(rows[0]!.name).toBe('Apple');
  });

  it('setCellRange / getCellRange, and sorting clears the block', () => {
    const { api, ranges, cell } = setup();
    api.setCellRange({ startRowIndex: 3, endRowIndex: 1, startColId: 'price', endColId: 'name' });
    expect(api.getCellRange()).toEqual({
      startRowIndex: 1,
      endRowIndex: 3,
      colIds: ['name', 'qty', 'price'],
    });
    expect(cell(2, 1).classList.contains('st-cell-range')).toBe(true);
    api.setSortModel([{ colId: 'name', sort: 'desc' }]);
    expect(api.getCellRange()).toBeNull();
    expect(ranges.at(-1)!.range).toBeNull();
    expect(cell(2, 1).classList.contains('st-cell-range')).toBe(false);
  });
});

describe('cellSelection switched at runtime (updateOptions)', () => {
  const block = { startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'qty' };

  for (const off of [false, undefined]) {
    for (const cellSelectionSummary of [undefined, false]) {
      it(`cellSelection: ${off} (summary ${cellSelectionSummary ?? 'on'}) clears the block, its drawing, and reports it once`, () => {
        const { el, api, ranges, cell } = setup({ cellSelectionSummary });
        api.setCellRange(block);
        expect(cell(0, 0).classList.contains('st-cell-range')).toBe(true);
        const before = ranges.length;
        api.updateOptions({ cellSelection: off });
        expect(api.getCellRange()).toBeNull();
        expect(ranges.length).toBe(before + 1);
        expect(ranges.at(-1)!.range).toBeNull();
        expect(el.querySelector('.st-cell-range')).toBeNull();
        expect(el.querySelector('.st-has-cell-range')).toBeNull();
        expect(el.querySelector('[aria-multiselectable]')).toBeNull();
        // Switched back on, the old block does not come back
        api.updateOptions({ cellSelection: true });
        expect(api.getCellRange()).toBeNull();
        expect(el.querySelector('.st-cell-range')).toBeNull();
        expect(el.querySelector('[aria-multiselectable="true"]')).not.toBeNull();
        expect(ranges.length).toBe(before + 1);
      });
    }
  }

  it('switching it off without a block reports nothing', () => {
    const { api, ranges } = setup();
    api.updateOptions({ cellSelection: false });
    expect(ranges).toEqual([]);
  });

  it('a new config object with the same flag keeps the block', () => {
    const { api, ranges } = setup({ cellSelection: { paste: true } });
    api.setCellRange(block);
    const before = ranges.length;
    api.updateOptions({ cellSelection: { paste: true } });
    expect(api.getCellRange()).not.toBeNull();
    expect(ranges.length).toBe(before);
  });

  it('adding a fill handle to the config shows it on the selected block', () => {
    const { el, api } = setup();
    api.setCellRange(block);
    expect(el.querySelector('.st-fill-handle-cell')).toBeNull();
    api.updateOptions({ cellSelection: { handle: { mode: 'fill' } } });
    expect(el.querySelector('.st-fill-handle-cell')).not.toBeNull();
    api.updateOptions({ cellSelection: true });
    expect(el.querySelector('.st-fill-handle-cell')).toBeNull();
  });
});
