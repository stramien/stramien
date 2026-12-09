import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTION_EFFECT } from '../src/core/st-grid.js';
import { OPTION_HINTS, resetOptionWarnings } from '../src/core/validate-options.js';
import type { ColDef, GridApi, GridOptions } from '../src/index.js';
import { createGrid } from '../src/index.js';

// Development-time warnings for options TypeScript would reject: names from other grids, typos and
// wrong values from plain JavaScript, JSON configs or `as any` ports. Each warns once and
// names the Stramien replacement; nothing is changed.

interface Row {
  name: string;
  age: number;
  joined: string;
  team: string;
}

const rows: Row[] = [
  { name: 'Ann', age: 31, joined: '2024-01-02', team: 'Red' },
  { name: 'Bob', age: 42, joined: '2023-05-06', team: 'Blue' },
];

const columnDefs: ColDef<Row>[] = [
  { field: 'name', filter: 'text', pinned: 'left' },
  { field: 'age', filter: 'number', type: 'wide' },
  { field: 'joined', filter: { type: 'date' }, pinned: null },
  { field: 'team', filter: 'set', pinned: 'right', type: ['wide'] },
];

let hosts: HTMLElement[] = [];
let apis: GridApi<Row>[] = [];
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetOptionWarnings();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  for (const api of apis) api.destroy();
  apis = [];
  for (const h of hosts) h.remove();
  hosts = [];
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function grid(options: Partial<GridOptions<Row>> | Record<string, unknown>): GridApi<Row> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows,
    columnDefs,
    columnTypes: { wide: { width: 200 } },
    ...options,
  } as GridOptions<Row>);
  apis.push(api);
  return api;
}

const messages = (): string[] => warn.mock.calls.map((c: unknown[]) => String(c[0]));

/** The warnings that contain all of `parts`. */
const warningsWith = (...parts: string[]) =>
  messages().filter((m) => parts.every((p) => m.includes(p)));

describe('option validation: bad values warn once and name the replacement', () => {
  it("rowSelection { mode: 'multiRow' } (another grid's name) names 'multiple'", () => {
    grid({ rowSelection: { mode: 'multiRow', checkboxes: true } });
    expect(warningsWith('rowSelection.mode "multiRow"', "mode: 'multiple'")).toHaveLength(1);
  });

  it("rowSelection 'singleRow' as a string names 'single'", () => {
    grid({ rowSelection: 'singleRow' });
    expect(warningsWith('rowSelection "singleRow"', "rowSelection: 'single'")).toHaveLength(1);
  });

  it("pinned: true names 'left'", () => {
    grid({ columnDefs: [{ field: 'name', pinned: true }] });
    expect(warningsWith('pinned: true', 'column "name"', "pinned: 'left'")).toHaveLength(1);
  });

  it('pinned values other than left, right and null warn', () => {
    grid({ columnDefs: [{ field: 'name', pinned: 'start' }] });
    expect(warningsWith('pinned "start"', "'left', 'right' or null")).toHaveLength(1);
  });

  it("filter: 'agTextColumnFilter' names 'text'", () => {
    grid({ columnDefs: [{ field: 'name', filter: 'agTextColumnFilter' }] });
    expect(warningsWith('filter "agTextColumnFilter"', "filter: 'text'")).toHaveLength(1);
  });

  it('an unknown filter type, also inside { type }, warns', () => {
    grid({ columnDefs: [{ field: 'name', filter: { type: 'agSetColumnFilter' } }] });
    expect(warningsWith('filter "agSetColumnFilter"', "filter: 'set'")).toHaveLength(1);
    grid({ columnDefs: [{ field: 'age', filter: 'numbers' }] });
    expect(warningsWith('filter "numbers"', 'not a filter type')).toHaveLength(1);
  });

  it("type: 'numericColumn' (another grid's) names dataType: 'number'", () => {
    grid({ columnDefs: [{ field: 'age', type: 'numericColumn' }] });
    expect(warningsWith('"numericColumn"', "dataType: 'number'")).toHaveLength(1);
  });

  it('an unknown column type warns; a built-in name points at createBuiltInColumnTypes', () => {
    grid({ columnDefs: [{ field: 'age', type: 'wdie' }] });
    expect(warningsWith('Unknown column type "wdie"', 'columnTypes')).toHaveLength(1);
    grid({ columnTypes: undefined, columnDefs: [{ field: 'age', type: 'currency' }] });
    expect(warningsWith('"currency"', 'createBuiltInColumnTypes()')).toHaveLength(1);
  });

  it('checks column types inside column groups, defaultColDef and columnTypes presets', () => {
    grid({
      defaultColDef: { pinned: true },
      columnTypes: { wide: { width: 200, type: 'missing' } },
      columnDefs: [{ headerName: 'G', children: [{ field: 'age', type: 'nope' }] }],
    });
    expect(warningsWith('pinned: true', 'defaultColDef')).toHaveLength(1);
    expect(warningsWith('"missing"', 'column type "wide"')).toHaveLength(1);
    expect(warningsWith('"nope"', 'column "age"')).toHaveLength(1);
  });

  it("sort 'DESC' names 'desc'", () => {
    const api = grid({});
    api.setSortModel([{ colId: 'name', sort: 'DESC' as 'desc' }]);
    expect(warningsWith('setSortModel', 'sort "DESC"', "use 'desc'")).toHaveLength(1);
  });

  it('a bad sort in initialSortModel warns', () => {
    grid({ initialSortModel: [{ colId: 'name', sort: 'up' }] });
    expect(warningsWith('initialSortModel', 'sort "up"', "'asc' or 'desc'")).toHaveLength(1);
  });

  it('a filter model with type and filter keys names operator and value', () => {
    const api = grid({});
    api.setFilterModel({ name: { filterType: 'text', type: 'contains', filter: 'A' } as never });
    expect(
      warningsWith('setFilterModel', 'column "name"', 'does not read', 'operator', 'value'),
    ).toHaveLength(1);
    api.setColumnFilter('age', { filterType: 'number', type: 'equals', filter: 31 } as never);
    expect(warningsWith('setColumnFilter', 'column "age"', 'does not read')).toHaveLength(1);
    grid({
      initialFilterModel: { team: { filterType: 'text', type: 'equals', filter: 'Red' } as never },
    });
    expect(warningsWith('initialFilterModel', 'column "team"', 'does not read')).toHaveLength(1);
    // Warns only: the model is kept as given
    expect(api.getFilterModel().name).toEqual({
      filterType: 'text',
      type: 'contains',
      filter: 'A',
    });
  });

  it('a filter model without a known filterType or an operator warns', () => {
    const api = grid({});
    api.setFilterModel({ name: { operator: 'contains', value: 'A' } as never });
    expect(warningsWith('setFilterModel', 'column "name"', 'filterType', "'text'")).toHaveLength(1);
    api.setFilterModel({ age: { filterType: 'number', value: 3 } as never });
    expect(warningsWith('setFilterModel', 'column "age"', 'no operator')).toHaveLength(1);
  });

  it('a combined filter model names join and condition2', () => {
    const api = grid({});
    api.setFilterModel({
      name: {
        filterType: 'text',
        operator: 'OR',
        conditions: [
          { filterType: 'text', type: 'contains', filter: 'A' },
          { filterType: 'text', type: 'contains', filter: 'B' },
        ],
      } as never,
    });
    expect(warningsWith('column "name"', 'combined model', 'condition2')).toHaveLength(1);
  });

  it('unknown colIds in the sort and filter model warn', () => {
    const api = grid({});
    api.setSortModel([{ colId: 'nope', sort: 'asc' }]);
    expect(warningsWith('setSortModel', 'no column has the id "nope"')).toHaveLength(1);
    api.setFilterModel({ missing: { filterType: 'text', operator: 'contains', value: 'a' } });
    expect(warningsWith('setFilterModel', 'no column has the id "missing"')).toHaveLength(1);
  });

  it('unknown colIds in applyState and initialState warn', () => {
    const api = grid({
      initialState: { sortModel: [{ colId: 'gone', sort: 'asc' }] } as never,
    });
    expect(warningsWith('initialState', '"gone"')).toHaveLength(1);
    api.applyState({
      columns: [{ colId: 'old', pinned: null, hide: false }],
      filterModel: { lost: { filterType: 'set', values: ['x'] } },
    });
    expect(warningsWith('applyState', '"old"')).toHaveLength(1);
    expect(warningsWith('applyState', '"lost"')).toHaveLength(1);
  });

  it('unknown option keys warn with the Stramien name for options of other grids', () => {
    grid({ domLayout: 'autoHeight', autoGroupColumnDef: { headerName: 'G' } });
    expect(warningsWith('"domLayout"', "heightMode: 'content'")).toHaveLength(1);
    expect(warningsWith('"autoGroupColumnDef"', 'autoGroupColumn')).toHaveLength(1);
  });

  it('a misspelled option suggests the right one; suppress* options get a general hint', () => {
    grid({ paginationPagesize: 10, suppressCellFocus: true });
    expect(warningsWith('"paginationPagesize"', 'Did you mean "paginationPageSize"')).toHaveLength(
      1,
    );
    expect(warningsWith('"suppressCellFocus"', 'no suppress* grid options')).toHaveLength(1);
  });

  it('updateOptions and setColumnDefs are checked too', () => {
    const api = grid({});
    api.updateOptions({ enableRangeSelection: true } as never);
    expect(warningsWith('"enableRangeSelection"', 'cellSelection')).toHaveLength(1);
    api.updateOptions({ rowSelection: { mode: 'multiRow' } } as never);
    expect(warningsWith('rowSelection.mode "multiRow"')).toHaveLength(1);
    api.setColumnDefs([{ field: 'name', filter: 'agDateColumnFilter' as never }]);
    expect(warningsWith('filter "agDateColumnFilter"', "filter: 'date'")).toHaveLength(1);
    // columnTypes that drop a type the columns use
    api.setColumnDefs(columnDefs);
    api.updateOptions({ columnTypes: {} });
    expect(warningsWith('Unknown column type "wide"', 'column "age"')).toHaveLength(1);
  });

  it('the same problem warns once, also through another entry point or grid', () => {
    const bad = { field: 'name', pinned: true } as never;
    const api = grid({ columnDefs: [bad] });
    api.setColumnDefs([bad]);
    api.updateOptions({ columnDefs: [bad] });
    grid({ columnDefs: [bad] });
    expect(warningsWith('pinned: true')).toHaveLength(1);
    api.setSortModel([{ colId: 'nope', sort: 'asc' }]);
    api.setSortModel([]);
    api.setSortModel([{ colId: 'nope', sort: 'asc' }]);
    expect(warningsWith('"nope"')).toHaveLength(1);
  });

  it('warns only: the options are used as given', () => {
    const api = grid({ columnDefs: [{ field: 'name', pinned: true }] });
    expect(api.getColumns()[0]?.pinned).toBe(true);
    api.setSortModel([{ colId: 'nope', sort: 'asc' }]);
    expect(api.getSortModel()).toEqual([{ colId: 'nope', sort: 'asc' }]);
  });
});

describe('option validation: correct configs are quiet', () => {
  it('every option key, with correct values, warns nothing', () => {
    // Every key the grid knows, undefined unless set below
    const every: Record<string, unknown> = {};
    for (const key of Object.keys(OPTION_EFFECT)) every[key] = undefined;
    const api = grid({
      ...every,
      rowData: rows,
      columnDefs: [
        ...columnDefs,
        { headerName: 'Group', children: [{ colId: 'extra', valueGetter: () => 1 }] },
      ],
      defaultColDef: { sortable: true, filter: true, pinned: null },
      columnTypes: { wide: { width: 200, filter: 'text' }, wider: { type: 'wide' } },
      rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
      initialSortModel: [{ colId: 'age', sort: 'desc' }],
      initialFilterModel: { name: { filterType: 'text', operator: 'contains', value: 'a' } },
    });
    api.setSortModel([
      { colId: 'name', sort: 'asc' },
      { colId: 'age', sort: 'desc' },
    ]);
    api.setFilterModel({ team: { filterType: 'set', values: ['Red'] } });
    api.applyState(api.getState());
    api.updateOptions({ rowSelection: 'single', columnTypes: { wide: { width: 220 } } });
    api.updateOptions({ rowSelection: false, density: 'compact', pinnedBottomSummary: undefined });
    api.setColumnDefs(columnDefs);
    expect(messages()).toEqual([]);
  });

  it('string and false rowSelection, boolean filters and missing columns stay quiet', () => {
    const api = grid({ rowSelection: 'multiple', columnDefs: [{ field: 'name', filter: false }] });
    api.updateOptions({ rowSelection: undefined });
    expect(messages()).toEqual([]);
  });

  it('does not check colIds while the grid has no columns yet (inferred from empty data)', () => {
    grid({
      rowData: [],
      columnDefs: undefined,
      columnTypes: undefined,
      initialSortModel: [{ colId: 'name', sort: 'asc' }],
    });
    expect(messages()).toEqual([]);
  });

  it('accepts the ids of the selection, row number and auto group columns', () => {
    const api = grid({
      rowSelection: { mode: 'multiple', checkboxes: true },
      rowNumbers: true,
      columnDefs: [...columnDefs, { field: 'team', colId: 'teamGroup', rowGroup: true }],
    });
    const ids = api.getColumns().map((c) => c.colId);
    api.setSortModel(ids.map((colId) => ({ colId, sort: 'asc' as const })));
    expect(messages()).toEqual([]);
  });

  it('row grouping: sorting the group column and restoring the state stays quiet', () => {
    const api = grid({
      columnDefs: [...columnDefs, { field: 'team', colId: 'teamGroup', rowGroup: true }],
    });
    api.setSortModel([{ colId: '__st_auto_group__', sort: 'desc' }]);
    api.toggleColumnSort('age', true);
    api.applyState(api.getState());
    expect(api.getSortModel().length).toBeGreaterThan(0);
    expect(messages()).toEqual([]);
  });

  it('row grouping: a saved group column width stays quiet where that column is absent', () => {
    const grouped = grid({
      columnDefs: [...columnDefs, { field: 'team', colId: 'teamGroup', rowGroup: true }],
    });
    grouped.setColumnWidth('__st_auto_group__', 300, true);
    const columns = grouped.getState().columns.filter((c) => c.colId !== 'teamGroup');
    expect(columns.some((c) => c.colId === '__st_auto_group__')).toBe(true);
    grid({ autoGroupColumn: false, initialState: { columns } });
    grid({}).applyState({ columns });
    expect(messages()).toEqual([]);
  });

  it('tree data: sorting, filtering and restoring the state stays quiet', () => {
    const api = grid({
      treeData: true,
      getDataPath: (r: Row) => [r.team, r.name],
      initialSortModel: [{ colId: 'name', sort: 'asc' }],
    });
    api.setFilterModel({ name: { filterType: 'text', operator: 'contains', value: 'a' } });
    api.applyState(api.getState());
    expect(messages()).toEqual([]);
  });

  it('pivot mode: sort ids of generated pivot columns are not checked', () => {
    const api = grid({
      pivotMode: true,
      columnDefs: [
        { field: 'team', rowGroup: true },
        { field: 'joined', pivot: true },
        { field: 'age', aggFunc: 'sum' },
      ],
    });
    const pivotId = api.getPivotResultColumns()[0]?.colId;
    expect(pivotId).toBeDefined();
    api.setSortModel([{ colId: pivotId as string, sort: 'asc' }]);
    api.applyState(api.getState());
    expect(messages()).toEqual([]);
  });

  it('every hint that says "use <option>" names a real grid option', () => {
    const known = new Set(Object.keys(OPTION_EFFECT));
    for (const [agName, hint] of Object.entries(OPTION_HINTS)) {
      expect(known.has(agName), agName).toBe(false);
      for (const m of hint.matchAll(/\buse ([a-zA-Z]+)/g)) {
        expect(known.has(m[1] as string), `${agName}: ${m[1]}`).toBe(true);
      }
    }
  });
});

describe('option validation in production', () => {
  it('warns nothing when NODE_ENV is production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const api = grid({
      domLayout: 'autoHeight',
      rowSelection: { mode: 'multiRow' },
      columnDefs: [{ field: 'name', pinned: true, filter: 'agTextColumnFilter', type: 'x' }],
    });
    api.setSortModel([{ colId: 'nope', sort: 'DESC' as 'desc' }]);
    api.setFilterModel({ missing: { filterType: 'set', values: [] } });
    api.updateOptions({ suppressCellFocus: true } as never);
    expect(messages()).toEqual([]);
  });
});
