import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type GridApi,
  type GridOptions,
  type ServerSideDatasource,
} from '../src/index.js';
import { EventBus } from '../src/state/event-bus.js';

// Errors thrown by app event handlers (on* options and api.on listeners) are reported with
// console.error; the other listeners still run and the grid's own work is not cut short.

let hosts: HTMLElement[] = [];
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  for (const fn of cleanups.splice(0)) fn();
  vi.restoreAllMocks();
});

function host(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

/** jsdom reports an exception from a DOM event listener as a window error; keep it quiet. */
function catchWindowErrors(): string[] {
  const seen: string[] = [];
  const onError = (e: ErrorEvent) => {
    seen.push(e.message);
    e.preventDefault();
  };
  window.addEventListener('error', onError);
  cleanups.push(() => window.removeEventListener('error', onError));
  return seen;
}

describe('EventBus', () => {
  it('runs every listener when one throws, and reports the error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bus = new EventBus<{ ping: number }>();
    const seen: number[] = [];
    bus.on('ping', () => {
      throw new Error('bad listener');
    });
    bus.on('ping', (n) => seen.push(n));
    expect(() => bus.emit('ping', 1)).not.toThrow();
    expect(seen).toEqual([1]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]![0])).toContain('ping');
    expect(error.mock.calls[0]![1]).toBeInstanceOf(Error);
  });
});

describe('grid events with a throwing handler', () => {
  it('still runs api.on listeners and stateChanged when onFilterChanged throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const api = createGrid(host(), {
      rowData: [{ a: 1 }, { a: 2 }],
      columnDefs: [{ field: 'a' }],
      onFilterChanged: () => {
        throw new Error('app bug');
      },
    });
    let busFilter = 0;
    let busState = 0;
    api.on('filterChanged', () => busFilter++);
    api.on('stateChanged', () => busState++);

    expect(() => api.setQuickFilter('1')).not.toThrow();
    expect(api.getDisplayedRows()).toHaveLength(1);
    expect(busFilter).toBe(1);
    expect(busState).toBeGreaterThan(0);
    expect(error).toHaveBeenCalled();
    expect(String(error.mock.calls[0]![0])).toContain('filterChanged');
  });

  it('runs the onX option and later api.on listeners when an earlier api.on listener throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls: string[] = [];
    const api = createGrid(host(), {
      rowData: [{ a: 1 }, { a: 2 }],
      columnDefs: [{ field: 'a' }],
      onSortChanged: () => calls.push('option'),
    });
    api.on('sortChanged', () => {
      throw new Error('first listener');
    });
    api.on('sortChanged', () => calls.push('second'));
    expect(() => api.setSortModel([{ colId: 'a', sort: 'desc' }])).not.toThrow();
    expect(calls).toEqual(['option', 'second']);
  });

  it('does not create the grid half-way when onGridReady throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let api: GridApi<{ a: number }> | undefined;
    expect(() => {
      api = createGrid(host(), {
        rowData: [{ a: 1 }],
        columnDefs: [{ field: 'a' }],
        onGridReady: () => {
          throw new Error('ready bug');
        },
      });
    }).not.toThrow();
    expect(api?.getDisplayedRows()).toHaveLength(1);
    expect(error).toHaveBeenCalled();
  });
});

describe('server-side rows with a throwing onModelUpdated', () => {
  it('shows the loaded rows, not a load error with Retry', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const datasource: ServerSideDatasource<{ a: number }> = {
      getRows: async () => {
        calls++;
        return { rows: [{ a: 1 }], totalRows: 1 };
      },
    };
    const el = host();
    const api = createGrid<{ a: number }>(el, {
      rowData: [],
      rowModelType: 'serverSide',
      columnDefs: [{ field: 'a' }],
      serverSideDatasource: datasource,
      onModelUpdated: (e) => {
        if (e.api.getDisplayedRows().length > 0) throw new Error('app bug in handler');
      },
    });
    await settle();
    expect(calls).toBe(1);
    expect(api.getDisplayedRows()).toHaveLength(1);
    expect(el.textContent).not.toContain('app bug in handler');
    expect(/retry/i.test(el.innerHTML)).toBe(false);
    expect(error).toHaveBeenCalled();
  });

  it('cursor datasource: shows the loaded rows, not a load error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = host();
    const api = createGrid<{ a: number }>(el, {
      rowData: [],
      rowModelType: 'serverSide',
      columnDefs: [{ field: 'a' }],
      serverSideDatasource: {
        getRowsAfter: async () => ({ rows: [{ a: 1 }], nextCursor: null }),
      },
      onModelUpdated: (e) => {
        if (e.api.getDisplayedRows().length > 0) throw new Error('app bug in handler');
      },
    });
    await settle();
    expect(api.getDisplayedRows()).toHaveLength(1);
    expect(el.textContent).not.toContain('app bug in handler');
  });
});

describe('server-side rows with a bad response', () => {
  it('still shows a load error with Retry when the response has no rows', async () => {
    const el = host();
    createGrid<{ a: number }>(el, {
      rowData: [],
      rowModelType: 'serverSide',
      columnDefs: [{ field: 'a' }],
      serverSideDatasource: { getRows: async () => undefined as never },
    });
    await settle();
    expect(/retry/i.test(el.innerHTML)).toBe(true);
  });

  it('cursor datasource: still shows a load error with Retry when the response has no rows', async () => {
    const el = host();
    createGrid<{ a: number }>(el, {
      rowData: [],
      rowModelType: 'serverSide',
      columnDefs: [{ field: 'a' }],
      serverSideDatasource: { getRowsAfter: async () => undefined as never },
    });
    await settle();
    expect(/retry/i.test(el.innerHTML)).toBe(true);
  });
});

describe('cellValueChanged with a throwing handler', () => {
  type Row = { id: string; name: string; qty: number };

  function setup(options: Partial<GridOptions<Row>> = {}) {
    const el = host();
    const rows: Row[] = [
      { id: 'a', name: 'Apple', qty: 1 },
      { id: 'b', name: 'Banana', qty: 2 },
    ];
    const api = createGrid<Row>(el, {
      rowData: rows,
      getRowId: ({ data }) => data.id,
      cellSelection: true,
      columnDefs: [
        { field: 'name', editable: true },
        { field: 'qty', editable: true, dataType: 'number' },
      ],
      ...options,
    });
    const cell = (r: number, c: number) =>
      el.querySelector<HTMLElement>(
        `.st-body-viewport .st-cell[data-st-row-index="${r}"][data-st-col-index="${c}"]`,
      )!;
    const paste = (target: HTMLElement, text: string) => {
      const ev = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
      target.dispatchEvent(ev);
    };
    return { el, api, rows, cell, paste };
  }

  it('fires the event for both pasted cells and keeps the paste undoable', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const windowErrors = catchWindowErrors();
    const seen: string[] = [];
    const { api, rows, cell, paste } = setup({
      onCellValueChanged: (e) => {
        seen.push(`${e.colId}:${String(e.newValue)}`);
        throw new Error('save failed');
      },
    });
    const busSeen: unknown[] = [];
    api.on('cellValueChanged', (e) => busSeen.push(e.newValue));

    paste(cell(0, 0), 'Xx\t9\n');

    expect(rows[0]).toEqual({ id: 'a', name: 'Xx', qty: 9 });
    expect(seen).toEqual(['name:Xx', 'qty:9']);
    expect(busSeen).toEqual(['Xx', 9]);
    expect(api.canUndo()).toBe(true);
    expect(windowErrors).toEqual([]);
    api.undoCellEditing();
    expect(rows[0]).toEqual({ id: 'a', name: 'Apple', qty: 1 });
  });

  it('keeps a single edit undoable when the handler throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el, api, rows } = setup({
      onCellValueChanged: () => {
        throw new Error('save failed');
      },
    });
    api.startEditingCell({ rowId: 'a', colId: 'name' });
    const input = el.querySelector<HTMLInputElement>('.st-body-viewport input')!;
    input.value = 'Apricot';
    expect(() => api.stopEditing()).not.toThrow();
    expect(rows[0]!.name).toBe('Apricot');
    expect(api.canUndo()).toBe(true);
  });
});
