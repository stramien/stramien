import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColDef, createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Sale = {
  id: number;
  region: string;
  country: string;
  quarter: string;
  year: number | null;
  amount: number;
  units: number;
};

const SALES: Sale[] = [
  { id: 1, region: 'Europe', country: 'NL', quarter: 'Q1', year: 2024, amount: 100, units: 1 },
  { id: 2, region: 'Europe', country: 'NL', quarter: 'Q2', year: 2024, amount: 50, units: 2 },
  { id: 3, region: 'Europe', country: 'DE', quarter: 'Q1', year: 2025, amount: 70, units: 3 },
  { id: 4, region: 'Asia', country: 'JP', quarter: 'Q2', year: 2025, amount: 200, units: 4 },
  { id: 5, region: 'Asia', country: 'JP', quarter: 'Q3', year: null, amount: 30, units: 5 },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Sale>> = {}, columnDefs?: ColDef<Sale>[]) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Sale> = createGrid<Sale>(el, {
    rowData: SALES.map((s) => ({ ...s })),
    getRowId: ({ data }) => String(data.id),
    columnDefs: columnDefs ?? [
      { field: 'region', rowGroup: true, enableRowGroup: true },
      { field: 'country' },
      { field: 'quarter', pivot: true, enablePivot: true },
      { field: 'year', enablePivot: true },
      { field: 'amount', aggFunc: 'sum' },
      { field: 'units' },
    ],
    pivotMode: true,
    ...options,
  });
  return { el, api };
}

/** Displayed column ids (the pivot group column first). */
const shown = (api: GridApi<Sale>) =>
  api
    .getColumns()
    .filter((c) => c.pivotRole)
    .map((c) => c.headerName);

/** A group row's value in a generated column, by the row's key and the column's header. */
function value(api: GridApi<Sale>, rowKey: string, header: string): unknown {
  const row = api.getDisplayedRows().find((n) => n.treeGroupKey === rowKey);
  const col = api.getPivotResultColumns().find((c) => c.headerName === header);
  if (!row || !col?.field) return 'missing';
  return (row.data as Record<string, unknown>)[col.field];
}

describe('pivot mode', () => {
  it('shows one row per group and one column per pivot key', () => {
    const { api } = setup();
    // Groups in data order, as row grouping without a sort
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Europe', 'Asia']);
    expect(api.getDisplayedRows().every((n) => n.isGroupRow && !n.hasChildren)).toBe(true);
    expect(shown(api)).toEqual(['Region', 'Q1', 'Q2', 'Q3']);
    expect(value(api, 'Europe', 'Q1')).toBe(170);
    expect(value(api, 'Europe', 'Q2')).toBe(50);
    expect(value(api, 'Asia', 'Q2')).toBe(200);
    // No Asian sales in Q1: an empty cell, not a zero
    expect(value(api, 'Asia', 'Q1')).toBeUndefined();
    // The source columns are not on screen
    const el = hosts[0]!;
    expect(el.querySelector('.st-header-cell[data-st-col-id="amount"]')).toBeNull();
    expect(el.querySelector('.st-header-cell[data-st-col-id="__st_pivot_group__"]')).not.toBeNull();
  });

  it('nests value columns under the pivot keys, and counts rows without value columns', () => {
    const { api } = setup({}, [
      { field: 'region', rowGroup: true },
      { field: 'quarter', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
      { field: 'units', aggFunc: 'max' },
    ]);
    const results = api.getPivotResultColumns().filter((c) => c.pivotRole === 'result');
    expect(
      results.slice(0, 2).map((c) => [c.headerGroupPath[0]?.headerName, c.headerName]),
    ).toEqual([
      ['Q1', 'Sum of Amount'],
      ['Q1', 'Max of Units'],
    ]);

    const counted = setup({}, [
      { field: 'region', rowGroup: true },
      { field: 'quarter', pivot: true },
    ]).api;
    expect(value(counted, 'Europe', 'Q1')).toBe(2);
    expect(value(counted, 'Asia', 'Q3')).toBe(1);
  });

  it('shows one Total row without row group columns, and totals per row', () => {
    const { api } = setup({ pivotRowTotals: 'after' }, [
      { field: 'quarter', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Total']);
    expect(shown(api)).toEqual(['Total', 'Q1', 'Q2', 'Q3', 'Total']);
    expect(value(api, 'Total', 'Q2')).toBe(250);
    const total = api.getPivotResultColumns().find((c) => c.pivotRole === 'total')!;
    expect((api.getDisplayedRows()[0]!.data as Record<string, unknown>)[total.field!]).toBe(450);
  });

  it('keeps nested groups, with only the deepest ones not expandable', () => {
    const { api } = setup({ groupDefaultExpanded: -1 }, [
      { field: 'region', rowGroup: true },
      { field: 'country', rowGroup: true },
      { field: 'quarter', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    const rows = api.getDisplayedRows();
    expect(rows.map((n) => n.treeGroupKey)).toEqual(['Europe', 'NL', 'DE', 'Asia', 'JP']);
    expect(rows.map((n) => n.hasChildren)).toEqual([true, false, false, true, false]);
    expect(shown(api)[0]).toBe('Region › Country');
    expect(value(api, 'NL', 'Q1')).toBe(100);
    expect(value(api, 'Europe', 'Q1')).toBe(170);
  });

  it('orders number keys numerically with blanks last, and sorts groups by a pivot column', () => {
    const { api } = setup({}, [
      { field: 'region', rowGroup: true },
      { field: 'year', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    expect(shown(api)).toEqual(['Region', '2024', '2025', '(Blank)']);
    const col2025 = api.getPivotResultColumns().find((c) => c.headerName === '2025')!;
    api.setSortModel([{ colId: col2025.colId, sort: 'desc' }]);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Asia', 'Europe']);
    api.setSortModel([{ colId: col2025.colId, sort: 'asc' }]);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Europe', 'Asia']);
  });

  it('sorts groups by the group column, and filters with the search', () => {
    const { api } = setup();
    api.setSortModel([{ colId: '__st_pivot_group__', sort: 'asc' }]);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Asia', 'Europe']);
    api.setSortModel([{ colId: '__st_pivot_group__', sort: 'desc' }]);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Europe', 'Asia']);
    // The search reads the hidden source columns
    api.setQuickFilter('JP');
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Asia']);
    expect(shown(api)).toEqual(['Region', 'Q2', 'Q3']);
  });

  it('sorts number group keys by the grouped column, with (Blank) last', () => {
    const { api } = setup({}, [
      { field: 'year', dataType: 'number', rowGroup: true },
      { field: 'quarter', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    api.setRowData([
      ...SALES.map((s) => ({ ...s })),
      { id: 6, region: 'Asia', country: 'JP', quarter: 'Q1', year: 999, amount: 1, units: 1 },
    ]);
    const keys = () => api.getDisplayedRows().map((n) => n.treeGroupKey);
    api.setSortModel([{ colId: '__st_pivot_group__', sort: 'asc' }]);
    expect(keys()).toEqual(['999', '2024', '2025', '(Blank)']);
    api.setSortModel([{ colId: '__st_pivot_group__', sort: 'desc' }]);
    expect(keys()).toEqual(['2025', '2024', '999', '(Blank)']);
  });

  it('sorts the group column by key when the grouped column also has an aggFunc', () => {
    const { api } = setup({}, [
      { field: 'units', dataType: 'number', rowGroup: true, aggFunc: 'sum' },
      { field: 'quarter', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    api.setRowData(
      [5, 5, 5, 10, 7].map((units, id) => ({
        id,
        region: 'Europe',
        country: 'NL',
        quarter: 'Q1',
        year: 2024,
        amount: 1,
        units,
      })),
    );
    const keys = () => api.getDisplayedRows().map((n) => n.treeGroupKey);
    api.setSortModel([{ colId: '__st_pivot_group__', sort: 'asc' }]);
    expect(keys()).toEqual(['5', '7', '10']);
    api.setSortModel([{ colId: '__st_pivot_group__', sort: 'desc' }]);
    expect(keys()).toEqual(['10', '7', '5']);
  });

  it('follows filters and data updates', () => {
    const { api } = setup();
    api.setColumnFilter('quarter', { filterType: 'set', values: ['Q1', 'Q2'] });
    expect(shown(api)).toEqual(['Region', 'Q1', 'Q2']);
    api.setColumnFilter('quarter', null);

    api.setRowData([...SALES, { ...SALES[0]!, id: 9, quarter: 'Q4', amount: 5 }]);
    expect(shown(api)).toEqual(['Region', 'Q1', 'Q2', 'Q3', 'Q4']);
    // Same keys, new values: the columns stay and the totals follow
    const before = api.getPivotResultColumns()[1];
    api.setRowData(SALES.map((s) => ({ ...s, amount: s.amount * 2 })));
    expect(value(api, 'Europe', 'Q1')).toBe(340);
    const kept = api.getPivotResultColumns()[1];
    api.setRowData(SALES.map((s) => ({ ...s, amount: s.amount * 3 })));
    expect(api.getPivotResultColumns()[1]).toBe(kept);
    expect(value(api, 'Europe', 'Q1')).toBe(510);
    expect(before?.colId).toBe(kept?.colId);
  });

  it('turns on and off, keeps it in the state and reports changes', () => {
    const changed = vi.fn();
    const { api } = setup({ pivotMode: false, onPivotChanged: changed });
    expect(api.getPivotResultColumns()).toEqual([]);
    expect(api.getDisplayedRows().some((n) => !n.isGroupRow)).toBe(false);
    api.setPivotMode(true);
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ pivotMode: true, pivotColumns: ['quarter'] }),
    );
    expect(api.getState().pivot).toEqual({ mode: true, columns: ['quarter'] });

    api.setPivotColumns(['year']);
    expect(shown(api)).toEqual(['Region', '2024', '2025', '(Blank)']);
    const saved = api.getState();
    api.applyState({ pivot: { mode: false, columns: [] } });
    expect(api.isPivotMode()).toBe(false);
    // Only the automatic group column of the remaining row grouping is generated now
    expect(
      api
        .getColumns()
        .filter((c) => c.pivotRole)
        .map((c) => c.colId),
    ).toEqual(['__st_auto_group__']);
    api.applyState(saved);
    expect(api.getPivotColumns()).toEqual(['year']);
    expect(shown(api)).toEqual(['Region', '2024', '2025', '(Blank)']);
    // A state saved before pivoting existed leaves it as it is
    api.applyState({ sortModel: [] });
    expect(api.isPivotMode()).toBe(true);
    // Generated columns are never column state
    expect(api.getState().columns.some((c) => c.colId.startsWith('__st_pivot'))).toBe(false);
  });

  it('offers Pivot by, Stop pivoting and Leave pivot mode in the column menus', () => {
    const { el, api } = setup({ pivotMode: false }, [
      { field: 'region', rowGroup: true },
      { field: 'quarter', enablePivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    const menu = (colId: string) => {
      el.querySelector<HTMLElement>(
        `.st-header-cell[data-st-col-id="${colId}"] .st-menu-btn`,
      )!.click();
      return [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
    };
    menu('quarter')
      .find((b) => b.textContent === 'Pivot by Quarter')!
      .click();
    expect(api.isPivotMode()).toBe(true);
    expect(api.getPivotColumns()).toEqual(['quarter']);

    const groupMenu = menu('__st_pivot_group__').map((b) => b.textContent);
    expect(groupMenu).toContain('Stop pivoting by Quarter');
    expect(groupMenu).toContain('Leave pivot mode');
    expect(groupMenu).not.toContain('Hide Column');
    expect(groupMenu).not.toContain('Pin Left');
    expect(groupMenu).not.toContain('Pivot by Quarter');
    menu('__st_pivot_group__')
      .find((b) => b.textContent === 'Stop pivoting by Quarter')!
      .click();
    expect(api.getPivotColumns()).toEqual([]);
    menu('__st_pivot_group__')
      .find((b) => b.textContent === 'Leave pivot mode')!
      .click();
    expect(api.isPivotMode()).toBe(false);
  });

  it('offers the hidden source columns while pivoted', () => {
    const { el, api } = setup();
    const menu = (colId: string) => {
      el.querySelector<HTMLElement>(
        `.st-header-cell[data-st-col-id="${colId}"] .st-menu-btn`,
      )!.click();
      return [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
    };
    const resultCol = api.getPivotResultColumns()[0]!.colId;
    // Year is hidden in pivot mode; its menu is out of reach, so every menu offers it
    for (const colId of ['__st_pivot_group__', resultCol]) {
      const items = menu(colId).map((b) => b.textContent);
      expect(items).toContain('Pivot by Year');
      expect(items).not.toContain('Pivot by Quarter');
      document.body.click();
    }
    menu(resultCol)
      .find((b) => b.textContent === 'Pivot by Year')!
      .click();
    expect(api.getPivotColumns()).toEqual(['quarter', 'year']);
    menu('__st_pivot_group__')
      .find((b) => b.textContent === 'Stop pivoting by Quarter')!
      .click();
    expect(api.getPivotColumns()).toEqual(['year']);
    menu('__st_pivot_group__')
      .find((b) => b.textContent === 'Leave pivot mode')!
      .click();
    expect(api.isPivotMode()).toBe(false);
  });

  it('marks subtotal rows, innermost rows and the total column', () => {
    const { el, api } = setup({ pivotRowTotals: 'after', groupDefaultExpanded: 1 }, [
      { field: 'region', rowGroup: true },
      { field: 'country', rowGroup: true },
      { field: 'quarter', pivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    const rowText = (sel: string) =>
      [...el.querySelectorAll(`.st-body-center-inner ${sel}`)].map((r) => {
        const idx = (r as HTMLElement).querySelector<HTMLElement>('.st-cell')!.dataset.stRowIndex!;
        return api.getDisplayedRows()[Number(idx)]!.treeGroupKey;
      });
    expect(rowText('.st-row-pivot-subtotal')).toEqual(['Europe', 'Asia']);
    expect(rowText('.st-row-pivot-leaf')).toEqual(['NL', 'DE', 'JP']);
    const totals = el.querySelectorAll('.st-cell-pivot-total');
    expect(totals.length).toBe(5);
    expect([...totals].every((c) => (c as HTMLElement).dataset.stColId!.includes('total'))).toBe(
      true,
    );
    api.setPivotMode(false);
    expect(el.querySelector('.st-row-pivot-subtotal, .st-row-pivot-leaf')).toBeNull();
    expect(el.querySelector('.st-cell-pivot-total')).toBeNull();
  });

  it('exports the pivot table', () => {
    const { api } = setup({ pivotRowTotals: 'after' });
    expect(api.getDataAsCsv().split('\r\n')).toEqual([
      'Region,Q1,Q2,Q3,Total',
      'Europe,170,50,,220',
      'Asia,,200,30,230',
    ]);
  });

  it('gives grand totals per pivot key in the bottom summary', () => {
    const { el } = setup({ pinnedBottomSummary: true });
    // Summary, then Q1, Q2, Q3: the grand total of each pivot key
    const cells = [
      ...el.querySelectorAll('.st-pinned-bottom-root .st-row-pinned-summary .st-cell'),
    ].map((c) => c.textContent);
    expect(cells).toEqual(['Summary', '170', '250', '30']);
  });

  it('leaves out columns past pivotMaxColumns, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup({ pivotMaxColumns: 2 });
    expect(shown(api)).toEqual(['Region', 'Q1', 'Q2']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('left out 1 columns'));
  });
});
