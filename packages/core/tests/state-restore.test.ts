import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColumnController } from '../src/columns/column-controller.js';
import { createGrid, type GridApi, type GridOptions, type GridState } from '../src/index.js';
import { normalizeState } from '../src/state/normalize-state.js';
import { COLS, makeHost, PRODUCTS, type Product } from './fixtures/products.js';

type Row = { id: number; a: number; b: string; cat: string; d: string };

const makeRows = (count: number): Row[] =>
  Array.from({ length: count }, (_, id) => ({
    id,
    a: id,
    b: `Row ${id}`,
    cat: id < 10 ? 'x' : 'y',
    d: `2024-01-${String((id % 28) + 1).padStart(2, '0')}`,
  }));

let hosts: HTMLElement[] = [];
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function grid(options: Partial<GridOptions<Row>> = {}): GridApi<Row> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<Row>(el, {
    columnDefs: [
      { field: 'a', filter: 'number' },
      { field: 'b', filter: 'text' },
      { field: 'cat', filter: 'set' },
    ],
    rowData: makeRows(2),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
}

/** Restored state as it comes out of JSON.parse: anything goes. */
const raw = (state: unknown) => state as Partial<GridState>;

describe('restored state is validated (C2)', () => {
  const corrupt: Record<string, unknown> = {
    sortModelObject: { sortModel: {} },
    sortModelBadItem: { sortModel: [null] },
    quickFilterNumber: { quickFilterText: 5 },
    filterModelNull: { filterModel: null },
    filterModelBadEntry: {
      filterModel: { a: { filterType: 'number', operator: 'inRange', value: 'abc' }, b: 'zzz' },
    },
    setFilterValuesNotArray: { filterModel: { cat: { filterType: 'set', values: 'x' } } },
    layoutBogus: { layout: 'nope' },
    pinnedBogus: { columns: [{ colId: 'a', pinned: 'middle' }] },
    aggBogus: { columns: [{ colId: 'a', aggFunc: '__proto__' }] },
    columnsNotArray: { columns: 'a' },
    pageNegative: { pagination: { pageSize: -5, currentPage: 1e9 } },
    pivotBad: { pivot: { mode: true, columns: 'a' } },
    rowGroupBad: { rowGroupColumns: 'a' },
    notAnObject: 'hello',
    nullState: null,
  };

  for (const [name, state] of Object.entries(corrupt)) {
    it(`${name}: initialState does not throw`, () => {
      expect(() => grid({ initialState: raw(state) })).not.toThrow();
    });
    it(`${name}: applyState does not throw`, () => {
      const api = grid();
      expect(() => api.applyState(raw(state))).not.toThrow();
      // Pivot mode stays on (without pivot columns), which shows one total row
      if (name !== 'pivotBad') expect(api.getDisplayedRows().length).toBe(2);
    });
  }

  it('keeps the valid parts of initialState and drops the invalid ones', () => {
    const api = grid({
      layoutToggle: true,
      initialState: raw({
        filterModel: null,
        sortModel: [
          { colId: 'a', sort: 'up' },
          { colId: 'a', sort: 'desc' },
        ],
        layout: 'nope',
        quickFilterText: 'Row',
      }),
    });
    const state = api.getState();
    expect(state.sortModel).toEqual([{ colId: 'a', sort: 'desc' }]);
    expect(state.filterModel).toEqual({});
    expect(state.layout).toBe('table');
    expect(state.quickFilterText).toBe('Row');
    expect(api.getDisplayedRows().map((r) => r.data.id)).toEqual([1, 0]);
  });

  it('warns once per restore, naming what it dropped', () => {
    grid({ initialState: raw({ sortModel: [{ colId: 'a', sort: 'up' }], layout: 'nope' }) });
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain('sortModel[0]');
    expect(message).toContain('layout');
  });

  it('does not warn for a valid state', () => {
    const api = grid({ pagination: true });
    api.applyState(api.getState());
    grid({ initialState: api.getState() });
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns once per grid for the same bad state', () => {
    const api = grid();
    api.applyState(raw({ layout: 'nope' }));
    api.applyState(raw({ layout: 'nope' }));
    expect(warn).toHaveBeenCalledTimes(1);
    api.applyState(raw({ quickFilterText: 5 }));
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('restores everything the grid saves, through JSON, without a warning', () => {
    const options: Partial<GridOptions<Row>> = {
      columnDefs: [
        { field: 'a', filter: 'number', enableRowGroup: true },
        { field: 'b', filter: 'text' },
        { field: 'cat', filter: 'set', enableRowGroup: true, enablePivot: true },
        { field: 'd', filter: 'date' },
      ],
      rowData: makeRows(60),
      pagination: true,
      paginationPageSize: 5,
      layoutToggle: true,
    };
    const api = grid(options);
    api.setColumnPinned('b', 'left');
    api.setColumnVisible('d', false);
    api.setColumnAggFunc('a', 'sum');
    api.setSortModel([{ colId: 'a', sort: 'desc' }]);
    api.setFilterModel({
      a: { filterType: 'number', operator: 'inRange', value: 2, valueTo: 50 },
      b: {
        filterType: 'text',
        operator: 'contains',
        value: 'Row',
        join: 'or',
        condition2: { operator: 'endsWith', value: '7' },
      },
      cat: { filterType: 'set', values: ['x', 'y'] },
      d: { filterType: 'date', operator: 'after', value: '2024-01-01', valueTo: null },
    });
    api.setQuickFilter('Row');
    api.setLayout('list');
    api.goToPage(2);
    const saved = JSON.parse(JSON.stringify(api.getState())) as GridState;
    expect(saved.pagination?.currentPage).toBe(2);

    const restored = grid({ ...options, initialState: saved });
    expect(restored.getState()).toEqual(api.getState());
    const applied = grid(options);
    applied.applyState(saved);
    expect(applied.getState()).toEqual(api.getState());
    expect(warn).not.toHaveBeenCalled();
  });

  it('restores grouping and pivot columns without a warning', () => {
    const options: Partial<GridOptions<Row>> = {
      columnDefs: [
        { field: 'a', aggFunc: 'sum' },
        { field: 'b', enableRowGroup: true },
        { field: 'cat', enableRowGroup: true, enablePivot: true },
      ],
    };
    const api = grid(options);
    api.setRowGroupColumns(['cat']);
    api.setPivotColumns(['b']);
    const saved = JSON.parse(JSON.stringify(api.getState())) as GridState;
    const restored = grid({ ...options, initialState: saved });
    expect(restored.getState()).toEqual(api.getState());
    expect(warn).not.toHaveBeenCalled();
  });

  it('reads numeric strings of a number filter as numbers', () => {
    const api = grid({ rowData: makeRows(20) });
    api.applyState(
      raw({ filterModel: { a: { filterType: 'number', operator: 'lessThan', value: '3' } } }),
    );
    expect(api.getFilterModel()).toEqual({
      a: { filterType: 'number', operator: 'lessThan', value: 3 },
    });
    expect(api.getDisplayedRows().length).toBe(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('applyState ignores a bogus layout and pinned side', () => {
    const api = grid({ layoutToggle: true });
    api.applyState(raw({ layout: 'nope', columns: [{ colId: 'a', pinned: 'middle' }] }));
    expect(api.getState().layout).toBe('table');
    expect(api.getState().columns.find((c) => c.colId === 'a')?.pinned).toBeNull();
  });

  it('normalizeState keeps well-typed entries and drops bad ones', () => {
    const issues: string[] = [];
    const out = normalizeState(
      {
        columns: [
          { colId: 'a', width: 120, pinned: 'left', hide: false, aggFunc: 'sum' },
          { colId: 5 },
          { colId: 'b', width: Number.NaN, pinned: 'middle', hide: 'yes', aggFunc: 'nope' },
        ],
        rowGroupColumns: ['a', 3, 'b'],
        pivot: { mode: true, columns: ['cat', null] },
        sortModel: [{ colId: 'a', sort: 'asc' }, null],
        filterModel: {
          a: { filterType: 'number', operator: 'equals', value: 1, condition2: 'x' },
          cat: { filterType: 'set', values: ['x', 2] },
          b: { filterType: 'weird' },
        },
        quickFilterText: 'q',
        layout: 'list',
        pagination: { currentPage: 2.7, pageSize: 0 },
      },
      issues,
    );
    expect(out).toEqual({
      columns: [
        { colId: 'a', width: 120, pinned: 'left', hide: false, aggFunc: 'sum' },
        { colId: 'b' },
      ],
      rowGroupColumns: ['a', 'b'],
      pivot: { mode: true, columns: ['cat'] },
      sortModel: [{ colId: 'a', sort: 'asc' }],
      filterModel: {
        a: { filterType: 'number', operator: 'equals', value: 1 },
        cat: { filterType: 'set', values: ['x'] },
      },
      quickFilterText: 'q',
      layout: 'list',
      pagination: { currentPage: 2 },
    });
    expect(issues.length).toBeGreaterThan(0);
  });
});

describe('the restored page is applied after the data and filters (C47)', () => {
  it('applyState lands on the page of the restored filter, not the current one', () => {
    const api = grid({ rowData: makeRows(100), pagination: true, paginationPageSize: 10 });
    api.setFilterModel({ cat: { filterType: 'set', values: ['x'] } });
    expect(api.getPaginationState().totalPages).toBe(1);
    api.applyState({ filterModel: {}, pagination: { currentPage: 3, pageSize: 10 } });
    expect(api.getPaginationState()).toMatchObject({ currentPage: 3, totalPages: 10 });
    expect(api.getDisplayedRows()[0]?.data.id).toBe(30);
  });

  it('applyState lands on the page after the quick filter is cleared', () => {
    const api = grid({ rowData: makeRows(100), pagination: true, paginationPageSize: 10 });
    api.setQuickFilter('zzz');
    api.applyState({ quickFilterText: '', pagination: { currentPage: 3, pageSize: 10 } });
    expect(api.getPaginationState().currentPage).toBe(3);
  });

  it('keeps an initialState page until the first rows arrive', () => {
    const api = grid({
      rowData: [],
      pagination: true,
      initialState: { pagination: { currentPage: 4, pageSize: 10 } },
    });
    api.setRowData(makeRows(100));
    expect(api.getPaginationState().currentPage).toBe(4);
    expect(api.getDisplayedRows()[0]?.data.id).toBe(40);
  });

  it('keeps an applyState page until the first rows arrive', () => {
    const api = grid({ rowData: [], pagination: true, paginationPageSize: 10 });
    api.applyState({ pagination: { currentPage: 2, pageSize: 10 } });
    api.setRowData(makeRows(100));
    expect(api.getPaginationState().currentPage).toBe(2);
  });

  it('saves the waiting page, so state saved before the rows arrive keeps it', () => {
    const saved: Array<number | undefined> = [];
    const api = grid({
      rowData: [],
      pagination: true,
      paginationPageSize: 10,
      onStateChanged: ({ state }) => saved.push(state.pagination?.currentPage),
    });
    api.applyState({ pagination: { currentPage: 2, pageSize: 10 } });
    expect(saved).toEqual([2]);
    expect(api.getState().pagination?.currentPage).toBe(2);
  });

  it('keeps an initialState page until rows arrive through updateOptions (adapters)', () => {
    const api = grid({
      rowData: [],
      pagination: true,
      initialState: { pagination: { currentPage: 4, pageSize: 10 } },
    });
    api.updateOptions({ rowData: makeRows(100) });
    expect(api.getPaginationState().currentPage).toBe(4);
    expect(api.getDisplayedRows()[0]?.data.id).toBe(40);
  });

  it('keeps an initialState page until rows arrive through a transaction', () => {
    const api = grid({
      rowData: [],
      pagination: true,
      initialState: { pagination: { currentPage: 4, pageSize: 10 } },
    });
    api.applyTransaction({ add: makeRows(100) });
    expect(api.getPaginationState().currentPage).toBe(4);
    expect(api.getDisplayedRows()[0]?.data.id).toBe(40);
  });

  it('drops a pending page once the user changes the page or the filter', () => {
    const api = grid({
      rowData: [],
      pagination: true,
      initialState: { pagination: { currentPage: 4, pageSize: 10 } },
    });
    api.setQuickFilter('Row');
    api.setRowData(makeRows(100));
    expect(api.getPaginationState().currentPage).toBe(0);
  });

  it('a later setRowData keeps the page the user is on', () => {
    const api = grid({ rowData: [], pagination: true, paginationPageSize: 10 });
    api.setRowData(makeRows(100));
    api.goToPage(5);
    api.setRowData(makeRows(100));
    expect(api.getPaginationState().currentPage).toBe(5);
  });
});

describe('applyColumnState refits the columns (C61)', () => {
  const visibleWidths = (cc: ColumnController) =>
    cc.getVisibleColumns().map((c) => `${c.colId}:${c.width}`);

  it('hiding one of three fitted columns refits the other two', () => {
    const cc = new ColumnController();
    cc.setFitColumns(true);
    cc.setColumnDefs([{ field: 'a' }, { field: 'b' }, { field: 'c' }], {}, undefined, false);
    cc.setViewportWidth(900);
    expect(visibleWidths(cc)).toEqual(['a:300', 'b:300', 'c:300']);
    cc.applyColumnState([
      { colId: 'a', hide: true, pinned: null },
      { colId: 'b', hide: false, pinned: null },
      { colId: 'c', hide: false, pinned: null },
    ]);
    expect(visibleWidths(cc)).toEqual(['b:450', 'c:450']);
  });

  it('hiding a fixed column grows the flex columns', () => {
    const cc = new ColumnController();
    cc.setColumnDefs(
      [
        { field: 'a', width: 200 },
        { field: 'b', flex: 1 },
        { field: 'c', flex: 1 },
      ],
      {},
      undefined,
      false,
    );
    cc.setViewportWidth(900);
    expect(visibleWidths(cc)).toEqual(['a:200', 'b:350', 'c:350']);
    cc.applyColumnState([
      { colId: 'a', hide: true, pinned: null },
      { colId: 'b', hide: false, pinned: null },
      { colId: 'c', hide: false, pinned: null },
    ]);
    expect(visibleWidths(cc)).toEqual(['b:450', 'c:450']);
  });
});

describe('saving, resetting and restoring the grid state', () => {
  it('persists and restores full grid state (columns, sort, filter, search, pagination) and resets cleanly', () => {
    const el = makeHost();
    const onStateChanged = vi.fn();
    const api = createGrid<Product>(el, {
      rowData: PRODUCTS,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      globalSearch: true,
      columnChooser: true,
      pagination: true,
      paginationPageSize: 2,
      onStateChanged,
    });

    api.setColumnWidth('name', 260);
    api.setColumnPinned('price', 'right');
    api.setColumnVisible('category', false);
    api.setSortModel([{ colId: 'price', sort: 'desc' }]);
    api.setQuickFilter('Hardware');

    const snapshot = api.getState();
    expect(onStateChanged).toHaveBeenCalled();
    expect(snapshot.sortModel).toEqual([{ colId: 'price', sort: 'desc' }]);
    expect(snapshot.quickFilterText).toBe('Hardware');
    expect(snapshot.columns.find((c) => c.colId === 'name')?.width).toBe(260);
    expect(snapshot.columns.find((c) => c.colId === 'category')?.hide).toBe(true);
    expect(snapshot.columns.find((c) => c.colId === 'price')?.pinned).toBe('right');

    // Reset layout & filters
    api.resetState();
    expect(api.getQuickFilter()).toBe('');
    expect(api.getSortModel()).toEqual([]);
    expect(api.getColumns().find((c) => c.colId === 'category')?.hide).toBe(false);

    // Re-apply saved snapshot
    api.applyState(snapshot);
    expect(api.getQuickFilter()).toBe('Hardware');
    expect(api.getColumns().find((c) => c.colId === 'name')?.width).toBe(260);
    expect(api.getColumns().find((c) => c.colId === 'category')?.hide).toBe(true);

    // Column chooser button is rendered in toolbar
    expect(el.querySelector('.st-column-chooser-btn')).toBeTruthy();

    api.destroy();
  });
});
