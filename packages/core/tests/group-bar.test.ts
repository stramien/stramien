import { afterEach, describe, expect, it } from 'vitest';
import { type ColDef, createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Sale = {
  id: number;
  region: string;
  country: string;
  quarter: string;
  amount: number;
  units: number;
};

const SALES: Sale[] = [
  { id: 1, region: 'Europe', country: 'NL', quarter: 'Q1', amount: 100, units: 1 },
  { id: 2, region: 'Europe', country: 'NL', quarter: 'Q2', amount: 50, units: 2 },
  { id: 3, region: 'Europe', country: 'DE', quarter: 'Q1', amount: 70, units: 3 },
  { id: 4, region: 'Asia', country: 'JP', quarter: 'Q2', amount: 200, units: 4 },
];

const COLUMNS: ColDef<Sale>[] = [
  { field: 'region', rowGroup: true, enableRowGroup: true, enablePivot: true },
  { field: 'country', enableRowGroup: true, enablePivot: true },
  { field: 'quarter', pivot: true, enableRowGroup: true, enablePivot: true },
  { field: 'amount', aggFunc: 'sum', enableValue: true },
  { field: 'units', enableValue: true, allowedAggFuncs: ['sum', 'max'], defaultAggFunc: 'max' },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Sale>> = {}, columnDefs = COLUMNS) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Sale> = createGrid<Sale>(el, {
    rowData: SALES.map((s) => ({ ...s })),
    getRowId: ({ data }) => String(data.id),
    columnDefs,
    pivotMode: true,
    pinnedBottomSummary: true,
    ...options,
  });
  return { el, api };
}

const headers = (api: GridApi<Sale>) =>
  api
    .getPivotResultColumns()
    .filter((c) => c.pivotRole === 'result')
    .map((c) => [...(c.headerGroupPath ?? []).map((g) => g.headerName), c.headerName].join('/'));

describe('value columns', () => {
  it('changes and removes aggFuncs, and the pivot, summary and export follow', () => {
    const { api } = setup();
    expect(api.getValueColumns()).toEqual(['amount']);
    api.setColumnAggFunc('units', 'sum');
    expect(api.getValueColumns()).toEqual(['amount', 'units']);
    expect(headers(api)).toEqual([
      'Q1/Sum of Amount',
      'Q1/Sum of Units',
      'Q2/Sum of Amount',
      'Q2/Sum of Units',
    ]);
    api.setColumnAggFunc('amount', 'max');
    expect(headers(api)[0]).toBe('Q1/Max of Amount');
    const csv = api.getDataAsCsv().split('\r\n');
    expect(csv[1]).toBe('Europe,100,4,50,2');
    api.setColumnAggFunc('units', null);
    expect(api.getValueColumns()).toEqual(['amount']);
    expect(headers(api)).toEqual(['Q1', 'Q2']);
    expect(api.getDataAsCsv().split('\r\n')[1]).toBe('Europe,100,50');
    // No values at all: a count per key
    api.setColumnAggFunc('amount', null);
    expect(headers(api)).toEqual(['Q1', 'Q2']);
    expect(api.getDataAsCsv().split('\r\n')[1]).toBe('Europe,2,1');
  });

  it('keeps a sort on a column that went away, for when it comes back', () => {
    const { api } = setup();
    api.setColumnAggFunc('units', 'sum');
    const unitsQ2 = api
      .getPivotResultColumns()
      .find((c) => c.headerName === 'Sum of Units' && c.pivotKeys?.[0] === 'Q2')!;
    api.setSortModel([{ colId: unitsQ2.colId, sort: 'desc' }]);
    // Asia sold 4 in Q2, Europe 2
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Asia', 'Europe']);
    api.setColumnAggFunc('units', null);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Europe', 'Asia']);
    // As when a filter hides a pivot key for a while: the sort applies again when it returns
    expect(api.getSortModel()).toEqual([{ colId: unitsQ2.colId, sort: 'desc' }]);
    api.setColumnAggFunc('units', 'sum');
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['Asia', 'Europe']);
  });

  it('an older state undoes a change, and pivotMode passed again keeps the switch', () => {
    const { api } = setup();
    const saved = api.getState();
    api.setColumnAggFunc('amount', 'avg');
    api.setColumnAggFunc('units', 'max');
    api.applyState(saved);
    expect(api.getColumns().find((c) => c.colId === 'amount')!.aggFunc).toBe('sum');
    expect(api.getValueColumns()).toEqual(['amount']);

    api.setPivotMode(false);
    // An adapter passes all its props again on any change
    api.updateOptions({ pivotMode: true, rowHeight: 40 });
    expect(api.isPivotMode()).toBe(false);
    api.updateOptions({ pivotMode: false });
    api.updateOptions({ pivotMode: true });
    expect(api.isPivotMode()).toBe(true);
  });

  it('names the columns and leaves out the totals without pivot columns', () => {
    const { api } = setup({ pivotRowTotals: 'after' });
    const shown = () =>
      api
        .getPivotResultColumns()
        .filter((c) => c.pivotRole !== 'group')
        .map((c) => c.headerName);
    expect(shown()).toEqual(['Q1', 'Q2', 'Total']);
    api.setPivotColumns([]);
    expect(shown()).toEqual(['Sum of Amount']);
    api.setColumnAggFunc('units', 'sum');
    expect(shown()).toEqual(['Sum of Amount', 'Sum of Units']);
    api.setColumnAggFunc('units', null);
    api.setColumnAggFunc('amount', null);
    expect(shown()).toEqual(['Count']);
    expect(api.getDataAsCsv().split('\r\n')).toEqual(['Region,Count', 'Europe,3', 'Asia,1']);
  });

  it('changes group totals outside pivot mode too', () => {
    const { api } = setup({ pivotMode: false, groupDefaultExpanded: 0 });
    const europe = () => api.getDisplayedRows().find((n) => n.treeGroupKey === 'Europe')!;
    expect((europe().data as Sale).amount).toBe(220);
    api.setColumnAggFunc('amount', 'avg');
    expect((europe().data as Sale).amount).toBeCloseTo(73.333, 2);
  });

  it('survives new definitions, until they change the aggFunc, and is part of the state', () => {
    const { api } = setup();
    api.setColumnAggFunc('amount', 'avg');
    api.setColumnAggFunc('units', 'max');
    api.updateOptions({ columnDefs: COLUMNS.map((c) => ({ ...c })) });
    expect(api.getColumns().find((c) => c.colId === 'amount')!.aggFunc).toBe('avg');
    const saved = api.getState();
    expect(saved.columns.find((c) => c.colId === 'amount')!.aggFunc).toBe('avg');
    expect(saved.columns.find((c) => c.colId === 'units')!.aggFunc).toBe('max');
    expect(saved.columns.find((c) => c.colId === 'region')).not.toHaveProperty('aggFunc');

    // Definitions that change amount's aggFunc win; units keeps its override
    api.updateOptions({
      columnDefs: COLUMNS.map((c) => (c.field === 'amount' ? { ...c, aggFunc: 'min' } : c)),
    });
    expect(api.getColumns().find((c) => c.colId === 'amount')!.aggFunc).toBe('min');
    expect(api.getValueColumns()).toEqual(['amount', 'units']);

    api.resetState();
    expect(api.getValueColumns()).toEqual(['amount']);
    api.applyState(saved);
    expect(api.getColumns().find((c) => c.colId === 'amount')!.aggFunc).toBe('avg');
    expect(api.getValueColumns()).toEqual(['amount', 'units']);
    // Removing a declared value is saved as null
    api.setColumnAggFunc('amount', null);
    expect(api.getState().columns.find((c) => c.colId === 'amount')!.aggFunc).toBeNull();
    // Setting the definition's own aggFunc again is no override
    api.setColumnAggFunc('amount', 'min');
    expect(api.getState().columns.find((c) => c.colId === 'amount')).not.toHaveProperty('aggFunc');
  });
});

const zone = (el: HTMLElement, name: string) =>
  el.querySelector<HTMLElement>(`.st-group-bar-zone[data-zone="${name}"]`);
const chips = (el: HTMLElement, name: string) =>
  [...(zone(el, name)?.querySelectorAll('.st-group-chip-label') ?? [])].map((c) => c.textContent);
const popoverItems = (el: HTMLElement) => [
  ...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item'),
];
const add = (el: HTMLElement, name: string, label: string) => {
  zone(el, name)!.querySelector<HTMLButtonElement>('.st-group-bar-add')!.click();
  popoverItems(el)
    .find((b) => b.textContent === label)!
    .click();
};
const remove = (el: HTMLElement, name: string, colId: string) =>
  zone(el, name)!
    .querySelector<HTMLButtonElement>(
      `.st-group-chip[data-st-col-id="${colId}"] .st-group-chip-remove`,
    )!
    .click();

describe('group bar', () => {
  it('shows rows, columns and values, and changes them', () => {
    const { el, api } = setup({ pivotPanelShow: 'always' });
    const bar = el.querySelector<HTMLElement>('.st-group-bar')!;
    expect(bar.hidden).toBe(false);
    expect(bar.querySelector('.st-group-bar-switch')!.getAttribute('aria-checked')).toBe('true');
    expect(chips(el, 'rows')).toEqual(['Region']);
    expect(chips(el, 'columns')).toEqual(['Quarter']);
    expect(chips(el, 'values')).toEqual(['Sum of Amount']);

    // Only columns that allow it, and not ones already used
    zone(el, 'columns')!.querySelector<HTMLButtonElement>('.st-group-bar-add')!.click();
    expect(popoverItems(el).map((b) => b.textContent)).toEqual(['Country']);
    popoverItems(el)[0]!.click();
    expect(api.getPivotColumns()).toEqual(['quarter', 'country']);
    // Focus stays in the bar
    expect(bar.contains(document.activeElement)).toBe(true);

    remove(el, 'columns', 'quarter');
    expect(api.getPivotColumns()).toEqual(['country']);
    expect(document.activeElement?.getAttribute('data-st-focus')).toBe('add:columns');

    add(el, 'rows', 'Quarter');
    expect(api.getRowGroupColumns()).toEqual(['region', 'quarter']);
    expect(chips(el, 'rows')).toEqual(['Region', 'Quarter']);
    remove(el, 'rows', 'region');
    expect(api.getRowGroupColumns()).toEqual(['quarter']);

    // Values: the default aggFunc, the allowed ones, and remove
    add(el, 'values', 'Units');
    expect(chips(el, 'values')).toEqual(['Sum of Amount', 'Max of Units']);
    zone(el, 'values')!
      .querySelector<HTMLButtonElement>('[data-st-col-id="units"] .st-group-chip-agg')!
      .click();
    expect(popoverItems(el).map((b) => [b.textContent, b.getAttribute('aria-checked')])).toEqual([
      ['Sum', 'false'],
      ['Max', 'true'],
    ]);
    popoverItems(el)[0]!.click();
    expect(api.getColumns().find((c) => c.colId === 'units')!.aggFunc).toBe('sum');
    remove(el, 'values', 'amount');
    remove(el, 'values', 'units');
    expect(api.getValueColumns()).toEqual([]);
    expect(zone(el, 'values')!.querySelector('.st-group-bar-empty')!.textContent).toBe(
      'Count of rows',
    );
  });

  it('switches pivot mode, and leaves the column menus to their own column', () => {
    const { el, api } = setup({ pivotPanelShow: 'always' });
    const menu = (colId: string) => {
      el.querySelector<HTMLElement>(
        `.st-header-cell[data-st-col-id="${colId}"] .st-menu-btn`,
      )!.click();
      return popoverItems(el).map((b) => b.textContent);
    };
    const items = menu('__st_pivot_group__');
    expect(items.some((t) => t?.startsWith('Pivot by') || t?.startsWith('Stop pivoting'))).toBe(
      false,
    );
    expect(items).not.toContain('Leave pivot mode');
    expect(items).not.toContain('Ungroup Region');
    document.body.click();

    el.querySelector<HTMLButtonElement>('.st-group-bar-switch')!.click();
    expect(api.isPivotMode()).toBe(false);
    // Outside pivot mode: the switch and the rows only
    expect(zone(el, 'columns')).toBeNull();
    expect(chips(el, 'rows')).toEqual(['Region']);
    // A column's own items stay
    expect(menu('country')).toContain('Pivot by Country');
    document.body.click();
    el.querySelector<HTMLButtonElement>('.st-group-bar-switch')!.click();
    expect(api.isPivotMode()).toBe(true);
  });

  it('shows when asked, and not where grouping cannot apply', () => {
    const bar = (options: Partial<GridOptions<Sale>>) =>
      setup({ pivotMode: false, ...options }).el.querySelector<HTMLElement>('.st-group-bar')!;
    expect(bar({}).hidden).toBe(true);
    expect(bar({ rowGroupPanelShow: 'always' }).hidden).toBe(false);
    expect(bar({ pivotPanelShow: 'onlyWhenPivoting' }).hidden).toBe(true);
    expect(bar({ pivotPanelShow: 'onlyWhenPivoting', pivotMode: true }).hidden).toBe(false);
    expect(
      bar({ rowGroupPanelShow: 'always', treeData: true, getDataPath: () => ['x'] }).hidden,
    ).toBe(true);

    const { el, api } = setup(
      { pivotMode: false, rowGroupPanelShow: 'onlyWhenGrouping' },
      COLUMNS.map((c) => ({ ...c, rowGroup: false })),
    );
    const groupBar = el.querySelector<HTMLElement>('.st-group-bar')!;
    expect(groupBar.hidden).toBe(true);
    api.setRowGroupColumns(['country']);
    expect(groupBar.hidden).toBe(false);
    expect(chips(el, 'rows')).toEqual(['Country']);
    // Rows only: no switch
    expect(groupBar.querySelector('.st-group-bar-switch')).toBeNull();
    api.updateOptions({ rowGroupPanelShow: 'never' });
    expect(groupBar.hidden).toBe(true);
  });
});
