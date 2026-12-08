import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi } from '../src/index.js';

// A grid inside a master-detail panel: the outer grid must leave its events and cells alone
const hosts: HTMLElement[] = [];
const grids: { destroy: () => void }[] = [];

afterEach(() => {
  for (const api of grids.splice(0).reverse()) api.destroy();
  for (const el of hosts.splice(0)) el.remove();
});

interface Outer {
  name: string;
}
interface Inner {
  name: string;
  qty: number;
}

function setup(outerOptions: Record<string, unknown> = {}, innerOptions = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  let inner: GridApi<Inner> | null = null;
  const outer = createGrid<Outer>(el, {
    columnDefs: [{ field: 'name', width: 200, editable: true }],
    rowData: [{ name: 'o0' }, { name: 'o1' }, { name: 'o2' }, { name: 'o3' }],
    masterDetail: true,
    detailCellRenderer: () => {
      const d = document.createElement('div');
      d.style.height = '300px';
      inner = createGrid<Inner>(d, {
        columnDefs: [
          { field: 'name', width: 120, editable: true },
          { field: 'qty', width: 90, editable: true },
        ],
        rowData: [
          { name: 'in0', qty: 1 },
          { name: 'in1', qty: 2 },
          { name: 'in2', qty: 3 },
        ],
        ...innerOptions,
      });
      grids.push(inner);
      return d;
    },
    ...outerOptions,
  });
  grids.unshift(outer);
  outer.setRowExpanded('0', true);
  const innerRoot = () => el.querySelector('.st-detail-row .st-grid') as HTMLElement;
  const innerCell = (row: number, col: number) =>
    innerRoot().querySelector<HTMLElement>(
      `.st-body-viewport .st-cell[data-st-row-index="${row}"][data-st-col-index="${col}"]`,
    )!;
  const outerRoot = el.querySelector('.st-grid') as HTMLElement;
  /** Tab stops of the outer grid itself, outside its detail panels. */
  const outerTabStops = () =>
    [...outerRoot.querySelectorAll('[tabindex="0"]')].filter((n) => !n.closest('.st-detail-row'));
  return {
    el,
    outer,
    inner: () => inner!,
    innerRoot,
    innerCell,
    outerTabStops,
  };
}

/** A grid has one tab stop in its header row and one in its body. */
function expectHeaderAndBodyStop(stops: Element[]) {
  expect(stops).toHaveLength(2);
  expect(stops[0]?.classList.contains('st-header-cell')).toBe(true);
  expect(stops[1]?.classList.contains('st-cell')).toBe(true);
}

const key = (target: Element, k: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }));
const mouse = (type: string, target: Element) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
const paste = (target: Element, text: string) => {
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
  target.dispatchEvent(ev);
  return ev;
};

describe('a grid nested in a detail panel', () => {
  it('keeps arrow-key focus inside the nested grid', () => {
    const { innerRoot, innerCell } = setup();
    expect(innerRoot()).toBeTruthy();
    const start = innerCell(0, 0);
    start.focus();
    key(start, 'ArrowDown');
    const active = document.activeElement as HTMLElement;
    expect(innerRoot().contains(active)).toBe(true);
    expect(active.textContent).toContain('in1');
  });

  it('leaves the nested grid its own header and body tab stops and the outer grid its own', () => {
    const { innerRoot, innerCell, outerTabStops } = setup();
    const start = innerCell(0, 0);
    start.focus();
    key(start, 'ArrowDown');
    expectHeaderAndBodyStop([...innerRoot().querySelectorAll('[tabindex="0"]')]);
    expectHeaderAndBodyStop(outerTabStops());
  });

  it('keeps one outer tab stop after a full outer rebuild with the panel open', () => {
    const { outer, innerRoot, outerTabStops } = setup();
    // New columns: the outer rows are rebuilt from scratch, the panel is mounted again
    outer.setColumnDefs([{ field: 'name', width: 210 }]);
    expect(innerRoot()).toBeTruthy();
    expectHeaderAndBodyStop([...innerRoot().querySelectorAll('[tabindex="0"]')]);
    expectHeaderAndBodyStop(outerTabStops());
  });

  it('does not select outer cells on a mouse drag in the nested grid', () => {
    const { outer, inner, innerCell } = setup({ cellSelection: true }, { cellSelection: true });
    mouse('mousedown', innerCell(1, 0));
    mouse('mouseover', innerCell(2, 1));
    mouse('mouseup', innerCell(2, 1));
    expect(outer.getCellRange()).toBeNull();
    expect(inner().getCellRange()).toEqual({
      startRowIndex: 1,
      endRowIndex: 2,
      colIds: ['name', 'qty'],
    });
  });

  it('does not paste into the outer grid from the nested grid', () => {
    const { outer, inner, innerCell } = setup({ cellSelection: true }, { cellSelection: true });
    mouse('mousedown', innerCell(0, 1));
    mouse('mouseup', innerCell(0, 1));
    paste(innerCell(0, 1), '42');
    const outerNames = ['0', '1', '2', '3'].map((id) => outer.getRowNode(id)?.data?.name);
    expect(outerNames).toEqual(['o0', 'o1', 'o2', 'o3']);
    expect(inner().getRowNode('0')?.data?.qty).toBe('42');
  });

  it('leaves the nested grid cell widths alone on an outer column resize', () => {
    const { outer, innerRoot } = setup();
    const before = innerRoot();
    const widths = () =>
      [...innerRoot().querySelectorAll<HTMLElement>('[data-st-col-id="name"]')].map(
        (c) => c.style.width,
      );
    expect(widths().length).toBeGreaterThan(1);
    expect(new Set(widths())).toEqual(new Set(['120px']));
    outer.setColumnWidth('name', 333);
    expect(innerRoot()).toBe(before);
    expect(new Set(widths())).toEqual(new Set(['120px']));
    expect(outer.getColumns().find((c) => c.colId === 'name')?.width).toBe(333);
  });

  it('does not size an outer column to the nested grid content', () => {
    const { el, outer, innerRoot } = setup();
    const measuresAs = (cell: HTMLElement, width: number) =>
      Object.defineProperty(cell, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ width }),
      });
    for (const cell of innerRoot().querySelectorAll<HTMLElement>('[data-st-col-id="name"]')) {
      measuresAs(cell, 900);
    }
    measuresAs(
      el.querySelector<HTMLElement>('.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]')!,
      100,
    );
    outer.autoSizeColumn('name');
    // The outer cell's 100px and a pixel to spare
    expect(outer.getColumns().find((c) => c.colId === 'name')?.width).toBe(101);
  });

  it('does not mark nested rows with the same ids as selected', () => {
    const { outer, innerRoot } = setup({ rowSelection: 'multiple' });
    outer.selectAll();
    expect(innerRoot().querySelectorAll('.st-row-selected')).toHaveLength(0);
    outer.setRowData([{ name: 'p0' }, { name: 'p1' }, { name: 'p2' }, { name: 'p3' }]);
    expect(innerRoot().querySelectorAll('.st-row-selected')).toHaveLength(0);
  });
});

describe('a plain detail panel', () => {
  it('keeps the tab stop of its own content when the grid moves focus', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    let button: HTMLButtonElement | null = null;
    const api = createGrid<Outer>(el, {
      columnDefs: [{ field: 'name' }],
      rowData: [{ name: 'o0' }, { name: 'o1' }],
      masterDetail: true,
      detailCellRenderer: () => {
        button = document.createElement('button');
        button.tabIndex = 0;
        button.textContent = 'Open';
        return button;
      },
    });
    grids.push(api);
    api.setRowExpanded('0', true);
    const cell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]',
    )!;
    cell.focus();
    key(cell, 'ArrowUp');
    expect(document.activeElement?.closest('.st-row')?.getAttribute('data-st-row-id')).toBe('0');
    expect(button!.getAttribute('tabindex')).toBe('0');
  });
});
