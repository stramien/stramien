import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridApi, ResolvedColDef, RowNode } from '../src/api/types.js';
import { createGrid } from '../src/index.js';
import { aggregate } from '../src/pipeline/aggregate.js';
import { buildPivotColumns } from '../src/pipeline/pivot.js';

type Sale = { region: string; country: string; city: string; sales: number };

const api = {} as GridApi<Sale>;

function col(over: Partial<ResolvedColDef<Sale, unknown>>): ResolvedColDef<Sale, unknown> {
  return { colId: over.field ?? 'c', headerName: over.field ?? 'c', ...over } as ResolvedColDef<
    Sale,
    unknown
  >;
}

function makeRows(n: number, cities: number): RowNode<Sale>[] {
  const rows: RowNode<Sale>[] = [];
  for (let i = 0; i < n; i++) {
    rows.push({
      id: String(i),
      data: {
        region: `R${i % 5}`,
        country: `C${i % 50}`,
        city: `City${i % cities}`,
        sales: i % 100,
      },
      sourceIndex: i,
      rowIndex: i,
      selected: false,
    });
  }
  return rows;
}

function build(rows: RowNode<Sale>[], maxColumns = 200) {
  return buildPivotColumns<Sale>({
    rows,
    pivotColumns: [col({ field: 'city' })],
    valueColumns: [col({ field: 'sales', aggFunc: 'sum' })],
    groupColumns: [col({ field: 'region' })],
    api,
    rowTotals: 'after',
    maxColumns,
    text: {
      blank: '(blank)',
      count: 'Count',
      total: 'Total',
      valueHeader: (c) => `Sum of ${c.headerName}`,
      totalHeader: (h, single) => (single ? 'Total' : `Total ${h}`),
    },
  });
}

/** Runs every generated column's aggFunc over `nodes`, as the row grouping tree does per group. */
function aggregateAll(columns: ResolvedColDef<Sale, unknown>[], nodes: RowNode<Sale>[]) {
  const out: Record<string, unknown> = {};
  for (const c of columns) {
    if (!c.aggFunc) continue;
    out[c.colId] = aggregate(c, nodes, api);
  }
  return out;
}

/** The pre-fix behaviour: every result column filters every descendant for its own key. */
function oldRescan(
  b: ReturnType<typeof build>,
  nodes: RowNode<Sale>[],
  valueCol: ResolvedColDef<Sale, unknown>,
) {
  const out: Record<string, unknown> = {};
  for (const c of b.columns) {
    if (c.pivotRole !== 'result') continue;
    const path = c.pivotKeys!.join('\u0001');
    // The old aggregate() also read every descendant's raw value for the synthetic field
    nodes.map((n) => (n.data as Record<string, unknown>)[c.field!]);
    const bucket = nodes.filter((n) => b.keys.keyOf.get(n) === path);
    out[c.colId] = bucket.length === 0 ? undefined : aggregate(valueCol, bucket, api);
  }
  return out;
}

describe('pivot result columns bucket each group once (C60)', () => {
  it('reads each descendant key once per group, not once per result column', () => {
    const rows = makeRows(2000, 40);
    const b = build(rows);
    const results = b.columns.filter((c) => c.pivotRole === 'result');
    expect(results).toHaveLength(40);

    const real = b.keys.keyOf;
    let gets = 0;
    b.keys.keyOf = new Proxy(real, {
      get(target, prop) {
        if (prop === 'get') {
          return (k: RowNode<Sale>) => {
            gets++;
            return target.get(k);
          };
        }
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });

    // Two groups, as tree-model passes them: each its own descendant array
    const groupA = rows.filter((r) => r.data.region === 'R0');
    const groupB = rows.filter((r) => r.data.region === 'R1');
    aggregateAll(results, groupA);
    aggregateAll(results, groupB);
    expect(gets).toBe(groupA.length + groupB.length);

    // A repeat over the same group array reuses its buckets
    aggregateAll(results, groupA);
    expect(gets).toBe(groupA.length + groupB.length);
  });

  it('gives the same cells as the per-column rescan, including empty buckets', () => {
    const rows = makeRows(3000, 30);
    const b = build(rows);
    const valueCol = col({ field: 'sales', aggFunc: 'sum' });
    for (const group of [rows, rows.filter((r) => r.data.country === 'C7'), []]) {
      const now = aggregateAll(
        b.columns.filter((c) => c.pivotRole === 'result'),
        group,
      );
      expect(now).toEqual(oldRescan(b, group, valueCol));
    }
  });

  it('rebuckets after the grid swaps in a new key map for the same columns', () => {
    const rows = makeRows(100, 2);
    const b = build(rows);
    const city0 = b.columns.find((c) => c.pivotRole === 'result' && c.headerName === 'City0')!;
    expect(aggregate(city0, rows, api)).toBe(
      rows.filter((r) => r.data.city === 'City0').reduce((s, r) => s + r.data.sales, 0),
    );
    // Same signature, new keys (st-grid keeps the old columns and moves the new map in)
    for (const r of rows) r.data.city = 'City1';
    const next = build(rows.concat(makeRows(2, 2)));
    b.keys.keyOf = next.keys.keyOf;
    for (const r of rows) next.keys.keyOf.set(r, 'City1');
    expect(aggregate(city0, rows, api)).toBeUndefined();
  });

  it('a 100k-row pivot aggregates at least 5x faster than the per-column rescan', () => {
    const rows = makeRows(100_000, 200);
    const b = build(rows);
    const results = b.columns.filter((c) => c.pivotRole === 'result');
    expect(results).toHaveLength(200);
    const valueCol = col({ field: 'sales', aggFunc: 'sum' });
    // Groups at two levels plus the grand total, as the tree and the summary row do
    const groups = [
      rows,
      ...Array.from({ length: 5 }, (_, i) => rows.filter((r) => r.data.region === `R${i}`)),
    ];

    const t0 = performance.now();
    for (const g of groups) oldRescan(b, g, valueCol);
    const oldMs = performance.now() - t0;

    const t1 = performance.now();
    for (const g of groups) aggregateAll(results, g);
    const newMs = performance.now() - t1;

    expect(newMs * 5).toBeLessThan(oldMs);
  }, 60_000);
});

describe('aggregate() with a function aggFunc', () => {
  it('reads raw values only when the function asks for them, and once', () => {
    const rows = makeRows(50, 5);
    const getter = vi.fn(({ data }: { data?: Sale }) => data?.sales ?? 0);
    const nodesOnly = col({
      field: 'sales',
      valueGetter: getter as never,
      aggFunc: ({ nodes }) => nodes.length,
    });
    expect(aggregate(nodesOnly, rows, api)).toBe(50);
    expect(getter).not.toHaveBeenCalled();

    const withValues = col({
      field: 'sales',
      valueGetter: getter as never,
      aggFunc: (p) => (p.values as number[]).length + (p.values as number[]).length,
    });
    expect(aggregate(withValues, rows, api)).toBe(100);
    expect(getter).toHaveBeenCalledTimes(50);
  });
});

describe('pivot grid output', () => {
  const hosts: HTMLElement[] = [];
  afterEach(() => {
    for (const el of hosts.splice(0)) el.remove();
  });

  it('fills group rows and the grand total from the buckets', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const data = makeRows(500, 4).map((r) => r.data);
    const grid = createGrid<Sale>(el, {
      rowData: data,
      pivotMode: true,
      pivotRowTotals: 'after',
      pinnedBottomSummary: true,
      groupDefaultExpanded: -1,
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'country', rowGroup: true },
        { field: 'city', pivot: true },
        { field: 'sales', aggFunc: 'sum' },
      ],
    });
    const city2 = grid.getPivotResultColumns().find((c) => c.headerName === 'City2')!;
    const r0 = grid.getDisplayedRows().find((n) => n.treeGroupKey === 'R0')!;
    const expected = data
      .filter((d) => d.region === 'R0' && d.city === 'City2')
      .reduce((s, d) => s + d.sales, 0);
    expect(r0.aggData?.[city2.colId]).toBe(expected);
    // Country C0 holds rows 0, 50, 100, ... so only City0 and City2: City1 stays empty
    const city1 = grid.getPivotResultColumns().find((c) => c.headerName === 'City1')!;
    const c0 = grid.getDisplayedRows().find((n) => n.treeGroupKey === 'C0')!;
    expect(c0.aggData?.[city1.colId]).toBeUndefined();
    expect(c0.aggData?.[city2.colId]).toBe(
      data.filter((d) => d.country === 'C0' && d.city === 'City2').reduce((s, d) => s + d.sales, 0),
    );
    grid.destroy?.();
  });

  it('group cells and grand totals follow an update that moves a row to another key', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    type Row = Sale & { id: number };
    const data: Row[] = [
      { id: 1, region: 'R0', country: 'C0', city: 'A', sales: 10 },
      { id: 2, region: 'R0', country: 'C0', city: 'B', sales: 20 },
      { id: 3, region: 'R1', country: 'C1', city: 'A', sales: 5 },
      { id: 4, region: 'R1', country: 'C1', city: 'B', sales: 1 },
    ];
    const grid = createGrid<Row>(el, {
      rowData: data.map((d) => ({ ...d })),
      getRowId: ({ data }) => String(data.id),
      pivotMode: true,
      pinnedBottomSummary: true,
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'city', pivot: true },
        { field: 'sales', aggFunc: 'sum' },
      ],
    });
    const summary = () =>
      [...el.querySelectorAll('.st-pinned-bottom-root .st-row-pinned-summary .st-cell')].map(
        (c) => c.textContent,
      );
    const r0 = () => {
      const row = grid.getDisplayedRows().find((n) => n.treeGroupKey === 'R0')!;
      const cols = grid.getPivotResultColumns().filter((c) => c.pivotRole === 'result');
      return cols.map((c) => row.aggData?.[c.colId]);
    };
    expect(summary()).toEqual(['Summary', '15', '21']);
    expect(r0()).toEqual([10, 20]);

    // Same keys before and after, so the grid keeps its columns and swaps in the new key map
    grid.applyTransaction({
      update: [{ id: 2, region: 'R0', country: 'C0', city: 'A', sales: 20 }],
    });
    expect(r0()).toEqual([30, undefined]);
    expect(summary()).toEqual(['Summary', '35', '1']);
    grid.destroy?.();
  });

  it('never reads data rows for pivot-generated columns, on build or on a transaction', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    let pivotReads = 0;
    const track = (d: Sale): Sale =>
      new Proxy(d, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && prop.startsWith('__st_pivot')) pivotReads++;
          return Reflect.get(target, prop, receiver);
        },
      });
    const grid = createGrid<Sale>(el, {
      rowData: makeRows(2000, 40).map((r) => track(r.data)),
      pivotMode: true,
      pivotRowTotals: 'after',
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'country', rowGroup: true },
        { field: 'city', pivot: true },
        { field: 'sales', aggFunc: 'sum' },
      ],
    });
    expect(grid.getPivotResultColumns().filter((c) => c.pivotRole === 'result')).toHaveLength(40);
    expect(pivotReads).toBe(0);
    grid.applyTransaction({
      add: [track({ region: 'R0', country: 'C0', city: 'City0', sales: 1 })],
    });
    expect(pivotReads).toBe(0);
    grid.destroy?.();
  });
});
