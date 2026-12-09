import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';
import { devices, grid } from './fixtures/device-tree.js';

type Row = { id: number; name: string };

const ROWS: Row[] = [
  { id: 1, name: 'abc' },
  { id: 2, name: 'xab' },
  { id: 3, name: 'red' },
  { id: 4, name: 'blue' },
  { id: 5, name: 'green' },
];

/** 100k distinct values: v000000 … v099999. */
const MANY = Array.from({ length: 100_000 }, (_, i) => `v${String(i).padStart(6, '0')}`);

const hosts: HTMLElement[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}, filterValues?: string[]) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: ROWS,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'name', filter: 'set', floatingFilter: true, filterValues }],
    ...options,
  });
  return { el, api };
}

const popover = (el: HTMLElement) =>
  el.querySelector<HTMLElement>('.st-popover:not(.st-context-menu)')!;
const filterBtn = (el: HTMLElement) =>
  el.querySelector<HTMLButtonElement>('.st-header-cell[data-st-col-id="name"] .st-filter-btn')!;
const listOptions = (el: HTMLElement) => [
  ...popover(el).querySelectorAll<HTMLLabelElement>('.st-set-list .st-set-option'),
];
const search = (el: HTMLElement) =>
  popover(el).querySelector<HTMLInputElement>('input[type="search"]')!;
const selectAll = (el: HTMLElement) =>
  popover(el).querySelector<HTMLInputElement>(
    '.st-popover-stack > .st-set-option input[type="checkbox"]',
  )!;
const floatingSelect = (el: HTMLElement) =>
  el.querySelector<HTMLSelectElement>('.st-floating-select')!;

function typeSearch(el: HTMLElement, value: string) {
  const input = search(el);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function apply(el: HTMLElement) {
  popover(el)
    .querySelector('form')!
    .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

describe('set filter popover: list cap', () => {
  it('renders at most 500 options of 100k values, with a note about the rest', () => {
    const { el } = setup({}, MANY);
    filterBtn(el).click();
    const opts = listOptions(el);
    expect(opts).toHaveLength(500);
    expect(opts[0]!.textContent).toBe('v000000');
    const note = popover(el).querySelector<HTMLElement>('.st-set-more')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('Refine your search to see 99,500 more');
  }, 30_000);

  it('hides the note when every match fits', () => {
    const { el } = setup({}, MANY);
    filterBtn(el).click();
    vi.useFakeTimers();
    typeSearch(el, 'v00001');
    vi.advanceTimersByTime(150);
    expect(listOptions(el)).toHaveLength(10);
    expect(popover(el).querySelector<HTMLElement>('.st-set-more')!.hidden).toBe(true);
  }, 30_000);
});

describe('set filter popover: search debounce', () => {
  it('rebuilds the list once, 150ms after the last keystroke', () => {
    const { el } = setup();
    filterBtn(el).click();
    vi.useFakeTimers();
    const before = listOptions(el);
    expect(before).toHaveLength(5);
    typeSearch(el, 'a');
    typeSearch(el, 'ab');
    vi.advanceTimersByTime(149);
    // Nothing rebuilt yet: the same nodes
    expect(listOptions(el)).toEqual(before);
    vi.advanceTimersByTime(1);
    const after = listOptions(el);
    expect(after.map((l) => l.textContent)).toEqual(['abc', 'xab']);
    expect(after[0]).not.toBe(before[0]);
  });
});

describe('set filter popover: Select all follows the search', () => {
  it('unticking Select all with a search clears only the matching values', () => {
    const { el, api } = setup();
    filterBtn(el).click();
    vi.useFakeTimers();
    typeSearch(el, 'ab');
    vi.advanceTimersByTime(150);
    const cb = selectAll(el);
    expect(cb.checked).toBe(true);
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    apply(el);
    expect(api.getFilterModel().name).toEqual({
      filterType: 'set',
      values: ['blue', 'green', 'red'],
    });
  });

  it('ticking Select all with a search adds only the matching values', () => {
    const { el, api } = setup();
    api.setColumnFilter('name', { filterType: 'set', values: ['red'] });
    filterBtn(el).click();
    vi.useFakeTimers();
    typeSearch(el, 'ab');
    vi.advanceTimersByTime(150);
    const cb = selectAll(el);
    // Over the matches: none selected
    expect(cb.checked).toBe(false);
    expect(cb.indeterminate).toBe(false);
    cb.checked = true;
    cb.dispatchEvent(new Event('change'));
    apply(el);
    expect(api.getFilterModel().name).toEqual({
      filterType: 'set',
      values: ['abc', 'red', 'xab'],
    });
  });

  it('computes checked and indeterminate over the matches', () => {
    const { el, api } = setup();
    api.setColumnFilter('name', { filterType: 'set', values: ['abc', 'red'] });
    filterBtn(el).click();
    vi.useFakeTimers();
    typeSearch(el, 'ab');
    vi.advanceTimersByTime(150);
    const cb = selectAll(el);
    expect(cb.checked).toBe(false);
    expect(cb.indeterminate).toBe(true);
    // Tick the other match: all matches selected, though blue and green are not
    const xab = listOptions(el)
      .find((l) => l.textContent === 'xab')!
      .querySelector('input')!;
    xab.checked = true;
    xab.dispatchEvent(new Event('change'));
    expect(cb.checked).toBe(true);
    expect(cb.indeterminate).toBe(false);
  });

  it('uses the typed search even before the debounce has run', () => {
    const { el, api } = setup();
    filterBtn(el).click();
    vi.useFakeTimers();
    typeSearch(el, 'ab');
    const cb = selectAll(el);
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    expect(listOptions(el).map((l) => l.textContent)).toEqual(['abc', 'xab']);
    apply(el);
    expect(api.getFilterModel().name).toEqual({
      filterType: 'set',
      values: ['blue', 'green', 'red'],
    });
  });

  it('Select all with every value selected and a search applies no filter', () => {
    const { el, api } = setup();
    filterBtn(el).click();
    vi.useFakeTimers();
    typeSearch(el, 'ab');
    vi.advanceTimersByTime(150);
    apply(el);
    expect(api.getFilterModel().name).toBeUndefined();
  });
});

describe('floating set filter: cap', () => {
  it('offers at most 500 values plus More…, which opens the filter', () => {
    const { el, api } = setup({}, MANY);
    const select = floatingSelect(el);
    const opts = [...select.options];
    // All, 500 values, More…
    expect(opts).toHaveLength(502);
    expect(opts[0]!.value).toBe('');
    expect(opts[1]!.value).toBe('v000000');
    expect(opts[500]!.value).toBe('v000499');
    const more = opts[501]!;
    expect(more.textContent).toBe('More…');

    select.value = more.value;
    select.dispatchEvent(new Event('change'));
    expect(api.getFilterModel().name).toBeUndefined();
    // Back on All, and the column's filter is open
    expect(select.value).toBe('');
    expect(popover(el).dataset.stPopoverOpen).toBe('true');
    expect(listOptions(el)).toHaveLength(500);
  }, 30_000);

  it('returns focus to the select after Escape and after Apply', () => {
    const { el, api } = setup({}, MANY);
    const select = floatingSelect(el);
    const openMore = () => {
      select.focus();
      select.value = select.options[select.options.length - 1]!.value;
      select.dispatchEvent(new Event('change'));
      expect(document.activeElement).toBe(search(el));
    };
    openMore();
    search(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(popover(el).dataset.stPopoverOpen).not.toBe('true');
    expect(document.activeElement).toBe(floatingSelect(el));

    openMore();
    // Clear every value, then find one past the cap and tick it
    selectAll(el).checked = false;
    selectAll(el).dispatchEvent(new Event('change'));
    vi.useFakeTimers();
    typeSearch(el, 'v090000');
    vi.advanceTimersByTime(150);
    listOptions(el)[0]!.querySelector('input')!.click();
    apply(el);
    expect(api.getFilterModel().name).toEqual({ filterType: 'set', values: ['v090000'] });
    expect(document.activeElement).toBe(floatingSelect(el));
    expect(floatingSelect(el).value).toBe('v090000');
  }, 30_000);

  it('still shows a chosen value past the cap', () => {
    const { el, api } = setup({}, MANY);
    api.setColumnFilter('name', { filterType: 'set', values: ['v090000'] });
    const select = floatingSelect(el);
    expect(select.value).toBe('v090000');
    expect(select.options.length).toBeLessThanOrEqual(503);
  }, 30_000);

  it('rebuilds the options only when what they show changes', () => {
    const { el, api } = setup();
    const select = floatingSelect(el);
    const first = select.options[1];
    api.applyTransaction({ update: [{ id: 1, name: 'abc' }] });
    expect(select.options[1]).toBe(first);
    api.applyTransaction({ add: [{ id: 6, name: 'aaa' }] });
    expect([...select.options].map((o) => o.value)).toEqual([
      '',
      'aaa',
      'abc',
      'blue',
      'green',
      'red',
      'xab',
    ]);
  });
});

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

describe('filters', () => {
  it('floating number filter shows the operator chosen in the filter popover and keeps it', () => {
    vi.useFakeTimers();
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'n', filter: 'number', floatingFilter: true }],
      rowData: [{ n: 5 }, { n: 15 }, { n: 25 }],
    });
    api.setColumnFilter('n', { filterType: 'number', operator: 'greaterThan', value: 10 });
    const input = el.querySelector('.st-floating-input') as HTMLInputElement;
    expect(input.value).toBe('>10');
    input.value = '>20';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(200);
    expect(api.getFilterModel().n).toEqual({
      filterType: 'number',
      operator: 'greaterThan',
      value: 20,
    });
    expect(api.getFilteredRowCount()).toBe(1);
    api.destroy();
  });

  it('set filter popover ignores selected values that are no longer in the data', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'c', filter: 'set' }],
      rowData: [{ c: 'A' }, { c: 'B' }],
    });
    // 'Z' disappeared from the data; A and Z selected
    api.setColumnFilter('c', { filterType: 'set', values: ['A', 'Z'] });
    (el.querySelector('.st-filter-btn') as HTMLButtonElement).click();
    const form = el.querySelector('.st-popover form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(api.getFilterModel().c).toEqual({ filterType: 'set', values: ['A'] });
    expect(api.getFilteredRowCount()).toBe(1);
    api.destroy();
  });
});

describe('set filter options', () => {
  it('shows blanks as (Blank), never as the "All" value, and skips blank tree parents', () => {
    const el = host();
    const api = createGrid(el, {
      rowData: [{ t: 'A' }, { t: '' }, { t: null }],
      columnDefs: [{ field: 't', filter: 'set', floatingFilter: true }],
    });
    const select = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    expect([...select.options].map((o) => o.value)).toEqual(['', '(Blank)', 'A']);
    api.setColumnFilter('t', { filterType: 'set', values: ['(Blank)'] });
    expect(api.getFilteredRowCount()).toBe(2);
    api.destroy();

    // Tree: the owner row (a parent) has no type; with every leaf typed, no (Blank) choice
    const t = grid({
      rowData: devices().map((d) => (d.id === 'd3' ? { ...d, type: 'Rugged' } : d)),
    });
    const opts = [...t.el.querySelector<HTMLSelectElement>('.st-floating-select')!.options].map(
      (o) => o.value,
    );
    expect(opts).toEqual(['', 'Phone', 'Rugged', 'Tablet']);
    t.api.destroy();
  });

  it('come from filterValues when given', () => {
    const { el, api } = grid({
      columnDefs: [
        { field: 'name' },
        {
          field: 'type',
          filter: 'set',
          floatingFilter: true,
          filterValues: ['Tablet', 'Phone', 'Watch'],
        },
        {
          field: 'battery',
          filter: 'set',
          floatingFilter: true,
          filterValues: ({ values }) => values.filter((v) => v !== '(Blank)').reverse(),
        },
      ],
    });
    const [typeSel, batSel] = el.querySelectorAll<HTMLSelectElement>('.st-floating-select');
    expect([...typeSel!.options].map((o) => o.value)).toEqual(['', 'Tablet', 'Phone', 'Watch']);
    expect([...batSel!.options].map((o) => o.value)).toEqual(['', '80', '55', '15', '0']);
    api.destroy();
  });

  it('show "N selected" in the floating dropdown for several values', () => {
    const { el, api } = grid();
    api.setColumnFilter('type', { filterType: 'set', values: ['Phone', 'Tablet'] });
    const select = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    expect(select.options[select.selectedIndex]!.textContent).toBe('2 selected');
    expect(select.options[select.selectedIndex]!.hidden).toBe(true);
    // Choosing All still clears it
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(api.getFilterModel().type).toBeUndefined();
    api.destroy();
  });
});
