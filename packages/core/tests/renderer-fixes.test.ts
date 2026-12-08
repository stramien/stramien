import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';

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
  vi.useRealTimers();
});

const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));

function bodyCell(el: HTMLElement, rowId: string, colId: string): HTMLElement {
  return el.querySelector(
    `.st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
  ) as HTMLElement;
}

describe('virtualization row height', () => {
  it('uses --st-row-height when a theme overrides it', () => {
    const el = host();
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows });
    (el.querySelector('.st-grid') as HTMLElement).style.setProperty('--st-row-height', '25px');
    api.refreshCells();
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    const rendered = center.querySelectorAll('.st-row').length;
    expect(center.style.paddingBottom).toBe(`${(500 - rendered) * 25}px`);
    api.destroy();
  });
});

describe('select editor', () => {
  it('writes nothing when an empty cell is opened and left, and keeps the values array', () => {
    const el = host();
    const values = ['Open', 'Closed'];
    const onCellValueChanged = vi.fn();
    const row = { status: null as string | null };
    const api = createGrid(el, {
      columnDefs: [
        { field: 'status', editable: true, cellEditor: 'select', cellEditorParams: { values } },
      ],
      rowData: [row],
      onCellValueChanged,
    });
    api.startEditingCell({ rowId: '0', colId: 'status' });
    const select = el.querySelector('.st-cell-editor-select') as HTMLSelectElement;
    expect(select.value).toBe('');
    select.dispatchEvent(new Event('blur'));
    expect(onCellValueChanged).not.toHaveBeenCalled();
    expect(row.status).toBeNull();
    expect(api.canUndo()).toBe(false);
    expect(values).toEqual(['Open', 'Closed']);
    api.destroy();
  });

  it('does not offer the (Blank) set-filter placeholder as a value', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'status', editable: true, filter: 'set' }],
      rowData: [{ status: 'Open' }, { status: null }],
    });
    api.startEditingCell({ rowId: '0', colId: 'status' });
    const select = el.querySelector('.st-cell-editor-select') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['Open']);
    api.destroy();
  });
});

describe('cellClass', () => {
  it('removes classes that no longer apply after a live update', () => {
    const el = host();
    const api = createGrid<{ id: number; v: number }>(el, {
      columnDefs: [
        { field: 'id' },
        { field: 'v', cellClass: (p) => (Number(p.value) < 0 ? 'neg' : '') },
      ],
      rowData: [{ id: 1, v: -5 }],
      getRowId: ({ data }) => String(data.id),
    });
    expect(bodyCell(el, '1', 'v').classList.contains('neg')).toBe(true);
    api.applyTransaction({ update: [{ id: 1, v: 7 }] });
    expect(bodyCell(el, '1', 'v').classList.contains('neg')).toBe(false);
    api.destroy();
  });
});

describe('editing across re-renders', () => {
  it('keeps the editor and its typed value through a live data update', () => {
    const el = host();
    const onCellValueChanged = vi.fn();
    const api = createGrid<{ id: number; name: string }>(el, {
      columnDefs: [{ field: 'id' }, { field: 'name', editable: true }],
      rowData: [
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ],
      getRowId: ({ data }) => String(data.id),
      onCellValueChanged,
    });
    api.startEditingCell({ rowId: '2', colId: 'name' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = 'typed';
    // a row is added above: the row order changes, so the body is rebuilt
    api.applyTransaction({ add: [{ id: 3, name: 'c' }], addIndex: 0 });
    const resumed = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    expect(resumed).not.toBeNull();
    expect(resumed.value).toBe('typed');
    expect(document.activeElement).toBe(resumed);
    expect(onCellValueChanged).not.toHaveBeenCalled();
    key(resumed, 'Enter');
    expect(api.getRowNode('2')?.data.name).toBe('typed');
    expect(onCellValueChanged).toHaveBeenCalledTimes(1);
    api.destroy();
  });

  it('keeps focus in the grid when Tab leaves the last editable cell', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'a' }, { field: 'b', editable: true }],
      rowData: [{ a: 1, b: 'x' }],
    });
    api.startEditingCell({ rowId: '0', colId: 'b' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    key(input, 'Tab');
    expect(document.activeElement).toBe(bodyCell(el, '0', 'b'));
    api.destroy();
  });

  it('does not commit or fire callbacks when destroyed while editing', () => {
    const el = host();
    const onCellValueChanged = vi.fn();
    const row = { name: 'a' };
    const api = createGrid(el, {
      columnDefs: [{ field: 'name', editable: true }],
      rowData: [row],
      onCellValueChanged,
    });
    api.startEditingCell({ rowId: '0', colId: 'name' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = 'changed';
    api.destroy();
    input.dispatchEvent(new Event('blur'));
    expect(onCellValueChanged).not.toHaveBeenCalled();
    expect(row.name).toBe('a');
  });
});

describe('keyboard navigation', () => {
  it('Ctrl+End renders and focuses the last row of a virtualized grid', () => {
    const el = host();
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows });
    const first = el.querySelector('[data-st-row-index="0"][data-st-col-index="0"]') as HTMLElement;
    first.focus();
    key(first, 'End', { ctrlKey: true });
    const last = el.querySelector('[data-st-row-index="999"][data-st-col-index="0"]');
    expect(last).not.toBeNull();
    expect(document.activeElement).toBe(last);
    expect(el.querySelectorAll('.st-body-viewport [tabindex="0"]').length).toBe(1);
    api.destroy();
  });

  it('PageDown moves focus down a viewport when pagination is off', () => {
    const el = host();
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: i }));
    const api = createGrid(el, { columnDefs: [{ field: 'id' }], rowData: rows, rowHeight: 40 });
    const first = el.querySelector('[data-st-row-index="0"][data-st-col-index="0"]') as HTMLElement;
    first.focus();
    key(first, 'PageDown');
    const focused = document.activeElement as HTMLElement;
    expect(Number(focused.dataset.stRowIndex)).toBeGreaterThan(0);
    api.destroy();
  });
});

describe('ARIA structure', () => {
  it('exposes one row per data row with page-aware indices', () => {
    const el = host();
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `n${i}`, price: i }));
    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', pinned: 'left' },
        { field: 'name' },
        { field: 'price', pinned: 'right' },
      ],
      rowData: rows,
      pagination: true,
      paginationPageSize: 10,
      pinnedTopRowData: [{ id: -1, name: 'top', price: 0 }],
    });
    api.goToPage(2);
    const surface = el.querySelector('[role="grid"]') as HTMLElement;
    // header (1) + pinned top (1) + 30 data rows
    expect(surface.getAttribute('aria-rowcount')).toBe('32');
    const bodyRows = el.querySelectorAll('.st-body-viewport [role="row"]');
    expect(bodyRows.length).toBe(10);
    // first row of page 3 is data row 21 → after header and pinned row: 23
    expect(bodyRows[0]!.getAttribute('aria-rowindex')).toBe('23');
    const owned = bodyRows[0]!.getAttribute('aria-owns')!.split(' ');
    expect(owned).toHaveLength(2);
    for (const id of owned)
      expect(document.getElementById(id)?.getAttribute('role')).toBe('gridcell');
    expect(
      el.querySelector('.st-pinned-top-root [role="row"]')?.getAttribute('aria-rowindex'),
    ).toBe('2');
    api.destroy();
  });
});

describe('master-detail', () => {
  it('treats detailRowHeight: 0 as auto height for the spacers too', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'id' }],
      rowData: [{ id: 1 }],
      masterDetail: true,
      detailRowHeight: 0,
      detailCellRenderer: () => 'details',
    });
    api.setRowExpanded('0', true);
    const spacer = el.querySelector('.st-detail-spacer') as HTMLElement;
    expect(spacer.style.height).not.toBe('0px');
    api.destroy();
  });
});

describe('filters', () => {
  it('floating number filter shows the operator chosen in the filter popover and keeps it', () => {
    vi.useFakeTimers();
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'n', filter: 'number', floatingFilter: true }],
      rowData: [{ n: 5 }, { n: 15 }, { n: 25 }],
    });
    api.setColumnFilter('n', { filterType: 'number', operator: 'greaterThan', value: 10 });
    const input = el.querySelector('.st-floating-input') as HTMLInputElement;
    expect(input.value).toBe('>10');
    input.value = '>20';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(200);
    expect(api.getFilterModel().n).toEqual({
      filterType: 'number',
      operator: 'greaterThan',
      value: 20,
    });
    expect(api.getFilteredRowCount()).toBe(1);
    api.destroy();
  });

  it('set filter popover ignores selected values that are no longer in the data', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'c', filter: 'set' }],
      rowData: [{ c: 'A' }, { c: 'B' }],
    });
    // 'Z' disappeared from the data; A and Z selected
    api.setColumnFilter('c', { filterType: 'set', values: ['A', 'Z'] });
    (el.querySelector('.st-filter-btn') as HTMLButtonElement).click();
    const form = el.querySelector('.st-popover form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(api.getFilterModel().c).toEqual({ filterType: 'set', values: ['A'] });
    expect(api.getFilteredRowCount()).toBe(1);
    api.destroy();
  });
});

describe('column resize', () => {
  it('stops resizing when the pointer is cancelled', () => {
    const el = host();
    const api = createGrid(el, { columnDefs: [{ field: 'a', width: 100 }], rowData: [{ a: 1 }] });
    const handle = el.querySelector('.st-resize-handle') as HTMLElement;
    const ev = (type: string, clientX: number) =>
      new MouseEvent(type, { clientX, bubbles: true, cancelable: true });
    handle.dispatchEvent(ev('pointerdown', 0));
    window.dispatchEvent(ev('pointercancel', 0));
    window.dispatchEvent(ev('pointermove', 80));
    window.dispatchEvent(ev('pointerup', 120));
    expect(api.getColumns().find((c) => c.colId === 'a')?.width).toBe(100);
    api.destroy();
  });
});

describe('horizontal scroll sync', () => {
  it('does not yank bodyCenterEl backwards when hScroll echoes a previous scrollLeft', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [
        { field: 'a', width: 300 },
        { field: 'b', width: 300 },
        { field: 'c', width: 300 },
      ],
      rowData: [{ a: 1, b: 2, c: 3 }],
    });

    const bodyCenter = el.querySelector('.st-body-center') as HTMLDivElement;
    const hScroll = el.querySelector('.st-hscroll-viewport') as HTMLDivElement;
    const hScrollRoot = el.querySelector('.st-hscroll') as HTMLDivElement;
    const headerCenter = el.querySelector('.st-header-root .st-zone-center') as HTMLDivElement;
    hScrollRoot.hidden = false;

    // Frame 1: user swipes bodyCenter to 50px
    bodyCenter.scrollLeft = 50;
    bodyCenter.dispatchEvent(new Event('scroll'));
    expect(hScroll.scrollLeft).toBe(50);
    expect(headerCenter.scrollLeft).toBe(50);

    // Frame 2: finger already moved bodyCenter to 120px when hScroll's delayed event from 50px fires
    bodyCenter.scrollLeft = 120;
    hScroll.dispatchEvent(new Event('scroll'));

    // Must NOT yank bodyCenter back to 50px!
    expect(bodyCenter.scrollLeft).toBe(120);

    // Frame 2 body scroll syncs cleanly to 120px
    bodyCenter.dispatchEvent(new Event('scroll'));
    expect(hScroll.scrollLeft).toBe(120);
    expect(headerCenter.scrollLeft).toBe(120);

    // User grabbing the bottom scrollbar directly still scrolls the body
    hScroll.dispatchEvent(new Event('pointerdown'));
    hScroll.scrollLeft = 200;
    hScroll.dispatchEvent(new Event('scroll'));
    expect(bodyCenter.scrollLeft).toBe(200);
    expect(headerCenter.scrollLeft).toBe(200);

    api.destroy();
  });
});
