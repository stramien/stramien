import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCsvString,
  type ColDef,
  createGrid,
  type GridApi,
  type ResolvedColDef,
  type RowNode,
} from '../src/index.js';

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

describe('CSV export', () => {
  interface Row {
    a: unknown;
    b: unknown;
  }
  const nodes = (rows: Row[]): RowNode<Row>[] =>
    rows.map((data, i) => ({ id: String(i), data, sourceIndex: i, rowIndex: i, selected: false }));
  const cols = [
    { colId: 'a', field: 'a', headerName: 'A', hide: false },
    { colId: 'b', field: 'b', headerName: 'B', hide: false },
  ] as ResolvedColDef<Row, unknown>[];
  const api = {} as GridApi<Row>;

  it('neutralises spreadsheet formulas but keeps numbers intact', () => {
    const csv = buildCsvString(
      nodes([
        { a: '=1+1', b: -5 },
        { a: '@SUM(A1)', b: '+3.5' },
        { a: '-cmd', b: '\t=x' },
      ]),
      cols,
      api,
    );
    expect(csv.split('\r\n')).toEqual(['A,B', "'=1+1,-5", "'@SUM(A1),+3.5", "'-cmd,'\t=x"]);
  });

  it('can opt out of formula neutralising', () => {
    const csv = buildCsvString(nodes([{ a: '=1+1', b: 1 }]), cols, api, {
      sanitizeFormulas: false,
    });
    expect(csv.split('\r\n')[1]).toBe('=1+1,1');
  });

  it('exports columns in on-screen order when columns are pinned', () => {
    const colDefs: ColDef<{ a: number; b: number; c: number }>[] = [
      { field: 'a', pinned: 'right' },
      { field: 'b' },
      { field: 'c', pinned: 'left' },
    ];
    const api2 = createGrid(host(), { columnDefs: colDefs, rowData: [{ a: 1, b: 2, c: 3 }] });
    expect(api2.getDataAsCsv().split('\r\n')).toEqual(['C,B,A', '3,2,1']);
    api2.destroy();
  });
});
