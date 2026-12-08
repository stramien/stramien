import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColDef, createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; group: string };

/** The cap of set filter lists and the select editor's fallback options (dom-renderer.ts). */
const CAP = 500;

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(rows: Row[], options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: rows,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'id' },
      { field: 'name', filter: 'set', floatingFilter: true, editable: true },
      { field: 'group', filter: 'text' },
    ],
    ...options,
  });
  return { el, api };
}

const floatingOptions = (el: HTMLElement) =>
  [...el.querySelector<HTMLSelectElement>('.st-floating-select')!.options].map((o) => o.value);

const bodyCell = (el: HTMLElement, rowId: string, colId: string) =>
  el.querySelector<HTMLElement>(
    `.st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
  )!;

const rows = (n: number, name = (i: number) => `n${String(i).padStart(5, '0')}`): Row[] =>
  Array.from({ length: n }, (_, i) => ({ id: i, name: name(i), group: i % 2 ? 'odd' : 'even' }));

describe('distinct values across recomputes', () => {
  it('a sort or a filter on another column does not list the values again', () => {
    const total = 2_000;
    const format = vi.fn(({ value }: { value: unknown }) => String(value));
    const { el, api } = setup(
      rows(total, (i) => `n${i % 50}`),
      {
        columnDefs: [
          { field: 'id' },
          { field: 'name', filter: 'set', floatingFilter: true, valueFormatter: format },
          { field: 'group', filter: 'text' },
        ],
      },
    );
    expect(floatingOptions(el)).toHaveLength(51);
    format.mockClear();
    api.setSortModel([{ colId: 'id', sort: 'desc' }]);
    api.setColumnFilter('group', { filterType: 'text', operator: 'equals', value: 'odd' });
    expect(api.getFilteredRowCount()).toBe(total / 2);
    api.setSortModel([{ colId: 'id', sort: 'asc' }]);
    // Listing the values formats every row; the rendered cells are far fewer
    expect(format.mock.calls.length).toBeLessThan(total);
    expect(floatingOptions(el)).toHaveLength(51);
    api.destroy();
  });

  it('lists an edited value', () => {
    const { el, api } = setup(rows(3), {
      columnDefs: [
        { field: 'id' },
        { field: 'name', filter: 'set', floatingFilter: true, editable: true, cellEditor: 'text' },
      ],
    });
    expect(floatingOptions(el)).not.toContain('edited');
    api.startEditingCell({ rowId: '1', colId: 'name' });
    const input = bodyCell(el, '1', 'name').querySelector<HTMLInputElement>('input')!;
    input.value = 'edited';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    api.stopEditing();
    expect(api.getRowNode('1')?.data.name).toBe('edited');
    expect(floatingOptions(el)).toContain('edited');
    expect(floatingOptions(el)).not.toContain('n00001');
    api.destroy();
  });

  it('lists a value changed in place after refreshCells', () => {
    const data = rows(3);
    const { el, api } = setup(data);
    data[0]!.name = 'mutated';
    api.refreshCells();
    // Any later render reads the list
    api.setSortModel([{ colId: 'id', sort: 'desc' }]);
    expect(floatingOptions(el)).toContain('mutated');
    api.destroy();
  });

  it('lists the values again for a new formatter under the same column id', () => {
    const { el, api } = setup(rows(3));
    expect(floatingOptions(el)).toContain('n00000');
    const columnDefs: ColDef<Row>[] = [
      { field: 'id' },
      {
        field: 'name',
        filter: 'set',
        floatingFilter: true,
        valueFormatter: ({ value }) => String(value).toUpperCase(),
      },
    ];
    api.updateOptions({ columnDefs });
    expect(floatingOptions(el)).toContain('N00000');
    expect(floatingOptions(el)).not.toContain('n00000');
    api.destroy();
  });
});

describe('select editor without values', () => {
  // Row 0's value sorts last, past the cap
  const selectGrid = (total: number) =>
    setup(
      rows(total, (i) => (i === 0 ? 'zz-last' : `n${String(i).padStart(5, '0')}`)),
      {
        columnDefs: [{ field: 'id' }, { field: 'name', editable: true, cellEditor: 'select' }],
      },
    );

  it(`offers at most ${CAP} values plus a note on how many were left out`, () => {
    const { el, api } = selectGrid(2_000);
    api.startEditingCell({ rowId: '3', colId: 'name' });
    const select = bodyCell(el, '3', 'name').querySelector<HTMLSelectElement>('select')!;
    const options = [...select.options];
    expect(options.length).toBeLessThanOrEqual(CAP + 1);
    const note = options.at(-1)!;
    expect(note.disabled).toBe(true);
    expect(note.textContent).toBe('1500 more values not listed');
    expect(options.filter((o) => !o.disabled)).toHaveLength(CAP);
    expect(select.value).toBe('n00003');
    // Leaving without a change writes nothing
    api.stopEditing();
    expect(api.getRowNode('3')?.data.name).toBe('n00003');
    api.destroy();
  });

  it('keeps the current value when it is past the cap', () => {
    const { el, api } = selectGrid(2_000);
    api.startEditingCell({ rowId: '0', colId: 'name' });
    const select = bodyCell(el, '0', 'name').querySelector<HTMLSelectElement>('select')!;
    const options = [...select.options];
    expect(options.length).toBeLessThanOrEqual(CAP + 1);
    expect(select.value).toBe('zz-last');
    expect(options.filter((o) => !o.disabled)).toHaveLength(CAP);
    expect(options.at(-1)!.textContent).toBe('1500 more values not listed');
    // A value from the list is committed as usual
    select.dispatchEvent(new Event('pointerdown'));
    select.value = 'n00010';
    select.dispatchEvent(new Event('change'));
    api.stopEditing();
    expect(api.getRowNode('0')?.data.name).toBe('n00010');
    api.destroy();
  });

  it('adds no note when every value fits', () => {
    const { el, api } = selectGrid(20);
    api.startEditingCell({ rowId: '1', colId: 'name' });
    const select = bodyCell(el, '1', 'name').querySelector<HTMLSelectElement>('select')!;
    expect(select.options).toHaveLength(20);
    expect([...select.options].some((o) => o.disabled)).toBe(false);
    api.destroy();
  });
});
