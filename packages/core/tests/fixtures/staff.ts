/**
 * Three staff members under two column groups ("Identity" with two left-pinned columns, "Work"
 * with an averaged salary and a wrapped, auto-height notes column). Shared by the header group,
 * cell, master-detail and pinned summary tests.
 *
 * Hosts made with `makeHost()` are removed after each test. Grids are not destroyed: the tests
 * call `api.destroy()` themselves.
 */
import { afterEach } from 'vitest';
import type { ColumnDefItem } from '../../src/index.js';

export interface Staff {
  id: number;
  name: string;
  dept: string;
  salary: number;
  notes: string;
}

export const STAFF: Staff[] = [
  {
    id: 1,
    name: 'Alice',
    dept: 'Engineering',
    salary: 100000,
    notes: 'Long wrapped architecture note spanning multiple lines for testing.',
  },
  { id: 2, name: 'Bob', dept: 'Design', salary: 80000, notes: 'Short note' },
  {
    id: 3,
    name: 'Clara',
    dept: 'Engineering',
    salary: 120000,
    notes: 'Another detailed multi-line engineering note.',
  },
];

export const GROUPED_COLS: ColumnDefItem<Staff>[] = [
  {
    groupId: 'identity',
    headerName: 'Identity',
    children: [
      {
        field: 'id',
        headerName: 'ID',
        width: 70,
        pinned: 'left',
        dataType: 'number',
        aggFunc: 'count',
      },
      { field: 'name', headerName: 'Name', width: 140, pinned: 'left' },
    ],
  },
  {
    groupId: 'work',
    headerName: 'Work',
    children: [
      { field: 'dept', headerName: 'Dept', width: 120 },
      {
        field: 'salary',
        headerName: 'Salary',
        width: 130,
        dataType: 'number',
        aggFunc: 'avg',
        valueFormatter: ({ value }) => `$${Number(value).toLocaleString('en-US')}`,
      },
      { field: 'notes', headerName: 'Notes', width: 200, wrapText: true, autoHeight: true },
    ],
  },
];

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

export function makeHost(): HTMLDivElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  return host;
}
