import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColumnDefItem, createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: string; name?: string; a?: number; b?: number; price?: number };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}): GridApi<Row> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<Row>(el, {
    columnDefs: [{ field: 'id' }],
    rowData: [{ id: 'a' }],
    getRowId: ({ data }) => data.id,
    ...options,
  });
}

const present = (api: GridApi<Row>) => ['a', 'x'].filter((id) => api.getRowNode(id));

describe('applyTransactionAsync merges ops on ids the grid does not have (C53)', () => {
  it('update then add of an unknown id adds the row, like the sync path', () => {
    const api = setup();
    api.applyTransactionAsync({ update: [{ id: 'x' }] });
    api.applyTransactionAsync({ add: [{ id: 'x' }] });
    api.flushAsyncTransactions();
    expect(present(api)).toEqual(['a', 'x']);
  });

  it('remove then add of an unknown id adds the row', () => {
    const api = setup();
    api.applyTransactionAsync({ remove: [{ id: 'x' }] });
    api.applyTransactionAsync({ add: [{ id: 'x' }] });
    api.flushAsyncTransactions();
    expect(present(api)).toEqual(['a', 'x']);
  });

  it('remove then add of a known id still replaces it in place', () => {
    const api = setup({ columnDefs: [{ field: 'id' }, { field: 'name' }] });
    api.applyTransactionAsync({ remove: [{ id: 'a' }] });
    api.applyTransactionAsync({ add: [{ id: 'a', name: 'new' }] });
    api.flushAsyncTransactions();
    expect(api.getDisplayedRows().map((n) => n.data)).toEqual([{ id: 'a', name: 'new' }]);
  });
});

describe('duplicate getRowId values (C64)', () => {
  const dupes: Row[] = [
    { id: 'A', name: 'one' },
    { id: 'A', name: 'two' },
    { id: 'B', name: 'three' },
  ];

  it('warns once, naming the id and the row indexes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = setup({ rowData: dupes });
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes('getRowId'));
    expect(calls).toHaveLength(1);
    expect(String(calls[0]![0])).toContain('"A"');
    expect(String(calls[0]![0])).toMatch(/\b0\b.*\b1\b/);
    api.setRowData([...dupes]);
    api.applyTransaction({ add: [{ id: 'B' }] });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('getRowId'))).toHaveLength(1);
  });

  it('warns when a transaction adds an id that is already there', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = setup();
    expect(warn).not.toHaveBeenCalled();
    api.applyTransaction({ add: [{ id: 'a' }] });
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes('getRowId'));
    expect(calls).toHaveLength(1);
    expect(String(calls[0]![0])).toContain('"a"');
  });

  it('does not warn for unique ids or default ids', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    setup({ rowData: [{ id: 'a' }, { id: 'b' }] });
    const same = { id: 'z' };
    setup({ rowData: [same, same], getRowId: undefined });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('explicit colIds win over derived ones (C65)', () => {
  const colIds = (columnDefs: ColumnDefItem<Row>[]) =>
    setup({ columnDefs })
      .getColumns()
      .map((c) => c.colId);

  it('keeps an explicit colId that equals an earlier field and suffixes the field column', () => {
    expect(colIds([{ field: 'name' }, { colId: 'name', field: 'b' }])).toEqual(['name_1', 'name']);
    expect(colIds([{ field: 'price' }, { colId: 'price', valueGetter: () => 1 }])).toEqual([
      'price_1',
      'price',
    ]);
  });

  it('suffixes generated ids around reserved explicit ids', () => {
    expect(colIds([{ field: 'a' }, { field: 'a' }, { colId: 'a_1' }])).toEqual(['a', 'a_2', 'a_1']);
  });

  it('treats a null colId as not given', () => {
    const defs = [{ field: 'a' }, { colId: null, field: 'a' }] as unknown as ColumnDefItem<Row>[];
    expect(colIds(defs)).toEqual(['a', 'a_1']);
  });

  it('keeps the first of two equal explicit colIds and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const columnDefs: ColumnDefItem<Row>[] = [
      { colId: 'dup', field: 'a' },
      { colId: 'dup', field: 'b' },
    ];
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Row>(el, { columnDefs, rowData: [] });
    expect(api.getColumns().map((c) => c.colId)).toEqual(['dup', 'dup_1']);
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes('colId'));
    expect(calls).toHaveLength(1);
    expect(String(calls[0]![0])).toContain('"dup"');
    api.setColumnDefs(columnDefs);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('colId'))).toHaveLength(1);
  });
});
