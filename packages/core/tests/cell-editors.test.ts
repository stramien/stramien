import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CellEditorComponentParams,
  type ColDef,
  type ComponentMountAdapter,
  createGrid,
  type GridApi,
  type GridOptions,
} from '../src/index.js';
import { grid } from './fixtures/device-tree.js';
import { COLS, makeHost, PRODUCTS, type Product } from './fixtures/products.js';

interface Setting {
  path: string[];
  type: 'number' | 'boolean' | 'string' | 'enum' | 'list';
  desired: unknown;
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

const settings = (): Setting[] => [
  { path: ['security', 'passcodeMinLength'], type: 'number', desired: 8 },
  { path: ['security', 'requireEncryption'], type: 'boolean', desired: true },
  { path: ['network', 'wifi', 'managedSsid'], type: 'string', desired: 'Corp-8021X' },
  { path: ['network', 'mode'], type: 'enum', desired: 2 },
  { path: ['network', 'sim', 'allowedCarriers'], type: 'list', desired: ['KPN'] },
];

const desiredCol: ColDef<Setting> = {
  field: 'desired',
  headerName: 'Desired',
  editable: true,
  cellEditor: ({ data }) =>
    data.type === 'boolean'
      ? 'checkbox'
      : data.type === 'number'
        ? 'number'
        : data.type === 'enum'
          ? 'select'
          : data.type === 'list'
            ? 'tags'
            : 'text',
  cellEditorParams: ({ data }) => ({
    ariaLabel: `Desired ${data.path.join('.')}`,
    ...(data.type === 'number' ? { min: 4, max: 16 } : {}),
    ...(data.type === 'enum'
      ? {
          values: [
            { value: 1, label: 'Low' },
            { value: 2, label: 'High' },
          ],
        }
      : {}),
  }),
  valueFormatter: ({ value }) => (Array.isArray(value) ? value.join(', ') : String(value ?? '')),
};

/** A vanilla tags editor: comma-separated text in, string[] out. */
function tagsEditor(params: CellEditorComponentParams<Setting, unknown>) {
  const input = document.createElement('input');
  input.className = 'tags-input';
  input.value = (params.value as string[]).join(',');
  input.addEventListener('input', () =>
    params.setValue(
      input.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
  return input;
}

function policyGrid(extra: Partial<GridOptions<Setting>> = {}) {
  const el = host();
  const changes: Array<{ id: string; newValue: unknown; source: string }> = [];
  const api = createGrid<Setting>(el, {
    rowData: settings(),
    getRowId: ({ data }) => data.path.join('.'),
    treeData: true,
    getDataPath: (d) => d.path,
    groupDefaultExpanded: -1,
    columnDefs: [desiredCol],
    cellEditors: { tags: tagsEditor },
    onCellValueChanged: (e) =>
      changes.push({ id: e.node.id, newValue: e.newValue, source: e.source }),
    ...extra,
  });
  const cell = (rowId: string, colId = 'desired') =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, changes, cell };
}

const key = (target: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));

const dataOf = (api: GridApi<Setting>, id: string) => api.getRowNode(id)!.data;

describe('per-row cell editors', () => {
  it('picks the editor and its params per row and commits typed values', () => {
    const { api, changes, cell } = policyGrid();

    api.startEditingCell({ rowId: 'security.passcodeMinLength', colId: 'desired' });
    const num = cell('security.passcodeMinLength').querySelector<HTMLInputElement>('input')!;
    expect(num.type).toBe('number');
    expect(num.min).toBe('4');
    expect(num.max).toBe('16');
    expect(num.getAttribute('aria-label')).toBe('Desired security.passcodeMinLength');
    num.value = '12';
    key(num, 'Enter');
    expect(dataOf(api, 'security.passcodeMinLength').desired).toBe(12);
    expect(changes.at(-1)).toEqual({
      id: 'security.passcodeMinLength',
      newValue: 12,
      source: 'edit',
    });

    api.startEditingCell({ rowId: 'network.wifi.managedSsid', colId: 'desired' });
    const text = cell('network.wifi.managedSsid').querySelector<HTMLInputElement>('input')!;
    expect(text.type).toBe('text');
    text.value = 'Guest';
    key(text, 'Enter');
    expect(dataOf(api, 'network.wifi.managedSsid').desired).toBe('Guest');
    api.destroy();
  });

  it('keeps group rows non-editable', () => {
    const { api, cell, el } = policyGrid();
    const groupId = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id^="__st_tree_group__"]',
    )!.dataset.stRowId!;
    expect(cell(groupId).classList.contains('st-cell-editable')).toBe(false);
    api.startEditingCell({ rowId: groupId, colId: 'desired' });
    expect(cell(groupId).querySelector('input, select')).toBeNull();
    expect(cell(groupId).querySelector('.st-cell-checkbox')).toBeNull();
    api.destroy();
  });

  it('commits typed select options', () => {
    const { api, changes, cell } = policyGrid();
    api.startEditingCell({ rowId: 'network.mode', colId: 'desired' });
    const select = cell('network.mode').querySelector<HTMLSelectElement>('select')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['Low', 'High']);
    expect(select.selectedIndex).toBe(1);
    select.dispatchEvent(new Event('pointerdown'));
    select.selectedIndex = 0;
    select.dispatchEvent(new Event('change'));
    expect(dataOf(api, 'network.mode').desired).toBe(1);
    expect(changes.at(-1)?.newValue).toBe(1);
    api.destroy();
  });
});

describe('checkbox cells', () => {
  it('show a checkbox that toggles on click without an edit state, with undo/redo', () => {
    const { api, changes, cell } = policyGrid();
    const id = 'security.requireEncryption';
    const box = cell(id).querySelector<HTMLInputElement>('.st-cell-checkbox')!;
    expect(box).not.toBeNull();
    expect(box.checked).toBe(true);
    expect(box.getAttribute('aria-label')).toBe('Desired security.requireEncryption');

    box.click();
    expect(dataOf(api, id).desired).toBe(false);
    expect(changes.at(-1)).toEqual({ id, newValue: false, source: 'edit' });
    expect(cell(id).classList.contains('st-cell-editing')).toBe(false);
    expect(cell(id).querySelector<HTMLInputElement>('.st-cell-checkbox')!.checked).toBe(false);
    expect(document.activeElement).toBe(cell(id));

    expect(api.undoCellEditing()).toBe(true);
    expect(dataOf(api, id).desired).toBe(true);
    expect(changes.at(-1)?.source).toBe('undo');
    expect(api.redoCellEditing()).toBe(true);
    expect(dataOf(api, id).desired).toBe(false);
    api.destroy();
  });

  it('toggle with Space, Enter and F2 on the focused cell, before row selection', () => {
    const onSelectionChanged = vi.fn();
    const { api, cell } = policyGrid({ rowSelection: 'multiple', onSelectionChanged });
    const id = 'security.requireEncryption';
    cell(id).focus();
    key(cell(id), ' ');
    expect(dataOf(api, id).desired).toBe(false);
    key(cell(id), 'Enter');
    expect(dataOf(api, id).desired).toBe(true);
    key(cell(id), 'F2');
    expect(dataOf(api, id).desired).toBe(false);
    expect(onSelectionChanged).not.toHaveBeenCalled();
    expect(cell(id).classList.contains('st-cell-editing')).toBe(false);
    api.destroy();
  });

  it('a click on the checkbox does not reach row click handlers', () => {
    const onRowClicked = vi.fn();
    const onCellClicked = vi.fn();
    const { api, cell } = policyGrid({ onRowClicked, onCellClicked });
    cell('security.requireEncryption')
      .querySelector<HTMLInputElement>('.st-cell-checkbox')!
      .click();
    expect(onRowClicked).not.toHaveBeenCalled();
    expect(onCellClicked).not.toHaveBeenCalled();
    api.destroy();
  });

  it('run the validator and keep the value when it rejects the toggle', () => {
    const { api, cell, el } = policyGrid({
      columnDefs: [
        { ...desiredCol, validator: ({ value }) => (value === false ? 'Required' : null) },
      ],
    });
    const id = 'security.requireEncryption';
    cell(id).querySelector<HTMLInputElement>('.st-cell-checkbox')!.click();
    expect(dataOf(api, id).desired).toBe(true);
    expect(cell(id).querySelector<HTMLInputElement>('.st-cell-checkbox')!.checked).toBe(true);
    expect(el.querySelector('[aria-live]')?.textContent).toContain('Required');
    api.destroy();
  });

  it('booleanColumn-style cells with a renderer toggle on double-click', () => {
    const el = host();
    const rows = [{ id: 1, on: false }];
    const api = createGrid(el, {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        {
          field: 'on',
          dataType: 'boolean',
          editable: true,
          cellRenderer: ({ value }) => (value ? 'yes' : 'no'),
        },
      ],
    });
    const c = el.querySelector<HTMLElement>('.st-body-viewport .st-cell[data-st-col-id="on"]')!;
    expect(c.textContent).toBe('no');
    c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(rows[0]!.on).toBe(true);
    expect(el.querySelector('.st-body-viewport .st-cell[data-st-col-id="on"]')!.textContent).toBe(
      'yes',
    );
    api.destroy();
  });

  it('follow the row when a live update changes its value type', () => {
    const { api, cell } = policyGrid();
    const id = 'network.wifi.managedSsid';
    expect(cell(id).querySelector('.st-cell-checkbox')).toBeNull();
    api.applyTransaction({
      update: [{ path: ['network', 'wifi', 'managedSsid'], type: 'boolean', desired: true }],
    });
    expect(cell(id).querySelector<HTMLInputElement>('.st-cell-checkbox')?.checked).toBe(true);
    api.destroy();
  });
});

describe('custom editors', () => {
  it('mount a named vanilla editor and commit its typed value', () => {
    const { api, changes, cell } = policyGrid();
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    const input = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    expect(document.activeElement).toBe(input);
    input.value = 'KPN, Vodafone NL';
    input.dispatchEvent(new Event('input'));
    key(input, 'Enter');
    expect(dataOf(api, id).desired).toEqual(['KPN', 'Vodafone NL']);
    expect(changes.at(-1)?.newValue).toEqual(['KPN', 'Vodafone NL']);
    expect(cell(id).textContent).toBe('KPN, Vodafone NL');
    api.destroy();
  });

  it('write nothing when the editor never set a value, and cancel on Escape', () => {
    const { api, changes, cell } = policyGrid();
    const id = 'network.sim.allowedCarriers';
    const before = dataOf(api, id).desired;
    api.startEditingCell({ rowId: id, colId: 'desired' });
    key(cell(id).querySelector<HTMLInputElement>('.tags-input')!, 'Enter');
    expect(dataOf(api, id).desired).toBe(before);

    api.startEditingCell({ rowId: id, colId: 'desired' });
    const input = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    input.value = 'X';
    input.dispatchEvent(new Event('input'));
    key(input, 'Escape');
    expect(dataOf(api, id).desired).toBe(before);
    expect(changes).toHaveLength(0);
    expect(cell(id).querySelector('.tags-input')).toBeNull();
    api.destroy();
  });

  it('let the editor keep Enter by stopping its propagation, and commit via stopEditing', () => {
    let params: CellEditorComponentParams<Setting, unknown> | undefined;
    const keepEnter = (p: CellEditorComponentParams<Setting, unknown>) => {
      params = p;
      const input = document.createElement('input');
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.stopPropagation();
          p.setValue([...(p.value as string[]), input.value]);
        }
      });
      return input;
    };
    const { api, cell } = policyGrid({ cellEditors: { tags: keepEnter } });
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    const input = cell(id).querySelector<HTMLInputElement>('input')!;
    input.value = 'Odido';
    key(input, 'Enter');
    expect(cell(id).classList.contains('st-cell-editing')).toBe(true);
    expect(params!.stopEditing()).toBe(true);
    expect(dataOf(api, id).desired).toEqual(['KPN', 'Odido']);
    api.destroy();
  });

  it('show validator errors and stay open', () => {
    const { api, cell } = policyGrid({
      columnDefs: [
        {
          ...desiredCol,
          validator: ({ value }) =>
            Array.isArray(value) && value.length === 0 ? 'Pick one' : null,
        },
      ],
    });
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    const input = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    input.value = '';
    input.dispatchEvent(new Event('input'));
    key(input, 'Enter');
    expect(cell(id).querySelector('.st-cell-editor-error')?.textContent).toBe('Pick one');
    expect(cell(id).classList.contains('st-cell-editing')).toBe(true);
    api.destroy();
  });

  it('accept { component } and a vanilla instance with getValue and destroy', () => {
    const destroy = vi.fn();
    const editor = () => {
      const element = document.createElement('div');
      element.tabIndex = 0;
      return { element, getValue: () => ['fixed'], destroy };
    };
    const { api, cell } = policyGrid({
      columnDefs: [{ ...desiredCol, cellEditor: { component: editor } }],
    });
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    api.stopEditing();
    expect(dataOf(api, id).desired).toEqual(['fixed']);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(cell(id).classList.contains('st-cell-editing')).toBe(false);
    api.destroy();
  });

  it('commit when focus leaves the cell', async () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    hosts.push(outside);
    const { api, cell } = policyGrid();
    const id = 'network.sim.allowedCarriers';
    // Editing started from elsewhere (e.g. a toolbar button): the editor still gets focus
    outside.focus();
    api.startEditingCell({ rowId: id, colId: 'desired' });
    const input = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    expect(document.activeElement).toBe(input);
    input.value = 'A,B';
    input.dispatchEvent(new Event('input'));
    outside.focus();
    await new Promise((r) => setTimeout(r, 0));
    expect(dataOf(api, id).desired).toEqual(['A', 'B']);
    api.destroy();
  });

  it('keep the unsaved value through a live update of the row', () => {
    const { api, cell } = policyGrid();
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    const input = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    input.value = 'A,B';
    input.dispatchEvent(new Event('input'));
    api.applyTransaction({
      update: [{ path: ['network', 'sim', 'allowedCarriers'], type: 'list', desired: ['KPN'] }],
      add: [{ path: ['security', 'camera'], type: 'boolean', desired: false }],
    });
    const resumed = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    expect(resumed).not.toBeNull();
    expect(resumed.value).toBe('A,B');
    key(resumed, 'Enter');
    expect(dataOf(api, id).desired).toEqual(['A', 'B']);
    api.destroy();
  });

  it('take new data while open and untouched, and never write the old value back', () => {
    const { api, changes, cell } = policyGrid();
    const id = 'network.sim.allowedCarriers';
    const ssid = 'network.wifi.managedSsid';
    const fresh = () =>
      settings().map((r) =>
        r.type === 'list'
          ? { ...r, desired: ['Odido'] }
          : r.type === 'string'
            ? { ...r, desired: 'Corp-2' }
            : r,
      );

    // Custom editor: a full re-render suspends and resumes the edit
    api.startEditingCell({ rowId: id, colId: 'desired' });
    api.updateOptions({ rowData: fresh(), columnDefs: [{ ...desiredCol }] });
    const tags = cell(id).querySelector<HTMLInputElement>('.tags-input')!;
    expect(tags.value).toBe('Odido');
    key(tags, 'Enter');
    expect(dataOf(api, id).desired).toEqual(['Odido']);

    // Built-in text editor
    api.startEditingCell({ rowId: ssid, colId: 'desired' });
    api.updateOptions({ rowData: fresh(), columnDefs: [{ ...desiredCol }] });
    api.updateOptions({
      rowData: settings().map((r) => (r.type === 'string' ? { ...r, desired: 'Corp-3' } : r)),
      columnDefs: [{ ...desiredCol }],
    });
    const text = cell(ssid).querySelector<HTMLInputElement>('input')!;
    expect(text.value).toBe('Corp-3');
    key(text, 'Enter');
    expect(dataOf(api, ssid).desired).toBe('Corp-3');
    expect(changes).toHaveLength(0);
    api.destroy();
  });

  it('go through the framework adapter when it can mount the editor', () => {
    const mounted: CellEditorComponentParams<Setting, unknown>[] = [];
    const destroy = vi.fn();
    const FrameworkEditor = { framework: true };
    const adapter: ComponentMountAdapter = {
      canMount: () => false,
      mount: () => ({ destroy: () => {} }),
      canMountEditor: (editor, name) => editor === FrameworkEditor || name === 'tpl',
      mountEditor: (container, _editor, params) => {
        mounted.push(params);
        const input = document.createElement('input');
        container.appendChild(input);
        return { destroy };
      },
    };
    const { api } = policyGrid({
      componentMountAdapter: adapter,
      cellEditors: { tags: FrameworkEditor },
    });
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    expect(mounted).toHaveLength(1);
    expect(mounted[0]!.editorName).toBe('tags');
    expect(mounted[0]!.editorParams.ariaLabel).toBe('Desired network.sim.allowedCarriers');
    mounted[0]!.setValue(['Z']);
    expect(mounted[0]!.stopEditing()).toBe(true);
    expect(dataOf(api, id).desired).toEqual(['Z']);
    expect(destroy).toHaveBeenCalledTimes(1);
    api.destroy();
  });

  it('fall back to the default editor with a warning for an unknown name', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, cell } = policyGrid({ cellEditors: {} });
    const id = 'network.sim.allowedCarriers';
    api.startEditingCell({ rowId: id, colId: 'desired' });
    expect(cell(id).querySelector<HTMLInputElement>('input.st-cell-editor-input')).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Unknown cell editor "tags"'));
    warn.mockRestore();
    api.destroy();
  });
});

function bodyCell(el: HTMLElement, rowId: string, colId: string): HTMLElement {
  return el.querySelector(
    `.st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
  ) as HTMLElement;
}

describe('date editor', () => {
  it('opens with the local date and keeps Date values as Dates', () => {
    const el = host();
    const row = { d: new Date(2024, 0, 15) };
    const api = createGrid(el, {
      columnDefs: [{ field: 'd', dataType: 'date', editable: true }],
      rowData: [row],
    });
    api.startEditingCell({ rowId: '0', colId: 'd' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    expect(input.type).toBe('date');
    expect(input.value).toBe('2024-01-15');
    input.value = '2024-02-01';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(row.d).toBeInstanceOf(Date);
    expect([row.d.getFullYear(), row.d.getMonth(), row.d.getDate()]).toEqual([2024, 1, 1]);
    api.destroy();
  });
});

describe('select editor', () => {
  it('writes nothing when an empty cell is opened and left, and keeps the values array', () => {
    const el = host();
    const values = ['Open', 'Closed'];
    const onCellValueChanged = vi.fn();
    const row = { status: null as string | null };
    const api = createGrid(el, {
      columnDefs: [
        { field: 'status', editable: true, cellEditor: 'select', cellEditorParams: { values } },
      ],
      rowData: [row],
      onCellValueChanged,
    });
    api.startEditingCell({ rowId: '0', colId: 'status' });
    const select = el.querySelector('.st-cell-editor-select') as HTMLSelectElement;
    expect(select.value).toBe('');
    select.dispatchEvent(new Event('blur'));
    expect(onCellValueChanged).not.toHaveBeenCalled();
    expect(row.status).toBeNull();
    expect(api.canUndo()).toBe(false);
    expect(values).toEqual(['Open', 'Closed']);
    api.destroy();
  });

  it('does not offer the (Blank) set-filter placeholder as a value', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'status', editable: true, filter: 'set' }],
      rowData: [{ status: 'Open' }, { status: null }],
    });
    api.startEditingCell({ rowId: '0', colId: 'status' });
    const select = el.querySelector('.st-cell-editor-select') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['Open']);
    api.destroy();
  });
});

describe('editing across re-renders', () => {
  it('keeps the editor and its typed value through a live data update', () => {
    const el = host();
    const onCellValueChanged = vi.fn();
    const api = createGrid<{ id: number; name: string }>(el, {
      columnDefs: [{ field: 'id' }, { field: 'name', editable: true }],
      rowData: [
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ],
      getRowId: ({ data }) => String(data.id),
      onCellValueChanged,
    });
    api.startEditingCell({ rowId: '2', colId: 'name' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = 'typed';
    // a row is added above: the row order changes, so the body is rebuilt
    api.applyTransaction({ add: [{ id: 3, name: 'c' }], addIndex: 0 });
    const resumed = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    expect(resumed).not.toBeNull();
    expect(resumed.value).toBe('typed');
    expect(document.activeElement).toBe(resumed);
    expect(onCellValueChanged).not.toHaveBeenCalled();
    key(resumed, 'Enter');
    expect(api.getRowNode('2')?.data.name).toBe('typed');
    expect(onCellValueChanged).toHaveBeenCalledTimes(1);
    api.destroy();
  });

  it('keeps focus in the grid when Tab leaves the last editable cell', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'a' }, { field: 'b', editable: true }],
      rowData: [{ a: 1, b: 'x' }],
    });
    api.startEditingCell({ rowId: '0', colId: 'b' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    key(input, 'Tab');
    expect(document.activeElement).toBe(bodyCell(el, '0', 'b'));
    api.destroy();
  });

  it('does not commit or fire callbacks when destroyed while editing', () => {
    const el = host();
    const onCellValueChanged = vi.fn();
    const row = { name: 'a' };
    const api = createGrid(el, {
      columnDefs: [{ field: 'name', editable: true }],
      rowData: [row],
      onCellValueChanged,
    });
    api.startEditingCell({ rowId: '0', colId: 'name' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = 'changed';
    api.destroy();
    input.dispatchEvent(new Event('blur'));
    expect(onCellValueChanged).not.toHaveBeenCalled();
    expect(row.name).toBe('a');
  });
});

describe('singleClickEdit', () => {
  it('starts editing on a single click, with a per-column override', () => {
    const { api, cell } = grid({
      treeData: false,
      singleClickEdit: true,
      columnDefs: [
        { field: 'name', editable: true },
        { field: 'type', editable: true, singleClickEdit: false },
      ],
    });
    cell('d1', 'name')!.click();
    expect(cell('d1', 'name')!.classList.contains('st-cell-editing')).toBe(true);
    api.stopEditing(true);
    cell('d1', 'type')!.click();
    expect(cell('d1', 'type')!.classList.contains('st-cell-editing')).toBe(false);
    api.destroy();
  });
});

describe('inline editing with validation and undo', () => {
  it('supports inline cell editing with validation, cellValueChanged event, and Undo/Redo', () => {
    const el = makeHost();
    const onCellValueChanged = vi.fn();
    const rows = PRODUCTS.map((p) => ({ ...p }));
    const api = createGrid<Product>(el, {
      rowData: rows,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      enableCellChangeFlash: true,
      onCellValueChanged,
    });

    const priceCell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="price"]',
    )!;
    priceCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));

    const input = priceCell.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    expect(input).toBeTruthy();
    expect(input.value).toBe('250');

    // Invalid value triggers validation error and keeps editor open
    input.value = '-10';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(priceCell.querySelector('.st-cell-editor-error')?.textContent).toBe(
      'Price must be >= 0',
    );
    expect(rows[1]!.price).toBe(250);

    // Valid value commits cleanly
    input.value = '300';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(rows[1]!.price).toBe(300);
    expect(onCellValueChanged).toHaveBeenCalledWith(
      expect.objectContaining({
        colId: 'price',
        oldValue: 250,
        newValue: 300,
        source: 'edit',
      }),
    );

    // Undo reverts value
    expect(api.canUndo()).toBe(true);
    expect(api.undoCellEditing()).toBe(true);
    expect(rows[1]!.price).toBe(250);
    expect(api.canRedo()).toBe(true);

    // Redo reapplies value
    expect(api.redoCellEditing()).toBe(true);
    expect(rows[1]!.price).toBe(300);

    api.destroy();
  });
});
