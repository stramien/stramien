import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ColDef, createGrid, type GridApi, type GridOptions } from '../src/index.js';

/**
 * Under `Content-Security-Policy: require-trusted-types-for 'script'` the browser throws on
 * every string assignment to an HTML sink (`innerHTML`, `outerHTML`, `insertAdjacentHTML`),
 * even an empty string. jsdom has no Trusted Types, so these tests make the sinks throw and
 * render a grid with as many features on as possible, and scan the source for sinks.
 */

type Row = {
  id: number;
  region: string;
  country: string;
  amount: number;
  date: string;
};

const ROWS: Row[] = [
  { id: 1, region: 'Europe', country: 'NL', amount: 100, date: '2025-01-10' },
  { id: 2, region: 'Europe', country: 'DE', amount: 50, date: '2025-02-10' },
  { id: 3, region: 'Asia', country: 'JP', amount: 200, date: '2025-03-10' },
  { id: 4, region: 'Asia', country: 'KR', amount: 70, date: '2025-04-10' },
];

const sinkCalls: string[] = [];
const restorers: (() => void)[] = [];

function blockSink(proto: object, name: 'innerHTML' | 'outerHTML'): void {
  const desc = Object.getOwnPropertyDescriptor(proto, name);
  if (!desc?.set) return;
  Object.defineProperty(proto, name, {
    ...desc,
    set(this: Element, _value: string) {
      sinkCalls.push(`${name} on <${this.nodeName.toLowerCase()} class="${this.className}">`);
      throw new TypeError(`This document requires 'TrustedHTML' assignment (${name}).`);
    },
  });
  restorers.push(() => Object.defineProperty(proto, name, desc));
}

beforeEach(() => {
  sinkCalls.length = 0;
  for (const proto of [Element.prototype, ShadowRoot.prototype]) {
    blockSink(proto, 'innerHTML');
    blockSink(proto, 'outerHTML');
  }
  const insertAdjacentHTML = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = () => {
    sinkCalls.push('insertAdjacentHTML');
    throw new TypeError("This document requires 'TrustedHTML' assignment (insertAdjacentHTML).");
  };
  restorers.push(() => {
    Element.prototype.insertAdjacentHTML = insertAdjacentHTML;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);
});

const hosts: HTMLElement[] = [];
const apis: GridApi<Row>[] = [];
afterEach(() => {
  for (const api of apis.splice(0)) {
    try {
      api.destroy();
    } catch {
      // A failing render can leave the grid half built; the assertion already failed.
    }
  }
  for (const el of hosts.splice(0)) el.remove();
  for (const restore of restorers.splice(0).reverse()) restore();
  vi.restoreAllMocks();
});

function mount(options: Partial<GridOptions<Row>>, columnDefs?: ColDef<Row>[]) {
  const el = document.createElement('div');
  el.style.height = '500px';
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    columnDefs: columnDefs ?? [
      { field: 'region', filter: 'set', enableRowGroup: true },
      { field: 'country', filter: 'text', enableRowGroup: true },
      { field: 'amount', dataType: 'number', filter: 'number', aggFunc: 'sum' },
      { field: 'date', dataType: 'date', filter: 'date' },
    ],
    ...options,
  });
  apis.push(api);
  return { el, api };
}

function click(el: Element | null): void {
  expect(el).toBeTruthy();
  (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

function contextMenu(el: Element | null): void {
  expect(el).toBeTruthy();
  (el as HTMLElement).dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
  );
}

function pressEscape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

describe('Trusted Types: the grid never writes to an HTML sink', () => {
  it('blocks the sinks in this test file', () => {
    const div = document.createElement('div');
    expect(() => {
      div.innerHTML = '';
    }).toThrow(TypeError);
    expect(sinkCalls).toHaveLength(1);
  });

  it('renders the toolbar, header icons, popovers, group bar and pagination', () => {
    const { el, api } = mount({
      globalSearch: true,
      csvExport: true,
      columnChooser: true,
      defaultColDef: { floatingFilter: true },
      rowGroupPanelShow: 'always',
      pagination: true,
      paginationPageSize: 2,
      rowSelection: 'multiple',
      contextMenu: true,
    });
    expect(el.querySelector('.st-search-box svg')).toBeTruthy();
    expect(el.querySelector('.st-filter-btn svg')).toBeTruthy();
    expect(el.querySelector('.st-menu-btn svg')).toBeTruthy();
    expect(el.querySelector('.st-floating-input')).toBeTruthy();

    // Header popovers: filter and column menu
    const popover = () => document.querySelector('.st-popover:not(.st-context-menu)');
    click(el.querySelector('.st-filter-btn'));
    expect(popover()?.querySelector('input, select, button')).toBeTruthy();
    pressEscape();
    click(el.querySelector('.st-menu-btn'));
    expect(popover()?.querySelector('[role="menuitem"]')).toBeTruthy();
    pressEscape();
    // Context menu on a body cell
    contextMenu(el.querySelector('.st-body-viewport .st-cell[data-st-col-id="country"]'));
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeTruthy();
    pressEscape();

    // Re-render paths: sort, filter, search, grouping, paging
    api.setSortModel([{ colId: 'amount', sort: 'desc' }]);
    api.setFilterModel({ country: { filterType: 'text', operator: 'contains', value: 'N' } });
    api.clearAllFilters();
    api.setQuickFilter('Asia');
    api.setQuickFilter('');
    expect(el.querySelector('.st-pagination button')).toBeTruthy();
    api.setRowGroupColumns(['region']);
    expect(el.querySelector('.st-group-chip')).toBeTruthy();
    api.goToNextPage();
    api.setRowGroupColumns([]);
    api.setPageSize(3);
    api.setRowData(ROWS.slice(0, 2));
    api.setRowData([]);
    expect(el.querySelector<HTMLElement>('.st-overlay')?.hidden).toBe(false);
    api.setLoading(true);
    api.setLoading(false);

    expect(sinkCalls).toEqual([]);
  });

  it('renders group rows, tree data, master-detail and row drag', () => {
    const grouped = mount({ rowGroupPanelShow: 'always', pivotPanelShow: 'always' }, [
      { field: 'region', rowGroup: true, enableRowGroup: true },
      { field: 'country', enablePivot: true },
      { field: 'amount', aggFunc: 'sum' },
    ]);
    expect(grouped.el.querySelector('.st-group-chip')).toBeTruthy();
    grouped.api.expandAllRows();
    grouped.api.collapseAllRows();
    grouped.api.setPivotMode(true);
    grouped.api.setPivotColumns(['country']);
    grouped.api.setPivotMode(false);

    const detail = mount({
      masterDetail: true,
      detailCellRenderer: ({ eDetailPanel, data }) => {
        eDetailPanel.textContent = `detail ${data.id}`;
      },
    });
    const toggle = detail.el.querySelector('.st-detail-toggle-btn');
    expect(toggle?.querySelector('svg')).toBeTruthy();
    click(toggle);
    expect(detail.el.querySelector('.st-detail-row')?.textContent).toContain('detail 1');
    click(detail.el.querySelector('.st-detail-toggle-btn'));

    const tree = mount(
      {
        treeData: true,
        treeExpandAllControl: 'both',
        getDataPath: (d: Row) => (d.id === 1 ? ['Europe'] : [d.region, d.country]),
      },
      [{ field: 'country' }, { field: 'amount' }],
    );
    expect(tree.el.querySelector('.st-tree-expand-all-btn svg')).toBeTruthy();
    expect(tree.el.querySelector('.st-tree-toggle-btn svg')).toBeTruthy();
    const treeToggle = tree.el.querySelector('.st-tree-toggle-btn');
    const wasExpanded = treeToggle?.getAttribute('aria-expanded');
    click(treeToggle);
    expect(tree.el.querySelector('.st-tree-toggle-btn')?.getAttribute('aria-expanded')).not.toBe(
      wasExpanded,
    );
    click(tree.el.querySelector('.st-tree-expand-all-btn'));

    const drag = mount({ rowDragManaged: true }, [
      { field: 'country', rowDrag: true },
      { field: 'amount' },
    ]);
    expect(drag.el.querySelector('.st-row-drag-handle svg')).toBeTruthy();

    expect(sinkCalls).toEqual([]);
  });

  it('renders the filter panel and the card and gallery layouts', () => {
    const { el, api } = mount({ filterPanel: true, layoutToggle: true });
    expect(el.querySelector('.st-filter-section')).toBeTruthy();
    api.setFilterModel({ region: { filterType: 'set', values: ['Asia'] } });
    api.clearAllFilters();
    api.setLayout('list');
    api.setLayout('gallery');
    api.setLayout('table');

    expect(sinkCalls).toEqual([]);
  });

  it('destroys without touching a sink', () => {
    const { api } = mount({ globalSearch: true, pagination: true });
    apis.pop();
    api.destroy();
    expect(sinkCalls).toEqual([]);
  });
});

describe('Trusted Types: source scan', () => {
  const SRC = join(__dirname, '..', 'src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
    });

  it('core source has no innerHTML, outerHTML or insertAdjacentHTML', () => {
    const SINK =
      /\b(innerHTML|outerHTML|insertAdjacentHTML|createContextualFragment|DOMParser|document\.write)\b/;
    const hits: string[] = [];
    for (const file of files(SRC)) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (SINK.test(line)) hits.push(`${file.slice(SRC.length + 1)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
