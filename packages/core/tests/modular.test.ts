import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridModule } from '../src/core/grid-module.js';
import {
  fillMissingFeatures,
  MODULE_METHODS,
  MODULE_OPTIONS,
  missingOptionModule,
  NEUTRAL_RESULTS,
} from '../src/core/missing-features.js';
import { resetOptionWarnings } from '../src/core/validate-options.js';
import { createGrid } from '../src/index.js';
import { ALL_MODULES } from '../src/internal.js';
import {
  type ContextMenuBuiltInItem,
  type ContextMenuItemDef,
  createGridCore,
  excelExportModule,
  type GridApi,
  type GridOptions,
  groupBarModule,
  pivotModule,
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
        '[stramien] Grid option "rowNumbers" needs the "fakeModule" module, which this grid was created without: pass it to createGridCore in the modules list. The option is ignored.',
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
    const { api, el } = mount({ excelExport: true, ...recordingMenu(seen) }, [excelExportModule]);
    const blob = api.getDataAsExcel();
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.size).toBeGreaterThan(0);
    expect(el.querySelector<HTMLElement>('.st-toolbar')!.hidden).toBe(false);
    expect(excelBtn(el)).not.toBeNull();
    expect(excelBtn(el)!.hidden).toBe(false);
    expect(excelBtn(el)!.textContent).toBe('Export Excel');
    rightClickCell(el);
    expect(seen.at(-1)).toContain('exportExcel');
    expect(menuLabels(el)).toContain('Export all rows to Excel');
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
      '[stramien] Grid option "excelExport" needs the "excelExport" module, which this grid was created without: pass it to createGridCore in the modules list. The option is ignored.',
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
    const { el } = mount({ excelExport: true, ...recordingMenu(seen) });
    rightClickCell(el);
    expect(seen.at(-1)).toEqual(['copy', 'copyWithHeaders', 'separator', 'exportCsv']);
    expect(menuLabels(el).join('|')).not.toContain('Excel');

    // An item list of only the Excel item opens no menu at all
    const only: ContextMenuBuiltInItem[][] = [];
    const other = mount({ excelExport: true, ...recordingMenu(only, ['exportExcel']) });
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
      '[stramien] Grid option "pivotMode" needs the "pivot" module, which this grid was created without: pass it to createGridCore in the modules list. The option is ignored.',
      '[stramien] Grid option "pivotRowTotals" needs the "pivot" module, which this grid was created without: pass it to createGridCore in the modules list. The option is ignored.',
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
      '[stramien] initialState: the "pivot" state needs the "pivot" module, which this grid was created without: pass it to createGridCore in the modules list. The state is ignored.',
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
    const without = mount({ columnDefs });
    openColumnMenu(without.el, 'name');
    expect(menuItemLabels(without.el)).toContain('Group by Name');
    expect(menuItemLabels(without.el).join('|')).not.toContain('Pivot');

    const withIt = mount({ columnDefs }, [pivotModule]);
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
    const { api, el } = mount(groupable);
    expect(warningsOf(warn).filter((m) => m.includes('needs the'))).toEqual([
      '[stramien] Grid option "rowGroupPanelShow" needs the "groupBar" module, which this grid was created without: pass it to createGridCore in the modules list. The option is ignored.',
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
