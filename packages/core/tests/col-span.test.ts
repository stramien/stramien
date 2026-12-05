import { afterEach, describe, expect, it } from 'vitest';
import { computeZoneSpans } from '../src/columns/col-span.js';
import { createGrid, type GridApi, type GridOptions, type ResolvedColDef } from '../src/index.js';

type Row = { id: number; kind: 'item' | 'note'; a: string; b: string; c: string; d: string };

const ROWS: Row[] = [
  { id: 1, kind: 'item', a: 'A1', b: 'B1', c: 'C1', d: 'D1' },
  { id: 2, kind: 'note', a: 'A long note over three columns', b: '', c: '', d: 'D2' },
  { id: 3, kind: 'item', a: 'A3', b: 'B3', c: 'C3', d: 'D3' },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      {
        field: 'a',
        width: 100,
        editable: true,
        colSpan: ({ data }) => (data.kind === 'note' ? 3 : 1),
      },
      { field: 'b', width: 80, editable: true },
      { field: 'c', width: 70, editable: true },
      { field: 'd', width: 70, editable: true },
    ],
    ...options,
  });
  return { el, api };
}

const cell = (el: HTMLElement, row: number, colId: string) =>
  el.querySelector<HTMLElement>(`.st-cell[data-st-row-index="${row}"][data-st-col-id="${colId}"]`)!;

describe('colSpan', () => {
  it('widens the spanning cell over the covered ones', () => {
    const { el } = setup();
    expect(cell(el, 1, 'a').style.width).toBe('250px');
    expect(cell(el, 1, 'a').getAttribute('aria-colspan')).toBe('3');
    expect(cell(el, 1, 'b').classList.contains('st-cell-span-covered')).toBe(true);
    expect(cell(el, 1, 'c').classList.contains('st-cell-span-covered')).toBe(true);
    expect(cell(el, 1, 'd').classList.contains('st-cell-span-covered')).toBe(false);
    // Other rows are untouched
    expect(cell(el, 0, 'a').style.width).toBe('100px');
    expect(cell(el, 0, 'a').hasAttribute('aria-colspan')).toBe(false);
  });

  it('follows data updates and column widths', () => {
    const { el, api } = setup();
    api.applyTransaction({ update: [{ ...ROWS[1]!, kind: 'item' }] });
    expect(cell(el, 1, 'a').style.width).toBe('100px');
    expect(cell(el, 1, 'b').classList.contains('st-cell-span-covered')).toBe(false);
    api.applyTransaction({ update: [{ ...ROWS[0]!, kind: 'note' }] });
    expect(cell(el, 0, 'a').style.width).toBe('250px');
    api.setColumnWidth('b', 120);
    expect(cell(el, 0, 'a').style.width).toBe('290px');
  });

  it('stops at the zone edge and ignores bad callbacks', () => {
    const cols = [
      { colId: 'x', width: 10, colSpan: 5 },
      { colId: 'y', width: 10 },
      { colId: 'z', width: 10, colSpan: () => Number.NaN },
    ] as unknown as ResolvedColDef<Row, unknown>[];
    const node = { data: ROWS[0] } as never;
    expect(computeZoneSpans(node, cols, {} as never)).toEqual([3, 0, 0]);
    const throwing = [
      {
        colId: 'x',
        width: 10,
        colSpan: () => {
          throw new Error('no');
        },
      },
      { colId: 'y', width: 10 },
    ] as unknown as ResolvedColDef<Row, unknown>[];
    expect(computeZoneSpans(node, throwing, {} as never)).toBeNull();
    // A pinned column spans only within its zone
    const { el } = setup({
      columnDefs: [
        { field: 'a', width: 100, pinned: 'left', colSpan: 3 },
        { field: 'b', width: 80 },
        { field: 'c', width: 60 },
      ],
    });
    expect(cell(el, 0, 'a').style.width).toBe('100px');
    expect(cell(el, 0, 'b').classList.contains('st-cell-span-covered')).toBe(false);
  });

  it('moves keyboard focus around covered cells, and never edits one', () => {
    const { el, api } = setup();
    const key = (k: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true }),
      );
    cell(el, 0, 'b').focus();
    cell(el, 0, 'b').click();
    key('ArrowDown');
    // Down from B into the note row lands on the spanning cell
    expect(document.activeElement).toBe(cell(el, 1, 'a'));
    key('ArrowRight');
    expect(document.activeElement).toBe(cell(el, 1, 'd'));
    key('ArrowLeft');
    expect(document.activeElement).toBe(cell(el, 1, 'a'));

    api.startEditingCell({ rowId: '2', colId: 'b' });
    expect(el.querySelector('.st-cell-editing')).toBeNull();
    // Tab from the spanning cell's editor skips the covered cells
    api.startEditingCell({ rowId: '2', colId: 'a' });
    const input = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
    );
    expect(el.querySelector('.st-cell-editing')?.getAttribute('data-st-col-id')).toBe('d');
  });
});
