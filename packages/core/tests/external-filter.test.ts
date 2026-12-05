import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; team: string; age: number };

const ROWS: Row[] = [
  { id: 1, team: 'Red', age: 20 },
  { id: 2, team: 'Red', age: 40 },
  { id: 3, team: 'Blue', age: 35 },
  { id: 4, team: 'Blue', age: 18 },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(minAge: { value: number | null }, options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: ROWS,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'team' }, { field: 'age' }],
    isExternalFilterPresent: () => minAge.value !== null,
    doesExternalFilterPass: (node) => node.data.age >= (minAge.value ?? 0),
    ...options,
  });
  return api;
}

const ids = (api: GridApi<Row>) => api.getDisplayedRows().map((n) => n.id);

describe('external filter', () => {
  it('leaves out rows that fail it, while it is present', () => {
    const minAge = { value: 30 as number | null };
    const api = setup(minAge);
    expect(ids(api)).toEqual(['2', '3']);
    expect(api.doesRowPassExternalFilter(api.getRowNode('1')!)).toBe(false);

    minAge.value = null;
    // Nothing changes until the app says so
    expect(ids(api)).toEqual(['2', '3']);
    api.onFilterChanged();
    expect(ids(api)).toEqual(['1', '2', '3', '4']);
    expect(api.doesRowPassExternalFilter(api.getRowNode('1')!)).toBe(true);
  });

  it('fires filterChanged and combines with column filters and the search', () => {
    const minAge = { value: 19 as number | null };
    const changed = vi.fn();
    const api = setup(minAge, { onFilterChanged: changed });
    api.setColumnFilter('team', { filterType: 'text', operator: 'equals', value: 'Blue' });
    expect(ids(api)).toEqual(['3']);
    minAge.value = 0;
    api.onFilterChanged();
    expect(ids(api)).toEqual(['3', '4']);
    expect(changed).toHaveBeenCalledTimes(2);
    api.setQuickFilter('18');
    expect(ids(api)).toEqual(['4']);
  });

  it('filters again when updateOptions passes new filter functions (framework props)', () => {
    const changed = vi.fn();
    const api = setup({ value: null }, { onFilterChanged: changed });
    expect(ids(api)).toEqual(['1', '2', '3', '4']);
    // A prop that closes over new state
    api.updateOptions({
      isExternalFilterPresent: () => true,
      doesExternalFilterPass: (node) => node.data.team === 'Blue',
    });
    expect(ids(api)).toEqual(['3', '4']);
    // Turned off again: the rows come back
    api.updateOptions({ isExternalFilterPresent: () => false });
    expect(ids(api)).toEqual(['1', '2', '3', '4']);
    // Prop changes do not fire filterChanged (no loops through state set in its handler)
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps collapsed groups and an open editor when equivalent new functions arrive', () => {
    const minAge = { value: 19 as number | null };
    const api = setup(minAge, {
      columnDefs: [
        { field: 'team', rowGroup: true },
        { field: 'age', editable: true },
      ],
      groupDefaultExpanded: -1,
    });
    const shown = () => api.getDisplayedRows().map((n) => n.treeGroupKey ?? n.id);
    expect(shown()).toEqual(['Red', '1', '2', 'Blue', '3']);
    const blue = api.getDisplayedRows().find((n) => n.treeGroupKey === 'Blue')!;
    api.setTreeNodeExpanded(blue.id, false);
    expect(shown()).toEqual(['Red', '1', '2', 'Blue']);
    api.startEditingCell({ rowId: '2', colId: 'age' });
    expect(document.querySelector('.st-cell-editor-input')).not.toBeNull();
    // An inline React prop: same filter, new functions on every render
    api.updateOptions({
      isExternalFilterPresent: () => minAge.value !== null,
      doesExternalFilterPass: (node) => node.data.age >= (minAge.value ?? 0),
    });
    expect(shown()).toEqual(['Red', '1', '2', 'Blue']);
    expect(document.querySelector('.st-cell-editor-input')).not.toBeNull();
  });

  it('is not applied to server-side rows', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Row>(el, {
      rowModelType: 'serverSide',
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'team' }, { field: 'age' }],
      isExternalFilterPresent: () => true,
      doesExternalFilterPass: () => false,
      serverSideDatasource: { getRows: async () => ({ rows: ROWS, totalRows: ROWS.length }) },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(ids(api)).toEqual(['1', '2', '3', '4']);
    expect(api.doesRowPassExternalFilter(api.getRowNode('1')!)).toBe(true);
  });

  it('prunes groups whose rows all fail it', () => {
    const minAge = { value: 36 as number | null };
    const api = setup(minAge, {
      columnDefs: [{ field: 'team', rowGroup: true }, { field: 'age' }],
      groupDefaultExpanded: -1,
    });
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey ?? n.id)).toEqual(['Red', '2']);
  });
});
