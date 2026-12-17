import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridModule } from '../src/core/grid-module.js';
import {
  fillMissingFeatures,
  MODULE_METHODS,
  MODULE_OPTION_VALUES,
  MODULE_OPTIONS,
  missingOptionModule,
  missingOptionValueModule,
  NEUTRAL_RESULTS,
} from '../src/core/missing-features.js';
import { resetOptionWarnings } from '../src/core/validate-options.js';
import { createGrid } from '../src/index.js';
import { ALL_MODULES } from '../src/internal.js';
import {
  type ContextMenuBuiltInItem,
  type ContextMenuItemDef,
  type CursorDatasource,
  type CursorGetRowsRequest,
  cardLayoutModule,
  cellEditingModule,
  cellSelectionModule,
  columnMenuModule,
  contextMenuModule,
  createGridCore,
  excelExportModule,
  type FindChangedEvent,
  fillHandleModule,
  filterPanelModule,
  filterPopoverModule,
  findModule,
  floatingFiltersModule,
  type GridApi,
  type GridOptions,
  groupBarModule,
  inferColumnsModule,
  masterDetailModule,
  paginationModule,
  pivotModule,
  type RowDetailToggledEvent,
  type RowDragEndEvent,
  rowDragModule,
  type ServerSideDatasource,
  type ServerSideGetRowsRequest,
  serverSideModule,
} from '../src/modular.js';

/**
 * C77: `@stramien/core/modular`. createGridCore makes a grid that runs only the feature modules
 * it is given. This file starts with the minimal grid (no modules) and the machinery for absent
 * modules: stubs for their api methods and warnings for their options. Each step that moves a
 * feature into a module adds three checks here: the module works alone, its stubs warn once and
 * return the neutral value when it is absent, and its options warn when it is absent.
 *
 * Not mountGrid (helpers.ts): that mounts through createGrid, which runs every module.
 */

interface Row {
  id: number;
  name: string;
  score: number;
}

const mounted: { api: GridApi<Row>; el: HTMLElement }[] = [];

afterEach(() => {
  for (const { api, el } of mounted.splice(0).reverse()) {
    api.destroy();
    el.remove();
  }
  vi.restoreAllMocks();
});

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

function mount(
  options: Partial<GridOptions<Row>> = {},
  modules?: readonly GridModule<Row>[],
): { api: GridApi<Row>; el: HTMLDivElement } {
  const el = host();
  const gridOptions: GridOptions<Row> = {
    columnDefs: [
      { field: 'name', filter: 'text' },
      { field: 'score', filter: 'number' },
    ],
    rowData: [
      { id: 1, name: 'Grace', score: 30 },
      { id: 2, name: 'Ada', score: 10 },
      { id: 3, name: 'Linus', score: 20 },
    ],
    getRowId: ({ data }) => String(data.id),
    ...options,
  };
  const api =
    modules === undefined
      ? createGridCore<Row>(el, gridOptions)
      : createGridCore<Row>(el, gridOptions, modules);
  mounted.push({ api, el });
  return { api, el };
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;
const sortBtn = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-header-sort-btn')!;
const displayedNames = (api: GridApi<Row>) => api.getDisplayedRows().map((node) => node.data.name);
const renderedRowIds = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.st-body-center-inner [data-st-row-id]')].map(
    (row) => row.dataset.stRowId,
  );

describe('createGridCore with no modules', () => {
  it('renders the header and the rows', () => {
    const { api, el } = mount();
    expect(el.querySelector('.st-grid')).not.toBeNull();
    expect(headerCell(el, 'name')).not.toBeNull();
    expect(headerCell(el, 'score')).not.toBeNull();
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);
    expect(el.querySelector('.st-body-center-inner [data-st-row-id="2"]')?.textContent).toContain(
      'Ada',
    );
    expect(api.getTotalRowCount()).toBe(3);
  });

  it('takes no modules argument and an empty list alike', () => {
    const implicit = mount();
    const explicit = mount({}, []);
    expect(Object.keys(explicit.api).sort()).toEqual(Object.keys(implicit.api).sort());
    expect(renderedRowIds(explicit.el)).toEqual(renderedRowIds(implicit.el));
  });

  it('takes a module list typed GridModule[], shared by grids of any row type', () => {
    // The type check of the tests fails if GridModule without a row type fits no typed grid
    const shared: GridModule[] = [filterPopoverModule, columnMenuModule];
    const { api } = mount({}, shared);
    const otherEl = host();
    const other = createGridCore<{ code: string }>(otherEl, { rowData: [{ code: 'a' }] }, shared);
    mounted.push({ api: other as unknown as GridApi<Row>, el: otherEl });
    expect(api.getDisplayedRows()).toHaveLength(3);
    expect(other.getDisplayedRows()).toHaveLength(1);
  });

  it('has every api method the full grid has', () => {
    const { api } = mount();
    const el = host();
    const full = createGrid<Row>(el, { columnDefs: [{ field: 'name' }], rowData: [] });
    try {
      expect(Object.keys(api).sort()).toEqual(Object.keys(full).sort());
    } finally {
      full.destroy();
      el.remove();
    }
  });

  it('sorts by a header click', () => {
    const { api, el } = mount();
    sortBtn(el, 'name').click();
    expect(headerCell(el, 'name').getAttribute('aria-sort')).toBe('ascending');
    expect(api.getSortModel()).toEqual([{ colId: 'name', sort: 'asc' }]);
    expect(displayedNames(api)).toEqual(['Ada', 'Grace', 'Linus']);
    expect(renderedRowIds(el)).toEqual(['2', '1', '3']);
    sortBtn(el, 'name').click();
    expect(displayedNames(api)).toEqual(['Linus', 'Grace', 'Ada']);
  });

  it('filters through the api', () => {
    const { api, el } = mount();
    api.setFilterModel({ score: { filterType: 'number', operator: 'greaterThan', value: 15 } });
    expect(api.getFilteredRowCount()).toBe(2);
    expect(displayedNames(api)).toEqual(['Grace', 'Linus']);
    expect(renderedRowIds(el)).toEqual(['1', '3']);
    api.setQuickFilter('lin');
    expect(displayedNames(api)).toEqual(['Linus']);
    api.clearAllFilters();
    api.setQuickFilter('');
    expect(api.getFilteredRowCount()).toBe(3);
  });

  it('scrolls through virtualized rows', () => {
    const rowData = Array.from({ length: 5_000 }, (_, i) => ({
      id: i,
      name: `User ${i}`,
      score: i,
    }));
    const { api, el } = mount({
      rowData,
      rowHeight: 40,
      virtualization: { enabled: true, overscan: 4, threshold: 50 },
    });
    const viewport = el.querySelector<HTMLDivElement>('.st-body-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    api.refreshCells();
    const before = renderedRowIds(el);
    expect(before).toContain('0');
    expect(before.length).toBeLessThan(50);

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    viewport.scrollTop = 40 * 2_000;
    viewport.dispatchEvent(new Event('scroll'));

    const after = renderedRowIds(el);
    expect(after).not.toContain('0');
    expect(after).toContain('2000');
    expect(after.length).toBeLessThan(50);
    expect(api.getScrollPosition().top).toBe(40 * 2_000);
  });
});

/**
 * Adds entries to the grid's own tables for one test, so the machinery runs through a real grid
 * before any feature has moved into a module. Restored after the test.
 */
function withTableEntries(
  entries: {
    methods?: Record<string, string>;
    results?: Record<string, () => unknown>;
    options?: Record<string, string>;
  },
  run: () => void,
): void {
  const tables: [Record<string, unknown>, Record<string, unknown> | undefined][] = [
    [MODULE_METHODS as Record<string, unknown>, entries.methods],
    [NEUTRAL_RESULTS as Record<string, unknown>, entries.results],
    [MODULE_OPTIONS as Record<string, unknown>, entries.options],
  ];
  for (const [table, added] of tables) Object.assign(table, added);
  try {
    run();
  } finally {
    for (const [table, added] of tables) {
      for (const key of Object.keys(added ?? {})) delete table[key];
    }
  }
}

/** A module that does nothing, with the given id. */
const fakeModule = (id: string): GridModule<Row> => ({ id });

type WithFake = GridApi<Row> & {
  fakeList?: () => unknown;
  fakeAction?: () => unknown;
};

describe('api methods of absent modules', () => {
  it('a stub warns once and returns the neutral value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries(
      {
        methods: { fakeList: 'fakeModule', fakeAction: 'fakeModule' },
        results: { fakeList: () => [] },
      },
      () => {
        const api = mount().api as WithFake;
        expect(api.fakeList?.()).toEqual([]);
        expect(api.fakeList?.()).toEqual([]);
        expect(api.fakeAction?.()).toBeUndefined();
        const messages = warn.mock.calls.map((call) => String(call[0]));
        expect(messages.filter((m) => m.includes('api.fakeList()'))).toHaveLength(1);
        expect(messages.filter((m) => m.includes('api.fakeAction()'))).toHaveLength(1);
        expect(messages.find((m) => m.includes('api.fakeList()'))).toContain('"fakeModule"');
      },
    );
  });

  it('a stub warns once per grid', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries({ methods: { fakeAction: 'fakeModule' } }, () => {
      (mount().api as WithFake).fakeAction?.();
      (mount().api as WithFake).fakeAction?.();
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(messages.filter((m) => m.includes('api.fakeAction()'))).toHaveLength(2);
    });
  });

  it('no stub fills a method whose module is present', () => {
    withTableEntries({ methods: { fakeAction: 'fakeModule' } }, () => {
      const api = mount({}, [fakeModule('fakeModule')]).api as WithFake;
      expect(api.fakeAction).toBeUndefined();
    });
  });

  it('no stub replaces a method the grid has', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries({ methods: { getTotalRowCount: 'fakeModule' } }, () => {
      const { api } = mount();
      expect(api.getTotalRowCount()).toBe(3);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it('a stub is guarded like every other method after destroy()', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries(
      { methods: { fakeAction: 'fakeModule' }, results: { fakeAction: () => false } },
      () => {
        const { api, el } = mount();
        mounted.splice(0);
        api.destroy();
        el.remove();
        expect((api as WithFake).fakeAction?.()).toBeUndefined();
        const messages = warn.mock.calls.map((call) => String(call[0]));
        expect(messages).toHaveLength(1);
        expect(messages[0]).toContain('api.fakeAction() was called after the grid was destroyed');
      },
    );
  });

  it('fillMissingFeatures takes its own tables', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api: Record<string, unknown> = { kept: () => 'kept' };
    fillMissingFeatures(
      api,
      (id) => id === 'present',
      { kept: 'absent', fromAbsent: 'absent', fromPresent: 'present' },
      { fromAbsent: () => null },
    );
    expect((api.kept as () => unknown)()).toBe('kept');
    expect((api.fromAbsent as () => unknown)()).toBeNull();
    expect(api.fromPresent).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('options of absent modules', () => {
  beforeEach(() => resetOptionWarnings());

  const optionWarnings = (warn: ReturnType<typeof vi.spyOn>) =>
    warn.mock.calls.map((call) => String(call[0])).filter((m) => m.includes('needs the'));

  it('setting one warns, naming the module', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries({ options: { rowNumbers: 'fakeModule' } }, () => {
      mount({ rowNumbers: true });
      expect(optionWarnings(warn)).toEqual([
        '[stramien] Grid option "rowNumbers" needs the "fakeModule" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
      ]);
    });
  });

  it('undefined and false do not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries({ options: { rowNumbers: 'fakeModule' } }, () => {
      mount({ rowNumbers: false });
      mount({ rowNumbers: undefined });
      expect(optionWarnings(warn)).toEqual([]);
    });
  });

  it('does not warn when the module is present', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries({ options: { rowNumbers: 'fakeModule' } }, () => {
      mount({ rowNumbers: true }, [fakeModule('fakeModule')]);
      expect(optionWarnings(warn)).toEqual([]);
    });
  });

  it('updateOptions warns too', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    withTableEntries({ options: { rowNumbers: 'fakeModule' } }, () => {
      const { api } = mount();
      expect(optionWarnings(warn)).toEqual([]);
      api.updateOptions({ rowNumbers: true });
      expect(optionWarnings(warn)).toHaveLength(1);
    });
  });

  it('missingOptionModule takes its own table', () => {
    const table = { a: 'absent', b: 'present' };
    const has = (id: string) => id === 'present';
    expect(missingOptionModule('a', has, table)).toBe('absent');
    expect(missingOptionModule('b', has, table)).toBeUndefined();
    expect(missingOptionModule('toString', has, table)).toBeUndefined();
  });

  it('missingOptionValueModule takes its own table', () => {
    const table = { mode: { far: 'absent', near: 'present' } };
    const has = (id: string) => id === 'present';
    expect(missingOptionValueModule('mode', 'far', has, table)).toBe('absent');
    expect(missingOptionValueModule('mode', 'near', has, table)).toBeUndefined();
    expect(missingOptionValueModule('mode', 'other', has, table)).toBeUndefined();
    expect(missingOptionValueModule('mode', 'toString', has, table)).toBeUndefined();
    expect(missingOptionValueModule('other', 'far', has, table)).toBeUndefined();
  });
});

describe('the absent-module tables agree with the modules', () => {
  const moduleIds = new Set(ALL_MODULES.map((module) => module.id));

  it('every module-owned method names a module createGrid runs', () => {
    for (const [method, id] of Object.entries(MODULE_METHODS as Record<string, string>)) {
      expect(moduleIds.has(id), `${method}: ${id}`).toBe(true);
    }
  });

  it('only module-owned methods have a neutral result', () => {
    for (const method of Object.keys(NEUTRAL_RESULTS)) {
      expect(Object.hasOwn(MODULE_METHODS, method), method).toBe(true);
    }
  });

  it("MODULE_OPTIONS is exactly the modules' own optionKeys", () => {
    const fromModules: Record<string, string> = {};
    for (const module of ALL_MODULES) {
      for (const key of module.optionKeys ?? []) fromModules[key] = module.id;
    }
    expect(MODULE_OPTIONS).toEqual(fromModules);
  });

  it('every module-owned option value names a module createGrid runs', () => {
    for (const [key, values] of Object.entries(MODULE_OPTION_VALUES)) {
      for (const [value, id] of Object.entries(values ?? {})) {
        expect(moduleIds.has(id), `${key}: ${value}: ${id}`).toBe(true);
      }
    }
  });
});

// T04: Excel export is the first opt-in module.
describe('excelExport module', () => {
  beforeEach(() => resetOptionWarnings());

  const excelBtn = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('.st-toolbar .st-export-excel-btn');
  const rightClickCell = (el: HTMLElement) =>
    el
      .querySelector<HTMLElement>('.st-cell[data-st-col-id="name"]')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  const menuLabels = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.st-context-menu .st-menu-item')].map(
      (item) => item.textContent,
    );
  /** Options that open the context menu and record the default items it was given. */
  const recordingMenu = (seen: ContextMenuBuiltInItem[][], items?: ContextMenuItemDef<Row>[]) =>
    ({
      contextMenu: true,
      getContextMenuItems: ({ defaultItems }) => {
        seen.push(defaultItems as ContextMenuBuiltInItem[]);
        return items ?? defaultItems;
      },
    }) satisfies Partial<GridOptions<Row>>;

  it('works alone: the api builds a workbook, the toolbar and the context menu offer it', () => {
    const seen: ContextMenuBuiltInItem[][] = [];
    // The context menu is a module too (T06b): its item needs both
    const { api, el } = mount({ excelExport: true, ...recordingMenu(seen) }, [
      excelExportModule,
      contextMenuModule,
    ]);
    const blob = api.getDataAsExcel();
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(false);
    expect(excelBtn(el)).not.toBeNull();
    expect(excelBtn(el)!.hidden).toBe(false);
    expect(excelBtn(el)!.textContent).toBe('Export Excel');
    rightClickCell(el);
    expect(seen.at(-1)).toContain('exportExcel');
    expect(menuLabels(el)).toContain('Export All Rows to Excel');
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(excelExportModule);
  });

  it('without it, the api methods warn once and return null', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = mount();
    expect(api.getDataAsExcel()).toBeNull();
    expect(api.getDataAsExcel()).toBeNull();
    await expect(api.exportDataAsExcel()).resolves.toBeNull();
    await expect(api.exportDataAsExcel()).resolves.toBeNull();
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.filter((m) => m.includes('api.getDataAsExcel()'))).toHaveLength(1);
    expect(messages.filter((m) => m.includes('api.exportDataAsExcel()'))).toHaveLength(1);
    expect(messages.find((m) => m.includes('api.exportDataAsExcel()'))).toContain('"excelExport"');
  });

  it('without it, excelExport: true warns once and shows no button', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el, api } = mount({ excelExport: { fileName: 'people' } });
    api.updateOptions({ excelExport: true });
    const optionWarnings = warn.mock.calls
      .map((call) => String(call[0]))
      .filter((m) => m.includes('needs the'));
    expect(optionWarnings).toEqual([
      '[stramien] Grid option "excelExport" needs the "excelExport" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(excelBtn(el)).toBeNull();
    // Excel was the toolbar's only content: the toolbar stays hidden
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
  });

  it('without it, the CSV button shows alone', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el } = mount({ csvExport: true, excelExport: true });
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(false);
    expect(el.querySelector<HTMLElement>('.st-export-csv-btn')!.hidden).toBe(false);
    expect(excelBtn(el)).toBeNull();
  });

  it('without it, the context menu has no Excel item, even when asked for', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen: ContextMenuBuiltInItem[][] = [];
    const { el } = mount({ excelExport: true, ...recordingMenu(seen) }, [contextMenuModule]);
    rightClickCell(el);
    expect(seen.at(-1)).toEqual(['copy', 'copyWithHeaders', 'separator', 'exportCsv']);
    expect(menuLabels(el).join('|')).not.toContain('Excel');

    // An item list of only the Excel item opens no menu at all
    const only: ContextMenuBuiltInItem[][] = [];
    const other = mount({ excelExport: true, ...recordingMenu(only, ['exportExcel']) }, [
      contextMenuModule,
    ]);
    rightClickCell(other.el);
    expect(only).toHaveLength(1);
    expect(other.el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
  });
});

// T05: pivot mode and the group bar are opt-in modules.
const warningsOf = (warn: ReturnType<typeof vi.spyOn>) =>
  warn.mock.calls.map((call) => String(call[0]));
const menuItemLabels = (el: HTMLElement) =>
  [
    ...el.querySelectorAll<HTMLElement>('.st-popover:not(.st-context-menu) .st-menu-item-label'),
  ].map((label) => label.textContent);
const openColumnMenu = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-menu-btn')!.click();

describe('pivot module', () => {
  beforeEach(() => resetOptionWarnings());

  /** Pivoted by name: one generated column per name, summing the score. */
  const pivoted: Partial<GridOptions<Row>> = {
    columnDefs: [
      { field: 'name', pivot: true, enablePivot: true },
      { field: 'score', aggFunc: 'sum' },
    ],
    pivotMode: true,
  };

  it('works alone: pivotMode generates the pivot columns and the api reports them', () => {
    const { api, el } = mount(pivoted, [pivotModule]);
    expect(api.isPivotMode()).toBe(true);
    expect(api.getPivotColumns()).toEqual(['name']);
    const generated = api.getPivotResultColumns().map((col) => col.colId);
    expect(generated.length).toBeGreaterThan(0);
    for (const colId of generated) expect(headerCell(el, colId)).not.toBeNull();
    expect(api.getState().pivot).toEqual({ mode: true, columns: ['name'] });
    api.setPivotMode(false);
    expect(api.getPivotResultColumns()).toEqual([]);
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(pivotModule);
  });

  it('without it, the api methods warn once and return the neutral value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ columnDefs: pivoted.columnDefs });
    expect(api.isPivotMode()).toBe(false);
    expect(api.isPivotMode()).toBe(false);
    expect(api.getPivotColumns()).toEqual([]);
    expect(api.getPivotResultColumns()).toEqual([]);
    expect(api.setPivotMode(true)).toBeUndefined();
    expect(api.setPivotColumns(['name'])).toBeUndefined();
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);
    const messages = warningsOf(warn);
    for (const method of [
      'isPivotMode',
      'getPivotColumns',
      'getPivotResultColumns',
      'setPivotMode',
      'setPivotColumns',
    ]) {
      expect(messages.filter((m) => m.includes(`api.${method}()`))).toHaveLength(1);
    }
    expect(messages.find((m) => m.includes('api.setPivotMode()'))).toContain('"pivot"');
  });

  it('without it, pivotMode warns once and is ignored', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ ...pivoted, pivotRowTotals: 'after' });
    api.updateOptions({ pivotMode: true });
    const optionWarnings = warningsOf(warn).filter((m) => m.includes('needs the'));
    expect(optionWarnings).toEqual([
      '[stramien] Grid option "pivotMode" needs the "pivot" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
      '[stramien] Grid option "pivotRowTotals" needs the "pivot" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    // The data rows show as they are: no pivot rows or generated columns
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);
    expect(headerCell(el, 'name')).not.toBeNull();
    expect(el.querySelector('.st-row-pivot-leaf, .st-row-pivot-subtotal')).toBeNull();
    expect(api.getState().pivot?.mode).toBe(false);
  });

  it('without it, restored pivot state is dropped with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({
      columnDefs: pivoted.columnDefs,
      initialState: { pivot: { mode: true, columns: ['name'] } },
    });
    api.applyState({ pivot: { mode: true, columns: ['name'] } });
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);
    expect(api.getState().pivot?.mode).toBe(false);
    const stateWarnings = warningsOf(warn).filter((m) => m.includes('"pivot" state'));
    expect(stateWarnings).toEqual([
      '[stramien] initialState: the "pivot" state needs the "pivot" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The state is ignored.',
    ]);

    // getState() of such a grid restores without a warning
    const other = mount({ columnDefs: pivoted.columnDefs });
    other.api.applyState(other.api.getState());
    expect(warningsOf(warn).filter((m) => m.includes('"pivot" state'))).toHaveLength(1);
  });

  it('without it, the column menu offers no pivot items', () => {
    const columnDefs = [
      { field: 'name' as const, enablePivot: true, enableRowGroup: true },
      { field: 'score' as const },
    ];
    // The column menu is a module too (T06b)
    const without = mount({ columnDefs }, [columnMenuModule]);
    openColumnMenu(without.el, 'name');
    expect(menuItemLabels(without.el)).toContain('Group by Name');
    expect(menuItemLabels(without.el).join('|')).not.toContain('Pivot');

    const withIt = mount({ columnDefs }, [pivotModule, columnMenuModule]);
    openColumnMenu(withIt.el, 'name');
    expect(menuItemLabels(withIt.el)).toContain('Pivot by Name');
  });
});

describe('groupBar module', () => {
  beforeEach(() => resetOptionWarnings());

  const groupable: Partial<GridOptions<Row>> = {
    columnDefs: [
      { field: 'name', enableRowGroup: true, enablePivot: true },
      { field: 'score', enableValue: true, aggFunc: 'sum' },
    ],
    rowGroupPanelShow: 'always',
  };
  const groupBar = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-group-bar');

  it('works alone: the bar shows right after the toolbar and groups rows', () => {
    const { api, el } = mount(groupable, [groupBarModule]);
    const bar = groupBar(el)!;
    expect(bar).not.toBeNull();
    expect(bar.hidden).toBe(false);
    expect(bar.getAttribute('role')).toBe('group');
    expect(bar.previousElementSibling?.classList.contains('st-toolbar')).toBe(true);
    expect(bar.querySelector('[data-zone="rows"]')).not.toBeNull();
    bar.querySelector<HTMLButtonElement>('.st-group-bar-add')!.click();
    el.querySelector<HTMLButtonElement>('.st-popover .st-menu-item')!.click();
    expect(api.getRowGroupColumns()).toEqual(['name']);
  });

  it('the full grid runs it, at the same place in the shell', () => {
    expect(ALL_MODULES).toContain(groupBarModule);
    const el = host();
    const full = createGrid<Row>(el, { columnDefs: [{ field: 'name' }], rowData: [] });
    try {
      const bar = groupBar(el)!;
      expect(bar.hidden).toBe(true);
      expect(bar.previousElementSibling?.classList.contains('st-toolbar')).toBe(true);
      expect(bar.nextElementSibling?.classList.contains('st-toolbar')).toBe(false);
    } finally {
      full.destroy();
      el.remove();
    }
  });

  it('shows the pivot switch only with the pivot module', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const alone = mount({ ...groupable, pivotPanelShow: 'always' }, [groupBarModule]);
    expect(groupBar(alone.el)!.hidden).toBe(false);
    expect(groupBar(alone.el)!.querySelector('.st-group-bar-switch')).toBeNull();

    const both = mount({ ...groupable, pivotPanelShow: 'always' }, [groupBarModule, pivotModule]);
    const sw = groupBar(both.el)!.querySelector<HTMLButtonElement>('.st-group-bar-switch')!;
    expect(sw).not.toBeNull();
    sw.click();
    expect(both.api.isPivotMode()).toBe(true);
  });

  it('without it, rowGroupPanelShow warns once and no bar is built', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount(groupable, [columnMenuModule]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "rowGroupPanelShow" needs the "groupBar" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(groupBar(el)).toBeNull();
    // Row grouping stays in the core, and so do the column menu's group items
    openColumnMenu(el, 'name');
    expect(menuItemLabels(el)).toContain('Group by Name');
    api.setRowGroupColumns(['name']);
    expect(api.getRowGroupColumns()).toEqual(['name']);
    expect(api.getDisplayedRows().some((node) => node.isGroupRow)).toBe(true);
  });
});

// T06: cell selection and the fill handle are opt-in modules.
const bodyCell = (el: HTMLElement, row: number, colId: string) =>
  el.querySelector<HTMLElement>(
    `.st-body-viewport .st-cell[data-st-row-index="${row}"][data-st-col-id="${colId}"]`,
  )!;
const pressKey = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const statusStrip = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-status-strip');
/** Focuses a body cell and presses Ctrl+C: the text the grid puts on the clipboard. */
function copyFrom(el: HTMLElement, row: number, colId: string): string | null {
  let copied: string | null = null;
  const writeText = vi.fn((text: string) => {
    copied = text;
    return Promise.resolve();
  });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const target = bodyCell(el, row, colId);
  target.focus();
  pressKey(target, { key: 'c', ctrlKey: true });
  return copied;
}

describe('cellSelection module', () => {
  beforeEach(() => resetOptionWarnings());

  it('works alone: the api, the drawn block, the range keys and the summary strip', () => {
    // With the pagination module, whose footer the strip sits above
    const { api, el } = mount({ cellSelection: true }, [cellSelectionModule, paginationModule]);
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'score' });
    expect(api.getCellRange()).toEqual({
      startRowIndex: 0,
      endRowIndex: 1,
      colIds: ['name', 'score'],
    });
    expect(bodyCell(el, 1, 'score').classList.contains('st-cell-range')).toBe(true);
    expect(api.getCellRangeSummary()).toMatchObject({ numberCount: 2, sum: 40 });
    expect(el.querySelector('.st-grid-surface')!.getAttribute('aria-multiselectable')).toBe('true');
    const strip = statusStrip(el)!;
    expect(strip.hidden).toBe(false);
    expect(strip.previousElementSibling?.classList.contains('st-main')).toBe(true);
    expect(strip.nextElementSibling?.classList.contains('st-pagination')).toBe(true);

    // Plain navigation collapses the block, Shift+navigation extends it, Escape clears it
    const first = bodyCell(el, 0, 'name');
    first.focus();
    pressKey(first, { key: 'ArrowRight' });
    expect(api.getCellRange()?.colIds).toEqual(['score']);
    pressKey(document.activeElement!, { key: 'ArrowDown', shiftKey: true });
    expect(api.getCellRange()).toEqual({ startRowIndex: 0, endRowIndex: 1, colIds: ['score'] });
    pressKey(document.activeElement!, { key: 'Escape' });
    expect(api.getCellRange()).toBeNull();
  });

  it('the full grid runs it, with the status strip at the same place in the shell', () => {
    expect(ALL_MODULES).toContain(cellSelectionModule);
    const el = host();
    const full = createGrid<Row>(el, { columnDefs: [{ field: 'name' }], rowData: [] });
    try {
      const strip = statusStrip(el)!;
      expect(strip.hidden).toBe(true);
      expect(strip.previousElementSibling?.classList.contains('st-main')).toBe(true);
      expect(strip.nextElementSibling?.classList.contains('st-pagination')).toBe(true);
    } finally {
      full.destroy();
      el.remove();
    }
  });

  it('without it, the api methods warn once and return the neutral value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const range = { startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'score' };
    const { api } = mount();
    expect(api.getCellRange()).toBeNull();
    expect(api.getCellRange()).toBeNull();
    expect(api.getCellRangeSummary()).toBeNull();
    expect(api.setCellRange(range)).toBeUndefined();
    expect(api.setCellRange(range)).toBeUndefined();
    const messages = warningsOf(warn);
    for (const method of ['getCellRange', 'getCellRangeSummary', 'setCellRange']) {
      expect(messages.filter((m) => m.includes(`api.${method}()`))).toHaveLength(1);
    }
    expect(messages.find((m) => m.includes('api.setCellRange()'))).toContain('"cellSelection"');
  });

  it('without it, cellSelection warns once and is ignored; copy takes the cell or the rows', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({
      cellSelection: true,
      cellSelectionSummary: true,
      rowSelection: 'multiple',
    });
    api.updateOptions({ cellSelection: { handle: { mode: 'fill' } } });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "cellSelection" needs the "cellSelection" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
      '[stramien] Grid option "cellSelectionSummary" needs the "cellSelection" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(statusStrip(el)).toBeNull();
    expect(el.querySelector('.st-fill-handle')).toBeNull();

    // Shift+navigation only moves focus
    const first = bodyCell(el, 0, 'name');
    first.focus();
    pressKey(first, { key: 'ArrowDown', shiftKey: true });
    expect(document.activeElement).toBe(bodyCell(el, 1, 'name'));
    expect(el.querySelector('.st-cell-range')).toBeNull();

    // Copy takes the focused cell, or the selected rows
    expect(copyFrom(el, 1, 'score')).toBe('10');
    api.selectAll();
    expect(copyFrom(el, 0, 'name')).toBe('Grace\t30\nAda\t10\nLinus\t20');
  });

  it('without it, find still skips the cells a span covers', () => {
    // Find is a module too (T08): only cellSelection is left out here
    const { api } = mount(
      {
        columnDefs: [
          { field: 'name', colSpan: ({ data }) => (data.id === 2 ? 2 : 1) },
          { field: 'score' },
        ],
        findSearchValue: '10',
      },
      [findModule],
    );
    // Ada's score (10) is covered by her name's span
    expect(api.findGetTotalMatches()).toBe(0);
    api.updateOptions({ findSearchValue: '20' });
    expect(api.findGetTotalMatches()).toBe(1);
  });
});

describe('fillHandle module', () => {
  beforeEach(() => resetOptionWarnings());

  const fillOptions: Partial<GridOptions<Row>> = {
    cellSelection: { handle: { mode: 'fill' } },
    defaultColDef: { editable: true },
  };
  const scores = (api: GridApi<Row>) => api.getDisplayedRows().map((node) => node.data.score);

  it('works on top of cellSelection: the handle sits on the corner and a drag fills', () => {
    const { api, el } = mount(fillOptions, [cellSelectionModule, fillHandleModule]);
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'score', endColId: 'score' });
    const corner = bodyCell(el, 0, 'score');
    expect(corner.classList.contains('st-fill-handle-cell')).toBe(true);
    const handle = corner.querySelector<HTMLElement>('.st-fill-handle')!;
    handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    bodyCell(el, 2, 'score').dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    bodyCell(el, 2, 'score').dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(scores(api)).toEqual([30, 30, 30]);
    api.undoCellEditing();
    expect(scores(api)).toEqual([30, 10, 20]);
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(fillHandleModule);
  });

  it('is left out without cellSelection', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el } = mount(fillOptions, [fillHandleModule]);
    expect(error).toHaveBeenCalledWith(
      '[stramien] module "fillHandle" requires module "cellSelection", which is not registered; "fillHandle" was left out.',
    );
    expect(el.querySelector('.st-fill-handle')).toBeNull();
  });

  it('without it, cellSelection.handle shows no handle and cell selection still works', () => {
    const { api, el } = mount(fillOptions, [cellSelectionModule]);
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'score', endColId: 'score' });
    expect(api.getCellRange()?.colIds).toEqual(['score']);
    expect(bodyCell(el, 1, 'score').classList.contains('st-cell-range')).toBe(true);
    expect(el.querySelector('.st-fill-handle, .st-fill-handle-cell')).toBeNull();
  });
});

// T06b: the context menu and the column menu are opt-in modules.
const contextMenuEl = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-context-menu');
const contextMenuLabels = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.st-context-menu .st-menu-item')].map(
    (item) => item.firstElementChild?.textContent,
  );
/** Right-clicks a body cell; returns whether the grid took the event (no browser menu). */
const rightClick = (el: HTMLElement, row: number, colId: string) => {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
  bodyCell(el, row, colId).dispatchEvent(event);
  return event.defaultPrevented;
};

describe('contextMenu module', () => {
  beforeEach(() => resetOptionWarnings());

  it('works alone: a right-click or Shift+F10 opens the menu and fires cellContextMenu', () => {
    const onCellContextMenu = vi.fn();
    const { el } = mount({ contextMenu: true, onCellContextMenu }, [contextMenuModule]);
    expect(rightClick(el, 1, 'name')).toBe(true);
    expect(onCellContextMenu).toHaveBeenCalledTimes(1);
    expect(onCellContextMenu.mock.calls[0]![0]).toMatchObject({ data: { name: 'Ada' } });
    expect(contextMenuLabels(el)).toEqual(['Copy', 'Copy With Headers', 'Export All Rows as CSV']);
    // Escape closes it, back on its cell
    pressKey(document.activeElement!, { key: 'Escape' });
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();

    const cell = bodyCell(el, 0, 'score');
    cell.focus();
    const key = new KeyboardEvent('keydown', {
      key: 'F10',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    cell.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(onCellContextMenu).toHaveBeenCalledTimes(2);
    expect(contextMenuLabels(el)).toContain('Copy');
  });

  it('the full grid runs it, with the menu at the same place in the shell', () => {
    expect(ALL_MODULES).toContain(contextMenuModule);
    for (const { api, el } of [
      mount({}, ALL_MODULES as readonly GridModule<Row>[]),
      { api: undefined, el: host() },
    ]) {
      const owned = api ? undefined : createGrid<Row>(el, { columnDefs: [{ field: 'name' }] });
      try {
        const menu = contextMenuEl(el)!;
        expect(menu.classList.contains('st-popover')).toBe(true);
        // In the grid's root element, right after the shared popover
        const popover = menu.previousElementSibling as HTMLElement;
        expect(popover.classList.contains('st-popover')).toBe(true);
        expect(popover.classList.contains('st-context-menu')).toBe(false);
        expect(menu.parentElement!.classList.contains('st-grid')).toBe(true);
      } finally {
        owned?.destroy();
        if (owned) el.remove();
      }
    }
  });

  it('a scroll of the body closes it', () => {
    const { el } = mount({ contextMenu: true }, [contextMenuModule]);
    rightClick(el, 0, 'name');
    expect(contextMenuLabels(el)).toContain('Copy');
    el.querySelector('.st-body-viewport')!.dispatchEvent(new Event('scroll'));
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
  });

  it('with excelExportModule it offers the Excel export; Excel alone shows no menu', () => {
    const both = mount({ contextMenu: true, excelExport: true }, [
      excelExportModule,
      contextMenuModule,
    ]);
    rightClick(both.el, 0, 'name');
    expect(contextMenuLabels(both.el)).toContain('Export All Rows to Excel');

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const alone = mount({ contextMenu: true, excelExport: true }, [excelExportModule]);
    expect(rightClick(alone.el, 0, 'name')).toBe(false);
    expect(contextMenuEl(alone.el)).toBeNull();
  });

  it('without it, the browser menu shows and no cellContextMenu fires', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onCellContextMenu = vi.fn();
    const { el } = mount({ contextMenu: true, onCellContextMenu });
    expect(contextMenuEl(el)).toBeNull();
    expect(rightClick(el, 0, 'name')).toBe(false);
    const cell = bodyCell(el, 0, 'name');
    cell.focus();
    const key = new KeyboardEvent('keydown', {
      key: 'F10',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    cell.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    expect(onCellContextMenu).not.toHaveBeenCalled();
  });

  it('without it, its options warn once and are ignored', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = mount({
      contextMenu: true,
      getContextMenuItems: () => ['copy'],
      onCellContextMenu: () => {},
    });
    api.updateOptions({ contextMenu: false });
    api.updateOptions({ contextMenu: true });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual(
      ['contextMenu', 'getContextMenuItems'].map(
        (key) =>
          `[stramien] Grid option "${key}" needs the "contextMenu" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.`,
      ),
    );
  });

  it('without it, a plugin that adds menu items warns once and is never asked for them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const getContextMenuItems = vi.fn(() => [{ label: 'From plugin', action: () => {} }]);
    const plugin = { id: 'menu-plugin', setup: () => ({ getContextMenuItems }) };
    const quiet = { id: 'quiet-plugin', setup: () => ({}) };
    const { api, el } = mount({ plugins: [plugin, quiet] });
    api.registerPlugin({ ...plugin });
    expect(rightClick(el, 0, 'name')).toBe(false);
    expect(getContextMenuItems).not.toHaveBeenCalled();
    const pluginWarnings = warningsOf(warn).filter((m) => m.includes('plugin "'));
    expect(pluginWarnings).toEqual([
      '[stramien] plugin "menu-plugin": getContextMenuItems needs the "contextMenu" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). Its items are not shown.',
    ]);

    // With the module the plugin's items show, without a warning
    warn.mockClear();
    const withIt = mount({ plugins: [plugin] }, [contextMenuModule]);
    expect(rightClick(withIt.el, 0, 'name')).toBe(true);
    expect(contextMenuLabels(withIt.el)).toContain('From plugin');
    expect(warningsOf(warn).filter((m) => m.includes('plugin "'))).toEqual([]);
  });
});

describe('columnMenu module', () => {
  beforeEach(() => resetOptionWarnings());

  const menuBtn = (el: HTMLElement, colId: string) =>
    headerCell(el, colId).querySelector<HTMLButtonElement>('.st-menu-btn');
  const chooserBtn = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('.st-toolbar .st-column-chooser-btn');

  it('works alone: the menu button, its menu with the summary, Alt+ArrowDown, the chooser', () => {
    const { el } = mount({ columnChooser: true, csvExport: true }, [columnMenuModule]);
    const btn = menuBtn(el, 'score')!;
    expect(btn.getAttribute('aria-label')).toBe('Column actions for Score');
    btn.click();
    expect(menuItemLabels(el)).toContain('Hide Column');
    expect(el.querySelector('.st-popover .st-column-insights')).not.toBeNull();

    // Alt+ArrowDown on a header cell opens it too
    const cell = headerCell(el, 'name');
    cell.focus();
    pressKey(cell, { key: 'ArrowDown', altKey: true });
    expect(el.querySelector('.st-popover')!.getAttribute('aria-label')).toBe(
      'Column actions for Name',
    );

    // The chooser button sits after the plugin items and before the export buttons
    const chooser = chooserBtn(el)!;
    expect(chooser.hidden).toBe(false);
    expect(chooser.previousElementSibling?.classList.contains('st-plugin-toolbar-items')).toBe(
      true,
    );
    expect(chooser.nextElementSibling?.classList.contains('st-export-csv-btn')).toBe(true);
    chooser.click();
    expect(el.querySelectorAll('.st-popover .st-set-option')).toHaveLength(2);
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(columnMenuModule);
  });

  it('leaves the group items to the group bar, whichever module comes first', () => {
    const groupable: Partial<GridOptions<Row>> = {
      columnDefs: [{ field: 'name', enableRowGroup: true }, { field: 'score' }],
      rowGroupPanelShow: 'always',
    };
    for (const modules of [
      [columnMenuModule, groupBarModule],
      [groupBarModule, columnMenuModule],
    ]) {
      const { api, el } = mount(groupable, modules);
      api.setRowGroupColumns(['name']);
      openColumnMenu(el, 'score');
      expect(menuItemLabels(el).join('|')).not.toContain('Ungroup');
    }
    // Without the bar, every menu offers it
    const { api, el } = mount({ columnDefs: groupable.columnDefs }, [columnMenuModule]);
    api.setRowGroupColumns(['name']);
    openColumnMenu(el, 'score');
    expect(menuItemLabels(el)).toContain('Ungroup Name');
  });

  it('without it, header cells have no menu button and Alt+ArrowDown opens nothing', () => {
    const { el } = mount();
    expect(el.querySelector('.st-menu-btn')).toBeNull();
    const cell = headerCell(el, 'name');
    cell.focus();
    const key = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    cell.dispatchEvent(key);
    // Still never a move into the body
    expect(key.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cell);
    expect(el.querySelector('.st-popover .st-menu-item')).toBeNull();
  });

  it('without it, columnChooser and columnMenuInsights warn once; no chooser button', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ columnChooser: true, columnMenuInsights: true });
    api.updateOptions({ columnChooser: true });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual(
      ['columnChooser', 'columnMenuInsights'].map(
        (key) =>
          `[stramien] Grid option "${key}" needs the "columnMenu" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.`,
      ),
    );
    expect(chooserBtn(el)).toBeNull();
    // The chooser was the toolbar's only content: the toolbar stays hidden
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
    // The column summary stays in the core's api
    expect(api.getColumnInsights('score')).toMatchObject({ rowCount: 3 });
  });
});

// T07: cards and the gallery are an opt-in module.
describe('cardLayout module', () => {
  beforeEach(() => resetOptionWarnings());

  const gridRoot = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-grid')!;
  const layoutButtons = (el: HTMLElement) => [
    ...el.querySelectorAll<HTMLButtonElement>('.st-toolbar .st-layout-toggle .st-layout-btn'),
  ];
  const focusedRow = () =>
    (document.activeElement as HTMLElement).closest<HTMLElement>('.st-row')?.dataset.stRowIndex;

  it('works alone: the gallery, its sort bar and keys, the layout toggle and the api', () => {
    const { api, el } = mount({ layout: 'gallery', layoutToggle: true }, [cardLayoutModule]);
    const root = gridRoot(el);
    expect(root.classList.contains('st-card-layout')).toBe(true);
    expect(root.classList.contains('st-card-gallery')).toBe(true);
    expect(api.getLayout()).toBe('gallery');
    // The "Sort by" bar stands in for the hidden header, right above the body
    const bar = el.querySelector<HTMLElement>('.st-card-sortbar')!;
    expect(bar.nextElementSibling?.classList.contains('st-body-viewport')).toBe(true);

    // The gallery's arrow keys move between cards, not columns
    const cell = bodyCell(el, 0, 'name');
    cell.focus();
    pressKey(cell, { key: 'ArrowRight' });
    expect(focusedRow()).toBe('1');

    // The toggle sits after the Filters button, before the plugin items
    const group = el.querySelector<HTMLElement>('.st-toolbar .st-layout-toggle')!;
    expect(group.hidden).toBe(false);
    expect(group.nextElementSibling?.classList.contains('st-plugin-toolbar-items')).toBe(true);
    expect(layoutButtons(el).map((btn) => btn.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
    ]);
    layoutButtons(el)[0]!.click();
    expect(api.getLayout()).toBe('table');
    expect(root.classList.contains('st-card-layout')).toBe(false);
    expect(el.querySelector('.st-card-sortbar')).toBeNull();
    api.setLayout('list');
    expect(root.classList.contains('st-card-layout')).toBe(true);
    expect(root.classList.contains('st-card-gallery')).toBe(false);
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(cardLayoutModule);
  });

  it('without it, the api methods warn once; getLayout gives the table', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount();
    api.setLayout('gallery');
    api.setLayout('gallery');
    expect(api.getLayout()).toBe('table');
    expect(gridRoot(el).classList.contains('st-card-layout')).toBe(false);
    expect(warningsOf(warn).filter((m) => m.includes('"cardLayout" module'))).toEqual(
      ['setLayout', 'getLayout'].map(
        (name) =>
          `[stramien] api.${name}() needs the "cardLayout" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The call does nothing.`,
      ),
    );
  });

  it('without it, layout cards fall back to the table with one warning per option', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({
      layout: 'gallery',
      cardLayout: true,
      galleryLayout: { minCardWidth: 200 },
      layoutToggle: true,
    });
    api.updateOptions({ layout: 'list' });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual(
      ['layout', 'cardLayout', 'galleryLayout', 'layoutToggle'].map(
        (key) =>
          `[stramien] Grid option "${key}" needs the "cardLayout" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.`,
      ),
    );
    const root = gridRoot(el);
    expect(root.classList.contains('st-card-layout')).toBe(false);
    expect(el.querySelector('.st-card-sortbar')).toBeNull();
    // The rows are a table: the header shows, and ArrowRight moves to the next column
    expect(headerCell(el, 'name')).not.toBeNull();
    const cell = bodyCell(el, 0, 'name');
    cell.focus();
    pressKey(cell, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(bodyCell(el, 0, 'score'));
    // No layout toggle: it was the toolbar's only content, so the toolbar stays hidden
    expect(el.querySelector('.st-layout-toggle')).toBeNull();
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
    expect(api.getState().layout).toBeUndefined();
  });

  it("without it, layout: 'table' does not warn", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ layout: 'table' });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });

  it('without it, restored cards are dropped with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ initialState: { layout: 'gallery' } });
    api.applyState({ layout: 'list' });
    expect(gridRoot(el).classList.contains('st-card-layout')).toBe(false);
    const stateWarnings = warningsOf(warn).filter((m) => m.includes('"layout" state'));
    expect(stateWarnings).toEqual([
      '[stramien] initialState: the "layout" state needs the "cardLayout" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The state is ignored.',
    ]);
    // A restored table changes nothing and does not warn
    const other = mount({ initialState: { layout: 'table' } });
    other.api.applyState({ layout: 'table' });
    expect(warningsOf(warn).filter((m) => m.includes('"layout" state'))).toHaveLength(1);
  });
});

// T07b: row dragging is an opt-in module.
describe('rowDrag module', () => {
  beforeEach(() => resetOptionWarnings());

  const dragColumns: GridOptions<Row>['columnDefs'] = [
    { colId: 'drag', rowDrag: true, headerName: '', width: 44 },
    { field: 'name' },
    { field: 'score' },
  ];
  const grip = (el: HTMLElement, rowId: string) =>
    el.querySelector<HTMLButtonElement>(
      `.st-body-viewport .st-row[data-st-row-id="${rowId}"] .st-row-drag-handle`,
    );

  it('works alone: the grips, Alt+Arrow moves, the drop event and the blocked state', () => {
    const events: RowDragEndEvent<Row>[] = [];
    const { api, el } = mount(
      { columnDefs: dragColumns, rowDragManaged: true, onRowDragEnd: (e) => events.push(e) },
      [rowDragModule],
    );
    expect(grip(el, '1')).not.toBeNull();
    expect(grip(el, '1')!.hasAttribute('aria-disabled')).toBe(false);
    const cell = bodyCell(el, 0, 'name');
    cell.focus();
    pressKey(cell, { key: 'ArrowDown', altKey: true });
    expect(displayedNames(api)).toEqual(['Ada', 'Grace', 'Linus']);
    expect(events.map((e) => [e.node.id, e.fromIndex, e.toIndex])).toEqual([['1', 0, 1]]);
    // A sort blocks managed dragging: the reused rows' grips say so
    api.setSortModel([{ colId: 'score', sort: 'asc' }]);
    expect(grip(el, '1')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(rowDragModule);
  });

  it('without it, a rowDrag column warns and shows no grip, and Alt+Arrow moves no row', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onRowDragEnd = vi.fn();
    const { api, el } = mount({ columnDefs: dragColumns, rowDragManaged: true, onRowDragEnd });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "rowDragManaged" needs the "rowDrag" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
      '[stramien] Column option "rowDrag" on column "drag" needs the "rowDrag" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(el.querySelector('.st-row-drag-handle')).toBeNull();
    // The column itself stays, empty
    expect(bodyCell(el, 0, 'drag')).not.toBeNull();
    const cell = bodyCell(el, 0, 'name');
    cell.focus();
    pressKey(cell, { key: 'ArrowDown', altKey: true });
    expect(displayedNames(api)).toEqual(['Grace', 'Ada', 'Linus']);
    expect(onRowDragEnd).not.toHaveBeenCalled();
  });

  it('without it, a rowDrag column set later warns too; rowDrag: false does not', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = mount({
      columnDefs: [{ field: 'name', rowDrag: false }, { field: 'score' }],
    });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
    api.setColumnDefs([{ field: 'name', rowDrag: true }, { field: 'score' }]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Column option "rowDrag" on column "name" needs the "rowDrag" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
  });

  it('with it, a rowDrag column does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ columnDefs: dragColumns, rowDragManaged: true }, [rowDragModule]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });
});

// T07c: master-detail is an opt-in module.
describe('masterDetail module', () => {
  beforeEach(() => resetOptionWarnings());

  const toggle = (el: HTMLElement, rowId: string) =>
    el.querySelector<HTMLButtonElement>(
      `.st-body-viewport .st-row[data-st-row-id="${rowId}"] .st-detail-toggle-btn`,
    );
  const detailPanel = (el: HTMLElement, rowId: string) =>
    el.querySelector<HTMLElement>(`.st-detail-row[data-st-detail-for="${rowId}"]`);

  it('works alone: the toggle, the panel, the keys, the api and the event', () => {
    const events: RowDetailToggledEvent<Row>[] = [];
    const { api, el } = mount(
      {
        masterDetail: true,
        isRowMaster: (data) => data.id !== 3,
        detailCellRenderer: ({ data }) => `Details of ${data.name}`,
        onRowDetailToggled: (e) => events.push(e),
      },
      [masterDetailModule],
    );
    expect(toggle(el, '1')).not.toBeNull();
    // Not a master row: its detail cell stays empty
    expect(toggle(el, '3')).toBeNull();
    toggle(el, '1')!.click();
    expect(detailPanel(el, '1')?.textContent).toBe('Details of Grace');
    expect(toggle(el, '1')!.getAttribute('aria-expanded')).toBe('true');
    expect(api.getExpandedRowIds()).toEqual(['1']);
    // Enter on the toggle cell closes it again
    const cell = toggle(el, '1')!.closest<HTMLElement>('.st-cell')!;
    cell.focus();
    pressKey(cell, { key: 'Enter' });
    expect(detailPanel(el, '1')).toBeNull();
    expect(api.getExpandedRowIds()).toEqual([]);
    api.expandAllRows();
    expect(api.getExpandedRowIds()).toEqual(['1', '2']);
    api.collapseAllRows();
    expect(el.querySelector('.st-detail-row')).toBeNull();
    expect(events.map((e) => [e.node.id, e.expanded])).toEqual([
      ['1', true],
      ['1', false],
    ]);
  });

  it('expandOnRowClick opens a panel on a row click', () => {
    const { api, el } = mount({ masterDetail: true, expandOnRowClick: true }, [masterDetailModule]);
    expect(el.querySelector('.st-grid')!.classList.contains('st-expand-on-row-click')).toBe(true);
    bodyCell(el, 1, 'name').click();
    expect(api.getExpandedRowIds()).toEqual(['2']);
    expect(detailPanel(el, '2')).not.toBeNull();
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(masterDetailModule);
  });

  it('without it, the api methods warn once; getExpandedRowIds gives none', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount();
    api.setRowExpanded('1', true);
    api.toggleRowExpanded('2');
    api.expandAllRows();
    api.collapseAllRows();
    api.setRowExpanded('1', true);
    expect(api.getExpandedRowIds()).toEqual([]);
    expect(el.querySelector('.st-detail-row')).toBeNull();
    expect(warningsOf(warn).filter((m) => m.includes('"masterDetail" module'))).toEqual(
      [
        'setRowExpanded',
        'toggleRowExpanded',
        'expandAllRows',
        'collapseAllRows',
        'getExpandedRowIds',
      ].map(
        (name) =>
          `[stramien] api.${name}() needs the "masterDetail" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The call does nothing.`,
      ),
    );
  });

  it('without it, masterDetail warns and shows no detail column', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onRowDetailToggled = vi.fn();
    const { api, el } = mount({
      masterDetail: true,
      isRowMaster: () => true,
      detailRowHeight: 80,
      detailCellRenderer: () => 'Details',
      expandOnRowClick: true,
      onRowDetailToggled,
    });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual(
      [
        'masterDetail',
        'isRowMaster',
        'detailRowHeight',
        'detailCellRenderer',
        'expandOnRowClick',
      ].map(
        (key) =>
          `[stramien] Grid option "${key}" needs the "masterDetail" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.`,
      ),
    );
    expect(api.getColumns().map((col) => col.colId)).toEqual(['name', 'score']);
    expect(el.querySelector('.st-detail-toggle-btn')).toBeNull();
    expect(el.querySelector('.st-grid')!.classList.contains('st-expand-on-row-click')).toBe(false);
    // A row click expands nothing
    bodyCell(el, 1, 'name').click();
    expect(el.querySelector('.st-detail-row')).toBeNull();
    expect(onRowDetailToggled).not.toHaveBeenCalled();
    // Set later, it adds no column either
    api.updateOptions({ masterDetail: false });
    api.updateOptions({ masterDetail: true });
    expect(api.getColumns().map((col) => col.colId)).toEqual(['name', 'score']);
  });

  it('with it, masterDetail does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ masterDetail: true, expandOnRowClick: true }, [masterDetailModule]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });
});

// T08: find is an opt-in module.
describe('find module', () => {
  beforeEach(() => resetOptionWarnings());

  const findBox = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-toolbar .st-find-box');
  const matchedRowIds = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.st-body-viewport .st-cell.st-find-match')].map(
      (cell) => cell.closest<HTMLElement>('[data-st-row-id]')?.dataset.stRowId,
    );

  it('works alone: the box, the matches, the highlights, the api and the event', () => {
    const events: FindChangedEvent<Row>[] = [];
    const { api, el } = mount(
      {
        find: { placeholder: 'Find it' },
        findSearchValue: 'a',
        onFindChanged: (e) => events.push(e),
      },
      [findModule],
    );
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(false);
    expect(findBox(el)!.hidden).toBe(false);
    expect(findBox(el)!.querySelector<HTMLInputElement>('.st-find-input')!.placeholder).toBe(
      'Find it',
    );
    // Grace (1), Ada (2)
    expect(api.findGetTotalMatches()).toBe(3);
    expect(api.findGetActiveMatch()?.node.id).toBe('1');
    expect(matchedRowIds(el)).toEqual(['1', '2']);
    expect(el.querySelectorAll('.st-cell.st-find-active')).toHaveLength(1);
    api.findGoTo(3);
    expect(api.findGetActiveMatch()?.node.id).toBe('2');
    api.findNext();
    api.findPrevious();
    expect(api.findGetActiveMatch()?.matchNumber).toBe(3);
    api.findClearActive();
    expect(api.findGetActiveMatch()).toBeUndefined();
    expect(events.at(-1)?.totalMatches).toBe(3);
    // After a transaction and an option change the matches are counted again
    api.applyTransaction({ update: [{ id: 3, name: 'Linda', score: 20 }] });
    expect(api.findGetTotalMatches()).toBe(4);
    api.updateOptions({ findSearchValue: 'ada' });
    expect(api.findGetTotalMatches()).toBe(1);
    expect(matchedRowIds(el)).toEqual(['2']);
  });

  it('typing in the box finds, and Enter steps to the next match', () => {
    vi.useFakeTimers();
    try {
      const { api, el } = mount({ find: true }, [findModule]);
      const input = findBox(el)!.querySelector<HTMLInputElement>('.st-find-input')!;
      input.value = 'grace';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(200);
      expect(api.findGetTotalMatches()).toBe(1);
      expect(findBox(el)!.querySelector('.st-find-count')!.textContent).not.toBe('');
      pressKey(input, { key: 'Enter' });
      expect(api.findGetActiveMatch()?.node.id).toBe('1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(findModule);
  });

  it('without it, the api methods warn once; the getters find nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = mount();
    api.findNext();
    api.findPrevious();
    api.findGoTo(1);
    api.findClearActive();
    api.findNext();
    expect(api.findGetTotalMatches()).toBe(0);
    expect(api.findGetActiveMatch()).toBeUndefined();
    expect(warningsOf(warn).filter((m) => m.includes('"find" module'))).toEqual(
      [
        'findNext',
        'findPrevious',
        'findGoTo',
        'findClearActive',
        'findGetTotalMatches',
        'findGetActiveMatch',
      ].map(
        (name) =>
          `[stramien] api.${name}() needs the "find" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The call does nothing.`,
      ),
    );
  });

  it('without it, find warns and shows no box and no matches', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onFindChanged = vi.fn();
    const { api, el } = mount({ find: true, findSearchValue: 'a', onFindChanged });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual(
      ['find', 'findSearchValue'].map(
        (key) =>
          `[stramien] Grid option "${key}" needs the "find" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.`,
      ),
    );
    expect(el.querySelector('.st-find-box')).toBeNull();
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
    expect(el.querySelector('.st-find-match')).toBeNull();
    // Set later, it finds nothing either
    api.updateOptions({ findSearchValue: 'Ada' });
    api.applyTransaction({ update: [{ id: 3, name: 'Ada', score: 20 }] });
    api.refreshCells();
    expect(el.querySelector('.st-find-match')).toBeNull();
    expect(onFindChanged).not.toHaveBeenCalled();
  });

  it('with it, find does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ find: true, findSearchValue: 'a', onFindChanged: () => {} }, [findModule]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });
});

// T08b: the server-side row model is an opt-in module.
describe('serverSide module', () => {
  beforeEach(() => resetOptionWarnings());

  /** Animation frames run when the test settles, as the near-end check waits for one. */
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    frames = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });
  const flushFrames = () => {
    for (let i = 0; i < 5 && frames.length; i++) {
      const run = frames;
      frames = [];
      for (const cb of run) cb(0);
    }
  };
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      flushFrames();
    }
  };

  const ROW_HEIGHT = 40;
  const people: Row[] = Array.from({ length: 60 }, (_, i) => ({
    id: i + 1,
    name: `User ${i + 1}`,
    score: i,
  }));

  /** 60 rows by offset (`getRows`). */
  const offsetSource = () => {
    const requests: ServerSideGetRowsRequest[] = [];
    const ds: ServerSideDatasource<Row> = {
      getRows: async (req) => {
        requests.push(req);
        return { rows: people.slice(req.startRow, req.endRow), totalRows: people.length };
      },
    };
    return { ds, requests };
  };

  /** 60 rows by an "after:<id>" cursor (`getRowsAfter`). */
  const cursorSource = () => {
    const requests: CursorGetRowsRequest[] = [];
    const ds: CursorDatasource<Row> = {
      getRowsAfter: async (req) => {
        requests.push(req);
        const start = req.cursor ? people.findIndex((r) => `after:${r.id}` === req.cursor) + 1 : 0;
        const page = people.slice(start, start + req.pageSize);
        const more = start + req.pageSize < people.length;
        return { rows: page, nextCursor: more ? `after:${page.at(-1)!.id}` : null };
      },
    };
    return { ds, requests };
  };

  /** Mounts with server-side rows; `scrollToEnd` scrolls to the last loaded row. */
  function mountServer(
    options: Partial<GridOptions<Row>>,
    modules: readonly GridModule<Row>[] = [serverSideModule],
  ) {
    const { api, el } = mount(
      {
        rowData: [],
        rowModelType: 'serverSide',
        rowHeight: ROW_HEIGHT,
        paginationPageSize: 25,
        virtualization: { enabled: true, overscan: 4, threshold: 10 },
        ...options,
      },
      modules,
    );
    const viewport = el.querySelector<HTMLDivElement>('.st-body-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    const scrollToEnd = async () => {
      viewport.scrollTop = api.getDisplayedRows().length * ROW_HEIGHT;
      viewport.dispatchEvent(new Event('scroll'));
      await settle();
    };
    const ids = () => api.getDisplayedRows().map((node) => node.data.id);
    return { api, el, scrollToEnd, ids };
  }

  const overlay = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-overlay')!;

  it('works alone with an offset datasource: blocks on scroll, refresh and a new datasource', async () => {
    const offset = offsetSource();
    const { api, scrollToEnd, ids } = mountServer({ serverSideDatasource: offset.ds });
    await settle();
    // Without pagination the first block is 50 rows
    expect(offset.requests.map((r) => [r.startRow, r.endRow])).toEqual([[0, 50]]);
    expect(ids()).toHaveLength(50);
    expect(api.hasMoreRows()).toBe(true);
    await scrollToEnd();
    expect(offset.requests.map((r) => r.startRow)).toEqual([0, 50]);
    expect(ids()).toHaveLength(60);
    expect(api.hasMoreRows()).toBe(false);
    // A sort asks the server again, from the start
    api.setSortModel([{ colId: 'score', sort: 'desc' }]);
    await settle();
    expect(offset.requests.at(-1)).toMatchObject({
      startRow: 0,
      sortModel: [{ colId: 'score', sort: 'desc' }],
    });
    api.refreshServerSide();
    await settle();
    expect(offset.requests).toHaveLength(4);
    // A cursor datasource takes over
    const cursor = cursorSource();
    api.setServerSideDatasource(cursor.ds);
    await settle();
    expect(cursor.requests.map((r) => r.cursor)).toEqual([null]);
    expect(ids()).toEqual(people.slice(0, 25).map((r) => r.id));
    expect(offset.requests).toHaveLength(4);
  });

  it('works alone with a cursor datasource: the next page near the end', async () => {
    const cursor = cursorSource();
    const { api, scrollToEnd, ids } = mountServer({ serverSideDatasource: cursor.ds });
    await settle();
    expect(ids()).toHaveLength(25);
    expect(api.hasMoreRows()).toBe(true);
    await scrollToEnd();
    expect(cursor.requests.map((r) => r.cursor)).toEqual([null, 'after:25']);
    expect(ids()).toHaveLength(50);
    await scrollToEnd();
    expect(ids()).toHaveLength(60);
    expect(api.hasMoreRows()).toBe(false);
    // No more pages: scrolling further asks for nothing
    await scrollToEnd();
    expect(cursor.requests).toHaveLength(3);
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(serverSideModule);
  });

  it('without it, the api methods warn once and load nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const offset = offsetSource();
    const { api } = mount();
    api.setServerSideDatasource(offset.ds);
    api.refreshServerSide();
    api.setServerSideDatasource(offset.ds);
    await settle();
    expect(offset.requests).toEqual([]);
    expect(displayedNames(api)).toEqual(['Grace', 'Ada', 'Linus']);
    expect(warningsOf(warn).filter((m) => m.includes('"serverSide" module'))).toEqual(
      ['setServerSideDatasource', 'refreshServerSide'].map(
        (name) =>
          `[stramien] api.${name}() needs the "serverSide" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The call does nothing.`,
      ),
    );
  });

  it("without it, rowModelType 'serverSide' warns, loads no rows and shows the error overlay", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const offset = offsetSource();
    const { api, el } = mountServer({ serverSideDatasource: offset.ds }, []);
    await settle();
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "rowModelType": "serverSide" needs the "serverSide" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The grid loads no rows and shows the error overlay.',
      '[stramien] Grid option "serverSideDatasource" needs the "serverSide" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(offset.requests).toEqual([]);
    expect(api.getDisplayedRows()).toEqual([]);
    expect(renderedRowIds(el)).toEqual([]);
    expect(api.hasMoreRows()).toBe(false);
    expect(overlay(el).hidden).toBe(false);
    expect(overlay(el).textContent).toContain('Failed to load rows from server');
    // Set later, the datasource is ignored too
    api.updateOptions({ serverSideDatasource: offsetSource().ds });
    await settle();
    expect(overlay(el).hidden).toBe(false);
    // Back to client-side rows: they show; to the server-side row model again: no rows, the
    // overlay; and back once more: the rows of the options again
    api.updateOptions({ rowModelType: 'clientSide', rowData: people.slice(0, 3) });
    expect(api.getDisplayedRows().map((node) => node.data.id)).toEqual([1, 2, 3]);
    expect(overlay(el).hidden).toBe(true);
    api.updateOptions({ rowModelType: 'serverSide' });
    await settle();
    expect(api.getDisplayedRows()).toEqual([]);
    expect(api.hasMoreRows()).toBe(false);
    expect(overlay(el).hidden).toBe(false);
    expect(renderedRowIds(el)).toEqual([]);
    expect(offset.requests).toEqual([]);
    api.updateOptions({ rowModelType: 'clientSide' });
    expect(api.getDisplayedRows().map((node) => node.data.id)).toEqual([1, 2, 3]);
    expect(overlay(el).hidden).toBe(true);
  });

  it('without it, rowsNearEnd still fires for client-side rows', () => {
    const rowsNearEnd: number[] = [];
    const { el } = mount({
      rowData: people,
      rowHeight: ROW_HEIGHT,
      virtualization: { enabled: true, overscan: 4, threshold: 10 },
      onRowsNearEnd: (e) => rowsNearEnd.push(e.rowCount),
    });
    const viewport = el.querySelector<HTMLDivElement>('.st-body-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    viewport.scrollTop = 50 * ROW_HEIGHT;
    viewport.dispatchEvent(new Event('scroll'));
    flushFrames();
    expect(rowsNearEnd).toEqual([60]);
  });

  it("with it, rowModelType 'serverSide' and serverSideDatasource do not warn", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountServer({ serverSideDatasource: offsetSource().ds });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });
});

// T08c: the pagination footer (the pager) is an opt-in module; paging stays in the core.
describe('pagination module', () => {
  beforeEach(() => resetOptionWarnings());

  const pager = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-pagination');
  const pageButton = (el: HTMLElement, label: string) =>
    pager(el)!.querySelector<HTMLButtonElement>(`.st-page-btn[aria-label="${label}"]`)!;
  const pageSizeSelect = (el: HTMLElement) =>
    pager(el)!.querySelector<HTMLSelectElement>('.st-page-size-select')!;
  const paged = { pagination: true, paginationPageSize: 2 } as const;

  it('works alone: the footer, its buttons, the page-size selector and new labels', () => {
    const { api, el } = mount({ ...paged, paginationPageSizeSelector: [2, 5] }, [paginationModule]);
    const footer = pager(el)!;
    expect(footer.hidden).toBe(false);
    expect(footer.parentElement?.classList.contains('st-grid')).toBe(true);
    expect(footer.previousElementSibling?.classList.contains('st-main')).toBe(true);
    expect(footer.nextElementSibling?.classList.contains('st-popover')).toBe(true);
    expect(footer.textContent).toContain('Page 1 of 2');
    expect(renderedRowIds(el)).toEqual(['1', '2']);

    pageButton(el, 'Next page').click();
    expect(api.getPaginationState().currentPage).toBe(1);
    expect(renderedRowIds(el)).toEqual(['3']);
    expect(footer.textContent).toContain('Page 2 of 2');
    expect(pageButton(el, 'Next page').disabled).toBe(true);

    const select = pageSizeSelect(el);
    expect([...select.options].map((o) => o.value)).toEqual(['2', '5']);
    select.value = '5';
    select.dispatchEvent(new Event('change'));
    expect(api.getPaginationState().pageSize).toBe(5);
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);

    // The labels are built once: a new localeText builds them again
    api.updateOptions({ localeText: { nextPage: 'Onwards' } });
    expect(pageButton(el, 'Onwards')).not.toBeNull();
  });

  it('the full grid runs it, with the footer at the same place in the shell', () => {
    expect(ALL_MODULES).toContain(paginationModule);
    const el = host();
    const full = createGrid<Row>(el, { columnDefs: [{ field: 'name' }], rowData: [] });
    try {
      const footer = pager(el)!;
      expect(footer.hidden).toBe(true);
      expect(footer.previousElementSibling?.classList.contains('st-status-strip')).toBe(true);
      expect(footer.nextElementSibling?.classList.contains('st-popover')).toBe(true);
    } finally {
      full.destroy();
      el.remove();
    }
  });

  it('goes after the status strip whatever the module order', () => {
    const { el } = mount({ ...paged, cellSelection: true }, [
      paginationModule,
      cellSelectionModule,
    ]);
    expect(statusStrip(el)!.nextElementSibling).toBe(pager(el));
  });

  it('without it, pagination still pages the rows, by the api and the keyboard, with no footer', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount(paged);
    expect(pager(el)).toBeNull();
    expect(api.getPaginationState()).toMatchObject({
      enabled: true,
      currentPage: 0,
      totalPages: 2,
    });
    expect(renderedRowIds(el)).toEqual(['1', '2']);
    api.goToNextPage();
    expect(api.getPaginationState().currentPage).toBe(1);
    expect(renderedRowIds(el)).toEqual(['3']);
    api.goToFirstPage();
    expect(renderedRowIds(el)).toEqual(['1', '2']);

    // PageDown and PageUp in the body turn the page
    const cell = bodyCell(el, 0, 'name');
    cell.focus();
    pressKey(cell, { key: 'PageDown' });
    expect(api.getPaginationState().currentPage).toBe(1);
    expect(renderedRowIds(el)).toEqual(['3']);
    const onSecondPage = bodyCell(el, 0, 'name');
    onSecondPage.focus();
    pressKey(onSecondPage, { key: 'PageUp' });
    expect(api.getPaginationState().currentPage).toBe(0);

    api.setPageSize(5);
    expect(renderedRowIds(el)).toEqual(['1', '2', '3']);
    expect(pager(el)).toBeNull();
  });

  it('without it, pagination warns once and paginationPageSizeSelector is ignored', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = mount({ ...paged, paginationPageSizeSelector: [2, 5] });
    mount(paged);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "pagination": true needs the "pagination" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The rows are still paged, but no pager shows.',
      '[stramien] Grid option "paginationPageSizeSelector" needs the "pagination" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(api.getPaginationState().enabled).toBe(true);
  });

  it('without it, updateOptions warns too; pagination false does not', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ pagination: false });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
    api.updateOptions({ pagination: true, paginationPageSize: 2 });
    expect(warningsOf(warn).filter((m) => m.includes('"pagination" module'))).toHaveLength(1);
    expect(renderedRowIds(el)).toEqual(['1', '2']);
    expect(pager(el)).toBeNull();
  });

  it('with it, pagination and paginationPageSizeSelector do not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ ...paged, paginationPageSizeSelector: [2, 5] }, [paginationModule]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });

  it('missingOptionValueModule matches a boolean value listed as text', () => {
    const table = { paged: { true: 'absent' } };
    const has = (id: string) => id === 'present';
    expect(missingOptionValueModule('paged', true, has, table)).toBe('absent');
    expect(missingOptionValueModule('paged', false, has, table)).toBeUndefined();
    expect(missingOptionValueModule('paged', 1, has, table)).toBeUndefined();
    expect(missingOptionValueModule('paged', true, () => true, table)).toBeUndefined();
  });
});

// T09: the filter popover, the floating filters and the filter panel are opt-in modules.
describe('filter UI modules', () => {
  beforeEach(() => resetOptionWarnings());

  const filterBtn = (el: HTMLElement, colId: string) =>
    headerCell(el, colId).querySelector<HTMLButtonElement>('.st-filter-btn');
  const filterForm = (el: HTMLElement) =>
    el.querySelector<HTMLFormElement>('.st-popover:not(.st-context-menu) form');
  const floatingRow = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-floating-root');
  const floatingInput = (el: HTMLElement, colId: string) => {
    const cells = [...floatingRow(el)!.querySelectorAll<HTMLElement>('.st-floating-cell')];
    const index = [
      ...el.querySelectorAll<HTMLElement>('.st-header-root .st-header-cell'),
    ].findIndex((cell) => cell.dataset.stColId === colId);
    return cells[index]!.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!;
  };
  const filtersBtn = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('.st-toolbar .st-filter-panel-btn');
  const panel = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-filter-panel');
  const floating: Partial<GridOptions<Row>> = {
    columnDefs: [
      { field: 'name', filter: 'text', floatingFilter: true },
      { field: 'score', filter: 'number' },
    ],
  };

  it('the full grid runs all three, with the floating row at the same place in the shell', () => {
    expect(ALL_MODULES).toContain(filterPopoverModule);
    expect(ALL_MODULES).toContain(floatingFiltersModule);
    expect(ALL_MODULES).toContain(filterPanelModule);
    const el = host();
    const full = createGrid<Row>(el, { columnDefs: [{ field: 'name' }], rowData: [] });
    try {
      const row = floatingRow(el)!;
      expect(row.hidden).toBe(true);
      expect(row.previousElementSibling?.classList.contains('st-header-root')).toBe(true);
      expect(row.nextElementSibling?.classList.contains('st-pinned-top-root')).toBe(true);
      expect(row.parentElement?.classList.contains('st-header-stack')).toBe(true);
    } finally {
      full.destroy();
      el.remove();
    }
  });

  it('filterPopover works alone: the header filter button and the filter it opens', () => {
    const { api, el } = mount({}, [filterPopoverModule]);
    const btn = filterBtn(el, 'name')!;
    expect(btn.getAttribute('aria-label')).toBe('Filter Name');
    expect(btn.classList.contains('st-active')).toBe(false);
    btn.click();
    const form = filterForm(el)!;
    expect(form.querySelector('.st-filter-condition')).not.toBeNull();
    form.querySelector<HTMLInputElement>('input.st-popover-input')!.value = 'a';
    form.requestSubmit();
    expect(api.getFilterModel()).toEqual({
      name: { filterType: 'text', operator: 'contains', value: 'a' },
    });
    expect(displayedNames(api)).toEqual(['Grace', 'Ada']);
    expect(filterBtn(el, 'name')!.classList.contains('st-active')).toBe(true);
    // Nothing of the other two modules
    expect(floatingRow(el)).toBeNull();
    expect(filtersBtn(el)).toBeNull();
  });

  it('without filterPopover: no filter buttons, no Filter… item, filtering through the api', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({}, [columnMenuModule]);
    expect(el.querySelector('.st-filter-btn')).toBeNull();
    openColumnMenu(el, 'name');
    expect(menuItemLabels(el)).not.toContain('Filter…');
    api.setColumnFilter('name', { filterType: 'text', operator: 'contains', value: 'a' });
    expect(displayedNames(api)).toEqual(['Grace', 'Ada']);
    openColumnMenu(el, 'name');
    expect(menuItemLabels(el)).toContain('Clear Filter');
    // A column's `filter` still says how it filters: it does not warn
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);

    // With the filter popover the menu opens the filter
    const both = mount({}, [columnMenuModule, filterPopoverModule]);
    openColumnMenu(both.el, 'name');
    expect(menuItemLabels(both.el)).toContain('Filter…');
  });

  it('floatingFilters works alone: the row under the header filters as you type', () => {
    vi.useFakeTimers();
    try {
      const { api, el } = mount(floating, [floatingFiltersModule]);
      const row = floatingRow(el)!;
      expect(row.hidden).toBe(false);
      expect(row.previousElementSibling?.classList.contains('st-header-root')).toBe(true);
      expect(row.getAttribute('aria-rowindex')).toBe('2');
      // The header row, the floating row and three rows
      expect(el.querySelector('.st-grid-surface')!.getAttribute('aria-rowcount')).toBe('5');
      const input = floatingInput(el, 'name') as HTMLInputElement;
      input.value = 'li';
      input.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(200);
      expect(displayedNames(api)).toEqual(['Linus']);
      // No filter buttons and no panel without their modules
      expect(el.querySelector('.st-filter-btn')).toBeNull();
      expect(panel(el)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('the floating set filter offers More… only with the filter popover', () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ id: i, name: `N${i}`, score: i }));
    const setFloating: Partial<GridOptions<Row>> = {
      columnDefs: [{ field: 'name', filter: 'set', floatingFilter: true }],
      rowData: many,
    };
    const more = (el: HTMLElement) =>
      [...(floatingInput(el, 'name') as HTMLSelectElement).options].some(
        (option) => option.textContent === 'More…',
      );
    expect(more(mount(setFloating, [floatingFiltersModule]).el)).toBe(false);
    expect(more(mount(setFloating, [floatingFiltersModule, filterPopoverModule]).el)).toBe(true);
  });

  it('without floatingFilters: floatingFilter warns once per column and no row shows', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el } = mount(floating);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Column option "floatingFilter" on column "name" needs the "floatingFilters" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(floatingRow(el)).toBeNull();
    // The header row and three rows
    expect(el.querySelector('.st-grid-surface')!.getAttribute('aria-rowcount')).toBe('4');
  });

  it('filterPanel works alone: the panel beside the surface and the Filters button', () => {
    const { el } = mount({ filterPanel: { columns: ['name'] } }, [filterPanelModule]);
    const sidebar = panel(el)!;
    expect(sidebar.parentElement?.classList.contains('st-main')).toBe(true);
    expect(sidebar.nextElementSibling?.classList.contains('st-grid-surface')).toBe(true);
    const btn = filtersBtn(el)!;
    expect(btn.hidden).toBe(false);
    expect(btn.textContent).toBe('Filters');
    expect(btn.previousElementSibling?.classList.contains('st-collapse-all-btn')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(panel(el)!.hidden).toBe(true);
  });

  it('without filterPanel: filterPanel warns once and is ignored, also from updateOptions', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ filterPanel: true });
    api.updateOptions({ filterPanel: { position: 'right' } });
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "filterPanel" needs the "filterPanel" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The option is ignored.',
    ]);
    expect(panel(el)).toBeNull();
    expect(filtersBtn(el)).toBeNull();
    // The Filters button was the toolbar's only content: the toolbar stays hidden
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(true);
  });

  it('with them, filterPanel and floatingFilter do not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ ...floating, filterPanel: true }, [
      filterPopoverModule,
      floatingFiltersModule,
      filterPanelModule,
    ]);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });
});

// T09b: the cell editors are an opt-in module; editing itself (the value pipeline, undo, the
// checkbox cells) stays in the core.
describe('cellEditing module', () => {
  beforeEach(() => resetOptionWarnings());

  /**
   * An editable text column and an editable checkbox column (`done`, not a Row field), on fresh
   * rows: edits write into the row objects.
   */
  const editable = (): GridOptions<Row> => ({
    columnDefs: [
      { field: 'name', editable: true },
      { colId: 'done', field: 'done' as never, editable: true, cellEditor: 'checkbox' },
    ],
    rowData: [
      { id: 1, name: 'Grace', score: 30, done: false },
      { id: 2, name: 'Ada', score: 10, done: true },
    ] as (Row & { done: boolean })[],
  });
  const editorInput = (el: HTMLElement) =>
    el.querySelector<HTMLInputElement>('.st-body-viewport input.st-cell-editor-input');
  const dblclick = (target: Element) =>
    target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const done = (api: GridApi<Row>, id: string) =>
    (api.getRowNode(id)!.data as Row & { done: boolean }).done;

  it('works alone: double click, Enter and F2 open the editor; the api starts and stops it', () => {
    const { api, el } = mount(editable(), [cellEditingModule]);
    dblclick(bodyCell(el, 0, 'name'));
    const input = editorInput(el)!;
    expect(input.value).toBe('Grace');
    input.value = 'Grace Hopper';
    pressKey(input, { key: 'Enter' });
    expect(editorInput(el)).toBeNull();
    expect(api.getRowNode('1')!.data.name).toBe('Grace Hopper');
    for (const key of ['Enter', 'F2']) {
      const cell = bodyCell(el, 1, 'name');
      cell.focus();
      pressKey(cell, { key });
      expect(editorInput(el)?.value, key).toBe('Ada');
      pressKey(editorInput(el)!, { key: 'Escape' });
      expect(editorInput(el)).toBeNull();
    }
    expect(api.startEditingCell({ rowId: '2', colId: 'name' })).toBeUndefined();
    expect(editorInput(el)?.value).toBe('Ada');
    api.stopEditing(true);
    expect(editorInput(el)).toBeNull();
    expect(api.getRowNode('2')!.data.name).toBe('Ada');
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(cellEditingModule);
  });

  it('without it, editable cells show their value and open no editor; checkbox cells toggle', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount({ ...editable(), singleClickEdit: true });
    const nameCell = bodyCell(el, 0, 'name');
    expect(nameCell.textContent).toBe('Grace');
    expect(nameCell.classList.contains('st-cell-editable')).toBe(true);
    nameCell.click();
    dblclick(nameCell);
    nameCell.focus();
    pressKey(nameCell, { key: 'Enter' });
    pressKey(nameCell, { key: 'F2' });
    expect(editorInput(el)).toBeNull();
    expect(el.querySelector('.st-cell-editing')).toBeNull();
    // The checkbox itself, a click beside it and Space toggle through the edit pipeline
    bodyCell(el, 0, 'done').querySelector<HTMLInputElement>('.st-cell-checkbox')!.click();
    expect(done(api, '1')).toBe(true);
    dblclick(bodyCell(el, 0, 'done'));
    expect(done(api, '1')).toBe(false);
    bodyCell(el, 0, 'done').click();
    expect(done(api, '1')).toBe(true);
    const doneCell = bodyCell(el, 1, 'done');
    doneCell.focus();
    pressKey(doneCell, { key: ' ' });
    expect(done(api, '2')).toBe(false);
    // The undo stack stays in the core
    expect(api.undoCellEditing()).toBe(true);
    expect(done(api, '2')).toBe(true);
    // No editing option warns: paste, fill and the checkbox cells read them too
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([]);
  });

  it('without it, startEditingCell and stopEditing warn once and do nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount(editable());
    expect(api.startEditingCell({ rowId: '1', colId: 'name' })).toBeUndefined();
    api.startEditingCell({ rowId: '2', colId: 'name' });
    api.stopEditing();
    api.stopEditing(true);
    expect(editorInput(el)).toBeNull();
    expect(warningsOf(warn).filter((m) => m.includes('"cellEditing" module'))).toEqual(
      ['startEditingCell', 'stopEditing'].map(
        (name) =>
          `[stramien] api.${name}() needs the "cellEditing" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them). The call does nothing.`,
      ),
    );
  });

  it('with it, the editing options do not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ ...editable(), singleClickEdit: true }, [cellEditingModule]);
    expect(warningsOf(warn)).toEqual([]);
  });
});

// T09c: column inference is an opt-in module.
describe('inferColumns module', () => {
  beforeEach(() => resetOptionWarnings());

  /** Rows with a number array (a sparkline when inferred), and no columnDefs. */
  const inferred = (): Partial<GridOptions<Row>> => ({
    columnDefs: undefined,
    rowData: [
      { id: 1, name: 'Grace', score: 30, trend: [1, 2, 3] },
      { id: 2, name: 'Ada', score: 10, trend: [3, 2, 1] },
    ] as (Row & { trend: number[] })[],
  });
  const headerIds = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.st-header-cell[data-st-col-id]')].map(
      (cell) => cell.dataset.stColId,
    );
  const inferenceWarnings = (warn: ReturnType<typeof vi.spyOn>) =>
    warningsOf(warn).filter((m) => m.includes('"inferColumns" module'));

  it('works alone: picks the columns from the data, and again when a transaction adds fields', () => {
    const { api, el } = mount(inferred(), [inferColumnsModule]);
    expect(headerIds(el)).toEqual(['id', 'name', 'score', 'trend']);
    expect(bodyCell(el, 0, 'trend').querySelector('.st-sparkline-svg')).not.toBeNull();
    expect(bodyCell(el, 1, 'name').textContent).toBe('Ada');
    // A new field in the data: the data update renders everything again with the new column
    api.applyTransaction({ add: [{ id: 3, name: 'Linus', score: 20, team: 'A' } as Row] });
    expect(headerIds(el)).toEqual(['id', 'name', 'score', 'trend', 'team']);
    expect(api.getTotalRowCount()).toBe(3);
  });

  it('the full grid runs it', () => {
    expect(ALL_MODULES).toContain(inferColumnsModule);
  });

  it('without it, a grid without columnDefs shows no columns and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount(inferred());
    expect(headerIds(el)).toEqual([]);
    expect(el.querySelector('.st-body-viewport .st-cell')).toBeNull();
    // The rows are still there
    expect(api.getTotalRowCount()).toBe(2);
    api.applyTransaction({ add: [{ id: 3, name: 'Linus', score: 20, team: 'A' } as Row] });
    api.updateOptions({ defaultColDef: { width: 120 } });
    api.resetState();
    expect(headerIds(el)).toEqual([]);
    expect(api.getTotalRowCount()).toBe(3);
    expect(inferenceWarnings(warn)).toEqual([
      '[stramien] columnDefs is not set: picking the columns from the data needs the "inferColumns" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them), or set columnDefs. The grid shows no columns.',
    ]);
    // columnDefs set later: the columns show
    api.updateOptions({ columnDefs: [{ field: 'name' }] });
    expect(headerIds(el)).toEqual(['name']);
    expect(inferenceWarnings(warn)).toHaveLength(1);
  });

  it('without it, columnDefs removed later leave no columns at the next recompute, and warn once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, el } = mount();
    const withModule = mount({}, [inferColumnsModule]);
    for (const grid of [{ api, el }, withModule]) {
      expect(headerIds(grid.el)).toEqual(['name', 'score']);
      grid.api.updateOptions({ columnDefs: undefined });
      // The next recompute (here a sort) picks the columns again
      grid.api.setSortModel([{ colId: 'score', sort: 'asc' }]);
    }
    expect(headerIds(el)).toEqual([]);
    expect(api.getTotalRowCount()).toBe(3);
    api.updateOptions({ defaultColDef: { width: 120 } });
    api.resetState();
    expect(headerIds(el)).toEqual([]);
    expect(inferenceWarnings(warn)).toHaveLength(1);
    // With the module they are picked from the data
    expect(headerIds(withModule.el)).toEqual(['id', 'name', 'score']);
  });

  it('without it, a grid with columnDefs does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el } = mount();
    expect(headerIds(el)).toEqual(['name', 'score']);
    expect(inferenceWarnings(warn)).toEqual([]);
  });

  it('with it, a grid without columnDefs does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount(inferred(), [inferColumnsModule]);
    expect(warningsOf(warn)).toEqual([]);
  });
});

// T10: every module together is the full grid.
describe('every module together', () => {
  beforeEach(() => resetOptionWarnings());

  /**
   * Every module the modular entry exports, in the order of its export list (as an app might
   * import them), not in ALL_MODULES' setup order: createGridCore puts the fill handle after
   * cell selection, which it requires, and find comes after the fill handle here, where
   * ALL_MODULES puts it first. This scenario, with the fill handle on cells that find also
   * marks, gives the same result in both orders.
   */
  const everyModule: readonly GridModule<Row>[] = [
    cardLayoutModule,
    cellEditingModule,
    cellSelectionModule,
    columnMenuModule,
    contextMenuModule,
    excelExportModule,
    fillHandleModule,
    filterPanelModule,
    filterPopoverModule,
    findModule,
    floatingFiltersModule,
    groupBarModule,
    inferColumnsModule,
    masterDetailModule,
    paginationModule,
    pivotModule,
    rowDragModule,
    serverSideModule,
  ];

  const smokeOptions = (): GridOptions<Row> => ({
    columnDefs: [
      { field: 'name', filter: 'text', floatingFilter: true, editable: true, rowDrag: true },
      { field: 'score', filter: 'number' },
    ],
    rowData: [
      { id: 1, name: 'Grace', score: 30 },
      { id: 2, name: 'Ada', score: 10 },
      { id: 3, name: 'Linus', score: 20 },
      { id: 4, name: 'Barbara', score: 40 },
      { id: 5, name: 'Edsger', score: 25 },
    ],
    getRowId: ({ data }) => String(data.id),
    cellSelection: { handle: { mode: 'fill' } },
    cellSelectionSummary: true,
    contextMenu: true,
    columnChooser: true,
    excelExport: true,
    find: true,
    filterPanel: true,
    rowGroupPanelShow: 'always',
    layoutToggle: true,
    rowDragManaged: true,
    pagination: true,
    paginationPageSize: 3,
  });

  /** The grid's markup without the per-instance counter in its anchor and popover ids. */
  const markup = (el: HTMLElement) =>
    el.innerHTML
      .replace(/st-anchor-\d+/g, 'st-anchor-N')
      .replace(/st-popover-\d+/g, 'st-popover-N');

  /** What the scenario compares after each step: the markup and what the api reports. */
  const snapshot = (api: GridApi<Row>, el: HTMLElement) => ({
    markup: markup(el),
    rows: displayedNames(api),
    state: api.getState(),
    csv: api.getDataAsCsv(),
    range: api.getCellRangeSummary(),
    matches: api.findGetTotalMatches(),
    activeElement: el.contains(document.activeElement)
      ? document.activeElement!.outerHTML.replace(/st-anchor-\d+/g, 'st-anchor-N')
      : null,
  });

  const steps: [string, (api: GridApi<Row>, el: HTMLElement) => void][] = [
    ['first render', () => {}],
    ['sort by a header click', (_api, el) => sortBtn(el, 'name').click()],
    [
      'filter through the api',
      (api) =>
        api.setFilterModel({ score: { filterType: 'number', operator: 'greaterThan', value: 15 } }),
    ],
    ['find', (api) => api.updateOptions({ findSearchValue: 'r' })],
    ['next match', (api) => api.findNext()],
    [
      'select a cell range',
      (api) =>
        api.setCellRange({
          startRowIndex: 0,
          endRowIndex: 1,
          startColId: 'name',
          endColId: 'name',
        }),
    ],
    ['open the context menu', (_api, el) => rightClick(el, 0, 'name')],
    ['close it with Escape', () => pressKey(document.activeElement!, { key: 'Escape' })],
    ['open the column menu', (_api, el) => openColumnMenu(el, 'score')],
    ['close it with Escape', () => pressKey(document.activeElement!, { key: 'Escape' })],
    [
      'edit a cell',
      (api, el) => {
        api.startEditingCell({ rowId: '1', colId: 'name' });
        const input = el.querySelector<HTMLInputElement>(
          '.st-body-viewport input.st-cell-editor-input',
        )!;
        input.value = 'Grace Hopper';
        pressKey(input, { key: 'Enter' });
      },
    ],
    ['group by a column', (api) => api.setRowGroupColumns(['name'])],
    ['ungroup', (api) => api.setRowGroupColumns([])],
    ['clear the filter', (api) => api.clearAllFilters()],
    ['next page', (api) => api.goToPage(1)],
    ['gallery', (api) => api.setLayout('gallery')],
    ['table again', (api) => api.setLayout('table')],
    ['undo the edit', (api) => api.undoCellEditing()],
  ];

  /**
   * Runs the scenario on one grid at a time (focus is global, so two grids side by side would
   * take each other's keys) and returns what each step left behind.
   */
  function runScenario(api: GridApi<Row>, el: HTMLElement) {
    return steps.map(([name, step]) => {
      step(api, el);
      return { step: name, ...snapshot(api, el) };
    });
  }

  it('createGridCore with every module behaves like createGrid on a smoke scenario', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fullEl = host();
    const full = createGrid<Row>(fullEl, smokeOptions());
    let expected: ReturnType<typeof runScenario>;
    let fullKeys: string[];
    try {
      fullKeys = Object.keys(full).sort();
      expected = runScenario(full, fullEl);
      // The scenario reached the features it names
      const after = (name: string) => expected.find((snap) => snap.step === name)!;
      expect(after('find').matches).toBeGreaterThan(0);
      expect(after('select a cell range').range).not.toBeNull();
      // A cell with both the fill handle and a find highlight, so their order shows
      expect(after('select a cell range').markup).toMatch(
        /class="[^"]*(st-find-match[^"]*st-fill-handle-cell|st-fill-handle-cell[^"]*st-find-match)/,
      );
      expect(after('open the context menu').markup).toContain('st-menu-item');
      expect(after('edit a cell').csv).toContain('Grace Hopper');
      expect(after('group by a column').rows).not.toEqual(after('edit a cell').rows);
      expect(after('gallery').markup).toContain('st-card-gallery');
      expect(full.getState().pagination).toMatchObject({ currentPage: 1 });
      expect(full.getRowNode('1')!.data.name).toBe('Grace');
      expect(fullEl.querySelector('.st-group-bar-zone')).not.toBeNull();
      expect(fullEl.querySelector<HTMLElement>('.st-floating-root')!.hidden).toBe(false);
    } finally {
      full.destroy();
      fullEl.remove();
    }

    const modular = mount(smokeOptions(), everyModule);
    expect(Object.keys(modular.api).sort()).toEqual(fullKeys);
    const actual = runScenario(modular.api, modular.el);
    for (const [i, snap] of actual.entries()) expect(snap, snap.step).toEqual(expected[i]);
    expect(warningsOf(warn)).toEqual([]);
  });
});
