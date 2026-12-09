import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ColDef, createGrid, type GridOptions, type ResolvedColDef } from '../src/index.js';
import {
  aggregate,
  isNumericCell,
  roundAggregate,
  toAggregatableNumbers,
} from '../src/pipeline/aggregate.js';
import { getRawCellValue, setFieldValue } from '../src/values/cell-value.js';
import { GROUPED_COLS, makeHost, STAFF, type Staff } from './fixtures/staff.js';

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
  const col = { colId: 'x', field: 'x' } as ColDef<Row> as ResolvedColDef<Row>;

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
    const asCol = (aggFunc: ColDef<Row>['aggFunc']) => ({ ...col, aggFunc }) as ResolvedColDef<Row>;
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

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

function summaryText(el: HTMLElement, colId: string): string | null {
  const cell = el.querySelector(
    `.st-pinned-bottom-root .st-row-pinned-summary [data-st-col-id="${colId}"]`,
  );
  return cell?.textContent ?? null;
}

describe('pinned summary aggregation', () => {
  it('ignores blanks and does not round averages', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [
        { field: 'name' },
        { field: 'v', dataType: 'number', aggFunc: 'avg' },
        { field: 'mn', aggFunc: 'min' },
        { field: 'mx', aggFunc: 'max' },
        { field: 's', aggFunc: 'sum' },
      ],
      rowData: [
        { name: 'a', v: 1.5, mn: 5, mx: -5, s: 1 },
        { name: 'b', v: 2, mn: null, mx: null, s: '' },
        { name: 'c', v: null, mn: 7, mx: -7, s: 2 },
      ],
      pinnedBottomSummary: true,
    });
    expect(summaryText(el, 'v')).toBe('1.75');
    expect(summaryText(el, 'mn')).toBe('5');
    expect(summaryText(el, 'mx')).toBe('-5');
    expect(summaryText(el, 's')).toBe('3');
    api.destroy();
  });

  it('handles very large row counts without overflowing the call stack', () => {
    const rows = Array.from({ length: 200_000 }, (_, i) => ({ n: 'x', v: i }));
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'n' }, { field: 'v', aggFunc: 'min' }],
      rowData: rows,
      pinnedBottomSummary: true,
      getRowId: ({ data }) => String(data.v),
    });
    expect(summaryText(el, 'v')).toBe('0');
    // remove transaction rebuilds the row list; must not spread 200k args either
    api.applyTransaction({ remove: [rows[0]!] });
    expect(api.getTotalRowCount()).toBe(199_999);
    api.destroy();
  });

  it('shows 0 for the average of an empty set (formatters never receive null)', () => {
    const el = host();
    const summaryFormatter = vi.fn(
      ({ value }: { value: unknown }) => `Avg ${(value as number).toFixed(0)}`,
    );
    const api = createGrid(el, {
      columnDefs: [{ field: 'n' }, { field: 'v', aggFunc: 'avg', summaryFormatter }],
      rowData: [{ n: 'a', v: 1 }],
      pinnedBottomSummary: true,
    });
    api.setQuickFilter('zzz');
    expect(summaryText(el, 'v')).toBe('Avg 0');
    api.destroy();
  });
});

describe('pinned top rows and the pinned bottom summary', () => {
  it('renders pinned top/bottom summary rows and auto-updates aggFunc values on filter & live edits', () => {
    const el = makeHost();
    const api = createGrid<Staff>(el, {
      rowData: STAFF.map((s) => ({ ...s })),
      columnDefs: GROUPED_COLS,
      getRowId: ({ data }) => String(data.id),
      pinnedTopRowData: [
        { id: 0, name: 'Target', dept: 'All', salary: 150000, notes: 'Benchmark' },
      ],
      pinnedBottomSummary: { label: 'Total/Avg', labelColId: 'name' },
    });

    // Pinned top row rendered
    const topRoot = el.querySelector<HTMLElement>('.st-pinned-top-root')!;
    expect(topRoot.hidden).toBe(false);
    expect(topRoot.querySelector('.st-cell[data-st-col-id="name"]')?.textContent).toBe('Target');
    expect(topRoot.querySelector('.st-cell[data-st-col-id="salary"]')?.textContent).toBe(
      '$150,000',
    );

    // Auto-aggregated pinned bottom summary row: count=3, avg=(100k+80k+120k)/3 = 100k
    const bottomRoot = el.querySelector<HTMLElement>('.st-pinned-bottom-root')!;
    expect(bottomRoot.hidden).toBe(false);
    expect(bottomRoot.querySelector('.st-cell[data-st-col-id="id"]')?.textContent).toBe('3');
    expect(bottomRoot.querySelector('.st-cell[data-st-col-id="name"]')?.textContent).toBe(
      'Total/Avg',
    );
    expect(bottomRoot.querySelector('.st-cell[data-st-col-id="salary"]')?.textContent).toBe(
      '$100,000',
    );

    // Filtering updates pinned bottom summary dynamically: Engineering only -> count=2, avg=$110,000
    api.setQuickFilter('Engineering');
    expect(bottomRoot.querySelector('.st-cell[data-st-col-id="id"]')?.textContent).toBe('2');
    expect(bottomRoot.querySelector('.st-cell[data-st-col-id="salary"]')?.textContent).toBe(
      '$110,000',
    );

    // Live transaction updates pinned bottom summary dynamically
    api.applyTransaction({ update: [{ ...STAFF[0]!, salary: 140000 }] });
    expect(bottomRoot.querySelector('.st-cell[data-st-col-id="salary"]')?.textContent).toBe(
      '$130,000',
    );

    api.destroy();
  });
});
