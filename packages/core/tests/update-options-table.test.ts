import { afterEach, describe, expect, it, vi } from 'vitest';
import { DETAIL_COL_ID, SELECTION_COL_ID } from '../src/columns/column-controller.js';
import { OPTION_EFFECT } from '../src/core/st-grid.js';
import {
  createGrid,
  type GridApi,
  type GridOptions,
  type ServerSideDatasource,
} from '../src/index.js';

// updateOptions classifies every option in one exhaustive table (OPTION_EFFECT); an option
// passed as undefined goes back to its default; rowSelection accepts false.

interface Row {
  id: string;
  path: string[];
  a: string;
  b: number;
}

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function host(): HTMLElement {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

function rows(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    path: i === 0 ? ['g'] : ['g', `c${i}`],
    a: `a${i}`,
    b: i,
  }));
}

const base = (): GridOptions<Row> => ({
  rowData: rows(6),
  getRowId: (p) => p.data.id,
  columnDefs: [{ field: 'a' }, { field: 'b', filter: 'number' }],
});

function grid(extra: Partial<GridOptions<Row>> = {}): { el: HTMLElement; api: GridApi<Row> } {
  const el = host();
  const api = createGrid<Row>(el, { ...base(), ...extra });
  return { el, api };
}

/** Grid HTML with generated ids taken out, so two grids can be compared. */
function html(el: HTMLElement): string {
  return el.innerHTML
    .replace(/ (id|for|aria-controls|aria-labelledby|aria-describedby)="[^"]*"/g, ' $1=""')
    .replace(/st-anchor-\d+-c\d+/g, 'st-anchor')
    .replace(/st-grid-\d+/g, 'st-grid-N');
}

/**
 * The HTML a user can see: hidden elements are left out. A toolbar built once stays in the
 * DOM, hidden, when its last control is switched off.
 */
function visibleHtml(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[hidden]')) hidden.remove();
  return html(copy);
}

const tree: Partial<GridOptions<Row>> = { treeData: true, getDataPath: (d) => d.path };

/** A value and the context it needs to show, for every 'render' option. */
const RENDER_SAMPLES: Record<string, { value: unknown; context?: Partial<GridOptions<Row>> }> = {
  getRowHeight: { value: () => 50 },
  getRowHref: { value: (p: { data: Row }) => `/rows/${p.data.id}` },
  allowedUrlSchemes: {
    value: ['myapp'],
    context: { getRowHref: (p: { data: Row }) => `myapp://rows/${p.data.id}` },
  },
  globalSearch: { value: true },
  columnChooser: { value: true },
  csvExport: { value: true },
  excelExport: { value: true },
  virtualization: { value: false },
  detailRowHeight: { value: 99, context: { masterDetail: true } },
  detailCellRenderer: { value: () => 'detail', context: { masterDetail: true } },
  isRowMaster: { value: (d: Row) => d.b % 2 === 0, context: { masterDetail: true } },
  expandOnRowClick: { value: true, context: { masterDetail: true } },
  noRowsMessage: { value: 'Nothing here', context: { rowData: [] } },
  noMatchingRowsMessage: { value: 'No match', context: { quickFilterText: 'zzz' } },
  paginationPageSizeSelector: { value: [2, 4], context: { pagination: true } },
  treeShowChildCount: { value: true, context: tree },
  treeIndentPx: { value: 40, context: tree },
  treeExpandAllControl: { value: 'toolbar', context: tree },
  treeToggleLabel: { value: () => 'X', context: tree },
  localeText: { value: { searchPlaceholder: 'Zoek…' }, context: { globalSearch: true } },
  find: { value: true },
  rowGroupPanelShow: { value: 'always' },
  pivotPanelShow: { value: 'always' },
  filterPanel: { value: true },
  layoutToggle: { value: ['table', 'gallery'] },
  // The drag grips are disabled while a sort decides the order, so they must re-render
  rowDragManaged: {
    value: true,
    context: {
      columnDefs: [{ field: 'a', rowDrag: true }, { field: 'b' }],
      initialSortModel: [{ colId: 'b', sort: 'desc' }],
    },
  },
  loadingSkeleton: { value: false, context: { loading: true, rowData: [] } },
};

/** Whether an element matching `selector` shows (it has no hidden ancestor). */
function shows(el: HTMLElement, selector: string): boolean {
  return [...el.querySelectorAll(selector)].some((match) => !match.closest('[hidden]'));
}

/** Options whose labels are built once; only their presence is compared. */
const PRESENCE_ONLY: Record<string, string> = {
  filterPanel: '.st-filter-panel',
  layoutToggle: '[aria-label="Layout"]',
};

const renderKeys = Object.entries(OPTION_EFFECT ?? {})
  .filter(([, effect]) => effect === 'render')
  .map(([key]) => key);

describe('OPTION_EFFECT', () => {
  it('classifies filterPanel and layoutToggle as render options', () => {
    expect(OPTION_EFFECT?.filterPanel).toBe('render');
    expect(OPTION_EFFECT?.layoutToggle).toBe('render');
  });

  it('classifies treeToggleLabel as a render option (the toggle names are built while rendering)', () => {
    expect(OPTION_EFFECT?.treeToggleLabel).toBe('render');
  });

  it('classifies rowDragManaged and loadingSkeleton as render options (read while rendering)', () => {
    expect(OPTION_EFFECT?.rowDragManaged).toBe('render');
    expect(OPTION_EFFECT?.loadingSkeleton).toBe('render');
  });

  it('has a test sample for every render option', () => {
    expect(renderKeys.length).toBeGreaterThan(0);
    for (const key of renderKeys) expect(Object.keys(RENDER_SAMPLES)).toContain(key);
  });
});

describe('render options applied through updateOptions', () => {
  for (const [key, sample] of Object.entries(RENDER_SAMPLES)) {
    it(`${key}: created with it matches created without, then updated to it`, async () => {
      const created = grid({ ...sample.context, [key]: sample.value });
      const updated = grid({ ...sample.context });
      await settle();
      updated.api.updateOptions({ [key]: sample.value } as Partial<GridOptions<Row>>);
      await settle();
      const selector = PRESENCE_ONLY[key];
      if (selector) {
        expect(shows(created.el, selector)).toBe(true);
        expect(shows(updated.el, selector)).toBe(true);
      } else {
        expect(html(updated.el)).toBe(html(created.el));
      }
    });

    it(`${key}: created with it, then set to undefined, matches created without`, async () => {
      const without = grid({ ...sample.context });
      const unset = grid({ ...sample.context, [key]: sample.value });
      await settle();
      unset.api.updateOptions({ [key]: undefined } as Partial<GridOptions<Row>>);
      await settle();
      const selector = PRESENCE_ONLY[key];
      if (selector) {
        expect(shows(without.el, selector)).toBe(false);
        expect(shows(unset.el, selector)).toBe(false);
      } else {
        expect(visibleHtml(unset.el)).toBe(visibleHtml(without.el));
      }
    });
  }

  it('filterPanel and layoutToggle: add and remove their toolbar controls next to others', async () => {
    const { el, api } = grid({ globalSearch: true });
    await settle();
    expect(shows(el, '.st-search-input')).toBe(true);
    expect(shows(el, '.st-filter-panel-btn')).toBe(false);
    expect(shows(el, '.st-layout-toggle button')).toBe(false);
    api.updateOptions({ filterPanel: true, layoutToggle: ['table', 'gallery'] });
    await settle();
    expect(shows(el, '.st-filter-panel-btn')).toBe(true);
    expect(shows(el, '.st-layout-toggle button')).toBe(true);
    expect(shows(el, '.st-filter-panel')).toBe(true);
    api.updateOptions({ filterPanel: undefined, layoutToggle: undefined });
    await settle();
    expect(shows(el, '.st-search-input')).toBe(true);
    expect(shows(el, '.st-filter-panel-btn')).toBe(false);
    expect(shows(el, '.st-layout-toggle button')).toBe(false);
    expect(el.querySelector('.st-filter-panel')).toBeNull();
  });

  it('filterPanel and layoutToggle: an equal config passed again keeps the toolbar', async () => {
    const { el, api } = grid({
      globalSearch: true,
      filterPanel: { columns: ['a'] },
      layoutToggle: ['table', 'gallery'],
    });
    await settle();
    const input = el.querySelector('.st-search-input');
    expect(input).not.toBeNull();
    api.updateOptions({ filterPanel: { columns: ['a'] }, layoutToggle: ['table', 'gallery'] });
    await settle();
    expect(el.querySelector('.st-search-input')).toBe(input);
  });

  it('filterPanel: moves the panel and opens it when its config changes', async () => {
    const { el, api } = grid({ filterPanel: { open: false } });
    await settle();
    const panel = () => el.querySelector<HTMLElement>('.st-filter-panel');
    expect(panel()?.hidden).toBe(true);
    api.updateOptions({ filterPanel: { open: true, position: 'right' } });
    await settle();
    expect(panel()?.classList.contains('st-filter-panel-right')).toBe(true);
    // Placed after the grid surface, on the right
    const main = panel()?.parentElement;
    expect(main?.lastElementChild).toBe(panel());
  });
});

function displayed(api: GridApi<Row>): number {
  return api.getDisplayedRows().length;
}

describe('updateOptions({ key: undefined }) resets the option to its default', () => {
  it('rowSelection: removes the selection column', async () => {
    const { el, api } = grid({ rowSelection: 'multiple' });
    await settle();
    expect(api.getColumns().some((c) => c.colId === SELECTION_COL_ID)).toBe(true);
    api.updateOptions({ rowSelection: undefined });
    await settle();
    expect(api.getColumns().some((c) => c.colId === SELECTION_COL_ID)).toBe(false);
    expect(el.querySelectorAll('input[type="checkbox"]').length).toBe(0);
  });

  it('rowSelection: false turns selection off and is a valid type', async () => {
    const { api } = grid({ rowSelection: 'multiple' });
    await settle();
    // Type-level check: this line must compile (tsc), not only run
    const off: Partial<GridOptions<Row>> = { rowSelection: false };
    api.updateOptions(off);
    await settle();
    expect(api.getColumns().some((c) => c.colId === SELECTION_COL_ID)).toBe(false);
    const created = grid({ rowSelection: false });
    expect(created.api.getColumns().some((c) => c.colId === SELECTION_COL_ID)).toBe(false);
  });

  it('masterDetail: removes the detail column', async () => {
    const { api } = grid({ masterDetail: true });
    await settle();
    expect(api.getColumns().some((c) => c.colId === DETAIL_COL_ID)).toBe(true);
    api.updateOptions({ masterDetail: undefined });
    await settle();
    expect(api.getColumns().some((c) => c.colId === DETAIL_COL_ID)).toBe(false);
  });

  it('pagination: turns paging off, and a later page size change keeps it off', async () => {
    const { api } = grid({ rowData: rows(30), pagination: true, paginationPageSize: 10 });
    await settle();
    expect(displayed(api)).toBe(10);
    api.updateOptions({ pagination: undefined });
    await settle();
    expect(displayed(api)).toBe(30);
    expect(api.getState().pagination).toBeUndefined();
    api.updateOptions({ paginationPageSize: 5 });
    await settle();
    expect(displayed(api)).toBe(30);
    expect(api.getState().pagination).toBeUndefined();
  });

  it('paginationPageSize: goes back to 25 rows a page', async () => {
    const { api } = grid({ rowData: rows(30), pagination: true, paginationPageSize: 10 });
    await settle();
    api.updateOptions({ paginationPageSize: undefined });
    await settle();
    expect(displayed(api)).toBe(25);
    expect(api.getState().pagination?.pageSize).toBe(25);
  });

  it('pinnedTopRowData and pinnedBottomRowData: remove the pinned rows', async () => {
    const pin: Row = { id: 'p', path: ['p'], a: 'PINNED', b: -1 };
    const { el, api } = grid({ pinnedTopRowData: [pin], pinnedBottomRowData: [pin] });
    await settle();
    expect(el.querySelector('.st-pinned-top-root')?.textContent).toContain('PINNED');
    expect(el.querySelector('.st-pinned-bottom-root')?.textContent).toContain('PINNED');
    api.updateOptions({ pinnedTopRowData: undefined, pinnedBottomRowData: undefined });
    await settle();
    expect(el.querySelector('.st-pinned-top-root')?.textContent ?? '').not.toContain('PINNED');
    expect(el.querySelector('.st-pinned-bottom-root')?.textContent ?? '').not.toContain('PINNED');
  });

  it('theme, density and loading: go back to auto, default and not loading', async () => {
    const { el, api } = grid({ theme: 'dark', density: 'compact', loading: true });
    await settle();
    const root = el.querySelector<HTMLElement>('[data-st-theme]');
    expect(root?.dataset.stTheme).toBe('dark');
    expect(root?.dataset.stDensity).toBe('compact');
    const themes: string[] = [];
    api.on('themeChanged', (e) => themes.push(e.theme));
    api.updateOptions({ theme: undefined, density: undefined, loading: undefined });
    await settle();
    expect(api.getTheme()).toBe('auto');
    expect(themes).toEqual(['auto']);
    expect(el.querySelector('[data-st-theme]')).toBeNull();
    expect(el.querySelector('[data-st-density]')).toBeNull();
    expect(el.querySelector<HTMLElement>('.st-loading-bar')?.hidden).toBe(true);
  });

  it('quickFilterText: shows all rows again', async () => {
    const { api } = grid({ quickFilterText: 'a1' });
    await settle();
    expect(displayed(api)).toBe(1);
    api.updateOptions({ quickFilterText: undefined });
    await settle();
    expect(displayed(api)).toBe(6);
  });

  it('rowModelType: goes back to client-side rows', async () => {
    const ds: ServerSideDatasource<Row> = {
      getRows: vi.fn(async () => ({ rows: rows(2), totalRows: 2 })),
    };
    const { api } = grid({ rowModelType: 'serverSide', serverSideDatasource: ds });
    await settle();
    expect(displayed(api)).toBe(2);
    api.updateOptions({ rowModelType: undefined });
    await settle();
    expect(displayed(api)).toBe(6);
  });

  it('serverSideDatasource: stops fetching from the old datasource', async () => {
    const ds: ServerSideDatasource<Row> = {
      getRows: vi.fn(async () => ({ rows: rows(2), totalRows: 2 })),
    };
    const { api } = grid({ rowModelType: 'serverSide', serverSideDatasource: ds });
    await settle();
    const calls = vi.mocked(ds.getRows).mock.calls.length;
    api.updateOptions({ serverSideDatasource: undefined });
    await settle();
    api.refreshServerSide();
    await settle();
    expect(vi.mocked(ds.getRows).mock.calls.length).toBe(calls);
  });
});

describe('updateOptions({ key: undefined }) for an option that was never set', () => {
  it('changes nothing for theme and density', async () => {
    const { el, api } = grid();
    await settle();
    const themes: string[] = [];
    api.on('themeChanged', (e) => themes.push(e.theme));
    const before = html(el);
    api.updateOptions({ theme: undefined, density: undefined });
    await settle();
    expect(themes).toEqual([]);
    expect(html(el)).toBe(before);
  });

  it('keeps search text typed by the user', async () => {
    const { api } = grid();
    await settle();
    api.setQuickFilter('a1');
    await settle();
    api.updateOptions({ quickFilterText: undefined });
    await settle();
    expect(displayed(api)).toBe(1);
  });

  it('keeps the loading state of a server fetch in flight', async () => {
    const ds: ServerSideDatasource<Row> = { getRows: () => new Promise(() => {}) };
    const { el, api } = grid({ rowModelType: 'serverSide', serverSideDatasource: ds });
    await settle();
    const before = html(el);
    api.updateOptions({ loading: undefined });
    await settle();
    expect(html(el)).toBe(before);
  });

  it('keeps a page size the user picked', async () => {
    const { api } = grid({ rowData: rows(30), pagination: true });
    await settle();
    api.setPageSize(10);
    await settle();
    const before = api.getState().pagination?.pageSize;
    api.updateOptions({ paginationPageSize: undefined });
    await settle();
    expect(api.getState().pagination?.pageSize).toBe(before);
  });
});

describe('updateOptions', () => {
  it('re-renders the toolbar when toolbar options change after creation', () => {
    const el = host();
    const api = createGrid(el, { columnDefs: [{ field: 'n' }], rowData: [{ n: 'a' }] });
    const toolbar = el.querySelector('.st-toolbar') as HTMLElement;
    expect(toolbar.hidden).toBe(true);
    api.updateOptions({ globalSearch: true });
    expect(toolbar.hidden).toBe(false);
    const searchBox = () => toolbar.querySelector('.st-search-box') as HTMLElement;
    expect(searchBox().hidden).toBe(false);
    api.updateOptions({ globalSearch: false, columnChooser: true });
    expect(toolbar.hidden).toBe(false);
    expect(searchBox().hidden).toBe(true);
    expect((toolbar.querySelector('.st-column-chooser-btn') as HTMLElement).hidden).toBe(false);
    api.destroy();
  });

  it('re-reads getRowId when it changes', () => {
    const api = createGrid<{ id: number }>(host(), {
      columnDefs: [{ field: 'id' }],
      rowData: [{ id: 7 }],
    });
    api.updateOptions({ getRowId: ({ data }) => `r${data.id}` });
    expect(api.getRowNode('r7')?.data).toEqual({ id: 7 });
    api.destroy();
  });
});
