import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; status: string; overdue: boolean };

const rows = (): Row[] => [
  { id: 1, name: 'Alice', status: 'open', overdue: true },
  { id: 2, name: 'Bram', status: 'done', overdue: false },
  { id: 3, name: 'Clara', status: 'open', overdue: false },
];

let hosts: HTMLElement[] = [];
let clipboard: string[] = [];

beforeEach(() => {
  clipboard = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        clipboard.push(text);
        return Promise.resolve();
      },
    },
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [
      { field: 'id', pinned: 'left' },
      { field: 'name' },
      { field: 'status', headerName: 'State' },
    ],
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const rowEls = (id: number) => [
    ...el.querySelectorAll<HTMLElement>(`.st-body-viewport .st-row[data-st-row-id="${id}"]`),
  ];
  const cell = (id: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, rowEls, cell };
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

const menuItems = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')].map(
    (b) => b.querySelector('span')?.textContent,
  );

describe('getRowClass and rowClassRules', () => {
  it('puts the classes on the row in every zone', () => {
    const { rowEls } = setup({
      getRowClass: ({ data }) => (data.overdue ? 'is-overdue' : undefined),
      rowClassRules: { 'is-open': ({ data }) => data.status === 'open' },
    });
    const first = rowEls(1);
    expect(first).toHaveLength(2); // pinned left + center
    for (const r of first) {
      expect(r.classList.contains('is-overdue')).toBe(true);
      expect(r.classList.contains('is-open')).toBe(true);
    }
    expect(rowEls(2).every((r) => !r.classList.contains('is-open'))).toBe(true);
    expect(rowEls(3)[0]!.classList.contains('is-open')).toBe(true);
    expect(rowEls(3)[0]!.classList.contains('is-overdue')).toBe(false);
  });

  it('follows data changes in place, also of a field without a column', () => {
    const { api, rowEls } = setup({
      getRowClass: ({ data }) => (data.overdue ? ['is-overdue', 'late'] : []),
    });
    const before = rowEls(2)[1]!;
    expect(before.classList.contains('is-overdue')).toBe(false);
    api.applyTransaction({ update: [{ id: 2, name: 'Bram', status: 'done', overdue: true }] });
    const after = rowEls(2)[1]!;
    expect(after).toBe(before);
    expect(after.classList.contains('is-overdue')).toBe(true);
    expect(after.classList.contains('late')).toBe(true);
    api.applyTransaction({ update: [{ id: 2, name: 'Bram', status: 'done', overdue: false }] });
    expect(after.classList.contains('is-overdue')).toBe(false);
  });

  it('applies a new getRowClass from updateOptions to the rendered rows', () => {
    const { api, rowEls } = setup();
    const row = rowEls(1)[1]!;
    api.updateOptions({ getRowClass: () => 'fresh' });
    expect(rowEls(1)[1]).toBe(row);
    expect(row.classList.contains('fresh')).toBe(true);
    api.updateOptions({ getRowClass: undefined });
    expect(row.classList.contains('fresh')).toBe(false);
  });
});

describe('cell tooltips', () => {
  it('shows the formatted value, or the text a function returns', () => {
    const { api, cell } = setup({
      columnDefs: [
        { field: 'name', tooltip: true, valueFormatter: ({ value }) => `Ms ${value}` },
        {
          field: 'status',
          tooltip: ({ data }) => (data.overdue ? `Overdue: ${data.status}` : undefined),
        },
      ],
    });
    expect(cell(1, 'name').title).toBe('Ms Alice');
    expect(cell(1, 'status').title).toBe('Overdue: open');
    expect(cell(2, 'status').hasAttribute('title')).toBe(false);
    api.applyTransaction({ update: [{ id: 1, name: 'Alice', status: 'open', overdue: false }] });
    expect(cell(1, 'status').hasAttribute('title')).toBe(false);
  });

  it('shows the full text of a cut-off cell or header on hover', () => {
    const { el, cell } = setup();
    const value = cell(1, 'name').querySelector<HTMLElement>('.st-cell-value')!;
    const sizes = { scroll: 200, client: 80 };
    Object.defineProperty(value, 'scrollWidth', { get: () => sizes.scroll });
    Object.defineProperty(value, 'clientWidth', { get: () => sizes.client });
    value.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(value.title).toBe('Alice');
    sizes.scroll = 80;
    value.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(value.hasAttribute('title')).toBe(false);

    const label = el.querySelector<HTMLElement>('.st-header-label')!;
    Object.defineProperty(label, 'scrollWidth', { value: 300 });
    Object.defineProperty(label, 'clientWidth', { value: 40 });
    label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(label.title).toBe(label.textContent?.trim());
  });

  it('leaves cut-off text alone with truncatedTextTooltip: false or a tooltip of its own', () => {
    const { cell } = setup({
      truncatedTextTooltip: false,
      columnDefs: [{ field: 'name' }],
    });
    const value = cell(1, 'name').querySelector<HTMLElement>('.st-cell-value')!;
    Object.defineProperty(value, 'scrollWidth', { value: 200 });
    Object.defineProperty(value, 'clientWidth', { value: 80 });
    value.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(value.hasAttribute('title')).toBe(false);

    const own = setup({ columnDefs: [{ field: 'name', tooltip: () => 'Own text' }] });
    const ownValue = own.cell(1, 'name').querySelector<HTMLElement>('.st-cell-value')!;
    Object.defineProperty(ownValue, 'scrollWidth', { value: 200 });
    Object.defineProperty(ownValue, 'clientWidth', { value: 80 });
    ownValue.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(ownValue.hasAttribute('title')).toBe(false);
    expect(own.cell(1, 'name').title).toBe('Own text');
  });
});

describe('context menu', () => {
  it('is off by default, but onCellContextMenu still fires', () => {
    const seen: string[] = [];
    const { el, cell } = setup({
      onCellContextMenu: ({ data, colDef }) => seen.push(`${data.name}:${colDef.colId}`),
    });
    const event = rightClick(cell(2, 'name'));
    expect(event.defaultPrevented).toBe(false);
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
    expect(seen).toEqual(['Bram:name']);
  });

  it('opens with Copy, Copy with headers and Export all rows as CSV, focused on the first item', () => {
    const { el, cell } = setup({ contextMenu: true });
    const event = rightClick(cell(2, 'name'));
    expect(event.defaultPrevented).toBe(true);
    expect(menuItems(el)).toEqual(['Copy', 'Copy with headers', 'Export all rows as CSV']);
    const menu = el.querySelector<HTMLElement>('.st-context-menu [role="menu"]')!;
    expect(menu.getAttribute('aria-label')).toBe('Cell actions');
    expect(document.activeElement).toBe(menu.querySelector('.st-menu-item'));
    expect(el.querySelectorAll('.st-context-menu .st-menu-divider')).toHaveLength(1);
  });

  it('copies the cell it was opened on, with headers when asked', () => {
    const { el, api, cell } = setup({ contextMenu: true, rowSelection: 'multiple' });
    // Other rows selected: the menu on an unselected row copies just its cell
    api.selectRow('1');
    api.selectRow('3');
    rightClick(cell(2, 'status'));
    el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')[0]!.click();
    rightClick(cell(2, 'status'));
    el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')[1]!.click();
    expect(clipboard).toEqual(['done', 'State\ndone']);
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
    expect(document.activeElement).toBe(cell(2, 'status'));
  });

  it('runs items of your own with the current row, and keeps danger and disabled', () => {
    const ran: string[] = [];
    const { el, api, cell } = setup({
      getContextMenuItems: ({ defaultItems, data }) => [
        { label: `Open ${data.name}`, action: ({ data: d }) => ran.push(d.name) },
        { label: 'Archive', disabled: true, action: () => ran.push('archive') },
        'separator',
        { label: 'Delete', danger: true, shortcut: 'Del', action: () => ran.push('delete') },
        'separator',
        ...defaultItems,
      ],
    });
    rightClick(cell(1, 'name'));
    expect(menuItems(el)).toEqual([
      'Open Alice',
      'Archive',
      'Delete',
      'Copy',
      'Copy with headers',
      'Export all rows as CSV',
    ]);
    const buttons = el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item');
    expect(buttons[1]!.disabled).toBe(true);
    expect(buttons[2]!.classList.contains('st-menu-item-danger')).toBe(true);
    expect(buttons[2]!.querySelector('.st-menu-shortcut')?.textContent).toBe('Del');
    // The data changed while the menu was open: the action gets the current row
    api.applyTransaction({ update: [{ id: 1, name: 'Alicia', status: 'open', overdue: true }] });
    buttons[0]!.click();
    expect(ran).toEqual(['Alicia']);
  });

  it('shows the browser menu when getContextMenuItems returns nothing, and in an editor', () => {
    const { el, api, cell } = setup({
      getContextMenuItems: ({ data }) => (data.id === 2 ? [] : ['copy']),
      columnDefs: [{ field: 'name', editable: true }],
    });
    expect(rightClick(cell(2, 'name')).defaultPrevented).toBe(false);
    api.startEditingCell({ rowId: '1', colId: 'name' });
    const input = cell(1, 'name').querySelector('input')!;
    expect(input).not.toBeNull();
    expect(rightClick(input).defaultPrevented).toBe(false);
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
  });

  it('works from the keyboard: Shift+F10 opens, arrows move, Escape returns to the cell', () => {
    const { el, cell } = setup({ contextMenu: true });
    const target = cell(3, 'name');
    target.focus();
    const open = new KeyboardEvent('keydown', {
      key: 'F10',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(open);
    expect(open.defaultPrevented).toBe(true);
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')];
    expect(document.activeElement).toBe(buttons[0]);
    // The contextmenu event a browser may send right after is not a second menu
    expect(rightClick(target).defaultPrevented).toBe(true);
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    press('ArrowDown');
    expect(document.activeElement).toBe(buttons[1]);
    press('ArrowUp');
    press('ArrowUp');
    expect(document.activeElement).toBe(buttons[2]);
    press('Escape');
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
    expect(document.activeElement).toBe(target);
  });

  it('emits one event for Shift+F10 and the contextmenu event a browser sends after it', () => {
    const seen: number[] = [];
    const { cell } = setup({ onCellContextMenu: ({ rowIndex }) => seen.push(rowIndex) });
    const target = cell(2, 'name');
    target.focus();
    const key = new KeyboardEvent('keydown', {
      key: 'F10',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(key);
    // Menu off: the browser's menu shows
    expect(key.defaultPrevented).toBe(false);
    expect(rightClick(target).defaultPrevented).toBe(false);
    expect(seen).toEqual([1]);
    // A later right-click is a new one
    expect(rightClick(target).defaultPrevented).toBe(false);
    expect(seen).toEqual([1, 1]);
  });

  it('closes on a press outside the menu', () => {
    const { el, cell } = setup({ contextMenu: true });
    rightClick(cell(1, 'name'));
    expect(el.querySelector('.st-context-menu .st-menu-item')).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
  });
});
