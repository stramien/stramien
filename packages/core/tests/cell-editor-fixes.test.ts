import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CellEditorComponentParams,
  type CellValueChangedEvent,
  createGrid,
  type GridOptions,
} from '../src/index.js';

interface Row {
  id: string;
  name: string | null;
  price: number | null;
  status: string;
}

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(extra: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const changes: CellValueChangedEvent<Row>[] = [];
  const api = createGrid<Row>(el, {
    rowData: [
      { id: 'a', name: 'x', price: 10, status: 'Open' },
      { id: 'b', name: 'y', price: null, status: 'Closed' },
    ],
    getRowId: (p) => p.data.id,
    columnDefs: [
      { field: 'name', editable: true },
      { field: 'price', editable: true, dataType: 'number' },
      {
        field: 'status',
        editable: true,
        cellEditor: 'select',
        cellEditorParams: { values: ['Open', 'Pending', 'Closed'] },
      },
    ],
    onCellValueChanged: (e) => changes.push(e),
    ...extra,
  });
  const cell = (rowId: string, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, changes, cell };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('custom editor calling stopEditing while it mounts', () => {
  it('cancels the edit without a mount error', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let result: boolean | undefined;
    const { api, cell, changes } = setup({
      columnDefs: [
        {
          field: 'name',
          editable: true,
          cellEditor: {
            component: (p: CellEditorComponentParams<Row>) => {
              result = p.stopEditing(true);
              return document.createElement('input');
            },
          },
        },
      ],
    });
    api.startEditingCell({ rowId: 'a', colId: 'name' });
    await flush();
    expect(errors).not.toHaveBeenCalled();
    expect(result).toBe(true);
    expect(cell('a', 'name').classList.contains('st-cell-editing')).toBe(false);
    expect(cell('a', 'name').textContent).toBe('x');
    expect(changes).toHaveLength(0);
    api.destroy();
  });

  it('commits a value set during mount', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { api, cell, changes } = setup({
      columnDefs: [
        {
          field: 'name',
          editable: true,
          cellEditor: {
            component: (p: CellEditorComponentParams<Row>) => {
              p.setValue('from mount');
              p.stopEditing();
              return document.createElement('input');
            },
          },
        },
      ],
    });
    api.startEditingCell({ rowId: 'a', colId: 'name' });
    await flush();
    expect(errors).not.toHaveBeenCalled();
    expect(cell('a', 'name').classList.contains('st-cell-editing')).toBe(false);
    expect(api.getRowNode('a')!.data!.name).toBe('from mount');
    expect(changes).toHaveLength(1);
    api.destroy();
  });
});

describe('select editor', () => {
  it('does not commit while the user browses options with the keyboard', () => {
    const { api, cell, changes } = setup();
    api.startEditingCell({ rowId: 'a', colId: 'status' });
    const select = cell('a', 'status').querySelector<HTMLSelectElement>('select')!;
    // ArrowDown on a closed select (Windows/Linux) changes it and fires 'change' at once
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(changes).toHaveLength(0);
    expect(cell('a', 'status').classList.contains('st-cell-editing')).toBe(true);
    select.selectedIndex = 2;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(changes).toHaveLength(0);
    // Enter commits the option the user ended on
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(changes).toHaveLength(1);
    expect(api.getRowNode('a')!.data!.status).toBe('Closed');
    expect(cell('a', 'status').classList.contains('st-cell-editing')).toBe(false);
    api.destroy();
  });

  it('commits at once when an option is picked with the pointer', () => {
    const { api, cell, changes } = setup();
    api.startEditingCell({ rowId: 'a', colId: 'status' });
    const select = cell('a', 'status').querySelector<HTMLSelectElement>('select')!;
    select.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(changes).toHaveLength(1);
    expect(api.getRowNode('a')!.data!.status).toBe('Pending');
    expect(cell('a', 'status').classList.contains('st-cell-editing')).toBe(false);
    api.destroy();
  });
});

describe('number editor with input the browser cannot parse', () => {
  const badInput = (input: HTMLInputElement) => {
    // jsdom never reports badInput; a browser does for '-', '1e' or '12,5' (Firefox)
    const validity = input.validity;
    Object.defineProperty(input, 'validity', {
      configurable: true,
      get: () =>
        new Proxy(validity, { get: (t, k) => (k === 'badInput' ? true : Reflect.get(t, k)) }),
    });
    input.value = '12,5'; // sanitised to ''
  };

  it('keeps the editor open with an error and writes nothing', () => {
    const { api, cell, changes } = setup();
    api.startEditingCell({ rowId: 'a', colId: 'price' });
    const input = cell('a', 'price').querySelector<HTMLInputElement>('input')!;
    expect(input.type).toBe('number');
    badInput(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(changes).toHaveLength(0);
    expect(api.getRowNode('a')!.data!.price).toBe(10);
    expect(cell('a', 'price').classList.contains('st-cell-editing')).toBe(true);
    const error = cell('a', 'price').querySelector('.st-cell-editor-error');
    expect(error?.textContent).toBe('Enter a valid number');
    expect(input.classList.contains('st-cell-editor-invalid')).toBe(true);
    // The API cannot end it either; cancelling still can
    api.stopEditing();
    expect(changes).toHaveLength(0);
    expect(cell('a', 'price').classList.contains('st-cell-editing')).toBe(true);
    api.stopEditing(true);
    expect(cell('a', 'price').classList.contains('st-cell-editing')).toBe(false);
    expect(api.getRowNode('a')!.data!.price).toBe(10);
    api.destroy();
  });

  it('rejects bad input in an empty cell too', () => {
    const { api, cell, changes } = setup();
    api.startEditingCell({ rowId: 'b', colId: 'price' });
    const input = cell('b', 'price').querySelector<HTMLInputElement>('input')!;
    badInput(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(changes).toHaveLength(0);
    expect(cell('b', 'price').classList.contains('st-cell-editing')).toBe(true);
    expect(cell('b', 'price').querySelector('.st-cell-editor-error')).not.toBeNull();
    api.destroy();
  });

  it('uses the grid locale for the message', () => {
    const { api, cell } = setup({ localeText: { editorInvalidNumber: 'Geen getal' } });
    api.startEditingCell({ rowId: 'a', colId: 'price' });
    const input = cell('a', 'price').querySelector<HTMLInputElement>('input')!;
    badInput(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(cell('a', 'price').querySelector('.st-cell-editor-error')?.textContent).toBe(
      'Geen getal',
    );
    api.destroy();
  });

  it('still commits null when the field is emptied', () => {
    const { api, cell, changes } = setup();
    api.startEditingCell({ rowId: 'a', colId: 'price' });
    const input = cell('a', 'price').querySelector<HTMLInputElement>('input')!;
    input.value = '';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(changes).toHaveLength(1);
    expect(changes[0]!.newValue).toBeNull();
    expect(api.getRowNode('a')!.data!.price).toBeNull();
    expect(cell('a', 'price').classList.contains('st-cell-editing')).toBe(false);
    api.destroy();
  });
});
