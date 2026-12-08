import { afterEach, describe, expect, it } from 'vitest';
import { createGrid } from '../src/index.js';
import { describeFilterModel } from '../src/pipeline/filter-text.js';
import { dateRangeCondition, EARLIEST_DAY } from '../src/renderer/filter-conditions.js';

// The active filter summaries: date ranges with an open end, and numbers in the grid locale.

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

describe('date range summaries', () => {
  it('show a range with only an end date as up to that date', () => {
    const condition = dateRangeCondition('', '2024-03-01')!;
    expect(describeFilterModel({ filterType: 'date', ...condition })).toBe('≤ 2024-03-01');
    expect(
      describeFilterModel({
        filterType: 'date',
        operator: 'inRange',
        value: '',
        valueTo: '2024-03-01',
      }),
    ).toBe('≤ 2024-03-01');
  });

  it('show a range with only a start date as from that date', () => {
    const condition = dateRangeCondition('2024-03-01', '')!;
    expect(describeFilterModel({ filterType: 'date', ...condition })).toBe('≥ 2024-03-01');
  });

  it('show both ends of a closed range', () => {
    expect(
      describeFilterModel({
        filterType: 'date',
        operator: 'inRange',
        value: '2024-01-01',
        valueTo: '2024-03-01',
      }),
    ).toBe('2024-01-01–2024-03-01');
    expect(
      describeFilterModel({
        filterType: 'date',
        operator: 'inRange',
        value: EARLIEST_DAY,
        valueTo: '2024-03-01',
        join: 'and',
        condition2: { operator: 'notBlank' },
      }),
    ).toBe('≤ 2024-03-01 AND Not blank');
  });
});

describe('number summaries in the grid locale', () => {
  it('use the decimal separator of the locale', () => {
    const atLeast = { filterType: 'number', operator: 'greaterThanOrEqual', value: 1.5 } as const;
    const range = { filterType: 'number', operator: 'inRange', value: 0.5, valueTo: 2.25 } as const;
    expect(describeFilterModel(atLeast, undefined, 'en-US')).toBe('≥ 1.5');
    expect(describeFilterModel(atLeast, undefined, 'de-DE')).toBe('≥ 1,5');
    expect(describeFilterModel(range, undefined, 'en-US')).toBe('0.5–2.25');
    expect(describeFilterModel(range, undefined, 'de-DE')).toBe('0,5–2,25');
  });

  it('appear in the floating row chip with the grid locale', () => {
    const el = document.createElement('div');
    el.style.cssText = 'width:600px;height:400px';
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<{ id: number; name: string; drift: number }>(el, {
      rowData: [{ id: 1, name: 'a', drift: 1.5 }],
      locale: 'de-DE',
      columnDefs: [
        { field: 'name', filter: 'text', floatingFilter: true },
        { field: 'drift', filter: 'number' },
      ],
    });
    api.setColumnFilter('drift', {
      filterType: 'number',
      operator: 'greaterThanOrEqual',
      value: 1.5,
    });
    const chip = el.querySelector('.st-floating-cell .st-floating-summary-text');
    expect(chip?.textContent).toBe('≥ 1,5');
    api.destroy();
  });
});
