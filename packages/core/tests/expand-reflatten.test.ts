import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AggFuncParams, createGrid, type GridApi, type GridOptions } from '../src/index.js';

/**
 * Expanding or collapsing a group re-flattens the tree built by the last recompute: no
 * filtering, grouping, aggregating or sorting runs again, and the rows are the same as a
 * full recompute gives.
 */

interface Sale {
  id: string;
  region: string;
  country: string;
  v: number;
}

const REGIONS = ['NA', 'EU', 'APAC'];

function sales(n = 30): Sale[] {
  return Array.from({ length: n }, (_, i) => ({
    id: String(i),
    region: REGIONS[i % 3]!,
    country: `C${i % 6}`,
    v: i,
  }));
}

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Sale>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const agg = vi.fn((p: AggFuncParams<Sale>) =>
    (p.values as number[]).reduce((a, b) => a + Number(b), 0),
  );
  const comparator = vi.fn((a: unknown, b: unknown) => Number(a) - Number(b));
  const api = createGrid<Sale>(el, {
    rowData: sales(),
    getRowId: ({ data }) => data.id,
    columnDefs: [
      { field: 'region', rowGroup: true },
      { field: 'country', rowGroup: true },
      { field: 'v', dataType: 'number', aggFunc: agg, sortable: true, comparator, editable: true },
    ],
    ...options,
  });
  return { el, api, agg, comparator };
}

/** Everything a displayed row shows, to compare two pipelines. */
function snapshot(api: GridApi<Sale>) {
  return {
    rows: api.getDisplayedRows().map((n) => ({
      id: n.id,
      level: n.treeLevel,
      parentId: n.parentId,
      expanded: n.expanded,
      hasChildren: n.hasChildren,
      childCount: n.childCount,
      descendantCount: n.descendantCount,
      rowIndex: n.rowIndex,
      data: JSON.stringify(n.data),
    })),
    expandedIds: api.getExpandedTreeNodeIds(),
    page: api.getPaginationState(),
  };
}

/** Runs the full pipeline over the same rows and expansion state (a data replacement). */
function fullRecompute(api: GridApi<Sale>, agg: ReturnType<typeof vi.fn>) {
  const before = agg.mock.calls.length;
  api.setRowData(currentRows(api));
  // Proof it was a full recompute: the aggregates ran again
  expect(agg.mock.calls.length).toBeGreaterThan(before);
}

const rowsByGrid = new WeakMap<GridApi<Sale>, Sale[]>();
function currentRows(api: GridApi<Sale>): Sale[] {
  return rowsByGrid.get(api) ?? sales();
}

const groupId = (api: GridApi<Sale>, key: string, level = 0) =>
  api
    .getDisplayedRows()
    .find((n) => n.isGroupRow && n.treeLevel === level && n.treeGroupKey === key)!.id;

const domRowIds = (el: HTMLElement) => [
  ...new Set(
    [...el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id]')]
      .sort(
        (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
      )
      .map((r) => r.dataset.stRowId!),
  ),
];

describe('expand and collapse re-flatten the cached tree', () => {
  it('runs no filter, aggregate or sort when a group is expanded or collapsed', () => {
    const external = vi.fn((node: { data: Sale }) => node.data.v !== 7);
    const { api, agg, comparator } = setup({
      isExternalFilterPresent: () => true,
      doesExternalFilterPass: external,
    });
    api.setSortModel([{ colId: 'v', sort: 'desc' }]);
    expect(external).toHaveBeenCalled();
    expect(agg).toHaveBeenCalled();
    expect(comparator).toHaveBeenCalled();
    external.mockClear();
    agg.mockClear();
    comparator.mockClear();

    const na = groupId(api, 'NA');
    api.setTreeNodeExpanded(na, true);
    api.toggleTreeNodeExpanded(na);
    api.toggleTreeNodeExpanded(na);
    api.expandAllTreeNodes();
    api.collapseAllTreeNodes();

    expect(external).not.toHaveBeenCalled();
    expect(agg).not.toHaveBeenCalled();
    expect(comparator).not.toHaveBeenCalled();
  });

  it('shows the same rows as a full recompute after each toggle', () => {
    const { el, api, agg } = setup();
    const before = snapshot(api);
    const na = groupId(api, 'NA');

    api.setTreeNodeExpanded(na, true);
    const expanded = snapshot(api);
    expect(expanded.rows.length).toBeGreaterThan(before.rows.length);
    expect(api.getDisplayedRows().find((n) => n.id === na)?.expanded).toBe(true);
    expect(domRowIds(el)).toEqual(api.getDisplayedRows().map((n) => n.id));
    const naRow = [...el.querySelectorAll<HTMLElement>('.st-row[data-st-row-id]')].find(
      (r) => r.dataset.stRowId === na,
    );
    expect(naRow?.getAttribute('aria-expanded')).toBe('true');
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(expanded);

    // A second-level group inside it
    const c0 = api.getDisplayedRows().find((n) => n.parentId === na)!.id;
    api.setTreeNodeExpanded(c0, true);
    const deeper = snapshot(api);
    expect(deeper.rows.some((r) => r.parentId === c0)).toBe(true);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(deeper);

    api.setTreeNodeExpanded(na, false);
    const collapsed = snapshot(api);
    expect(collapsed.rows.map((r) => r.id)).toEqual(before.rows.map((r) => r.id));
    expect(domRowIds(el)).toEqual(api.getDisplayedRows().map((n) => n.id));
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(collapsed);

    api.expandAllTreeNodes();
    const all = snapshot(api);
    expect(all.rows.length).toBe(3 + 3 * 2 + 30);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(all);

    api.collapseAllTreeNodes();
    const none = snapshot(api);
    expect(none.rows.length).toBe(3);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(none);
  });

  it('matches a full recompute while a filter is active, collapsing and expanding again', () => {
    const { api, agg } = setup({ quickFilterText: 'C1' });
    agg.mockClear();
    const auto = snapshot(api);
    // The filter opens the groups leading to matches
    expect(auto.rows.length).toBeGreaterThan(3);
    const first = api.getDisplayedRows()[0]!.id;
    api.setTreeNodeExpanded(first, false);
    const collapsed = snapshot(api);
    expect(collapsed.rows.length).toBeLessThan(auto.rows.length);
    api.setTreeNodeExpanded(first, true);
    expect(snapshot(api)).toEqual(auto);
    api.setTreeNodeExpanded(first, false);
    expect(agg).not.toHaveBeenCalled();
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(collapsed);
  });

  it('matches a full recompute with pagination', () => {
    const { api, agg } = setup({
      pagination: true,
      paginationPageSize: 5,
      groupDefaultExpanded: 1,
    });
    api.goToPage(1);
    agg.mockClear();
    const g = api.getDisplayedRows().find((n) => n.hasChildren && n.expanded)!.id;
    api.setTreeNodeExpanded(g, false);
    expect(agg).not.toHaveBeenCalled();
    const after = snapshot(api);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(after);
  });

  it('matches a full recompute in pivot mode', () => {
    const agg = vi.fn((p: AggFuncParams<Sale>) =>
      (p.values as number[]).reduce((a, b) => a + Number(b), 0),
    );
    const { api } = setup({
      pivotMode: true,
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'country', rowGroup: true },
        { field: 'id', pivot: true },
        { field: 'v', aggFunc: agg },
      ],
    });
    // The pivot is in effect: generated columns, and no data rows even when all is expanded
    expect(api.getPivotResultColumns().length).toBeGreaterThan(0);
    agg.mockClear();
    const na = groupId(api, 'NA');
    api.setTreeNodeExpanded(na, true);
    expect(agg).not.toHaveBeenCalled();
    const after = snapshot(api);
    expect(after.rows.some((r) => r.parentId === na)).toBe(true);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(after);

    agg.mockClear();
    api.expandAllTreeNodes();
    expect(agg).not.toHaveBeenCalled();
    expect(api.getDisplayedRows().every((n) => n.isGroupRow)).toBe(true);
    const all = snapshot(api);
    expect(all.rows.length).toBe(3 + 3 * 2);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(all);
  });

  it('expands over the fresh tree after a data update, a transaction and a cell edit', () => {
    const { el, api, agg } = setup({ groupHideGroupedColumns: false });
    const na = groupId(api, 'NA');

    // A data replacement: a new region and different values
    const next = sales().map((s) => ({ ...s, v: s.v * 10 }));
    next.push({ id: 'x', region: 'LATAM', country: 'BR', v: 5 });
    rowsByGrid.set(api, next);
    api.setRowData(next);
    api.setTreeNodeExpanded(na, true);
    let naNode = api.getDisplayedRows().find((n) => n.id === na)!;
    expect(naNode.data.v).toBe(
      sales()
        .filter((s) => s.region === 'NA')
        .reduce((a, s) => a + s.v * 10, 0),
    );
    const latam = groupId(api, 'LATAM');
    api.setTreeNodeExpanded(latam, true);
    expect(api.getDisplayedRows().some((n) => n.parentId === latam)).toBe(true);
    let snap = snapshot(api);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(snap);

    // A transaction moves a row to another country group
    api.setTreeNodeExpanded(latam, false);
    api.applyTransaction({ update: [{ id: '0', region: 'LATAM', country: 'AR', v: 1000 }] });
    next[0] = { id: '0', region: 'LATAM', country: 'AR', v: 1000 };
    api.setTreeNodeExpanded(latam, true);
    const latamKids = api
      .getDisplayedRows()
      .filter((n) => n.parentId === latam)
      .map((n) => n.treeGroupKey);
    expect(latamKids).toEqual(['AR', 'BR']);
    naNode = api.getDisplayedRows().find((n) => n.id === na)!;
    expect(naNode.descendantCount).toBe(9);
    snap = snapshot(api);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(snap);

    // A cell edit changes an aggregate; collapsing and expanding keeps the new value
    api.collapseAllTreeNodes();
    api.setTreeNodeExpanded(latam, true);
    const ar = api
      .getDisplayedRows()
      .find((n) => n.parentId === latam && n.treeGroupKey === 'AR')!.id;
    api.setTreeNodeExpanded(ar, true);
    api.startEditingCell({ rowId: '0', colId: 'v' });
    const input = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input.value = '1';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    next[0] = { ...next[0]!, v: 1 };
    api.setTreeNodeExpanded(latam, false);
    api.setTreeNodeExpanded(latam, true);
    expect(api.getDisplayedRows().find((n) => n.id === latam)!.data.v).toBe(6);
    expect(domRowIds(el)).toEqual(api.getDisplayedRows().map((n) => n.id));
    snap = snapshot(api);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(snap);
  });

  it('re-flattens tree data without reading the data paths again', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    interface Node {
      id: string;
      path: string[];
    }
    const getDataPath = vi.fn((d: Node) => d.path);
    const api = createGrid<Node>(el, {
      rowData: [
        { id: 'a', path: ['A'] },
        { id: 'b', path: ['A', 'B'] },
        { id: 'c', path: ['A', 'B', 'C'] },
      ],
      getRowId: ({ data }) => data.id,
      treeData: true,
      getDataPath,
      columnDefs: [{ field: 'id' }],
    });
    getDataPath.mockClear();
    api.setTreeNodeExpanded('a', true);
    api.setTreeNodeExpanded('b', true);
    expect(getDataPath).not.toHaveBeenCalled();
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['a', 'b', 'c']);
    api.setTreeNodeExpanded('a', false);
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['a']);
    expect(api.getExpandedTreeNodeIds()).toEqual(['b']);
  });

  it('falls back to a full recompute when the external filter turned off unannounced', () => {
    let present = true;
    const external = vi.fn((node: { data: Sale }) => node.data.country === 'C1');
    const { api } = setup({
      isExternalFilterPresent: () => present,
      doesExternalFilterPass: external,
    });
    expect(api.getDisplayedRows().length).toBeGreaterThan(3);
    present = false;
    // Only EU has C1 rows
    const na = groupId(api, 'EU');
    api.setTreeNodeExpanded(na, false);
    // The toggle applied (not swallowed by the filter-time expansion of the cached tree)
    expect(api.getDisplayedRows().find((n) => n.id === na)?.expanded).toBe(false);
    api.setTreeNodeExpanded(na, true);
    expect(api.getDisplayedRows().find((n) => n.id === na)?.expanded).toBe(true);
  });

  it('falls back to a full recompute when the external filter turned on unannounced', () => {
    let present = false;
    const external = vi.fn((node: { data: Sale }) => node.data.country !== 'C1');
    const { api, agg } = setup({
      quickFilterText: 'EU',
      isExternalFilterPresent: () => present,
      doesExternalFilterPass: external,
    });
    present = true;
    const eu = groupId(api, 'EU');
    api.setTreeNodeExpanded(eu, false);
    api.setTreeNodeExpanded(eu, true);
    // The external filter applies: no C1 group under EU
    const kids = api
      .getDisplayedRows()
      .filter((n) => n.parentId === eu)
      .map((n) => n.treeGroupKey);
    expect(kids).toEqual(['C4']);
    const snap = snapshot(api);
    fullRecompute(api, agg);
    expect(snapshot(api)).toEqual(snap);
  });

  it('builds the tree again when another column became the tree column', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    interface Node {
      id: string;
      name: string;
      other: string;
      path: string[];
    }
    const rows: Node[] = [
      { id: 'b', name: 'Bee', other: 'x', path: ['A', 'B'] },
      { id: 'c', name: 'Cee', other: 'y', path: ['A', 'C'] },
    ];
    const api = createGrid<Node>(el, {
      rowData: rows,
      getRowId: ({ data }) => data.id,
      treeData: true,
      getDataPath: (d) => d.path,
      columnDefs: [{ field: 'name' }, { field: 'other' }],
    });
    const filler = api.getDisplayedRows()[0]!;
    expect(filler.isGroupRow).toBe(true);
    expect((filler.data as Partial<Node>).name).toBe('A');
    // The first displayed column is the tree column: the filler row's key moves to `other`
    api.moveColumn('other', 0);
    api.setTreeNodeExpanded(filler.id, true);
    const shown = api.getDisplayedRows();
    expect(shown.map((n) => n.id)).toEqual([filler.id, 'b', 'c']);
    expect(shown[0]!.data).toEqual({ other: 'A' });
  });
});
