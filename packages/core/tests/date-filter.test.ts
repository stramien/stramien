import { afterEach, describe, expect, it } from 'vitest';
import type { DateFilterModel } from '../src/api/types.js';
import {
  createGrid,
  type GridApi,
  getFormattedCellValue,
  matchesColumnFilter,
  type ResolvedColDef,
  type RowNode,
} from '../src/index.js';
import { dateRangeCondition, EARLIEST_DAY } from '../src/renderer/filter-conditions.js';
import { toLocalDayMs } from '../src/values/value-semantics.js';

// A date range with only an end date stores EARLIEST_DAY ('0001-01-01') as its start. Years
// 0-99 must stay those years rather than map to 1900-1999, or dates before 1901 fall out of
// such a range.

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

/** UTC ms of a year, month (1-12) and day, without the 0-99 → 1900s mapping of Date.UTC. */
function utcDay(y: number, m: number, d: number): number {
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date.getTime();
}

describe('toLocalDayMs for early years', () => {
  it('keeps years 0-99 and before 1901 as they are', () => {
    expect(toLocalDayMs(EARLIEST_DAY)).toBe(utcDay(1, 1, 1));
    expect(toLocalDayMs('0099-12-31')).toBe(utcDay(99, 12, 31));
    expect(toLocalDayMs('1850-06-01')).toBe(utcDay(1850, 6, 1));
    expect(toLocalDayMs(EARLIEST_DAY)!).toBeLessThan(toLocalDayMs('1850-06-01')!);
  });

  it('keeps leap days in years under 100 and rejects ones that do not exist', () => {
    expect(toLocalDayMs('0004-02-29')).toBe(utcDay(4, 2, 29));
    expect(toLocalDayMs('0001-02-29')).toBeNull();
  });

  it('keeps the year of Date objects in years 0-99', () => {
    const early = new Date(2000, 5, 15);
    early.setFullYear(42);
    expect(toLocalDayMs(early)).toBe(utcDay(42, 6, 15));
  });
});

describe('date range filters with an open start', () => {
  interface Row {
    id: number;
    when: string;
  }

  function grid(rows: Row[]) {
    const el = document.createElement('div');
    el.style.cssText = 'width:600px;height:400px';
    document.body.appendChild(el);
    hosts.push(el);
    return createGrid<Row>(el, {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'when', filter: 'date' }],
    });
  }

  function shownIds(api: ReturnType<typeof grid>): number[] {
    return api.getFilteredRows().flatMap((node) => (node.data ? [node.data.id] : []));
  }

  it('match dates before 1901 when only an end date is given', () => {
    const api = grid([
      { id: 1, when: '1850-06-01' },
      { id: 2, when: '1901-01-01' },
      { id: 3, when: '2024-02-29' },
      { id: 4, when: '2024-03-02' },
    ]);
    const condition = dateRangeCondition('', '2024-03-01')!;
    expect(condition.value).toBe(EARLIEST_DAY);
    api.setColumnFilter('when', { filterType: 'date', ...condition } as DateFilterModel);
    expect(shownIds(api)).toEqual([1, 2, 3]);
    api.destroy();
  });
});

function withTimeZone(tz: string, fn: () => void): void {
  const prev = process.env.TZ;
  process.env.TZ = tz;
  try {
    fn();
  } finally {
    if (prev === undefined) delete process.env.TZ;
    else process.env.TZ = prev;
  }
}

describe('local calendar dates', () => {
  const col = { colId: 'd', field: 'd', dataType: 'date' } as ResolvedColDef<
    { d: unknown },
    unknown
  >;
  const api = {} as GridApi<{ d: unknown }>;
  const node = (d: unknown): RowNode<{ d: unknown }> => ({
    id: '0',
    data: { d },
    sourceIndex: 0,
    rowIndex: 0,
    selected: false,
  });

  for (const tz of ['Europe/Amsterdam', 'Asia/Tokyo', 'America/Los_Angeles']) {
    it(`formats and filters local Dates by their local calendar day (${tz})`, () => {
      withTimeZone(tz, () => {
        const local = new Date(2024, 0, 15);
        expect(getFormattedCellValue(node(local), col, local, api)).toBe('2024-01-15');
        expect(
          matchesColumnFilter(
            node(local),
            col,
            { filterType: 'date', operator: 'equals', value: '2024-01-15' },
            api,
          ),
        ).toBe(true);
        // ISO date strings keep their literal calendar day in every zone
        expect(
          matchesColumnFilter(
            node('2024-01-15'),
            col,
            { filterType: 'date', operator: 'equals', value: '2024-01-15' },
            api,
          ),
        ).toBe(true);
      });
    });
  }
});
