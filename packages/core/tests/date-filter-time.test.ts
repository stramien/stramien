import { describe, expect, it } from 'vitest';
import type { DateFilterCondition, GridOptions } from '../src/index.js';
import { describeFilterModel } from '../src/pipeline/filter-text.js';
import { mountGrid } from './helpers.js';

interface Row {
  id: string;
  at: unknown;
}

const rowData: Row[] = [
  { id: 'before', at: '2026-03-03T23:59:59' },
  { id: 'midnight', at: '2026-03-04' },
  { id: 'start', at: '2026-03-04T10:30:00' },
  { id: 'within', at: new Date(2026, 2, 4, 10, 30, 59, 999) },
  { id: 'later', at: new Date(2026, 2, 4, 10, 31).getTime() },
  { id: 'nextDay', at: '2026-03-05T00:00' },
  { id: 'blank', at: null },
];

function mount(options: Partial<GridOptions<Row>> = {}) {
  return mountGrid<Row>({
    rowData,
    getRowId: ({ data }) => data.id,
    columnDefs: [
      {
        field: 'at',
        headerName: 'At',
        dataType: 'date',
        filter: 'date',
        filterTime: true,
        floatingFilter: true,
      },
    ],
    ...options,
  });
}

function shown(condition: DateFilterCondition): string[] {
  const { api } = mount();
  api.setColumnFilter('at', { filterType: 'date', ...condition });
  return api.getDisplayedRows().map((r) => r.id);
}

describe('date filters with a time', () => {
  it('matches the whole minute with equals', () => {
    expect(shown({ operator: 'equals', value: '2026-03-04T10:30' })).toEqual(['start', 'within']);
  });

  it('leaves the minute itself out of before and after', () => {
    expect(shown({ operator: 'before', value: '2026-03-04T10:30' })).toEqual([
      'before',
      'midnight',
    ]);
    expect(shown({ operator: 'after', value: '2026-03-04T10:30' })).toEqual(['later', 'nextDay']);
  });

  it('includes both ends of a range, in either order', () => {
    const [a, b] = ['2026-03-04T00:00', '2026-03-04T10:30'];
    const expected = ['midnight', 'start', 'within'];
    expect(shown({ operator: 'inRange', value: a, valueTo: b })).toEqual(expected);
    expect(shown({ operator: 'inRange', value: b, valueTo: a })).toEqual(expected);
  });

  it('mixes a time on one end with a whole day on the other', () => {
    expect(
      shown({ operator: 'inRange', value: '2026-03-04T10:30', valueTo: '2026-03-04' }),
    ).toEqual(['start', 'within', 'later']);
    expect(
      shown({ operator: 'inRange', value: '2026-03-04', valueTo: '2026-03-04T10:29' }),
    ).toEqual(['midnight']);
  });

  it('keeps a filter without a time about the whole day', () => {
    const day = ['midnight', 'start', 'within', 'later'];
    expect(shown({ operator: 'equals', value: '2026-03-04' })).toEqual(day);
    expect(shown({ operator: 'after', value: '2026-03-04' })).toEqual(['nextDay']);
    // The shape other grids save: a day, as before
    expect(shown({ operator: 'equals', value: '2026-03-04 00:00:00' })).toEqual(day);
  });

  it('survives saving and restoring the state', () => {
    const { api } = mount();
    const model = {
      at: { filterType: 'date', operator: 'after', value: '2026-03-04T10:30' },
    } as const;
    api.setFilterModel(model);
    const state = JSON.parse(JSON.stringify(api.getState()));
    const again = mount({ initialState: state }).api;
    expect(again.getFilterModel()).toEqual(model);
    expect(again.getDisplayedRows().map((r) => r.id)).toEqual(['later', 'nextDay']);
  });

  it('reads in summaries, in the locale when there is one', () => {
    const model = {
      filterType: 'date',
      operator: 'inRange',
      value: '2026-03-04T10:30',
      valueTo: '2026-03-05',
    } as const;
    expect(describeFilterModel(model)).toBe('2026-03-04 10:30–2026-03-05');
    expect(describeFilterModel(model, undefined, 'nl-NL')).toBe('04-03-2026 10:30–05-03-2026');
  });

  it('shows read-only in the floating filter, which takes days', () => {
    const { api, el } = mount();
    const input = el.querySelector<HTMLInputElement>('.st-floating-input')!;
    api.setColumnFilter('at', {
      filterType: 'date',
      operator: 'after',
      value: '2026-03-04T10:30',
    });
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe('after 2026-03-04 10:30');
    api.setColumnFilter('at', { filterType: 'date', operator: 'after', value: '2026-03-04' });
    expect(input.readOnly).toBe(false);
    expect(input.type).toBe('date');
    expect(input.value).toBe('2026-03-04');
  });

  it('has a time field in the filter panel only for filterTime columns', () => {
    const { api, el } = mount({ filterPanel: true });
    const [from, fromTime, to, toTime] = [
      ...el.querySelectorAll<HTMLInputElement>('.st-filter-range input'),
    ] as [HTMLInputElement, HTMLInputElement, HTMLInputElement, HTMLInputElement];
    expect(fromTime.type).toBe('time');
    // A time needs a day
    expect(fromTime.disabled).toBe(true);
    const type = (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    type(from, '2026-03-04');
    expect(api.getFilterModel().at).toMatchObject({ value: '2026-03-04', valueTo: null });
    expect(fromTime.disabled).toBe(false);
    type(fromTime, '10:30');
    type(to, '2026-03-04');
    type(toTime, '10:30');
    expect(api.getFilterModel().at).toEqual({
      filterType: 'date',
      operator: 'inRange',
      value: '2026-03-04T10:30',
      valueTo: '2026-03-04T10:30',
    });
    // Clearing the time goes back to the whole day
    type(toTime, '');
    expect(api.getFilterModel().at).toMatchObject({ valueTo: '2026-03-04' });

    const plain = mount({ filterPanel: true, columnDefs: [{ field: 'at', filter: 'date' }] });
    expect(plain.el.querySelectorAll('.st-filter-range input')).toHaveLength(2);
  });
});
