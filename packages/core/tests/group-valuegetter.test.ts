import { afterEach, describe, expect, it } from 'vitest';
import { type ColDef, createGrid, type GridOptions } from '../src/index.js';

/**
 * C55: synthesized group rows (row grouping and tree data filler rows) store their aggregates
 * per column id and never call a column's `valueGetter`, so computed columns with an `aggFunc`
 * aggregate instead of crashing the grid or showing NaN.
 */

interface Order {
  id: string;
  dept: string;
  name: string;
  price: number;
  qty: number;
  items?: number[];
}

function orders(): Order[] {
  return [
    { id: '1', dept: 'A', name: 'n1', price: 2, qty: 3, items: [1, 2] },
    { id: '2', dept: 'A', name: 'n2', price: 1, qty: 4, items: [3] },
    { id: '3', dept: 'B', name: 'n3', price: 5, qty: 1, items: [4, 5, 6] },
  ];
}

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function mount<T>(options: GridOptions<T>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<T>(el, options);
  const cellText = (rowId: string, colId: string) => {
    // A row has one element per pinned zone (grouping adds the pinned automatic group column)
    const rows = [...el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id]')].filter(
      (r) => r.dataset.stRowId === rowId,
    );
    const cell = rows
      .flatMap((row) => [...row.querySelectorAll<HTMLElement>('.st-cell')])
      .find((c) => c.dataset.stColId === colId);
    return cell?.textContent?.trim();
  };
  return { el, api, cellText };
}

const total: ColDef<Order> = {
  colId: 'total',
  headerName: 'Total',
  valueGetter: ({ data }) => data.price * data.qty,
  aggFunc: 'sum',
};

describe('valueGetter columns under row grouping', () => {
  it('createGrid does not throw for a getter that dereferences fields group rows lack', () => {
    let calledForGroup = false;
    const { api } = mount<Order>({
      rowData: orders(),
      getRowId: ({ data }) => data.id,
      columnDefs: [
        { field: 'dept', rowGroup: true },
        { field: 'name' },
        {
          colId: 'n',
          valueGetter: ({ data, node }) => {
            if (node.isGroupRow) calledForGroup = true;
            return data.items!.length;
          },
          aggFunc: 'sum',
        },
      ],
    });
    const groups = api.getDisplayedRows().filter((n) => n.isGroupRow);
    expect(groups.map((g) => g.aggData?.n)).toEqual([3, 3]);
    expect(calledForGroup).toBe(false);
  });

  it('shows the sum of a valueGetter column on group rows, not NaN', () => {
    const { api, cellText } = mount<Order>({
      rowData: orders(),
      getRowId: ({ data }) => data.id,
      groupDefaultExpanded: -1,
      columnDefs: [
        { field: 'dept', rowGroup: true },
        { field: 'name' },
        total,
        { field: 'qty', aggFunc: 'sum' },
      ],
    });
    const [groupA, , , groupB] = api.getDisplayedRows();
    expect(groupA!.isGroupRow).toBe(true);
    expect(cellText(groupA!.id, 'total')).toBe('10');
    expect(cellText(groupA!.id, 'qty')).toBe('7');
    expect(cellText(groupB!.id, 'total')).toBe('5');
    // Data rows still use the getter
    expect(cellText('1', 'total')).toBe('6');
    expect(groupA!.aggData).toMatchObject({ total: 10, qty: 7 });
  });

  it('sorts the group rows by a valueGetter aggregate', () => {
    const { api } = mount<Order>({
      rowData: orders(),
      getRowId: ({ data }) => data.id,
      columnDefs: [{ field: 'dept', rowGroup: true }, { field: 'name' }, total],
      initialSortModel: [{ colId: 'total', sort: 'asc' }],
    });
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['B', 'A']);
    api.setSortModel([{ colId: 'total', sort: 'desc' }]);
    expect(api.getDisplayedRows().map((n) => n.treeGroupKey)).toEqual(['A', 'B']);
  });

  it('a non-aggregated valueGetter column is empty on group rows and its getter is not called', () => {
    let groupCalls = 0;
    const { api, cellText } = mount<Order>({
      rowData: orders(),
      getRowId: ({ data }) => data.id,
      columnDefs: [
        { field: 'dept', rowGroup: true },
        { field: 'name' },
        {
          colId: 'q',
          valueGetter: ({ data, node }) => {
            if (node.isGroupRow) groupCalls++;
            return data.qty.toFixed(0);
          },
        },
      ],
      initialSortModel: [{ colId: 'q', sort: 'asc' }],
    });
    const group = api.getDisplayedRows()[0]!;
    expect(cellText(group.id, 'q')).toBe('');
    expect(groupCalls).toBe(0);
  });

  it('groups by a valueGetter column and sorts the groups by it', () => {
    let groupCalls = 0;
    const { api } = mount<Order>({
      rowData: orders(),
      getRowId: ({ data }) => data.id,
      columnDefs: [
        {
          colId: 'deptLower',
          valueGetter: ({ data, node }) => {
            if (node.isGroupRow) groupCalls++;
            return data.dept.toLowerCase();
          },
          rowGroup: true,
        },
        { field: 'name' },
      ],
    });
    api.setSortModel([{ colId: 'deptLower', sort: 'desc' }]);
    const groups = api.getDisplayedRows();
    expect(groups.map((n) => n.treeGroupKey)).toEqual(['b', 'a']);
    expect(groups[0]!.groupData?.deptLower).toBe('b');
    expect(groupCalls).toBe(0);
  });
});

interface Node {
  path: string[];
  p: number;
  q: number;
  v?: number[];
}

describe('valueGetter columns under tree data', () => {
  it('filler rows aggregate a valueGetter column and never call the getter', () => {
    let fillerCalls = 0;
    const rows: Node[] = [
      { path: ['A'], p: 1, q: 1, v: [1] },
      { path: ['A', 'x'], p: 2, q: 3, v: [1, 2] },
      { path: ['B', 'y'], p: 5, q: 1, v: [3] },
      { path: ['B', 'z'], p: 1, q: 2, v: [4] },
    ];
    const { api, cellText } = mount<Node>({
      rowData: rows,
      treeData: true,
      getDataPath: (d) => d.path,
      getRowId: ({ data }) => data.path.join('/'),
      groupDefaultExpanded: -1,
      columnDefs: [
        { field: 'p' },
        {
          colId: 't',
          valueGetter: ({ data, node }) => {
            if (node.isGroupRow) fillerCalls++;
            return data.v!.length * data.p * data.q;
          },
          aggFunc: 'sum',
        },
      ],
    });
    const nodes = api.getDisplayedRows();
    const filler = nodes.find((n) => n.isGroupRow)!;
    expect(filler.treeGroupKey).toBe('B');
    expect(filler.aggData?.t).toBe(7);
    expect(cellText(filler.id, 't')).toBe('7');
    expect(fillerCalls).toBe(0);
    // A real tree parent row keeps its own value
    expect(cellText('A', 't')).toBe('1');
    // Sorting reads the filler row's aggregate
    api.setSortModel([{ colId: 't', sort: 'desc' }]);
    expect(
      api
        .getDisplayedRows()
        .filter((n) => n.treeLevel === 0)
        .map((n) => n.treeGroupKey),
    ).toEqual(['B', 'A']);
  });
});
