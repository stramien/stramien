import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

// The grid's keyboard model: one tab stop for the header row and one for the body. The
// controls inside cells (row checkboxes, detail toggles, header buttons) are reached with
// keys on the focused cell, not with Tab.

type Row = { id: string; name: string; n: number };

const hosts: HTMLElement[] = [];
const grids: { destroy: () => void }[] = [];
afterEach(() => {
  for (const api of grids.splice(0).reverse()) api.destroy();
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [
      { field: 'name', sortable: true, filter: 'text' },
      { field: 'n', sortable: true, filter: 'number' },
    ],
    rowData: Array.from({ length: 8 }, (_, i) => ({ id: String(i), name: `Name ${i}`, n: i })),
    getRowId: ({ data }) => data.id,
    rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
    masterDetail: true,
    detailCellRenderer: ({ data }) => {
      const d = document.createElement('div');
      d.textContent = `Details of ${data.name}`;
      return d;
    },
    ...options,
  });
  grids.push(api);
  return { el, api };
}

/** Elements of the header row and the body that Tab stops on. */
function tabStops(el: HTMLElement): HTMLElement[] {
  const scopes = el.querySelectorAll<HTMLElement>('.st-header-root, .st-body-viewport');
  return [...scopes].flatMap((scope) =>
    [...scope.querySelectorAll<HTMLElement>('*')].filter(
      (e) => e.tabIndex >= 0 && !e.closest('[hidden]') && !(e as HTMLButtonElement).disabled,
    ),
  );
}

function expectTwoStops(el: HTMLElement) {
  const stops = tabStops(el);
  expect(stops.map((s) => s.className)).toHaveLength(2);
  const [header, body] = stops;
  expect(header?.classList.contains('st-header-cell')).toBe(true);
  expect(body?.classList.contains('st-cell')).toBe(true);
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;
const bodyCell = (el: HTMLElement, rowId: string, colId: string) =>
  el.querySelector<HTMLElement>(
    `.st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
  )!;
const popover = (el: HTMLElement) =>
  el.querySelector<HTMLElement>('.st-popover:not(.st-context-menu)')!;
const isOpen = (el: HTMLElement) => popover(el).dataset.stPopoverOpen === 'true';

function key(target: Element, k: string, init: KeyboardEventInit = {}) {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(ev);
  return ev;
}
const active = () => document.activeElement as HTMLElement;

describe('tab stops', () => {
  it('a grid with row checkboxes, detail toggles, filters and sorting has two', () => {
    const { el } = setup();
    expect(el.querySelectorAll('.st-cell .st-checkbox').length).toBeGreaterThan(1);
    expect(el.querySelectorAll('.st-detail-toggle-btn').length).toBeGreaterThan(1);
    expect(el.querySelectorAll('.st-filter-btn').length).toBe(2);
    expectTwoStops(el);
  });

  it('stays two as focus moves, the header is built again and rows render again', () => {
    const { el, api } = setup();
    const first = bodyCell(el, '1', 'name');
    first.focus();
    key(first, 'ArrowUp');
    key(active(), 'ArrowUp');
    expect(active()).toBe(headerCell(el, 'name'));
    expectTwoStops(el);

    key(active(), 'Enter');
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
    expectTwoStops(el);

    const outside = document.createElement('input');
    document.body.appendChild(outside);
    hosts.push(outside);
    outside.focus();
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expectTwoStops(el);
    // The header keeps its stop on the column it was on
    expect(headerCell(el, 'name').tabIndex).toBe(0);

    // The column that held the header's stop goes away: another header cell takes it
    api.setColumnVisible('name', false);
    expectTwoStops(el);

    api.setRowData(Array.from({ length: 4 }, (_, i) => ({ id: `x${i}`, name: `X ${i}`, n: i })));
    expectTwoStops(el);
  });

  it('a tree grid with the expand-all chevron in the header has two', () => {
    type Item = { id: string; name: string; path: string[] };
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Item>(el, {
      rowData: [
        { id: 'a', name: 'Alpha', path: ['a'] },
        { id: 'b', name: 'Beta', path: ['a', 'b'] },
        { id: 'c', name: 'Gamma', path: ['c'] },
        { id: 'd', name: 'Delta', path: ['c', 'd'] },
      ],
      columnDefs: [{ field: 'name', sortable: true, filter: 'text' }, { field: 'id' }],
      getRowId: ({ data }) => data.id,
      treeData: true,
      getDataPath: (d) => d.path,
      treeColumnId: 'name',
      treeExpandAllControl: 'header',
    });
    grids.push(api);
    expect(el.querySelector('.st-tree-expand-all-btn')).not.toBeNull();
    expectTwoStops(el);
  });
});

describe('header row', () => {
  it('arrow keys focus the header cell itself, which becomes the header tab stop', () => {
    const { el } = setup();
    const cell = bodyCell(el, '0', 'n');
    cell.focus();
    key(cell, 'ArrowUp');
    expect(active()).toBe(headerCell(el, 'n'));
    expect(headerCell(el, 'n').tabIndex).toBe(0);
    // The body keeps its own stop, so Tab from the header goes to the cell it left
    expect(cell.tabIndex).toBe(0);
    key(active(), 'ArrowLeft');
    expect(active()).toBe(headerCell(el, 'name'));
    expect(headerCell(el, 'n').tabIndex).toBe(-1);
    key(active(), 'ArrowDown');
    expect(active()).toBe(bodyCell(el, '0', 'name'));
    expect(headerCell(el, 'name').tabIndex).toBe(0);
  });

  it('Enter on a header cell sorts, Shift+Enter adds to the sort, and focus stays on it', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'name');
    cell.focus();
    expect(key(cell, 'Enter').defaultPrevented).toBe(true);
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
    expect(active()).toBe(headerCell(el, 'name'));
    key(active(), 'ArrowRight');
    key(active(), 'Enter', { shiftKey: true });
    expect(api.getSortModel()).toEqual([
      { colId: 'name', sort: 'asc' },
      { colId: 'n', sort: 'asc' },
    ]);
    expect(active()).toBe(headerCell(el, 'n'));
    // Screen readers hear the sort
    expect(el.querySelector('[role="status"]')!.textContent).toMatch(/sorted/i);
  });

  it('Space on a header cell sorts too and never scrolls the page', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'n');
    cell.focus();
    expect(key(cell, ' ').defaultPrevented).toBe(true);
    expect(api.getSortModel()).toEqual([{ colId: 'n', sort: 'asc' }]);
    expect(active()).toBe(headerCell(el, 'n'));
    // A column without a sort button: nothing happens, but the page does not scroll either
    api.setColumnDefs([{ field: 'name', sortable: false }, { field: 'n' }]);
    const plain = headerCell(el, 'name');
    plain.focus();
    const before = api.getSortModel();
    expect(key(plain, ' ').defaultPrevented).toBe(true);
    expect(api.getSortModel()).toEqual(before);
  });

  it('Enter on a focused header button is left to the button', () => {
    const { el, api } = setup();
    const btn = headerCell(el, 'name').querySelector<HTMLButtonElement>('.st-header-sort-btn')!;
    btn.focus();
    // The browser turns Enter on a button into a click; the grid must not sort a second time
    expect(key(btn, 'Enter').defaultPrevented).toBe(false);
    expect(api.getSortModel()).toEqual([]);
  });

  it('Alt+ArrowDown opens the column menu; Escape returns focus to the header cell', () => {
    const { el } = setup();
    const cell = headerCell(el, 'n');
    cell.focus();
    expect(key(cell, 'ArrowDown', { altKey: true }).defaultPrevented).toBe(true);
    expect(isOpen(el)).toBe(true);
    expect(popover(el).getAttribute('role')).toBe('menu');
    expect(popover(el).contains(active())).toBe(true);
    key(active(), 'Escape');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(headerCell(el, 'n'));
  });

  it('a column menu item opened from the cell returns focus to the cell', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'n');
    cell.focus();
    key(cell, 'ArrowDown', { altKey: true });
    const items = [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')];
    const desc = items.find((b) => b.textContent === 'Sort Descending')!;
    desc.focus();
    desc.click();
    expect(api.getSortModel()).toEqual([{ colId: 'n', sort: 'desc' }]);
    expect(active()).toBe(headerCell(el, 'n'));
    expectTwoStops(el);
  });

  it('Filter… from the menu opened with the keyboard returns focus to the cell after Apply', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'name');
    cell.focus();
    key(cell, 'ArrowDown', { altKey: true });
    const filterItem = [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].find(
      (b) => b.textContent === 'Filter…',
    )!;
    filterItem.click();
    const form = popover(el).querySelector<HTMLFormElement>('form')!;
    const input = form.querySelector<HTMLInputElement>('input.st-popover-input')!;
    input.value = 'Name 1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(api.getFilterModel().name).toBeTruthy();
    expect(active()).toBe(headerCell(el, 'name'));
  });

  it('Space on the selection column header toggles select-all', () => {
    const { el, api } = setup();
    const cell = el
      .querySelector<HTMLElement>('.st-header-cell .st-checkbox')!
      .closest<HTMLElement>('.st-header-cell')!;
    cell.focus();
    expect(key(cell, ' ').defaultPrevented).toBe(true);
    expect(api.getSelectedRows()).toHaveLength(8);
    key(active(), ' ');
    expect(api.getSelectedRows()).toHaveLength(0);
  });

  it('the tree column menu can expand and collapse all when the chevron is in the header', () => {
    type Item = { id: string; name: string; path: string[] };
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Item>(el, {
      rowData: [
        { id: 'a', name: 'Alpha', path: ['a'] },
        { id: 'b', name: 'Beta', path: ['a', 'b'] },
      ],
      columnDefs: [{ field: 'name', sortable: true }, { field: 'id' }],
      getRowId: ({ data }) => data.id,
      treeData: true,
      getDataPath: (d) => d.path,
      treeColumnId: 'name',
      treeExpandAllControl: 'header',
    });
    grids.push(api);
    const cell = headerCell(el, 'name');
    cell.focus();
    key(cell, 'ArrowDown', { altKey: true });
    const find = (label: string) =>
      [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].find(
        (b) => b.textContent === label,
      );
    expect(find('Collapse all')).toBeUndefined();
    find('Expand all')!.click();
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['a', 'b']);
    expect(active()).toBe(headerCell(el, 'name'));
    key(active(), 'ArrowDown', { altKey: true });
    find('Collapse all')!.click();
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['a']);
  });
});

describe('body cells with controls', () => {
  it('Space on a detail-toggle cell expands the row, Enter collapses it, focus stays', () => {
    const { el, api } = setup();
    const toggleCell = () =>
      el
        .querySelector<HTMLElement>('.st-row[data-st-row-id="2"] .st-detail-toggle-btn')!
        .closest<HTMLElement>('.st-cell')!;
    const btn = () => toggleCell().querySelector<HTMLButtonElement>('.st-detail-toggle-btn')!;
    toggleCell().focus();
    expect(key(toggleCell(), ' ').defaultPrevented).toBe(true);
    expect(btn().getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Details of Name 2');
    // Space on this cell is the toggle, not row selection
    expect(api.getSelectedRows()).toHaveLength(0);
    expect(active()).toBe(toggleCell());
    key(active(), 'Enter');
    expect(btn().getAttribute('aria-expanded')).toBe('false');
    expect(active()).toBe(toggleCell());
  });

  it('Space on the row checkbox cell selects the row', () => {
    const { el, api } = setup();
    const cell = el
      .querySelector<HTMLElement>('.st-row[data-st-row-id="3"] .st-cell .st-checkbox')!
      .closest<HTMLElement>('.st-cell')!;
    cell.focus();
    key(cell, ' ');
    expect(api.getSelectedRows().map((r) => r.id)).toEqual(['3']);
  });
});
