import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions, type GridPlugin } from '../src/index.js';
import { StramienGridCore } from '../src/internal.js';

// The grid's event lifecycle: API calls after destroy() are no-ops, gridReady reaches
// listeners added after it fired, and gridReady comes before the events of construction.

interface Row {
  id: number;
  name: string;
}

const ROWS: Row[] = [
  { id: 1, name: 'apple' },
  { id: 2, name: 'pineapple' },
  { id: 3, name: 'pear' },
];

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    columnDefs: [
      { field: 'id', sortable: true, filter: 'number' },
      { field: 'name', sortable: true, filter: 'text', editable: true },
    ],
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  return { el, api };
}

const microtask = () => new Promise<void>((r) => queueMicrotask(r));
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('API calls after destroy()', () => {
  it('do not change state or call option callbacks, with one warning', () => {
    const onSortChanged = vi.fn();
    const onFilterChanged = vi.fn();
    const onStateChanged = vi.fn();
    const onModelUpdated = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup({ onSortChanged, onFilterChanged, onStateChanged, onModelUpdated });
    onModelUpdated.mockClear();
    api.destroy();

    api.setSortModel([{ colId: 'name', sort: 'desc' }]);
    api.setFilterModel({ id: { filterType: 'number', operator: 'equals', value: 1 } });
    api.setQuickFilter('pear');
    api.setRowData([{ id: 9, name: 'zucchini' }]);
    api.setColumnVisible('name', false);
    api.setDensity('compact');
    api.startEditingCell({ rowId: '1', colId: 'name' });
    const tx = api.applyTransaction({ add: [{ id: 4, name: 'plum' }] });

    expect(onSortChanged).not.toHaveBeenCalled();
    expect(onFilterChanged).not.toHaveBeenCalled();
    expect(onStateChanged).not.toHaveBeenCalled();
    expect(onModelUpdated).not.toHaveBeenCalled();
    expect(tx).toEqual({ add: [], update: [], remove: [] });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/destroy/);
  });

  it('give the empty result of methods that return one', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup();
    api.destroy();
    expect(api.ensureRowVisible('1')).toBe(false);
    expect(api.ensureIndexVisible(0)).toBe(false);
    expect(api.undoCellEditing()).toBe(false);
    expect(api.redoCellEditing()).toBe(false);
    const off = api.on('sortChanged', () => {});
    expect(typeof off).toBe('function');
    expect(() => off()).not.toThrow();
    const unregister = api.registerPlugin({ id: 'late', setup: () => ({}) });
    expect(typeof unregister).toBe('function');
    expect(() => unregister()).not.toThrow();
  });

  it('release the row data; getters still answer, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup({ initialSortModel: [{ colId: 'name', sort: 'asc' }] });
    api.destroy();
    expect(api.getAllRows()).toEqual([]);
    expect(api.getDisplayedRows()).toEqual([]);
    expect(api.getFilteredRows()).toEqual([]);
    expect(api.getTotalRowCount()).toBe(0);
    expect(api.getFilteredRowCount()).toBe(0);
    expect(api.getRowNode('1')).toBeUndefined();
    expect(api.getSelectedRows()).toEqual([]);
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);

    // Every read-only method answers without throwing
    const args: Partial<Record<keyof GridApi<Row>, unknown[]>> = {
      getRowNode: ['1'],
      getColumnInsights: ['name'],
      doesRowPassExternalFilter: [{ id: '1', data: ROWS[0] }],
    };
    const readers = Object.keys(api).filter(
      (k) =>
        /^(get|is|has|can)[A-Z]/.test(k) ||
        k === 'doesRowPassExternalFilter' ||
        k === 'findGetTotalMatches' ||
        k === 'findGetActiveMatch',
    ) as (keyof GridApi<Row>)[];
    expect(readers.length).toBeGreaterThan(20);
    for (const k of readers) {
      const fn = api[k] as (...a: unknown[]) => unknown;
      expect(() => fn(...(args[k] ?? [])), k).not.toThrow();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('release what find, selection, cell selection and undo held', () => {
    const { el, api } = setup({
      findSearchValue: 'apple',
      rowSelection: { mode: 'multiple' },
      cellSelection: true,
    });
    api.selectRow('1');
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'id', endColId: 'name' });
    api.startEditingCell({ rowId: '3', colId: 'name' });
    const input = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    expect(input).toBeTruthy();
    input.value = 'peach';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(api.canUndo()).toBe(true);
    expect(api.findGetTotalMatches()).toBe(2);
    expect(api.getSelectedRows()).toHaveLength(1);
    api.destroy();
    expect(api.findGetTotalMatches()).toBe(0);
    expect(api.findGetActiveMatch()).toBeUndefined();
    expect(api.getSelectedNodes()).toEqual([]);
    expect(api.getSelectedRows()).toEqual([]);
    expect(api.canUndo()).toBe(false);
    expect(api.canRedo()).toBe(false);
    expect(() => api.getCellRangeSummary()).not.toThrow();
  });

  it('drop the row nodes cached by find and by pivot mode', () => {
    // These caches are not reachable through the API, so read them on the core
    const core = (options: Partial<GridOptions<Row>>) => {
      const el = document.createElement('div');
      document.body.appendChild(el);
      hosts.push(el);
      return new StramienGridCore<Row>(el, {
        columnDefs: [
          { field: 'id', aggFunc: 'count' },
          { field: 'name', pivot: true, enablePivot: true },
        ],
        rowData: ROWS.map((r) => ({ ...r })),
        getRowId: ({ data }) => String(data.id),
        ...options,
      });
    };
    type Internals = {
      findRowsRef: readonly unknown[] | null;
      pivotBuild: { keys: { keyOf: Map<unknown, string> } } | null;
    };

    const found = core({ findSearchValue: 'apple' });
    const findState = found as unknown as Internals;
    expect(found.api.findGetTotalMatches()).toBe(2);
    expect(findState.findRowsRef?.length).toBeGreaterThan(0);
    found.api.destroy();
    expect(findState.findRowsRef).toBeNull();

    const pivoted = core({ pivotMode: true });
    const pivotState = pivoted as unknown as Internals;
    const keys = pivotState.pivotBuild?.keys;
    expect(keys?.keyOf.size).toBe(3);
    pivoted.api.destroy();
    // The generated pivot columns read the node keys through this holder
    expect(keys?.keyOf.size).toBe(0);
    expect(pivotState.pivotBuild).toBeNull();
  });

  it('a search typed just before destroy() logs no warning when its debounce ends', () => {
    vi.useFakeTimers();
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const onFilterChanged = vi.fn();
      const { el, api } = setup({ globalSearch: true, onFilterChanged });
      const input = el.querySelector<HTMLInputElement>('.st-search-input')!;
      input.value = 'pear';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      api.destroy();
      vi.advanceTimersByTime(1000);
      expect(warn).not.toHaveBeenCalled();
      expect(onFilterChanged).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a second destroy() stays silent', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup();
    api.destroy();
    api.destroy();
    expect(warn).not.toHaveBeenCalled();
  });

  it('destroying with an editor open and plugins set up logs no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plugin: GridPlugin<Row> = {
      id: 'probe',
      setup: (host) => {
        const off = host.api.on('sortChanged', () => {});
        return { destroy: () => off() };
      },
    };
    const { api } = setup({ plugins: [plugin] });
    api.startEditingCell({ rowId: '1', colId: 'name' });
    api.destroy();
    await settle();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('gridReady reaches late listeners', () => {
  it('replays to an api.on listener added after createGrid, once, on a microtask', async () => {
    const { api } = setup();
    const seen: unknown[] = [];
    api.on('gridReady', (e) => seen.push(e.api));
    expect(seen).toEqual([]);
    await microtask();
    expect(seen).toEqual([api]);
    await settle();
    expect(seen).toEqual([api]);
  });

  it('does not replay to a listener removed before the microtask, or after destroy', async () => {
    const { api } = setup();
    const removed = vi.fn();
    api.on('gridReady', removed)();
    const { api: api2 } = setup();
    const destroyed = vi.fn();
    api2.on('gridReady', destroyed);
    api2.destroy();
    await settle();
    expect(removed).not.toHaveBeenCalled();
    expect(destroyed).not.toHaveBeenCalled();
  });

  it('fires once for listeners added inside onGridReady or another gridReady listener', async () => {
    const calls: string[] = [];
    const plugin: GridPlugin<Row> = {
      id: 'early',
      setup: (host) => {
        host.api.on('gridReady', () => {
          calls.push('plugin');
          host.api.on('gridReady', () => calls.push('nested'));
        });
        return {};
      },
    };
    setup({
      plugins: [plugin],
      onGridReady: (e) => {
        calls.push('option');
        e.api.on('gridReady', () => calls.push('from option'));
      },
    });
    await settle();
    expect(calls.filter((c) => c === 'option')).toHaveLength(1);
    expect(calls.filter((c) => c === 'plugin')).toHaveLength(1);
    expect(calls.filter((c) => c === 'from option')).toHaveLength(1);
    expect(calls.filter((c) => c === 'nested')).toHaveLength(1);
  });

  it('isolates a replayed listener that throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { api } = setup();
    const after = vi.fn();
    api.on('gridReady', () => {
      throw new Error('boom');
    });
    api.on('gridReady', after);
    await settle();
    expect(error).toHaveBeenCalled();
    expect(after).toHaveBeenCalledTimes(1);
  });
});

describe('construction event order', () => {
  it('fires gridReady before modelUpdated and findChanged', () => {
    const calls: string[] = [];
    setup({
      findSearchValue: 'apple',
      onGridReady: () => calls.push('gridReady'),
      onModelUpdated: () => calls.push('modelUpdated'),
      onFindChanged: (e) => calls.push(`findChanged ${e.totalMatches}`),
    });
    expect(calls[0]).toBe('gridReady');
    expect(calls).toContain('findChanged 2');
    expect(calls).toContain('modelUpdated');
  });

  it('delivers the findSearchValue matches to a findChanged listener added in onGridReady', () => {
    const totals: number[] = [];
    let atReady = -1;
    setup({
      findSearchValue: 'apple',
      onGridReady: (e) => {
        atReady = e.api.findGetTotalMatches();
        e.api.on('findChanged', (f) => totals.push(f.totalMatches));
      },
    });
    expect(atReady).toBe(2);
    expect(totals).toEqual([2]);
  });

  it('drops the held events when onGridReady destroys the grid', () => {
    const calls: string[] = [];
    setup({
      findSearchValue: 'apple',
      onGridReady: (e) => {
        calls.push('gridReady');
        e.api.destroy();
      },
      onModelUpdated: () => calls.push('modelUpdated'),
      onFindChanged: () => calls.push('findChanged'),
    });
    expect(calls).toEqual(['gridReady']);
  });
});
