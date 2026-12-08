import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type GridOptions,
  type ServerSideDatasource,
  type ServerSideGetRowsRequest,
} from '../src/index.js';

// Sort, filter and column events say who made the change (`source`), and setSortModel /
// setFilterModel with the model the grid already has change nothing and fire nothing.

interface Row {
  id: number;
  name: string;
  kind: string;
}

const ROWS: Row[] = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: `row ${i + 1}`,
  kind: i % 2 ? 'odd' : 'even',
}));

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
  const api = createGrid<Row>(el, {
    columnDefs: [
      { field: 'id', sortable: true, filter: 'number', resizable: true },
      { field: 'name', sortable: true, filter: 'text' },
      { field: 'kind', filter: 'set', floatingFilter: true },
    ],
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  return { el, api };
}

const header = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-root .st-header-cell[data-st-col-id="${colId}"]`)!;

function menuItem(el: HTMLElement, colId: string, label: string): HTMLButtonElement {
  header(el, colId).querySelector<HTMLElement>('.st-menu-btn')!.click();
  const items = [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
  const item = items.find((b) => b.textContent === label);
  if (!item) throw new Error(`no menu item ${label}: ${items.map((b) => b.textContent)}`);
  return item;
}

describe('setSortModel / setFilterModel with an unchanged model', () => {
  it('setSortModel(same) fires neither sortChanged nor stateChanged', () => {
    const onSortChanged = vi.fn();
    const onStateChanged = vi.fn();
    const onModelUpdated = vi.fn();
    const { api } = setup({ onSortChanged, onStateChanged, onModelUpdated });
    api.setSortModel([{ colId: 'name', sort: 'desc' }]);
    expect(onSortChanged).toHaveBeenCalledTimes(1);
    onSortChanged.mockClear();
    onStateChanged.mockClear();
    onModelUpdated.mockClear();

    api.setSortModel([{ colId: 'name', sort: 'desc' }]);
    api.setSortModel(api.getSortModel());
    expect(onSortChanged).not.toHaveBeenCalled();
    expect(onStateChanged).not.toHaveBeenCalled();
    expect(onModelUpdated).not.toHaveBeenCalled();

    api.setSortModel([]);
    expect(onSortChanged).toHaveBeenCalledTimes(1);
    api.setSortModel([]);
    expect(onSortChanged).toHaveBeenCalledTimes(1);
  });

  it('setFilterModel(same) fires nothing and keeps the current page', () => {
    const onFilterChanged = vi.fn();
    const onStateChanged = vi.fn();
    const { api } = setup({
      onFilterChanged,
      onStateChanged,
      pagination: true,
      paginationPageSize: 5,
    });
    api.setFilterModel({
      kind: { filterType: 'set', values: ['even'] },
      name: { filterType: 'text', operator: 'contains', value: 'row' },
    });
    expect(onFilterChanged).toHaveBeenCalledTimes(1);
    api.goToPage(2);
    onFilterChanged.mockClear();
    onStateChanged.mockClear();

    // Same content, other objects and key order
    api.setFilterModel({
      name: { filterType: 'text', operator: 'contains', value: 'row' },
      kind: { filterType: 'set', values: ['even'] },
    });
    api.setFilterModel(api.getFilterModel());
    expect(onFilterChanged).not.toHaveBeenCalled();
    expect(onStateChanged).not.toHaveBeenCalled();
    expect(api.getPaginationState().currentPage).toBe(2);

    api.setFilterModel({});
    expect(onFilterChanged).toHaveBeenCalledTimes(1);
  });

  it('still applies a model the caller changed in place after reading it', () => {
    const onSortChanged = vi.fn();
    const onFilterChanged = vi.fn();
    const { api } = setup({ onSortChanged, onFilterChanged });
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    api.setFilterModel({ name: { filterType: 'text', operator: 'contains', value: 'row 1' } });
    onSortChanged.mockClear();
    onFilterChanged.mockClear();

    const sort = api.getSortModel();
    sort[0]!.sort = 'desc';
    api.setSortModel(sort);
    expect(onSortChanged).toHaveBeenCalledTimes(1);
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'desc' }]);
    expect(api.getDisplayedRows()[0]?.data?.name).toBe('row 19');

    const filter = api.getFilterModel();
    (filter.name as { value: string }).value = 'row 2';
    api.setFilterModel(filter);
    expect(onFilterChanged).toHaveBeenCalledTimes(1);
    // row 2, row 20..29
    expect(api.getFilteredRowCount()).toBe(11);

    // Changing the read copy does not change the grid
    const set = api.getFilterModel();
    (set.name as { value: string }).value = 'nothing matches';
    expect(api.getFilterModel().name).toEqual({
      filterType: 'text',
      operator: 'contains',
      value: 'row 2',
    });
  });

  it('server-side: setSortModel(same) and setFilterModel(same) load nothing', async () => {
    const requests: ServerSideGetRowsRequest[] = [];
    const datasource: ServerSideDatasource<Row> = {
      getRows: async (params) => {
        requests.push(params);
        return { rows: ROWS.slice(0, 10), totalRows: ROWS.length };
      },
    };
    const { api } = setup({
      rowData: undefined,
      rowModelType: 'serverSide',
      serverSideDatasource: datasource,
      pagination: true,
      paginationPageSize: 10,
    });
    const settle = async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
    };
    await settle();
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    api.setFilterModel({ name: { filterType: 'text', operator: 'contains', value: 'r' } });
    await settle();
    const count = requests.length;

    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    api.setFilterModel({ name: { filterType: 'text', operator: 'contains', value: 'r' } });
    await settle();
    expect(requests.length).toBe(count);
  });
});

describe('source of sort, filter and column events', () => {
  it("sort: a header click is 'ui', the API is 'api', applyState is 'state'", () => {
    const onSortChanged = vi.fn();
    const { el, api } = setup({ onSortChanged });

    header(el, 'name').querySelector<HTMLElement>('.st-header-sort-btn')!.click();
    expect(onSortChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'ui', sortModel: [{ colId: 'name', sort: 'asc' }] }),
    );

    api.toggleColumnSort('name');
    expect(onSortChanged).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));

    api.setSortModel([{ colId: 'id', sort: 'desc' }]);
    expect(onSortChanged).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));

    onSortChanged.mockClear();
    api.applyState({ sortModel: [{ colId: 'name', sort: 'asc' }] });
    expect(onSortChanged).toHaveBeenCalledTimes(1);
    expect(onSortChanged).toHaveBeenLastCalledWith({
      api,
      source: 'state',
      sortModel: [{ colId: 'name', sort: 'asc' }],
    });

    // applyState with the sort the grid has does not fire sortChanged
    onSortChanged.mockClear();
    api.applyState({ sortModel: [{ colId: 'name', sort: 'asc' }] });
    api.applyState({ quickFilterText: '' });
    expect(onSortChanged).not.toHaveBeenCalled();
  });

  it('sort through the event bus carries the source too', () => {
    const { el, api } = setup();
    const sources: string[] = [];
    api.on('sortChanged', (e) => sources.push(e.source));
    header(el, 'id').querySelector<HTMLElement>('.st-header-sort-btn')!.click();
    api.setSortModel([]);
    api.applyState({ sortModel: [{ colId: 'id', sort: 'desc' }] });
    expect(sources).toEqual(['ui', 'api', 'state']);
  });

  it("filter: the floating filter is 'ui', the API is 'api', applyState is 'state'", () => {
    const onFilterChanged = vi.fn();
    const { el, api } = setup({ onFilterChanged });

    const select = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    select.value = 'odd';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onFilterChanged).toHaveBeenCalledTimes(1);
    expect(onFilterChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({
        source: 'ui',
        filterModel: { kind: { filterType: 'set', values: ['odd'] } },
      }),
    );

    api.setColumnFilter('kind', null);
    expect(onFilterChanged).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));
    api.setFilterModel({ id: { filterType: 'number', operator: 'greaterThan', value: 3 } });
    expect(onFilterChanged).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));
    api.setQuickFilter('row');
    expect(onFilterChanged).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));
    api.clearAllFilters();
    expect(onFilterChanged).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));

    onFilterChanged.mockClear();
    api.applyState({ quickFilterText: 'row 1' });
    expect(onFilterChanged).toHaveBeenCalledTimes(1);
    expect(onFilterChanged).toHaveBeenLastCalledWith({
      api,
      source: 'state',
      filterModel: {},
      quickFilterText: 'row 1',
    });
    onFilterChanged.mockClear();
    api.applyState({ filterModel: {}, quickFilterText: 'row 1', sortModel: [] });
    expect(onFilterChanged).not.toHaveBeenCalled();
  });

  it("an API call made by a listener of a 'ui' event is 'api'", () => {
    const filterSources: string[] = [];
    const { el, api } = setup({
      onSortChanged: (e) => {
        if (e.source === 'ui')
          e.api.setFilterModel({ id: { filterType: 'number', operator: 'greaterThan', value: 1 } });
      },
      onFilterChanged: (e) => filterSources.push(e.source),
    });
    header(el, 'name').querySelector<HTMLElement>('.st-header-sort-btn')!.click();
    expect(filterSources).toEqual(['api']);
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
  });

  it("columns: the column menu is 'ui', the API is 'api'", () => {
    const onColumnPinned = vi.fn();
    const onColumnMoved = vi.fn();
    const onColumnVisibilityChanged = vi.fn();
    const onColumnResized = vi.fn();
    const { el, api } = setup({
      onColumnPinned,
      onColumnMoved,
      onColumnVisibilityChanged,
      onColumnResized,
    });

    menuItem(el, 'name', 'Pin Left').click();
    expect(onColumnPinned).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'ui', colId: 'name', pinned: 'left' }),
    );
    api.setColumnPinned('name', null);
    expect(onColumnPinned).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));

    menuItem(el, 'id', 'Move Right').click();
    expect(onColumnMoved).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'ui' }));
    api.moveColumn('id', 0);
    expect(onColumnMoved).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));

    menuItem(el, 'kind', 'Hide Column').click();
    expect(onColumnVisibilityChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'ui', colId: 'kind', visible: false }),
    );
    api.setColumnVisible('kind', true);
    expect(onColumnVisibilityChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'api' }),
    );

    api.setColumnWidth('id', 222);
    expect(onColumnResized).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'api', colId: 'id', width: 222 }),
    );

    // Dragging the resize handle
    const pointer = (type: string, clientX: number) =>
      new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 5 });
    const handle = header(el, 'id').querySelector<HTMLElement>('.st-resize-handle')!;
    handle.dispatchEvent(pointer('pointerdown', 100));
    window.dispatchEvent(pointer('pointerup', 140));
    expect(onColumnResized).toHaveBeenLastCalledWith(
      expect.objectContaining({ source: 'ui', colId: 'id', width: 262, finished: true }),
    );

    // Auto-size from the column menu goes through setColumnWidth: still 'ui'
    onColumnResized.mockClear();
    // Autosize measures each cell's laid-out width at max-content
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const width =
        this.classList.contains('st-cell') || this.classList.contains('st-header-cell') ? 80 : 0;
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: width,
        bottom: 20,
        width,
        height: 20,
      } as DOMRect;
    });
    menuItem(el, 'id', 'Auto-size Column').click();
    expect(onColumnResized).toHaveBeenCalledTimes(1);
    expect(onColumnResized).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'ui' }));
    api.autoSizeColumn('name');
    expect(onColumnResized).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'api' }));
  });
});
