import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  actionsColumn,
  type ColDef,
  createGrid,
  type GridOptions,
  type GridState,
  type TreeExpansionChangedEvent,
} from '../src/index.js';

interface Emp {
  id: string;
  name: string;
  dept: string | null;
  team: string;
  salary: number;
}

function data(): Emp[] {
  return [
    { id: '1', name: 'Ann', dept: 'Eng', team: 'Platform', salary: 100 },
    { id: '2', name: 'Bob', dept: 'Eng', team: 'Web', salary: 80 },
    { id: '3', name: 'Cid', dept: 'Sales', team: 'EMEA', salary: 60 },
    { id: '4', name: 'Dee', dept: 'Eng', team: 'Platform', salary: 120 },
    { id: '5', name: 'Eve', dept: null, team: 'Ops', salary: 50 },
  ];
}

function cols(overrides: Partial<Record<keyof Emp, Partial<ColDef<Emp>>>> = {}): ColDef<Emp>[] {
  return [
    { field: 'name', headerName: 'Name', sortable: true, filter: 'text', ...overrides.name },
    { field: 'dept', headerName: 'Department', rowGroup: true, ...overrides.dept },
    { field: 'team', headerName: 'Team', ...overrides.team },
    {
      field: 'salary',
      headerName: 'Salary',
      dataType: 'number',
      aggFunc: 'sum',
      ...overrides.salary,
    },
  ];
}

/** The automatic group column (`autoGroupColumn`). */
const AUTO = '__st_auto_group__';

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Emp>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const events: TreeExpansionChangedEvent<Emp>[] = [];
  const api = createGrid<Emp>(el, {
    rowData: data(),
    columnDefs: cols(),
    getRowId: ({ data }) => data.id,
    onTreeExpansionChanged: (e) => events.push(e),
    ...options,
  });
  const rows = () => api.getDisplayedRows();
  const keys = () => rows().map((n) => (n.isGroupRow ? `[${n.treeGroupKey}]` : n.data.name));
  const domRowIds = () => [
    ...new Set(
      [...el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id]')]
        .sort(
          (a, b) =>
            Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
        )
        .map((r) => r.dataset.stRowId!),
    ),
  ];
  // Group row ids contain quotes-free but selector-unfriendly characters; match on the dataset
  const rowEls = (rowId: string) =>
    [...el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id]')].filter(
      (r) => r.dataset.stRowId === rowId,
    );
  const cell = (rowId: string, colId: string) =>
    rowEls(rowId)
      .map((r) => r.querySelector<HTMLElement>(`.st-cell[data-st-col-id="${colId}"]`))
      .find(Boolean) ?? null;
  const headerIds = () =>
    [...el.querySelectorAll<HTMLElement>('.st-header-cell[data-st-col-id]')].map(
      (h) => h.dataset.stColId,
    );
  const groupId = (key: string) => rows().find((n) => n.isGroupRow && n.treeGroupKey === key)!.id;
  return { el, api, events, rows, keys, domRowIds, rowEls, cell, headerIds, groupId };
}

describe('row grouping', () => {
  it('groups rows by a column into collapsed group rows with aggregates and child counts', () => {
    const { el, api, rows, keys, cell, rowEls, headerIds } = setup();
    expect(keys()).toEqual(['[Eng]', '[Sales]', '[(Blank)]']);
    const eng = rows()[0]!;
    expect(eng.isGroupRow).toBe(true);
    expect(eng.hasChildren).toBe(true);
    expect(eng.expanded).toBe(false);
    expect(eng.descendantCount).toBe(3);
    expect(eng.treeLevel).toBe(0);
    expect(eng.data.salary).toBe(300);

    // The grouped column is hidden; the automatic group column shows the hierarchy
    expect(headerIds()).toEqual([AUTO, 'name', 'team', 'salary']);
    expect(el.querySelector(`.st-header-cell[data-st-col-id="${AUTO}"]`)?.textContent).toContain(
      'Department',
    );
    const groupCell = cell(eng.id, AUTO)!;
    expect(groupCell.classList.contains('st-tree-cell')).toBe(true);
    expect(groupCell.querySelector('.st-tree-content')?.textContent).toBe('Eng');
    expect(groupCell.querySelector('.st-tree-count')?.textContent).toBe('3');
    expect(cell(eng.id, 'name')?.classList.contains('st-tree-cell')).toBe(false);
    expect(cell(eng.id, 'salary')?.textContent).toContain('300');
    expect(el.querySelector('.st-grid-surface')?.getAttribute('role')).toBe('treegrid');
    expect(rowEls(eng.id)[0]?.getAttribute('aria-level')).toBe('1');

    // Totals count data rows only
    expect(api.getTotalRowCount()).toBe(5);
    expect(api.getFilteredRowCount()).toBe(5);
  });

  it('expands and collapses groups through the tree APIs, events and the expand-all control', () => {
    const { el, api, events, keys, groupId } = setup({ treeExpandAllControl: 'header' });
    api.setTreeNodeExpanded(groupId('Eng'), true);
    expect(keys()).toEqual(['[Eng]', 'Ann', 'Bob', 'Dee', '[Sales]', '[(Blank)]']);
    expect(events.at(-1)).toMatchObject({ source: 'node', expanded: true });

    api.collapseAllTreeNodes();
    expect(keys()).toEqual(['[Eng]', '[Sales]', '[(Blank)]']);

    const btn = el.querySelector<HTMLButtonElement>('.st-tree-expand-all-btn')!;
    expect(btn.closest<HTMLElement>('.st-header-cell')?.dataset.stColId).toBe(AUTO);
    btn.click();
    expect(keys()).toEqual(['[Eng]', 'Ann', 'Bob', 'Dee', '[Sales]', 'Cid', '[(Blank)]', 'Eve']);
    expect(events.at(-1)).toMatchObject({ source: 'expandAll', expanded: true });
    expect(api.getExpandedTreeNodeIds()).toHaveLength(3);
  });

  it('nests several group columns in rowGroupIndex order, then definition order', () => {
    const { keys, rows } = setup({
      groupDefaultExpanded: -1,
      columnDefs: cols({ team: { rowGroupIndex: 0 }, dept: { rowGroupIndex: 1 } }),
    });
    expect(keys()).toEqual([
      '[Platform]',
      '[Eng]',
      'Ann',
      'Dee',
      '[Web]',
      '[Eng]',
      'Bob',
      '[EMEA]',
      '[Sales]',
      'Cid',
      '[Ops]',
      '[(Blank)]',
      'Eve',
    ]);
    const platformEng = rows()[1]!;
    expect(platformEng.treeLevel).toBe(1);
    expect(platformEng.treePath).toEqual(['Platform', 'Eng']);
    expect(platformEng.data.salary).toBe(220);
    expect(rows()[2]!.treePath).toEqual(['Platform', 'Eng', '1']);

    // Without indexes, definition order decides
    const second = setup({
      groupDefaultExpanded: 1,
      columnDefs: cols({ team: { rowGroup: true } }),
    });
    expect(second.keys().slice(0, 3)).toEqual(['[Eng]', '[Platform]', '[Web]']);
    // rowGroupIndex alone groups; rowGroup: false wins over it
    const third = setup({
      columnDefs: cols({ dept: { rowGroup: false, rowGroupIndex: 0 }, team: { rowGroupIndex: 0 } }),
    });
    expect(third.api.getRowGroupColumns()).toEqual(['team']);
  });

  it('puts null, undefined and empty values in one (Blank) group', () => {
    const rowData: Emp[] = [
      { id: 'a', name: 'A', dept: null, team: 'x', salary: 1 },
      { id: 'b', name: 'B', dept: '', team: 'x', salary: 2 },
      { id: 'c', name: 'C', dept: undefined as unknown as string, team: 'x', salary: 3 },
      { id: 'd', name: 'D', dept: 'Eng', team: 'x', salary: 4 },
    ];
    const { keys, rows } = setup({ rowData });
    expect(keys()).toEqual(['[(Blank)]', '[Eng]']);
    expect(rows()[0]!.descendantCount).toBe(3);
    expect(rows()[0]!.data.salary).toBe(6);
  });

  it('derives unique, stable group ids from the group keys, separators included', () => {
    const rowData: Emp[] = [
      { id: 'a', name: 'A', dept: 'x|1:y', team: 'z', salary: 1 },
      { id: 'b', name: 'B', dept: 'x', team: '1:y|z', salary: 2 },
      { id: 'c', name: 'C', dept: 'x|1:y|z', team: '', salary: 3 },
    ];
    const { api, rows } = setup({
      rowData,
      groupDefaultExpanded: -1,
      columnDefs: cols({ team: { rowGroup: true } }),
    });
    const groupIds = rows()
      .filter((n) => n.isGroupRow)
      .map((n) => n.id);
    expect(groupIds).toHaveLength(6);
    expect(new Set(groupIds).size).toBe(6);
    // No group id collides with a data row id
    for (const id of groupIds) expect(['a', 'b', 'c']).not.toContain(id);

    const before = groupIds.join(',');
    api.setRowData(rowData.map((r) => ({ ...r })));
    expect(
      rows()
        .filter((n) => n.isGroupRow)
        .map((n) => n.id)
        .join(','),
    ).toBe(before);
  });

  it('keeps groups and their expansion through rowData updates and transactions', () => {
    const { api, keys, groupId } = setup();
    api.setTreeNodeExpanded(groupId('Sales'), true);
    expect(keys()).toEqual(['[Eng]', '[Sales]', 'Cid', '[(Blank)]']);

    api.setRowData([
      ...data().map((r) => ({ ...r })),
      { id: '6', name: 'Fay', dept: 'Sales', team: 'US', salary: 70 },
    ]);
    expect(keys()).toEqual(['[Eng]', '[Sales]', 'Cid', 'Fay', '[(Blank)]']);

    api.applyTransaction({
      add: [{ id: '7', name: 'Gus', dept: 'Sales', team: 'US', salary: 10 }],
      remove: [{ id: '3' } as Emp],
    });
    // Groups appear in the order of their first row, which for Sales is now Fay (after Eve)
    expect(keys()).toEqual(['[Eng]', '[(Blank)]', '[Sales]', 'Fay', 'Gus']);
    expect(api.getDisplayedRows()[2]!.data.salary).toBe(80);

    api.updateOptions({ rowData: data() });
    expect(keys()).toEqual(['[Eng]', '[Sales]', 'Cid', '[(Blank)]']);
  });

  it('moves an edited row to its new group and updates the group aggregates', () => {
    const { el, api, keys, domRowIds, cell, groupId } = setup({
      groupDefaultExpanded: -1,
      groupHideGroupedColumns: false,
      columnDefs: cols({ dept: { editable: true }, salary: { editable: true } }),
    });
    const sales = groupId('Sales');
    expect(cell(sales, 'salary')?.textContent).toContain('60');

    api.startEditingCell({ rowId: '2', colId: 'dept' });
    const input = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input.value = 'Sales';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(keys()).toEqual(['[Eng]', 'Ann', 'Dee', '[Sales]', 'Bob', 'Cid', '[(Blank)]', 'Eve']);
    expect(domRowIds()).toEqual(api.getDisplayedRows().map((n) => n.id));
    expect(cell(sales, 'salary')?.textContent).toContain('140');
    expect(cell(groupId('Eng'), 'salary')?.textContent).toContain('220');
    expect(api.getDisplayedRows().find((n) => n.id === sales)?.descendantCount).toBe(2);

    // A new value creates a new group; undo moves the row back
    api.startEditingCell({ rowId: '5', colId: 'dept' });
    const input2 = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input2.value = 'Ops';
    input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(keys()).toEqual(['[Eng]', 'Ann', 'Dee', '[Sales]', 'Bob', 'Cid', '[Ops]', 'Eve']);
    api.undoCellEditing();
    api.undoCellEditing();
    expect(keys()).toEqual(['[Eng]', 'Ann', 'Bob', 'Dee', '[Sales]', 'Cid', '[(Blank)]', 'Eve']);
    expect(domRowIds()).toEqual(api.getDisplayedRows().map((n) => n.id));

    // Editing an aggregated column patches the group row's aggregate in the DOM
    api.startEditingCell({ rowId: '1', colId: 'salary' });
    const input3 = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input3.value = '1000';
    input3.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(cell(groupId('Eng'), 'salary')?.textContent).toBe('1200');
  });

  it('auto-expands groups with matches while filtering and drops groups without', () => {
    const { api, keys } = setup();
    api.setColumnFilter('name', { filterType: 'text', operator: 'contains', value: 'e' });
    // Dee and Eve match (Eve case-insensitively)
    expect(keys()).toEqual(['[Eng]', 'Dee', '[(Blank)]', 'Eve']);
    expect(api.getFilteredRowCount()).toBe(2);
    api.clearAllFilters();
    api.setQuickFilter('emea');
    expect(keys()).toEqual(['[Sales]', 'Cid']);
    api.setQuickFilter('');
    expect(keys()).toEqual(['[Eng]', '[Sales]', '[(Blank)]']);
  });

  it('sorts groups among themselves and rows within their group', () => {
    const { api, keys } = setup({ groupDefaultExpanded: -1 });
    api.setSortModel([{ colId: 'salary', sort: 'desc' }]);
    // Groups by their sum (300, 60, 50), rows within each group by salary
    expect(keys()).toEqual(['[Eng]', 'Dee', 'Ann', 'Bob', '[Sales]', 'Cid', '[(Blank)]', 'Eve']);
    // The hierarchy column holds the group key, so sorting by it sorts the groups by key
    api.setSortModel([{ colId: AUTO, sort: 'desc' }]);
    expect(keys().filter((k) => k.startsWith('['))).toEqual(['[Sales]', '[Eng]', '[(Blank)]']);
    // Without the automatic column the first other column holds the key, and its sort also
    // orders the rows within each group
    api.updateOptions({ autoGroupColumn: false });
    api.setSortModel([{ colId: 'name', sort: 'desc' }]);
    expect(keys()).toEqual(['[Sales]', 'Cid', '[Eng]', 'Dee', 'Bob', 'Ann', '[(Blank)]', 'Eve']);
    // Sorting by the (hidden) grouped column orders the groups by its value
    api.setSortModel([{ colId: 'dept', sort: 'desc' }]);
    expect(keys().filter((k) => k.startsWith('['))).toEqual(['[Sales]', '[Eng]', '[(Blank)]']);
  });

  it('exports the data rows in group order to CSV, collapsed groups and grouped columns included', () => {
    const { api } = setup();
    expect(api.getDataAsCsv().split('\r\n')).toEqual([
      'Name,Department,Team,Salary',
      'Ann,Eng,Platform,100',
      'Bob,Eng,Web,80',
      'Dee,Eng,Platform,120',
      'Cid,Sales,EMEA,60',
      'Eve,,Ops,50',
    ]);
    api.setQuickFilter('platform');
    expect(api.getDataAsCsv({ skipHeader: true }).split('\r\n')).toEqual([
      'Ann,Eng,Platform,100',
      'Dee,Eng,Platform,120',
    ]);
  });

  it('can keep the grouped columns visible', () => {
    const { api, cell, headerIds, groupId } = setup({
      autoGroupColumn: false,
      groupHideGroupedColumns: false,
      columnDefs: [
        { field: 'dept', headerName: 'Department', rowGroup: true },
        { field: 'name', headerName: 'Name' },
        { field: 'salary', aggFunc: 'sum' },
      ],
    });
    expect(headerIds()).toEqual(['dept', 'name', 'salary']);
    const eng = groupId('Eng');
    // The hierarchy stays in the first column that is not grouped
    expect(cell(eng, 'name')?.classList.contains('st-tree-cell')).toBe(true);
    expect(cell(eng, 'dept')?.textContent).toBe('Eng');

    api.updateOptions({ groupHideGroupedColumns: true });
    expect(headerIds()).toEqual(['name', 'salary']);
    api.updateOptions({ groupHideGroupedColumns: false });
    expect(headerIds()).toEqual(['dept', 'name', 'salary']);
  });

  it('honours treeColumnId and shows the group key whatever that column formats', () => {
    const { api, cell, groupId } = setup({
      treeColumnId: 'salary',
      groupDefaultExpanded: -1,
      columnDefs: cols({
        salary: {
          // Group rows without an aggregate pass undefined; a group key must never get here
          valueFormatter: ({ value }) => {
            if (typeof value === 'string') throw new Error(`formatter got "${value}"`);
            return value == null ? '' : `$${(value as number).toFixed(2)}`;
          },
          aggFunc: undefined,
        },
      }),
    });
    const eng = groupId('Eng');
    expect(cell(eng, 'salary')?.classList.contains('st-tree-cell')).toBe(true);
    expect(cell(eng, 'salary')?.querySelector('.st-tree-content')?.textContent).toBe('Eng');
    expect(cell(eng, 'name')?.classList.contains('st-tree-cell')).toBe(false);
    expect(cell('1', 'salary')?.textContent).toBe('$100.00');

    // Changing treeColumnId at runtime moves the hierarchy
    api.updateOptions({ treeColumnId: 'team' });
    expect(cell(eng, 'team')?.classList.contains('st-tree-cell')).toBe(true);
    expect(cell(eng, 'team')?.querySelector('.st-tree-content')?.textContent).toBe('Eng');
    expect(cell(eng, 'salary')?.classList.contains('st-tree-cell')).toBe(false);
  });

  it('keeps grouped columns visible when every displayed column is grouped', () => {
    const { api, headerIds, cell, groupId } = setup({
      columnDefs: [
        { field: 'dept', headerName: 'Department', enableRowGroup: true },
        { field: 'team', headerName: 'Team', enableRowGroup: true },
      ],
    });
    api.setRowGroupColumns(['dept']);
    expect(headerIds()).toEqual([AUTO, 'team']);
    api.setRowGroupColumns(['dept', 'team']);
    expect(headerIds()).toEqual([AUTO, 'dept', 'team']);
    expect(cell(groupId('Eng'), AUTO)?.querySelector('.st-tree-content')?.textContent).toBe('Eng');
    api.setRowGroupColumns(['dept']);
    expect(headerIds()).toEqual([AUTO, 'team']);
    // Without the automatic column the first grouped column shows the hierarchy
    api.updateOptions({ autoGroupColumn: false });
    api.setRowGroupColumns(['dept', 'team']);
    expect(headerIds()).toEqual(['dept', 'team']);
    expect(cell(groupId('Eng'), 'dept')?.querySelector('.st-tree-content')?.textContent).toBe(
      'Eng',
    );
  });

  it('turns grouping on and off at runtime through columnDefs and the API', () => {
    const { api, keys, rows, headerIds, events } = setup({
      columnDefs: cols({ dept: { rowGroup: false } }),
    });
    expect(keys()).toEqual(['Ann', 'Bob', 'Cid', 'Dee', 'Eve']);
    expect(api.getRowGroupColumns()).toEqual([]);

    api.updateOptions({ columnDefs: cols() });
    expect(keys()).toEqual(['[Eng]', '[Sales]', '[(Blank)]']);
    expect(api.getRowGroupColumns()).toEqual(['dept']);

    api.setRowGroupColumns(['team', 'nope', 'team']);
    expect(api.getRowGroupColumns()).toEqual(['team']);
    expect(keys()).toEqual(['[Platform]', '[Web]', '[EMEA]', '[Ops]']);
    expect(headerIds()).toEqual([AUTO, 'name', 'dept', 'salary']);
    expect(api.getColumns().find((c) => c.colId === 'team')?.rowGroup).toBe(true);
    expect(api.getColumns().find((c) => c.colId === 'dept')?.rowGroup).toBe(false);

    // A framework re-passing equal definitions keeps the API grouping...
    api.updateOptions({ columnDefs: cols() });
    expect(api.getRowGroupColumns()).toEqual(['team']);
    // ...while definitions that change their grouping win
    api.updateOptions({ columnDefs: cols({ dept: { rowGroup: false } }) });
    expect(api.getRowGroupColumns()).toEqual([]);

    api.setRowGroupColumns(['dept']);
    api.expandAllTreeNodes();
    expect(rows()).toHaveLength(8);
    api.setRowGroupColumns([]);
    expect(keys()).toEqual(['Ann', 'Bob', 'Cid', 'Dee', 'Eve']);
    expect(rows().every((n) => n.isGroupRow === undefined && n.treeLevel === undefined)).toBe(true);
    expect(headerIds()).toEqual(['name', 'dept', 'team', 'salary']);
    // Expansion state belongs to a grouping; another grouping starts collapsed again
    api.setRowGroupColumns(['dept']);
    expect(keys()).toEqual(['[Eng]', '[Sales]', '[(Blank)]']);
    expect(events.length).toBeGreaterThan(0);
  });

  it('saves the grouping in the grid state and restores it', () => {
    const states: GridState[] = [];
    const { api, keys } = setup({ onStateChanged: (e) => states.push(e.state) });
    const initial = api.getState();
    expect(initial.rowGroupColumns).toEqual(['dept']);
    // Hidden by grouping is not hidden in the column state
    expect(initial.columns.find((c) => c.colId === 'dept')?.hide).toBe(false);

    api.setRowGroupColumns(['team']);
    expect(states.at(-1)?.rowGroupColumns).toEqual(['team']);
    const saved = api.getState();

    api.applyState({ rowGroupColumns: [] });
    expect(keys()).toEqual(['Ann', 'Bob', 'Cid', 'Dee', 'Eve']);
    // State without the field leaves grouping alone
    api.applyState({ sortModel: [] });
    expect(api.getRowGroupColumns()).toEqual([]);
    api.applyState(saved);
    expect(api.getRowGroupColumns()).toEqual(['team']);

    api.resetState();
    expect(api.getRowGroupColumns()).toEqual(['dept']);

    const restored = setup({ initialState: { rowGroupColumns: ['team', 'dept'] } });
    expect(restored.api.getRowGroupColumns()).toEqual(['team', 'dept']);
    expect(restored.keys()).toEqual(['[Platform]', '[Web]', '[EMEA]', '[Ops]']);
  });

  it('ignores grouping with tree data, warning once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, rows, headerIds } = setup({
      treeData: true,
      getDataPath: (d) => [d.team, d.id],
    });
    expect(rows().map((n) => n.treeGroupKey)).toEqual(['Platform', 'Web', 'EMEA', 'Ops']);
    // Grouped columns are not hidden either
    expect(headerIds()).toEqual(['name', 'dept', 'team', 'salary']);
    api.setRowGroupColumns(['team']);
    api.setQuickFilter('x');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('treeData');

    // Turning tree data off applies the grouping
    api.setQuickFilter('');
    api.updateOptions({ treeData: false });
    expect(rows().map((n) => n.treeGroupKey)).toEqual(['Platform', 'Web', 'EMEA', 'Ops']);
    expect(headerIds()).toEqual([AUTO, 'name', 'dept', 'salary']);
    expect(api.getRowGroupColumns()).toEqual(['team']);
  });

  it('ignores grouping with the server-side row model, warning once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, headerIds } = setup({
      rowModelType: 'serverSide',
      serverSideDatasource: {
        getRows: async () => ({ rows: data(), totalRows: 5 }),
      },
    });
    expect(headerIds()).toEqual(['name', 'dept', 'team', 'salary']);
    api.setRowGroupColumns(['team']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('serverSide');
  });

  it('offers Group by / Ungroup in the column menu for enableRowGroup columns', () => {
    const { el, api, keys } = setup({
      columnDefs: cols({
        dept: { rowGroup: false, enableRowGroup: true },
        team: { enableRowGroup: true },
      }),
    });
    const menuItems = (colId: string) => {
      el.querySelector<HTMLElement>(
        `.st-header-cell[data-st-col-id="${colId}"] .st-menu-btn`,
      )!.click();
      return [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
    };
    const click = (colId: string, label: string) => {
      const item = menuItems(colId).find((b) => b.textContent === label);
      expect(item, label).toBeTruthy();
      item!.click();
    };

    // Columns without enableRowGroup get no grouping items while nothing is grouped
    expect(menuItems('name').some((b) => /group/i.test(b.textContent ?? ''))).toBe(false);
    click('dept', 'Group by Department');
    expect(keys()).toEqual(['[Eng]', '[Sales]', '[(Blank)]']);
    click('team', 'Group by Team');
    expect(api.getRowGroupColumns()).toEqual(['dept', 'team']);
    // Both grouped columns are hidden now, so any column menu can ungroup them
    const labels = menuItems('name').map((b) => b.textContent);
    expect(labels).toContain('Ungroup Department');
    expect(labels).toContain('Ungroup Team');
    click('name', 'Ungroup Department');
    expect(api.getRowGroupColumns()).toEqual(['team']);
    click('salary', 'Ungroup Team');
    expect(keys()).toEqual(['Ann', 'Bob', 'Cid', 'Dee', 'Eve']);

    // Not offered with tree data
    api.updateOptions({ treeData: true, getDataPath: (d) => [d.id] });
    expect(menuItems('dept').some((b) => /group/i.test(b.textContent ?? ''))).toBe(false);
  });

  it('disables the column chooser entry of a column hidden by grouping', () => {
    const { el } = setup({ columnChooser: true });
    el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!.click();
    const labels = [...el.querySelectorAll<HTMLLabelElement>('.st-popover .st-set-option')];
    const dept = labels.find((l) => l.textContent === 'Department')!;
    const cb = dept.querySelector<HTMLInputElement>('input')!;
    expect(cb.checked).toBe(false);
    expect(cb.disabled).toBe(true);
    expect(labels.find((l) => l.textContent === 'Team')!.querySelector('input')!.disabled).toBe(
      false,
    );
  });

  it('never selects group rows', () => {
    const { api, groupId } = setup({ rowSelection: { mode: 'multiple', checkboxes: true } });
    api.selectRow(groupId('Eng'));
    expect(api.getSelectedRows()).toEqual([]);
    api.selectAll();
    expect(
      api
        .getSelectedRows()
        .map((r) => r.id)
        .sort(),
    ).toEqual(['1', '2', '3', '4', '5']);
  });

  it('group rows get no detail toggle and no row action buttons', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const api = createGrid<Record<string, unknown>>(el, {
      rowData: [
        { id: '1', dept: 'A', name: 'x' },
        { id: '2', dept: 'A', name: 'y' },
      ],
      columnDefs: [
        { field: 'dept', rowGroup: true },
        { field: 'name' },
        actionsColumn({
          actions: [{ id: 'del', icon: 'delete', label: 'Delete', onClick: () => {} }],
        }),
      ],
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      groupDefaultExpanded: -1,
    });
    const groupRow = api.getDisplayedRows().find((n) => n.isGroupRow)!;
    api.setRowExpanded(groupRow.id, true);
    expect(api.getExpandedRowIds()).toEqual([]);
    const groupCells = [...el.querySelectorAll(`.st-row[data-st-row-id="${groupRow.id}"]`)];
    expect(groupCells.some((r) => r.querySelector('.st-detail-toggle-btn'))).toBe(false);
    expect(groupCells.some((r) => r.querySelector('.st-actions-cell button'))).toBe(false);
    const leaf = el.querySelector('.st-row[data-st-row-id="1"] .st-actions-cell button');
    expect(leaf).toBeTruthy();
    api.destroy();
    el.remove();
  });
});
