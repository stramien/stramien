import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';
import { describeFilterModel } from '../src/pipeline/filter-text.js';

type Row = { id: number; name: string; age: number | null; joined: string };

const ROWS: Row[] = [
  { id: 1, name: 'Anna', age: 4, joined: '2026-01-10' },
  { id: 2, name: 'Bram', age: 8, joined: '2026-02-10' },
  { id: 3, name: 'Chen', age: null, joined: '2026-03-10' },
  { id: 4, name: 'Dewi', age: 12, joined: '2026-04-10' },
  { id: 5, name: 'Emre', age: 30, joined: '2026-05-10' },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  for (const p of document.querySelectorAll('.st-popover')) p.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: ROWS,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name', filter: 'text', floatingFilter: true },
      { field: 'age', dataType: 'number', filter: 'number', floatingFilter: true },
      { field: 'joined', dataType: 'date', filter: 'date' },
    ],
    ...options,
  });
  return { el, api };
}

const names = (api: GridApi<Row>) => api.getDisplayedRows().map((n) => n.data.name);

describe('two-condition filters', () => {
  it('combines with OR and AND, blank tests included', () => {
    const { api } = setup();
    api.setColumnFilter('age', {
      filterType: 'number',
      operator: 'blank',
      join: 'or',
      condition2: { operator: 'greaterThan', value: 5 },
    });
    expect(names(api)).toEqual(['Bram', 'Chen', 'Dewi', 'Emre']);

    api.setColumnFilter('age', {
      filterType: 'number',
      operator: 'notBlank',
      join: 'and',
      condition2: { operator: 'lessThan', value: 10 },
    });
    expect(names(api)).toEqual(['Anna', 'Bram']);

    // join defaults to AND
    api.setColumnFilter('age', {
      filterType: 'number',
      operator: 'greaterThanOrEqual',
      value: 8,
      condition2: { operator: 'lessThanOrEqual', value: 12 },
    });
    expect(names(api)).toEqual(['Bram', 'Dewi']);

    api.setColumnFilter('age', null);
    api.setColumnFilter('name', {
      filterType: 'text',
      operator: 'startsWith',
      value: 'a',
      join: 'or',
      condition2: { operator: 'endsWith', value: 're' },
    });
    expect(names(api)).toEqual(['Anna', 'Emre']);

    api.setColumnFilter('name', null);
    api.setColumnFilter('joined', {
      filterType: 'date',
      operator: 'before',
      value: '2026-02-01',
      join: 'or',
      condition2: { operator: 'after', value: '2026-04-30' },
    });
    expect(names(api)).toEqual(['Anna', 'Emre']);
  });

  it('drops an incomplete second condition instead of matching every row', () => {
    const changed = vi.fn();
    const { api } = setup({ onFilterChanged: changed });
    api.setColumnFilter('age', {
      filterType: 'number',
      operator: 'greaterThan',
      value: 10,
      join: 'or',
      condition2: { operator: 'equals', value: null },
    });
    expect(names(api)).toEqual(['Dewi', 'Emre']);
    expect(api.getFilterModel().age).toEqual({
      filterType: 'number',
      operator: 'greaterThan',
      value: 10,
    });
    expect(changed.mock.calls[0]![0].filterModel.age.condition2).toBeUndefined();
    // Also through setFilterModel and applyState
    api.setFilterModel({
      name: {
        filterType: 'text',
        operator: 'contains',
        value: 'e',
        condition2: { operator: 'equals', value: ' ' },
      },
    });
    expect(api.getFilterModel().name).toEqual({
      filterType: 'text',
      operator: 'contains',
      value: 'e',
    });
  });

  it('describes both conditions', () => {
    expect(
      describeFilterModel({
        filterType: 'number',
        operator: 'greaterThanOrEqual',
        value: 8,
        join: 'or',
        condition2: { operator: 'blank' },
      }),
    ).toBe('≥ 8 OR Blank');
    expect(
      describeFilterModel({
        filterType: 'text',
        operator: 'contains',
        value: 'a',
        condition2: { operator: 'notContains', value: 'b' },
      }),
    ).toBe(
      `“a” AND ${describeFilterModel({ filterType: 'text', operator: 'notContains', value: 'b' })}`,
    );
  });

  it('builds the second condition in the column filter popover', () => {
    const { el, api } = setup();
    const header = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="age"]')!;
    header.querySelector<HTMLElement>('.st-filter-btn')!.click();
    const form = document.querySelector<HTMLFormElement>(
      '.st-popover form, form.st-popover-stack',
    )!;
    const rows = form.querySelectorAll<HTMLElement>('.st-filter-condition');
    expect(rows).toHaveLength(2);
    const join = form.querySelector<HTMLElement>('.st-filter-join')!;
    // The second condition shows once the first is complete
    expect(rows[1]!.hidden).toBe(true);
    expect(join.hidden).toBe(true);
    const [sel1, sel2] = [
      ...form.querySelectorAll<HTMLSelectElement>('.st-filter-condition select'),
    ];
    const [in1] = [...rows[0]!.querySelectorAll<HTMLInputElement>('input')];
    sel1!.value = 'lessThan';
    sel1!.dispatchEvent(new Event('change', { bubbles: true }));
    in1!.value = '5';
    in1!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(rows[1]!.hidden).toBe(false);
    expect(join.hidden).toBe(false);
    sel2!.value = 'greaterThan';
    sel2!.dispatchEvent(new Event('change', { bubbles: true }));
    const in2 = rows[1]!.querySelector<HTMLInputElement>('input')!;
    in2.value = '20';
    join.querySelector<HTMLInputElement>('input[value="or"]')!.checked = true;
    form.requestSubmit();
    expect(api.getFilterModel().age).toEqual({
      filterType: 'number',
      operator: 'lessThan',
      value: 5,
      valueTo: null,
      join: 'or',
      condition2: { operator: 'greaterThan', value: 20, valueTo: null },
    });
    expect(names(api)).toEqual(['Anna', 'Emre']);

    // Reopened: both conditions and the join are filled in
    header.querySelector<HTMLElement>('.st-filter-btn')!.click();
    const form2 = document.querySelector<HTMLFormElement>(
      '.st-popover form, form.st-popover-stack',
    )!;
    const rows2 = form2.querySelectorAll<HTMLElement>('.st-filter-condition');
    expect(rows2[1]!.hidden).toBe(false);
    expect(rows2[1]!.querySelector<HTMLInputElement>('input')!.value).toBe('20');
    expect(
      form2.querySelector<HTMLInputElement>('.st-filter-join input[value="or"]')!.checked,
    ).toBe(true);
  });

  it('shows two conditions read-only in the floating filter, and editable again after', () => {
    const { el, api } = setup();
    const input = el.querySelector<HTMLInputElement>(
      '.st-floating-input[data-st-filter-type="number"]',
    )!;
    api.setColumnFilter('age', {
      filterType: 'number',
      operator: 'lessThan',
      value: 5,
      join: 'or',
      condition2: { operator: 'greaterThan', value: 20 },
    });
    const live = () =>
      el.querySelector<HTMLInputElement>('.st-floating-input[data-st-filter-type="number"]')!;
    expect(live().readOnly).toBe(true);
    expect(live().value).toBe('< 5 OR > 20');
    api.setColumnFilter('age', { filterType: 'number', operator: 'lessThan', value: 5 });
    expect(live().readOnly).toBe(false);
    expect(live().value).toBe('<5');
    expect(live().title).not.toContain('OR');
    expect(live().title).not.toBe('');
    expect(input).toBe(live());
  });
});
