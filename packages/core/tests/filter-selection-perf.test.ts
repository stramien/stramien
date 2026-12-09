import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  filterRowNodes,
  type GridApi,
  type GridOptions,
  matchesColumnFilter,
  type ResolvedColDef,
  type RowNode,
  type SetFilterModel,
} from '../src/index.js';
import { RowModel, SelectionController } from '../src/internal.js';
import { QuickFilterCache } from '../src/pipeline/filter-engine.js';

type Row = { id: number; name: string; city: string };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    name: `name ${i}`,
    city: `city ${i % 500}`,
  }));
}

function makeNodes(count: number): RowNode<Row>[] {
  return makeRows(count).map((data, i) => ({
    id: String(i),
    data,
    sourceIndex: i,
    rowIndex: i,
    selected: false,
  }));
}

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [{ field: 'name' }, { field: 'city' }],
    rowData: makeRows(50),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  return { el, api };
}

const cityCol = {
  colId: 'city',
  field: 'city',
  filter: 'set',
  searchable: true,
} as unknown as ResolvedColDef<Row, unknown>;
const dummyApi = {} as GridApi<Row>;

describe('set filter lookups (C82)', () => {
  it('does not scan the selected values once per row', () => {
    const nodes = makeNodes(2000);
    const values = Array.from({ length: 400 }, (_, i) => `city ${i}`);
    const model: SetFilterModel = { filterType: 'set', values };
    const includes = vi.spyOn(values, 'includes');

    const out = filterRowNodes(nodes, [cityCol], { city: model }, '', dummyApi);

    expect(out).toHaveLength(1600);
    expect(includes).not.toHaveBeenCalled();
  });

  it('matchesColumnFilter called per row (set-filter lists, charts) uses the lookup too', () => {
    const nodes = makeNodes(1000);
    const values = ['city 1', 'city 2'];
    const model: SetFilterModel = { filterType: 'set', values };
    const includes = vi.spyOn(values, 'includes');

    const hits = nodes.filter((n) => matchesColumnFilter(n, cityCol, model, dummyApi));

    expect(hits).toHaveLength(4);
    expect(includes).not.toHaveBeenCalled();
  });

  it('follows values pushed to or swapped into the same model', () => {
    const nodes = makeNodes(1000);
    const model: SetFilterModel = { filterType: 'set', values: ['city 1'] };
    expect(filterRowNodes(nodes, [cityCol], { city: model }, '', dummyApi)).toHaveLength(2);

    model.values.push('city 2');
    expect(filterRowNodes(nodes, [cityCol], { city: model }, '', dummyApi)).toHaveLength(4);

    model.values = ['city 3'];
    const out = filterRowNodes(nodes, [cityCol], { city: model }, '', dummyApi);
    expect(out.map((n) => n.data.city)).toEqual(['city 3', 'city 3']);

    model.values[0] = 'city 4';
    expect(
      filterRowNodes(nodes, [cityCol], { city: model }, '', dummyApi).map((n) => n.data.city),
    ).toEqual(['city 4', 'city 4']);
  });
});

describe('quick-filter haystack cache (C87)', () => {
  function searchGrid(rows = 2000) {
    const searchText = vi.fn(({ data }: { data: Row }) => data.name);
    const ctx = setup({
      rowData: makeRows(rows),
      columnDefs: [{ field: 'name', getQuickFilterText: searchText }, { field: 'city' }],
    });
    return { ...ctx, searchText };
  }

  it('builds each row’s search text once across query changes', () => {
    const { api, searchText } = searchGrid();
    api.setQuickFilter('name');
    expect(searchText).toHaveBeenCalledTimes(2000);
    api.setQuickFilter('name 1');
    api.setQuickFilter('name 1999');
    expect(searchText).toHaveBeenCalledTimes(2000);
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1999']);
  });

  it('an edit while a search is active re-evaluates the edited row', () => {
    const { api, el } = setup({
      columnDefs: [{ field: 'name', editable: true }, { field: 'city' }],
      rowData: [
        { id: 1, name: 'alpha', city: 'x' },
        { id: 2, name: 'beta', city: 'y' },
      ],
    });
    api.setQuickFilter('alpha');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1']);

    api.startEditingCell({ rowId: '1', colId: 'name' });
    const input = el.querySelector<HTMLInputElement>(
      '.st-row[data-st-row-id="1"] [data-st-col-id="name"] input',
    )!;
    input.value = 'gamma';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(api.getRowNode('1')!.data.name).toBe('gamma');
    expect(api.getFilteredRows()).toHaveLength(0);

    api.setQuickFilter('gamma');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1']);
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getFilteredRows()).toHaveLength(0);
  });

  it('refreshCells, a locale change and new column defs rebuild the search text', () => {
    const { api, searchText } = searchGrid(100);
    api.setQuickFilter('name');
    expect(searchText).toHaveBeenCalledTimes(100);

    // The app changed a row in place and asked the grid to repaint it
    api.getRowNode('5')!.data.name = 'zebra';
    api.refreshCells();
    api.setQuickFilter('zebra');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['5']);
    expect(searchText).toHaveBeenCalledTimes(200);

    api.updateOptions({ locale: 'de-DE' });
    api.setQuickFilter('zebr');
    expect(searchText).toHaveBeenCalledTimes(300);

    api.setColumnDefs([{ field: 'name' }, { field: 'city' }]);
    api.setQuickFilter('city 77');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['77']);
  });

  it('new row data is searched afresh', () => {
    const { api } = searchGrid(10);
    api.setQuickFilter('name 3');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['3']);
    api.setRowData([{ id: 3, name: 'other', city: 'c' }]);
    expect(api.getFilteredRows()).toHaveLength(0);
  });

  it('a transaction update moves a row out of and into the search result', () => {
    const { api } = searchGrid(10);
    api.setQuickFilter('name 3');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['3']);
    api.applyTransaction({ update: [{ id: 3, name: 'renamed', city: 'c' }] });
    expect(api.getFilteredRows()).toHaveLength(0);
    api.applyTransaction({ update: [{ id: 4, name: 'name 3b', city: 'c' }] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['4']);
  });

  it('a transaction update of a row object changed in place is searched afresh', () => {
    // applyTransaction patches the row's node in place, so the data object stays the same
    const { api } = searchGrid(10);
    api.setQuickFilter('name 3');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['3']);
    const row = api.getRowNode('3')!.data;
    row.name = 'other';
    api.applyTransaction({ update: [row] });
    expect(api.getFilteredRows()).toHaveLength(0);
    const other = api.getRowNode('4')!.data;
    other.name = 'name 3b';
    api.applyTransaction({ update: [other] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['4']);
  });

  it('a node that now holds another data object is searched afresh', () => {
    const nodes = makeNodes(3);
    const cache = new QuickFilterCache<Row>();
    const cols = [cityCol];
    expect(
      filterRowNodes(nodes, cols, {}, 'city 1', dummyApi, true, null, 'en', cache),
    ).toHaveLength(1);
    nodes[1]!.data = { id: 1, name: 'x', city: 'elsewhere' };
    expect(
      filterRowNodes(nodes, cols, {}, 'city 1', dummyApi, true, null, 'en', cache),
    ).toHaveLength(0);
  });

  it('a new event handler from an adapter re-render keeps the cached text', () => {
    const { api, searchText } = searchGrid(100);
    api.setQuickFilter('name');
    api.updateOptions({ onSelectionChanged: () => {}, quickFilterText: 'name 1' });
    expect(searchText).toHaveBeenCalledTimes(100);
    expect(api.getFilteredRowCount()).toBe(19);
  });

  it('options that leave the cell text alone keep the cached text', () => {
    // Adapters pass every prop whose identity changed: inline functions and config objects
    // come along with each keystroke in a search box the parent owns
    const { api, searchText } = searchGrid(100);
    api.setQuickFilter('name');
    expect(searchText).toHaveBeenCalledTimes(100);
    const rerenders: Partial<GridOptions<Row>>[] = [
      { getRowClass: () => undefined },
      { rowClassRules: { odd: ({ data }) => (data?.id ?? 0) % 2 === 1 } },
      { cellSelection: { paste: false } },
      { theme: 'dark' },
      { density: 'compact' },
      { loading: false },
      { rowHeight: 40 },
      { getRowHeight: () => 40 },
      { noRowsMessage: 'Nothing here' },
      { findSearchValue: 'name 2' },
      { pagination: true, paginationPageSize: 50 },
      { isExternalFilterPresent: () => false, doesExternalFilterPass: () => true },
      { cardLayout: {} },
    ];
    rerenders.forEach((partial, i) => {
      api.updateOptions({ ...partial, quickFilterText: `name ${i % 2 === 0 ? '1' : ''}` });
    });
    expect(searchText).toHaveBeenCalledTimes(100);
  });

  it('config objects passed again with the same contents keep the cached text', () => {
    const searchText = vi.fn(({ data }: { data: Row }) => data.name);
    // Compared one level deep, as the grid compares them
    const wide = { width: 300 };
    const config = () =>
      ({
        rowSelection: { mode: 'multiple' },
        defaultColDef: { sortable: true },
        columnTypes: { wide },
        localeText: { blankValue: '(leeg)' },
        rowNumbers: { width: 40 },
        autoGroupColumn: { headerName: 'Group' },
        pinnedTopRowData: [{ id: -1, name: 'top', city: 'c' }],
        pinnedBottomSummary: { label: 'Total' },
      }) satisfies Partial<GridOptions<Row>>;
    const { api } = setup({
      rowData: makeRows(100),
      columnDefs: [{ field: 'name', getQuickFilterText: searchText }, { field: 'city' }],
      ...config(),
    });
    api.setQuickFilter('name');
    expect(searchText).toHaveBeenCalledTimes(100);
    // An adapter re-render with inline objects: new identities, same contents
    api.updateOptions({ ...config(), quickFilterText: 'name 1' });
    api.updateOptions({ ...config(), quickFilterText: 'name 2' });
    expect(searchText).toHaveBeenCalledTimes(100);
  });

  it('a new rowData array of rows changed in place is searched afresh', () => {
    const { api } = searchGrid(10);
    const rows = api.getAllRows().map((n) => n.data);
    api.setQuickFilter('name 3');
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['3']);
    rows[3]!.name = 'other';
    rows[4]!.name = 'name 3b';
    api.updateOptions({ rowData: [...rows] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['4']);
  });

  it('localeText, a new defaultColDef and new column types rebuild the search text', () => {
    const { api, searchText } = searchGrid(100);
    api.setQuickFilter('name');
    expect(searchText).toHaveBeenCalledTimes(100);
    api.updateOptions({ localeText: { blankValue: '(leeg)' }, quickFilterText: 'name 1' });
    expect(searchText).toHaveBeenCalledTimes(200);
    api.updateOptions({ defaultColDef: { sortable: true }, quickFilterText: 'name 2' });
    expect(searchText).toHaveBeenCalledTimes(300);
    api.updateOptions({ columnTypes: { wide: { width: 300 } }, quickFilterText: 'name 3' });
    expect(searchText).toHaveBeenCalledTimes(400);
  });
});

describe('distinct values across option updates', () => {
  it('are kept for options that leave the cell text alone and dropped for localeText', () => {
    const invalidate = vi.spyOn(RowModel.prototype, 'invalidateDistinctValues');
    const { api } = setup();
    invalidate.mockClear();
    api.updateOptions({
      getRowClass: () => undefined,
      cellSelection: {},
      theme: 'dark',
      onRowClicked: () => {},
    });
    expect(invalidate).not.toHaveBeenCalled();
    api.updateOptions({ localeText: { blankValue: '(leeg)' } });
    expect(invalidate).toHaveBeenCalled();
  });
});

describe('row selection touches only the affected rows (C91)', () => {
  function controller(mode: 'single' | 'multiple', count = 100_000) {
    const ctrl = new SelectionController<Row>();
    ctrl.setConfig({ mode });
    const nodes = makeNodes(count);
    ctrl.syncNodes(nodes);
    const sync = vi.spyOn(ctrl, 'syncNodes');
    return { ctrl, nodes, sync };
  }

  it('selecting one row in 100k does not rewrite every row', () => {
    const { ctrl, nodes, sync } = controller('multiple');
    expect(ctrl.selectRow(nodes[42]!, nodes)).toBe(true);
    expect(sync).not.toHaveBeenCalled();
    expect(nodes[42]!.selected).toBe(true);
    expect(nodes.filter((n) => n.selected)).toHaveLength(1);

    expect(ctrl.selectRow(nodes[42]!, nodes)).toBe(true);
    expect(nodes[42]!.selected).toBe(false);
    expect(sync).not.toHaveBeenCalled();
  });

  it('single mode clears the previous row’s flag', () => {
    const { ctrl, nodes, sync } = controller('single', 100);
    ctrl.selectRow(nodes[1]!, nodes);
    ctrl.selectRow(nodes[2]!, nodes);
    expect(nodes[1]!.selected).toBe(false);
    expect(nodes[2]!.selected).toBe(true);
    expect([...ctrl.getSelectedIds()]).toEqual(['2']);
    expect(sync).not.toHaveBeenCalled();
  });

  it('single mode after a recompute that rebuilt the nodes clears the new node', () => {
    const { ctrl, nodes } = controller('single', 10);
    ctrl.selectRow(nodes[1]!, nodes);
    const rebuilt = makeNodes(10);
    ctrl.syncNodes(rebuilt);
    expect(rebuilt[1]!.selected).toBe(true);
    ctrl.selectRow(rebuilt[2]!, rebuilt);
    expect(rebuilt[1]!.selected).toBe(false);
    expect(rebuilt[2]!.selected).toBe(true);
  });

  it('shift-range and deselect set flags on the affected rows only', () => {
    const { ctrl, nodes, sync } = controller('multiple');
    ctrl.selectRow(nodes[10]!, nodes, true);
    expect(ctrl.selectRangeTo(nodes[14]!, nodes, nodes)).toBe(true);
    expect(nodes.filter((n) => n.selected).map((n) => n.id)).toEqual([
      '10',
      '11',
      '12',
      '13',
      '14',
    ]);
    expect(ctrl.deselectNodes([nodes[11]!, nodes[12]!], nodes)).toBe(true);
    expect(nodes.filter((n) => n.selected).map((n) => n.id)).toEqual(['10', '13', '14']);
    expect(ctrl.selectAll(nodes.slice(0, 3), nodes)).toBe(true);
    expect(nodes.filter((n) => n.selected)).toHaveLength(6);
    expect(sync).not.toHaveBeenCalled();
    expect(ctrl.getSelectedNodes(nodes).every((n) => n.selected)).toBe(true);
  });

  it('server-side: a row selected on one page is kept when another page loads', () => {
    const ctrl = new SelectionController<Row>();
    ctrl.setConfig({ mode: 'multiple' });
    ctrl.setRetainMissing(true);
    const page1 = makeNodes(10);
    ctrl.syncNodes(page1);
    ctrl.selectRow(page1[3]!, page1);
    const page2 = makeNodes(20).slice(10);
    ctrl.syncNodes(page2);
    expect(ctrl.getSelectedNodes(page2).map((n) => n.id)).toEqual(['3']);
  });

  it('through the grid: clicks, header checkbox and api agree with node.selected', () => {
    const { api } = setup({ rowSelection: 'multiple' });
    api.selectRow('3');
    api.selectRow('4');
    expect(api.getSelectedRows().map((r) => r.id)).toEqual([3, 4]);
    expect(api.getRowNode('3')!.selected).toBe(true);
    api.selectRow('3', false);
    expect(api.getRowNode('3')!.selected).toBe(false);
    api.selectAll();
    expect(api.getAllRows().every((n) => n.selected)).toBe(true);
    api.deselectAll();
    expect(api.getAllRows().some((n) => n.selected)).toBe(false);
  });

  it('through the grid: checkbox clicks, shift-click and the header checkbox', () => {
    const { api, el } = setup({ rowSelection: 'multiple', rowData: makeRows(8) });
    const rowBox = (id: string) =>
      el.querySelector<HTMLInputElement>(`.st-row[data-st-row-id="${id}"] .st-checkbox`)!;
    const selectedIds = () =>
      api
        .getAllRows()
        .filter((n) => n.selected)
        .map((n) => n.id);

    rowBox('1').click();
    expect(selectedIds()).toEqual(['1']);
    rowBox('4').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(selectedIds()).toEqual(['1', '2', '3', '4']);
    expect(api.getSelectedRows().map((r) => r.id)).toEqual([1, 2, 3, 4]);

    // A click after the rows were rebuilt by a transaction still selects the current node
    api.applyTransaction({ update: [{ id: 6, name: 'six', city: 'c' }] });
    rowBox('6').click();
    expect(api.getRowNode('6')!.selected).toBe(true);

    const header = () => el.querySelector<HTMLInputElement>('.st-header-root .st-checkbox')!;
    header().dispatchEvent(new Event('change'));
    expect(selectedIds()).toHaveLength(8);
    header().dispatchEvent(new Event('change'));
    expect(selectedIds()).toEqual([]);
    expect(api.getSelectedRows()).toEqual([]);
  });

  it('through the grid: a tree filler row cannot be selected by id', () => {
    const { api } = setup({
      rowSelection: 'multiple',
      treeData: true,
      getDataPath: (d) => ['group', d.name],
      rowData: makeRows(3),
    });
    const filler = api.getDisplayedRows().find((n) => n.isGroupRow);
    expect(filler).toBeDefined();
    const changed = vi.fn();
    api.on('selectionChanged', changed);
    api.selectRow(filler!.id);
    expect(filler!.selected).toBe(false);
    expect(api.getSelectedRows()).toHaveLength(0);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe('selection cost per click at 100k rows (S02b)', () => {
  // A click at 100k rows used to scan every row several times (the header checkbox counts,
  // a Map of all displayed rows, getSelectedNodes for the event, the shift-click filter):
  // about 20 ms in jsdom. Now it touches the clicked rows and the rendered rows: under 0.5 ms.
  // The budget leaves room for slower machines; the isRowSelectable count is the exact guard.
  const CLICK_BUDGET_MS = 5;

  function bigGrid(onSelectionChanged?: (e: unknown) => void) {
    const isRowSelectable = vi.fn(() => true);
    const ctx = setup({
      rowData: makeRows(100_000),
      rowSelection: { mode: 'multiple', isRowSelectable },
      onSelectionChanged,
    });
    const rowBox = (id: string) =>
      ctx.el.querySelector<HTMLInputElement>(`.st-row[data-st-row-id="${id}"] .st-checkbox`)!;
    const header = () => ctx.el.querySelector<HTMLInputElement>('.st-header-root .st-checkbox')!;
    return { ...ctx, isRowSelectable, rowBox, header };
  }

  it('row clicks and shift-clicks stay within a time budget and do not scan every row', () => {
    const { api, rowBox, header, isRowSelectable } = bigGrid();
    // The first header state after a recompute counts the scope once
    rowBox('0').click();
    rowBox('0').click();
    isRowSelectable.mockClear();

    // Ten clicks, then a shift-click that selects the ten rows after them
    const clicks = 10;
    const boxes = Array.from({ length: clicks }, (_, i) => rowBox(String(i + 1)));
    const rangeEnd = rowBox('20');
    const start = performance.now();
    for (const box of boxes) box.click();
    rangeEnd.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    const perClick = (performance.now() - start) / (clicks + 1);

    expect(api.getSelectedRows().map((r) => r.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
    expect(header().indeterminate).toBe(true);
    expect(isRowSelectable.mock.calls.length).toBeLessThan(1000);
    expect(perClick).toBeLessThan(CLICK_BUDGET_MS);
  });

  it('the selectionChanged payload still lists the selected rows in row order', () => {
    const events: number[][] = [];
    const grid = bigGrid((e?: unknown) => {
      events.push((e as { selectedRows: Row[] }).selectedRows.map((r) => r.id));
    });
    grid.rowBox('5').click();
    grid.rowBox('2').click();
    grid.rowBox('5').click();
    expect(events).toEqual([[5], [2, 5], [2]]);
    grid.header().dispatchEvent(new Event('change'));
    expect(events.at(-1)).toHaveLength(100_000);
    expect(grid.header().checked).toBe(true);
    grid.header().dispatchEvent(new Event('change'));
    expect(events.at(-1)).toEqual([]);
    expect(grid.header().checked).toBe(false);
    expect(grid.header().indeterminate).toBe(false);
  });
  describe('the header checkbox counts follow the scope', () => {
    function grid(options: Partial<GridOptions<Row>> = {}) {
      const ctx = setup({ rowData: makeRows(10), rowSelection: 'multiple', ...options });
      const header = () => ctx.el.querySelector<HTMLInputElement>('.st-header-root .st-checkbox')!;
      const state = () =>
        header().indeterminate ? 'indeterminate' : header().checked ? 'checked' : 'unchecked';
      return { ...ctx, header, state };
    }

    it('after a filter change', () => {
      const { api, state } = grid();
      api.selectRow('1');
      expect(state()).toBe('indeterminate');
      api.setQuickFilter('name 1');
      // name 1 only: the one row in the filtered scope is selected
      expect(state()).toBe('checked');
      api.selectRow('3');
      expect(state()).toBe('checked');
      api.setQuickFilter('');
      expect(state()).toBe('indeterminate');
      api.selectRow('1', false);
      api.selectRow('3', false);
      expect(state()).toBe('unchecked');
    });

    it('after a page change with selectAll: currentPage', () => {
      const { api, state, header } = grid({
        pagination: true,
        paginationPageSize: 4,
        rowSelection: { mode: 'multiple', selectAll: 'currentPage' },
      });
      header().dispatchEvent(new Event('change'));
      expect(api.getSelectedRows().map((r) => r.id)).toEqual([0, 1, 2, 3]);
      expect(state()).toBe('checked');
      api.goToPage(1);
      expect(state()).toBe('unchecked');
      api.selectRow('5');
      expect(state()).toBe('indeterminate');
      api.goToPage(0);
      expect(state()).toBe('checked');
    });

    it('after a transaction removes a selected row', () => {
      const { api, state } = grid({ rowData: makeRows(3) });
      api.selectRow('0');
      api.selectRow('1');
      expect(state()).toBe('indeterminate');
      api.applyTransaction({ remove: [{ id: 2, name: 'name 2', city: 'city 2' }] });
      expect(state()).toBe('checked');
      api.applyTransaction({ remove: [{ id: 1, name: 'name 1', city: 'city 1' }] });
      expect(state()).toBe('checked');
      expect(api.getSelectedRows().map((r) => r.id)).toEqual([0]);
    });

    it('with rows that cannot be selected, and after refreshCells', () => {
      const { api, state, header } = grid({
        rowData: makeRows(4),
        rowSelection: { mode: 'multiple', isRowSelectable: (n) => n.data.name !== 'locked' },
      });
      api.getRowNode('3')!.data.name = 'locked';
      api.refreshCells();
      header().dispatchEvent(new Event('change'));
      expect(api.getSelectedRows().map((r) => r.id)).toEqual([0, 1, 2]);
      expect(state()).toBe('checked');
      // Row 3 can be selected again: the scope has four selectable rows, three selected
      api.getRowNode('3')!.data.name = 'name 3';
      api.refreshCells();
      api.selectRow('0', false);
      expect(state()).toBe('indeterminate');
      api.selectRow('0');
      api.selectRow('3');
      expect(state()).toBe('checked');
    });

    it('with selectAll: all, after a transaction update and a cell edit', () => {
      // The scope is every row: an update or an edit keeps the row model's array, so the
      // recompute it runs must count the scope again
      const { api, el, state } = grid({
        rowData: makeRows(4),
        columnDefs: [{ field: 'name', editable: true }, { field: 'city' }],
        rowSelection: {
          mode: 'multiple',
          selectAll: 'all',
          isRowSelectable: (n) => n.data.name !== 'locked',
        },
      });
      api.selectRow('0');
      api.selectRow('1');
      expect(state()).toBe('indeterminate');

      api.applyTransaction({ update: [{ id: 3, name: 'locked', city: 'c' }] });
      api.selectRow('0', false);
      api.selectRow('0');
      expect(state()).toBe('indeterminate');

      api.startEditingCell({ rowId: '2', colId: 'name' });
      const input = el.querySelector<HTMLInputElement>(
        '.st-row[data-st-row-id="2"] [data-st-col-id="name"] input',
      )!;
      input.value = 'locked';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(api.getRowNode('2')!.data.name).toBe('locked');
      api.selectRow('0', false);
      api.selectRow('0');
      expect(state()).toBe('checked');
    });

    it('a shift-click range over tree group rows selects the data rows between', () => {
      const { api, el } = grid({
        treeData: true,
        getDataPath: (d) => [d.id < 3 ? 'a' : 'b', d.name],
        groupDefaultExpanded: -1,
        rowData: makeRows(6),
      });
      const box = (id: string) =>
        el.querySelector<HTMLInputElement>(`.st-row[data-st-row-id="${id}"] .st-checkbox`)!;
      box('1').click();
      box('4').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
      expect(api.getSelectedRows().map((r) => r.id)).toEqual([1, 2, 3, 4]);
      expect(api.getDisplayedRows().filter((n) => n.isGroupRow && n.selected)).toEqual([]);
    });
  });
});

describe('the selectionChanged payload is a snapshot of its change', () => {
  type Event = { selectedNodes: RowNode<Row>[]; selectedRows: Row[] };
  const ids = (e: Event) => e.selectedRows.map((r) => r.id);
  const nodeIds = (e: Event) => e.selectedNodes.map((n) => n.id);

  it('an earlier event still lists its rows after a later selection change', () => {
    const events: Event[] = [];
    const { api } = setup({ rowSelection: 'multiple', onSelectionChanged: (e) => events.push(e) });
    api.setSelectedRows(['1']);
    api.setSelectedRows(['2', '3']);
    api.deselectAll();
    expect(events.map(ids)).toEqual([[1], [2, 3], []]);
    expect(events.map(nodeIds)).toEqual([['1'], ['2', '3'], []]);
  });

  it('a listener reads the event as emitted after an earlier listener changed the selection', () => {
    const seen: number[][] = [];
    const { api } = setup({ rowSelection: 'multiple' });
    let first = true;
    api.on('selectionChanged', () => {
      if (first) {
        first = false;
        api.deselectAll();
      }
    });
    api.on('selectionChanged', (e) => {
      seen.push(e.selectedRows.map((r) => r.id));
      seen.push(e.selectedNodes.map((n) => Number(n.id)));
    });
    api.selectRow('1');
    // The nested deselectAll event comes first, then the outer one, as emitted
    expect(seen).toEqual([[], [], [1], [1]]);
  });

  it('an earlier event keeps the row data of its change after an update and new row data', () => {
    const events: Event[] = [];
    const { api } = setup({ rowSelection: 'multiple', onSelectionChanged: (e) => events.push(e) });
    api.selectRow('4');
    const before = events[0]!.selectedNodes[0]!.data;
    expect(events[0]!.selectedRows[0]).toBe(before);
    api.applyTransaction({ update: [{ id: 4, name: 'changed', city: 'c' }] });
    expect(events[0]!.selectedRows[0]).toBe(before);
    api.selectRow('5');
    api.setRowData(makeRows(50));
    expect(ids(events[1]!)).toEqual([4, 5]);
    expect(events[1]!.selectedRows[0]!.name).toBe('changed');
  });

  it('lists the rows in data order after transactions, with duplicate ids and with tree data', () => {
    const events: Event[] = [];
    const onSelectionChanged = (e: Event) => events.push(e);
    const { api } = setup({ rowSelection: 'multiple', onSelectionChanged });
    api.setSelectedRows(['9', '3']);
    api.applyTransaction({ add: [{ id: 100, name: 'new', city: 'c' }], addIndex: 0 });
    api.applyTransaction({ remove: [{ id: 3, name: 'name 3', city: 'city 3' }] });
    api.selectRow('100');
    expect(ids(events.at(-1)!)).toEqual([100, 9]);

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dup = makeRows(50);
    dup[20] = { id: 7, name: 'again', city: 'c' };
    const grid = setup({ rowSelection: 'multiple', rowData: dup, onSelectionChanged });
    grid.api.selectRow('7');
    expect(events.at(-1)!.selectedRows.map((r) => r.name)).toEqual(['name 7', 'again']);

    const tree = setup({
      rowSelection: 'multiple',
      treeData: true,
      getDataPath: (d) => [d.id < 25 ? 'a' : 'b', d.name],
      groupDefaultExpanded: -1,
      onSelectionChanged,
    });
    tree.api.setSelectedRows(['30', '2']);
    expect(ids(events.at(-1)!)).toEqual([2, 30]);
  });

  it('RowModel.findNodesInOrder lists what a scan of every row lists, or null', () => {
    const model = new RowModel<Row>();
    const getRowId = ({ data }: { data: Row }) => String(data.id);
    model.setRowData(makeRows(100), getRowId);
    const scan = (wanted: Set<string>) => model.getAllNodes().filter((n) => wanted.has(n.id));
    const check = (wanted: Set<string>) => {
      const found = model.findNodesInOrder(wanted);
      if (found) expect(found).toEqual(scan(wanted));
      return found;
    };
    expect(check(new Set(['40', '2', '17']))!.map((n) => n.id)).toEqual(['2', '17', '40']);
    model.moveRow('40', 0);
    expect(check(new Set(['40', '2', '17']))!.map((n) => n.id)).toEqual(['40', '2', '17']);
    model.patchRows(
      model.planTransaction({ add: [{ id: 500, name: 'n', city: 'c' }], addIndex: 1 }, getRowId)!,
    );
    expect(check(new Set(['500', '40', '2']))!.map((n) => n.id)).toEqual(['40', '500', '2']);
    // Not a row, many ids: the caller scans
    expect(model.findNodesInOrder(new Set(['nope']))).toBeNull();
    expect(model.findNodesInOrder(new Set(model.getAllNodes().map((n) => n.id)))).toBeNull();

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    model.setRowData([...makeRows(100), { id: 3, name: 'again', city: 'c' }], getRowId);
    expect(model.findNodesInOrder(new Set(['3']))).toBeNull();

    model.setMode('serverSide');
    model.setServerPageData(makeRows(100), 1000, getRowId);
    expect(model.findNodesInOrder(new Set(['3']))).toBeNull();
  });

  it('RowModel.findNodesInOrder scans server rows left after a switch to client-side', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const model = new RowModel<Row>();
    const getRowId = ({ data }: { data: Row }) => String(data.id);
    model.setMode('serverSide');
    model.setServerPageData(
      [...makeRows(100), { id: 3, name: 'again', city: 'c' }],
      1000,
      getRowId,
    );
    model.setMode('clientSide');
    expect(model.findNodesInOrder(new Set(['3']))).toBeNull();
    model.setRowData(makeRows(100), getRowId);
    expect(model.findNodesInOrder(new Set(['3']))!.map((n) => n.id)).toEqual(['3']);
  });
});
