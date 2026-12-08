import { afterEach, describe, expect, it, vi } from 'vitest';
import { booleanColumn, type ColDef, type GridApi, type RowNode } from '../src/index.js';
import { ColumnController, sortRowNodes } from '../src/internal.js';

// The default sort comparator converts each value once and never compares non-finite numbers:
// non-numeric values in number columns and unparseable dates sort as blanks, boolean text
// sorts as booleanColumn shows it, and date-only strings are local midnight (findings C56,
// C57, C59, C86).

interface Row {
  id: number;
  v: unknown;
}

const api = {} as GridApi<Row>;
const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
  vi.restoreAllMocks();
});

function nodes(values: unknown[]): RowNode<Row>[] {
  return values.map((v, idx) => ({
    id: String(idx),
    data: { id: idx, v },
    sourceIndex: idx,
    rowIndex: idx,
    selected: false,
  }));
}

function columns(def: Partial<ColDef<Row>>) {
  const ctrl = new ColumnController<Row>();
  ctrl.setColumnDefs([{ field: 'v', ...def } as ColDef<Row>]);
  return ctrl.getAllColumns();
}

function sorted(values: unknown[], def: Partial<ColDef<Row>>, sort: 'asc' | 'desc'): unknown[] {
  return sortRowNodes(nodes(values), [{ colId: 'v', sort }], columns(def), api).map(
    (n) => n.data.v,
  );
}

function asText(values: unknown[]): string[] {
  return values.map((v) => String(v));
}

describe('number columns with NaN and non-numeric values', () => {
  const values = [5, 'N/A', 3, Number.NaN, 1, 'x', 4, 2];

  it('sorts the numbers in order and puts NaN and placeholders in the blank bucket', () => {
    expect(asText(sorted(values, { dataType: 'number' }, 'asc'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      'N/A',
      'NaN',
      'x',
    ]);
    expect(asText(sorted(values, { dataType: 'number' }, 'desc'))).toEqual([
      '5',
      '4',
      '3',
      '2',
      '1',
      'N/A',
      'NaN',
      'x',
    ]);
  });

  it('keeps thirty numbers with NaN among them in order', () => {
    // Deterministic pseudo-random numbers with four NaN in between
    const data: number[] = [];
    let seed = 7;
    for (let i = 0; i < 30; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      data.push(seed % 25);
    }
    for (const at of [8, 15, 21, 27]) data[at] = Number.NaN;
    const finite = data.filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);

    for (const def of [{ dataType: 'number' as const }, {}]) {
      const asc = sorted(data, def, 'asc') as number[];
      expect(asc.slice(0, finite.length)).toEqual(finite);
      expect(asc.slice(finite.length).every((n) => Number.isNaN(n))).toBe(true);
      const desc = sorted(data, def, 'desc') as number[];
      expect(desc.slice(0, finite.length)).toEqual([...finite].reverse());
    }
  });

  it('reads number text and groups non-numeric values with null when sortBlanksLast is false', () => {
    const asc = sorted(
      [' 12 ', 'N/A', null, '3', 7],
      { dataType: 'number', sortBlanksLast: false },
      'asc',
    );
    expect(asText(asc.slice(0, 3))).toEqual(['3', '7', ' 12 ']);
    // Blank and non-numeric values sort together at the end, keeping their source order
    expect(asText(asc.slice(3))).toEqual(['N/A', 'null']);
  });

  it('sorts whitespace-only text and Infinity as blanks, typed and untyped', () => {
    const values = [2, '   ', Number.POSITIVE_INFINITY, 1, Number.NEGATIVE_INFINITY, 3];
    for (const sort of ['asc', 'desc'] as const) {
      const out = sorted(values, { dataType: 'number' }, sort);
      expect(asText(out.slice(0, 3))).toEqual(sort === 'asc' ? ['1', '2', '3'] : ['3', '2', '1']);
      expect(asText(out.slice(3))).toEqual(['   ', 'Infinity', '-Infinity']);
    }
    const untyped = sorted(
      [2, Number.POSITIVE_INFINITY, 1, Number.POSITIVE_INFINITY, 3],
      {},
      'desc',
    );
    expect(asText(untyped)).toEqual(['3', '2', '1', 'Infinity', 'Infinity']);
  });

  it('passes the raw values to a custom comparator and blank predicate', () => {
    const seen: unknown[] = [];
    const comparator = (a: unknown, b: unknown) => {
      seen.push(a, b);
      return String(a).localeCompare(String(b));
    };
    sorted([2, 'N/A', 1], { dataType: 'number', comparator }, 'asc');
    expect(seen).toContain('N/A');

    const blanks: unknown[] = [];
    const out = sorted(
      [2, 'N/A', 1, '-'],
      {
        dataType: 'number',
        sortBlanksLast: (v: unknown) => {
          blanks.push(v);
          return v === '-';
        },
      },
      'asc',
    );
    expect(blanks).toContain('N/A');
    expect(asText(out)).toEqual(['1', '2', 'N/A', '-']);
  });
});

describe('boolean columns with text values', () => {
  const values = ['yes', 'no', 'yes', 'no', 'false', 'true', 'OFF', '1'];

  it('sorts "no", "false", "off" before "yes", "true" in a booleanColumn', () => {
    const def = booleanColumn<Row>() as Partial<ColDef<Row>>;
    expect(sorted(values, def, 'asc')).toEqual([
      'no',
      'no',
      'false',
      'OFF',
      'yes',
      'yes',
      'true',
      '1',
    ]);
    expect(sorted(values, def, 'desc')).toEqual([
      'yes',
      'yes',
      'true',
      '1',
      'no',
      'no',
      'false',
      'OFF',
    ]);
  });

  it('keeps empty text at the bottom', () => {
    expect(sorted(['yes', '', 'no'], { dataType: 'boolean' }, 'asc')).toEqual(['no', 'yes', '']);
    expect(sorted(['yes', '', 'no'], { dataType: 'boolean' }, 'desc')).toEqual(['yes', 'no', '']);
  });
});

describe('date columns', () => {
  it('sorts date-only strings as local midnight among local date-times west of UTC', () => {
    process.env.TZ = 'America/New_York';
    expect(new Date(2024, 0, 1).getTimezoneOffset()).toBe(300);
    const values = ['2024-03-10', '2024-03-09T22:00', '2024-03-09', '2024-03-10T08:00'];
    expect(sorted(values, { dataType: 'date' }, 'asc')).toEqual([
      '2024-03-09',
      '2024-03-09T22:00',
      '2024-03-10',
      '2024-03-10T08:00',
    ]);
    expect(sorted(values, { dataType: 'date' }, 'desc')).toEqual([
      '2024-03-10T08:00',
      '2024-03-10',
      '2024-03-09T22:00',
      '2024-03-09',
    ]);
  });

  it('puts unparseable dates and invalid Date objects in the blank bucket', () => {
    const values = ['2024-01-05', 'bad', '2023-01-01', new Date(Number.NaN), '2025-06-01'];
    const asc = sorted(values, { dataType: 'date' }, 'asc');
    expect(asc.slice(0, 3)).toEqual(['2023-01-01', '2024-01-05', '2025-06-01']);
    const desc = sorted(values, { dataType: 'date' }, 'desc');
    expect(desc.slice(0, 3)).toEqual(['2025-06-01', '2024-01-05', '2023-01-01']);
    expect(desc[3]).toBe('bad');
  });

  it('treats days that do not exist as blanks rather than rolling them over', () => {
    const values = ['2024-03-02', '2024-02-31', '2024-03-01'];
    expect(sorted(values, { dataType: 'date' }, 'asc')).toEqual([
      '2024-03-01',
      '2024-03-02',
      '2024-02-31',
    ]);
    expect(sorted(values, { dataType: 'date' }, 'desc')).toEqual([
      '2024-03-02',
      '2024-03-01',
      '2024-02-31',
    ]);
  });

  it('sorts Date objects without a dataType and puts invalid ones last', () => {
    const a = new Date(2024, 0, 3);
    const b = new Date(2024, 0, 1);
    const bad1 = new Date(Number.NaN);
    const bad2 = new Date('nope');
    const c = new Date(2024, 0, 2);
    const out = sorted([a, bad1, b, bad2, c], {}, 'asc') as Date[];
    expect(out.slice(0, 3)).toEqual([b, c, a]);
    expect(out.slice(3)).toEqual([bad1, bad2]);
  });

  it('parses each date string once per sort, not once per comparison', () => {
    const count = 2000;
    const values = Array.from({ length: count }, (_, i) => {
      const day = ((i * 7919) % 28) + 1;
      const hour = (i * 31) % 24;
      return `2024-02-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;
    });
    const spy = vi.spyOn(Date, 'parse');
    const out = sorted(values, { dataType: 'date' }, 'asc') as string[];
    expect(spy.mock.calls.length).toBeLessThanOrEqual(count);
    const times = out.map((s) => new Date(s).getTime());
    for (let i = 1; i < times.length; i++) expect(times[i]!).toBeGreaterThanOrEqual(times[i - 1]!);
  });
});
