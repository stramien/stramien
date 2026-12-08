import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CellValueChangedEvent,
  type CursorDatasource,
  createGrid,
  type GridApi,
  type GridOptions,
} from '../src/index.js';

interface Fruit {
  id?: string;
  name: string;
  qty?: number;
}

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

/** Edits a cell the way a user does: double-click, type, Enter. */
function editCell(el: HTMLElement, rowIndex: number, colId: string, value: string): void {
  const cells = el.querySelectorAll<HTMLElement>(`.st-row .st-cell[data-st-col-id="${colId}"]`);
  const cell = cells[rowIndex]!;
  cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const input = cell.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
  input.value = value;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

function grid(options: Partial<GridOptions<Fruit>>): {
  api: GridApi<Fruit>;
  el: HTMLElement;
  events: string[];
  payloads: CellValueChangedEvent<Fruit, unknown>[];
} {
  const el = host();
  const events: string[] = [];
  const payloads: CellValueChangedEvent<Fruit, unknown>[] = [];
  const api = createGrid<Fruit>(el, {
    columnDefs: [
      { field: 'name', editable: true },
      { field: 'qty', editable: true },
    ],
    onCellValueChanged: (e) => {
      events.push(`${e.source}:${String(e.oldValue)}->${String(e.newValue)}`);
      payloads.push(e);
    },
    ...options,
  });
  return { api, el, events, payloads };
}

describe('undo history and data replacement', () => {
  it('setRowData drops a step whose cell got a newer value (with getRowId)', () => {
    const { api, el, events } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    expect(api.canUndo()).toBe(true);
    const next = [{ id: 'r1', name: 'Server-updated' }];
    api.setRowData(next);
    expect(api.canUndo()).toBe(false);
    expect(api.canRedo()).toBe(false);
    expect(api.undoCellEditing()).toBe(false);
    expect(next[0]!.name).toBe('Server-updated');
    expect(events).toEqual(['edit:Apple->Avocado']);
    api.destroy();
  });

  it('setRowData without getRowId drops steps that do not match another dataset', () => {
    const { api, el } = grid({ rowData: [{ name: 'Apple' }, { name: 'Banana' }] });
    editCell(el, 0, 'name', 'Avocado');
    const next = [{ name: 'Xylophone' }, { name: 'Yak' }];
    api.setRowData(next);
    expect(api.canUndo()).toBe(false);
    expect(api.undoCellEditing()).toBe(false);
    expect(next.map((r) => r.name)).toEqual(['Xylophone', 'Yak']);
    api.destroy();
  });

  it('drops stale redo steps too', () => {
    const { api, el } = grid({ rowData: [{ name: 'Apple' }] });
    editCell(el, 0, 'name', 'Avocado');
    expect(api.undoCellEditing()).toBe(true);
    expect(api.canRedo()).toBe(true);
    const next = [{ name: 'Xylophone' }];
    api.setRowData(next);
    expect(api.canRedo()).toBe(false);
    expect(api.redoCellEditing()).toBe(false);
    expect(next[0]!.name).toBe('Xylophone');
    api.destroy();
  });

  it('a new rowData option drops steps whose cells changed', () => {
    const { api, el } = grid({ rowData: [{ name: 'Apple' }] });
    editCell(el, 0, 'name', 'Avocado');
    const next = [{ name: 'Xylophone' }];
    api.updateOptions({ rowData: next });
    expect(api.canUndo()).toBe(false);
    expect(api.undoCellEditing()).toBe(false);
    expect(next[0]!.name).toBe('Xylophone');
    api.destroy();
  });

  it('a server-side refetch clears the history', async () => {
    let serverName = 'Apple';
    const { api, el } = grid({
      rowModelType: 'serverSide',
      getRowId: ({ data }) => data.id!,
      serverSideDatasource: {
        getRows: async () => ({ rows: [{ id: 'r1', name: serverName }], totalRows: 1 }),
      },
    });
    const flush = () => new Promise((r) => setTimeout(r, 0));
    await flush();
    editCell(el, 0, 'name', 'Avocado');
    expect(api.canUndo()).toBe(true);
    serverName = 'Server-updated';
    api.refreshServerSide();
    await flush();
    expect(api.canUndo()).toBe(false);
    expect(api.undoCellEditing()).toBe(false);
    expect(api.getRowNode('r1')?.data.name).toBe('Server-updated');
    api.destroy();
  });

  it('a transaction keeps the history of cells it did not change', () => {
    const rows = [
      { id: 'r1', name: 'Apple' },
      { id: 'r2', name: 'Banana' },
    ];
    const { api, el } = grid({ rowData: rows, getRowId: ({ data }) => data.id! });
    editCell(el, 0, 'name', 'Avocado');
    api.applyTransaction({ add: [{ id: 'r3', name: 'Cherry' }] });
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getRowNode('r1')?.data.name).toBe('Apple');
    api.destroy();
  });
});

describe('undo and redo skip cells that changed after the edit', () => {
  it('undo leaves a value written by a transaction after the edit', () => {
    const { api, el, events } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    api.applyTransaction({ update: [{ id: 'r1', name: 'Server-updated' }] });
    expect(api.undoCellEditing()).toBe(false);
    expect(api.getRowNode('r1')?.data.name).toBe('Server-updated');
    expect(events).toEqual(['edit:Apple->Avocado']);
    api.destroy();
  });

  it('undoes the cells of a step that still hold the edited value and skips the rest', () => {
    const { api, el, events } = grid({
      rowData: [{ id: 'r1', name: 'Apple', qty: 1 }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    editCell(el, 0, 'qty', '5');
    api.applyTransaction({ update: [{ id: 'r1', name: 'Avocado', qty: 9 }] });
    // The qty edit is stale: nothing happens for it
    expect(api.undoCellEditing()).toBe(false);
    expect(api.getRowNode('r1')?.data.qty).toBe(9);
    // The name edit still holds: it is undone
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getRowNode('r1')?.data.name).toBe('Apple');
    expect(events).toEqual(['edit:Apple->Avocado', 'edit:1->5', 'undo:Avocado->Apple']);
    api.destroy();
  });

  it('redo leaves a value written after the undo', () => {
    const { api, el, events } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    expect(api.undoCellEditing()).toBe(true);
    api.applyTransaction({ update: [{ id: 'r1', name: 'Server-updated' }] });
    expect(api.redoCellEditing()).toBe(false);
    expect(api.getRowNode('r1')?.data.name).toBe('Server-updated');
    expect(events).toEqual(['edit:Apple->Avocado', 'undo:Avocado->Apple']);
    api.destroy();
  });

  it('compares with the value the cell holds after a valueSetter, and reports it as oldValue', () => {
    const { api, el, events } = grid({
      rowData: [{ id: 'r1', name: 'APPLE' }],
      getRowId: ({ data }) => data.id!,
      columnDefs: [
        {
          field: 'name',
          editable: true,
          valueSetter: ({ data, newValue }) => {
            data.name = String(newValue).toUpperCase();
            return true;
          },
        },
      ],
    });
    editCell(el, 0, 'name', 'avocado');
    expect(api.getRowNode('r1')?.data.name).toBe('AVOCADO');
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getRowNode('r1')?.data.name).toBe('APPLE');
    expect(api.redoCellEditing()).toBe(true);
    expect(api.getRowNode('r1')?.data.name).toBe('AVOCADO');
    expect(api.undoCellEditing()).toBe(true);
    expect(events).toEqual([
      'edit:APPLE->avocado',
      'undo:AVOCADO->APPLE',
      'redo:APPLE->avocado',
      'undo:AVOCADO->APPLE',
    ]);
    api.destroy();
  });
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('undo history and controlled (immutable) data', () => {
  /**
   * The React/Vue/Angular pattern: onCellValueChanged puts a copy of the rows into state, which
   * the adapter sends back as a new rowData.
   */
  function controlled(withRowId: boolean) {
    let rows: Fruit[] = withRowId
      ? [
          { id: 'r1', name: 'Apple' },
          { id: 'r2', name: 'Banana' },
        ]
      : [{ name: 'Apple' }, { name: 'Banana' }];
    const events: string[] = [];
    const el = host();
    const api: GridApi<Fruit> = createGrid<Fruit>(el, {
      columnDefs: [{ field: 'name', editable: true }],
      rowData: rows,
      ...(withRowId ? { getRowId: ({ data }: { data: Fruit }) => data.id! } : {}),
      onCellValueChanged: (e) => {
        events.push(`${e.source}:${String(e.oldValue)}->${String(e.newValue)}`);
        rows = rows.map((r) => ({ ...r }));
        api.updateOptions({ rowData: rows });
      },
    });
    return { api, el, events, rows: () => rows };
  }

  for (const withRowId of [true, false]) {
    it(`keeps undo and redo working when each change sends copied rows (getRowId: ${withRowId})`, () => {
      const { api, el, events, rows } = controlled(withRowId);
      editCell(el, 0, 'name', 'Avocado');
      expect(api.canUndo()).toBe(true);
      expect(api.undoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Apple');
      expect(api.canRedo()).toBe(true);
      expect(api.redoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Avocado');
      expect(api.undoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Apple');
      expect(events).toEqual([
        'edit:Apple->Avocado',
        'undo:Avocado->Apple',
        'redo:Apple->Avocado',
        'undo:Avocado->Apple',
      ]);
      api.destroy();
    });
  }

  for (const withRowId of [true, false]) {
    it(`keeps every step of a cell edited twice when copied rows come back (getRowId: ${withRowId})`, () => {
      const { api, el, events, rows } = controlled(withRowId);
      editCell(el, 0, 'name', 'Avocado');
      editCell(el, 0, 'name', 'Apricot');
      expect(api.undoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Avocado');
      expect(api.undoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Apple');
      expect(api.canUndo()).toBe(false);
      expect(api.redoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Avocado');
      expect(api.redoCellEditing()).toBe(true);
      expect(rows()[0]!.name).toBe('Apricot');
      expect(events).toEqual([
        'edit:Apple->Avocado',
        'edit:Avocado->Apricot',
        'undo:Apricot->Avocado',
        'undo:Avocado->Apple',
        'redo:Apple->Avocado',
        'redo:Avocado->Apricot',
      ]);
      api.destroy();
    });
  }

  it('setRowData with copies keeps both steps of a cell edited twice, also after undoing both', () => {
    let rows = [{ id: 'r1', name: 'Apple' }];
    const { api, el } = grid({ rowData: rows, getRowId: ({ data }) => data.id! });
    editCell(el, 0, 'name', 'Avocado');
    editCell(el, 0, 'name', 'Apricot');
    rows = rows.map((r) => ({ ...r }));
    api.setRowData(rows);
    expect(api.undoCellEditing()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(rows[0]!.name).toBe('Apple');
    rows = rows.map((r) => ({ ...r }));
    api.setRowData(rows);
    expect(api.redoCellEditing()).toBe(true);
    expect(api.redoCellEditing()).toBe(true);
    expect(rows[0]!.name).toBe('Apricot');
    api.destroy();
  });

  it('setRowData with a newer value drops every step of a cell edited twice', () => {
    const { api, el } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    editCell(el, 0, 'name', 'Apricot');
    const next = [{ id: 'r1', name: 'Server-updated' }];
    api.setRowData(next);
    expect(api.canUndo()).toBe(false);
    expect(next[0]!.name).toBe('Server-updated');
    api.destroy();
  });

  it('setRowData with copied rows keeps the history and undo writes into the copy', () => {
    const rows = [{ id: 'r1', name: 'Apple' }];
    const { api, el } = grid({ rowData: rows, getRowId: ({ data }) => data.id! });
    editCell(el, 0, 'name', 'Avocado');
    const copies = rows.map((r) => ({ ...r }));
    api.setRowData(copies);
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(copies[0]!.name).toBe('Apple');
    api.destroy();
  });

  it('setRowData keeps the steps whose cells still hold their value and drops the rest', () => {
    const rows = [
      { id: 'r1', name: 'Apple' },
      { id: 'r2', name: 'Banana' },
    ];
    const { api, el, events } = grid({ rowData: rows, getRowId: ({ data }) => data.id! });
    editCell(el, 0, 'name', 'Avocado');
    editCell(el, 1, 'name', 'Blueberry');
    const next = [
      { id: 'r1', name: 'Avocado' },
      { id: 'r2', name: 'Server-updated' },
    ];
    api.setRowData(next);
    // The r2 step is gone, so one undo reaches the r1 step
    expect(api.undoCellEditing()).toBe(true);
    expect(next.map((r) => r.name)).toEqual(['Apple', 'Server-updated']);
    expect(api.canUndo()).toBe(false);
    expect(events).toEqual([
      'edit:Apple->Avocado',
      'edit:Banana->Blueberry',
      'undo:Avocado->Apple',
    ]);
    api.destroy();
  });

  it('setRowData drops steps for rows that left the data', () => {
    const { api, el } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    api.setRowData([{ id: 'r2', name: 'Avocado' }]);
    expect(api.canUndo()).toBe(false);
    api.destroy();
  });

  it('a getRowId with a new identity but the same ids keeps the history', () => {
    const { api, el } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    api.updateOptions({ getRowId: ({ data }) => data.id! });
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getRowNode('r1')?.data.name).toBe('Apple');
    api.destroy();
  });

  it('a getRowId that gives other ids drops the history', () => {
    const { api, el } = grid({
      rowData: [{ id: 'r1', name: 'Apple' }],
      getRowId: ({ data }) => data.id!,
    });
    editCell(el, 0, 'name', 'Avocado');
    api.updateOptions({ getRowId: ({ data }) => `k-${data.id}` });
    expect(api.canUndo()).toBe(false);
    api.destroy();
  });
});

describe('undo compares array and object values by content', () => {
  interface Place {
    id: string;
    lat: number;
    lng: number;
  }

  it('undoes and redoes a column whose valueGetter builds a new array on each call', () => {
    const el = host();
    const rows: Place[] = [{ id: 'p1', lat: 1, lng: 2 }];
    const api = createGrid<Place>(el, {
      rowData: rows,
      getRowId: ({ data }) => data.id,
      columnDefs: [
        {
          colId: 'pos',
          headerName: 'Position',
          editable: true,
          valueGetter: ({ data }) => [data.lat, data.lng],
          valueSetter: ({ data, newValue }) => {
            const [lat, lng] = String(newValue).split(',').map(Number);
            data.lat = lat!;
            data.lng = lng!;
            return true;
          },
        },
      ],
    });
    editCell(el, 0, 'pos', '3,4');
    expect(rows[0]).toMatchObject({ lat: 3, lng: 4 });
    expect(api.undoCellEditing()).toBe(true);
    expect(rows[0]).toMatchObject({ lat: 1, lng: 2 });
    expect(api.redoCellEditing()).toBe(true);
    expect(rows[0]).toMatchObject({ lat: 3, lng: 4 });
    // Deep copies of the rows keep the step as well
    api.setRowData(rows.map((r) => ({ ...r })));
    expect(api.canUndo()).toBe(true);
    api.destroy();
  });

  it('a cell holding an object keeps its step when the rows are deep-copied', () => {
    interface Item {
      id: string;
      meta: { tags: string[] };
    }
    const el = host();
    let rows: Item[] = [{ id: 'i1', meta: { tags: ['a'] } }];
    const api = createGrid<Item>(el, {
      rowData: rows,
      getRowId: ({ data }) => data.id,
      columnDefs: [
        {
          field: 'meta',
          editable: true,
          valueSetter: ({ data, newValue }) => {
            data.meta =
              typeof newValue === 'string' ? { tags: [newValue] } : (newValue as Item['meta']);
            return true;
          },
        },
      ],
    });
    editCell(el, 0, 'meta', 'b');
    expect(rows[0]!.meta).toEqual({ tags: ['b'] });
    rows = structuredClone(rows);
    api.setRowData(rows);
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(rows[0]!.meta).toEqual({ tags: ['a'] });
    api.destroy();
  });
});

describe('undo history and server-side loads', () => {
  it('a bad server response keeps the history of the rows still shown', async () => {
    let bad = false;
    const { api, el } = grid({
      rowModelType: 'serverSide',
      getRowId: ({ data }) => data.id!,
      serverSideDatasource: {
        getRows: async () =>
          bad
            ? { rows: null as unknown as Fruit[], totalRows: 1 }
            : { rows: [{ id: 'r1', name: 'Apple' }], totalRows: 1 },
      },
    });
    await flush();
    editCell(el, 0, 'name', 'Avocado');
    bad = true;
    api.refreshServerSide();
    await flush();
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getRowNode('r1')?.data.name).toBe('Apple');
    api.destroy();
  });

  it('switching back to client-side rows clears the history', async () => {
    const { api, el } = grid({
      rowModelType: 'serverSide',
      getRowId: ({ data }) => data.id!,
      serverSideDatasource: {
        getRows: async () => ({ rows: [{ id: 'r1', name: 'Apple' }], totalRows: 1 }),
      },
    });
    await flush();
    editCell(el, 0, 'name', 'Avocado');
    expect(api.canUndo()).toBe(true);
    api.updateOptions({ rowModelType: 'clientSide', rowData: [{ id: 'r1', name: 'Avocado' }] });
    expect(api.canUndo()).toBe(false);
    api.destroy();
  });
});

describe('undo history and a cursor datasource', () => {
  let frames: FrameRequestCallback[] = [];
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await flush();
      for (let j = 0; j < 5 && frames.length; j++) {
        const run = frames;
        frames = [];
        for (const cb of run) cb(0);
      }
    }
  };

  beforeEach(() => {
    frames = [];
    let id = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return ++id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  function cursorGrid(opts: { badReset?: () => boolean } = {}) {
    const all: Fruit[] = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, name: `F${i}` }));
    const ds: CursorDatasource<Fruit> = {
      getRowsAfter: async (req) => {
        if (!req.cursor && opts.badReset?.()) {
          return { rows: null as unknown as Fruit[], nextCursor: null };
        }
        const start = req.cursor ? Number(req.cursor) : 0;
        const page = all.slice(start, start + req.pageSize);
        const end = start + page.length;
        return { rows: page, nextCursor: end < all.length ? String(end) : null };
      },
    };
    const { api, el } = grid({
      rowData: [],
      rowModelType: 'serverSide',
      serverSideDatasource: ds,
      getRowId: ({ data }) => data.id!,
      rowHeight: 40,
      paginationPageSize: 25,
      virtualization: { enabled: true, overscan: 4, threshold: 10 },
    });
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    const scrollToEnd = async () => {
      viewport.scrollTop = api.getDisplayedRows().length * 40;
      viewport.dispatchEvent(new Event('scroll'));
      await settle();
    };
    return { api, el, scrollToEnd };
  }

  it('loading more rows keeps the history', async () => {
    const { api, el, scrollToEnd } = cursorGrid();
    await settle();
    editCell(el, 0, 'name', 'Avocado');
    expect(api.canUndo()).toBe(true);
    await scrollToEnd();
    expect(api.getDisplayedRows().length).toBe(50);
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(api.getRowNode('r0')?.data.name).toBe('F0');
    api.destroy();
  });

  it('a reset (new sort, filter or search) clears the history', async () => {
    const { api, el } = cursorGrid();
    await settle();
    editCell(el, 0, 'name', 'Avocado');
    expect(api.canUndo()).toBe(true);
    api.refreshServerSide();
    await settle();
    expect(api.canUndo()).toBe(false);
    api.destroy();
  });

  it('a bad response to a reset keeps the history', async () => {
    let bad = false;
    const { api, el } = cursorGrid({ badReset: () => bad });
    await settle();
    editCell(el, 0, 'name', 'Avocado');
    bad = true;
    api.refreshServerSide();
    await settle();
    expect(api.canUndo()).toBe(true);
    api.destroy();
  });
});
