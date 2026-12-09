import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { name: string; n: number; team: string };

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup<T = Row>(options: Partial<GridOptions<T>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<T>(el, {
    columnDefs: [
      { field: 'name', filter: 'text', sortable: true },
      { field: 'n', filter: 'number', sortable: true },
      { field: 'team', sortable: false },
    ],
    rowData: Array.from({ length: 5 }, (_, i) => ({ name: `Name ${i}`, n: i, team: `T${i % 2}` })),
    ...options,
  } as GridOptions<T>) as GridApi<T>;
  return { el, api };
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;
const menuBtn = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-menu-btn')!;
const popover = (el: HTMLElement) =>
  el.querySelector<HTMLElement>('.st-popover:not(.st-context-menu)')!;
const isOpen = (el: HTMLElement) => popover(el).dataset.stPopoverOpen === 'true';
const items = (el: HTMLElement) =>
  [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].map((b) => ({
    el: b,
    label: b.querySelector('.st-menu-item-label')?.textContent ?? b.textContent ?? '',
  }));
const item = (el: HTMLElement, label: string) => items(el).find((i) => i.label === label)?.el;

function openMenu(el: HTMLElement, colId: string) {
  const btn = menuBtn(el, colId);
  btn.focus();
  btn.click();
}

describe('column menu: sort items', () => {
  it('lists Sort Ascending, Sort Descending and Clear Sort first for a sortable column', () => {
    const { el } = setup();
    openMenu(el, 'name');
    const labels = items(el).map((i) => i.label);
    expect(labels.slice(0, 3)).toEqual(['Sort Ascending', 'Sort Descending', 'Clear Sort']);
    // Unsorted: neither direction is checked and there is no sort to clear
    expect(item(el, 'Sort Ascending')?.getAttribute('role')).toBe('menuitemradio');
    expect(item(el, 'Sort Ascending')?.getAttribute('aria-checked')).toBe('false');
    expect(item(el, 'Sort Descending')?.getAttribute('aria-checked')).toBe('false');
    expect(item(el, 'Clear Sort')?.disabled).toBe(true);
  });

  it('leaves the sort items out for a column that cannot sort', () => {
    const { el } = setup();
    openMenu(el, 'team');
    const labels = items(el).map((i) => i.label);
    expect(labels).not.toContain('Sort Ascending');
    expect(labels).not.toContain('Clear Sort');
    // No leading divider before the first item
    const first = popover(el).querySelector('.st-menu-list > :not(.st-popover-title)');
    expect(first?.classList.contains('st-menu-divider')).toBe(false);
  });

  it('sorts the column, replacing the sort of other columns', () => {
    const { el, api } = setup();
    api.setSortModel([{ colId: 'n', sort: 'asc' }]);
    openMenu(el, 'name');
    item(el, 'Sort Descending')!.click();
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'desc' }]);
    expect(isOpen(el)).toBe(false);
    openMenu(el, 'name');
    expect(item(el, 'Sort Descending')?.getAttribute('aria-checked')).toBe('true');
    expect(item(el, 'Sort Ascending')?.getAttribute('aria-checked')).toBe('false');
    expect(item(el, 'Clear Sort')?.disabled).toBe(false);
  });

  it('changes the direction of a sorted column in place, keeping a multi-sort', () => {
    const { el, api } = setup();
    api.setSortModel([
      { colId: 'n', sort: 'asc' },
      { colId: 'name', sort: 'asc' },
    ]);
    openMenu(el, 'name');
    item(el, 'Sort Descending')!.click();
    expect(api.getSortModel()).toEqual([
      { colId: 'n', sort: 'asc' },
      { colId: 'name', sort: 'desc' },
    ]);
  });

  it('Clear Sort removes only this column from a multi-sort', () => {
    const { el, api } = setup();
    api.setSortModel([
      { colId: 'name', sort: 'desc' },
      { colId: 'n', sort: 'asc' },
    ]);
    openMenu(el, 'name');
    item(el, 'Clear Sort')!.click();
    expect(api.getSortModel()).toEqual([{ colId: 'n', sort: 'asc' }]);
  });
});

describe('column menu: filter items', () => {
  it('Filter… opens the filter popover of the column', () => {
    const { el } = setup();
    openMenu(el, 'name');
    expect(item(el, 'Clear Filter')).toBeUndefined();
    item(el, 'Filter…')!.click();
    expect(isOpen(el)).toBe(true);
    expect(popover(el).getAttribute('role')).toBe('dialog');
    expect(popover(el).querySelector('.st-popover-title')?.textContent).toBe('Filter: Name');
    expect(popover(el).contains(document.activeElement)).toBe(true);
    // Escape returns focus to the column's filter button, as from the funnel
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(isOpen(el)).toBe(false);
    expect(document.activeElement).toBe(headerCell(el, 'name').querySelector('.st-filter-btn'));
  });

  it('Clear Filter shows while a filter is active and clears it', () => {
    const { el, api } = setup();
    api.setColumnFilter('name', { filterType: 'text', operator: 'contains', value: '1' });
    expect(api.getFilteredRowCount()).toBeLessThan(api.getTotalRowCount());
    openMenu(el, 'name');
    item(el, 'Clear Filter')!.click();
    expect(api.getFilterModel().name).toBeUndefined();
    expect(api.getFilterModel()).toEqual({});
  });

  it('leaves the filter items out for a column without a filter', () => {
    const { el } = setup();
    openMenu(el, 'team');
    const labels = items(el).map((i) => i.label);
    expect(labels).not.toContain('Filter…');
    expect(labels).not.toContain('Clear Filter');
  });

  it('marks header cells narrower than 120px, where touch screens fold the funnel away', () => {
    const { el, api } = setup();
    api.setColumnWidth('name', 82);
    expect(headerCell(el, 'name').classList.contains('st-header-narrow')).toBe(true);
    api.setColumnWidth('name', 120);
    expect(headerCell(el, 'name').classList.contains('st-header-narrow')).toBe(false);
    // A header built at a narrow width is marked from the start
    const narrow = setup({ columnDefs: [{ field: 'name', filter: 'text', width: 90 }] });
    expect(headerCell(narrow.el, 'name').classList.contains('st-header-narrow')).toBe(true);
  });

  it('Filter… opens from the menu button while the funnel is folded away', () => {
    const { el } = setup();
    const funnel = headerCell(el, 'name').querySelector<HTMLElement>('.st-filter-btn')!;
    // As st-grid.css does for a narrow header on a touch screen
    funnel.style.display = 'none';
    openMenu(el, 'name');
    item(el, 'Filter…')!.click();
    expect(isOpen(el)).toBe(true);
    expect(popover(el).getAttribute('role')).toBe('dialog');
    expect(menuBtn(el, 'name').getAttribute('aria-expanded')).toBe('true');
    expect(funnel.hasAttribute('aria-expanded')).toBe(false);
    // Escape returns focus to the menu button, which is shown
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(isOpen(el)).toBe(false);
    expect(document.activeElement).toBe(menuBtn(el, 'name'));
  });
});

describe('column menu: Hide Column', () => {
  it('moves focus to the next header cell, or the previous one for the last column', () => {
    const { el, api } = setup();
    openMenu(el, 'n');
    item(el, 'Hide Column')!.click();
    expect(api.getColumns().find((c) => c.colId === 'n')?.hide).toBe(true);
    expect(isOpen(el)).toBe(false);
    expect(document.activeElement).toBe(headerCell(el, 'team'));
    // The neighbour carries on as the header row's tab stop
    expect(headerCell(el, 'team').tabIndex).toBe(0);

    openMenu(el, 'team');
    item(el, 'Hide Column')!.click();
    expect(document.activeElement).toBe(headerCell(el, 'name'));
  });

  it('also from a menu opened with Alt+ArrowDown on the header cell', () => {
    const { el } = setup();
    const cell = headerCell(el, 'name');
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(isOpen(el)).toBe(true);
    item(el, 'Hide Column')!.click();
    expect(document.activeElement).toBe(headerCell(el, 'n'));
  });
});

describe('column menu: column summary', () => {
  it('describes the menu, and stays out of its items', () => {
    const { el } = setup();
    openMenu(el, 'n');
    const box = popover(el).querySelector<HTMLElement>('.st-column-insights')!;
    expect(box).not.toBeNull();
    // A menu holds only items: the summary is its description instead of a child
    expect(box.getAttribute('aria-hidden')).toBe('true');
    const ids = popover(el).getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(ids.length).toBeGreaterThan(0);
    const description = ids.map((id) => document.getElementById(id)?.textContent).join(' ');
    expect(description).toBe([...box.children].map((c) => c.textContent).join(' '));
    expect(description).toContain('5 values');

    // A popover without a summary has no description left over from the menu
    item(el, 'Filter…')!.click();
    expect(popover(el).getAttribute('role')).toBe('dialog');
    expect(popover(el).hasAttribute('aria-describedby')).toBe(false);
  });
});

type PivotRow = { region: string; quarter: string; product: string; revenue: number; note: string };

describe('column chooser and column menu in pivot mode', () => {
  function pivotSetup() {
    return setup<PivotRow>({
      columnChooser: true,
      pivotMode: true,
      rowData: [
        { region: 'N', quarter: 'Q1', product: 'A', revenue: 1, note: 'x' },
        { region: 'S', quarter: 'Q2', product: 'B', revenue: 2, note: 'y' },
      ],
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'quarter', pivot: true },
        { field: 'product' },
        { field: 'revenue', aggFunc: 'sum' },
        { field: 'note', hide: true },
      ],
    });
  }

  it('shows a note instead of the column checkboxes and Show all', () => {
    const { el } = pivotSetup();
    el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!.click();
    expect(isOpen(el)).toBe(true);
    expect(popover(el).querySelectorAll('.st-set-option')).toHaveLength(0);
    expect(popover(el).textContent).toContain('Not available in pivot mode');
    // Focus on the note, not on Reset layout
    expect(document.activeElement?.classList.contains('st-popover-note')).toBe(true);
    const buttons = [...popover(el).querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).not.toContain('Show all');
  });

  it('the column menu offers no Show "…" items in pivot mode', () => {
    const { el } = pivotSetup();
    const generated = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id] .st-menu-btn');
    generated!.click();
    expect(isOpen(el)).toBe(true);
    const labels = items(el).map((i) => i.label);
    expect(labels.some((l) => l.startsWith('Show "'))).toBe(false);
    expect(popover(el).textContent).not.toContain('Show Hidden Columns');
  });

  it('leaves source-column hide state unchanged across pivot mode', () => {
    const { el, api } = pivotSetup();
    el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!.click();
    // What a user would try in the chooser: uncheck Product, press Show all
    const product = [...popover(el).querySelectorAll('.st-set-option')]
      .find((l) => l.textContent === 'Product')
      ?.querySelector('input');
    if (product) {
      product.checked = false;
      product.dispatchEvent(new Event('change'));
    }
    [...popover(el).querySelectorAll('button')].find((b) => b.textContent === 'Show all')?.click();
    api.setPivotMode(false);
    const headers = [...el.querySelectorAll('.st-header-cell[data-st-col-id]')].map(
      (h) => (h as HTMLElement).dataset.stColId,
    );
    expect(headers).toContain('product');
    expect(headers).not.toContain('note');
  });

  it('the chooser still lists the columns outside pivot mode', () => {
    const { el, api } = pivotSetup();
    api.setPivotMode(false);
    el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!.click();
    expect(popover(el).querySelectorAll('.st-set-option').length).toBeGreaterThan(0);
    expect(popover(el).textContent).not.toContain('Not available in pivot mode');
  });
});
