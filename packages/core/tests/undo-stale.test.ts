import { afterEach, describe, expect, it } from 'vitest';
import {
  type CellValueChangedEvent,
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
  it('setRowData clears the history (with getRowId), so the newer value is never overwritten', () => {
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

  it('setRowData clears the history without getRowId, so another dataset is not touched', () => {
    const { api, el } = grid({ rowData: [{ name: 'Apple' }, { name: 'Banana' }] });
    editCell(el, 0, 'name', 'Avocado');
    const next = [{ name: 'Xylophone' }, { name: 'Yak' }];
    api.setRowData(next);
    expect(api.canUndo()).toBe(false);
    expect(api.undoCellEditing()).toBe(false);
    expect(next.map((r) => r.name)).toEqual(['Xylophone', 'Yak']);
    api.destroy();
  });

  it('clears the redo history too', () => {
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

  it('a new rowData option clears the history', () => {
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
