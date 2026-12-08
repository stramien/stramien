import { afterEach, describe, expect, it } from 'vitest';
import { parsePastedNumber } from '../src/editing/clipboard.js';
import type { ColDef, GridApi, GridOptions } from '../src/index.js';
import { createGrid } from '../src/index.js';
import { formatNumberFilterText, parseNumberFilterText } from '../src/pipeline/filter-text.js';
import { matchesSearchTerm, parseSearchQuery } from '../src/pipeline/search-query.js';
import {
  formatLocaleNumber,
  isBlankValue,
  parseLocalDate,
  parseLocaleNumber,
  toLocalDayMs,
} from '../src/values/value-semantics.js';

// One shared rule for blank values, calendar days and typed numbers, used by the column
// filters, the floating number filter, the global search and paste (findings C58, C62, C63,
// C66).

const originalTz = process.env.TZ;
let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  process.env.TZ = originalTz;
});

/** Switches the process time zone and checks that the switch took effect. */
function useTimeZone(tz: 'Asia/Tokyo' | 'America/New_York'): void {
  process.env.TZ = tz;
  // January: Tokyo is UTC+9, New York UTC-5
  expect(new Date(2024, 0, 1).getTimezoneOffset()).toBe(tz === 'Asia/Tokyo' ? -540 : 300);
}

function grid<T extends { id: number }>(
  rowData: T[],
  columnDefs: ColDef<T>[],
  extra: Partial<GridOptions<T>> = {},
): GridApi<T> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<T>(el, {
    rowData,
    columnDefs,
    getRowId: (p) => String(p.data.id),
    ...extra,
  });
}

function shownIds<T extends { id: number }>(api: GridApi<T>): number[] {
  return api.getDisplayedRows().map((n) => n.data!.id);
}

describe('date filter on ISO date-times (C58)', () => {
  it('matches a Z timestamp on its local day in Tokyo', () => {
    useTimeZone('Asia/Tokyo');
    // 23:30 UTC on the 10th is 08:30 on the 11th in Tokyo
    const api = grid(
      [
        { id: 1, at: '2024-03-10T23:30:00Z' },
        { id: 2, at: '2024-03-11T10:00:00Z' },
        { id: 3, at: '2024-03-10' },
      ],
      [{ field: 'at', filter: 'date' }],
    );
    api.setFilterModel({ at: { filterType: 'date', operator: 'equals', value: '2024-03-11' } });
    expect(shownIds(api)).toEqual([1, 2]);
    api.setFilterModel({ at: { filterType: 'date', operator: 'equals', value: '2024-03-10' } });
    // A date-only string keeps its literal day
    expect(shownIds(api)).toEqual([3]);
  });

  it('matches a Z timestamp on its local day in New York', () => {
    useTimeZone('America/New_York');
    // 03:00 UTC on the 11th is 22:00 on the 10th in New York; an offset is honoured too
    const api = grid(
      [
        { id: 1, at: '2024-03-11T03:00:00Z' },
        { id: 2, at: '2024-03-11T01:00:00+05:00' },
        { id: 3, at: '2024-03-11' },
      ],
      [{ field: 'at', filter: 'date' }],
    );
    api.setFilterModel({ at: { filterType: 'date', operator: 'equals', value: '2024-03-10' } });
    expect(shownIds(api)).toEqual([1, 2]);
    api.setFilterModel({ at: { filterType: 'date', operator: 'after', value: '2024-03-10' } });
    expect(shownIds(api)).toEqual([3]);
  });
});

describe('search compares dates by local day (C62)', () => {
  const cols = [
    { colId: 'hired', field: 'hired', headerName: 'Hired', dataType: 'date' },
  ] as unknown as Parameters<typeof parseSearchQuery>[1];

  for (const tz of ['Asia/Tokyo', 'America/New_York'] as const) {
    it(`treats a Date with a time as on its day (${tz})`, () => {
      useTimeZone(tz);
      const raw = new Date(2024, 0, 31, 14, 0);
      const match = (q: string) => {
        const { terms } = parseSearchQuery(q, cols);
        return matchesSearchTerm(terms[0]!, raw, '31/01/2024');
      };
      expect(match('hired<=2024-01-31')).toBe(true);
      expect(match('hired>=2024-01-31')).toBe(true);
      expect(match('hired>2024-01-31')).toBe(false);
      expect(match('hired<2024-01-31')).toBe(false);
      expect(match('hired<2024-02-01')).toBe(true);
      expect(match('hired<2024-02')).toBe(true);
      expect(match('hired>2024-01')).toBe(true);
      // An operand with a time compares the moment
      expect(match('hired>2024-01-31T13:00')).toBe(true);
      expect(match('hired>2024-01-31T15:00')).toBe(false);
    });

    it(`treats a Z timestamp as on its local day (${tz})`, () => {
      useTimeZone(tz);
      // 2024-03-10T23:30Z is the 11th in Tokyo; 2024-03-11T03:00Z is the 10th in New York
      const raw = tz === 'Asia/Tokyo' ? '2024-03-10T23:30:00Z' : '2024-03-11T03:00:00Z';
      const day = tz === 'Asia/Tokyo' ? '2024-03-11' : '2024-03-10';
      const { terms } = parseSearchQuery(`hired>=${day}`, cols);
      expect(matchesSearchTerm(terms[0]!, raw, '')).toBe(true);
      const { terms: before } = parseSearchQuery(`hired<${day}`, cols);
      expect(matchesSearchTerm(before[0]!, raw, '')).toBe(false);
    });
  }

  it('applies the same rule through the grid', () => {
    useTimeZone('Asia/Tokyo');
    const api = grid(
      [
        { id: 1, hired: new Date(2024, 0, 31, 14, 0) },
        { id: 2, hired: new Date(2024, 1, 1, 9, 0) },
      ],
      [{ field: 'hired', dataType: 'date' }],
    );
    api.setQuickFilter('hired<=2024-01-31');
    expect(shownIds(api)).toEqual([1]);
  });
});

describe('typed numbers follow the grid locale (C63)', () => {
  const priceCol = [{ colId: 'price', field: 'price', headerName: 'Price', dataType: 'number' }];
  const term = (q: string, locale?: string) =>
    parseSearchQuery(q, priceCol as unknown as Parameters<typeof parseSearchQuery>[1], true, locale)
      .terms[0]!;

  it('reads 1,500 as fifteen hundred in en-US', () => {
    expect(matchesSearchTerm(term('price:1,500', 'en-US'), 1500, '1,500')).toBe(true);
    expect(matchesSearchTerm(term('price>1,000', 'en-US'), 5, '5')).toBe(false);
    expect(matchesSearchTerm(term('price>1,000', 'en-US'), 1200, '1,200')).toBe(true);
    expect(parseNumberFilterText('1,500', 'en-US')).toMatchObject({
      operator: 'equals',
      value: 1500,
    });
    expect(parseNumberFilterText('>1,500', 'en-US')).toMatchObject({
      operator: 'greaterThan',
      value: 1500,
    });
    expect(parseNumberFilterText('1,500.50', 'en-US')).toMatchObject({ value: 1500.5 });
    expect(parseNumberFilterText('1,000-2,000', 'en-US')).toMatchObject({
      operator: 'inRange',
      value: 1000,
      valueTo: 2000,
    });
    // A comma followed by other than three digits is still a decimal comma
    expect(parseNumberFilterText('>=1,5', 'en-US')).toMatchObject({ value: 1.5 });
    expect(parsePastedNumber('1,500', 'en-US')).toBe(1500);
    expect(parsePastedNumber('1.500', 'en-US')).toBe(1.5);
  });

  it('reads 1.500 as fifteen hundred and 1,5 as one and a half in de-DE', () => {
    expect(matchesSearchTerm(term('price:1.500', 'de-DE'), 1500, '1.500')).toBe(true);
    expect(matchesSearchTerm(term('price:1,5', 'de-DE'), 1.5, '1,5')).toBe(true);
    expect(parseNumberFilterText('1.500', 'de-DE')).toMatchObject({ value: 1500 });
    expect(parseNumberFilterText('1,500', 'de-DE')).toMatchObject({ value: 1.5 });
    expect(parseNumberFilterText('1.234,56', 'de-DE')).toMatchObject({ value: 1234.56 });
    expect(parsePastedNumber('1.500', 'de-DE')).toBe(1500);
    expect(parsePastedNumber('€ 1.250,75', 'de-DE')).toBe(1250.75);
    expect(parsePastedNumber('(1.250)', 'de-DE')).toBe(-1250);
  });

  it('keeps a fraction after a zero integer part a fraction in paste, filters and search', () => {
    expect(parsePastedNumber('0.001', 'de-DE')).toBe(0.001);
    expect(parsePastedNumber('0.250', 'de-DE')).toBe(0.25);
    expect(parsePastedNumber('-0,250', 'en-US')).toBe(-0.25);
    expect(parseNumberFilterText('>0,500', 'en-US')).toMatchObject({
      operator: 'greaterThan',
      value: 0.5,
    });
    expect(parseNumberFilterText('0.001', 'de-DE')).toMatchObject({ value: 0.001 });
    expect(matchesSearchTerm(term('price:0,500', 'en-US'), 0.5, '0.5')).toBe(true);
    expect(matchesSearchTerm(term('price:0,500', 'en-US'), 500, '500')).toBe(false);
  });

  it('writes the floating filter text back so that it reads the same', () => {
    for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
      for (const value of [1.234, 1500, -0.5, 12.75]) {
        const text = formatNumberFilterText(
          { filterType: 'number', operator: 'greaterThan', value },
          locale,
        );
        expect(parseNumberFilterText(text, locale)).toMatchObject({ value });
      }
    }
    expect(
      formatNumberFilterText({ filterType: 'number', operator: 'equals', value: 1.5 }, 'de-DE'),
    ).toBe('1,5');
  });

  it('uses the locale option in the floating filter and the search of a grid', () => {
    const rows = [
      { id: 1, price: 1500 },
      { id: 2, price: 1.5 },
    ];
    const cols: ColDef<(typeof rows)[number]>[] = [{ field: 'price', dataType: 'number' }];
    const en = grid(rows, cols, { locale: 'en-US' });
    en.setQuickFilter('price:1,500');
    expect(shownIds(en)).toEqual([1]);
    const de = grid(rows, cols, { locale: 'de-DE' });
    de.setQuickFilter('price:1.500');
    expect(shownIds(de)).toEqual([1]);
    de.updateOptions({ locale: 'en-US' });
    // 1.500 is one and a half in en-US
    expect(shownIds(de)).toEqual([2]);
  });
});

describe('whitespace-only cells are blank in number filters (C66)', () => {
  it('matches blank and not equals 0', () => {
    const api = grid(
      [
        { id: 1, n: ' ' as unknown as number },
        { id: 2, n: 0 },
        { id: 3, n: 5 },
        { id: 4, n: null as unknown as number },
        { id: 5, n: Number.NaN },
      ],
      [{ field: 'n', filter: 'number' }],
    );
    api.setFilterModel({ n: { filterType: 'number', operator: 'equals', value: 0 } });
    expect(shownIds(api)).toEqual([2]);
    api.setFilterModel({ n: { filterType: 'number', operator: 'blank' } });
    expect(shownIds(api)).toEqual([1, 4, 5]);
    api.setFilterModel({ n: { filterType: 'number', operator: 'notBlank' } });
    expect(shownIds(api)).toEqual([2, 3]);
  });
});

describe('value-semantics helpers', () => {
  it('isBlankValue covers null, undefined, NaN and whitespace-only text', () => {
    for (const v of [null, undefined, Number.NaN, '', '   ', '\t\n']) {
      expect(isBlankValue(v)).toBe(true);
    }
    for (const v of [0, 'a', ' 0 ', false, new Date(0)]) expect(isBlankValue(v)).toBe(false);
  });

  it('parseLocalDate rejects days that do not exist', () => {
    expect(parseLocalDate('2024-02-29')?.getDate()).toBe(29);
    expect(parseLocalDate('2024-02-31')).toBeNull();
    expect(parseLocalDate('2023-02-29')).toBeNull();
    expect(parseLocalDate('2024-13-01')).toBeNull();
    expect(parseLocalDate('2024-1-1')).toBeNull();
    expect(parseLocalDate('0099-01-01')?.getFullYear()).toBe(99);
  });

  it('toLocalDayMs keeps the literal day only without a zone', () => {
    useTimeZone('Asia/Tokyo');
    const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
    expect(toLocalDayMs('2024-03-10')).toBe(day(2024, 3, 10));
    expect(toLocalDayMs('2024-03-10T23:30:00Z')).toBe(day(2024, 3, 11));
    expect(toLocalDayMs('2024-03-10 23:30:00+00:00')).toBe(day(2024, 3, 11));
    expect(toLocalDayMs('2024-03-10T23:30:00')).toBe(day(2024, 3, 10));
    expect(toLocalDayMs(new Date(2024, 2, 10, 23, 59))).toBe(day(2024, 3, 10));
    expect(toLocalDayMs('2024-02-31')).toBeNull();
    expect(toLocalDayMs('   ')).toBeNull();
    expect(toLocalDayMs(Number.NaN)).toBeNull();
  });

  it('parseLocaleNumber reads separators by locale', () => {
    expect(parseLocaleNumber('1,500', 'en-US')).toBe(1500);
    expect(parseLocaleNumber('1,5', 'en-US')).toBe(1.5);
    expect(parseLocaleNumber('1,', 'en-US')).toBe(1);
    expect(parseLocaleNumber(',5', 'en-US')).toBe(0.5);
    expect(parseLocaleNumber('1.500', 'en-US')).toBe(1.5);
    expect(parseLocaleNumber('1,234,567.25', 'en-US')).toBe(1234567.25);
    expect(parseLocaleNumber('-1.5e3', 'en-US')).toBe(-1500);
    expect(parseLocaleNumber('1.500', 'de-DE')).toBe(1500);
    expect(parseLocaleNumber('1,500', 'de-DE')).toBe(1.5);
    expect(parseLocaleNumber('1.234.567,25', 'nl-NL')).toBe(1234567.25);
    expect(parseLocaleNumber('1\u202f234,5', 'fr-FR')).toBe(1234.5);
    expect(parseLocaleNumber('1 234,5', 'fr-FR')).toBe(1234.5);
    expect(parseLocaleNumber('1’234.5', 'de-CH')).toBe(1234.5);
    // A separator after only zeros is never grouping: no one writes 500 as `0,500`
    expect(parseLocaleNumber('0,500', 'en-US')).toBe(0.5);
    expect(parseLocaleNumber('-0,250', 'en-US')).toBe(-0.25);
    expect(parseLocaleNumber('00,125', 'en-US')).toBe(0.125);
    expect(parseLocaleNumber('0.001', 'de-DE')).toBe(0.001);
    expect(parseLocaleNumber('+0.250', 'nl-NL')).toBe(0.25);
    expect(parseLocaleNumber('10.500', 'de-DE')).toBe(10500);
    for (const bad of ['', 'abc', '1..5', '1.2,3,4', '12-5', '.', ',']) {
      expect(parseLocaleNumber(bad, 'en-US')).toBeNull();
    }
    // An invalid tag falls back to the runtime default instead of throwing
    expect(parseLocaleNumber('2.5', 'not a locale!')).toBe(2.5);
  });

  it('formatLocaleNumber uses the decimal separator of the locale', () => {
    expect(formatLocaleNumber(1234.5, 'en-US')).toBe('1234.5');
    expect(formatLocaleNumber(1234.5, 'de-DE')).toBe('1234,5');
    expect(formatLocaleNumber(-0.25, 'fr-FR')).toBe('-0,25');
  });
});
