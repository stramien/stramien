import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CellValueChangedEvent,
  createGrid,
  type GridApi,
  type GridOptions,
  inferColumnDefs,
  type ResolvedColDef,
  type RowNode,
} from '../src/index.js';
import { getRawCellValue, setFieldValue } from '../src/values/cell-value.js';

// Untrusted JSON: JSON.parse makes "__proto__" an own key instead of setting the prototype
type Row = Record<string, unknown>;
const untrusted = (): Row[] =>
  JSON.parse(
    '[{"id":"a","name":"a","__proto__":{"isAdmin":"x"}},{"id":"b","name":"b"},{"id":"c","name":"c"}]',
  );

function polluted(): boolean {
  return (
    ({} as Record<string, unknown>).isAdmin !== undefined ||
    Object.hasOwn(Object.prototype, 'isAdmin')
  );
}

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  // One failing case must not leak into the next
  delete (Object.prototype as Record<string, unknown>).isAdmin;
  delete (Object.prototype as Record<string, unknown>).score;
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const rows = untrusted();
  const changes: CellValueChangedEvent<Row>[] = [];
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: rows,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name', editable: true },
      { field: '__proto__.isAdmin', colId: 'pp', editable: true, cellEditor: 'text' },
    ],
    onCellValueChanged: (e) => changes.push(e),
    ...options,
  });
  const cell = (rowIndex: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-cell[data-st-row-index="${rowIndex}"][data-st-col-id="${colId}"]`,
    )!;
  return { el, api, rows, changes, cell };
}

describe('prototype pollution through dotted field paths', () => {
  it('inferColumnDefs never infers a __proto__, constructor or prototype column', () => {
    const rows = JSON.parse(
      '[{"name":"a","__proto__":{"isAdmin":"x"},"constructor":{"prototype":"y"},' +
        '"meta":{"__proto__":"z","constructor":"w","prototype":"v","ok":1}},{"name":"b"}]',
    );
    const fields = inferColumnDefs(rows).map((d) => (d as { field?: string }).field);
    expect(fields).toEqual(['name', 'meta.ok']);
  });

  it('grouping by a __proto__ column does not write to Object.prototype', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup();
    api.setRowGroupColumns(['pp']);
    expect(polluted()).toBe(false);
  });

  it('an edit of a __proto__ column is ignored and fires no change event', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, cell, changes, rows } = setup();
    api.startEditingCell({ rowId: 'b', colId: 'pp' });
    const input = cell(1, 'pp').querySelector<HTMLInputElement>('input');
    expect(input).not.toBeNull();
    input!.value = 'pwn';
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    api.stopEditing(false);
    expect(polluted()).toBe(false);
    expect(Object.getPrototypeOf(rows[1])).toBe(Object.prototype);
    expect(changes).toHaveLength(0);
    expect(api.canUndo()).toBe(false);
  });

  it('a paste into a __proto__ column does not write to Object.prototype', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, cell, changes } = setup({ cellSelection: true });
    const target = cell(1, 'pp');
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => 'pwn' } });
    target.dispatchEvent(ev);
    expect(polluted()).toBe(false);
    expect(changes).toHaveLength(0);
    expect(api.canUndo()).toBe(false);
  });

  it('a fill-handle drag down a __proto__ column does not write to Object.prototype', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el, cell } = setup({ cellSelection: { handle: { mode: 'fill' } } });
    // Row a has an own __proto__ object; a fill copies its value down onto rows b and c
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'pp', endColId: 'pp' });
    const handle = el.querySelector<HTMLElement>('.st-fill-handle');
    expect(handle).not.toBeNull();
    handle!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    const target = cell(2, 'pp');
    target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(polluted()).toBe(false);
  });

  function treeGrid(treeField: string, aggField: string) {
    const rows: Row[] = JSON.parse(
      '[{"id":"1","name":"API","path":["Eng","API"],"__proto__":{"isAdmin":"API","score":1}},' +
        '{"id":"2","name":"Auth","path":["Eng","Auth"],"__proto__":{"isAdmin":"Auth","score":2}}]',
    );
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Row>(el, {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: treeField, colId: 'tree' },
        { field: aggField, colId: 'agg', aggFunc: 'sum' },
      ],
      treeData: true,
      getDataPath: (d) => d.path as string[],
      treeColumnId: 'tree',
      groupDefaultExpanded: -1,
    });
    // The synthetic 'Eng' filler row was built
    expect(api.getDisplayedRows().some((r) => r.treeGroupKey === 'Eng')).toBe(true);
  }

  it('tree data with a __proto__ tree column does not pollute', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    treeGrid('__proto__.isAdmin', 'id');
    expect(polluted()).toBe(false);
  });

  it('tree data with a __proto__ aggregate column does not pollute', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    treeGrid('name', '__proto__.score');
    expect(Object.hasOwn(Object.prototype, 'score')).toBe(false);
  });
});

describe('setFieldValue and getRawCellValue reject unsafe path segments', () => {
  const read = (data: unknown, field: string) =>
    getRawCellValue(
      { id: 'r', data } as unknown as RowNode<unknown>,
      { field } as ResolvedColDef<unknown, unknown>,
      {} as GridApi<unknown>,
    );

  it('ignores __proto__, constructor and prototype in any position', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const target: Row = {};
    expect(setFieldValue(target, '__proto__.isAdmin', 'x')).toBe(false);
    expect(setFieldValue(target, 'a.__proto__', { isAdmin: 'x' })).toBe(false);
    expect(setFieldValue(target, '__proto__', { isAdmin: 'x' })).toBe(false);
    expect(setFieldValue(target, 'constructor.prototype.isAdmin', 'x')).toBe(false);
    expect(setFieldValue(target, 'constructor', 'x')).toBe(false);
    expect(polluted()).toBe(false);
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
    expect(Object.keys(target)).toEqual([]);
    // One warning per field (a field no other test uses: the warned set is module-wide)
    setFieldValue(target, 'once.__proto__.flag', 'x');
    setFieldValue(target, 'once.__proto__.flag', 'y');
    expect(
      warn.mock.calls.filter((c) => String(c[0]).includes('once.__proto__.flag')),
    ).toHaveLength(1);
  });

  it('no member of Object.prototype can be walked into', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = Object.getOwnPropertyNames(Object.prototype).sort();
    for (const name of before) {
      setFieldValue({}, `${name}.pwned`, 'x');
      setFieldValue({}, `a.${name}.pwned`, 'x');
    }
    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Record<string, unknown>).pwned).toBeUndefined();
    for (const name of before) {
      const fn = (Object.prototype as unknown as Record<string, unknown>)[name];
      if (typeof fn === 'function') expect('pwned' in fn).toBe(false);
    }
  });

  it('reads unsafe paths as undefined', () => {
    const row = JSON.parse('{"__proto__":{"isAdmin":"x"},"a":{"b":1}}');
    expect(read(row, '__proto__.isAdmin')).toBeUndefined();
    expect(read(row, '__proto__')).toBeUndefined();
    expect(read({}, 'constructor')).toBeUndefined();
    expect(read({}, 'constructor.name')).toBeUndefined();
    expect(read(row, 'a.b')).toBe(1);
  });

  it('still writes dotted fields, creating missing levels and going through getters', () => {
    const row: Row = { address: { city: 'Delft' } };
    expect(setFieldValue(row, 'address.city', 'Utrecht')).toBe(true);
    expect(setFieldValue(row, 'geo.lat', 52)).toBe(true);
    expect(row).toEqual({ address: { city: 'Utrecht' }, geo: { lat: 52 } });

    // A row class with a getter-only nested object: the write lands in that object
    class Person {
      #address = { city: 'Delft', zip: '2611' };
      get address() {
        return this.#address;
      }
    }
    const person = new Person();
    expect(setFieldValue(person as unknown as Row, 'address.city', 'Utrecht')).toBe(true);
    expect(person.address).toEqual({ city: 'Utrecht', zip: '2611' });
    expect(read(person, 'address.zip')).toBe('2611');
  });
});
