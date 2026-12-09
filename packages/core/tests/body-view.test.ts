import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CellRendererParams, type ComponentMountAdapter, createGrid } from '../src/index.js';
import { makeRows, type Row, setup } from './fixtures/virtual-rows.js';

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
  vi.restoreAllMocks();
});

describe('ARIA structure', () => {
  it('exposes one row per data row with page-aware indices', () => {
    const el = host();
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `n${i}`, price: i }));
    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', pinned: 'left' },
        { field: 'name' },
        { field: 'price', pinned: 'right' },
      ],
      rowData: rows,
      pagination: true,
      paginationPageSize: 10,
      pinnedTopRowData: [{ id: -1, name: 'top', price: 0 }],
    });
    api.goToPage(2);
    const surface = el.querySelector('[role="grid"]') as HTMLElement;
    // header (1) + pinned top (1) + 30 data rows
    expect(surface.getAttribute('aria-rowcount')).toBe('32');
    const bodyRows = el.querySelectorAll('.st-body-viewport [role="row"]');
    expect(bodyRows.length).toBe(10);
    // first row of page 3 is data row 21 → after header and pinned row: 23
    expect(bodyRows[0]!.getAttribute('aria-rowindex')).toBe('23');
    // Each row holds its cells, pinned ones too: nothing to own elsewhere
    expect(bodyRows[0]!.querySelectorAll(':scope > * > [role="gridcell"]')).toHaveLength(3);
    expect(bodyRows[0]!.hasAttribute('aria-owns')).toBe(false);
    expect(
      el.querySelector('.st-pinned-top-root [role="row"]')?.getAttribute('aria-rowindex'),
    ).toBe('2');
    api.destroy();
  });
});

describe('refreshCells', () => {
  it('renders every rendered cell again in place from mutated data', () => {
    const { api, cell } = setup();
    const rows = api.getDisplayedRows();
    const before = cell(2, 'name')!;
    rows[2]!.data.name = 'Changed';
    api.refreshCells();
    expect(cell(2, 'name')).toBe(before);
    expect(before.textContent).toBe('Changed');
  });

  it('renders only the given columns and rows', () => {
    const { api, cell } = setup();
    const rows = api.getDisplayedRows();
    for (const r of rows.slice(0, 3)) {
      r.data.name = `new ${r.data.id}`;
      r.data.n = -1;
    }
    api.refreshCells({ columns: ['name'], rowIds: ['0', '2'] });
    expect(cell(0, 'name')!.textContent).toBe('new 0');
    expect(cell(2, 'name')!.textContent).toBe('new 2');
    expect(cell(1, 'name')!.textContent).toBe('Row 1');
    expect(cell(0, 'n')!.textContent).toBe('0');
  });

  it('updates cell components in place instead of mounting them again', () => {
    const mounts: string[] = [];
    const updates: string[] = [];
    const adapter: ComponentMountAdapter = {
      canMount: (r) => r === 'badge',
      mount: (container, _r, params: CellRendererParams<Row>) => {
        mounts.push(params.data.name);
        container.textContent = params.data.name;
        return {
          update: (p) => {
            updates.push((p.data as Row).name);
            container.textContent = (p.data as Row).name;
          },
          destroy: () => {},
        };
      },
    };
    const { api, cell } = setup({
      columnDefs: [{ field: 'name', cellRenderer: 'badge' as never }, { field: 'n' }],
      componentMountAdapter: adapter,
    });
    const mounted = mounts.length;
    api.getRowNode('1')!.data.name = 'Renamed';
    api.refreshCells({ columns: ['name'] });
    expect(mounts.length).toBe(mounted);
    expect(updates).toContain('Renamed');
    expect(cell(1, 'name')!.textContent).toBe('Renamed');
  });

  it('leaves the cell being edited alone', () => {
    const { el, api } = setup({ defaultColDef: { editable: true } });
    api.startEditingCell({ rowId: '1', colId: 'name' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = 'typing';
    api.refreshCells();
    expect(el.querySelector('.st-cell-editor-input')).toBe(input);
    expect(input.value).toBe('typing');
  });
});

describe('row index attribute', () => {
  it('is on body rows and follows the displayed order', () => {
    const { el, api } = setup({ rowData: makeRows(5) });
    const indexOf = (id: number) =>
      el.querySelector<HTMLElement>(`.st-body-center-inner .st-row[data-st-row-id="${id}"]`)!
        .dataset.stRowIndex;
    expect(indexOf(0)).toBe('0');
    expect(indexOf(4)).toBe('4');
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(indexOf(4)).toBe('0');
    expect(indexOf(0)).toBe('4');
  });
});
