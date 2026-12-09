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

// The outer grid's lookups by class or column id stay in its own zones: the nested grid
// has the same column ids, the same row ids and the same classes.
// Only the fill preview test fails without the scoped lookups. The others pin today's
// behaviour: the header lookups search headerRootEl, which never holds a detail panel, and
// the spacer fallback in master-detail-view.ts is not reached while the outer row is pooled.
// They guard against a lookup moving to the whole grid root later.
describe('DOM lookups of a grid with a nested grid', () => {
  const ownOf = (root: Element, selector: string) =>
    [...root.querySelectorAll<HTMLElement>(selector)].filter((n) => !n.closest('.st-detail-row'));

  it("syncs only its own tree expand-all chevron, not the nested grid's", () => {
    const treeRows = (prefix: string) => [
      { id: '0', name: `${prefix}0`, qty: 1, path: ['0'] },
      { id: '1', name: `${prefix}1`, qty: 2, path: ['0', '1'] },
      { id: '2', name: `${prefix}2`, qty: 3, path: ['2'] },
    ];
    const tree = {
      treeData: true,
      getDataPath: (d: { path: string[] }) => d.path,
      getRowId: ({ data }: { data: { id: string } }) => data.id,
      treeColumnId: 'name',
      treeExpandAllControl: 'header',
    };
    const { el, outer, innerRoot } = setup(
      { ...tree, rowData: treeRows('o') },
      { ...tree, rowData: treeRows('in') },
    );
    const innerBtn = () => innerRoot().querySelector<HTMLButtonElement>('.st-tree-expand-all-btn')!;
    const [outerBtn] = ownOf(el, '.st-tree-expand-all-btn');
    expect(innerBtn()).toBeTruthy();
    expect(outerBtn).toBeTruthy();
    expect(innerBtn().getAttribute('aria-expanded')).toBe('false');
    outer.expandAllTreeNodes();
    expect(ownOf(el, '.st-tree-expand-all-btn')[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(innerBtn().getAttribute('aria-expanded')).toBe('false');
    expect(innerBtn().getAttribute('aria-label')).toBe('Expand all');
  });

  it("sizes only its own detail spacers, not the nested grid's for the same row id", () => {
    const { el, outer, inner, innerRoot } = setup(
      { detailRowHeight: 150 },
      {
        masterDetail: true,
        detailRowHeight: 70,
        detailCellRenderer: () => 'inner details',
      },
    );
    inner().setRowExpanded('0', true);
    const innerSpacers = () =>
      [...innerRoot().querySelectorAll<HTMLElement>('.st-detail-spacer[data-st-detail-for="0"]')]
        .filter((sp) => sp.closest('.st-grid') === innerRoot())
        .map((sp) => sp.style.height);
    expect(innerSpacers().length).toBeGreaterThan(0);
    expect(new Set(innerSpacers())).toEqual(new Set(['70px']));
    // The outer grid lays out its rows and panels again
    outer.setRowExpanded('1', true);
    outer.setColumnWidth('name', 260);
    expect(new Set(innerSpacers())).toEqual(new Set(['70px']));
    const outerSpacers = ownOf(el, '.st-detail-spacer[data-st-detail-for="0"]');
    expect(outerSpacers.length).toBeGreaterThan(0);
    expect(new Set(outerSpacers.map((sp) => sp.style.height))).toEqual(new Set(['150px']));
  });

  it('marks find matches only in its own cells', () => {
    const { el, outer, innerRoot } = setup({}, { findSearchValue: 'in1' });
    const innerMarks = () => innerRoot().querySelectorAll('.st-find-match').length;
    expect(innerMarks()).toBe(1);
    // The outer find text is in the nested grid's cells, not in the outer data
    outer.updateOptions({ findSearchValue: 'in' });
    expect(ownOf(el, '.st-find-match')).toHaveLength(0);
    expect(innerMarks()).toBe(1);
    outer.updateOptions({ findSearchValue: 'o2' });
    expect(ownOf(el, '.st-find-match')).toHaveLength(1);
    expect(innerMarks()).toBe(1);
  });

  it("clears only its own fill preview when its fill drag ends, not the nested grid's", () => {
    const fill = { cellSelection: { handle: { mode: 'fill' } } };
    const { el, outer, innerCell } = setup(fill, fill);
    // As a fill drag in progress in the nested grid leaves them
    innerCell(1, 0).classList.add('st-fill-preview');
    innerCell(2, 0).classList.add('st-fill-clear');
    const outerCell = (row: number) =>
      el.querySelector<HTMLElement>(
        `.st-row[data-st-row-id="${row}"] .st-cell[data-st-col-id="name"]`,
      )!;
    mouse('mousedown', outerCell(1));
    mouse('mouseup', outerCell(1));
    const [handle] = ownOf(el, '.st-fill-handle');
    expect(handle).toBeTruthy();
    handle!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    outerCell(2).dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(ownOf(el, '.st-fill-preview')).toHaveLength(1);
    outerCell(2).dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(outer.getRowNode('2')?.data?.name).toBe('o1');
    expect(ownOf(el, '.st-fill-preview, .st-fill-clear')).toHaveLength(0);
    expect(innerCell(1, 0).classList.contains('st-fill-preview')).toBe(true);
    expect(innerCell(2, 0).classList.contains('st-fill-clear')).toBe(true);
  });

  it('finds its own header cell by column id, not the nested grid header cell', () => {
    const { el, innerRoot } = setup({
      columnDefs: [{ field: 'name', width: 200, sortable: true }],
    });
    const outerHeader = () => ownOf(el, '.st-header-cell[data-st-col-id="name"]')[0]!;
    const innerHeader = innerRoot().querySelector<HTMLElement>(
      '.st-header-cell[data-st-col-id="name"]',
    )!;
    expect(innerHeader).toBeTruthy();
    outerHeader().focus();
    // Sorting renders the header again; focus goes back to the outer grid's header cell
    key(outerHeader(), 'Enter');
    expect(outerHeader().getAttribute('aria-sort')).toBe('ascending');
    expect(innerHeader.getAttribute('aria-sort')).not.toBe('ascending');
    expect(document.activeElement).toBe(outerHeader());
    expect(outerHeader().getAttribute('tabindex')).toBe('0');
    expect(innerRoot().contains(document.activeElement)).toBe(false);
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
