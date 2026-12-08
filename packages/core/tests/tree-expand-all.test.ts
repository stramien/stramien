import { afterEach, describe, expect, it } from 'vitest';
import {
  createGrid,
  type GridOptions,
  type TreeExpansionChangedEvent,
  type TreeNodeToggledEvent,
} from '../src/index.js';

interface Item {
  id: string;
  name: string;
  path: string[];
}

// Three levels: a (b (c), d), e (f)
const DATA: Item[] = [
  { id: 'a', name: 'Alpha', path: ['a'] },
  { id: 'b', name: 'Beta', path: ['a', 'b'] },
  { id: 'c', name: 'Gamma', path: ['a', 'b', 'c'] },
  { id: 'd', name: 'Delta', path: ['a', 'd'] },
  { id: 'e', name: 'Echo', path: ['e'] },
  { id: 'f', name: 'Foxtrot', path: ['e', 'f'] },
];

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function setup(options: Partial<GridOptions<Item>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const events: TreeExpansionChangedEvent<Item>[] = [];
  const toggled: TreeNodeToggledEvent<Item>[] = [];
  const api = createGrid<Item>(el, {
    rowData: DATA,
    columnDefs: [
      { field: 'name', headerName: 'Name', sortable: true, filter: 'text' },
      { field: 'id', headerName: 'Id', sortable: true },
    ],
    getRowId: ({ data }) => data.id,
    treeData: true,
    getDataPath: (d) => d.path,
    treeColumnId: 'name',
    onTreeExpansionChanged: (e) => events.push(e),
    onTreeNodeToggled: (e) => toggled.push(e),
    ...options,
  });
  const headerBtn = () => el.querySelector<HTMLButtonElement>('.st-tree-expand-all-btn');
  const ids = () => api.getDisplayedRows().map((n) => n.id);
  return { el, api, events, toggled, headerBtn, ids };
}

describe('tree expand/collapse-all control', () => {
  it('is off by default', () => {
    const { el, headerBtn } = setup();
    expect(headerBtn()).toBeNull();
    expect(el.querySelector('.st-expand-all-btn')).toBeNull();
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
  });

  it('header: a chevron in front of the tree column header text that expands and collapses all levels', () => {
    const { el, api, events, toggled, headerBtn, ids } = setup({ treeExpandAllControl: 'header' });
    const btn = headerBtn()!;
    expect(btn).toBeTruthy();
    expect(el.querySelectorAll('.st-tree-expand-all-btn')).toHaveLength(1);
    const headerCell = btn.closest<HTMLElement>('.st-header-cell')!;
    expect(headerCell.dataset.stColId).toBe('name');
    // In front of the sort button, not inside it
    expect(btn.nextElementSibling?.classList.contains('st-header-sort-btn')).toBe(true);
    expect(btn.closest('.st-header-sort-btn')).toBeNull();
    // No toolbar buttons in header mode
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);

    expect(ids()).toEqual(['a', 'e']);
    expect(btn.getAttribute('aria-label')).toBe('Expand all');
    expect(btn.title).toBe('Expand all');
    expect(btn.getAttribute('aria-expanded')).toBe('false');

    btn.focus();
    btn.click();
    expect(ids()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(api.getSortModel()).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ source: 'expandAll', expanded: true });
    expect(events[0]!.expandedIds.sort()).toEqual(['a', 'b', 'e']);
    expect(toggled).toHaveLength(0);
    // Updated in place: same element, still focused
    expect(headerBtn()).toBe(btn);
    expect(document.activeElement).toBe(btn);
    expect(btn.getAttribute('aria-label')).toBe('Collapse all');
    expect(btn.title).toBe('Collapse all');
    expect(btn.getAttribute('aria-expanded')).toBe('true');

    btn.click();
    expect(ids()).toEqual(['a', 'e']);
    expect(events[1]).toMatchObject({ source: 'collapseAll', expanded: false, expandedIds: [] });
    expect(btn.getAttribute('aria-label')).toBe('Expand all');
  });

  it('expands all while any node is collapsed, including after a single row toggle', () => {
    const { el, events, toggled, headerBtn, ids } = setup({
      treeExpandAllControl: true,
      groupDefaultExpanded: -1,
    });
    const btn = headerBtn()!;
    expect(btn.getAttribute('aria-label')).toBe('Collapse all');

    el.querySelector<HTMLButtonElement>('[data-st-row-id="b"] .st-tree-toggle-btn')!.click();
    expect(toggled).toHaveLength(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ source: 'node', expanded: false });
    expect(events[0]!.node?.id).toBe('b');
    expect(events[0]!.expandedIds.sort()).toEqual(['a', 'e']);
    expect(btn.getAttribute('aria-label')).toBe('Expand all');
    expect(btn.getAttribute('aria-expanded')).toBe('false');

    btn.click();
    expect(ids()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(btn.getAttribute('aria-label')).toBe('Collapse all');
  });

  it('follows API calls and keeps its state across a rowData update', () => {
    const { api, events, headerBtn } = setup({ treeExpandAllControl: 'header' });
    api.expandAllTreeNodes();
    expect(headerBtn()!.getAttribute('aria-label')).toBe('Collapse all');
    expect(events.map((e) => e.source)).toEqual(['expandAll']);

    // A new branch under an expanded-all tree is expanded too
    api.updateOptions({
      rowData: [
        ...DATA,
        { id: 'g', name: 'Golf', path: ['g'] },
        { id: 'h', name: 'H', path: ['g', 'h'] },
      ],
    });
    expect(headerBtn()!.getAttribute('aria-label')).toBe('Collapse all');

    api.collapseAllTreeNodes();
    expect(headerBtn()!.getAttribute('aria-label')).toBe('Expand all');
    expect(events.map((e) => e.source)).toEqual(['expandAll', 'collapseAll']);
  });

  it('respects an active filter the same way the API does', () => {
    const { api, headerBtn, ids } = setup({ treeExpandAllControl: 'header' });
    api.setFilterModel({ name: { filterType: 'text', operator: 'contains', value: 'Gamma' } });
    // The filter opens the branches leading to the match
    expect(ids()).toEqual(['a', 'b', 'c']);
    const btn = headerBtn()!;
    expect(btn.getAttribute('aria-label')).toBe('Collapse all');

    btn.click();
    expect(ids()).toEqual(['a']);
    expect(btn.getAttribute('aria-label')).toBe('Expand all');

    btn.click();
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  it('keeps its space but is hidden when no node has children', () => {
    const { headerBtn } = setup({
      treeExpandAllControl: 'header',
      rowData: [
        { id: 'x', name: 'X', path: ['x'] },
        { id: 'y', name: 'Y', path: ['y'] },
      ],
    });
    expect(headerBtn()!.classList.contains('st-tree-expand-all-empty')).toBe(true);
  });

  it('works in a non-sortable tree column header', () => {
    const { headerBtn, ids } = setup({
      treeExpandAllControl: 'header',
      columnDefs: [{ field: 'name', headerName: 'Name', sortable: false }],
    });
    const btn = headerBtn()!;
    expect(btn.nextElementSibling?.classList.contains('st-header-static')).toBe(true);
    btn.click();
    expect(ids()).toHaveLength(6);
  });

  it('toolbar: "Expand all" and "Collapse all" buttons', () => {
    const { el, events, headerBtn, ids } = setup({ treeExpandAllControl: 'toolbar' });
    expect(headerBtn()).toBeNull();
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(false);
    const expand = el.querySelector<HTMLButtonElement>('.st-expand-all-btn')!;
    const collapse = el.querySelector<HTMLButtonElement>('.st-collapse-all-btn')!;
    expect(expand.textContent).toBe('Expand all');
    expect(collapse.textContent).toBe('Collapse all');
    expect(expand.hidden).toBe(false);

    expand.click();
    expect(ids()).toHaveLength(6);
    collapse.click();
    expect(ids()).toEqual(['a', 'e']);
    expect(events.map((e) => e.source)).toEqual(['expandAll', 'collapseAll']);
  });

  it("'both' shows the header chevron and the toolbar buttons; updateOptions turns it on and off", () => {
    const { el, api, headerBtn } = setup({ csvExport: true });
    const expand = () => el.querySelector<HTMLButtonElement>('.st-expand-all-btn');
    expect(headerBtn()).toBeNull();
    expect(expand()!.hidden).toBe(true);

    api.updateOptions({ treeExpandAllControl: 'both' });
    expect(headerBtn()).toBeTruthy();
    expect(expand()!.hidden).toBe(false);

    api.updateOptions({ treeExpandAllControl: false });
    expect(headerBtn()).toBeNull();
    expect(expand()!.hidden).toBe(true);
  });

  it('is not shown without tree data', () => {
    const { el, headerBtn } = setup({ treeExpandAllControl: 'both', treeData: false });
    expect(headerBtn()).toBeNull();
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
  });

  it('keyboard focus on the tree column header lands on the header cell, not the chevron', () => {
    const { el } = setup({ treeExpandAllControl: 'header' });
    const cell = el.querySelector<HTMLElement>('[data-st-row-index="0"][data-st-col-index="0"]')!;
    cell.focus();
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    const header = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="name"]')!;
    expect(document.activeElement).toBe(header);
    expect(header.querySelector<HTMLButtonElement>('.st-tree-expand-all-btn')!.tabIndex).toBe(-1);
  });
});
