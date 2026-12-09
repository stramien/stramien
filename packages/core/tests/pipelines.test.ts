import { describe, expect, it } from 'vitest';
import { type ColDef, filterRowNodes, type GridApi, type RowNode } from '../src/index.js';
import { ColumnController, sortRowNodes } from '../src/internal.js';

interface Person {
  id: number;
  name: string;
  city: string;
  dept: string;
  salary: number;
  hiredAt: string;
  secretCode: string;
}

const PEOPLE: Person[] = [
  {
    id: 1,
    name: 'Alice',
    city: 'Zürich',
    dept: 'Engineering',
    salary: 120000,
    hiredAt: '2022-03-10',
    secretCode: 'XYZ-1',
  },
  {
    id: 2,
    name: 'Bob',
    city: 'Amsterdam',
    dept: 'Design',
    salary: 95000,
    hiredAt: '2021-07-22',
    secretCode: 'XYZ-2',
  },
  {
    id: 3,
    name: 'Clara',
    city: 'Amsterdam',
    dept: 'Engineering',
    salary: 145000,
    hiredAt: '2023-01-15',
    secretCode: 'XYZ-3',
  },
  {
    id: 4,
    name: 'Daan',
    city: 'Berlin',
    dept: 'Sales',
    salary: 85000,
    hiredAt: '2020-11-05',
    secretCode: 'XYZ-4',
  },
  {
    id: 5,
    name: 'Elena',
    city: '',
    dept: 'Engineering',
    salary: 130000,
    hiredAt: '2024-05-01',
    secretCode: 'XYZ-5',
  },
];

const COL_DEFS: ColDef<Person>[] = [
  { field: 'name', filter: 'text' },
  { field: 'city', filter: 'text' },
  { field: 'dept', filter: 'set' },
  {
    field: 'salary',
    dataType: 'number',
    filter: 'number',
    valueFormatter: ({ value }) => `$${Number(value).toLocaleString('en-US')}`,
  },
  { field: 'hiredAt', dataType: 'date', filter: 'date' },
  { field: 'secretCode', searchable: false },
];

const dummyApi = {} as GridApi<Person>;

function makeNodes(data: Person[]): RowNode<Person>[] {
  return data.map((row, idx) => ({
    id: String(row.id),
    data: row,
    sourceIndex: idx,
    rowIndex: idx,
    selected: false,
  }));
}

function makeColumns() {
  const ctrl = new ColumnController<Person>();
  ctrl.setColumnDefs(COL_DEFS);
  return ctrl.getAllColumns();
}

describe('Global search & column filter pipeline', () => {
  it('matches multi-term global search across different fields case- and diacritic-insensitively', () => {
    const cols = makeColumns();
    const nodes = makeNodes(PEOPLE);

    // "zurich" matches "Zürich", "eng" matches "Engineering"
    const res1 = filterRowNodes(nodes, cols, {}, 'zurich eng', dummyApi);
    expect(res1.map((n) => n.data.name)).toEqual(['Alice']);

    // "amsterdam eng" matches Clara (Amsterdam + Engineering), excludes Bob (Amsterdam + Design)
    const res2 = filterRowNodes(nodes, cols, {}, 'amsterdam eng', dummyApi);
    expect(res2.map((n) => n.data.name)).toEqual(['Clara']);
  });

  it('respects searchable: false on columns', () => {
    const cols = makeColumns();
    const nodes = makeNodes(PEOPLE);

    const res = filterRowNodes(nodes, cols, {}, 'XYZ-1', dummyApi);
    expect(res).toHaveLength(0);
  });

  it('filters text, number, date, and set columns accurately', () => {
    const cols = makeColumns();
    const nodes = makeNodes(PEOPLE);

    // Text blank
    expect(
      filterRowNodes(
        nodes,
        cols,
        { city: { filterType: 'text', operator: 'blank' } },
        '',
        dummyApi,
      ).map((n) => n.data.name),
    ).toEqual(['Elena']);

    // Number inRange
    expect(
      filterRowNodes(
        nodes,
        cols,
        { salary: { filterType: 'number', operator: 'inRange', value: 90000, valueTo: 130000 } },
        '',
        dummyApi,
      ).map((n) => n.data.name),
    ).toEqual(['Alice', 'Bob', 'Elena']);

    // Date after
    expect(
      filterRowNodes(
        nodes,
        cols,
        { hiredAt: { filterType: 'date', operator: 'after', value: '2022-12-31' } },
        '',
        dummyApi,
      ).map((n) => n.data.name),
    ).toEqual(['Clara', 'Elena']);

    // Set filter combined with global search
    expect(
      filterRowNodes(
        nodes,
        cols,
        { dept: { filterType: 'set', values: ['Engineering', 'Design'] } },
        'amsterdam',
        dummyApi,
      ).map((n) => n.data.name),
    ).toEqual(['Bob', 'Clara']);
  });
});

describe('Sorting pipeline', () => {
  it('sorts numerically on raw values and naturally on strings', () => {
    const cols = makeColumns();
    const nodes = makeNodes(PEOPLE);

    const bySalaryDesc = sortRowNodes(nodes, [{ colId: 'salary', sort: 'desc' }], cols, dummyApi);
    expect(bySalaryDesc.map((n) => n.data.salary)).toEqual([145000, 130000, 120000, 95000, 85000]);

    const byDeptThenSalary = sortRowNodes(
      nodes,
      [
        { colId: 'dept', sort: 'asc' },
        { colId: 'salary', sort: 'desc' },
      ],
      cols,
      dummyApi,
    );
    expect(byDeptThenSalary.map((n) => `${n.data.dept}:${n.data.name}`)).toEqual([
      'Design:Bob',
      'Engineering:Clara',
      'Engineering:Elena',
      'Engineering:Alice',
      'Sales:Daan',
    ]);
  });

  it('keeps blank values at the bottom regardless of sort direction', () => {
    const cols = makeColumns();
    const nodes = makeNodes(PEOPLE);

    const asc = sortRowNodes(nodes, [{ colId: 'city', sort: 'asc' }], cols, dummyApi);
    expect(asc[asc.length - 1]?.data.name).toBe('Elena');

    const desc = sortRowNodes(nodes, [{ colId: 'city', sort: 'desc' }], cols, dummyApi);
    expect(desc[desc.length - 1]?.data.name).toBe('Elena');
  });
});
