import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

// jsdom has no CSS Custom Highlight API: a Set-like stand-in lets the renderer add its ranges.
// It must be in place before the first grid looks for it (the renderer caches the lookup).
const registry = new Map<string, Set<Range>>();
beforeAll(() => {
  class FakeHighlight extends Set<Range> {}
  vi.stubGlobal('Highlight', FakeHighlight);
  vi.stubGlobal('CSS', { highlights: registry, supports: () => false, escape: (s: string) => s });
});

type Row = { id: number; name: string; city: string };

const hosts: HTMLElement[] = [];
const grids: { destroy: () => void }[] = [];
let gridWidth = 1000;

beforeEach(() => {
  gridWidth = 1000;
  // The grid root's width decides the layout (jsdom has no layout)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('st-grid') || this.classList.contains('st-grid-surface')
      ? gridWidth
      : 0;
  });
});

afterEach(() => {
  for (const api of grids.splice(0).reverse()) api.destroy();
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [
      { id: 1, name: 'Sensor', city: 'Napoli' },
      { id: 2, name: 'Probe', city: 'Oslo' },
    ],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'name' }, { field: 'city', headerName: 'Name of city' }],
    ...options,
  });
  grids.push(api);
  return { el, api };
}

const describeRange = (r: Range) =>
  `${(r.startContainer.parentElement as HTMLElement).className}:${r.toString()}`;
const matchRanges = () => [...(registry.get('st-find') ?? [])];
const activeRanges = () => [...(registry.get('st-find-active') ?? [])];

describe('card sort bar', () => {
  it('keeps the select connected and focused after picking a column', () => {
    const { el, api } = setup({ layout: 'list' });
    const select = el.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    expect(select).not.toBeNull();
    select.focus();
    select.value = 'city';
    select.dispatchEvent(new Event('change'));
    expect(api.getSortModel()).toEqual([{ colId: 'city', sort: 'asc' }]);
    expect(select.isConnected).toBe(true);
    expect(document.activeElement).toBe(select);
    expect(select.value).toBe('city');
    // Arrow keys in a closed select fire change on every press: the next step works too
    select.value = 'name';
    select.dispatchEvent(new Event('change'));
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
    expect(document.activeElement).toBe(select);
  });

  it('keeps focus on the direction button and updates it in place', () => {
    const { el, api } = setup({ layout: 'list' });
    const select = el.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    const dir = el.querySelector<HTMLButtonElement>('.st-card-sort-dir')!;
    expect(dir.disabled).toBe(true);
    select.value = 'city';
    select.dispatchEvent(new Event('change'));
    expect(dir.isConnected).toBe(true);
    expect(dir.disabled).toBe(false);
    expect(dir.textContent).toBe('↑');
    dir.focus();
    dir.click();
    expect(api.getSortModel()).toEqual([{ colId: 'city', sort: 'desc' }]);
    expect(dir.isConnected).toBe(true);
    expect(document.activeElement).toBe(dir);
    expect(dir.textContent).toBe('↓');
    expect(dir.getAttribute('aria-label')).toMatch(/descending/i);
    dir.click();
    expect(api.getSortModel()).toEqual([{ colId: 'city', sort: 'asc' }]);
    expect(document.activeElement).toBe(dir);
    // Sorting from elsewhere (the API) shows in the same controls
    api.setSortModel([]);
    expect(select.isConnected).toBe(true);
    expect(select.value).toBe('');
    expect(dir.disabled).toBe(true);
  });

  it('lists new columns and headers without replacing the select', () => {
    const { el, api } = setup({ layout: 'list' });
    const select = el.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    api.updateOptions({
      columnDefs: [
        { field: 'name', headerName: 'Device' },
        { field: 'city', headerName: 'Name of city' },
      ],
    });
    expect(el.querySelector('.st-card-sort-select')).toBe(select);
    expect([...select.options].map((o) => o.textContent)).toContain('Device');
  });
});

describe('find in cards', () => {
  it('highlights the value, not the field label, when both contain the text', () => {
    gridWidth = 380;
    setup({ cardLayout: true, findSearchValue: 'na' });
    // "Napoli" once; the label "Name of city" is not counted, so it is not highlighted
    const all = [...matchRanges(), ...activeRanges()].map(describeRange);
    expect(all.some((d) => d.startsWith('st-card-label'))).toBe(false);
    expect(activeRanges().map(describeRange)).toEqual(['st-cell-value:Na']);
  });

  it('leaves the subtitle out of the highlighted text', () => {
    setup({
      findSearchValue: 'sens',
      columnDefs: [{ field: 'name', cellSubtitle: 'sens-01' }, { field: 'city' }],
    });
    // Only "Sensor" counts; the subtitle "sens-01" next to it does not
    const all = [...matchRanges(), ...activeRanges()].map(describeRange);
    expect(all).toEqual(['st-cell-value:Sens']);
  });

  it('keeps the ranges of unchanged cells across a render that does not change find', () => {
    const { api } = setup({
      findSearchValue: 'o',
      masterDetail: true,
      detailCellRenderer: () => 'details',
    });
    const before = [...matchRanges(), ...activeRanges()];
    expect(before.length).toBeGreaterThan(0);
    // Opening a detail panel renders the body again; the matches stay the same
    api.setRowExpanded('2', true);
    const after = [...matchRanges(), ...activeRanges()];
    expect(after).toHaveLength(before.length);
    for (const r of before) expect(after).toContain(r);
  });
});

describe('find in a nested grid', () => {
  it("keeps the nested grid's match classes when the outer grid renders", () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    let inner: GridApi<{ x: string }> | null = null;
    const outer = createGrid<{ id: string; name: string }>(el, {
      rowData: [
        { id: '1', name: 'alpha' },
        { id: '2', name: 'beta' },
      ],
      columnDefs: [{ field: 'name' }],
      getRowId: ({ data }) => data.id,
      masterDetail: true,
      detailCellRenderer: () => {
        const d = document.createElement('div');
        inner = createGrid<{ x: string }>(d, {
          rowData: [{ x: 'foo' }, { x: 'bar foo' }],
          columnDefs: [{ field: 'x' }],
          findSearchValue: 'foo',
        });
        grids.push(inner);
        return d;
      },
    });
    grids.unshift(outer);
    outer.setRowExpanded('1', true);
    const nested = () => [
      el.querySelectorAll('.st-detail-row .st-find-match').length,
      el.querySelectorAll('.st-detail-row .st-find-active').length,
    ];
    expect(inner).not.toBeNull();
    expect(nested()).toEqual([2, 1]);
    outer.updateOptions({ findSearchValue: 'alpha' });
    expect(nested()).toEqual([2, 1]);
    outer.updateOptions({ findSearchValue: 'beta' });
    expect(nested()).toEqual([2, 1]);
    // The outer grid's own match is marked as before
    const own = [...el.querySelectorAll('.st-find-match')].filter(
      (c) => !c.closest('.st-detail-row'),
    );
    expect(own).toHaveLength(1);
  });
});
