import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type ComponentMountAdapter,
  createGrid,
  type GridOptions,
  type PartialGridState,
} from '../src/index.js';
import { StramienGridCore } from '../src/internal.js';
import { COLS, makeHost, PRODUCTS, type Product } from './fixtures/products.js';

// renderer-23 (C16, C88): pinned rows and rows that stay displayed across sort and filter
// keep their DOM and their mounted framework cells.

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function host(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('pinned rows', () => {
  interface Row {
    id: string;
    name: string;
    price: number;
  }
  const rows = (): Row[] =>
    Array.from({ length: 20 }, (_, i) => ({ id: String(i), name: `r${i}`, price: i }));

  const summaryCells = (el: HTMLElement) => [
    ...el.querySelectorAll<HTMLElement>('.st-pinned-bottom-root .st-cell'),
  ];

  it('a live transaction keeps the summary cells and updates their text', async () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: (p) => p.data.id,
      columnDefs: [{ field: 'name' }, { field: 'price', aggFunc: 'sum' }],
      pinnedBottomSummary: true,
    });
    const before = summaryCells(el);
    const wrapBefore = el.querySelector('.st-pinned-bottom-root .st-pinned-row-wrap');
    const centerBefore = el.querySelector('.st-pinned-bottom-root .st-zone-center');
    expect(before.length).toBe(2);
    const priceCell = before.find((c) => c.dataset.stColId === 'price')!;
    expect(priceCell.textContent).toBe('190');

    api.applyTransaction({ update: [{ id: '0', name: 'r0', price: 1000 }] });
    await flush();

    const after = summaryCells(el);
    expect(after).toHaveLength(before.length);
    for (const [i, cell] of after.entries()) expect(cell).toBe(before[i]);
    expect(el.querySelector('.st-pinned-bottom-root .st-pinned-row-wrap')).toBe(wrapBefore);
    expect(el.querySelector('.st-pinned-bottom-root .st-zone-center')).toBe(centerBefore);
    expect(priceCell.textContent).toBe('1190');
    api.destroy();
  });

  it('pinned top rows with the same ids keep their cells; other ids rebuild', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: (p) => p.data.id,
      columnDefs: [{ field: 'name' }, { field: 'price' }],
      pinnedTopRowData: [{ id: 'p1', name: 'Pinned', price: 5 }],
    });
    const cells = () => [...el.querySelectorAll<HTMLElement>('.st-pinned-top-root .st-cell')];
    const before = cells();
    expect(before.map((c) => c.textContent)).toEqual(['Pinned', '5']);

    // The same row (id from getRowId) with a new value
    api.setPinnedTopRowData([{ id: 'p1', name: 'Pinned', price: 7 }]);
    const same = cells();
    for (const [i, cell] of same.entries()) expect(cell).toBe(before[i]);
    expect(same.map((c) => c.textContent)).toEqual(['Pinned', '7']);

    // Another row: rendered fresh
    api.setPinnedTopRowData([
      { id: 'p1', name: 'Pinned', price: 7 },
      { id: 'p2', name: 'Second', price: 9 },
    ]);
    const more = cells();
    expect(more.map((c) => c.textContent)).toEqual(['Pinned', '7', 'Second', '9']);
    const wraps = el.querySelectorAll('.st-pinned-top-root .st-pinned-row-wrap');
    expect([...wraps].map((w) => w.getAttribute('aria-rowindex'))).toEqual(['2', '3']);
    api.destroy();
  });

  it('a column change rebuilds the pinned rows with the new columns', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: (p) => p.data.id,
      columnDefs: [{ field: 'name' }, { field: 'price', aggFunc: 'sum' }],
      pinnedBottomSummary: true,
    });
    api.setColumnVisible('name', false);
    const ids = summaryCells(el).map((c) => c.dataset.stColId);
    expect(ids).toEqual(['price']);
    expect(summaryCells(el)[0]!.getAttribute('aria-colindex')).toBe('1');
    api.destroy();
  });
});

describe('sort and filter keep rows that stay displayed', () => {
  interface Row {
    id: number;
    name: string;
  }
  const FW = { fw: true };

  function setup() {
    const counts = { mounts: 0, destroys: 0, updates: 0 };
    const adapter: ComponentMountAdapter = {
      canMount: (r) => r === FW,
      mount: (el, _r, p) => {
        counts.mounts++;
        el.textContent = `M${String(p.value)}`;
        return {
          destroy: () => {
            counts.destroys++;
          },
          update: () => {
            counts.updates++;
          },
        };
      },
    };
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: Array.from({ length: 20 }, (_, i) => ({ id: i, name: `n${20 - i}` })),
      getRowId: (p) => String(p.data.id),
      columnDefs: [
        { field: 'id', sortable: true },
        { field: 'name', cellRenderer: FW as never },
      ],
      componentMountAdapter: adapter,
    });
    const rowEl = (id: string) =>
      el.querySelector<HTMLElement>(`.st-body-center .st-row[data-st-row-id="${id}"]`);
    return { el, api, counts, rowEl };
  }

  it('sorting keeps every row element and mounted cell renderer', () => {
    const { el, api, counts, rowEl } = setup();
    expect(counts.mounts).toBe(20);
    const before = new Set(el.querySelectorAll('.st-row'));
    const row3 = rowEl('3')!;

    api.setSortModel([{ colId: 'id', sort: 'desc' }]);

    const after = [...el.querySelectorAll('.st-row')];
    expect(after.filter((r) => before.has(r))).toHaveLength(before.size);
    expect(counts).toMatchObject({ mounts: 20, destroys: 0 });
    // Same element, new place: re-indexed
    expect(rowEl('3')).toBe(row3);
    expect(row3.dataset.stRowIndex).toBe('16');
    expect(row3.getAttribute('aria-rowindex')).toBe(String(16 + 2));
    const order = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')].map(
      (r) => r.dataset.stRowId,
    );
    expect(order.slice(0, 3)).toEqual(['19', '18', '17']);
    api.destroy();
  });

  it('a header click sort keeps the rows too', () => {
    const { el, api, counts, rowEl } = setup();
    const row0 = rowEl('0')!;
    const sortBtn = () =>
      el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="id"] .st-header-sort-btn')!;
    sortBtn().click();
    sortBtn().click();
    expect(api.getSortModel()).toEqual([{ colId: 'id', sort: 'desc' }]);
    expect(rowEl('0')).toBe(row0);
    expect(counts).toMatchObject({ mounts: 20, destroys: 0 });
    api.destroy();
  });

  it('filtering unmounts only the rows that leave', () => {
    const { api, counts, rowEl } = setup();
    // 'n1' matches n1 and n10..n19: ids 19 and 1..10
    const row5 = rowEl('5')!;
    api.setQuickFilter('n1');
    const kept = api.getFilteredRowCount();
    expect(kept).toBe(11);
    expect(rowEl('5')).toBe(row5);
    expect(counts.mounts).toBe(20);
    expect(counts.destroys).toBe(20 - kept);
    expect(rowEl('15')).toBeNull();

    // Clearing the filter mounts only the rows that come back
    api.setQuickFilter('');
    expect(rowEl('5')).toBe(row5);
    expect(counts.mounts).toBe(20 + (20 - kept));
    api.destroy();
  });

  it('a column filter keeps the rows that still match', () => {
    const { api, counts, rowEl } = setup();
    const row2 = rowEl('2')!;
    api.setFilterModel({ id: { filterType: 'number', operator: 'lessThan', value: 10 } });
    expect(api.getFilteredRowCount()).toBe(10);
    expect(rowEl('2')).toBe(row2);
    expect(counts).toMatchObject({ mounts: 20, destroys: 10 });
    api.destroy();
  });
});

describe('row grouping', () => {
  interface Emp {
    id: string;
    name: string;
    dept: string;
    salary: number;
  }

  it('a filter updates the aggregates of group rows that stay displayed', () => {
    const el = host();
    const api = createGrid<Emp>(el, {
      rowData: [
        { id: '1', name: 'Ann', dept: 'Eng', salary: 100 },
        { id: '2', name: 'Bob', dept: 'Eng', salary: 80 },
        { id: '3', name: 'Cid', dept: 'Sales', salary: 60 },
      ],
      getRowId: (p) => p.data.id,
      columnDefs: [
        { field: 'name', filter: 'text' },
        { field: 'dept', rowGroup: true },
        { field: 'salary', aggFunc: 'sum' },
      ],
    });
    const salaryOf = (text: string) => {
      // The group's label sits in the pinned automatic group column, in another zone's row
      const row = [...el.querySelectorAll<HTMLElement>('.st-body-viewport .st-row')].find((r) =>
        r.textContent?.includes(text),
      );
      const id = row?.dataset.stRowId ?? '';
      return el.querySelector<HTMLElement>(
        `.st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="salary"]`,
      )?.textContent;
    };
    expect(salaryOf('Eng')).toBe('180');
    api.setQuickFilter('Ann');
    expect(salaryOf('Eng')).toBe('100');
    api.setQuickFilter('');
    expect(salaryOf('Eng')).toBe('180');
    api.destroy();
  });

  describe('a resized automatic group column turns row reuse off', () => {
    // The public paths found that change what the column is sized for (the grouping, its
    // header, the first rows) already re-render from scratch, so the guard in
    // recomputeAndRender is defence in depth: a longer header is set on the live column to
    // reach it in a sort.
    const AUTO = '__st_auto_group__';
    type Internals = {
      columnController: { getColumn(id: string): { headerName: string; width: number } };
    };

    function setup() {
      const el = host();
      const grid = new StramienGridCore<Emp>(el, {
        rowData: [
          { id: '1', name: 'Ann', dept: 'Eng', salary: 100 },
          { id: '2', name: 'Bob', dept: 'Eng', salary: 80 },
          { id: '3', name: 'Cid', dept: 'Sales', salary: 60 },
        ],
        getRowId: (p) => p.data.id,
        columnDefs: [
          { field: 'name', sortable: true },
          { field: 'dept', rowGroup: true },
          { field: 'salary', aggFunc: 'sum' },
        ],
        groupDefaultExpanded: -1,
      });
      const autoCol = (grid as unknown as Internals).columnController.getColumn(AUTO);
      // A leaf row's elements in every zone (the group column is pinned to its own zone)
      const leafRows = (id: string) => [
        ...el.querySelectorAll<HTMLElement>(`.st-body-viewport .st-row[data-st-row-id="${id}"]`),
      ];
      const autoWidths = () =>
        [...el.querySelectorAll<HTMLElement>(`.st-cell[data-st-col-id="${AUTO}"]`)].map(
          (c) => c.style.width,
        );
      const autoHeaderWidth = () =>
        el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${AUTO}"]`)?.style.width;
      return { grid, api: grid.api, autoCol, leafRows, autoWidths, autoHeaderWidth };
    }

    it('a sort that changes the width rebuilds the rows at the new width', () => {
      const { api, autoCol, leafRows, autoWidths, autoHeaderWidth } = setup();
      const before = leafRows('1');
      expect(before.length).toBeGreaterThan(0);
      const widthBefore = autoCol.width;
      expect(autoWidths().length).toBeGreaterThan(0);

      autoCol.headerName = 'Department of the company, grouped';
      api.setSortModel([{ colId: 'name', sort: 'desc' }]);

      expect(autoCol.width).toBeGreaterThan(widthBefore);
      const after = leafRows('1');
      expect(after).toHaveLength(before.length);
      for (const row of after) expect(before).not.toContain(row);
      // Header and body cells of the column carry the new width
      const px = `${autoCol.width}px`;
      expect(autoHeaderWidth()).toBe(px);
      const widths = autoWidths();
      expect(widths.length).toBeGreaterThan(0);
      for (const w of widths) expect(w).toBe(px);
      api.destroy();
    });

    it('a plain sort keeps the rows and the width', () => {
      const { api, autoCol, leafRows, autoWidths } = setup();
      const before = leafRows('1');
      expect(before.length).toBeGreaterThan(0);
      const widthBefore = autoCol.width;

      api.setSortModel([{ colId: 'name', sort: 'desc' }]);

      expect(autoCol.width).toBe(widthBefore);
      const after = leafRows('1');
      expect(after).toHaveLength(before.length);
      for (const [i, row] of after.entries()) expect(row).toBe(before[i]);
      for (const w of autoWidths()) expect(w).toBe(`${widthBefore}px`);
      api.destroy();
    });
  });
});

describe('reused rows match a fresh render', () => {
  interface Item {
    id: number;
    name: string;
    v: number;
  }
  const items = (): Item[] =>
    Array.from({ length: 12 }, (_, i) => ({ id: i, name: `n${(i * 7) % 12}`, v: (i * 5) % 11 }));

  /** The body HTML without generated ids, focus and attribute or class order. */
  function bodyHtml(el: HTMLElement): string {
    const body = el.querySelector('.st-body-viewport')!.cloneNode(true) as HTMLElement;
    for (const n of body.querySelectorAll('*')) {
      n.removeAttribute('tabindex');
      n.classList.remove('st-cell-active');
      const attrs = [...n.attributes].map((a) => {
        const v =
          a.name === 'class'
            ? a.value.split(' ').filter(Boolean).sort().join(' ')
            : a.value.replace(/st-anchor-\d+-c\d+/g, 'A');
        return [a.name, v] as const;
      });
      for (const [k] of attrs) n.removeAttribute(k);
      for (const [k, v] of attrs.sort((x, y) => x[0].localeCompare(y[0]))) n.setAttribute(k, v);
    }
    return body.innerHTML;
  }

  const cases: Record<string, Partial<GridOptions<Item>>> = {
    'row numbers and checkboxes': {
      rowNumbers: true,
      rowSelection: { mode: 'multiple', checkboxes: true },
    },
    'managed row drag': {
      rowDragManaged: true,
      columnDefs: [{ field: 'id', rowDrag: true }, { field: 'name' }, { field: 'v' }],
    },
    'tree data': {
      treeData: true,
      groupDefaultExpanded: -1,
      getDataPath: (d) => (d.id < 3 ? [String(d.id)] : [String(d.id % 3), String(d.id)]),
    },
    'an open detail panel': { masterDetail: true },
  };

  for (const [name, options] of Object.entries(cases)) {
    it(`sort and quick filter: ${name}`, () => {
      const base: GridOptions<Item> = {
        rowData: items(),
        getRowId: (p) => String(p.data.id),
        columnDefs: [{ field: 'id' }, { field: 'name' }, { field: 'v', aggFunc: 'sum' }],
        ...options,
      };
      const sortModel = [{ colId: 'v', sort: 'desc' as const }];
      const a = host();
      const apiA = createGrid<Item>(a, base);
      if (base.masterDetail) apiA.toggleRowExpanded('5');
      const detailBefore = a.querySelector('.st-detail-row');
      apiA.setSortModel(sortModel);
      apiA.setQuickFilter('n1');
      const b = host();
      const apiB = createGrid<Item>(b, {
        ...base,
        initialState: { sortModel, quickFilterText: 'n1' },
      });
      if (base.masterDetail) {
        apiB.toggleRowExpanded('5');
        // The open panel of a row that stayed is the same element
        expect(detailBefore).not.toBeNull();
        expect(a.querySelector('.st-detail-row')).toBe(detailBefore);
      }
      expect(bodyHtml(a)).toBe(bodyHtml(b));
      apiA.destroy();
      apiB.destroy();
    });
  }

  it('managed row drag: the moved order renders as a fresh grid would', () => {
    const base: GridOptions<Item> = {
      rowData: items(),
      getRowId: (p) => String(p.data.id),
      columnDefs: [{ field: 'id', rowDrag: true }, { field: 'name' }, { field: 'v' }],
      rowDragManaged: true,
      rowNumbers: true,
      rowSelection: { mode: 'multiple', checkboxes: true },
    };
    const a = host();
    const apiA = createGrid<Item>(a, base);
    const cell = a.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="2"] .st-cell[data-st-col-id="name"]',
    )!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    );
    const moved = apiA.getDisplayedRows().map((n) => n.data);
    expect(moved.map((d) => d.id).slice(0, 4)).toEqual([0, 1, 3, 2]);
    const b = host();
    const apiB = createGrid<Item>(b, { ...base, rowData: moved });
    expect(bodyHtml(a)).toBe(bodyHtml(b));
    apiA.destroy();
    apiB.destroy();
  });

  const stateCases: Record<string, [Partial<GridOptions<Item>>, PartialGridState]> = {
    'sort and quick filter': [
      {},
      { sortModel: [{ colId: 'v', sort: 'desc' }], quickFilterText: 'n1' },
    ],
    // The same order: only a width changes
    'column widths': [
      {},
      {
        columns: [
          { colId: 'id', pinned: null, hide: false },
          { colId: 'name', width: 260, pinned: null, hide: false },
          { colId: 'v', pinned: null, hide: false },
        ],
        sortModel: [{ colId: 'v', sort: 'asc' }],
      },
    ],
    'hidden, pinned and moved columns': [
      {},
      {
        columns: [
          { colId: 'v', pinned: 'left', hide: false },
          { colId: 'id', pinned: null, hide: true },
          { colId: 'name', pinned: null, hide: false },
        ],
        sortModel: [{ colId: 'v', sort: 'asc' }],
      },
    ],
    'row group columns': [
      { groupDefaultExpanded: -1 },
      { rowGroupColumns: ['v'], sortModel: [{ colId: 'name', sort: 'asc' }] },
    ],
    // Page 0 shows rows 0-4, page 1 of 4 rows shows 4-7: row 4 stays, at a new index
    'a page of another size that keeps a row': [
      { pagination: true, paginationPageSize: 5 },
      { quickFilterText: 'n', pagination: { currentPage: 1, pageSize: 4 } },
    ],
    'the gallery layout': [{ layoutToggle: true }, { layout: 'gallery', quickFilterText: 'n1' }],
  };

  for (const [name, [options, state]] of Object.entries(stateCases)) {
    it(`applyState: ${name}`, () => {
      const base: GridOptions<Item> = {
        rowData: items(),
        getRowId: (p) => String(p.data.id),
        columnDefs: [{ field: 'id' }, { field: 'name' }, { field: 'v', aggFunc: 'sum' }],
        ...options,
      };
      const a = host();
      const apiA = createGrid<Item>(a, base);
      apiA.applyState(state);
      const b = host();
      const apiB = createGrid<Item>(b, { ...base, initialState: state });
      expect(bodyHtml(a)).toBe(bodyHtml(b));
      apiA.destroy();
      apiB.destroy();
    });
  }
});

describe('a managed row drag and applyState keep rows that stay displayed', () => {
  interface Row {
    id: number;
    name: string;
  }
  const FW = { fw: true };

  function setup(options: Partial<GridOptions<Row>> = {}) {
    const counts = { mounts: 0, destroys: 0 };
    const adapter: ComponentMountAdapter = {
      canMount: (r) => r === FW,
      mount: (el, _r, p) => {
        counts.mounts++;
        el.textContent = `M${String(p.value)}`;
        return {
          destroy: () => {
            counts.destroys++;
          },
        };
      },
    };
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: Array.from({ length: 10 }, (_, i) => ({ id: i, name: `n${10 - i}` })),
      getRowId: (p) => String(p.data.id),
      columnDefs: [
        { field: 'id', sortable: true, rowDrag: true },
        { field: 'name', cellRenderer: FW as never },
      ],
      componentMountAdapter: adapter,
      ...options,
    });
    const rowEl = (id: string) =>
      el.querySelector<HTMLElement>(`.st-body-center .st-row[data-st-row-id="${id}"]`);
    return { el, api, counts, rowEl };
  }

  it('a managed row drag keeps every row element and mounted cell renderer', () => {
    const { el, api, counts, rowEl } = setup({ rowDragManaged: true });
    const before = new Set(el.querySelectorAll('.st-row'));
    const row2 = rowEl('2')!;
    const cell = row2.querySelector<HTMLElement>('.st-cell[data-st-col-id="name"]')!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    );
    expect(
      api
        .getDisplayedRows()
        .map((n) => n.id)
        .slice(0, 4),
    ).toEqual(['0', '1', '3', '2']);
    const after = [...el.querySelectorAll('.st-row')];
    expect(after.filter((r) => before.has(r))).toHaveLength(before.size);
    expect(counts).toMatchObject({ mounts: 10, destroys: 0 });
    expect(rowEl('2')).toBe(row2);
    expect(row2.dataset.stRowIndex).toBe('3');
    // The moved row keeps the focus
    expect((document.activeElement as HTMLElement).closest('.st-row')).toBe(row2);
    api.destroy();
  });

  it('applyState of a sort and a filter keeps the rows that stay', () => {
    const { api, counts, rowEl } = setup();
    const row3 = rowEl('3')!;
    api.applyState({
      sortModel: [{ colId: 'id', sort: 'desc' }],
      filterModel: { id: { filterType: 'number', operator: 'lessThan', value: 5 } },
    });
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['4', '3', '2', '1', '0']);
    expect(rowEl('3')).toBe(row3);
    expect(row3.dataset.stRowIndex).toBe('1');
    expect(counts).toMatchObject({ mounts: 10, destroys: 5 });
    api.destroy();
  });

  it('applyState of a saved state with unchanged columns keeps the rows too', () => {
    const { api, counts, rowEl } = setup();
    const saved = { ...api.getState(), sortModel: [{ colId: 'id', sort: 'desc' as const }] };
    const row3 = rowEl('3')!;
    api.applyState(saved);
    expect(rowEl('3')).toBe(row3);
    expect(counts).toMatchObject({ mounts: 10, destroys: 0 });
    api.destroy();
  });

  it('applyState that resizes a column renders the rows again', () => {
    const { el, api, rowEl } = setup();
    const row3 = rowEl('3')!;
    // The same order: only the width changes
    api.applyState({
      columns: [
        { colId: 'id', pinned: null, hide: false },
        { colId: 'name', width: 260, pinned: null, hide: false },
      ],
    });
    expect(rowEl('3')).not.toBe(row3);
    const cell = el.querySelector<HTMLElement>(
      '.st-body-center .st-row[data-st-row-id="3"] .st-cell[data-st-col-id="name"]',
    );
    expect(cell?.style.width).toBe('260px');
    api.destroy();
  });
});

describe('row click selection keeps cell nodes', () => {
  it('preserves cell DOM nodes on row click selection so double-clicking custom-rendered cells opens the editor reliably', () => {
    const el = makeHost();
    const rows = PRODUCTS.map((p) => ({ ...p }));
    const api = createGrid<Product>(el, {
      rowData: rows,
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      rowSelection: 'multiple',
      componentMountAdapter: {
        canMount: (_r, colId) => colId === 'price',
        mount: (container, _r, params) => {
          const wrap = document.createElement('div');
          wrap.className = 'custom-price-bar';
          wrap.textContent = params.formattedValue;
          container.appendChild(wrap);
          return { destroy: () => wrap.remove() };
        },
      },
    });

    const priceCell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="price"]',
    )!;
    const customInner = priceCell.querySelector<HTMLElement>('.custom-price-bar')!;

    // Simulate click 1 of double-click (toggles row selection)
    customInner.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getSelectedRows().map((r) => r.id)).toEqual([1]);
    // Cell and custom component MUST stay mounted in-place so dblclick fires cleanly
    expect(el.querySelector('.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="price"]')).toBe(
      priceCell,
    );
    expect(priceCell.querySelector('.custom-price-bar')).toBe(customInner);

    // Simulate dblclick on the custom component child
    customInner.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const editor = priceCell.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    expect(editor).toBeTruthy();
    expect(editor.value).toBe('120');

    editor.value = '175';
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(rows[0]!.price).toBe(175);
    expect(priceCell.querySelector('.custom-price-bar')?.textContent).toBe('$175');

    api.destroy();
  });
});
