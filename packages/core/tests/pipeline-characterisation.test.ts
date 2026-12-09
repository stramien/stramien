import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridApi, GridEventMap } from '../src/index.js';
import { mountGrid } from './helpers.js';

// G15a (C78): the grid recomputes its rows through two paths. A full recompute
// (recomputeAndRender: sort, filter, columns, state, options) and a data recompute
// (recomputeDataOnly: transactions, setRowData, edits, paste, fill). They differ on purpose
// in several ways; these tests pin each difference through what a user of the grid sees
// (events and their order, row elements, the cell range, find counts, the page), never
// through internal calls, so the two paths can be merged without changing behaviour.

afterEach(() => {
  vi.useRealTimers();
});

/** Records the names of the events in `names`, in the order the grid fires them. */
function recordEvents<T>(api: GridApi<T>, names: readonly (keyof GridEventMap<T>)[]) {
  const log: string[] = [];
  for (const name of names) api.on(name, () => log.push(name));
  return log;
}

const PIPELINE_EVENTS = ['cellSelectionChanged', 'selectionChanged', 'modelUpdated'] as const;

/** The element of a body row in the center zone. */
const rowEl = (el: HTMLElement, id: string) =>
  el.querySelector<HTMLElement>(`.st-body-center .st-row[data-st-row-id="${id}"]`);

/** Every body row element, in every zone. */
const allRowEls = (el: HTMLElement) => new Set(el.querySelectorAll('.st-body-viewport .st-row'));

describe('(a) a data recompute hands over to a full recompute', () => {
  type Flex = Record<string, unknown> & { id: number };

  it('when a transaction brings new inferred columns: the cell range is cleared and every row renders again', () => {
    const { api, el } = mountGrid<Flex>({
      rowData: [
        { id: 1, a: 'x' },
        { id: 2, a: 'y' },
      ],
      getRowId: ({ data }) => String(data.id),
      cellSelection: true,
    });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'a', endColId: 'a' });
    expect(api.getCellRange()).not.toBeNull();
    const before = rowEl(el, '1');
    expect(before).not.toBeNull();
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.applyTransaction({ update: [{ id: 1, a: 'x', b: 'new' }] });

    expect(api.getColumns().map((c) => c.colId)).toContain('b');
    expect(api.getCellRange()).toBeNull();
    expect(rowEl(el, '1')).not.toBe(before);
    expect(log).toEqual(['cellSelectionChanged', 'modelUpdated']);
  });

  it('when a transaction keeps the inferred columns: the cell range and the row elements stay', () => {
    const { api, el } = mountGrid<Flex>({
      rowData: [
        { id: 1, a: 'x' },
        { id: 2, a: 'y' },
      ],
      getRowId: ({ data }) => String(data.id),
      cellSelection: true,
    });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'a', endColId: 'a' });
    const before = rowEl(el, '1');
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.applyTransaction({ update: [{ id: 1, a: 'changed' }] });

    expect(api.getCellRange()).toEqual({ startRowIndex: 0, endRowIndex: 1, colIds: ['a'] });
    expect(rowEl(el, '1')).toBe(before);
    expect(log).toEqual(['modelUpdated']);
  });

  it('when a restored page waits for rows: the first rows of a transaction land on that page', () => {
    type Row = { id: number; name: string };
    const { api } = mountGrid<Row>({
      rowData: [],
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
      pagination: true,
      paginationPageSize: 5,
      initialState: { pagination: { currentPage: 2, pageSize: 5 } },
    });
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.applyTransaction({
      add: Array.from({ length: 30 }, (_, id) => ({ id, name: `n${id}` })),
    });

    expect(api.getPaginationState()).toMatchObject({ currentPage: 2, totalPages: 6 });
    expect(log).toEqual(['modelUpdated']);
  });
});

describe('(b) a full recompute applies the waiting page and starts refresh timers', () => {
  type Row = { id: number; name: string; n: number };
  const rows = (count: number): Row[] =>
    Array.from({ length: count }, (_, id) => ({ id, name: `n${id}`, n: id }));

  it('applyState lands on the restored page of the newly filtered rows', () => {
    const { api } = mountGrid<Row>({
      rowData: rows(100),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }, { field: 'n', filter: 'number' }],
      pagination: true,
      paginationPageSize: 10,
    });

    api.applyState({
      filterModel: { n: { filterType: 'number', operator: 'lessThan', value: 50 } },
      pagination: { currentPage: 3, pageSize: 10 },
    });

    expect(api.getPaginationState()).toMatchObject({ currentPage: 3, totalPages: 5 });
  });

  it('columns that arrive with refreshInterval through setColumnDefs start ticking', () => {
    vi.useFakeTimers();
    let label = 'a';
    const { api, el } = mountGrid<Row>({
      rowData: rows(2),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
    });
    api.setColumnDefs([
      { field: 'name', refreshInterval: 1000, valueFormatter: ({ value }) => `${label}${value}` },
    ]);
    const cell = () =>
      el.querySelector<HTMLElement>('.st-row[data-st-row-id="0"] [data-st-col-id="name"]')!;
    expect(cell().textContent).toBe('an0');

    label = 'b';
    vi.advanceTimersByTime(1000);

    expect(cell().textContent).toBe('bn0');
  });

  it('inferred columns that arrive with the first rows of a transaction start ticking', () => {
    vi.useFakeTimers();
    let label = 'a';
    const { api, el } = mountGrid<Record<string, unknown>>({
      rowData: [],
      getRowId: ({ data }) => String(data.id),
      defaultColDef: { refreshInterval: 1000, valueFormatter: ({ value }) => `${label}${value}` },
    });

    api.applyTransaction({ add: [{ id: 1, name: 'x' }] });
    const cell = () =>
      el.querySelector<HTMLElement>('.st-row[data-st-row-id="1"] [data-st-col-id="name"]')!;
    expect(cell().textContent).toBe('ax');

    label = 'b';
    vi.advanceTimersByTime(1000);

    expect(cell().textContent).toBe('bx');
  });
});

describe('(c) the cell range', () => {
  type Row = { id: number; name: string; n: number };
  const options = () => ({
    rowData: Array.from({ length: 6 }, (_, id) => ({ id, name: `n${id}`, n: id })),
    getRowId: ({ data }: { data: Row }) => String(data.id),
    columnDefs: [
      { field: 'name' as const, filter: 'text' as const },
      { field: 'n' as const, sortable: true },
    ],
    cellSelection: true,
  });
  const range = { startRowIndex: 1, endRowIndex: 2, startColId: 'name', endColId: 'n' };

  it('a sort clears it, before the model update', () => {
    const { api } = mountGrid<Row>(options());
    api.setCellRange(range);
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.setSortModel([{ colId: 'n', sort: 'desc' }]);

    expect(api.getCellRange()).toBeNull();
    expect(log).toEqual(['cellSelectionChanged', 'modelUpdated']);
  });

  it('a filter clears it, before the model update', () => {
    const { api } = mountGrid<Row>(options());
    api.setCellRange(range);
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.setQuickFilter('n');

    expect(api.getCellRange()).toBeNull();
    expect(log).toEqual(['cellSelectionChanged', 'modelUpdated']);
  });

  it('a transaction and setRowData keep it', () => {
    const { api } = mountGrid<Row>(options());
    api.setCellRange(range);
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.applyTransaction({ update: [{ id: 1, name: 'changed', n: 1 }] });
    api.setRowData(options().rowData.map((r) => ({ ...r, n: r.n + 100 })));

    expect(api.getCellRange()).toEqual({ startRowIndex: 1, endRowIndex: 2, colIds: ['name', 'n'] });
    expect(log).toEqual(['modelUpdated', 'modelUpdated']);
  });

  it('a transaction that adds a pivot key clears it, before the model update', () => {
    type Sale = { id: number; region: string; year: string; sales: number };
    const { api } = mountGrid<Sale>({
      rowData: [
        { id: 1, region: 'North', year: '2020', sales: 1 },
        { id: 2, region: 'South', year: '2020', sales: 2 },
        { id: 3, region: 'East', year: '2020', sales: 3 },
      ],
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'year', pivot: true },
        { field: 'sales', aggFunc: 'sum' },
      ],
      pivotMode: true,
      cellSelection: true,
    });
    const result = api.getPivotResultColumns().find((c) => c.pivotRole === 'result')!;
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 1,
      startColId: result.colId,
      endColId: result.colId,
    });
    expect(api.getCellRange()).not.toBeNull();
    const log = recordEvents(api, PIPELINE_EVENTS);

    api.applyTransaction({ add: [{ id: 4, region: 'North', year: '2021', sales: 4 }] });

    expect(api.getCellRange()).toBeNull();
    expect(log).toEqual(['cellSelectionChanged', 'modelUpdated']);
  });
});

describe('(d) find counts', () => {
  type Row = { id: number; name: string; n: number };

  function setup() {
    const fmt = { prefix: 'a' };
    const { api } = mountGrid<Row>({
      rowData: Array.from({ length: 5 }, (_, id) => ({ id, name: `n${id}`, n: id })),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        // Reads state the grid does not see, so a recount shows which rows were counted
        { field: 'name', valueFormatter: ({ value }) => `${fmt.prefix}${value as string}` },
        { field: 'n', sortable: true },
      ],
      findSearchValue: 'bn',
    });
    expect(api.findGetTotalMatches()).toBe(0);
    fmt.prefix = 'b';
    return { api };
  }

  it('a transaction counts only the rows it names again', () => {
    const { api } = setup();

    api.applyTransaction({ update: [{ id: 2, name: 'n2', n: 2 }] });

    expect(api.findGetTotalMatches()).toBe(1);
  });

  it('a sort counts every row again', () => {
    const { api } = setup();

    api.setSortModel([{ colId: 'n', sort: 'desc' }]);

    expect(api.findGetTotalMatches()).toBe(5);
  });

  it('a transaction that hands over to a full recompute counts every row again', () => {
    type Flex = Record<string, unknown> & { id: number };
    const fmt = { prefix: 'a' };
    const { api } = mountGrid<Flex>({
      // No columnDefs: the columns are inferred from the data
      rowData: Array.from({ length: 5 }, (_, id) => ({ id, name: `n${id}`, v: id })),
      getRowId: ({ data }) => String(data.id),
      defaultColDef: { valueFormatter: ({ value }) => `${fmt.prefix}${String(value)}` },
      findSearchValue: 'bn',
    });
    expect(api.findGetTotalMatches()).toBe(0);
    fmt.prefix = 'b';

    // `v` turns from numbers into text: the same column ids, inferred again
    api.applyTransaction({ update: [{ id: 2, name: 'n2', v: 'text' }] });

    expect(api.getColumns().map((c) => c.colId)).toEqual(['id', 'name', 'v']);
    expect(api.findGetTotalMatches()).toBe(5);
  });
});

describe('(e) the pivot branch of a data recompute (C78)', () => {
  type Sale = { id: number; region: string; year: string; sales: number };
  function setup() {
    const { api } = mountGrid<Sale>({
      // 99 regions: 99 pivot rows, two digits (the row number column's narrowest)
      rowData: Array.from({ length: 99 }, (_, i) => ({
        id: i + 1,
        region: `R${i + 1}`,
        year: '2020',
        sales: i,
      })),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'year', pivot: true },
        { field: 'sales', aggFunc: 'sum' },
      ],
      pivotMode: true,
      rowNumbers: true,
      findSearchValue: 'R100',
    });
    const rowNumberWidth = () => api.getColumns().find((c) => c.isRowNumberColumn)!.width;
    const twoDigits = rowNumberWidth();
    expect(api.getDisplayedRows()).toHaveLength(99);
    expect(api.findGetTotalMatches()).toBe(0);

    // A hundredth region (three digits) under a new pivot key
    api.applyTransaction({ add: [{ id: 100, region: 'R100', year: '2021', sales: 100 }] });
    return { api, rowNumberWidth, twoDigits };
  }

  it('a transaction that adds a pivot key keeps the displayed rows and find count current', () => {
    const { api } = setup();

    expect(api.getDisplayedRows()).toHaveLength(100);
    expect(api.findGetTotalMatches()).toBe(1);
  });

  // Fails today: the pivot branch returns before the row number column is
  // sized again. Only this check lives under it.fails, so the checks above
  // keep guarding the rows and the find count.
  it.fails('a transaction that adds a pivot key widens the row number column', () => {
    const { rowNumberWidth, twoDigits } = setup();

    expect(rowNumberWidth()).toBeGreaterThan(twoDigits);
  });
});

describe('(f) row elements across a recompute', () => {
  type Row = { id: number; name: string; n: number };
  const rows = (count: number): Row[] =>
    Array.from({ length: count }, (_, id) => ({ id, name: `n${id}`, n: id }));

  it('a sort keeps the row elements of rows that stay displayed', () => {
    const { api, el } = mountGrid<Row>({
      rowData: rows(5),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }, { field: 'n', sortable: true }],
    });
    const before = allRowEls(el);

    api.setSortModel([{ colId: 'n', sort: 'desc' }]);

    const after = allRowEls(el);
    expect(after.size).toBe(before.size);
    for (const row of after) expect(before.has(row)).toBe(true);
  });

  it('a transaction keeps the row elements', () => {
    const { api, el } = mountGrid<Row>({
      rowData: rows(5),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }, { field: 'n' }],
    });
    const before = allRowEls(el);

    api.applyTransaction({ update: [{ id: 2, name: 'changed', n: 2 }] });

    const after = allRowEls(el);
    expect(after.size).toBe(before.size);
    for (const row of after) expect(before.has(row)).toBe(true);
  });

  it('a full recompute without keepRows renders every row again', () => {
    const { api, el } = mountGrid<Row>({
      rowData: rows(5),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }, { field: 'n' }],
    });
    const before = allRowEls(el);

    api.setColumnAggFunc('n', 'sum');

    const after = allRowEls(el);
    expect(after.size).toBe(before.size);
    for (const row of after) expect(before.has(row)).toBe(false);
  });

  it('a filter that changes the digits of the row count renders every row again', () => {
    const { api, el } = mountGrid<Row>({
      rowData: rows(120),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }, { field: 'n', filter: 'number' }],
      rowNumbers: true,
    });
    const row3 = rowEl(el, '3');
    expect(row3).not.toBeNull();

    // 120 -> 100 rows: still three digits, the rows stay
    api.setColumnFilter('n', { filterType: 'number', operator: 'lessThan', value: 100 });
    expect(api.getDisplayedRows()).toHaveLength(100);
    expect(rowEl(el, '3')).toBe(row3);

    // 100 -> 99 rows: two digits, the row number column narrows and every row renders again
    api.setColumnFilter('n', { filterType: 'number', operator: 'lessThan', value: 99 });
    expect(api.getDisplayedRows()).toHaveLength(99);
    expect(rowEl(el, '3')).not.toBe(row3);
    expect(rowEl(el, '3')).not.toBeNull();
  });

  it('a sort of a pivot table renders every row again', () => {
    type Sale = { id: number; region: string; year: string; sales: number };
    const { api, el } = mountGrid<Sale>({
      rowData: [
        { id: 1, region: 'North', year: '2020', sales: 1 },
        { id: 2, region: 'South', year: '2020', sales: 2 },
        { id: 3, region: 'East', year: '2021', sales: 3 },
      ],
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'region', rowGroup: true, sortable: true },
        { field: 'year', pivot: true },
        { field: 'sales', aggFunc: 'sum' },
      ],
      pivotMode: true,
    });
    const before = allRowEls(el);
    expect(before.size).toBeGreaterThan(0);

    api.setSortModel([{ colId: 'region', sort: 'desc' }]);

    const after = allRowEls(el);
    expect(after.size).toBe(before.size);
    for (const row of after) expect(before.has(row)).toBe(false);
  });
});

describe('(g) aggregates of group rows', () => {
  type Emp = { id: string; name: string; dept: string; salary: number };
  const options = () => ({
    rowData: [
      { id: '1', name: 'Ann', dept: 'Eng', salary: 100 },
      { id: '2', name: 'Bob', dept: 'Eng', salary: 80 },
      { id: '3', name: 'Cid', dept: 'Sales', salary: 60 },
    ],
    getRowId: ({ data }: { data: Emp }) => data.id,
    columnDefs: [
      { field: 'name' as const, filter: 'text' as const, sortable: true },
      { field: 'dept' as const, rowGroup: true },
      { field: 'salary' as const, aggFunc: 'sum' as const },
    ],
    groupDefaultExpanded: -1,
    enableCellChangeFlash: true,
  });

  /** The salary cell of the group row whose label contains `label`. */
  const groupSalary = (el: HTMLElement, label: string) => {
    const row = [...el.querySelectorAll<HTMLElement>('.st-body-viewport .st-row')].find((r) =>
      r.textContent?.includes(label),
    );
    const id = row?.dataset.stRowId ?? '';
    return el.querySelector<HTMLElement>(
      `.st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="salary"]`,
    )!;
  };
  const flashing = (cell: HTMLElement) => /st-cell-flash/.test(cell.className);

  it('a transaction patches the changed aggregate and flashes the changed cell', () => {
    const { api, el } = mountGrid<Emp>(options());
    expect(groupSalary(el, 'Eng').textContent).toBe('180');

    api.applyTransaction({ update: [{ id: '1', name: 'Ann', dept: 'Eng', salary: 150 }] });

    expect(groupSalary(el, 'Eng').textContent).toBe('230');
    expect(groupSalary(el, 'Sales').textContent).toBe('60');
    const leaf = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="salary"]',
    )!;
    expect(leaf.textContent).toBe('150');
    expect(flashing(leaf)).toBe(true);
  });

  it('a filter that keeps the group row patches its aggregate', () => {
    const { api, el } = mountGrid<Emp>(options());

    api.setQuickFilter('Ann');

    const cell = groupSalary(el, 'Eng');
    expect(cell.textContent).toBe('100');
    expect(flashing(cell)).toBe(false);
  });
});
