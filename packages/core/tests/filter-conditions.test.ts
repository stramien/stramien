import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; price: number; added: string };

const rows = (): Row[] =>
  Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    name: `Item ${i + 1}`,
    price: 10 * (i + 1),
    added: `2024-0${(i % 9) + 1}-10`,
  }));

let hosts: HTMLElement[] = [];

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('st-grid') || this.classList.contains('st-grid-surface')
      ? 1000
      : 0;
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  for (const p of document.querySelectorAll('.st-popover')) p.remove();
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name' },
      { field: 'price', dataType: 'number', filter: 'number' },
      { field: 'added', dataType: 'date', filter: 'date' },
    ],
    ...options,
  });
  return { el, api };
}

function openPopover(el: HTMLElement, colId: string) {
  el.querySelector<HTMLElement>(
    `.st-header-cell[data-st-col-id="${colId}"] .st-filter-btn`,
  )!.click();
  const form = document.querySelector<HTMLFormElement>('form.st-popover-stack')!;
  const row = form.querySelector<HTMLElement>('.st-filter-condition')!;
  const select = row.querySelector<HTMLSelectElement>('select')!;
  const [from, to] = [...row.querySelectorAll<HTMLInputElement>('input')];
  return { form, select, from: from!, to: to! };
}

describe('filter popover: "In range" with an open lower bound', () => {
  it('keeps a number filter with only the To value as "at most To"', () => {
    const { el, api } = setup();
    api.setFilterModel({ price: { filterType: 'number', operator: 'greaterThan', value: 0 } });
    const { form, select, from, to } = openPopover(el, 'price');
    select.value = 'inRange';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    from.value = '';
    to.value = '100';
    form.requestSubmit();
    expect(api.getFilterModel().price).toMatchObject({
      filterType: 'number',
      operator: 'lessThanOrEqual',
      value: 100,
    });
    expect(api.getDisplayedRows().map((n) => n.data.price)).toEqual([
      10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
    ]);
  });

  it('keeps a date filter with only the To date, and shows its open start as empty', () => {
    const { el, api } = setup();
    const { form, select, from, to } = openPopover(el, 'added');
    select.value = 'inRange';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(from.value).toBe('');
    to.value = '2024-03-01';
    form.requestSubmit();
    const model = api.getFilterModel().added;
    expect(model).toMatchObject({ filterType: 'date', operator: 'inRange', valueTo: '2024-03-01' });
    expect(api.getDisplayedRows().every((n) => n.data.added <= '2024-03-01')).toBe(true);
    expect(api.getDisplayedRows().length).toBeGreaterThan(0);

    // Reopened: the internal lower bound is not shown
    const again = openPopover(el, 'added');
    expect(again.select.value).toBe('inRange');
    expect(again.from.value).toBe('');
    expect(again.to.value).toBe('2024-03-01');
  });

  it('shows the filter panel date range (to-only) without the internal start date', () => {
    const { el, api } = setup({ filterPanel: true });
    const max = el.querySelector<HTMLInputElement>(
      '.st-filter-section[data-st-col-id="added"] .st-filter-max',
    )!;
    max.value = '2024-03-01';
    max.dispatchEvent(new Event('change', { bubbles: true }));
    expect(api.getFilterModel().added).toMatchObject({
      operator: 'inRange',
      valueTo: '2024-03-01',
    });
    const { from, to } = openPopover(el, 'added');
    expect(from.value).toBe('');
    expect(to.value).toBe('2024-03-01');
  });

  it('still keeps a From-only range and a two-sided range', () => {
    const { el, api } = setup();
    let p = openPopover(el, 'price');
    p.select.value = 'inRange';
    p.select.dispatchEvent(new Event('change', { bubbles: true }));
    p.from.value = '50';
    p.to.value = '70';
    p.form.requestSubmit();
    expect(api.getFilterModel().price).toMatchObject({
      operator: 'inRange',
      value: 50,
      valueTo: 70,
    });
    p = openPopover(el, 'price');
    p.to.value = '';
    p.form.requestSubmit();
    expect(api.getDisplayedRows()[0]!.data.price).toBe(50);
    expect(api.getDisplayedRows()).toHaveLength(26);
  });
});

describe('chrome built once follows runtime option changes', () => {
  it('adds and removes the page-size selector with paginationPageSizeSelector', () => {
    const { el, api } = setup({
      pagination: true,
      paginationPageSize: 10,
      paginationPageSizeSelector: false,
    });
    const select = () => el.querySelector<HTMLSelectElement>('.st-page-size-select');
    expect(select()).toBeNull();
    api.updateOptions({ paginationPageSizeSelector: [10, 20] });
    expect(select()).not.toBeNull();
    expect([...select()!.options].map((o) => o.value)).toEqual(['10', '20']);
    api.updateOptions({ paginationPageSizeSelector: false });
    expect(select()).toBeNull();
    expect(el.querySelector('.st-pagination')!.textContent).not.toContain('Page size');
  });

  it('relabels the filter panel when localeText changes', () => {
    const { el, api } = setup({ filterPanel: true });
    const title = () => el.querySelector('.st-filter-panel-title')!.textContent;
    expect(title()).toBe('Filters');
    api.updateOptions({
      localeText: {
        filterPanelTitle: 'Filters NL',
        filterPanelClear: 'Wis alles',
        filterPanelMin: 'Minimum NL',
      },
    });
    expect(title()).toBe('Filters NL');
    expect(el.querySelector('.st-filter-panel')!.getAttribute('aria-label')).toBe('Filters NL');
    expect(el.querySelector('.st-filter-panel-clear')!.textContent).toBe('Wis alles');
    expect(
      el.querySelector<HTMLInputElement>(
        '.st-filter-section[data-st-col-id="price"] .st-filter-min',
      )!.placeholder,
    ).toBe('Minimum NL');
  });

  it('renames a filter panel section when the column header name changes', () => {
    const { el, api } = setup({ filterPanel: true });
    api.updateOptions({
      columnDefs: [
        { field: 'name' },
        { field: 'price', headerName: 'Cost', dataType: 'number', filter: 'number' },
        { field: 'added', dataType: 'date', filter: 'date' },
      ],
    });
    expect(el.querySelector('.st-filter-section[data-st-col-id="price"] legend')!.textContent).toBe(
      'Cost',
    );
  });
});
