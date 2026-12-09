import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';
import {
  describeFilterModel,
  formatNumberFilterText,
  parseNumberFilterText,
} from '../src/pipeline/filter-text.js';
import { dateRangeCondition, EARLIEST_DAY } from '../src/renderer/filter-conditions.js';
import { grid } from './fixtures/device-tree.js';

// The active filter summaries: date ranges with an open end, and numbers in the grid locale.

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  vi.useRealTimers();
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

describe('floating number filter', () => {
  it('parses comparisons and ranges', () => {
    expect(parseNumberFilterText('20')).toEqual({
      filterType: 'number',
      operator: 'equals',
      value: 20,
    });
    expect(parseNumberFilterText('<20')).toMatchObject({ operator: 'lessThan', value: 20 });
    expect(parseNumberFilterText('<= 20')).toMatchObject({
      operator: 'lessThanOrEqual',
      value: 20,
    });
    expect(parseNumberFilterText('>50')).toMatchObject({ operator: 'greaterThan', value: 50 });
    expect(parseNumberFilterText('>=1,5')).toMatchObject({
      operator: 'greaterThanOrEqual',
      value: 1.5,
    });
    expect(parseNumberFilterText('!=0')).toMatchObject({ operator: 'notEqual', value: 0 });
    expect(parseNumberFilterText('-5')).toMatchObject({ operator: 'equals', value: -5 });
    expect(parseNumberFilterText('20-10')).toMatchObject({
      operator: 'inRange',
      value: 10,
      valueTo: 20,
    });
    expect(parseNumberFilterText('-5 - 5')).toMatchObject({
      operator: 'inRange',
      value: -5,
      valueTo: 5,
    });
    expect(parseNumberFilterText('')).toBeNull();
    expect(parseNumberFilterText('<')).toBeUndefined();
    expect(parseNumberFilterText('abc')).toBeUndefined();
    for (const text of ['20', '<20', '<=20', '>50', '>=50', '!=0', '10-20']) {
      expect(formatNumberFilterText(parseNumberFilterText(text)!)).toBe(text);
    }
  });

  it('applies typed comparisons and leaves the filter alone on incomplete text', () => {
    vi.useFakeTimers();
    const { el, api } = grid();
    const input = el.querySelector<HTMLInputElement>('.st-floating-input')!;
    expect(input.type).toBe('text');
    input.value = '<20';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(200);
    expect(api.getFilterModel().battery).toEqual({
      filterType: 'number',
      operator: 'lessThan',
      value: 20,
    });
    input.value = '<';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(200);
    expect(api.getFilterModel().battery).toMatchObject({ operator: 'lessThan', value: 20 });
    api.destroy();
  });
});

describe('active filter summaries in the floating row', () => {
  it('show a filter set in the column menu and clear it', () => {
    const { el, api } = grid();
    api.setColumnFilter('drift', { filterType: 'number', operator: 'lessThan', value: 1 });
    const chip = el.querySelector('.st-floating-cell .st-floating-summary')!;
    expect(chip.querySelector('.st-floating-summary-text')!.textContent).toBe('< 1');
    chip.querySelector<HTMLButtonElement>('.st-floating-summary-clear')!.click();
    expect(api.getFilterModel().drift).toBeUndefined();
    expect(el.querySelector('.st-floating-summary')).toBeNull();
    api.destroy();
  });

  it('describe each filter type', () => {
    expect(describeFilterModel({ filterType: 'set', values: ['A'] })).toBe('A');
    expect(describeFilterModel({ filterType: 'set', values: ['A', 'B', 'C'] })).toBe('3 selected');
    expect(
      describeFilterModel({ filterType: 'number', operator: 'inRange', value: 1, valueTo: 5 }),
    ).toBe('1–5');
    expect(describeFilterModel({ filterType: 'text', operator: 'contains', value: 'ab' })).toBe(
      '“ab”',
    );
    expect(
      describeFilterModel({ filterType: 'date', operator: 'before', value: '2026-01-01' }),
    ).toBe('before 2026-01-01');
    expect(describeFilterModel({ filterType: 'text', operator: 'blank' })).toBe('Blank');
  });
});
