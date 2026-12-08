import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions, type RowNode } from '../src/index.js';

type Sale = { id: number; region: string; product: string; country: string; amount: number };

const REGIONS = ['North', 'South', 'East', 'West'];
const PRODUCTS = ['Laptop', 'Phone'];
const COUNTRIES = ['France', 'Spain', 'Italy', 'Poland', 'Sweden'];

/** 40 sales over 4 regions and 2 products; four of them in Germany (North/Phone, West/Laptop). */
const SALES: Sale[] = Array.from({ length: 40 }, (_, i) => {
  const region = REGIONS[i % 4]!;
  const product = PRODUCTS[Math.floor(i / 4) % 2]!;
  const germany = i === 4 || i === 12 || i === 3 || i === 19;
  return {
    id: i + 1,
    region,
    product,
    country: germany ? 'Germany' : COUNTRIES[i % 5]!,
    amount: i,
  };
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Sale>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Sale> = createGrid<Sale>(el, {
    rowData: SALES.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'region', rowGroup: true },
      { field: 'product', rowGroup: true },
      { field: 'country' },
      { field: 'amount', dataType: 'number' },
    ],
    // Regions open, product groups collapsed
    groupDefaultExpanded: 1,
    ...options,
  });
  return { el, api };
}

const groupOf = (api: GridApi<Sale>, node: RowNode<Sale>) =>
  node.parentId ? api.getRowNode(node.parentId) : undefined;

const expandedGroups = (api: GridApi<Sale>) =>
  api
    .getExpandedTreeNodeIds()
    .map((id) => api.getRowNode(id)?.treeGroupKey)
    .sort();

describe('find inside collapsed groups', () => {
  it('counts matches in collapsed groups and expands them when it goes to a match', () => {
    const { el, api } = setup();
    // Only the region rows and their product groups show; no Germany cell is displayed
    expect(api.getDisplayedRows().some((n) => n.data?.country === 'Germany')).toBe(false);

    api.updateOptions({ findSearchValue: 'germ' });
    expect(api.findGetTotalMatches()).toBe(4);
    // Typing does not open groups
    expect(expandedGroups(api)).toEqual(['East', 'North', 'South', 'West']);

    // Typing made the first match active, though its row is hidden; Next reveals that one
    // rather than skipping to the second
    api.findNext();
    let match = api.findGetActiveMatch()!;
    expect(match.matchNumber).toBe(1);
    expect(match.colId).toBe('country');
    expect(match.node.data?.country).toBe('Germany');
    expect(api.getDisplayedRows()).toContain(match.node);
    const product = groupOf(api, match.node)!;
    const region = groupOf(api, product)!;
    expect(product.expanded).toBe(true);
    expect(region.expanded).toBe(true);
    // Only that product group opened
    expect(expandedGroups(api)).toEqual(
      ['East', 'North', 'South', 'West', product.treeGroupKey].sort(),
    );
    expect(api.findGetTotalMatches()).toBe(4);
    const cell = el.querySelector<HTMLElement>(
      `.st-row[data-st-row-id="${match.node.id}"] .st-cell[data-st-col-id="country"]`,
    );
    expect(cell?.classList.contains('st-find-active')).toBe(true);

    // Every match, in order, ends up displayed and active
    for (let n = 2; n <= 4; n++) {
      api.findNext();
      match = api.findGetActiveMatch()!;
      expect(match.matchNumber).toBe(n);
      expect(match.node.data?.country).toBe('Germany');
      expect(api.getDisplayedRows()).toContain(match.node);
    }
    expect(api.findGetTotalMatches()).toBe(4);
  });

  it('opens every collapsed level and keeps the count when groups collapse again', () => {
    const { api } = setup({ groupDefaultExpanded: 0, findSearchValue: 'germ' });
    expect(api.getDisplayedRows().every((n) => n.isGroupRow && n.treeLevel === 0)).toBe(true);
    expect(api.findGetTotalMatches()).toBe(4);
    api.findGoTo(3);
    const match = api.findGetActiveMatch()!;
    expect(match.matchNumber).toBe(3);
    expect(api.getDisplayedRows()).toContain(match.node);
    const product = groupOf(api, match.node)!;
    expect(product.expanded).toBe(true);
    expect(groupOf(api, product)!.expanded).toBe(true);

    api.collapseAllTreeNodes();
    expect(api.findGetTotalMatches()).toBe(4);
    // The active match stays, though its row is hidden again
    expect(api.findGetActiveMatch()?.matchNumber).toBe(3);
    // Stepping shows that hidden match first, then moves on
    api.findPrevious();
    expect(api.findGetActiveMatch()?.matchNumber).toBe(3);
    expect(api.getDisplayedRows()).toContain(api.findGetActiveMatch()!.node);
    api.findPrevious();
    expect(api.findGetActiveMatch()?.matchNumber).toBe(2);
    expect(api.getDisplayedRows()).toContain(api.findGetActiveMatch()!.node);
  });

  it('finds a group row inside a collapsed parent', () => {
    const { api } = setup({ groupDefaultExpanded: 0, findSearchValue: 'phone' });
    // Four Phone group rows, one per region, all hidden
    expect(api.findGetTotalMatches()).toBe(4);
    api.findGoTo(2);
    const match = api.findGetActiveMatch()!;
    expect(match.node.isGroupRow).toBe(true);
    expect(match.node.treeGroupKey).toBe('Phone');
    expect(api.getDisplayedRows()).toContain(match.node);
    // The parent region opened; the Phone group itself stays collapsed
    expect(groupOf(api, match.node)!.expanded).toBe(true);
    expect(match.node.expanded).toBe(false);
  });

  it('finds a pivot group row inside a collapsed parent', () => {
    const { api } = setup({
      pivotMode: true,
      groupDefaultExpanded: 0,
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'product', rowGroup: true },
        { field: 'amount', dataType: 'number', aggFunc: 'sum' },
      ],
      findSearchValue: 'phone',
    });
    expect(api.findGetTotalMatches()).toBe(4);
    api.findGoTo(4);
    const match = api.findGetActiveMatch()!;
    expect(match.node.treeGroupKey).toBe('Phone');
    expect(api.getDisplayedRows()).toContain(match.node);
    expect(groupOf(api, match.node)!.expanded).toBe(true);
    expect(api.findGetTotalMatches()).toBe(4);
  });

  it('reopens a group collapsed while a filter is on', () => {
    const { api } = setup({ quickFilterText: 'germany', findSearchValue: 'germ' });
    // The filter opens the groups that hold its rows
    expect(api.findGetTotalMatches()).toBe(4);
    const first = api.findGetActiveMatch()!.node;
    const product = groupOf(api, first)!;
    expect(product.expanded).toBe(true);
    api.setTreeNodeExpanded(product.id, false);
    expect(api.getDisplayedRows()).not.toContain(first);
    expect(api.findGetTotalMatches()).toBe(4);
    api.findNext();
    expect(api.findGetActiveMatch()?.matchNumber).toBe(1);
    expect(api.getDisplayedRows()).toContain(first);
  });

  it('opens collapsed tree data parents', () => {
    type Item = { path: string[]; name: string };
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const toggled = vi.fn();
    const api = createGrid<Item>(el, {
      treeData: true,
      getDataPath: (d) => d.path,
      getRowId: ({ data }) => data.path.join('/'),
      rowData: [
        { path: ['a'], name: 'Alpha' },
        { path: ['a', 'b'], name: 'Beta' },
        { path: ['a', 'b', 'c'], name: 'Needle' },
        { path: ['d'], name: 'Delta' },
      ],
      columnDefs: [{ field: 'name' }],
      groupDefaultExpanded: 0,
      findSearchValue: 'needle',
      onTreeNodeToggled: toggled,
    });
    expect(api.findGetTotalMatches()).toBe(1);
    api.findNext();
    const match = api.findGetActiveMatch()!;
    expect(match.node.id).toBe('a/b/c');
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['a', 'a/b', 'a/b/c', 'd']);
    // Outermost first, like a user opening them
    expect(toggled.mock.calls.map(([e]) => e.node.id)).toEqual(['a', 'a/b']);
  });
});
