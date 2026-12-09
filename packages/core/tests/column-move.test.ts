import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColDef, createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; qty: number; price: number };

let hosts: HTMLElement[] = [];

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [
      { id: 1, name: 'Ada', qty: 3, price: 10 },
      { id: 2, name: 'Grace', qty: 1, price: 20 },
    ],
    getRowId: ({ data }) => String(data.id),
    // 100px each: in jsdom the header starts at x = 0, so column n spans n*100 to n*100+100
    columnDefs: [
      { field: 'id', width: 100 },
      { field: 'name', width: 100, sortable: true },
      { field: 'qty', width: 100 },
      { field: 'price', width: 100 },
    ],
    ...options,
  });
  return { el, api };
}

const order = (api: GridApi<Row>) =>
  api
    .getColumns()
    .filter((c) => !c.hide)
    .map((c) => c.colId);

const header = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-root .st-header-cell[data-st-col-id="${colId}"]`)!;

const pointer = (type: string, clientX: number, extra: MouseEventInit = {}) =>
  new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY: 5,
    ...extra,
  });

/** Presses on a header at `fromX`, moves to `toX` and lets go there. */
function drag(el: HTMLElement, colId: string, fromX: number, toX: number, target?: Element) {
  (target ?? header(el, colId)).dispatchEvent(pointer('pointerdown', fromX));
  window.dispatchEvent(pointer('pointermove', fromX + 10));
  window.dispatchEvent(pointer('pointermove', toX));
  window.dispatchEvent(pointer('pointerup', toX));
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

describe('moving columns', () => {
  it('moves a column with api.moveColumn', () => {
    const { api } = setup();
    api.moveColumn('qty', 0);
    expect(order(api)).toEqual(['qty', 'id', 'name', 'price']);
  });

  it('puts a column where it was dropped when pinned columns are mixed in the list', () => {
    const { api } = setup();
    // price is pinned left while it sits last in the list
    api.setColumnPinned('price', 'left');
    expect(order(api)).toEqual(['id', 'name', 'qty', 'price']);
    // Drop id at the end of the left zone, after price
    api.moveColumn('id', 1, 'left');
    const shown = api
      .getColumns()
      .filter((c) => c.pinned === 'left')
      .map((c) => c.colId);
    expect(shown).toEqual(['price', 'id']);
  });

  it('moves a column by dragging its header, from the pointer position', () => {
    const { el, api } = setup();
    const moved = vi.fn();
    api.on('columnMoved', moved);
    // id from 0–100 to the gap between qty and price (x = 300)
    drag(el, 'id', 50, 300);
    expect(order(api)).toEqual(['name', 'qty', 'id', 'price']);
    expect(moved).toHaveBeenCalledTimes(1);
  });

  it('changes nothing for a drop where the column already is', () => {
    const { el, api } = setup();
    const moved = vi.fn();
    api.on('columnMoved', moved);
    // name (100–200) dropped on the left half of qty: the gap it already sits in
    drag(el, 'name', 150, 220);
    expect(order(api)).toEqual(['id', 'name', 'qty', 'price']);
    expect(moved).not.toHaveBeenCalled();
  });

  it('cancels with Escape, and does not start from the menu button', () => {
    const { el, api } = setup();
    header(el, 'id').dispatchEvent(pointer('pointerdown', 50));
    window.dispatchEvent(pointer('pointermove', 60));
    window.dispatchEvent(pointer('pointermove', 350));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(pointer('pointerup', 350));
    expect(order(api)).toEqual(['id', 'name', 'qty', 'price']);

    drag(el, 'id', 90, 350, header(el, 'id').querySelector('.st-menu-btn')!);
    expect(order(api)).toEqual(['id', 'name', 'qty', 'price']);
  });

  it('does not sort with the click that ends a drag', () => {
    const { el, api } = setup();
    drag(el, 'name', 150, 400);
    // The browser clicks where the pointer went up
    header(el, 'name').querySelector<HTMLElement>('.st-header-sort-btn')!.click();
    expect(api.getSortModel()).toEqual([]);
    // A plain click later sorts as before
    header(el, 'name').querySelector<HTMLElement>('.st-header-sort-btn')!.click();
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
  });

  it('moves a column from the column menu, and keeps focus on its menu button', () => {
    const { el, api } = setup();
    const openMenu = (colId: string) => {
      header(el, colId).querySelector<HTMLElement>('.st-menu-btn')!.click();
      return [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
    };
    const item = (items: HTMLButtonElement[], label: string) =>
      items.find((b) => b.textContent === label)!;

    let items = openMenu('id');
    expect(item(items, 'Move Left').disabled).toBe(true);
    item(items, 'Move Right').click();
    expect(order(api)).toEqual(['name', 'id', 'qty', 'price']);
    expect(document.activeElement).toBe(header(el, 'id').querySelector('.st-menu-btn'));
    expect(el.querySelector('[aria-live]')?.textContent).toBe('Id moved to column 2 of 4');

    items = openMenu('price');
    expect(item(items, 'Move Right').disabled).toBe(true);
    item(items, 'Move Left').click();
    expect(order(api)).toEqual(['name', 'id', 'price', 'qty']);
  });
});

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

describe('column state across columnDefs updates', () => {
  const defs = (): ColDef<{ a: number; b: number; c: number }>[] => [
    { field: 'a' },
    { field: 'b' },
    { field: 'c' },
  ];

  it('keeps user widths, order, pinning and visibility when columnDefs gets a new identity', () => {
    const api = createGrid(host(), { columnDefs: defs(), rowData: [{ a: 1, b: 2, c: 3 }] });
    api.setColumnWidth('a', 300);
    api.moveColumn('c', 0);
    api.setColumnPinned('b', 'right');
    api.setColumnVisible('a', false);
    const before = api.getState().columns;
    api.updateOptions({ columnDefs: defs() });
    expect(api.getState().columns).toEqual(before);
    api.setColumnDefs([...defs(), { field: 'd' as never }]);
    const after = api.getState().columns.map((c) => c.colId);
    expect(after.slice(0, 3)).toEqual(before.map((c) => c.colId));
    expect(after).toContain('d');
    api.resetState();
    expect(api.getState().columns.map((c) => [c.colId, c.width, c.pinned, c.hide])).toEqual([
      ['a', 160, null, false],
      ['b', 160, null, false],
      ['c', 160, null, false],
      ['d', 160, null, false],
    ]);
    api.destroy();
  });
});
