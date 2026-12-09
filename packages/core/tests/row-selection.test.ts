import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

describe('selection', () => {
  it('keeps server-side selection across page changes', async () => {
    const all = Array.from({ length: 30 }, (_, i) => ({ id: i }));
    const api = createGrid<{ id: number }>(host(), {
      columnDefs: [{ field: 'id' }],
      rowModelType: 'serverSide',
      pagination: true,
      paginationPageSize: 10,
      getRowId: ({ data }) => String(data.id),
      rowSelection: 'multiple',
      serverSideDatasource: {
        getRows: async (r) => ({ rows: all.slice(r.startRow, r.endRow), totalRows: all.length }),
      },
    });
    const flush = () => new Promise((r) => setTimeout(r, 0));
    await flush();
    api.selectRow('3');
    api.goToNextPage();
    await flush();
    expect(api.getSelectedRows()).toEqual([{ id: 3 }]);
    api.selectRow('12');
    expect(api.getSelectedRows().map((r) => r.id)).toEqual([3, 12]);
    api.goToPreviousPage();
    await flush();
    expect(
      api
        .getSelectedRows()
        .map((r) => r.id)
        .sort((a, b) => a - b),
    ).toEqual([3, 12]);
    expect(api.getRowNode('3')?.selected).toBe(true);
    api.destroy();
  });

  it('emits selectionChanged when selected rows disappear from the data', () => {
    const onSelectionChanged = vi.fn();
    const rows = [{ id: 1 }, { id: 2 }];
    const api = createGrid(host(), {
      columnDefs: [{ field: 'id' }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      rowSelection: 'multiple',
      onSelectionChanged,
    });
    api.selectRow('2');
    onSelectionChanged.mockClear();
    api.setRowData([{ id: 1 }]);
    expect(onSelectionChanged).toHaveBeenCalledTimes(1);
    expect(api.getSelectedRows()).toEqual([]);
    api.destroy();
  });

  it('default row ids stay attached to the same row object after a removal', () => {
    const rows = [{ n: 'a' }, { n: 'b' }, { n: 'c' }];
    const api = createGrid(host(), {
      columnDefs: [{ field: 'n' }],
      rowData: rows,
      rowSelection: 'multiple',
    });
    // initial ids are still the row positions
    expect(api.getRowNode('1')?.data).toBe(rows[1]);
    api.selectRow('1'); // 'b'
    api.applyTransaction({ remove: [rows[0]!] });
    expect(api.getSelectedRows()).toEqual([{ n: 'b' }]);
    api.applyTransaction({ add: [{ n: 'd' }] });
    const ids = api.getDisplayedRows().map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    api.destroy();
  });
});

describe('default row ids with immutable data', () => {
  it('keeps selection when rows are replaced by updated copies', () => {
    const onSelectionChanged = vi.fn();
    const rows = [{ n: 'a' }, { n: 'b' }, { n: 'c' }];
    const api = createGrid(host(), {
      columnDefs: [{ field: 'n' }],
      rowData: rows,
      rowSelection: 'multiple',
      onSelectionChanged,
    });
    api.selectRow('1');
    onSelectionChanged.mockClear();
    api.setRowData(rows.map((r) => ({ ...r })));
    expect(api.getSelectedRows()).toEqual([{ n: 'b' }]);
    expect(onSelectionChanged).not.toHaveBeenCalled();
    api.destroy();
  });
});
