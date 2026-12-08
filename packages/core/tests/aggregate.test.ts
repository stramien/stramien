import { afterEach, describe, expect, it } from 'vitest';
import { type ColDef, createGrid, type GridOptions } from '../src/index.js';
import {
  aggregate,
  isNumericCell,
  roundAggregate,
  toAggregatableNumbers,
} from '../src/pipeline/aggregate.js';
import { getRawCellValue, setFieldValue } from '../src/values/cell-value.js';

type Row = Record<string, unknown> & { id: string; grp: string };

// One value per row, written to every aggregated field so each aggFunc sees the same input
const MIXED: unknown[] = ['', ' ', '12', Number.NaN, null, new Date(2024, 0, 1), 30];
// Enough plain numbers that column insights treat the column as numeric (90% rule)
const PADDING: unknown[] = [...Array(15).fill('2'), ...Array(15).fill(4)];
const VALUES = [...MIXED, ...PADDING];

// '12', 30, 15 x '2', 15 x 4
const EXPECTED = { sum: 132, avg: 4.125, min: 2, max: 30, numbers: 32, count: 35 };

const FIELDS = { s: 'sum', a: 'avg', mn: 'min', mx: 'max', c: 'count' } as const;

const rows = (): Row[] =>
  VALUES.map((v, i) => {
    const row: Row = { id: String(i), grp: 'all', typed: v };
    for (const f of Object.keys(FIELDS)) row[f] = v;
    return row;
  });

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const summary: Record<string, unknown> = {};
  const columnDefs: ColDef<Row>[] = [
    { field: 'grp' },
    ...Object.entries(FIELDS).map(
      ([field, aggFunc]): ColDef<Row> => ({
        field,
        aggFunc,
        summaryFormatter: ({ value }) => {
          summary[field] = value;
          return String(value);
        },
      }),
    ),
    { field: 'typed', dataType: 'number' },
  ];
  const api = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => data.id,
    cellSelection: true,
    pinnedBottomSummary: true,
    columnDefs,
    ...options,
  });
  return { api, summary };
}

function rangeOver(api: ReturnType<typeof setup>['api'], colId: string) {
  api.setCellRange({
    startRowIndex: 0,
    endRowIndex: VALUES.length - 1,
    startColId: colId,
    endColId: colId,
  });
  return api.getCellRangeSummary()!;
}

describe('one aggregation rule for groups, the pinned summary, the range summary and insights', () => {
  it('group rows skip blanks, NaN and dates, and parse numeric text', () => {
    const { api } = setup({
      columnDefs: [
        { field: 'grp', rowGroup: true },
        ...Object.entries(FIELDS).map(([field, aggFunc]): ColDef<Row> => ({ field, aggFunc })),
      ],
    });
    const group = api.getDisplayedRows().find((n) => n.isGroupRow)!;
    expect(group.data).toMatchObject({
      s: EXPECTED.sum,
      a: EXPECTED.avg,
      mn: EXPECTED.min,
      mx: EXPECTED.max,
      c: EXPECTED.count,
    });
  });

  it('the pinned summary gives the same numbers as the group rows', () => {
    const { summary } = setup();
    expect(summary).toEqual({
      s: EXPECTED.sum,
      a: EXPECTED.avg,
      mn: EXPECTED.min,
      mx: EXPECTED.max,
      c: EXPECTED.count,
    });
  });

  // Unified rule: numeric text counts as a number in an untyped column too (it used to need
  // dataType 'number' in the range summary).
  it('the range summary sums numeric text in an untyped column', () => {
    const { api } = setup();
    expect(rangeOver(api, 's')).toMatchObject({
      count: EXPECTED.count,
      numberCount: EXPECTED.numbers,
      sum: EXPECTED.sum,
      avg: EXPECTED.avg,
      min: EXPECTED.min,
      max: EXPECTED.max,
    });
  });

  // Unified rule: whitespace-only text is not the number 0 (Number(' ') is 0).
  it('the range summary does not read a blank string as 0 in a number column', () => {
    const { api } = setup();
    expect(rangeOver(api, 'typed')).toMatchObject({
      numberCount: EXPECTED.numbers,
      sum: EXPECTED.sum,
      min: EXPECTED.min,
      max: EXPECTED.max,
    });
  });

  // Unified rule: numeric text in an untyped column gives insights numbers too.
  it('column insights give the same min, max and rounded average', () => {
    const { api } = setup();
    for (const colId of ['s', 'typed']) {
      expect(api.getColumnInsights(colId)).toMatchObject({
        emptyCount: 2, // '' and null
        min: '2',
        max: '30',
        avg: String(roundAggregate(EXPECTED.avg)),
      });
    }
  });
});

describe('aggregate helpers', () => {
  const col = { colId: 'x', field: 'x' } as ColDef<Row> as Parameters<typeof isNumericCell>[1];

  it('isNumericCell accepts finite numbers and numeric text only', () => {
    const yes = [0, -1.5, 30, '12', ' 3.5 ', '-1e3'];
    const no = ['', ' ', 'abc', Number.NaN, Number.POSITIVE_INFINITY, null, undefined, true];
    for (const v of yes) expect(isNumericCell(v, col), String(v)).toBe(true);
    for (const v of no) expect(isNumericCell(v, col), String(v)).toBe(false);
    expect(isNumericCell(new Date(), col)).toBe(false);
  });

  it('toAggregatableNumbers keeps only the numeric cells, as numbers', () => {
    expect(toAggregatableNumbers(MIXED)).toEqual([12, 30]);
  });

  it('aggregate runs the built-in functions and custom ones', () => {
    const api = setup().api;
    const nodes = api.getDisplayedRows();
    const asCol = (aggFunc: ColDef<Row>['aggFunc']) =>
      ({ ...col, aggFunc }) as Parameters<typeof aggregate>[0];
    expect(aggregate(asCol('sum'), [], api)).toBe(0);
    expect(aggregate(asCol('avg'), [], api)).toBe(0);
    expect(aggregate(asCol('min'), [], api)).toBeNull();
    expect(aggregate(asCol(undefined), nodes, api)).toBeUndefined();
    const custom = aggregate(
      { ...asCol(({ values }) => values.length), field: 's' },
      nodes.slice(0, 3),
      api,
    );
    expect(custom).toBe(3);
  });

  it('roundAggregate keeps at most two decimals', () => {
    expect(roundAggregate(133.33333)).toBe(133.33);
    expect(roundAggregate(4.125)).toBe(4.13);
    expect(roundAggregate(2)).toBe(2);
  });

  it('the shared field setter creates missing levels', () => {
    const target: Record<string, unknown> = {};
    setFieldValue(target, 'a.b.c', 1);
    setFieldValue(target, 'top', 2);
    expect(target).toEqual({ a: { b: { c: 1 } }, top: 2 });
    const node = { id: 'n', data: target, sourceIndex: 0, rowIndex: 0, selected: false };
    expect(getRawCellValue(node, { colId: 'c', field: 'a.b.c' } as never, {} as never)).toBe(1);
  });
});
