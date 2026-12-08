import { afterEach, describe, expect, it } from 'vitest';
import { ColumnController } from '../src/columns/column-controller.js';
import { type ColDef, createGrid, DEFAULT_LOCALE_TEXT, type GridOptions } from '../src/index.js';
import { de, es, fr, nl } from '../src/locales.js';

interface Sale {
  id: number;
  region: string;
  country: string;
  product: string;
  quarter: string;
  revenue: number;
}

function data(): Sale[] {
  const rows: Sale[] = [];
  let id = 0;
  for (const region of ['EMEA', 'North America'])
    for (const country of ['Germany', 'France'])
      for (const product of ['Laptop', 'Phone'])
        for (const quarter of ['Q1', 'Q2'])
          rows.push({ id: id++, region, country, product, quarter, revenue: 100 });
  return rows;
}

const dim = { enableRowGroup: true, enablePivot: true };

function cols(): ColDef<Sale>[] {
  return [
    { field: 'region', headerName: 'Region', width: 115, ...dim },
    { field: 'country', headerName: 'Country', width: 140, ...dim },
    { field: 'product', headerName: 'Product', width: 120, ...dim },
    { field: 'quarter', headerName: 'Quarter', width: 110, ...dim },
    { field: 'revenue', headerName: 'Revenue', aggFunc: 'sum', enableValue: true },
  ];
}

const AUTO = '__st_auto_group__';

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function setup(options: Partial<GridOptions<Sale>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Sale>(el, {
    rowData: data(),
    columnDefs: cols(),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const headers = () =>
    [...el.querySelectorAll<HTMLElement>('.st-header-cell[data-st-col-id]')].map((h) => ({
      id: h.dataset.stColId!,
      text: h.querySelector('.st-header-label')?.textContent ?? '',
    }));
  /** The column id of the cell that shows the hierarchy in the first group row. */
  const treeCellColId = () =>
    el.querySelector<HTMLElement>('.st-row-tree-group .st-tree-cell')?.dataset.stColId;
  const treeCellText = () =>
    el.querySelector<HTMLElement>('.st-row-tree-group .st-tree-cell')?.textContent ?? '';
  return { el, api, headers, treeCellColId, treeCellText };
}

describe('automatic group column (C140)', () => {
  it('adds a first column headed by the grouped column when there is no treeColumnId', () => {
    const { api, headers, treeCellColId, treeCellText } = setup();
    api.setRowGroupColumns(['region']);
    const first = headers()[0]!;
    expect(first.text).toBe('Region');
    expect(treeCellColId()).toBe(first.id);
    expect(treeCellText()).toContain('EMEA');
    // The keys no longer go into the Product column, and Product keeps its own header
    expect(headers().map((h) => h.text)).toContain('Product');
    expect(treeCellColId()).not.toBe('product');
  });

  it('composes the header from every grouped column and drops the column without grouping', () => {
    const { api, headers } = setup();
    api.setRowGroupColumns(['region', 'product']);
    expect(headers()[0]!.text).toBe('Region › Product');
    api.setRowGroupColumns([]);
    expect(headers().map((h) => h.text)).toEqual([
      'Region',
      'Country',
      'Product',
      'Quarter',
      'Revenue',
    ]);
  });

  it('shows the region keys in their own column after pivot mode is turned off', () => {
    const { api, headers, treeCellColId } = setup({
      columnDefs: cols().map((c) =>
        c.field === 'region' || c.field === 'country'
          ? { ...c, rowGroup: true }
          : c.field === 'quarter'
            ? { ...c, pivot: true }
            : c,
      ),
      pivotMode: true,
      groupDefaultExpanded: 1,
    });
    expect(headers()[0]!.text).toBe('Region › Country');
    api.setPivotMode(false);
    expect(headers()[0]!.text).toBe('Region › Country');
    expect(treeCellColId()).toBe(headers()[0]!.id);
    expect(treeCellColId()).not.toBe('product');
  });

  it('keeps the keys in a suitable treeColumnId', () => {
    const { api, treeCellColId, headers } = setup({ treeColumnId: 'country' });
    api.setRowGroupColumns(['product']);
    expect(treeCellColId()).toBe('country');
    expect(headers()[0]!.text).toBe('Region');
  });

  it('uses the automatic column when treeColumnId is itself grouped or hidden', () => {
    const { api, treeCellColId, headers } = setup({ treeColumnId: 'country' });
    api.setRowGroupColumns(['country']);
    expect(headers()[0]!.text).toBe('Country');
    expect(treeCellColId()).toBe(headers()[0]!.id);
    expect(treeCellColId()).not.toBe('region');

    api.setRowGroupColumns(['product']);
    expect(treeCellColId()).toBe('country');
    api.setColumnVisible('country', false);
    expect(headers()[0]!.text).toBe('Product');
    expect(treeCellColId()).toBe(headers()[0]!.id);
  });

  it('leaves leaf rows blank in the automatic column', () => {
    const { el, api, headers } = setup({ groupDefaultExpanded: -1 });
    api.setRowGroupColumns(['region']);
    const id = headers()[0]!.id;
    const leafCells = [
      ...el.querySelectorAll<HTMLElement>(
        `.st-row:not(.st-row-tree-group) [data-st-col-id="${id}"]`,
      ),
    ];
    expect(leafCells.length).toBeGreaterThan(0);
    for (const cell of leafCells) expect(cell.textContent?.trim()).toBe('');
  });

  it('sizes the column to the longest key, keeping a width the user chose', () => {
    const { api } = setup();
    const width = () => api.getColumns().find((c) => c.colId === AUTO)?.width ?? 0;
    api.setRowGroupColumns(['quarter']);
    const short = width();
    api.setRowGroupColumns(['region']);
    const long = width();
    // "North America" needs more room than "Q1"; neither is the factory default
    expect(long).toBeGreaterThan(short);
    expect(short).not.toBe(220);
    expect(long).not.toBe(220);
    expect(long).toBeLessThanOrEqual(400);
    // A second level adds its indent
    api.setRowGroupColumns(['quarter', 'region']);
    expect(width()).toBeGreaterThan(long);

    api.setColumnWidth(AUTO, 300);
    api.setRowGroupColumns(['region', 'country']);
    expect(width()).toBe(300);
  });

  it('sizes the column for grouping declared at creation', () => {
    const { api } = setup({
      columnDefs: cols().map((c) => (c.field === 'region' ? { ...c, rowGroup: true } : c)),
    });
    const col = api.getColumns().find((c) => c.colId === AUTO);
    expect(col?.width).toBeGreaterThan(150);
    expect(col?.width).not.toBe(220);
  });

  it('holds the summary label and is found by group key', () => {
    const { el, api } = setup({ pinnedBottomSummary: true });
    api.setRowGroupColumns(['region']);
    const summary = el.querySelector(
      `.st-pinned-bottom-root .st-row-pinned-summary [data-st-col-id="${AUTO}"]`,
    );
    expect(summary?.textContent).toBe('Summary');
    api.updateOptions({ findSearchValue: 'North America' });
    expect(api.findGetTotalMatches()).toBe(1);
    expect(api.findGetActiveMatch()?.colId).toBe(AUTO);
  });

  it('links data rows in their first data column with getRowHref', () => {
    const { el, api } = setup({
      groupDefaultExpanded: -1,
      getRowHref: ({ data }) => `/sales/${data.id}`,
    });
    api.setRowGroupColumns(['region']);
    expect(el.querySelector(`[data-st-col-id="${AUTO}"] a.st-row-link`)).toBeNull();
    expect(el.querySelector('[data-st-col-id="country"] a.st-row-link')).not.toBeNull();
  });

  it('fits the other columns again when treeColumnId brings it in or out', () => {
    const cc = new ColumnController<Sale>();
    cc.setFitColumns(true);
    cc.setColumnDefs(cols());
    cc.setViewportWidth(1000);
    cc.setAutoGroupConfig(undefined, 'country', () => '');
    cc.setRowGroupColumns(['product']);
    const widthOf = (id: string) => cc.getColumn(id)?.width ?? 0;
    const before = widthOf('quarter');
    expect(cc.isAutoGroupInEffect()).toBe(false);
    cc.setAutoGroupConfig(undefined, undefined, () => '');
    expect(cc.isAutoGroupInEffect()).toBe(true);
    // The automatic column takes room, so the fitted columns get narrower
    expect(widthOf('quarter')).toBeLessThan(before);
    cc.setAutoGroupConfig(undefined, 'country', () => '');
    expect(widthOf('quarter')).toBe(before);
  });

  it('autoGroupColumn: false keeps the keys in the first column that is not grouped', () => {
    const { api, headers, treeCellColId } = setup({ autoGroupColumn: false });
    api.setRowGroupColumns(['region']);
    expect(headers()[0]!.text).toBe('Country');
    expect(treeCellColId()).toBe('country');
  });

  it('autoGroupColumn as an object sets the header and the width', () => {
    const { api, headers } = setup({ autoGroupColumn: { headerName: 'Group', width: 260 } });
    api.setRowGroupColumns(['region']);
    const first = headers()[0]!;
    expect(first.text).toBe('Group');
    const cell = document.querySelector<HTMLElement>(
      `.st-header-cell[data-st-col-id="${first.id}"]`,
    );
    expect(cell?.style.width).toBe('260px');
  });

  it('follows autoGroupColumn through updateOptions', () => {
    const { api, headers, treeCellColId } = setup();
    api.setRowGroupColumns(['region']);
    expect(headers()[0]!.text).toBe('Region');
    api.updateOptions({ autoGroupColumn: false });
    expect(treeCellColId()).toBe('country');
    api.updateOptions({ autoGroupColumn: true });
    expect(headers()[0]!.text).toBe('Region');
  });

  it('is left out of the column state until the user resizes it', () => {
    const { api } = setup();
    api.setRowGroupColumns(['region']);
    const ids = api.getState().columns.map((s) => s.colId);
    expect(ids).toEqual(['region', 'country', 'product', 'quarter', 'revenue']);
  });
});

describe('the width of a resized automatic group column in the state', () => {
  const autoWidth = (api: { getColumns(): { colId: string; width: number }[] }) =>
    api.getColumns().find((c) => c.colId === AUTO)?.width;
  const headerWidth = (el: HTMLElement) =>
    el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${AUTO}"]`)?.style.width;
  const grouped = () => cols().map((c) => (c.field === 'region' ? { ...c, rowGroup: true } : c));

  function resizedState() {
    const { api } = setup({ columnDefs: grouped() });
    const fresh = autoWidth(api);
    api.setColumnWidth(AUTO, 333, true);
    api.setSortModel([{ colId: AUTO, sort: 'desc' }]);
    return { fresh, state: api.getState() };
  }

  it('saves only the width, next to the data columns', () => {
    const { fresh, state } = resizedState();
    expect(fresh).not.toBe(333);
    const entry = state.columns.find((c) => c.colId === AUTO);
    expect(entry?.width).toBe(333);
    expect(state.columns.filter((c) => c.colId !== AUTO).map((c) => c.colId)).toEqual([
      'region',
      'country',
      'product',
      'quarter',
      'revenue',
    ]);
  });

  it('restores it through initialState with grouping in the definitions', () => {
    const { state } = resizedState();
    const { el, api } = setup({ columnDefs: grouped(), initialState: state });
    expect(autoWidth(api)).toBe(333);
    expect(headerWidth(el)).toBe('333px');
    expect(api.getSortModel()).toEqual([{ colId: AUTO, sort: 'desc' }]);
    // Saved again, and kept through new definitions
    expect(api.getState().columns.find((c) => c.colId === AUTO)?.width).toBe(333);
    api.updateOptions({ columnDefs: grouped() });
    expect(autoWidth(api)).toBe(333);
  });

  it('restores it through initialState with grouping only in the state', () => {
    const { state } = resizedState();
    const { el, api } = setup({ initialState: state });
    expect(autoWidth(api)).toBe(333);
    expect(headerWidth(el)).toBe('333px');
  });

  it('restores it through applyState on an ungrouped grid', () => {
    const { state } = resizedState();
    const { el, api } = setup();
    api.applyState(state);
    expect(autoWidth(api)).toBe(333);
    expect(headerWidth(el)).toBe('333px');
  });

  it('restores it through applyState after another resize, and resetState undoes it', () => {
    const { el, api } = setup({ columnDefs: grouped() });
    const fitted = autoWidth(api);
    api.setColumnWidth(AUTO, 333, true);
    const state = api.getState();
    api.setColumnWidth(AUTO, 200, true);
    expect(autoWidth(api)).toBe(200);
    api.applyState(state);
    expect(autoWidth(api)).toBe(333);
    expect(headerWidth(el)).toBe('333px');
    api.resetState();
    expect(autoWidth(api)).toBe(fitted);
    expect(api.getState().columns.some((c) => c.colId === AUTO)).toBe(false);
  });

  it('a state without the width leaves a pending one unused', () => {
    const { state } = resizedState();
    const { api } = setup();
    api.applyState({ ...state, rowGroupColumns: [] });
    api.applyState({ columns: state.columns.filter((c) => c.colId !== AUTO) });
    api.setRowGroupColumns(['region']);
    expect(autoWidth(api)).not.toBe(333);
  });
});

describe('sorting the automatic group column', () => {
  interface Row {
    id: string;
    n: number | null;
    s: string | null;
    x: number;
  }

  function grid(columnDefs: ColDef<Row>[], rows: Partial<Row>[], expandAll = false) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    return createGrid<Row>(el, {
      rowData: rows.map((r, i) => ({ id: String(i), n: null, s: null, x: 1, ...r })),
      columnDefs,
      getRowId: ({ data }) => data.id,
      groupDefaultExpanded: expandAll ? -1 : 0,
    });
  }

  const groupKeys = (api: {
    getDisplayedRows(): { isGroupRow?: boolean; treeGroupKey?: string }[];
  }) =>
    api
      .getDisplayedRows()
      .filter((n) => n.isGroupRow)
      .map((n) => n.treeGroupKey);

  it('orders number keys as numbers, with (Blank) last in both directions', () => {
    const values = [-5, 10, 2, -20, 1.5, null, 100, 2.25, 2.3];
    const api = grid(
      [
        { field: 'n', dataType: 'number', rowGroup: true },
        { field: 'x', aggFunc: 'sum' },
      ],
      values.map((n) => ({ n })),
    );
    api.setSortModel([{ colId: 'n', sort: 'asc' }]);
    const byColumnAsc = groupKeys(api);
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    const byColumnDesc = groupKeys(api);

    api.setSortModel([{ colId: AUTO, sort: 'asc' }]);
    expect(groupKeys(api)).toEqual([
      '-20',
      '-5',
      '1.5',
      '2',
      '2.25',
      '2.3',
      '10',
      '100',
      '(Blank)',
    ]);
    expect(groupKeys(api)).toEqual(byColumnAsc);
    api.setSortModel([{ colId: AUTO, sort: 'desc' }]);
    expect(groupKeys(api)).toEqual([
      '100',
      '10',
      '2.3',
      '2.25',
      '2',
      '1.5',
      '-5',
      '-20',
      '(Blank)',
    ]);
    expect(groupKeys(api)).toEqual(byColumnDesc);
    expect(api.getSortModel()).toEqual([{ colId: AUTO, sort: 'desc' }]);
    // A click on its header sorts the same way
    api.setSortModel([]);
    document
      .querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${AUTO}"] .st-header-sort-btn`)!
      .click();
    expect(api.getSortModel()).toEqual([{ colId: AUTO, sort: 'asc' }]);
    expect(groupKeys(api)).toEqual(byColumnAsc);
  });

  it('orders by the key, not the aggregate, when the grouped column also has an aggFunc', () => {
    const api = grid(
      [
        { field: 'n', dataType: 'number', rowGroup: true, aggFunc: 'sum' },
        { field: 'x', dataType: 'number' },
      ],
      [{ n: 5 }, { n: 5 }, { n: 5 }, { n: 10 }, { n: 7 }, { n: null }],
    );
    api.setSortModel([{ colId: AUTO, sort: 'asc' }]);
    expect(groupKeys(api)).toEqual(['5', '7', '10', '(Blank)']);
    api.setSortModel([{ colId: AUTO, sort: 'desc' }]);
    expect(groupKeys(api)).toEqual(['10', '7', '5', '(Blank)']);
    // Sorting the aggregated column itself still orders the groups by their sums (15, 10, 7)
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(groupKeys(api)).toEqual(['5', '10', '7', '(Blank)']);
    // A secondary sort on that column still reads the aggregate
    api.setSortModel([
      { colId: AUTO, sort: 'asc' },
      { colId: 'n', sort: 'desc' },
    ]);
    expect(groupKeys(api)).toEqual(['5', '7', '10', '(Blank)']);
  });

  it('keeps (Blank) last for text keys and sorts every level by its own grouped column', () => {
    const api = grid(
      [
        { field: 's', rowGroup: true },
        { field: 'n', dataType: 'number', rowGroup: true },
        { field: 'x' },
      ],
      [
        { s: 'b', n: 10 },
        { s: 'b', n: -3 },
        { s: 'b', n: null },
        { s: 'b', n: 2 },
        { s: null, n: 1 },
        { s: 'A', n: 1 },
        { s: 'a10', n: 1 },
        { s: 'a2', n: 1 },
      ],
      true,
    );
    const roots = () =>
      api
        .getDisplayedRows()
        .filter((n) => n.isGroupRow && n.treeLevel === 0)
        .map((n) => n.treeGroupKey);
    api.setSortModel([{ colId: AUTO, sort: 'asc' }]);
    expect(roots()).toEqual(['A', 'a2', 'a10', 'b', '(Blank)']);
    const bChildren = () =>
      api
        .getDisplayedRows()
        .filter((n) => n.isGroupRow && n.treeLevel === 1 && n.treePath?.[0] === 'b')
        .map((n) => n.treeGroupKey);
    expect(bChildren()).toEqual(['-3', '2', '10', '(Blank)']);
    api.setSortModel([{ colId: AUTO, sort: 'desc' }]);
    expect(roots()).toEqual(['b', 'a10', 'a2', 'A', '(Blank)']);
    expect(bChildren()).toEqual(['10', '2', '-3', '(Blank)']);
  });

  it("uses the grouped column's own comparator", () => {
    const order = ['low', 'mid', 'high'];
    const api = grid(
      [
        {
          field: 's',
          rowGroup: true,
          sortable: false,
          comparator: (a, b) => order.indexOf(String(a)) - order.indexOf(String(b)),
        },
        { field: 'x' },
      ],
      [{ s: 'mid' }, { s: 'high' }, { s: 'low' }],
    );
    api.setSortModel([{ colId: AUTO, sort: 'asc' }]);
    expect(groupKeys(api)).toEqual(['low', 'mid', 'high']);
    api.setSortModel([{ colId: AUTO, sort: 'desc' }]);
    expect(groupKeys(api)).toEqual(['high', 'mid', 'low']);
    // The grouped column itself stays unsortable
    api.setSortModel([{ colId: 's', sort: 'asc' }]);
    expect(groupKeys(api)).toEqual(['mid', 'high', 'low']);
  });
});

describe('group bar add-menu text (U26)', () => {
  it('says what the chosen field does, in every locale', () => {
    expect(DEFAULT_LOCALE_TEXT.groupBarAddRows).toBe('Group rows by…');
    expect(DEFAULT_LOCALE_TEXT.groupBarAddColumns).toBe('Split columns by…');
    expect([nl, de, fr, es].map((l) => [l.groupBarAddRows, l.groupBarAddColumns])).toEqual([
      ['Rijen groeperen op…', 'Kolommen splitsen op…'],
      ['Zeilen gruppieren nach…', 'Spalten aufteilen nach…'],
      ['Grouper les lignes par…', 'Répartir les colonnes par…'],
      ['Agrupar filas por…', 'Dividir columnas por…'],
    ]);
  });
});
