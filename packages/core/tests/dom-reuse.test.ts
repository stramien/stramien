import { afterEach, describe, expect, it, vi } from 'vitest';
import { type ComponentMountAdapter, createGrid } from '../src/index.js';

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
      const row = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')].find((r) =>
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
});
