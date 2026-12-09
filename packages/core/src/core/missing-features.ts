import type { ColDef, ColumnDefItem, GridApi, GridLayout } from '../api/types.js';
import type { ColumnInferencePort, OptionKey } from './grid-module.js';
import { optionValidationEnabled } from './validate-options.js';

/**
 * What a grid does when a feature's module is absent (finding C77).
 *
 * `createGrid` runs every module, so nothing here applies to it. A grid made by
 * `createGridCore` from `@stramien/core/modular` runs only the modules it is given. Its
 * `GridApi` and `GridOptions` types stay whole, so app code can call a method or set an
 * option whose module the grid was created without. These tables say which module a method
 * or an option belongs to, so the grid can answer such a call with a stub and warn about such
 * an option, instead of failing with "api.x is not a function" or ignoring the option in
 * silence.
 *
 * The tables live in the core, not in the modules, because an absent module is not in the
 * bundle to say what it owns. Each step that moves a feature into a module adds its methods
 * and options here; modular.test.ts checks that the tables and the modules' own `optionKeys`
 * agree.
 */

/** The name of a `GridApi` method. */
export type ApiMethodName = keyof GridApi<unknown>;

/**
 * The api methods a module owns: method name -> id of the module. Only methods that a module
 * contributes belong here; methods the core builds itself never do. When the module is absent,
 * createApi fills the method with a stub (see fillMissingFeatures).
 */
export const MODULE_METHODS = {
  getDataAsExcel: 'excelExport',
  exportDataAsExcel: 'excelExport',
  setPivotMode: 'pivot',
  isPivotMode: 'pivot',
  setPivotColumns: 'pivot',
  getPivotColumns: 'pivot',
  getPivotResultColumns: 'pivot',
  getCellRange: 'cellSelection',
  setCellRange: 'cellSelection',
  getCellRangeSummary: 'cellSelection',
  getLayout: 'cardLayout',
  setLayout: 'cardLayout',
  setRowExpanded: 'masterDetail',
  toggleRowExpanded: 'masterDetail',
  expandAllRows: 'masterDetail',
  collapseAllRows: 'masterDetail',
  getExpandedRowIds: 'masterDetail',
  findNext: 'find',
  findPrevious: 'find',
  findGoTo: 'find',
  findClearActive: 'find',
  findGetTotalMatches: 'find',
  findGetActiveMatch: 'find',
  setServerSideDatasource: 'serverSide',
  refreshServerSide: 'serverSide',
  startEditingCell: 'cellEditing',
  stopEditing: 'cellEditing',
} as const satisfies Partial<Record<ApiMethodName, string>>;

/** The api methods listed in {@link MODULE_METHODS}. */
export type ModuleMethodName = keyof typeof MODULE_METHODS;

/**
 * A neutral value for a method that returns `R`: a value of `R`, or null (a Blob nobody built),
 * or for a promise a promise of null.
 */
type Neutral<R> = R | null | (R extends Promise<unknown> ? Promise<null> : never);

/**
 * What the stub of each method in `M` that returns something gives: the neutral value (null,
 * false, 0, undefined, [] or Promise.resolve(null)). Typed so that a module-owned method with a
 * result does not compile without its neutral value; a method that returns nothing needs none.
 * A method returning `Promise<void>` returns something: its stub's promise resolves to null.
 */
export type NeutralResults<M extends ApiMethodName> = {
  [K in M as ReturnType<GridApi<unknown>[K]> extends void ? never : K]: () => Neutral<
    ReturnType<GridApi<unknown>[K]>
  >;
};

/** The neutral value of each module-owned method that returns something. */
export const NEUTRAL_RESULTS: NeutralResults<ModuleMethodName> = {
  getDataAsExcel: () => null,
  exportDataAsExcel: () => Promise.resolve(null),
  isPivotMode: () => false,
  getPivotColumns: () => [],
  getPivotResultColumns: () => [],
  getCellRange: () => null,
  getCellRangeSummary: () => null,
  // The rows of a grid without the module are a table
  getLayout: () => 'table',
  getExpandedRowIds: () => [],
  // A grid without find has no matches
  findGetTotalMatches: () => 0,
  findGetActiveMatch: () => undefined,
};

/**
 * The options a module owns: option key -> id of the module. The same keys as each module's
 * `optionKeys`. When the module is absent, setting one of them warns (see missingOptionModule).
 */
export const MODULE_OPTIONS: Partial<Record<OptionKey, string>> = {
  excelExport: 'excelExport',
  pivotMode: 'pivot',
  pivotRowTotals: 'pivot',
  pivotMaxColumns: 'pivot',
  pivotPanelShow: 'pivot',
  rowGroupPanelShow: 'groupBar',
  cellSelection: 'cellSelection',
  cellSelectionSummary: 'cellSelection',
  contextMenu: 'contextMenu',
  getContextMenuItems: 'contextMenu',
  onCellContextMenu: 'contextMenu',
  columnChooser: 'columnMenu',
  columnMenuInsights: 'columnMenu',
  cardLayout: 'cardLayout',
  galleryLayout: 'cardLayout',
  layout: 'cardLayout',
  layoutToggle: 'cardLayout',
  rowDragManaged: 'rowDrag',
  onRowDragEnd: 'rowDrag',
  masterDetail: 'masterDetail',
  isRowMaster: 'masterDetail',
  detailRowHeight: 'masterDetail',
  detailCellRenderer: 'masterDetail',
  expandOnRowClick: 'masterDetail',
  onRowDetailToggled: 'masterDetail',
  find: 'find',
  findSearchValue: 'find',
  onFindChanged: 'find',
  serverSideDatasource: 'serverSide',
  paginationPageSizeSelector: 'pagination',
  filterPanel: 'filterPanel',
};

/**
 * Option values a module owns: option key -> value -> id of the module. A boolean value is
 * listed as `'true'` or `'false'`. Unlike an option in MODULE_OPTIONS, the option stays in the
 * grid's copy when the module is absent, and setting it to such a value warns (see
 * missingOptionValueModule): `rowModelType: 'serverSide'` without the server-side module keeps
 * the server-side row model, which loads no rows and shows the error overlay;
 * `pagination: true` without the pagination module still pages the rows (through the api and
 * the keyboard), but shows no pager.
 */
export const MODULE_OPTION_VALUES: Partial<Record<OptionKey, Readonly<Record<string, string>>>> = {
  rowModelType: { serverSide: 'serverSide' },
  pagination: { true: 'pagination' },
};

/**
 * The column definition keys a module owns: `ColDef` key -> id of the module. When the module
 * is absent, a column (or `defaultColDef`, or a column type) that sets one warns (see
 * missingColumnOptionModule) and the key does nothing: a `rowDrag` column shows no grip, a
 * `floatingFilter` column no floating filter.
 *
 * `filter` is not listed, although the filter popover module renders its button: the key also
 * says how the column filters, for the floating filters, the filter panel and the core's filter
 * model, so it takes effect without that module. A grid without it shows no filter buttons.
 */
export const MODULE_COLUMN_OPTIONS: Partial<Record<keyof ColDef<unknown>, string>> = {
  rowDrag: 'rowDrag',
  floatingFilter: 'floatingFilters',
};

/**
 * Fills `api` with a stub for every method in `methods` whose module is absent (`hasModule` is
 * false for its id) and that `api` does not have yet. A stub does nothing but return the
 * method's neutral value from `results` (undefined when it has none). In development, its first
 * call on this grid logs one warning that names the module. Call it before guardApi wraps the
 * api, so the stubs are guarded like every other method.
 *
 * `methods` and `results` default to the grid's own tables; tests pass their own.
 */
export function fillMissingFeatures(
  api: object,
  hasModule: (id: string) => boolean,
  methods: Partial<Record<string, string>> = MODULE_METHODS,
  results: Partial<Record<string, () => unknown>> = NEUTRAL_RESULTS,
): void {
  const target = api as Record<string, unknown>;
  /** The stubs that have warned on this grid: one warning per method and grid. */
  const warned = new Set<string>();
  for (const [name, id] of Object.entries(methods)) {
    if (id === undefined || hasModule(id) || name in target) continue;
    const result = results[name];
    target[name] = () => {
      if (!warned.has(name) && optionValidationEnabled()) {
        warned.add(name);
        console.warn(
          `[stramien] api.${name}() needs the "${id}" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component). The call does nothing.`,
        );
      }
      return result?.();
    };
  }
}

/**
 * The id of the absent module that owns option `key`, or undefined when the option belongs to
 * no module or its module is present. validate-options warns about an option of an absent
 * module that is set.
 *
 * `options` defaults to the grid's own table; tests pass their own.
 */
export function missingOptionModule(
  key: string,
  hasModule: (id: string) => boolean,
  options: Partial<Record<string, string>> = MODULE_OPTIONS,
): string | undefined {
  const id = Object.hasOwn(options, key) ? options[key] : undefined;
  return id !== undefined && !hasModule(id) ? id : undefined;
}

/**
 * The id of the absent module that owns value `value` of option `key`, or undefined when the
 * value belongs to no module or its module is present. validate-options warns about such a
 * value that is set.
 *
 * `values` defaults to the grid's own table; tests pass their own.
 */
export function missingOptionValueModule(
  key: string,
  value: unknown,
  hasModule: (id: string) => boolean,
  values: Partial<Record<string, Readonly<Record<string, string>>>> = MODULE_OPTION_VALUES,
): string | undefined {
  const owners = Object.hasOwn(values, key) ? values[key] : undefined;
  if (!owners || (typeof value !== 'string' && typeof value !== 'boolean')) return undefined;
  const listed = String(value);
  if (!Object.hasOwn(owners, listed)) return undefined;
  const id = owners[listed];
  return id !== undefined && !hasModule(id) ? id : undefined;
}

/**
 * The id of the absent module that owns column definition key `key`, or undefined when the key
 * belongs to no module or its module is present. validate-options warns about a column that
 * sets such a key.
 */
export function missingColumnOptionModule(
  key: string,
  hasModule: (id: string) => boolean,
): string | undefined {
  return missingOptionModule(key, hasModule, MODULE_COLUMN_OPTIONS);
}

/**
 * Deletes from `options`, a grid's own copy of its options, every option that `missingModule`
 * (the grid's own, see GridCore.missingModule) says belongs to an absent module, so the core
 * reads it as unset: such an option is ignored, as validate-options warns. Returns `options`.
 */
export function dropMissingOptions<T extends object>(
  options: T,
  missingModule: (key: string) => string | undefined,
): T {
  const target = options as Record<string, unknown>;
  for (const key of Object.keys(MODULE_OPTIONS)) {
    if (Object.hasOwn(target, key) && missingModule(key) !== undefined) delete target[key];
  }
  return options;
}

/**
 * Development only: restored state (`initialState` or `applyState`) for a feature whose module
 * is absent is dropped, with one warning per grid and state key, as for a column id that no
 * column has. `warned` is the grid's set of restored-state warnings.
 */
export function warnMissingState(
  source: string,
  key: string,
  id: string,
  warned: Set<string>,
): void {
  if (!optionValidationEnabled() || warned.has(`module:${key}`)) return;
  warned.add(`module:${key}`);
  console.warn(
    `[stramien] ${source}: the "${key}" state needs the "${id}" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component). The state is ignored.`,
  );
}

/**
 * A restored `layout` (`initialState` or `applyState`) as the grid takes it: as it is with the
 * card layout module; without it undefined, so the rows stay a table, with the warning of
 * warnMissingState for cards (a restored table changes nothing and does not warn).
 */
export function restoredLayout(
  source: string,
  layout: GridLayout | undefined,
  missingModule: (key: string) => string | undefined,
  warned: Set<string>,
): GridLayout | undefined {
  const id = missingModule('layout');
  if (layout === undefined || id === undefined) return layout;
  if (layout !== 'table') warnMissingState(source, 'layout', id, warned);
  return undefined;
}

/**
 * The column inference of a grid without the column inference module (`inferColumns`): a grid
 * without `columnDefs` shows no columns, and warns once in development. `resolve` returns the
 * same empty array each time, so only a change to or from `columnDefs` changes the columns.
 */
export function missingColumnInference<TData>(): ColumnInferencePort<TData> {
  const none: ColumnDefItem<TData>[] = [];
  let current: ColumnDefItem<TData>[] | null = null;
  let warned = false;
  return {
    get current() {
      return current;
    },
    resolve() {
      if (!warned && optionValidationEnabled()) {
        warned = true;
        console.warn(
          '[stramien] columnDefs is not set: picking the columns from the data needs the "inferColumns" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component), or set columnDefs. The grid shows no columns.',
        );
      }
      current = none;
      return none;
    },
    reset() {
      current = null;
    },
  };
}
