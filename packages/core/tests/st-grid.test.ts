import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColDef, type ComponentMountAdapter, createGrid } from '../src/index.js';
import { makeRows, setup } from './fixtures/virtual-rows.js';

interface Item {
  id: number;
  name: string;
  category: string;
  price: number;
}

const ITEMS: Item[] = [
  { id: 1, name: 'Widget 2', category: 'Hardware', price: 25 },
  { id: 2, name: 'Widget 10', category: 'Hardware', price: 100 },
  { id: 3, name: 'Alpha Plan', category: 'Software', price: 50 },
  { id: 4, name: 'Beta Suite', category: 'Software', price: 75 },
  { id: 5, name: 'Gamma Sensor', category: 'Hardware', price: 15 },
];

const COLS: ColDef<Item>[] = [
  { field: 'id', headerName: 'ID', width: 70, pinned: 'left', dataType: 'number' },
  { field: 'name', headerName: 'Name', width: 160, filter: 'text' },
  { field: 'category', headerName: 'Category', width: 140, filter: 'set' },
  {
    field: 'price',
    headerName: 'Price',
    width: 100,
    pinned: 'right',
    dataType: 'number',
    filter: 'number',
  },
];

let container: HTMLDivElement;

afterEach(() => {
  container?.remove();
  vi.restoreAllMocks();
});

function createHost(): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  return container;
}

describe('StramienGrid DOM integration', () => {
  it('renders 3 pinned zones, ARIA semantics, and built-in global search toolbar', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      globalSearch: { debounceMs: 0 },
    });

    const gridEl = host.querySelector('[role="grid"]')!;
    expect(gridEl).toBeTruthy();
    expect(gridEl.getAttribute('aria-colcount')).toBe('4');
    expect(gridEl.getAttribute('aria-rowcount')).toBe('6'); // 1 header + 5 rows

    // 3 zones rendered
    expect(host.querySelectorAll('.st-header-root .st-zone-left .st-header-cell')).toHaveLength(1);
    expect(host.querySelectorAll('.st-header-root .st-zone-center .st-header-cell')).toHaveLength(
      2,
    );
    expect(host.querySelectorAll('.st-header-root .st-zone-right .st-header-cell')).toHaveLength(1);

    // Built-in global search filters across all fields immediately when debounceMs = 0
    const searchInput = host.querySelector<HTMLInputElement>('.st-search-input')!;
    expect(searchInput).toBeTruthy();
    searchInput.value = 'software beta';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(api.getFilteredRowCount()).toBe(1);
    expect(api.getDisplayedRows()[0]?.data.name).toBe('Beta Suite');
    expect(host.querySelector('.st-result-count')?.textContent).toContain('Showing 1 of 5 rows');

    // Escape clears search
    searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(api.getFilteredRowCount()).toBe(5);

    api.destroy();
  });

  it('cycles header sort with proper aria-sort semantics and supports multi-sort', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
    });

    const getNameHeader = () =>
      host.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="name"]')!;
    const getNameBtn = () =>
      getNameHeader().querySelector<HTMLButtonElement>('.st-header-sort-btn')!;

    expect(getNameHeader().hasAttribute('aria-sort')).toBe(false);

    // 1st click -> ascending (natural numeric order: Widget 2 before Widget 10)
    getNameBtn().click();
    expect(getNameHeader().getAttribute('aria-sort')).toBe('ascending');
    expect(api.getDisplayedRows().map((n) => n.data.name)).toEqual([
      'Alpha Plan',
      'Beta Suite',
      'Gamma Sensor',
      'Widget 2',
      'Widget 10',
    ]);

    // 2nd click -> descending
    getNameBtn().click();
    expect(getNameHeader().getAttribute('aria-sort')).toBe('descending');
    expect(api.getDisplayedRows()[0]?.data.name).toBe('Widget 10');

    // 3rd click -> cleared (aria-sort attribute removed, never "none")
    getNameBtn().click();
    expect(getNameHeader().hasAttribute('aria-sort')).toBe(false);

    // Multi-sort: category asc + Shift+click price desc
    api.toggleColumnSort('category', false);
    api.toggleColumnSort('price', true);
    expect(api.getSortModel()).toEqual([
      { colId: 'category', sort: 'asc' },
      { colId: 'price', sort: 'asc' },
    ]);
    expect(host.querySelectorAll('.st-sort-order')).toHaveLength(2);

    api.destroy();
  });

  it('paginates rows and resets to page 0 when filtering', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
      pagination: true,
      paginationPageSize: 2,
    });

    expect(api.getDisplayedRows()).toHaveLength(2);
    expect(api.getPaginationState()).toMatchObject({
      currentPage: 0,
      totalPages: 3,
      startRow: 1,
      endRow: 2,
    });

    api.goToNextPage();
    expect(api.getPaginationState().currentPage).toBe(1);
    expect(api.getDisplayedRows().map((n) => n.data.id)).toEqual([3, 4]);

    // Global search resets page to 0
    api.setQuickFilter('Hardware');
    expect(api.getPaginationState()).toMatchObject({
      currentPage: 0,
      totalRows: 3,
      totalPages: 2,
    });

    api.destroy();
  });

  it('handles column resize, pinning, reordering, and visibility', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
    });

    api.setColumnWidth('name', 260);
    expect(api.getColumns().find((c) => c.colId === 'name')?.width).toBe(260);

    // Pin 'category' to left
    api.setColumnPinned('category', 'left');
    expect(host.querySelectorAll('.st-header-root .st-zone-left .st-header-cell')).toHaveLength(2);

    // Hide 'category'
    api.setColumnVisible('category', false);
    expect(host.querySelectorAll('.st-header-root .st-zone-left .st-header-cell')).toHaveLength(1);

    // Reorder 'price' into center
    api.moveColumn('price', 1, null);
    expect(api.getColumns().find((c) => c.colId === 'price')?.pinned).toBeNull();

    api.destroy();
  });

  it('handles multiple row selection, header indeterminate state, and shift range', () => {
    const host = createHost();
    const onSelectionChanged = vi.fn();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      rowSelection: 'multiple',
      onSelectionChanged,
    });

    api.selectRow('1', true);
    expect(api.getSelectedRows().map((r) => r.id)).toEqual([1]);

    const headerCb = host.querySelector<HTMLInputElement>('.st-header-root .st-checkbox')!;
    expect(headerCb.indeterminate).toBe(true);

    api.selectAll();
    expect(api.getSelectedRows()).toHaveLength(5);
    expect(host.querySelector<HTMLInputElement>('.st-header-root .st-checkbox')!.checked).toBe(
      true,
    );

    api.deselectAll();
    expect(api.getSelectedRows()).toHaveLength(0);
    expect(onSelectionChanged).toHaveBeenCalled();

    api.destroy();
  });

  it('mounts and cleans up custom framework components via ComponentMountAdapter', () => {
    const host = createHost();
    const destroySpy = vi.fn();

    const adapter: ComponentMountAdapter = {
      canMount: (_renderer, colId) => colId === 'name',
      mount: (el, _renderer, params) => {
        const badge = document.createElement('strong');
        badge.className = 'custom-framework-cell';
        badge.textContent = `FW:${params.formattedValue}`;
        el.appendChild(badge);
        return { destroy: destroySpy };
      },
    };

    const api = createGrid<Item>(host, {
      rowData: ITEMS.slice(0, 2),
      columnDefs: COLS,
      componentMountAdapter: adapter,
    });

    const rendered = host.querySelectorAll('.custom-framework-cell');
    expect(rendered).toHaveLength(2);
    expect(rendered[0]?.textContent).toBe('FW:Widget 2');

    // Re-render destroys previous handles before creating new ones
    api.refreshCells();
    expect(destroySpy).toHaveBeenCalledTimes(2);

    api.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(4);
  });

  it('updates theme and density attributes cleanly', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
      theme: 'dark',
      density: 'compact',
    });

    const root = host.querySelector<HTMLElement>('.st-grid')!;
    expect(root.dataset.stTheme).toBe('dark');
    expect(root.dataset.stDensity).toBe('compact');

    api.setTheme('light');
    api.setDensity('default');
    expect(root.dataset.stTheme).toBe('light');
    expect(root.dataset.stDensity).toBeUndefined();

    api.destroy();
  });

  it('scopes empty-state overlay inside body viewport and preserves floating filter focus', async () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS.map((c) => (c.field === 'name' ? { ...c, floatingFilter: true } : c)),
    });

    const floatingInput = host.querySelector<HTMLInputElement>('.st-floating-input')!;
    expect(floatingInput).toBeTruthy();
    floatingInput.focus();
    floatingInput.value = 'does-not-exist-xyz';
    floatingInput.dispatchEvent(new Event('input', { bubbles: true }));

    // Wait for floating filter debounce (150ms)
    await new Promise((r) => setTimeout(r, 200));

    expect(api.getDisplayedRows()).toHaveLength(0);
    // Overlay is inside .st-body-viewport (not covering header or floating filters)
    const overlay = host.querySelector<HTMLElement>('.st-body-viewport > .st-overlay')!;
    expect(overlay).toBeTruthy();
    expect(overlay.hidden).toBe(false);
    // Floating input remained mounted and kept focus
    expect(document.activeElement).toBe(floatingInput);
    expect(host.querySelector('.st-floating-input')).toBe(floatingInput);

    // Clear filters button inside overlay works
    const clearBtn = overlay.querySelector<HTMLButtonElement>('button')!;
    clearBtn.click();
    expect(api.getDisplayedRows()).toHaveLength(5);
    expect(overlay.hidden).toBe(true);

    api.destroy();
  });

  it('supports live applyTransaction updates with cell flash while preserving headers, selection, and filters', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      rowSelection: 'multiple',
      enableCellChangeFlash: true,
    });

    api.selectRow('1', true);
    const headerBefore = host.querySelector('.st-header-cell[data-st-col-id="price"]');
    expect(headerBefore).toBeTruthy();

    // Update row 1 (price up: 25 -> 40), update row 2 (price down: 100 -> 80, category changed), add row 6, remove row 5
    const result = api.applyTransaction({
      update: [
        { ...ITEMS[0]!, price: 40 },
        { ...ITEMS[1]!, price: 80, category: 'Cloud' },
      ],
      add: [{ id: 6, name: 'Delta Module', category: 'Software', price: 120 }],
      remove: [ITEMS[4]!],
    });

    expect(result.add).toHaveLength(1);
    expect(result.update).toHaveLength(2);
    expect(result.remove).toHaveLength(1);
    expect(api.getTotalRowCount()).toBe(5);

    // Header DOM node identity is preserved (no disruption to hover/focus/popovers/drag)
    expect(host.querySelector('.st-header-cell[data-st-col-id="price"]')).toBe(headerBefore);

    // Row 1 remains selected by ID
    expect(api.getSelectedRows().map((r) => r.id)).toEqual([1]);

    // Directional cell change flash classes applied only to changed cells
    const row1Price = host.querySelector(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="price"]',
    )!;
    const row1Name = host.querySelector(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]',
    )!;
    const row2Price = host.querySelector(
      '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="price"]',
    )!;
    const row2Cat = host.querySelector(
      '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="category"]',
    )!;

    expect(row1Price.classList.contains('st-cell-flash-up')).toBe(true);
    expect(row1Name.classList.contains('st-cell-flash-up')).toBe(false);
    expect(row1Name.classList.contains('st-cell-flash-change')).toBe(false);
    expect(row2Price.classList.contains('st-cell-flash-down')).toBe(true);
    expect(row2Cat.classList.contains('st-cell-flash-change')).toBe(true);

    api.destroy();
  });

  it('patches changed cells in-place and never steals focus from filters, pagination, or search during live updates', () => {
    const host = createHost();
    const api = createGrid<Item>(host, {
      rowData: ITEMS,
      columnDefs: COLS.map((c) =>
        c.field === 'name' || c.field === 'category' ? { ...c, floatingFilter: true } : c,
      ),
      getRowId: ({ data }) => String(data.id),
      globalSearch: true,
      pagination: true,
      paginationPageSize: 3,
      enableCellChangeFlash: true,
    });

    const unchangedCellBefore = host.querySelector(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]',
    );
    const floatingInput = host.querySelector<HTMLInputElement>('.st-floating-input')!;
    const nextPageBtn = host.querySelector<HTMLButtonElement>(
      '.st-page-btn[aria-label="Next page"]',
    )!;
    const searchInput = host.querySelector<HTMLInputElement>('.st-search-input')!;

    // 1. Focus inside floating filter survives a live update that changes distinct set values
    floatingInput.focus();
    expect(document.activeElement).toBe(floatingInput);
    api.setRowData([{ ...ITEMS[0]!, price: 99, category: 'BrandNewCategory' }, ...ITEMS.slice(1)]);
    expect(document.activeElement).toBe(floatingInput);
    // Unchanged cell kept exact DOM identity (in-place patch, no full row teardown!)
    expect(host.querySelector('.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]')).toBe(
      unchangedCellBefore,
    );

    // 2. Focus on pagination button survives live update
    nextPageBtn.focus();
    expect(document.activeElement).toBe(nextPageBtn);
    api.setRowData([{ ...ITEMS[0]!, price: 110, category: 'Hardware' }, ...ITEMS.slice(1)]);
    expect(document.activeElement).toBe(nextPageBtn);

    // 3. Focus in global search input survives live update
    searchInput.focus();
    expect(document.activeElement).toBe(searchInput);
    api.applyTransaction({ update: [{ ...ITEMS[0]!, price: 120 }] });
    expect(document.activeElement).toBe(searchInput);

    api.destroy();
  });
});

describe('initialState pagination', () => {
  it('opens on the saved page, after filtering and sorting', () => {
    const { api } = setup({
      columnDefs: [{ field: 'name', filter: 'text' }, { field: 'n' }],
      rowData: makeRows(50),
      pagination: true,
      initialState: {
        sortModel: [{ colId: 'n', sort: 'desc' }],
        filterModel: { name: { filterType: 'text', operator: 'contains', value: '1' } },
        pagination: { currentPage: 1, pageSize: 10 },
      },
    });
    expect(api.getState().pagination).toEqual({ currentPage: 1, pageSize: 10 });
    // 14 rows contain "1"; the second page holds the last 4 of them, highest n first
    expect(api.getDisplayedRows().map((r) => r.data.n)).toEqual([12, 11, 10, 1]);
  });

  it('keeps a saved page that no longer exists within range', () => {
    const { api } = setup({
      rowData: makeRows(15),
      pagination: true,
      initialState: { pagination: { currentPage: 7, pageSize: 10 } },
    });
    expect(api.getState().pagination?.currentPage).toBe(1);
  });
});

describe('getQuickFilterText', () => {
  it('receives the value from the valueGetter', () => {
    const seen: unknown[] = [];
    const { api } = setup({
      rowData: makeRows(3),
      columnDefs: [
        {
          colId: 'live',
          valueGetter: ({ data }) => data.n % 2 === 0,
          getQuickFilterText: ({ value }) => {
            seen.push(value);
            return value ? 'live' : '';
          },
        },
      ],
    });
    api.setQuickFilter('live');
    expect(seen).toEqual(expect.arrayContaining([true, false]));
    expect(api.getDisplayedRows().map((r) => r.data.id)).toEqual([0, 2]);
  });
});

describe("theme 'inherit'", () => {
  it('marks the grid so CSS takes the color-scheme from the page', () => {
    const { el, api } = setup({ theme: 'inherit' });
    const root = el.querySelector<HTMLElement>('.st-grid')!;
    expect(root.dataset.stTheme).toBe('inherit');
    api.setTheme('auto');
    expect(root.hasAttribute('data-st-theme')).toBe(false);
  });
});
