import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type ColDef, createGrid, type GridOptions } from '../src/index.js';

type Row = Record<string, string | number>;

const COLS = 30;
const VIEWPORT = 400;

// jsdom has no layout: give the body's center zone a width so the column window applies
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('st-body-center') ? VIEWPORT : 0;
    },
  });
});
afterAll(() => {
  if (originalClientWidth) {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
  }
});

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function rows(n: number): Row[] {
  return Array.from({ length: n }, (_, r) => {
    const row: Row = { id: `r${r}` };
    for (let c = 0; c < COLS; c++) row[`c${c}`] = `${r}:${c}`;
    return row;
  });
}

function setup(options: Partial<GridOptions<Row>> = {}, colOverrides: Partial<ColDef<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows(5),
    columnDefs: Array.from({ length: COLS }, (_, c) => ({
      field: `c${c}`,
      headerName: `C${c}`,
      width: 100,
      ...colOverrides,
    })),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const center = el.querySelector<HTMLElement>('.st-body-center')!;
  let left = 0;
  Object.defineProperty(center, 'scrollLeft', {
    configurable: true,
    get: () => left,
    set: (v: number) => {
      left = v;
    },
  });
  const scrollTo = (x: number) => {
    center.scrollLeft = x;
    center.dispatchEvent(new Event('scroll'));
  };
  const surface = el.querySelector<HTMLElement>('.st-grid-surface')!;
  return { el, api, scrollTo, surface };
}

/** Every rendered center cell must be owned by its row, and every owned id must resolve. */
function ariaOwnsReport(el: HTMLElement, rowId: string) {
  const primary = el.querySelector<HTMLElement>(
    `.st-body-left .st-row[data-st-row-id="${rowId}"]`,
  )!;
  const centerRow = el.querySelector<HTMLElement>(
    `.st-body-center .st-row[data-st-row-id="${rowId}"]`,
  )!;
  const owned = (primary.getAttribute('aria-owns') ?? '').split(' ').filter(Boolean);
  const cells = [...centerRow.querySelectorAll<HTMLElement>('.st-cell')];
  return {
    primaryRole: primary.getAttribute('role'),
    centerRole: centerRow.getAttribute('role'),
    cellCount: cells.length,
    unowned: cells.filter((c) => !c.id || !owned.includes(c.id)).map((c) => c.dataset.stColId),
    dangling: owned.filter((id) => !document.getElementById(id)),
    // Owned elements follow the row's own children: visual column order
    ownedCols: owned.map((id) => document.getElementById(id)?.dataset.stColId),
    renderedCols: cells.map((c) => c.dataset.stColId),
  };
}

describe('aria-owns after a horizontal scroll (C21)', () => {
  it('owns every rendered center cell and no removed ones, with checkboxes pinned left', () => {
    const { el, api, scrollTo } = setup({ rowSelection: 'multiple' });
    const before = ariaOwnsReport(el, 'r0');
    expect(before.primaryRole).toBe('row');
    expect(before.centerRole).toBe('none');
    expect(before.unowned).toEqual([]);
    expect(before.dangling).toEqual([]);

    scrollTo(1500);
    const after = ariaOwnsReport(el, 'r0');
    expect(after.renderedCols).toContain('c15');
    expect(after.renderedCols).not.toContain('c0');
    expect(after.unowned).toEqual([]);
    expect(after.dangling).toEqual([]);
    expect(after.ownedCols).toEqual(after.renderedCols);

    // And back again: the cells that come back get ids too
    scrollTo(0);
    const back = ariaOwnsReport(el, 'r0');
    expect(back.renderedCols).toContain('c0');
    expect(back.unowned).toEqual([]);
    expect(back.dangling).toEqual([]);
    api.destroy();
  });

  it('keeps the right zone cells owned after the center cells', () => {
    const { el, api, scrollTo } = setup({
      rowSelection: 'multiple',
      columnDefs: [
        ...Array.from({ length: COLS }, (_, c) => ({ field: `c${c}`, width: 100 })),
        { field: 'id', pinned: 'right' as const },
      ],
    });
    scrollTo(1500);
    const primary = el.querySelector<HTMLElement>('.st-body-left .st-row[data-st-row-id="r0"]')!;
    const owned = primary.getAttribute('aria-owns')!.split(' ');
    const ownedCols = owned.map((id) => document.getElementById(id)?.dataset.stColId);
    expect(ownedCols.at(-1)).toBe('id');
    expect(ownedCols).not.toContain(undefined);
    api.destroy();
  });
});

describe('column header accessible name (C151)', () => {
  it('labels the columnheader with the header name only', () => {
    const { el, api } = setup({}, { filter: true, sortable: true });
    const header = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="c3"]')!;
    expect(header.getAttribute('role')).toBe('columnheader');
    expect(header.getAttribute('aria-label')).toBe('C3');
    // The buttons keep their own labels for when they have focus
    expect(header.querySelector('.st-filter-btn')!.getAttribute('aria-label')).toBe('Filter C3');
    expect(header.querySelector('.st-menu-btn')!.getAttribute('aria-label')).toBe(
      'Column actions for C3',
    );
    api.destroy();
  });

  it('keeps the select-all label on the selection column header', () => {
    const { el, api } = setup({ rowSelection: 'multiple' });
    const sel = el.querySelector<HTMLElement>('.st-header-cell[role="columnheader"]')!;
    expect(sel.getAttribute('aria-label')).toBeNull();
    expect(sel.querySelector('input')!.getAttribute('aria-label')).toBe('Select all rows');
    api.destroy();
  });
});

describe('floating filter row (C152)', () => {
  const columnDefs = [
    { field: 'id', pinned: 'left' as const, filter: true, floatingFilter: true },
    { field: 'c0', filter: 'set' as const, floatingFilter: true },
    { field: 'c1', filter: 'number' as const, floatingFilter: true },
    { field: 'c2' },
  ];

  it('is a row of gridcells with column indices, counted in aria-rowcount', () => {
    const { el, api, surface } = setup({ columnDefs, rowData: rows(3) });
    const floating = el.querySelector<HTMLElement>('.st-floating-root')!;
    expect(floating.hidden).toBe(false);
    expect(floating.getAttribute('role')).toBe('row');
    expect(floating.getAttribute('aria-rowindex')).toBe('2');
    const cells = [...floating.querySelectorAll<HTMLElement>('.st-floating-cell')];
    expect(cells.map((c) => c.getAttribute('role'))).toEqual([
      'gridcell',
      'gridcell',
      'gridcell',
      'gridcell',
    ]);
    expect(cells.map((c) => c.getAttribute('aria-colindex'))).toEqual(['1', '2', '3', '4']);
    // Every form control sits inside a gridcell inside a row
    for (const control of floating.querySelectorAll('input, select')) {
      expect(control.closest('[role="gridcell"]')?.closest('[role="row"]')).toBe(floating);
    }
    // The zone wrappers carry no semantics between the row and its cells
    for (const zone of floating.querySelectorAll<HTMLElement>(
      '.st-zone-left, .st-zone-center, .st-zone-center-inner, .st-zone-right',
    )) {
      expect(zone.getAttribute('role')).toBe(null);
    }
    // header (1) + floating filters (1) + 3 data rows
    expect(surface.getAttribute('aria-rowcount')).toBe('5');
    const firstBody = el.querySelector<HTMLElement>('.st-body-viewport [role="row"]')!;
    expect(firstBody.getAttribute('aria-rowindex')).toBe('3');
    api.destroy();
  });

  it('shifts the pinned rows and the header group rows around it', () => {
    const { el, api, surface } = setup({
      columnDefs: [
        { headerName: 'G', children: columnDefs.slice(0, 2) },
        ...columnDefs.slice(2),
      ] as GridOptions<Row>['columnDefs'],
      rowData: rows(3),
      pinnedTopRowData: [{ id: 'top' }],
      pinnedBottomRowData: [{ id: 'bottom' }],
    });
    // group (1) + header (1) + floating (1) + top (1) + 3 rows + bottom (1)
    expect(surface.getAttribute('aria-rowcount')).toBe('8');
    expect(el.querySelector('.st-header-root')!.getAttribute('aria-rowindex')).toBe('2');
    expect(el.querySelector('.st-floating-root')!.getAttribute('aria-rowindex')).toBe('3');
    expect(
      el.querySelector('.st-pinned-top-root [role="row"]')!.getAttribute('aria-rowindex'),
    ).toBe('4');
    expect(el.querySelector('.st-body-viewport [role="row"]')!.getAttribute('aria-rowindex')).toBe(
      '5',
    );
    expect(
      el.querySelector('.st-pinned-bottom-root [role="row"]')!.getAttribute('aria-rowindex'),
    ).toBe('8');
    api.destroy();
  });

  it('is left out of the row count when no column has a floating filter', () => {
    const { el, api, surface } = setup({ columnDefs: [{ field: 'id' }], rowData: rows(3) });
    expect(el.querySelector<HTMLElement>('.st-floating-root')!.hidden).toBe(true);
    expect(surface.getAttribute('aria-rowcount')).toBe('4');
    api.updateOptions({ columnDefs: [{ field: 'id', filter: true, floatingFilter: true }] });
    expect(surface.getAttribute('aria-rowcount')).toBe('5');
    expect(el.querySelector('.st-body-viewport [role="row"]')!.getAttribute('aria-rowindex')).toBe(
      '3',
    );
    api.updateOptions({ columnDefs: [{ field: 'id' }] });
    expect(surface.getAttribute('aria-rowcount')).toBe('4');
    expect(el.querySelector('.st-body-viewport [role="row"]')!.getAttribute('aria-rowindex')).toBe(
      '2',
    );
    api.destroy();
  });
});

describe('aria-selected and aria-multiselectable (C153)', () => {
  const smallCols = [{ field: 'id' }, { field: 'c0' }];
  const bodyRows = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.st-body-viewport .st-row')].filter(
      (r) => r.getAttribute('role') === 'row',
    );

  it('writes no aria-selected on rows without row selection', () => {
    const { el, api, surface } = setup({ columnDefs: smallCols, rowData: rows(3) });
    expect(bodyRows(el).length).toBe(3);
    expect(el.querySelectorAll('.st-body-viewport [aria-selected]').length).toBe(0);
    expect(surface.hasAttribute('aria-multiselectable')).toBe(false);
    // A re-render through the pooled-row path keeps it that way
    api.setRowData(rows(3));
    expect(el.querySelectorAll('.st-body-viewport [aria-selected]').length).toBe(0);
    api.destroy();
  });

  it('marks rows selectable and the grid multiselectable for mode multiple', () => {
    const { el, api, surface } = setup({
      columnDefs: smallCols,
      rowData: rows(3),
      rowSelection: 'multiple',
    });
    expect(surface.getAttribute('aria-multiselectable')).toBe('true');
    expect(bodyRows(el).map((r) => r.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'false',
    ]);
    api.selectRow('r1');
    expect(bodyRows(el).map((r) => r.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    api.selectAll();
    expect(bodyRows(el).every((r) => r.getAttribute('aria-selected') === 'true')).toBe(true);
    api.destroy();
  });

  it('marks rows selectable but not the grid multiselectable for mode single', () => {
    const { el, api, surface } = setup({
      columnDefs: smallCols,
      rowData: rows(3),
      rowSelection: 'single',
    });
    expect(surface.hasAttribute('aria-multiselectable')).toBe(false);
    expect(bodyRows(el).every((r) => r.getAttribute('aria-selected') === 'false')).toBe(true);
    api.destroy();
  });

  it('follows rowSelection when it changes later', () => {
    const { el, api, surface } = setup({ columnDefs: smallCols, rowData: rows(3) });
    api.updateOptions({ rowSelection: 'multiple' });
    expect(surface.getAttribute('aria-multiselectable')).toBe('true');
    expect(bodyRows(el).every((r) => r.getAttribute('aria-selected') === 'false')).toBe(true);
    api.updateOptions({ rowSelection: 'single' });
    expect(surface.hasAttribute('aria-multiselectable')).toBe(false);
    expect(bodyRows(el).every((r) => r.getAttribute('aria-selected') === 'false')).toBe(true);
    api.destroy();
  });

  it('sets aria-multiselectable when blocks of cells can be selected', () => {
    const { api, surface } = setup({
      columnDefs: smallCols,
      rowData: rows(3),
      cellSelection: true,
    });
    expect(surface.getAttribute('aria-multiselectable')).toBe('true');
    api.destroy();
  });
});

describe('what the grid owns between itself and its rows', () => {
  /**
   * Elements with neither a role nor a tabindex are left out of the accessibility tree, and
   * their children count as the grid's. One that is focusable is kept, without a role that a
   * grid may contain, so it breaks the structure (axe: aria-required-children).
   */
  function focusableWithoutRole(surface: HTMLElement): string[] {
    return [...surface.querySelectorAll<HTMLElement>('[tabindex]:not([role])')]
      .filter((el) => el.querySelector('[role="row"], [role="gridcell"]'))
      .map((el) => el.className);
  }

  it('has no focusable element without a role above the rows', () => {
    const { surface } = setup();
    expect(surface.querySelectorAll('[role="row"]').length).toBeGreaterThan(1);
    expect(focusableWithoutRole(surface)).toEqual([]);
    expect(surface.querySelector('.st-body-center')!.getAttribute('role')).toBe('rowgroup');
  });

  it('shows the message of an empty grid as a row with one cell', () => {
    const { el, surface } = setup({ rowData: [] });
    const overlay = el.querySelector<HTMLElement>('.st-overlay')!;
    expect(overlay.hidden).toBe(false);
    expect(overlay.getAttribute('role')).toBe('row');
    expect([...overlay.children].map((c) => c.getAttribute('role'))).toEqual(['gridcell']);
    expect(focusableWithoutRole(surface)).toEqual([]);
  });

  it('puts the Clear filters button of a search without matches inside that cell', () => {
    const { el } = setup({ quickFilterText: 'no such value' });
    const button = el.querySelector<HTMLButtonElement>('.st-overlay button')!;
    expect(button.textContent).toBe('Clear filters');
    expect(button.parentElement!.getAttribute('role')).toBe('gridcell');
    expect(button.closest('[role="row"]')).toBe(el.querySelector('.st-overlay'));
  });
});
