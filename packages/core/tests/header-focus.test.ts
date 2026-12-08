import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { name: string; n: number };

const hosts: HTMLElement[] = [];
const restorers: (() => void)[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  for (const restore of restorers.splice(0).reverse()) restore();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [
      { field: 'name', filter: 'text' },
      { field: 'n', filter: 'number' },
    ],
    rowData: Array.from({ length: 5 }, (_, i) => ({ name: `Name ${i}`, n: i })),
    ...options,
  });
  return { el, api };
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;
const sortBtn = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-header-sort-btn')!;
const filterBtn = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-filter-btn')!;
const popover = (el: HTMLElement) =>
  el.querySelector<HTMLElement>('.st-popover:not(.st-context-menu)')!;

/** A browser with the Popover API and CSS anchor positioning, as far as the grid can tell. */
function stubNativePopover() {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const hadCss = 'CSS' in globalThis;
  const prevCss = (globalThis as { CSS?: unknown }).CSS;
  const prevMatches = Element.prototype.matches;
  Object.defineProperty(HTMLElement.prototype, 'popover', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('popover');
    },
  });
  proto.showPopover = function (this: HTMLElement) {
    this.dataset.testOpen = 'true';
  };
  proto.hidePopover = function (this: HTMLElement) {
    delete this.dataset.testOpen;
  };
  Element.prototype.matches = function (this: Element, selector: string) {
    if (selector === ':popover-open') return (this as HTMLElement).dataset?.testOpen === 'true';
    return prevMatches.call(this, selector);
  } as Element['matches'];
  (globalThis as { CSS?: unknown }).CSS = { supports: () => true };
  restorers.push(() => {
    delete proto.popover;
    delete proto.showPopover;
    delete proto.hidePopover;
    Element.prototype.matches = prevMatches;
    if (hadCss) (globalThis as { CSS?: unknown }).CSS = prevCss;
    else delete (globalThis as { CSS?: unknown }).CSS;
  });
}

function applyTextFilter(el: HTMLElement, value: string) {
  const form = popover(el).querySelector<HTMLFormElement>('form')!;
  const input = form.querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!;
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

describe('focus stays on the header control', () => {
  it('after a sort from the keyboard (Enter clicks the focused button)', () => {
    const { el } = setup();
    const before = sortBtn(el, 'name');
    before.focus();
    before.click();
    expect(headerCell(el, 'name').getAttribute('aria-sort')).toBe('ascending');
    expect(before.isConnected).toBe(false);
    expect(document.activeElement).toBe(sortBtn(el, 'name'));
    // The header cell is the tab stop, and arrow keys carry on from this column (to the
    // next header cell: its buttons are not tab stops)
    expect(headerCell(el, 'name').tabIndex).toBe(0);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(headerCell(el, 'n'));
  });

  it('after a shift+click multi-sort', () => {
    const { el } = setup();
    sortBtn(el, 'name').click();
    const btn = sortBtn(el, 'n');
    btn.focus();
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(headerCell(el, 'n').getAttribute('aria-sort')).toBe('ascending');
    expect(document.activeElement).toBe(sortBtn(el, 'n'));
  });

  it('when app code rebuilds the header while a header control has focus', () => {
    const { el, api } = setup();
    filterBtn(el, 'name').focus();
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(document.activeElement).toBe(filterBtn(el, 'name'));
  });

  it('but a header rebuild does not take focus from outside the header', () => {
    const { el, api } = setup();
    const outside = document.createElement('input');
    document.body.appendChild(outside);
    hosts.push(outside);
    outside.focus();
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(document.activeElement).toBe(outside);
    const cell = el.querySelector<HTMLElement>('.st-cell[data-st-col-id="name"]')!;
    cell.focus();
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    expect(el.querySelector('.st-header-root')!.contains(document.activeElement)).toBe(false);
  });

  it('on the same kind of control: the select-all checkbox and the tree expand-all button', () => {
    const { el, api } = setup({
      rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
    });
    const selectAll = () => el.querySelector<HTMLInputElement>('.st-header-cell .st-checkbox')!;
    selectAll().focus();
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(document.activeElement).toBe(selectAll());

    type Item = { id: string; name: string; path: string[] };
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const tree: GridApi<Item> = createGrid<Item>(host, {
      rowData: [
        { id: 'a', name: 'Alpha', path: ['a'] },
        { id: 'b', name: 'Beta', path: ['a', 'b'] },
      ],
      columnDefs: [{ field: 'name', sortable: true, filter: 'text' }, { field: 'id' }],
      getRowId: ({ data }) => data.id,
      treeData: true,
      getDataPath: (d) => d.path,
      treeColumnId: 'name',
      treeExpandAllControl: 'header',
    });
    const expandAll = () => host.querySelector<HTMLButtonElement>('.st-tree-expand-all-btn')!;
    const before = expandAll();
    before.focus();
    tree.setSortModel([{ colId: 'id', sort: 'desc' }]);
    expect(before.isConnected).toBe(false);
    expect(document.activeElement).toBe(expandAll());
  });

  it('after a column menu item rebuilds the header', () => {
    const { el } = setup();
    const trigger = headerCell(el, 'name').querySelector<HTMLButtonElement>('.st-menu-btn')!;
    trigger.focus();
    trigger.click();
    const item = [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].find(
      (b) => b.textContent === 'Move Right',
    )!;
    item.focus();
    item.click();
    expect(trigger.isConnected).toBe(false);
    expect(headerCell(el, 'name').dataset.stColIndex).toBe('1');
    expect(document.activeElement).toBe(headerCell(el, 'name').querySelector('.st-menu-btn'));
    expect(headerCell(el, 'name').tabIndex).toBe(0);
  });

  it('after applying a column filter', () => {
    const { el, api } = setup();
    const trigger = filterBtn(el, 'name');
    trigger.focus();
    trigger.click();
    applyTextFilter(el, 'Name 1');
    expect(api.getFilterModel().name).toBeTruthy();
    expect(trigger.isConnected).toBe(false);
    expect(document.activeElement).toBe(filterBtn(el, 'name'));
    expect(filterBtn(el, 'name').classList.contains('st-active')).toBe(true);
    expect(headerCell(el, 'name').tabIndex).toBe(0);
  });

  it('after clearing a column filter', () => {
    const { el, api } = setup();
    api.setFilterModel({ name: { filterType: 'text', operator: 'contains', value: 'Name 1' } });
    filterBtn(el, 'name').click();
    const clear = [...popover(el).querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.type === 'button' && b.textContent === 'Clear',
    )!;
    clear.focus();
    clear.click();
    expect(api.getFilterModel().name).toBeUndefined();
    expect(document.activeElement).toBe(filterBtn(el, 'name'));
    expect(filterBtn(el, 'name').classList.contains('st-active')).toBe(false);
  });
});

describe('an open popover when the header is rebuilt under it', () => {
  it('moves its anchor to the new trigger for the same column', () => {
    stubNativePopover();
    const { el, api } = setup();
    const trigger = filterBtn(el, 'name');
    trigger.click();
    const pop = popover(el);
    expect(pop.dataset.testOpen).toBe('true');
    const anchor = pop.style.getPropertyValue('position-anchor');
    expect(anchor).toMatch(/^--st-anchor-/);
    expect(trigger.style.getPropertyValue('anchor-name')).toBe(anchor);

    api.setQuickFilter('Name');
    expect(trigger.isConnected).toBe(false);
    expect(pop.dataset.testOpen).toBe('true');
    expect(filterBtn(el, 'name').style.getPropertyValue('anchor-name')).toBe(anchor);
    expect(pop.style.getPropertyValue('position-anchor')).toBe(anchor);
    // Only one connected element carries the anchor name
    expect(
      [...el.querySelectorAll<HTMLElement>('button')].filter(
        (b) => b.style.getPropertyValue('anchor-name') === anchor,
      ),
    ).toHaveLength(1);
  });

  it('closes when the column it was opened from is gone', () => {
    stubNativePopover();
    const { el, api } = setup();
    filterBtn(el, 'name').click();
    const pop = popover(el);
    expect(pop.dataset.testOpen).toBe('true');
    api.setColumnVisible('name', false);
    expect(pop.dataset.testOpen).toBeUndefined();
  });

  it('closes in the fallback (no Popover API) when the column is gone', () => {
    const { el, api } = setup();
    filterBtn(el, 'name').click();
    const pop = popover(el);
    expect(pop.dataset.stPopoverOpen).toBe('true');
    api.setSortModel([{ colId: 'n', sort: 'asc' }]);
    expect(pop.dataset.stPopoverOpen).toBe('true');
    api.setColumnVisible('name', false);
    expect(pop.dataset.stPopoverOpen).toBe('false');
  });
});
