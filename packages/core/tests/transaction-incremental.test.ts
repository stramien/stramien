import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type GridApi,
  type GridOptions,
  type RowDataTransaction,
  type RowNode,
} from '../src/index.js';
import { SelectionController, StramienGridCore } from '../src/internal.js';

// applyTransaction patches the row model in place and works only on the rows it names
// (findings C50, C85). It must still give the same rows and find matches as replacing the
// whole data set with setRowData.

type Row = { id: number; name: string; city: string; score: number; team?: string };

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

const CITIES = ['Amsterdam', 'Berlin', 'Cairo', 'Delft'];
const TEAMS = ['red', 'blue', 'green'];

function makeRows(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i,
    name: `name ${i}`,
    city: CITIES[i % CITIES.length]!,
    score: (i * 37) % 101,
    team: TEAMS[i % TEAMS.length]!,
  }));
}

function mount<T>(options: GridOptions<T>): GridApi<T> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<T>(el, options);
}

const COLS: GridOptions<Row>['columnDefs'] = [
  { field: 'name' },
  { field: 'city' },
  { field: 'score', dataType: 'number' },
  { field: 'team' },
];

/** What a grid shows: row ids (group rows included), data and the find state. */
function view(api: GridApi<Row>, withIds = true) {
  const m = api.findGetActiveMatch();
  return {
    rows: api.getDisplayedRows().map((n) => ({
      id: withIds || n.isGroupRow ? n.id : undefined,
      data: n.isGroupRow ? undefined : { ...n.data },
      group: n.isGroupRow ? n.treeGroupKey : undefined,
    })),
    total: api.findGetTotalMatches(),
    active: m
      ? `${m.node.data?.id ?? m.node.id}:${m.colId}:${m.numInMatch}/${m.matchNumber}`
      : null,
  };
}

/** The data array applyTransaction should end with (getRowId matching by id). */
function applyByHand(rows: Row[], tx: RowDataTransaction<Row>): Row[] {
  const removeIds = new Set((tx.remove ?? []).map((r) => r.id));
  let next = rows.filter((r) => !removeIds.has(r.id));
  for (const u of tx.update ?? []) {
    const i = next.findIndex((r) => r.id === u.id);
    if (i >= 0) next[i] = u;
  }
  const add = tx.add ?? [];
  const at =
    tx.addIndex === undefined ? next.length : Math.max(0, Math.min(next.length, tx.addIndex));
  next = [...next.slice(0, at), ...add, ...next.slice(at)];
  return next;
}

/** Runs `steps` on two grids: one through applyTransaction, one through setRowData. */
function compareWithSetRowData(
  options: Partial<GridOptions<Row>>,
  steps: RowDataTransaction<Row>[],
  prepare?: (api: GridApi<Row>) => void,
) {
  const base = makeRows(40);
  const opts = (): GridOptions<Row> => ({
    columnDefs: COLS,
    rowData: base.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const viaTx = mount(opts());
  const viaSet = mount(opts());
  prepare?.(viaTx);
  prepare?.(viaSet);
  let data = base.map((r) => ({ ...r }));
  for (const tx of steps) {
    viaTx.applyTransaction(tx);
    data = applyByHand(data, tx);
    viaSet.setRowData(data.map((r) => ({ ...r })));
    expect(view(viaTx)).toEqual(view(viaSet));
  }
  return { viaTx, viaSet };
}

const STEPS: RowDataTransaction<Row>[] = [
  { update: [{ id: 3, name: 'name 1 renamed', city: 'Zwolle', score: 99, team: 'blue' }] },
  { remove: [{ id: 10 } as Row, { id: 11 } as Row] },
  {
    add: [
      { id: 100, name: 'new name 1', city: 'Amsterdam', score: 5, team: 'red' },
      { id: 101, name: 'other', city: 'Berlin', score: 50, team: 'green' },
    ],
    addIndex: 2,
  },
  {
    update: [{ id: 14, name: 'name 14', city: 'Cairo', score: 1, team: 'red' }],
    remove: [{ id: 15 } as Row],
    add: [{ id: 102, name: 'name 1 late', city: 'Delft', score: 70, team: 'blue' }],
  },
  // An update of a row the grid does not have, and a remove of a removed row, do nothing
  { update: [{ id: 999, name: 'ghost', city: 'x', score: 0 }], remove: [{ id: 10 } as Row] },
];

describe('applyTransaction matches setRowData', () => {
  it('without sort or filter, with find active', () => {
    compareWithSetRowData({ findSearchValue: 'name 1' }, STEPS);
  });

  it('with a sort and a filter, and find active', () => {
    compareWithSetRowData({ findSearchValue: 'name 1' }, STEPS, (api) => {
      api.setSortModel([{ colId: 'score', sort: 'desc' }]);
      api.setFilterModel({ city: { filterType: 'text', operator: 'notEqual', value: 'Berlin' } });
      expect(api.getDisplayedRows().some((n) => n.data.city === 'Berlin')).toBe(false);
    });
  });

  it('keeps the active find match when it still exists', () => {
    compareWithSetRowData({ findSearchValue: 'name 1' }, STEPS, (api) => {
      api.findNext();
      api.findNext();
      api.findNext();
    });
  });

  it('with row grouping (collapsed groups) and find active', () => {
    compareWithSetRowData(
      {
        findSearchValue: 'name 1',
        columnDefs: [
          { field: 'team', rowGroup: true },
          { field: 'name' },
          { field: 'city' },
          { field: 'score', dataType: 'number', aggFunc: 'sum' },
        ],
      },
      STEPS,
    );
  });

  it('with row grouping, expanded groups and a match in a group key', () => {
    compareWithSetRowData(
      {
        findSearchValue: 'e',
        columnDefs: [
          { field: 'city', rowGroup: true },
          { field: 'name' },
          { field: 'score', dataType: 'number', aggFunc: 'max' },
        ],
      },
      [...STEPS, { update: [{ id: 5, name: 'moved', city: 'Eindhoven', score: 3 }] }],
      (api) => api.expandAllTreeNodes(),
    );
  });

  it('with a valueFormatter and colSpan', () => {
    compareWithSetRowData(
      {
        findSearchValue: '1',
        columnDefs: [
          { field: 'name', colSpan: ({ data }) => (data && data.score > 90 ? 2 : 1) },
          { field: 'city' },
          { field: 'score', valueFormatter: ({ value }) => `#${value as number}` },
        ],
      },
      STEPS,
    );
  });

  it('counts edited cells again after a later transaction', () => {
    const { viaTx, viaSet } = compareWithSetRowData(
      {
        findSearchValue: 'name 1',
        columnDefs: [{ field: 'name', editable: true }, { field: 'city' }],
      },
      STEPS,
    );
    const before = viaTx.findGetTotalMatches();
    for (const el of hosts) {
      const cell = el.querySelectorAll<HTMLElement>('.st-row .st-cell[data-st-col-id="name"]')[0]!;
      cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      const input = cell.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
      input.value = 'name 1 x name 1';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }
    expect(viaTx.findGetTotalMatches()).toBe(before + 2);
    viaTx.applyTransaction({ update: [{ id: 21, name: 'n', city: 'c', score: 0 }] });
    const rows = viaSet.getDisplayedRows().map((n) => ({ ...n.data }));
    const i = rows.findIndex((r) => r.id === 21);
    rows[i] = { id: 21, name: 'n', city: 'c', score: 0 };
    viaSet.setRowData(rows);
    expect(view(viaTx)).toEqual(view(viaSet));
    expect(viaTx.findGetTotalMatches()).toBeGreaterThan(0);
  });

  it('counts the new columns after the columns change', () => {
    const { viaTx, viaSet } = compareWithSetRowData({ findSearchValue: 'name 1' }, STEPS);
    for (const api of [viaTx, viaSet]) {
      api.updateOptions({
        columnDefs: [{ field: 'name', valueFormatter: ({ value }) => `name 1 ${value}` }],
      });
    }
    viaTx.applyTransaction({ update: [{ id: 22, name: 'z', city: 'c', score: 0 }] });
    const rows = viaSet.getDisplayedRows().map((n) => ({ ...n.data }));
    const i = rows.findIndex((r) => r.id === 22);
    rows[i] = { id: 22, name: 'z', city: 'c', score: 0 };
    viaSet.setRowData(rows);
    expect(view(viaTx)).toEqual(view(viaSet));
  });

  it('without getRowId: updates by identity and adds at addIndex', () => {
    const rows = makeRows(12);
    const api = mount<Row>({ columnDefs: COLS, rowData: rows, findSearchValue: 'name 1' });
    const before = api.getRowNode('4');
    rows[4]!.name = 'name 1 edited';
    const extra: Row = { id: 50, name: 'name 1 new', city: 'Delft', score: 1 };
    const res = api.applyTransaction({ update: [rows[4]!], add: [extra], addIndex: 1 });
    expect(res.update.map((n) => n.data.id)).toEqual([4]);
    expect(res.add.map((n) => n.data)).toEqual([extra]);
    const ids = api.getDisplayedRows().map((n) => n.data.id);
    expect(ids).toEqual([0, 50, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    // Rows keep their ids and nodes; the new row gets an id no row had
    expect(api.getRowNode('4')).toBe(before);
    expect(api.getDisplayedRows().filter((n) => n.id === res.add[0]!.id)).toHaveLength(1);
    // 'name 1' in rows 1, 10 and 11, the edited row 4 and the new row
    expect(api.findGetTotalMatches()).toBe(5);
    const removed = api.applyTransaction({ remove: [rows[0]!, rows[1]!, rows[0]!] });
    expect(removed.remove.map((n) => n.data.id)).toEqual([0, 1]);
    expect(api.getDisplayedRows().map((n) => n.data.id)).toEqual([
      50, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(api.findGetTotalMatches()).toBe(4);
  });

  it('without getRowId: a remove and an add together give the same result as before', () => {
    const rows = makeRows(12);
    const api = mount<Row>({ columnDefs: COLS, rowData: rows, findSearchValue: 'name 1' });
    rows[4]!.name = 'name 1 edited';
    const extra: Row = { id: 50, name: 'name 1 new', city: 'Delft', score: 1 };
    const res = api.applyTransaction({
      update: [rows[4]!],
      remove: [rows[0]!, rows[1]!],
      add: [extra],
      addIndex: 1,
    });
    expect(res.remove.map((n) => n.data.id)).toEqual([0, 1]);
    expect(res.update.map((n) => n.data.id)).toEqual([4]);
    expect(res.add.map((n) => n.data)).toEqual([extra]);
    expect(api.getDisplayedRows().map((n) => n.data.id)).toEqual([
      2, 50, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(api.findGetTotalMatches()).toBe(4);
  });

  it('without getRowId: a row removed and added again keeps its id', () => {
    const rows = makeRows(5);
    const api = mount<Row>({ columnDefs: COLS, rowData: rows });
    api.applyTransaction({ remove: [rows[1]!], add: [rows[1]!] });
    expect(api.getDisplayedRows().map((n) => `${n.id}:${n.data.id}`)).toEqual([
      '0:0',
      '2:2',
      '3:3',
      '4:4',
      '1:1',
    ]);
  });

  it('returns the nodes it added, updated and removed, and keeps sourceIndex in order', () => {
    const api = mount<Row>({
      columnDefs: COLS,
      rowData: makeRows(6),
      getRowId: ({ data }) => String(data.id),
    });
    const res = api.applyTransaction({
      remove: [{ id: 1 } as Row],
      update: [{ id: 2, name: 'two', city: 'x', score: 2 }],
      add: [{ id: 9, name: 'nine', city: 'y', score: 9 }],
      addIndex: 0,
    });
    expect(res.remove.map((n) => n.id)).toEqual(['1']);
    expect(res.update.map((n) => n.id)).toEqual(['2']);
    expect(res.add.map((n) => n.id)).toEqual(['9']);
    expect(api.getRowNode('2')!.data.name).toBe('two');
    expect(api.getRowNode('1')).toBeUndefined();
    const shown = api.getDisplayedRows();
    expect(shown.map((n) => n.id)).toEqual(['9', '0', '2', '3', '4', '5']);
    expect(shown.map((n) => n.sourceIndex)).toEqual([0, 1, 2, 3, 4, 5]);
    const host = hosts[hosts.length - 1]!;
    const nameCell = host.querySelector(
      '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="name"]',
    );
    expect(nameCell?.textContent).toBe('two');
  });

  it('with tree data: moves a row to another parent and counts find matches as setRowData', () => {
    type Node = Row & { path: string[] };
    const tree = (): Node[] => [
      { id: 1, name: 'root a', city: 'x', score: 1, path: ['a'] },
      { id: 2, name: 'leaf 1', city: 'x', score: 2, path: ['a', 'b'] },
      { id: 3, name: 'leaf 12', city: 'x', score: 3, path: ['a', 'c'] },
      { id: 4, name: 'root d', city: 'x', score: 4, path: ['d'] },
      { id: 5, name: 'leaf 13', city: 'x', score: 5, path: ['d', 'e'] },
    ];
    const opts = (): GridOptions<Node> => ({
      columnDefs: [{ field: 'name' }, { field: 'score', aggFunc: 'sum' }],
      rowData: tree(),
      getRowId: ({ data }) => String(data.id),
      treeData: true,
      getDataPath: (d) => d.path,
      findSearchValue: '1',
    });
    const viaTx = mount(opts());
    const viaSet = mount(opts());
    const moved = { id: 5, name: 'leaf 13', city: 'x', score: 15, path: ['a', 'e'] };
    viaTx.applyTransaction({ update: [moved] });
    viaSet.setRowData(tree().map((r) => (r.id === 5 ? moved : r)));
    const show = (api: GridApi<Node>) => ({
      rows: api.getDisplayedRows().map((n) => `${n.id}:${n.parentId ?? ''}`),
      total: api.findGetTotalMatches(),
    });
    expect(show(viaTx)).toEqual(show(viaSet));
  });

  it('falls back to rebuilding all rows when getRowId gives two rows one id', () => {
    const rows = makeRows(4);
    rows[3]!.id = 2;
    const warn = console.warn;
    console.warn = () => {};
    try {
      const api = mount<Row>({
        columnDefs: COLS,
        rowData: rows,
        getRowId: ({ data }) => String(data.id),
        findSearchValue: 'name',
      });
      api.applyTransaction({ remove: [{ id: 2 } as Row] });
      // Rebuilt from the data: the other row with id 2 is still there and reachable
      expect(api.getDisplayedRows().map((n) => n.data.name)).toEqual([
        'name 0',
        'name 1',
        'name 2',
      ]);
      expect(api.getRowNode('2')?.data.name).toBe('name 2');
      expect(api.findGetTotalMatches()).toBe(3);
    } finally {
      console.warn = warn;
    }
  });

  it('counts every find match again after updateOptions (formats may read new options)', () => {
    let prefix = 'a';
    const api = mount<Row>({
      columnDefs: [{ field: 'name', valueFormatter: ({ value }) => `${prefix}${value as string}` }],
      rowData: makeRows(5),
      getRowId: ({ data }) => String(data.id),
      findSearchValue: 'bname',
    });
    expect(api.findGetTotalMatches()).toBe(0);
    prefix = 'b';
    // An option that recomputes nothing (localeText recomputes, so it would count already)
    api.updateOptions({ animateRows: true });
    expect(api.findGetTotalMatches()).toBe(0);
    api.applyTransaction({ update: [{ id: 0, name: 'x', city: 'x', score: 0 }] });
    expect(api.findGetTotalMatches()).toBe(4);
  });

  it('keeps the selection of rows that stay and drops removed ones', () => {
    const api = mount<Row>({
      columnDefs: COLS,
      rowData: makeRows(6),
      getRowId: ({ data }) => String(data.id),
      rowSelection: 'multiple',
    });
    api.selectAll();
    api.applyTransaction({
      remove: [{ id: 1 } as Row],
      update: [{ id: 2, name: 'two', city: 'x', score: 2 }],
      add: [{ id: 9, name: 'nine', city: 'y', score: 9 }],
    });
    const selected = api.getSelectedRows().map((r) => r.id);
    expect(selected).toEqual([0, 2, 3, 4, 5]);
    expect(api.getRowNode('9')!.selected).toBe(false);
  });
});

describe('find counts after paths that skip the transaction recount', () => {
  it('counts every match again after refreshCells', () => {
    let prefix = 'a';
    const api = mount<Row>({
      columnDefs: [{ field: 'name', valueFormatter: ({ value }) => `${prefix}${value as string}` }],
      rowData: makeRows(5),
      getRowId: ({ data }) => String(data.id),
      findSearchValue: 'bname',
    });
    prefix = 'b';
    api.refreshCells();
    api.applyTransaction({ update: [{ id: 0, name: 'x', city: 'x', score: 0 }] });
    expect(api.findGetTotalMatches()).toBe(4);
  });

  it('counts every match again after the catch-up refresh when a hidden page shows', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const setVisibility = (state: 'visible' | 'hidden') => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    try {
      // Stands in for a clock-reading formatter ("5 minutes ago") that ticks
      let prefix = 'a';
      const api = mount<Row>({
        columnDefs: [
          {
            field: 'name',
            refreshInterval: 1000,
            valueFormatter: ({ value }) => `${prefix}${value as string}`,
          },
        ],
        rowData: makeRows(5),
        getRowId: ({ data }) => String(data.id),
        findSearchValue: 'bname',
      });
      setVisibility('hidden');
      prefix = 'b';
      // The tick is skipped while hidden; the catch-up refresh runs when the page shows
      vi.advanceTimersByTime(1000);
      setVisibility('visible');
      api.applyTransaction({ update: [{ id: 0, name: 'x', city: 'x', score: 0 }] });
      expect(api.findGetTotalMatches()).toBe(4);
    } finally {
      setVisibility('visible');
      vi.useRealTimers();
    }
  });

  it('matches setRowData when a transaction re-renders everything (first rows of a grouped grid)', () => {
    const opts = (): GridOptions<Row> => ({
      columnDefs: [{ field: 'team', rowGroup: true }, { field: 'name' }],
      rowData: [],
      getRowId: ({ data }) => String(data.id),
      findSearchValue: 'name 1',
    });
    const viaTx = mount(opts());
    const viaSet = mount(opts());
    const rows = makeRows(30);
    viaTx.applyTransaction({ add: rows.slice(0, 20) });
    viaTx.applyTransaction({ add: rows.slice(20) });
    viaTx.applyTransaction({ update: [{ ...rows[3]!, name: 'name 1 three' }] });
    viaSet.setRowData(rows.map((r) => (r.id === 3 ? { ...r, name: 'name 1 three' } : r)));
    expect(view(viaTx)).toEqual(view(viaSet));
    expect(viaTx.findGetTotalMatches()).toBe(12);
  });
});

describe('find counts of a transaction after updateOptions', () => {
  /** Reads the cells of every row: 50 rows, two text columns. */
  function setup() {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const grid = new StramienGridCore<Row>(el, {
      columnDefs: [{ field: 'name' }, { field: 'city' }],
      rowData: makeRows(50),
      getRowId: ({ data }) => String(data.id),
      findSearchValue: 'name 1',
    });
    // Not reachable through the API: count the cells find reads on the controller
    type FindInternals = { findCellText: (...args: unknown[]) => string };
    const cellText = vi.spyOn(grid.find as unknown as FindInternals, 'findCellText');
    const transaction = () => {
      cellText.mockClear();
      grid.api.applyTransaction({ update: [{ id: 0, name: 'name 1 zero', city: 'x', score: 0 }] });
    };
    return { grid, cellText, transaction };
  }

  it('an option that keeps the cell text keeps the counts of the rows it does not name', () => {
    const { grid, cellText, transaction } = setup();
    grid.api.updateOptions({ pinnedTopRowData: [{ id: -1, name: 'pin', city: 'x', score: 0 }] });

    transaction();

    // The two cells of the updated row, not every row
    expect(cellText).toHaveBeenCalledTimes(2);
    expect(grid.api.findGetTotalMatches()).toBe(12);
  });

  it('an option outside KEEPS_CELL_TEXT still counts every row again', () => {
    const { grid, cellText, transaction } = setup();
    grid.api.updateOptions({ animateRows: true });

    transaction();

    expect(cellText).toHaveBeenCalledTimes(100);
    expect(grid.api.findGetTotalMatches()).toBe(12);
  });
});

describe('applyTransaction works on the rows it names', () => {
  it('reads the cells of only the updated row, also while find is active', () => {
    let getterCalls = 0;
    let idCalls = 0;
    const api = mount<Row>({
      columnDefs: [
        { field: 'name' },
        {
          colId: 'label',
          valueGetter: ({ data }) => {
            getterCalls++;
            return data ? `${data.city}-${data.score}` : '';
          },
        },
      ],
      rowData: makeRows(2000),
      getRowId: ({ data }) => {
        idCalls++;
        return String(data.id);
      },
      findSearchValue: 'name 1',
    });
    const reported: number[] = [];
    api.on('findChanged', (e) => reported.push(e.totalMatches));
    getterCalls = 0;
    idCalls = 0;
    api.applyTransaction({ update: [{ id: 7, name: 'name 1 seven', city: 'Delft', score: 1 }] });
    // The find bar hears the new count right away
    expect(reported).toEqual([1112]);
    // A handful per changed row (snapshot, diff, find, rendered cells), not one per row
    expect(idCalls).toBeLessThan(10);
    expect(getterCalls).toBeLessThan(200);
    expect(api.findGetTotalMatches()).toBe(1 + 1 + 10 + 100 + 1000);
  });
});

describe('applyTransaction cost', () => {
  // Timing gates use the fastest of several runs: noise only ever adds time,
  // so the minimum is the steadiest figure on a loaded machine. Without find
  // a one-row tx measures about 5% of setRowData (budget 10%). With find the
  // walk still visits every row and rebuilds the match map (about 55k matches
  // for 'v1'), which measures 6-10%, so that case gets a wider budget of 25%.
  it('a one-row update at 100k rows costs a small fraction of setRowData, with and without find', () => {
    const N = 100_000;
    const fields = Array.from({ length: 10 }, (_, i) => `f${i}`);
    type Big = Record<string, string | number>;
    const rows: Big[] = Array.from({ length: N }, (_, r) => {
      const o: Big = { id: r };
      fields.forEach((f, i) => {
        o[f] = i % 2 ? r * i : `v${r}_${i}`;
      });
      return o;
    });
    const api = mount<Big>({
      columnDefs: fields.map((field) => ({ field })),
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
    });
    const fastest = (fn: (k: number) => void, runs: number) => {
      let best = Number.POSITIVE_INFINITY;
      for (let k = 0; k < runs; k++) {
        const t = performance.now();
        fn(k);
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    const update = (k: number) => {
      const r = rows[k * 7]!;
      api.applyTransaction({ update: [{ ...r, f1: (r.f1 as number) + 1 + k }] });
    };
    const replace = () => api.setRowData(rows.map((r) => ({ ...r })));

    for (const [find, budget] of [
      ['', 0.1],
      ['v1', 0.25],
    ] as const) {
      api.updateOptions({ findSearchValue: find });
      update(0);
      const full = fastest(replace, 3);
      const tx = fastest(update, 9);
      expect(
        tx,
        `find "${find}": tx ${tx.toFixed(1)} ms, setRowData ${full.toFixed(1)} ms`,
      ).toBeLessThan(full * budget);
    }
  }, 120_000);
});

describe('applyTransaction selection and rowData at the cost of the rows it names', () => {
  function core(options: GridOptions<Row>) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    return new StramienGridCore<Row>(el, options);
  }
  const options = (): GridOptions<Row> => ({
    columnDefs: COLS,
    rowData: makeRows(6),
    getRowId: ({ data }) => String(data.id),
    rowSelection: 'multiple',
  });

  it('does not sync the selection of every row', () => {
    const grid = core(options());
    grid.api.selectAll();
    const sync = vi.spyOn(grid.selectionController, 'syncNodes');
    grid.api.applyTransaction({
      remove: [{ id: 1 } as Row],
      update: [{ id: 2, name: 'two', city: 'x', score: 2 }],
      add: [{ id: 9, name: 'nine', city: 'y', score: 9 }],
    });
    expect(sync).not.toHaveBeenCalled();
    expect(grid.api.getSelectedRows().map((r) => r.id)).toEqual([0, 2, 3, 4, 5]);
  });

  it('removing a selected row reports the selection change before the model update', () => {
    const grid = core(options());
    grid.api.selectRow('3');
    const log: string[] = [];
    grid.api.on('selectionChanged', () => log.push('selectionChanged'));
    grid.api.on('modelUpdated', () => log.push('modelUpdated'));
    grid.api.applyTransaction({ remove: [{ id: 3 } as Row] });
    expect(log).toEqual(['selectionChanged', 'modelUpdated']);
    expect(grid.api.getSelectedRows()).toEqual([]);
  });

  it('a selected row removed and added again stays selected on its new node', () => {
    const grid = core(options());
    grid.api.selectRow('3');
    const before = grid.api.getRowNode('3')!;
    const log: string[] = [];
    grid.api.on('selectionChanged', () => log.push('selectionChanged'));
    grid.api.applyTransaction({
      remove: [{ id: 3 } as Row],
      add: [{ id: 3, name: 'three again', city: 'z', score: 3 }],
    });
    const after = grid.api.getRowNode('3')!;
    expect(after).not.toBe(before);
    expect(after.selected).toBe(true);
    expect(log).toEqual([]);
    // Deselecting clears the flag of the new node
    grid.api.selectRow('3', false);
    expect(after.selected).toBe(false);
  });

  it('keeps the same selection as a full sync with tree data', () => {
    type TreeRow = Row & { path: string[] };
    const rows = (): TreeRow[] => [
      { id: 1, name: 'a', city: 'x', score: 1, path: ['top', 'a'] },
      { id: 2, name: 'b', city: 'x', score: 2, path: ['top', 'b'] },
      { id: 3, name: 'c', city: 'x', score: 3, path: ['other', 'c'] },
    ];
    const treeCore = () => {
      const el = document.createElement('div');
      document.body.appendChild(el);
      hosts.push(el);
      return new StramienGridCore<TreeRow>(el, {
        columnDefs: [{ field: 'name' }, { field: 'city' }],
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        rowSelection: 'multiple',
        treeData: true,
        getDataPath: (d) => d.path,
      });
    };
    const viaTx = treeCore();
    const viaSet = treeCore();
    const txEvents: number[] = [];
    const setEvents: number[] = [];
    viaTx.api.selectAll();
    viaSet.api.selectAll();
    viaTx.api.on('selectionChanged', (e) => txEvents.push(e.selectedNodes.length));
    viaSet.api.on('selectionChanged', (e) => setEvents.push(e.selectedNodes.length));
    const changed = { ...rows()[1]!, name: 'b2' };
    viaTx.api.applyTransaction({ update: [changed] });
    viaSet.api.setRowData(rows().map((r) => (r.id === 2 ? changed : r)));
    expect(txEvents).toEqual(setEvents);
    const ids = (grid: StramienGridCore<TreeRow>) =>
      [...grid.selectionController.getSelectedIds()].sort();
    expect(ids(viaTx)).toEqual(ids(viaSet));
  });

  it('drops an id selected since the last sync that is not a row of the data, as a full sync does', () => {
    const nodes: RowNode<Row>[] = makeRows(4).map((data, i) => ({
      id: String(i),
      data,
      sourceIndex: i,
      rowIndex: i,
      selected: false,
    }));
    const stray: RowNode<Row> = { ...nodes[0]!, id: 'stray', selected: false };
    const ctrl = new SelectionController<Row>();
    ctrl.setConfig({ mode: 'multiple' });
    ctrl.syncNodes(nodes);
    ctrl.selectAll([nodes[1]!, stray], nodes);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    expect(ctrl.syncPatchedNodes(nodes, { removed: [], added: [] }, (id) => byId.get(id))).toBe(
      true,
    );
    expect([...ctrl.getSelectedIds()]).toEqual(['1']);
    expect(nodes.map((n) => n.selected)).toEqual([false, true, false, false]);
  });

  it('options.rowData reads the rows the transaction left, the same array on every read', () => {
    const grid = core(options());
    grid.api.applyTransaction({
      remove: [{ id: 0 } as Row],
      update: [{ id: 2, name: 'two', city: 'x', score: 2 }],
      add: [{ id: 9, name: 'nine', city: 'y', score: 9 }],
    });
    // A later row drag does not change it
    grid.rowModel.moveRow('9', 0);
    const rowData = grid.options.rowData!;
    expect(rowData.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 9]);
    expect(rowData[1]!.name).toBe('two');
    expect(grid.options.rowData).toBe(rowData);
    grid.options.rowData = [];
    expect(grid.options.rowData).toEqual([]);
  });

  it('updateOptions with the original rowData after a transaction loads it again', () => {
    const original = makeRows(6);
    const api = mount<Row>({ ...options(), rowData: original });
    api.applyTransaction({ remove: [{ id: 0 } as Row] });
    expect(api.getTotalRowCount()).toBe(5);
    api.updateOptions({ rowData: original });
    expect(api.getTotalRowCount()).toBe(6);
  });
});
