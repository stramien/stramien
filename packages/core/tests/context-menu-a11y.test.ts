import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; team: string; amount: number };

const rows = (): Row[] => [
  { id: 1, name: 'Alice', team: 'A', amount: 10 },
  { id: 2, name: 'Bram', team: 'B', amount: 20 },
  { id: 3, name: 'Clara', team: 'A', amount: 30 },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 0 });
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [{ field: 'id' }, { field: 'name' }, { field: 'team' }],
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const cell = (id: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, cell };
}

const rightClick = (target: HTMLElement) => {
  const rect = target.getBoundingClientRect();
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: rect.left + 1,
    clientY: rect.top + 1,
  });
  target.dispatchEvent(event);
  return event;
};

const press = (key: string) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(e);
  return e;
};

const contextMenu = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-context-menu')!;

describe('context menu: keyboard close and empty menus', () => {
  it('a menu whose items are all disabled takes focus and closes on Escape', () => {
    const { el, cell } = setup({
      getContextMenuItems: () => [
        { label: 'Delete', disabled: true, action: () => {} },
        { label: 'Archive', disabled: true, action: () => {} },
      ],
    });
    const target = cell(2, 'name');
    expect(rightClick(target).defaultPrevented).toBe(true);
    expect(el.querySelectorAll('.st-context-menu .st-menu-item')).toHaveLength(2);
    // Focus is in the menu (on the list itself: there is no enabled item to take it)
    expect(contextMenu(el).contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute('role')).toBe('menu');

    press('Escape');
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
    expect(document.activeElement).toBe(target);
  });

  it('Tab also closes an all-disabled menu', () => {
    const { el, cell } = setup({
      getContextMenuItems: () => [{ label: 'Delete', disabled: true, action: () => {} }],
    });
    rightClick(cell(1, 'team'));
    press('Tab');
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
  });

  it('a menu of only separators leaves the browser menu alone and changes nothing', () => {
    const { el, cell } = setup({ getContextMenuItems: () => ['separator', 'separator'] });
    const before = document.activeElement;
    const event = rightClick(cell(2, 'name'));
    expect(event.defaultPrevented).toBe(false);
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
    expect(el.querySelector('.st-cell-context-target')).toBeNull();
    // Like an empty list: the cell is not selected or focused for a menu that never shows
    expect(document.activeElement).toBe(before);
  });

  it('Shift+F10 on a separator-only menu does not prevent the key', () => {
    const { el, cell } = setup({ getContextMenuItems: () => ['separator'] });
    const target = cell(3, 'name');
    target.focus();
    const key = new KeyboardEvent('keydown', {
      key: 'F10',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
  });
});

describe('menus: checked choices and visible disabled reasons', () => {
  const narrow = (width: number) => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('st-grid-surface') ? width : 0;
      },
    });
  };
  const openColumnMenu = (el: HTMLElement, colId: string) =>
    el
      .querySelector<HTMLButtonElement>(`.st-header-cell[data-st-col-id="${colId}"] .st-menu-btn`)!
      .click();
  const columnMenuItems = (el: HTMLElement) => [
    ...el.querySelectorAll<HTMLButtonElement>('.st-popover:not(.st-context-menu) .st-menu-item'),
  ];
  const label = (b: HTMLElement) =>
    b.querySelector('.st-menu-item-label')?.textContent ?? b.textContent;

  it('column menu pin choices are menuitemradio with aria-checked', () => {
    const { el } = setup({
      columnDefs: [{ field: 'id', width: 100, pinned: 'left', sortable: false }, { field: 'name' }],
    });
    openColumnMenu(el, 'id');
    const pin = columnMenuItems(el).filter((b) => b.getAttribute('role') === 'menuitemradio');
    expect(pin.map((b) => [label(b), b.getAttribute('aria-checked')])).toEqual([
      ['Pin Left', 'true'],
      ['Pin Right', 'false'],
      ['No Pin', 'false'],
    ]);
    expect(pin.some((b) => b.hasAttribute('aria-pressed'))).toBe(false);
  });

  it('a blocked item shows its reason as a note inside the item, not as a title', () => {
    narrow(360);
    const { el } = setup({
      columnDefs: [
        { field: 'id', width: 200, pinned: 'left' },
        { field: 'name', width: 150 },
        { field: 'team', width: 150 },
      ],
    });
    openColumnMenu(el, 'name');
    const items = columnMenuItems(el);
    const pinLeft = items.find((b) => label(b) === 'Pin Left')!;
    expect(pinLeft.disabled).toBe(true);
    expect(pinLeft.hasAttribute('title')).toBe(false);
    expect(pinLeft.querySelector('.st-menu-item-note')?.textContent).toBe(
      'The grid is too narrow to pin columns',
    );
    // An item disabled without a reason has no note
    const hide = items.find((b) => label(b) === 'Hide Column')!;
    expect(hide.disabled).toBe(false);
    expect(hide.querySelector('.st-menu-item-note')).toBeNull();
  });

  it('the aggregation popover is a menu of menuitemradio choices', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'team', rowGroup: true, enableRowGroup: true },
        { field: 'name', enablePivot: true },
        { field: 'amount', aggFunc: 'max', enableValue: true, allowedAggFuncs: ['sum', 'max'] },
      ],
      pivotMode: true,
      pivotPanelShow: 'always',
    });
    el.querySelector<HTMLButtonElement>(
      '.st-group-bar-zone[data-zone="values"] .st-group-chip-agg',
    )!.click();
    const pop = el.querySelector<HTMLElement>('.st-popover:not(.st-context-menu)')!;
    expect(pop.getAttribute('role')).toBe('menu');
    const items = [...pop.querySelectorAll<HTMLButtonElement>('.st-menu-item')];
    expect(
      items.map((b) => [b.textContent, b.getAttribute('role'), b.getAttribute('aria-checked')]),
    ).toEqual([
      ['Sum', 'menuitemradio', 'false'],
      ['Max', 'menuitemradio', 'true'],
    ]);
    expect(items.some((b) => b.hasAttribute('aria-pressed'))).toBe(false);
    // Focus starts on the current choice; the arrows wrap around
    expect(document.activeElement).toBe(items[1]);
    press('ArrowDown');
    expect(document.activeElement).toBe(items[0]);
  });
});
