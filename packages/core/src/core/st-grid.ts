import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type {
  AggFunc,
  CellEditorType,
  CellRange,
  CellRangeParams,
  CellRangeSummary,
  CellValueChangedEvent,
  ColumnDefItem,
  ColumnFilterModel,
  ColumnInsights,
  ContextMenuBuiltInItem,
  ContextMenuItemDef,
  ContextMenuParams,
  CsvExportParams,
  CursorDatasource,
  ExcelExportParams,
  FillHandleOptions,
  FillOperationParams,
  FilterModel,
  FindChangedEvent,
  FindMatch,
  GlobalSearchConfig,
  GridApi,
  GridDensity,
  GridEventMap,
  GridEventSource,
  GridLayout,
  GridOptions,
  GridPlugin,
  GridPluginHost,
  GridPluginInstance,
  GridPluginToolbarItem,
  GridState,
  GridThemeMode,
  PartialGridState,
  PinnedDirection,
  PinnedSummaryConfig,
  PivotChangedEvent,
  RefreshCellsParams,
  ResolvedColDef,
  RowDataTransaction,
  RowDataTransactionResult,
  RowNode,
  ScrollAlign,
  ServerSideDatasource,
  SortModelItem,
  TreeExpansionChangedEvent,
  TreeExpansionChangeSource,
  VirtualizationConfig,
} from '../api/types.js';
import { spanOwnerIndex } from '../columns/col-span.js';
import { AUTO_GROUP_COL_ID, ColumnController } from '../columns/column-controller.js';
import { inferColumnDefs, inferredColumnsSignature } from '../columns/infer-columns.js';
import { normalizeEditorOptions, resolveCellEditor } from '../editing/cell-editors.js';
import {
  clipboardTextKey,
  getPasteNumberParser,
  normalizeShownText,
  parseClipboardTable,
  parsePastedDate,
  parsePastedNumber,
} from '../editing/clipboard.js';
import { fillSeries } from '../editing/fill-series.js';
import { type CellEditRecord, sameEditValue, UndoRedoStack } from '../editing/undo-redo-stack.js';
import {
  buildCsvString,
  buildHtmlTable,
  downloadBlob,
  downloadCsvFile,
  neutraliseClipboardText,
  stripFormulaGuard,
  toTsvField,
} from '../export/csv-exporter.js';
import { buildExcelFile, buildExcelFileCompressed, XLSX_MIME } from '../export/xlsx-exporter.js';
import { createTranslator, type Translate } from '../i18n/locale-text.js';
import {
  aggregate,
  averageForFormatter,
  isCountedCell,
  isNumericCell,
  roundAggregate,
} from '../pipeline/aggregate.js';
import {
  filterRowNodes,
  getCellSetKey,
  getFormattedCellValue,
  getRawCellValue,
  groupKeyLabel,
  matchesColumnFilter,
  normalizeFilterModel,
  parseLocalDate,
  resolveColumnFilterType,
  sameCellValue,
  setFieldValue,
} from '../pipeline/filter-engine.js';
import { buildPivotColumns, PIVOT_GROUP_COL_ID, type PivotBuild } from '../pipeline/pivot.js';
import { RowModel } from '../pipeline/row-model.js';
import { normalizeForSearch } from '../pipeline/search-query.js';
import type { TreeBuildConfig } from '../pipeline/tree-model.js';
import {
  ALL_ROWS_CHANGED,
  type CellChangePatch,
  type CellFlashDirection,
  DomRenderer,
  type ExportOutcome,
  type PinnedRenderRow,
  type RenderBodyMode,
} from '../renderer/dom-renderer.js';
import { getNumberFormat, isPlainNumberText } from '../values/cell-value.js';
import { countMatches, type FindActive, type FindCell, findIndexOf, findMatchAt } from './find.js';

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return false;
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (
      !Object.hasOwn(b, k) ||
      !Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
    ) {
      return false;
    }
  }
  return true;
}

/**
 * A copy of plain objects and arrays, nested ones too; other values (dates, class instances)
 * are kept as they are. The grid copies sort and filter models it takes and hands out, so that
 * an app changing its copy in place cannot change the grid's model behind its back.
 */
function copyPlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyPlain) as T;
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = copyPlain(v);
      return out as T;
    }
  }
  return value;
}

/** A copy of a filter model with every column filter normalised (see normalizeFilterModel). */
function normalizeFilters(model: FilterModel): FilterModel {
  const out: FilterModel = {};
  for (const [colId, m] of Object.entries(model)) {
    if (m) out[colId] = normalizeFilterModel(copyPlain(m));
  }
  return out;
}

/**
 * What changing an option through updateOptions does, at least:
 * - `data`: the rows change (row data, row ids, pinned rows).
 * - `columns`: the column set is rebuilt.
 * - `recompute`: the row pipeline (filter, sort, group, page) runs again.
 * - `render`: the grid re-renders from the current rows, without recomputing them.
 * - `appearance`: attributes and CSS variables on the grid root change.
 * - `lazy`: read when it is used (an event, an edit, a menu); nothing to redo, or a
 *   targeted refresh in updateOptions.
 * - `initOnly`: read when the grid is created only.
 */
export type OptionEffect =
  | 'data'
  | 'columns'
  | 'recompute'
  | 'render'
  | 'appearance'
  | 'lazy'
  | 'initOnly';

/**
 * The effect of every grid option (see OptionEffect). Exhaustive: a new GridOptions key
 * fails the typecheck until it is classified here. A `render` option needs nothing more:
 * updateOptions re-renders when one changes. A new `data`, `columns`, `recompute` or
 * `appearance` option also needs its handler in updateOptions, which applies it to the
 * controllers (often only when it matters, e.g. pivot options while pivoting). In
 * updateOptions `undefined` means the option goes back to its default.
 */
export const OPTION_EFFECT = {
  rowData: 'data',
  getRowId: 'data',
  pinnedTopRowData: 'data',
  pinnedBottomRowData: 'data',
  pinnedBottomSummary: 'data',

  columnDefs: 'columns',
  defaultColDef: 'columns',
  columnTypes: 'columns',
  rowSelection: 'columns',
  masterDetail: 'columns',
  rowNumbers: 'columns',
  autoGroupColumn: 'columns',

  rowModelType: 'recompute',
  serverSideDatasource: 'recompute',
  treeData: 'recompute',
  getDataPath: 'recompute',
  treeColumnId: 'recompute',
  groupDefaultExpanded: 'recompute',
  groupHideGroupedColumns: 'recompute',
  isExternalFilterPresent: 'recompute',
  doesExternalFilterPass: 'recompute',
  pivotMode: 'recompute',
  pivotRowTotals: 'recompute',
  pivotMaxColumns: 'recompute',
  quickFilterText: 'recompute',
  searchSyntax: 'recompute',
  // Numbers typed in the search read in the locale; cells show numbers in it
  locale: 'recompute',
  // The built-in texts are also cell text (booleanColumn labels, the blank group key), which
  // the quick filter, find and grouping read
  localeText: 'recompute',
  findSearchValue: 'recompute',
  pagination: 'recompute',
  paginationPageSize: 'recompute',
  responsivePinning: 'recompute',
  fitColumns: 'recompute',
  layout: 'recompute',
  galleryLayout: 'recompute',
  cardLayout: 'recompute',

  getRowHeight: 'render',
  getRowHref: 'render',
  allowedUrlSchemes: 'render',
  globalSearch: 'render',
  columnChooser: 'render',
  csvExport: 'render',
  excelExport: 'render',
  virtualization: 'render',
  detailRowHeight: 'render',
  detailCellRenderer: 'render',
  isRowMaster: 'render',
  expandOnRowClick: 'render',
  noRowsMessage: 'render',
  noMatchingRowsMessage: 'render',
  paginationPageSizeSelector: 'render',
  treeShowChildCount: 'render',
  treeIndentPx: 'render',
  treeExpandAllControl: 'render',
  treeToggleLabel: 'render',
  find: 'render',
  rowGroupPanelShow: 'render',
  pivotPanelShow: 'render',
  filterPanel: 'render',
  layoutToggle: 'render',
  // Read while rendering: the drag grips are disabled while the order is not the rows' own,
  // and the skeleton rows show while loading
  rowDragManaged: 'render',
  loadingSkeleton: 'render',

  theme: 'appearance',
  density: 'appearance',
  loading: 'appearance',
  rowHeight: 'appearance',
  headerHeight: 'appearance',
  ariaLabel: 'appearance',
  heightMode: 'appearance',
  maxHeight: 'appearance',
  stickyHeader: 'appearance',

  // getRowClass and rowClassRules refresh the row classes in place; plugins are synced;
  // cellSelection re-renders when it is switched on or off (not for a new equal config)
  getRowClass: 'lazy',
  rowClassRules: 'lazy',
  plugins: 'lazy',
  asyncTransactionWaitMillis: 'lazy',
  singleClickEdit: 'lazy',
  cellEditors: 'lazy',
  undoRedoCellEditing: 'lazy',
  undoRedoCellEditingLimit: 'lazy',
  cellSelection: 'lazy',
  cellSelectionSummary: 'lazy',
  columnMenuInsights: 'lazy',
  truncatedTextTooltip: 'lazy',
  copyHtml: 'lazy',
  clipboardSanitizeFormulas: 'lazy',
  contextMenu: 'lazy',
  getContextMenuItems: 'lazy',
  enableCellChangeFlash: 'lazy',
  animateRows: 'lazy',
  componentMountAdapter: 'lazy',
  rowsNearEndThreshold: 'lazy',
  onGridReady: 'lazy',
  onRowClicked: 'lazy',
  onCellClicked: 'lazy',
  onRowDragEnd: 'lazy',
  onCellContextMenu: 'lazy',
  onCellValueChanged: 'lazy',
  onSelectionChanged: 'lazy',
  onSortChanged: 'lazy',
  onFilterChanged: 'lazy',
  onColumnResized: 'lazy',
  onColumnMoved: 'lazy',
  onColumnPinned: 'lazy',
  onColumnVisibilityChanged: 'lazy',
  onPaginationChanged: 'lazy',
  onStateChanged: 'lazy',
  onRowDetailToggled: 'lazy',
  onTreeNodeToggled: 'lazy',
  onTreeExpansionChanged: 'lazy',
  onPivotChanged: 'lazy',
  onFindChanged: 'lazy',
  onCellSelectionChanged: 'lazy',
  onModelUpdated: 'lazy',
  onThemeChanged: 'lazy',
  onLocaleTextChanged: 'lazy',
  onRowsNearEnd: 'lazy',

  initialState: 'initOnly',
  initialSortModel: 'initOnly',
  initialFilterModel: 'initOnly',
} as const satisfies Record<keyof GridOptions, OptionEffect>;

type OptionKey = keyof typeof OPTION_EFFECT;

/** The options of one effect class, in table order. */
function optionKeys<E extends OptionEffect>(
  effect: E,
): { [K in OptionKey]: (typeof OPTION_EFFECT)[K] extends E ? K : never }[OptionKey][] {
  return (Object.keys(OPTION_EFFECT) as OptionKey[]).filter(
    (key) => OPTION_EFFECT[key] === effect,
  ) as never;
}

/** Options the renderer reads on every render: a change re-renders without recomputing. */
const RENDER_OPTION_KEYS = optionKeys('render');

/**
 * The `data` and `recompute` options that leave the text of every cell as it is: the pinned
 * rows (shown above and below the rows, never searched), the search input, the app's external
 * filter, paging and layout. They change which rows show, not what a row reads.
 */
const KEEPS_CELL_TEXT: ReadonlySet<string> = new Set<OptionKey>([
  'pinnedTopRowData',
  'pinnedBottomRowData',
  'pinnedBottomSummary',
  'quickFilterText',
  'findSearchValue',
  'searchSyntax',
  'isExternalFilterPresent',
  'doesExternalFilterPass',
  'groupDefaultExpanded',
  'pagination',
  'paginationPageSize',
  'responsivePinning',
  'fitColumns',
  'layout',
  'galleryLayout',
  'cardLayout',
]);

/**
 * The config objects updateOptions compares by their contents, as their handlers do: a fresh
 * equal object (an inline prop) changes nothing. Other options compare by identity, so a new
 * rowData array of rows changed in place is still read again.
 */
const COMPARED_BY_CONTENTS: ReadonlySet<string> = new Set<OptionKey>([
  'defaultColDef',
  'columnTypes',
  'rowSelection',
  'rowNumbers',
  'autoGroupColumn',
  'localeText',
]);

/**
 * Whether a new value of option `key` can change what cells read (data, columns, the locale
 * and its texts, grouping and pivoting), so each row's cached quick-filter text and the
 * columns' distinct values must be built again. `render`, `appearance` and `lazy` options
 * (row classes, theme, cellSelection, event handlers) never do.
 */
function changesCellText(key: string, next: unknown, prev: unknown): boolean {
  const effect: OptionEffect | undefined = (OPTION_EFFECT as Record<string, OptionEffect>)[key];
  if (effect !== 'data' && effect !== 'columns' && effect !== 'recompute') return false;
  if (KEEPS_CELL_TEXT.has(key) || Object.is(next, prev)) return false;
  // false, null and undefined all mean "not set" (no selection, no row numbers)
  if (COMPARED_BY_CONTENTS.has(key)) return !(!next && !prev) && !shallowEqual(next, prev);
  return true;
}

/** Every option name, for the development-time check of unknown options. */
const KNOWN_OPTION_KEYS: ReadonlySet<string> = new Set(Object.keys(OPTION_EFFECT));

/** A fill value as text, for a column of another type (dates as `YYYY-MM-DD`). */
function fillValueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value);
}

/** Cell values and data objects of all rows, captured before a data update. */
interface CellSnapshot<TData> {
  /** Column ids, in the order of each row's `values`. */
  colIds: string[];
  rows: Map<string, { data: TData; values: unknown[] }>;
}

/**
 * A data update that changes more cells than this stops comparing and refreshes every
 * rendered cell instead, without change flashes. Listing every change of a large data set
 * costs far more than redrawing the rows on screen. Rows that are only new objects (a refetch)
 * do not count, so a refetch that changes a few values still flashes them.
 */
export const MAX_DIFFED_CHANGES = 20_000;

/** The find matches of a row without any, shared by every such row. */
const NO_FIND_CELLS: readonly FindCell[] = Object.freeze([]);

function normalizeVirtualization(
  input?: boolean | VirtualizationConfig,
): Required<VirtualizationConfig> {
  if (input === false) {
    return { enabled: false, overscan: 8, threshold: 60, columns: false };
  }
  if (input === true || input === undefined) {
    return { enabled: true, overscan: 8, threshold: 60, columns: true };
  }
  return {
    enabled: input.enabled ?? true,
    overscan: Math.max(1, input.overscan ?? 8),
    threshold: Math.max(0, input.threshold ?? 60),
    columns: input.columns ?? true,
  };
}

import { isUtilityColumn } from '../columns/utility-columns.js';
import {
  normalizeSelectionConfig,
  SelectionController,
} from '../selection/selection-controller.js';
import { EventBus } from '../state/event-bus.js';
import { normalizeStateWithWarning } from '../state/normalize-state.js';
import { isSafeNavigationUrl } from '../values/url-safety.js';
import {
  optionValidationEnabled,
  validateColumnDefs,
  validateColumnFilter,
  validateColumnIds,
  validateFilterModel,
  validateGridOptions,
  validateSortModel,
} from './validate-options.js';

function normalizeGlobalSearch(
  input: boolean | GlobalSearchConfig | undefined,
  t: Translate,
): Required<GlobalSearchConfig> | null {
  if (!input) return null;
  const config = input === true ? {} : input;
  return {
    enabled: config.enabled ?? true,
    placeholder: config.placeholder ?? t('searchPlaceholder'),
    debounceMs: config.debounceMs ?? 150,
    showResultCount: config.showResultCount ?? true,
    ariaLabel: config.ariaLabel ?? t('searchLabel'),
  };
}

/**
 * The `GridOptions` handler that goes with each grid event. Typed so that a new event without
 * its `on*` option (or with a misspelled one) does not compile.
 */
const EVENT_OPTION = {
  gridReady: 'onGridReady',
  modelUpdated: 'onModelUpdated',
  themeChanged: 'onThemeChanged',
  localeTextChanged: 'onLocaleTextChanged',
  rowClicked: 'onRowClicked',
  cellClicked: 'onCellClicked',
  cellContextMenu: 'onCellContextMenu',
  rowDragEnd: 'onRowDragEnd',
  selectionChanged: 'onSelectionChanged',
  sortChanged: 'onSortChanged',
  filterChanged: 'onFilterChanged',
  columnResized: 'onColumnResized',
  columnMoved: 'onColumnMoved',
  columnPinned: 'onColumnPinned',
  columnVisibilityChanged: 'onColumnVisibilityChanged',
  paginationChanged: 'onPaginationChanged',
  cellValueChanged: 'onCellValueChanged',
  stateChanged: 'onStateChanged',
  rowDetailToggled: 'onRowDetailToggled',
  treeNodeToggled: 'onTreeNodeToggled',
  cellSelectionChanged: 'onCellSelectionChanged',
  treeExpansionChanged: 'onTreeExpansionChanged',
  pivotChanged: 'onPivotChanged',
  findChanged: 'onFindChanged',
  rowsNearEnd: 'onRowsNearEnd',
} as const satisfies {
  [K in keyof GridEventMap]: `on${Capitalize<K>}` & keyof GridOptions;
};

/**
 * API methods that only read: they keep answering after `destroy()` (from the released, empty
 * data), without a warning. Every other method becomes a no-op. Keep in step with
 * {@link isReadMethod}.
 */
type ReadMethodName =
  | `get${string}`
  | `is${string}`
  | `has${string}`
  | `can${string}`
  | 'doesRowPassExternalFilter'
  | 'findGetTotalMatches'
  | 'findGetActiveMatch';

function isReadMethod(name: string): boolean {
  return (
    /^(get|is|has|can)[A-Z]/.test(name) ||
    name === 'doesRowPassExternalFilter' ||
    name === 'findGetTotalMatches' ||
    name === 'findGetActiveMatch'
  );
}

/**
 * What each API method that is not a read and returns something gives after `destroy()`.
 * Typed so that a new method with a result does not compile without its empty value.
 */
type ClosedApiResults<TData> = {
  [K in keyof GridApi<TData> as K extends ReadMethodName | 'destroy'
    ? never
    : ReturnType<GridApi<TData>[K]> extends void
      ? never
      : K]: () => ReturnType<GridApi<TData>[K]>;
};

/** A cell value about to be written. */
interface PendingCellChange<TData> {
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, unknown>;
  oldValue: unknown;
  newValue: unknown;
  /** The undo record this change replays (undo/redo), to note the value written back. */
  record?: CellEditRecord;
  /** Set once applied: the cell value read back after the write. */
  written?: unknown;
}

export class StramienGridCore<TData = Record<string, unknown>> {
  private options: GridOptions<TData>;
  private readonly eventBus = new EventBus<GridEventMap<TData>>();
  /** Selected block of body cells (`cellSelection`): fixed corner and moving corner. */
  /** Columns picked from the data (no `columnDefs`), with their signature. */
  /** `layout`, or the user's choice from `layoutToggle`. */
  private layout: GridLayout = 'table';
  private inferredColumns: { signature: string; defs: ColumnDefItem<TData>[] } | null = null;
  private cellRange: { anchor: GridFocusPosition; focus: GridFocusPosition } | null = null;
  /**
   * The text of the grid's last copy (as {@link clipboardTextKey}), whether it starts with a
   * header row, and per copied cell (by body row, then column) whether it was a number written
   * as `String(value)`, so that pasting that text back reads those numbers as written rather
   * than in the locale.
   */
  private lastCopy: { key: string; headerRow: boolean; plain: boolean[][] } | null = null;
  /** Built-in text, with the `localeText` overrides. */
  private readonly t: Translate = createTranslator(() => this.options.localeText);
  private readonly columnController = new ColumnController<TData>();
  private readonly rowModel = new RowModel<TData>();
  private readonly selectionController = new SelectionController<TData>();
  private readonly undoRedoStack: UndoRedoStack;
  private readonly renderer: DomRenderer<TData>;

  private sortModel: SortModelItem[] = [];
  private filterModel: FilterModel = {};
  /** The `source` of the sort, filter and column events fired now (see withSource). */
  private changeSource: GridEventSource = 'api';
  private quickFilterText = '';
  private theme: GridThemeMode = 'auto';
  private density: GridDensity = 'default';
  private loading = false;
  private errorMessage: string | null = null;
  private serverDatasource: ServerSideDatasource<TData> | CursorDatasource<TData> | null = null;
  /** Cursor datasource: where the next page starts, and its loading state. */
  private cursorNext: string | null = null;
  private cursorHasMore = false;
  /**
   * The request for more rows on scroll in flight: a next cursor page, or a next block of an
   * offset datasource without pagination.
   */
  private cursorLoadingMore = false;
  private cursorMoreController: AbortController | null = null;
  /** Offset datasource without pagination: the `startRow` of the next block, and whether one follows. */
  private offsetNextRow = 0;
  private offsetHasMore = false;
  private activeAbortController: AbortController | null = null;
  private serverRequestSeq = 0;
  private expandedRowIds = new Set<string>();
  private treeExpandedOverrides = new Map<string, boolean>();
  private treeExpandAllMode: 'all' | 'none' | null = null;
  private treeFilterCollapsedIds = new Set<string>();
  /** The group columns the tree expansion state belongs to (see syncRowGroupState). */
  private rowGroupKey = '';
  /** Reasons already warned about for ignored row grouping (once per grid). */
  private readonly rowGroupWarnings = new Set<'treeData' | 'serverSide'>();
  /** The pivot columns of the last build, kept while their signature holds. */
  private pivotBuild: PivotBuild<TData> | null = null;
  /** Set when a recompute generated different pivot columns: the header must render again. */
  private pivotColumnsChanged = false;
  private pivotDropWarned = false;
  /** Set once a `getRowHref` URL with an unsafe scheme was ignored and warned about. */
  private unsafeRowHrefWarned = false;
  /** The column objects the pivot build used: new definitions replace them. */
  private pivotSources: ResolvedColDef<TData, unknown>[] = [];
  private pinnedTopRows: TData[] = [];
  private pinnedBottomRows: TData[] = [];
  private destroyed = false;
  /** Set when `destroy()` has finished: from then on API calls other than reads are no-ops. */
  private apiClosed = false;
  private apiClosedWarned = false;
  /**
   * True until the constructor has fired `gridReady`. Events raised while the grid is being
   * built wait in `heldEvents` and fire right after `gridReady`, so that event comes first.
   */
  private constructing = true;
  private heldEvents: (() => void)[] = [];
  /** The `gridReady` payload once it is fired, for `api.on('gridReady')` added later. */
  private readyPayload: GridEventMap<TData>['gridReady'] | null = null;
  /**
   * A restored page of client-side rows (`initialState` or `applyState`), applied after the
   * rows are next filtered and sorted. It waits while the grid has no rows, so a page restored
   * before the data loads is not lost; changing the page or the filters drops it.
   */
  private pendingPage: number | undefined;
  /** Warnings about invalid restored state given so far, so each is given once. */
  private readonly stateWarnings = new Set<string>();
  /** `ColDef.refreshInterval` timers: interval → column ids, and their timer handles. */
  private refreshColumns = new Map<number, Set<string>>();
  private refreshTimers: ReturnType<typeof setInterval>[] = [];
  private refreshSignature = '';
  private pluginEntries = new Map<
    string,
    {
      plugin: GridPlugin<TData>;
      instance: GridPluginInstance<TData>;
      imperative: boolean;
      /** The `registerPlugin` call that owns the entry; its unregister function checks it. */
      registration: object | null;
    }
  >();
  /** `applyTransactionAsync` queue, and the timer that applies it. */
  private asyncQueue: Array<{
    tx: RowDataTransaction<TData>;
    callback?: (result: RowDataTransactionResult<TData>) => void;
  }> = [];
  private asyncTimer: ReturnType<typeof setTimeout> | null = null;
  /** Row count `onRowsNearEnd` last fired for (-1: not fired since the data was set). */
  private rowsNearEndFiredCount = -1;
  private readonly onAsyncVisibilityChange = () => {
    if (document.visibilityState === 'visible') this.flushAsyncTransactions();
  };
  private readonly onVisibilityChange = () => {
    if (document.visibilityState !== 'visible' || this.refreshColumns.size === 0) return;
    // Catch up on the ticks skipped while hidden
    const all = new Set<string>();
    for (const ids of this.refreshColumns.values()) for (const id of ids) all.add(id);
    this.refreshTickingColumns(all);
  };

  /**
   * Re-renders `refreshInterval` columns whose cells read the clock, after dropping every
   * per-row text cache those cells feed: the quick filter, the set filter values and the
   * find counts. The interval tick and the catch-up after a hidden page both go through here.
   */
  private refreshTickingColumns(ids: ReadonlySet<string>): void {
    // A ticking formatter (a countdown, "5 minutes ago") changes the searched text too
    this.rowModel.quickFilterCache.clear();
    this.rowModel.invalidateDistinctValues(ids);
    // The cells read the clock: cached find counts are stale
    this.findCacheKey = '';
    this.renderer.refreshCells(undefined, ids);
  }

  readonly api: GridApi<TData>;

  constructor(container: HTMLElement, options: GridOptions<TData>) {
    // Development only: warns about misconfigurations TypeScript would catch
    validateGridOptions(options, options, KNOWN_OPTION_KEYS);
    this.options = { ...options };
    this.pivotModeOption = options.pivotMode;
    this.undoRedoStack = new UndoRedoStack(options.undoRedoCellEditingLimit ?? 50);
    // Restored state often comes from JSON.parse: drop what is invalid instead of throwing
    const initialState = normalizeStateWithWarning(options.initialState, this.stateWarnings);
    this.sortModel = copyPlain(initialState.sortModel ?? options.initialSortModel ?? []);
    this.filterModel = initialState.filterModel
      ? normalizeFilters(initialState.filterModel)
      : options.initialFilterModel
        ? normalizeFilters(options.initialFilterModel)
        : {};
    this.quickFilterText = initialState.quickFilterText ?? options.quickFilterText ?? '';
    this.layout = initialState.layout ?? options.layout ?? 'table';
    this.theme = options.theme ?? 'auto';
    this.density = options.density ?? 'default';
    this.loading = options.loading ?? false;
    this.serverDatasource = options.serverSideDatasource ?? null;
    this.pinnedTopRows = options.pinnedTopRowData ? [...options.pinnedTopRowData] : [];
    this.pinnedBottomRows = options.pinnedBottomRowData ? [...options.pinnedBottomRowData] : [];

    this.api = this.createApi();

    this.selectionController.setConfig(normalizeSelectionConfig(options.rowSelection));
    this.columnController.setResponsivePinning(options.responsivePinning);
    this.columnController.setFitColumns(Boolean(options.fitColumns));
    this.syncAutoGroupConfig();
    this.columnController.setRowNumbers(this.options.rowNumbers);
    this.columnController.setColumnDefs(
      this.resolveColumnDefs(),
      options.defaultColDef,
      this.selectionController.getConfig(),
      Boolean(options.masterDetail),
      options.columnTypes,
    );
    if (initialState.columns) {
      this.columnController.applyColumnState(initialState.columns);
    }

    if (initialState.rowGroupColumns) {
      this.columnController.setRowGroupColumns(initialState.rowGroupColumns);
    }
    if (initialState.pivot) {
      this.options.pivotMode = Boolean(initialState.pivot.mode);
      this.columnController.setPivotColumns(initialState.pivot.columns ?? []);
    }

    this.rowModel.setMode(options.rowModelType ?? 'clientSide');
    this.rowModel.setSearchSyntax(options.searchSyntax !== false);
    this.rowModel.setLocale(options.locale);
    this.syncRowGroupEnv();
    this.selectionController.setRetainMissing(this.rowModel.getMode() === 'serverSide');
    this.rowModel.configurePagination(
      Boolean(options.pagination) && !this.isCursorSource(),
      initialState.pagination?.pageSize ?? options.paginationPageSize ?? 25,
    );
    const initialPage = initialState.pagination?.currentPage;
    if (initialPage) {
      // Client-side rows are paged once they are filtered and sorted (see pendingPage)
      if (this.rowModel.getMode() === 'clientSide') this.pendingPage = initialPage;
      else this.rowModel.setCurrentPage(initialPage);
    }
    if (this.rowModel.getMode() === 'clientSide') {
      this.rowModel.setRowData(
        options.rowData ?? [],
        options.getRowId,
        this.selectionController.getSelectedIds(),
      );
    }

    this.renderer = new DomRenderer<TData>(container, {
      getApi: () => this.api,
      translate: this.t,
      getColumnsByZone: () => this.columnController.getDisplayedColumnsByZone(),
      getHeaderGroupRows: () => this.columnController.getHeaderGroupRows(),
      getDisplayedColumnsFlat: () => this.columnController.getDisplayedColumnsFlat(),
      getAllColumns: () => this.columnController.getAllColumns(),
      hasAutoHeightColumns: () => this.columnController.hasAutoHeightColumns(),
      getDisplayedRows: () => this.rowModel.getDisplayedNodes(),
      getPinnedTopRows: () => this.buildPinnedTopRenderRows(),
      getPinnedBottomRows: () => this.buildPinnedBottomRenderRows(),
      getFilteredRowCount: () => this.rowModel.getFilteredCount(),
      getVisibleRowCount: () => this.rowModel.getVisibleRowCount(),
      getTotalRowCount: () => this.rowModel.getTotalCount(),
      isTreeDataEnabled: () => this.isHierarchyActive(),
      isRowGroupingActive: () => this.isRowGroupingActive(),
      canRowGroup: () => !this.options.treeData && this.rowModel.getMode() === 'clientSide',
      getRowGroupColumnIds: () => this.columnController.getRowGroupColumnIds(),
      isColumnGroupHidden: (colId) => this.columnController.isGroupHidden(colId),
      onSetRowGroupColumns: (colIds) => this.api.setRowGroupColumns(colIds),
      isPivotMode: () => Boolean(this.options.pivotMode),
      getPivotColumnIds: () => this.columnController.getPivotColumnIds(),
      onSetPivotColumns: (colIds) => this.api.setPivotColumns(colIds),
      onSetPivotMode: (pivotMode) => this.api.setPivotMode(pivotMode),
      getGroupBar: () => {
        if (this.options.treeData || this.rowModel.getMode() !== 'clientSide') return null;
        const rowsShow = this.options.rowGroupPanelShow ?? 'never';
        const pivotShow = this.options.pivotPanelShow ?? 'never';
        const pivot =
          pivotShow === 'always' || (pivotShow === 'onlyWhenPivoting' && !!this.options.pivotMode);
        const rows =
          pivot ||
          rowsShow === 'always' ||
          (rowsShow === 'onlyWhenGrouping' &&
            this.columnController.getRowGroupColumnIds().length > 0);
        return rows ? { rows, pivot } : null;
      },
      onSetColumnAggFunc: (colId, aggFunc) => this.api.setColumnAggFunc(colId, aggFunc),
      getTreeColumnId: () => this.resolveTreeColumnId(),
      getTreeShowChildCount: () => this.options.treeShowChildCount !== false,
      getTreeIndentPx: () => this.options.treeIndentPx ?? 22,
      getTreeToggleLabel: () => this.options.treeToggleLabel,
      isSingleClickEdit: (col) => col.singleClickEdit ?? this.options.singleClickEdit ?? false,
      onToggleTreeNodeExpanded: (rowId) => this.api.toggleTreeNodeExpanded(rowId),
      getTreeExpandAllControl: () => this.resolveTreeExpandAllControl(),
      isCellSelectionEnabled: () => Boolean(this.options.cellSelection),
      beforeRender: () => this.syncFindIfStale(),
      getFillHandleDirection: () => {
        const cfg = this.fillHandleConfig();
        return cfg ? (cfg.direction ?? 'xy') : null;
      },
      onFillRange: (source, target, alt) => this.applyFill(source, target, alt),
      getFindSearchValue: () => this.findQuery,
      getFindBarConfig: () => {
        const cfg = this.options.find;
        return cfg ? (typeof cfg === 'object' ? cfg : {}) : null;
      },
      onFindInput: (text) => this.setFindQuery(text),
      onFindNext: () => this.stepFind(1),
      onFindPrevious: () => this.stepFind(-1),
      hasColSpanColumns: () =>
        this.columnController.getDisplayedColumnsFlat().some((c) => c.colSpan !== undefined),
      isRowNumberCellSelection: () => {
        const cfg = this.options.rowNumbers;
        return Boolean(cfg) && !(typeof cfg === 'object' && cfg.suppressCellSelectionIntegration);
      },
      getCellRangeBounds: () => this.getCellRangeBounds(),
      onSetCellRange: (anchor, focus) => this.setCellRangeInternal(anchor, focus),
      onClearCellRange: () => this.setCellRangeInternal(null),
      onPasteCells: (text, focused) => this.handlePaste(text, focused),
      getTreeExpandAllState: () => this.getTreeExpandAllState(),
      onExpandAllTreeNodes: () => this.api.expandAllTreeNodes(),
      onCollapseAllTreeNodes: () => this.api.collapseAllTreeNodes(),
      onSetTreeNodeExpanded: (rowId, expanded) => this.api.setTreeNodeExpanded(rowId, expanded),
      getSortModel: () => this.sortModel,
      getFilterModel: () => this.filterModel,
      getQuickFilterText: () => this.quickFilterText,
      getLocale: () => this.options.locale,
      getGlobalSearchConfig: () => normalizeGlobalSearch(this.options.globalSearch, this.t),
      getColumnChooserEnabled: () => Boolean(this.options.columnChooser),
      getCsvExportEnabled: () => Boolean(this.options.csvExport),
      getExcelExportEnabled: () => Boolean(this.options.excelExport),
      getVirtualizationConfig: () => normalizeVirtualization(this.options.virtualization),
      getRowHeight: (node) => {
        const fn = this.options.getRowHeight;
        if (!fn || node.isGroupRow) return undefined;
        const h = fn({ data: node.data, node, api: this.api });
        return typeof h === 'number' && Number.isFinite(h) && h > 0 ? Math.round(h) : undefined;
      },
      hasRowHeightCallback: () => Boolean(this.options.getRowHeight),
      getRowHref: (node) => this.rowHref(node),
      getRowLinkColumnId: () => this.rowLinkColumnId(),
      onOpenRowInNewTab: (node) => {
        const href = this.rowHref(node);
        if (href) this.openInNewTab(href);
      },
      getRowHeightPx: () =>
        this.options.rowHeight ??
        (this.density === 'compact' ? 30 : this.density === 'comfortable' ? 44 : 40),
      getDetailRowHeight: () => this.options.detailRowHeight,
      getDetailCellRenderer: () => this.options.detailCellRenderer,
      isExpandOnRowClick: () => Boolean(this.options.masterDetail && this.options.expandOnRowClick),
      isRowMaster: (node) => this.isMasterRow(node),
      isRowExpanded: (rowId) => this.expandedRowIds.has(rowId),
      hasExpandedRows: () => this.expandedRowIds.size > 0,
      onToggleRowExpanded: (rowId) => this.api.toggleRowExpanded(rowId),
      getSelectionConfig: () => this.selectionController.getConfig(),
      getHeaderCheckboxState: () =>
        this.selectionController.getHeaderCheckboxState(this.getSelectionScopeNodes()),
      getPaginationState: () => this.rowModel.getPaginationState(),
      getPageSizeSelector: () =>
        this.options.paginationPageSizeSelector !== undefined
          ? this.options.paginationPageSizeSelector
          : [10, 25, 50, 100],
      getDistinctValues: (colId) => {
        const col = this.columnController.getColumn(colId);
        if (!col) return [];
        const fv = col.filterValues;
        if (Array.isArray(fv)) return fv;
        // The row model's cached list, not a copy: only the app's own function gets one
        const values = this.rowModel.getDistinctValues(
          col,
          this.api,
          Boolean(this.options.treeData),
        );
        return typeof fv === 'function'
          ? fv({ values: [...values], colDef: col, api: this.api })
          : values;
      },
      getGroupKeyLabel: (node) => this.groupRowLabel(node),
      getMountAdapter: () => this.options.componentMountAdapter,
      getLoading: () => this.loading,
      getErrorMessage: () => this.errorMessage,
      getNoRowsMessage: () => this.options.noRowsMessage ?? this.t('noRows'),
      getNoMatchingRowsMessage: () =>
        this.options.noMatchingRowsMessage ?? this.t('noMatchingRows'),
      isCellEditable: (node, colDef) => this.isCellEditable(node, colDef),
      onQuickFilterInput: (text) => this.withSource('ui', () => this.api.setQuickFilter(text)),
      onToggleSort: (colId, multiSort) =>
        this.withSource('ui', () => this.api.toggleColumnSort(colId, multiSort)),
      onColumnFilterChange: (colId, model) =>
        this.withSource('ui', () => this.api.setColumnFilter(colId, model)),
      onClearAllFilters: () => this.withSource('ui', () => this.api.clearAllFilters()),
      onExportCsv: () => {
        const cfg = typeof this.options.csvExport === 'object' ? this.options.csvExport : undefined;
        return this.exportCsv(cfg);
      },
      onExportExcel: () => {
        const cfg =
          typeof this.options.excelExport === 'object' ? this.options.excelExport : undefined;
        // A failure is already logged; the renderer announces it and handles the rejection
        return this.exportExcel(cfg);
      },
      isExportOnlySelected: (kind) => {
        const cfg = kind === 'csv' ? this.options.csvExport : this.options.excelExport;
        return typeof cfg === 'object' && cfg !== null && Boolean(cfg.onlySelected);
      },
      onResetState: () => this.api.resetState(),
      onRetryServerSide: () => this.api.refreshServerSide(),
      onCommitCellEdit: (rowId, colId, value, textEditorType) =>
        this.handleCommitCellEdit(rowId, colId, value, textEditorType),
      resolveCellEditor: (node, colDef) =>
        resolveCellEditor(node, colDef, {
          api: this.api,
          registry: this.options.cellEditors,
          mountAdapter: this.options.componentMountAdapter,
        }),
      onCopy: (rowIndex, colIndex) => this.handleCopy(rowIndex, colIndex),
      onContextMenuCopy: (rowIndex, colIndex, withHeaders) =>
        this.handleCopy(rowIndex, colIndex, { fromMenu: true, withHeaders }),
      getPluginToolbarItems: () => this.collectPluginToolbarItems(),
      getRowClasses: (node, rowIndex) => this.resolveRowClasses(node, rowIndex),
      isLoadingSkeleton: () => this.options.loadingSkeleton !== false,
      isAnimateRows: () => this.options.animateRows !== false,
      getRowDragBlockedReason: () => this.rowDragBlockedReason(),
      getViewLayout: () => {
        const c = this.options.cardLayout;
        const card = typeof c === 'object' ? c : {};
        const g = this.options.galleryLayout ?? {};
        return {
          mode: this.layout,
          breakpoint: c ? Math.max(0, card.breakpoint ?? 600) : null,
          fields: Math.max(0, Math.floor(card.fields ?? 5)),
          galleryFields: Math.max(0, Math.floor(g.fields ?? 3)),
          minCardWidth: Math.max(120, g.minCardWidth ?? 220),
          imageHeight: Math.max(40, g.imageHeight ?? 150),
          hierarchical: Boolean(this.options.treeData) || this.isRowGroupingActive(),
        };
      },
      getFilterPanelConfig: () => {
        const f = this.options.filterPanel;
        if (!f) return null;
        const cfg = typeof f === 'object' ? f : {};
        return { position: cfg.position ?? 'left', open: cfg.open ?? true };
      },
      getFilterPanelColumns: () => this.filterPanelColumns(),
      getFacetValues: (colIds) => this.computeFacetValues(colIds),
      getLayoutToggle: () => {
        const t = this.options.layoutToggle;
        if (!t) return null;
        return Array.isArray(t) ? t : ['table', 'gallery'];
      },
      getLayout: () => this.layout,
      onSetLayout: (layout) => this.api.setLayout(layout),
      onCardLayoutChange: (on) => {
        this.columnController.setForcePinningCollapsed(on);
      },
      onSetSortModel: (model) => this.withSource('ui', () => this.api.setSortModel(model)),
      onRowDragEnd: (rowId, fromIndex, toIndex) => this.handleRowDragEnd(rowId, fromIndex, toIndex),
      getCellRangeSummary: () =>
        this.options.cellSelectionSummary === false ? null : this.computeCellRangeSummary(),
      isCellRangeSummaryEnabled: () => this.isCellRangeSummaryEnabled(),
      getColumnInsights: (colId) =>
        this.options.columnMenuInsights === false ? null : this.computeColumnInsights(colId),
      isTruncatedTextTooltipEnabled: () => this.options.truncatedTextTooltip !== false,
      getContextMenuItems: (node, colDef, rowIndex) =>
        this.resolveContextMenuItems(node, colDef, rowIndex),
      onCellContextMenu: (node, colDef, rowIndex, event) => {
        const payload = {
          api: this.api,
          node,
          data: node.data,
          colDef,
          value: getRawCellValue(node, colDef, this.api),
          rowIndex,
          event,
        };
        this.emit('cellContextMenu', payload);
      },
      onUndo: () => this.api.undoCellEditing(),
      onRedo: () => this.api.redoCellEditing(),
      onRowClick: (node, event) => this.handleRowClick(node, event),
      onCellClick: (node, colDef, value, event) => {
        const payload = {
          api: this.api,
          node,
          data: node.data,
          colDef,
          value,
          rowIndex: node.rowIndex,
          event,
        };
        this.emit('cellClicked', payload);
      },
      onToggleRowSelection: (node, shiftKey) => this.handleToggleRowSelection(node, shiftKey),
      onToggleHeaderCheckbox: () => this.handleToggleHeaderCheckbox(),
      onResizeColumn: (colId, width, finished) =>
        this.withSource('ui', () => this.api.setColumnWidth(colId, width, finished)),
      onAutoSizeColumn: (colId) => this.withSource('ui', () => this.api.autoSizeColumn(colId)),
      onMoveColumn: (colId, toIndex, pinned) =>
        this.withSource('ui', () => this.api.moveColumn(colId, toIndex, pinned)),
      previewColumnMove: (colId, toIndex, pinned) =>
        this.columnController.previewMove(colId, toIndex, pinned),
      isPinningCollapsed: () => this.columnController.isPinningCollapsed(),
      onPinColumn: (colId, pinned) =>
        this.withSource('ui', () => this.api.setColumnPinned(colId, pinned)),
      onSetColumnVisible: (colId, visible) =>
        this.withSource('ui', () => this.api.setColumnVisible(colId, visible)),
      onSizeColumnsToFit: () => this.api.sizeColumnsToFit(),
      onGoToPage: (page) => this.api.goToPage(page),
      onSetPageSize: (size) => this.api.setPageSize(size),
      onVisibleRowsEnd: (lastVisibleRowIndex, rowCount) =>
        this.handleVisibleRowsEnd(lastVisibleRowIndex, rowCount),
      wantsVisibleRowsEnd: () =>
        !this.destroyed &&
        (this.loadsMoreOnScroll() ||
          (!this.options.pagination &&
            this.rowModel.getMode() === 'clientSide' &&
            (Boolean(this.options.onRowsNearEnd) || this.eventBus.hasListeners('rowsNearEnd')))),
      onRetryLoadMore: () => this.loadMoreRows(),
      onViewportResize: () => {
        // The width columns can fill: without the pinned zones' borders and a scrollbar
        const width = this.renderer.getColumnFitWidth();
        const { widthsChanged, zonesChanged } = this.columnController.setViewportWidth(width);
        if (zonesChanged) {
          this.renderer.renderAll();
        } else if (widthsChanged) {
          this.renderer.updateColumnWidthsOnly();
        }
      },
    });

    this.applyAppearance();

    const initialWidth = this.renderer.getColumnFitWidth();
    if (initialWidth > 0) {
      this.columnController.setViewportWidth(initialWidth);
    }

    this.recomputeAndRender();
    if (options.findSearchValue) this.setFindQuery(options.findSearchValue);

    if (options.plugins && options.plugins.length > 0) {
      this.syncOptionPlugins(options.plugins);
    }

    if (this.rowModel.getMode() === 'serverSide' && this.serverDatasource) {
      void this.fetchServerSideRows();
    }

    const initialSource = options.initialState
      ? 'initialState'
      : options.initialSortModel
        ? 'initialSortModel'
        : 'initialFilterModel';
    this.validateModelColumnIds(initialSource, initialState.columns);

    // gridReady comes first; then the events raised while building (such as modelUpdated and
    // the findChanged of findSearchValue), so listeners added in onGridReady hear them too
    this.readyPayload = { api: this.api };
    this.emit('gridReady', this.readyPayload);
    this.constructing = false;
    const held = this.heldEvents;
    this.heldEvents = [];
    for (const fire of held) {
      if (this.destroyed) break;
      fire();
    }
  }

  /**
   * Development only: warns about column ids in the sort model, the filter model and restored
   * column state that no column has. Skipped while there are no data columns yet (columns
   * inferred from rows still to come) and in pivot mode, where ids name generated columns.
   */
  private validateModelColumnIds(
    source: string,
    stateColumns: readonly { colId: string }[] | undefined,
    sort = true,
    filter = true,
  ): void {
    if (!optionValidationEnabled()) return;
    if (this.columnController.getDataColumns().length === 0) return;
    if (this.columnController.isPivotActive() || this.options.pivotMode) return;
    const ids: string[] = [];
    // The automatic group column's width waits for the column when it is not there yet
    if (stateColumns) {
      for (const c of stateColumns) if (c.colId !== AUTO_GROUP_COL_ID) ids.push(c.colId);
    }
    if (sort) for (const s of this.sortModel) ids.push(s.colId);
    if (filter) ids.push(...Object.keys(this.filterModel));
    validateColumnIds(ids, source, (colId) => this.columnController.getColumn(colId) !== undefined);
  }

  private applyAppearance(): void {
    this.renderer.applyAppearance({
      theme: this.theme,
      density: this.density,
      rowHeight: this.options.rowHeight,
      headerHeight: this.options.headerHeight,
      ariaLabel: this.options.ariaLabel,
      heightMode: this.options.heightMode,
      maxHeight: this.options.maxHeight,
      stickyHeader: this.options.stickyHeader,
    });
  }

  private isTreeDataActive(): boolean {
    return Boolean(
      this.options.treeData &&
        typeof this.options.getDataPath === 'function' &&
        this.rowModel.getMode() === 'clientSide',
    );
  }

  /** Whether a row can show a detail panel. Group rows built for row grouping / tree data
   * have no data row to show details of. */
  private isMasterRow(node: RowNode<TData>): boolean {
    if (node.isGroupRow) return false;
    return this.options.isRowMaster ? this.options.isRowMaster(node.data, node) : true;
  }

  /**
   * The columns exports choose from, in on-screen order: all of them (hidden ones are left out
   * unless asked for), or in pivot mode the pivot table's columns.
   */
  private getExportColumns(): ResolvedColDef<TData, unknown>[] {
    return this.columnController.isPivotActive()
      ? this.columnController.getDisplayedColumnsFlat()
      : this.columnController.getAllColumnsInDisplayOrder();
  }

  /** Downloads the export rows as CSV; returns the file name and how many rows it holds. */
  private exportCsv(params?: CsvExportParams): ExportOutcome | null {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return null;
    const name = params?.fileName ?? 'export.csv';
    const fileName = name.endsWith('.csv') ? name : `${name}.csv`;
    downloadCsvFile(this.api.getDataAsCsv(params), fileName);
    return { rowCount: this.countExportRows(params?.onlySelected), fileName };
  }

  /**
   * Builds the workbook of the export rows and downloads it. The rows are read at once; the
   * deflating runs in the background and the promise settles when the download starts. A
   * failure (a value getter that throws, a writer error) is logged and rejects the promise.
   */
  private exportExcel(params?: ExcelExportParams): Promise<ExportOutcome | null> {
    if (typeof Blob === 'undefined') return Promise.resolve(null);
    const name = params?.fileName ?? 'export.xlsx';
    const fileName = /\.xlsx$/i.test(name) ? name : `${name}.xlsx`;
    let rowCount = 0;
    let building: Promise<Uint8Array>;
    try {
      rowCount = this.countExportRows(params?.onlySelected);
      building = buildExcelFileCompressed(
        this.getExportRows(),
        this.getExportColumns(),
        this.api,
        params,
      );
    } catch (err) {
      building = Promise.reject(err);
    }
    return building
      .then((bytes) => {
        downloadBlob(new Blob([bytes as BlobPart], { type: XLSX_MIME }), fileName);
        return { rowCount, fileName };
      })
      .catch((err: unknown) => {
        console.error('[stramien] Excel export failed.', err);
        throw err;
      });
  }

  /** How many rows an export writes, not counting the header. */
  private countExportRows(onlySelected?: boolean): number {
    const rows = this.getExportRows();
    return onlySelected ? rows.filter((r) => r.selected).length : rows.length;
  }

  /**
   * The rows CSV and Excel export write: with row grouping the data rows in group order,
   * collapsed groups included, and no group rows (the grouped columns, exported even while
   * hidden by grouping, carry the keys); with server-side rows the loaded ones.
   */
  private getExportRows(): RowNode<TData>[] {
    if (this.rowModel.getMode() === 'serverSide') return this.rowModel.getDisplayedNodes();
    // Pivot mode: the pivot table, every group row in order (the data rows are not in it)
    if (this.columnController.isPivotActive()) return this.rowModel.getTreeOrderedNodes();
    if (this.isRowGroupingActive()) {
      return this.rowModel.getTreeOrderedNodes().filter((n) => !n.isGroupRow);
    }
    return this.rowModel.getSortedNodes();
  }

  /**
   * Rows grouped by the grid: group columns set, or pivot mode (which groups without them
   * too), with client-side rows and no tree data.
   */
  private isRowGroupingActive(): boolean {
    return (
      this.columnController.getActiveRowGroupColumnIds().length > 0 ||
      this.columnController.isPivotActive()
    );
  }

  /** Pivot mode in effect: `pivotMode` on, client-side rows, no tree data. */
  private isPivotActive(): boolean {
    return (
      Boolean(this.options.pivotMode) &&
      !this.options.treeData &&
      this.rowModel.getMode() === 'clientSide'
    );
  }

  /**
   * Generates the pivot columns from the filtered rows, during the tree build. The old columns
   * stay when the new ones would be the same (only their row keys change), so widths, sort and
   * the header survive data updates.
   */
  private resolvePivotColumns(rows: RowNode<TData>[]): ResolvedColDef<TData, unknown>[] {
    const cc = this.columnController;
    const byId = (ids: string[]) =>
      ids
        .map((id) => cc.getColumn(id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
    const groupColumns = byId(cc.getActiveRowGroupColumnIds());
    const pivotColumns = byId(cc.getPivotColumnIds());
    const valueColumns = cc
      .getAllColumns()
      .filter(
        (c) =>
          Boolean(c.aggFunc) &&
          c.pivotRole === undefined &&
          !isUtilityColumn(c) &&
          !pivotColumns.includes(c) &&
          !groupColumns.includes(c),
      );
    const aggName = (col: ResolvedColDef<TData, unknown>) =>
      typeof col.aggFunc === 'string'
        ? this.t(
            (
              {
                sum: 'pivotAggSum',
                avg: 'pivotAggAvg',
                min: 'pivotAggMin',
                max: 'pivotAggMax',
                count: 'pivotAggCount',
              } as const
            )[col.aggFunc],
          )
        : '';
    const build = buildPivotColumns({
      rows,
      pivotColumns,
      valueColumns,
      groupColumns,
      api: this.api,
      rowTotals: this.options.pivotRowTotals,
      maxColumns: this.options.pivotMaxColumns ?? 200,
      text: {
        blank: this.t('blankValue'),
        keyLabel: (col, key) => groupKeyLabel(col, key, this.t, this.options.locale),
        count: this.t('pivotAggCount'),
        total: this.t('pivotTotal'),
        valueHeader: (col) => {
          const agg = aggName(col);
          return agg ? this.t('pivotValueHeader', { agg, column: col.headerName }) : col.headerName;
        },
        totalHeader: (header, single) =>
          single ? this.t('pivotTotal') : this.t('pivotTotalOf', { column: header }),
      },
    });
    if (build.droppedColumns > 0 && !this.pivotDropWarned) {
      this.pivotDropWarned = true;
      console.warn(
        `Stramien: pivot mode left out ${build.droppedColumns} columns past pivotMaxColumns (${this.options.pivotMaxColumns ?? 200}).`,
      );
    }
    const prev = this.pivotBuild;
    const sources = [...groupColumns, ...pivotColumns, ...valueColumns];
    const sameSources =
      sources.length === this.pivotSources.length &&
      sources.every((c, i) => c === this.pivotSources[i]);
    if (prev && sameSources && prev.signature === build.signature) {
      prev.keys.keyOf = build.keys.keyOf;
    } else {
      this.pivotBuild = build;
      this.pivotSources = sources;
      cc.setPivotGeneratedColumns(build.columns);
      this.pivotColumnsChanged = true;
    }
    return cc.getAllColumns();
  }

  // ---------------------------------------------------------------- Find

  private findQuery = '';
  private findCells: FindCell[] = [];
  private findTotal = 0;
  private findActive: FindActive | null = null;
  /** Total and active match the last findChanged reported. */
  private findReported = '';
  /** The rows and the columns the matches were counted over. */
  private findRowsRef: readonly RowNode<TData>[] | null = null;
  private findColsKey = '';
  /**
   * The matches of each row (no group rows or rows with children), for the query and columns
   * in `findCacheKey`. A transaction counts only its own rows again (see `findDirtyRows`);
   * every other recount starts over.
   */
  private findRowCache = new Map<string, readonly FindCell[]>();
  private findCacheKey = '';
  /** Set by a transaction while it recomputes: the rows find must count again. */
  private findDirtyRows: ReadonlySet<string> | null = null;

  /**
   * The rows find looks at: every client-side row that passes the filters, over all pages,
   * with grouping and tree data the rows inside collapsed groups too; server-side, the loaded
   * rows.
   */
  private findRows(): readonly RowNode<TData>[] {
    if (this.rowModel.getMode() !== 'clientSide') return this.rowModel.getDisplayedNodes();
    return this.isHierarchyActive()
      ? this.rowModel.getTreeOrderedNodes()
      : this.rowModel.getSortedNodes();
  }

  /** The collapsed groups (tree data parents) above a row, outermost first. */
  private collapsedAncestorIds(rowId: string): string[] {
    if (this.rowModel.getMode() !== 'clientSide' || !this.isHierarchyActive()) return [];
    const ids: string[] = [];
    let parentId = this.rowModel.getNodeById(rowId)?.parentId;
    while (parentId) {
      const parent = this.rowModel.getNodeById(parentId);
      if (!parent) break;
      if (!parent.expanded) ids.push(parent.id);
      parentId = parent.parentId;
    }
    return ids.reverse();
  }

  private findColumnsKey(): string {
    return this.columnController
      .getDisplayedColumnsFlat()
      .map((c) => c.colId)
      .join('\u0001');
  }

  /** Counts again when the rows or columns changed without a recompute. */
  private syncFindIfStale(): void {
    if (!this.findQuery.trim()) return;
    if (this.findRowsRef === this.findRows() && this.findColsKey === this.findColumnsKey()) return;
    this.refreshFind('data');
  }

  /** The text a cell shows, as find matches it. */
  private findCellText(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>): string {
    if (
      node.isGroupRow &&
      this.isHierarchyActive() &&
      this.isRowGroupingActive() &&
      col.colId === this.resolveTreeColumnId()
    ) {
      return this.groupRowLabel(node);
    }
    return getFormattedCellValue(node, col, getRawCellValue(node, col, this.api), this.api);
  }

  /**
   * How often find's normalised query occurs in a cell. A number column without a
   * `valueFormatter` shows `12,345`; when that text has no match, its raw `12345` is tried, so
   * both spellings find the cell (matches are not added up: highlights index the shown text).
   */
  private findCellCount(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>, q: string) {
    const count = countMatches(this.findCellText(node, col), q);
    if (count > 0 || col.dataType !== 'number' || col.valueFormatter) return count;
    const raw = getRawCellValue(node, col, this.api);
    return typeof raw === 'number' ? countMatches(String(raw), q) : 0;
  }

  /**
   * Finds the matches again: every cell of the displayed columns over all pages and inside
   * collapsed groups, in display order. With `dirty` (a transaction), rows outside it keep the
   * matches counted before, as long as the query and the columns are the same.
   */
  private computeFind(dirty: ReadonlySet<string> | null = null): void {
    const q = normalizeForSearch(this.findQuery.trim());
    this.findCells = [];
    this.findTotal = 0;
    if (!q) {
      this.findRowCache.clear();
      return;
    }
    const nodes = this.findRows();
    this.findRowsRef = nodes;
    this.findColsKey = this.findColumnsKey();
    const cacheKey = `${q}\u0002${this.findColsKey}`;
    if (dirty && cacheKey === this.findCacheKey) {
      for (const id of dirty) this.findRowCache.delete(id);
    } else {
      this.findRowCache.clear();
      this.findCacheKey = cacheKey;
    }
    const flat = this.columnController.getDisplayedColumnsFlat();
    const cols = flat
      .map((col, index) => ({ col, index }))
      .filter(({ col }) => !isUtilityColumn(col));
    const covered = this.spanCoverage();
    const countRow = (node: RowNode<TData>): readonly FindCell[] => {
      let cells: FindCell[] | null = null;
      for (const { col, index } of cols) {
        // A covered cell (colSpan) is not shown
        if (covered(node, index)) continue;
        const count = this.findCellCount(node, col, q);
        if (count === 0) continue;
        if (!cells) cells = [];
        cells.push({ rowId: node.id, colId: col.colId, count });
      }
      return cells ?? NO_FIND_CELLS;
    };
    for (const node of nodes) {
      let cells: readonly FindCell[] | undefined;
      if (node.isGroupRow || node.hasChildren) {
        // Group rows show aggregates and keys of rows below them: always counted again
        this.findRowCache.delete(node.id);
        cells = countRow(node);
      } else {
        cells = this.findRowCache.get(node.id);
        if (!cells) {
          cells = countRow(node);
          this.findRowCache.set(node.id, cells);
        }
      }
      for (const cell of cells) {
        this.findCells.push(cell);
        this.findTotal += cell.count;
      }
    }
  }

  /**
   * After the find text (`'query'`: the first match becomes active) or the rows and columns
   * changed (`'data'`: the active match stays when it still exists).
   */
  private refreshFind(reason: 'query' | 'data'): void {
    const dirty = reason === 'data' ? this.findDirtyRows : null;
    this.findDirtyRows = null;
    if (!this.findQuery.trim() && this.findTotal === 0 && !this.findActive) {
      this.renderer?.setFindState(null);
      return;
    }
    this.computeFind(dirty);
    if (reason === 'query') {
      this.findActive = findMatchAt(this.findCells, 0);
    } else if (this.findActive && findIndexOf(this.findCells, this.findActive) === -1) {
      this.findActive = null;
    }
    this.pushFindState();
  }

  private pushFindState(): void {
    if (!this.renderer) return;
    const query = this.findQuery.trim();
    if (!query) {
      this.renderer.setFindState(null);
    } else {
      const counts = new Map<string, number>();
      for (const cell of this.findCells) counts.set(`${cell.rowId}\u0001${cell.colId}`, cell.count);
      this.renderer.setFindState({
        query,
        counts,
        active: this.findActive,
        total: this.findTotal,
        activeNumber: this.findActive ? findIndexOf(this.findCells, this.findActive) + 1 : 0,
      });
    }
    this.emitFindChanged();
  }

  private setFindQuery(text: string): void {
    if (text === this.findQuery) return;
    this.findQuery = text;
    this.refreshFind('query');
    this.revealFindMatch();
  }

  /**
   * Makes the match at `index` (0-based, wrapping) active, expands the collapsed groups it is
   * in, and scrolls to it.
   */
  private goToFindMatch(index: number): void {
    if (this.findTotal === 0) return;
    const wrapped = ((index % this.findTotal) + this.findTotal) % this.findTotal;
    this.findActive = findMatchAt(this.findCells, wrapped);
    if (this.findActive) {
      // Outermost first, as a user would open them
      for (const id of this.collapsedAncestorIds(this.findActive.rowId)) {
        this.api.setTreeNodeExpanded(id, true);
      }
    }
    this.pushFindState();
    this.revealFindMatch();
  }

  private stepFind(delta: 1 | -1): void {
    if (this.findTotal === 0) return;
    const active = this.findActive;
    const current = active ? findIndexOf(this.findCells, active) : -1;
    // An active match inside a collapsed group (made active by typing) is shown first
    if (active && current !== -1 && this.collapsedAncestorIds(active.rowId).length > 0) {
      this.goToFindMatch(current);
      return;
    }
    this.goToFindMatch(current === -1 ? (delta > 0 ? 0 : this.findTotal - 1) : current + delta);
  }

  private revealFindMatch(): void {
    const active = this.findActive;
    if (!active || !this.renderer) return;
    if (this.api.ensureRowVisible(active.rowId)) {
      this.renderer.scrollCellIntoView(active.rowId, active.colId);
    }
  }

  private buildFindMatch(): FindMatch<TData> | undefined {
    const active = this.findActive;
    if (!active) return undefined;
    const node = this.rowModel.getNodeById(active.rowId);
    if (!node) return undefined;
    return {
      node,
      colId: active.colId,
      numInMatch: active.occurrence + 1,
      matchNumber: findIndexOf(this.findCells, active) + 1,
    };
  }

  private emitFindChanged(): void {
    const match = this.buildFindMatch();
    const key = `${this.findQuery}\u0002${this.findTotal}\u0002${match ? `${match.node.id}\u0001${match.colId}\u0001${match.matchNumber}` : ''}`;
    if (key === this.findReported) return;
    this.findReported = key;
    const payload: FindChangedEvent<TData> = {
      api: this.api,
      findSearchValue: this.findQuery,
      activeMatch: match,
      totalMatches: this.findTotal,
    };
    this.emit('findChanged', payload);
  }

  /** The `pivotMode` option as last passed in; the mode in effect is `options.pivotMode`. */
  private pivotModeOption: boolean | undefined;

  private emitPivotChanged(): void {
    const payload: PivotChangedEvent<TData> = {
      api: this.api,
      pivotMode: Boolean(this.options.pivotMode),
      pivotColumns: this.columnController.getPivotColumnIds(),
    };
    this.emit('pivotChanged', payload);
  }

  /** Tree data or row grouping: rows form a hierarchy built by the tree model. */
  private isHierarchyActive(): boolean {
    return this.isTreeDataActive() || this.isRowGroupingActive();
  }

  /**
   * Tells the column controller whether grouping can apply (not with tree data or the
   * server-side row model) and whether grouped columns hide. Returns true when the displayed
   * columns changed.
   */
  private syncRowGroupEnv(): boolean {
    const groupsChanged = this.columnController.setRowGroupEnv(
      !this.options.treeData && this.rowModel.getMode() === 'clientSide',
      this.options.groupHideGroupedColumns !== false,
    );
    const pivot = this.isPivotActive();
    const pivotChanged = this.columnController.setPivotActive(pivot);
    if (pivotChanged) {
      // A new pivot starts from fresh columns and expansion
      this.pivotBuild = null;
      this.treeExpandedOverrides.clear();
      this.treeExpandAllMode = null;
    }
    return groupsChanged || pivotChanged;
  }

  /**
   * Before a recompute: forgets tree expansion state that belonged to other group columns
   * (group row ids only encode the group keys), and warns once when configured grouping is
   * ignored.
   */
  private syncRowGroupState(): void {
    const key = this.columnController.getActiveRowGroupColumnIds().join('\u0001');
    if (key !== this.rowGroupKey) {
      this.rowGroupKey = key;
      this.treeExpandedOverrides.clear();
      this.treeExpandAllMode = null;
      this.treeFilterCollapsedIds.clear();
    }
    if (this.columnController.getRowGroupColumnIds().length === 0) return;
    const reason = this.options.treeData
      ? 'treeData'
      : this.rowModel.getMode() === 'serverSide'
        ? 'serverSide'
        : null;
    if (!reason || this.rowGroupWarnings.has(reason)) return;
    this.rowGroupWarnings.add(reason);
    console.warn(
      reason === 'treeData'
        ? 'Stramien: row grouping (ColDef.rowGroup) is ignored while treeData is on.'
        : 'Stramien: row grouping (ColDef.rowGroup) needs the client-side row model; it is ignored with rowModelType "serverSide".',
    );
  }

  /** Where the expand/collapse-all control shows, or `null` when it is off or not a tree. */
  private resolveTreeExpandAllControl(): { header: boolean; toolbar: boolean } | null {
    const opt = this.options.treeExpandAllControl;
    if (!opt || !this.isHierarchyActive()) return null;
    return {
      header: opt === true || opt === 'header' || opt === 'both',
      toolbar: opt === 'toolbar' || opt === 'both',
    };
  }

  /** Whether any tree node can be expanded, and whether all of them are. */
  private getTreeExpandAllState(): { expandable: boolean; allExpanded: boolean } {
    const expandable = this.rowModel.getExpandableTreeNodeIds().length;
    const expanded = this.rowModel.getExpandedTreeNodeIds().length;
    return { expandable: expandable > 0, allExpanded: expandable > 0 && expanded >= expandable };
  }

  private emitTreeExpansionChanged(
    source: TreeExpansionChangeSource,
    expanded: boolean,
    node?: RowNode<TData>,
  ): void {
    const payload: TreeExpansionChangedEvent<TData> = {
      api: this.api,
      source,
      node,
      expanded,
      expandedIds: this.rowModel.getExpandedTreeNodeIds(),
    };
    this.emit('treeExpansionChanged', payload);
  }

  private hasActiveFilter(): boolean {
    return (
      Object.keys(this.filterModel).length > 0 ||
      this.quickFilterText.trim().length > 0 ||
      this.getExternalFilter() !== null
    );
  }

  /** Whether the last filtering applied the external filter. */
  private externalFilterOn = false;

  private applyExternalFilter(): void {
    const external = this.getExternalFilter();
    this.externalFilterOn = external !== null;
    this.rowModel.setExternalFilter(external);
  }

  /** The app's external filter while it says it is present, for the next filtering. */
  private getExternalFilter(): ((node: RowNode<TData>) => boolean) | null {
    const { isExternalFilterPresent, doesExternalFilterPass } = this.options;
    // Server-side rows are filtered by the server
    if (this.rowModel.getMode() === 'serverSide') return null;
    if (!doesExternalFilterPass || !isExternalFilterPresent?.()) return null;
    return (node) => doesExternalFilterPass(node);
  }

  /** Hands `autoGroupColumn` and `treeColumnId` to the column controller. */
  private syncAutoGroupConfig(): void {
    this.columnController.setAutoGroupConfig(
      this.options.autoGroupColumn,
      this.options.treeColumnId,
      this.groupKeyText,
    );
  }

  /**
   * The text a row group key at `level` shows: the translated `blankValue` for `(Blank)`, the
   * translated label of a `booleanColumn()` key, and the number of an unformatted number column
   * in the grid's `locale` (keys stay the same in every language and locale, so group ids and
   * their expanded state survive a switch). Tree data paths show as they are, apart from
   * `(Blank)`.
   */
  private readonly groupKeyText = (key: string, level: number): string => {
    let col: ResolvedColDef<TData, unknown> | undefined;
    if (!this.isTreeDataActive()) {
      const id = this.columnController.getActiveRowGroupColumnIds()[level];
      col = id === undefined ? undefined : this.columnController.getColumn(id);
    }
    return groupKeyLabel(col, key, this.t, this.options.locale);
  };

  /** The text a group row's key shows (see {@link groupKeyText}); `''` without a key. */
  private groupRowLabel(node: RowNode<TData>): string {
    const key = node.treeGroupKey;
    return key === undefined ? '' : this.groupKeyText(key, node.treeLevel ?? 0);
  }

  /** The grouping and row count the automatic group column was last sized for. */
  private autoGroupSizedFor = '';

  /**
   * Sizes the automatic group column to its longest key: the text it shows at its level's
   * indent, plus the toggle, the child count and the padding, and at least its header. Only
   * when the grouping or the locale changes (or the first rows arrive), so data updates and
   * filters do not move it.
   * jsdom and SSR cannot measure text, so this estimates about 7.5px a character at the default
   * font size. Returns true when the width changed.
   */
  private syncAutoGroupWidth(): boolean {
    const cc = this.columnController;
    const col = cc.getColumn(AUTO_GROUP_COL_ID);
    if (!col || this.rowModel.getMode() !== 'clientSide') return false;
    const nodes = this.rowModel.getAllNodes();
    const groupCols = cc
      .getActiveRowGroupColumnIds()
      .map((id) => cc.getColumn(id))
      .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
    const key = `${groupCols.map((c) => c.colId).join('\u0001')}\u0002${col.headerName}\u0002${nodes.length > 0}\u0002${this.options.locale ?? ''}`;
    if (key === this.autoGroupSizedFor) return false;
    this.autoGroupSizedFor = key;
    const charPx = 7.5;
    const indent = this.options.treeIndentPx ?? 22;
    const showCount = this.options.treeShowChildCount !== false;
    const digits = String(nodes.length).length;
    // Toggle and its gap, cell padding; the count badge when shown
    const chrome = 24 + 24 + (showCount ? 16 + digits * 8 : 0);
    let widest = col.headerName.length * charPx + 48;
    groupCols.forEach((group, level) => {
      let longest = 0;
      for (const node of nodes) {
        const raw = getRawCellValue(node, group, this.api);
        const len = groupKeyLabel(
          group,
          getCellSetKey(node, group, raw, this.api),
          this.t,
          this.options.locale,
        ).length;
        if (len > longest) longest = len;
      }
      widest = Math.max(widest, level * indent + longest * charPx + chrome);
    });
    return cc.setAutoGroupContentWidth(Math.min(400, Math.ceil(widest)));
  }

  /**
   * The column that shows the hierarchy: in pivot mode its group column; with row grouping the
   * automatic group column while it is in effect (`autoGroupColumn`); otherwise `treeColumnId`
   * when it is displayed, or the first displayed data column (with row grouping, the first one
   * that is not grouped).
   */
  private resolveTreeColumnId(): string | null {
    if (!this.isHierarchyActive()) return null;
    if (this.columnController.isPivotActive()) return PIVOT_GROUP_COL_ID;
    if (this.columnController.isAutoGroupInEffect()) return AUTO_GROUP_COL_ID;
    const displayed = this.columnController
      .getDisplayedColumnsFlat()
      .filter((c) => !isUtilityColumn(c));
    if (this.options.treeColumnId) {
      const explicit = displayed.find((c) => c.colId === this.options.treeColumnId);
      if (explicit) return explicit.colId;
    }
    const groupIds = this.columnController.getActiveRowGroupColumnIds();
    const first = displayed.find((c) => !groupIds.includes(c.colId)) ?? displayed[0];
    return first?.colId ?? null;
  }

  private buildTreeConfig(): TreeBuildConfig<TData> | null {
    if (!this.isHierarchyActive()) return null;
    const treeColId = this.resolveTreeColumnId();
    const treeColDef = treeColId ? this.columnController.getColumn(treeColId) : undefined;
    let getPath: TreeBuildConfig<TData>['getPath'];
    let fillGroupData: TreeBuildConfig<TData>['fillGroupData'];
    let groupSort: TreeBuildConfig<TData>['groupSort'];
    if (this.isTreeDataActive()) {
      const getDataPath = this.options.getDataPath!;
      getPath = (node) => getDataPath(node.data);
    } else {
      // Row grouping: one path segment per group column (its displayed text, `(Blank)` for
      // empty values, as in set filters) plus the row id. Group row ids derive from the
      // length-prefixed group keys, so they are unique and stay stable across data updates.
      const groupCols = this.columnController
        .getActiveRowGroupColumnIds()
        .map((id) => this.columnController.getColumn(id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
      const pivot = this.columnController.isPivotActive();
      // Pivot mode without group columns: every row in one Total group
      const totalKey = pivot && groupCols.length === 0 ? this.t('pivotTotal') : null;
      getPath = (node) => {
        const path: string[] = totalKey === null ? [] : [totalKey];
        for (const col of groupCols) {
          const raw = getRawCellValue(node, col, this.api);
          path.push(getCellSetKey(node, col, raw, this.api));
        }
        path.push(node.id);
        return path;
      };
      // Group rows carry their (and their ancestors') grouped values, so sorting by a grouped
      // column orders the groups and a visible grouped column shows its value
      fillGroupData = (data, level, descendants, groupData) => {
        const first = descendants[0];
        if (!first) return;
        for (let i = 0; i <= level && i < groupCols.length; i++) {
          const col = groupCols[i]!;
          const raw = getRawCellValue(first, col, this.api);
          groupData[col.colId] = raw;
          if (col.field) setFieldValue(data, col.field, raw);
        }
        if (pivot) {
          // The pivot group column's value: this level's key, which it sorts by
          const col = groupCols[level];
          const raw = col ? getRawCellValue(first, col, this.api) : undefined;
          (data as Record<string, unknown>)[PIVOT_GROUP_COL_ID] = col
            ? getCellSetKey(first, col, raw, this.api)
            : totalKey;
        }
      };
      // The column that shows the group keys sorts each level by its grouped column
      if (treeColId === PIVOT_GROUP_COL_ID || treeColId === AUTO_GROUP_COL_ID) {
        groupSort = {
          colId: treeColId,
          columnForLevel: (level) => (totalKey === null ? groupCols[level] : undefined),
        };
      }
    }
    const pivotActive = this.columnController.isPivotActive();
    return {
      getPath,
      fillGroupData,
      groupSort,
      treeColDef: pivotActive ? undefined : treeColDef,
      hideLeafRows: pivotActive,
      resolveColumns: pivotActive ? (rows) => this.resolvePivotColumns(rows) : undefined,
      groupDefaultExpanded: this.options.groupDefaultExpanded ?? 0,
      expandAllMode: this.treeExpandAllMode,
      expandedOverrides: this.treeExpandedOverrides,
      filterCollapsedIds: this.treeFilterCollapsedIds,
    };
  }

  private isCellEditable(node: RowNode<TData>, colDef: ResolvedColDef<TData, unknown>): boolean {
    if (node.isGroupRow) return false;
    if (isUtilityColumn(colDef) || !colDef.editable) return false;
    if (typeof colDef.editable === 'function') {
      return colDef.editable({ data: node.data, node, colDef, api: this.api });
    }
    return true;
  }

  private buildPinnedTopRenderRows(): PinnedRenderRow<TData>[] {
    return this.pinnedTopRows.map((data, idx) => ({
      id: `__st_pinned_top_${idx}`,
      data,
    }));
  }

  private buildPinnedBottomRenderRows(): PinnedRenderRow<TData>[] {
    const out: PinnedRenderRow<TData>[] = this.pinnedBottomRows.map((data, idx) => ({
      id: `__st_pinned_bottom_${idx}`,
      data,
    }));

    const summaryCfg = this.normalizePinnedSummary(this.options.pinnedBottomSummary);
    if (summaryCfg) {
      out.push(this.computeAutoSummaryRow(summaryCfg));
    }
    return out;
  }

  private normalizePinnedSummary(
    input?: boolean | PinnedSummaryConfig,
  ): Required<PinnedSummaryConfig> | null {
    if (!input) return null;
    if (input === true) {
      return { enabled: true, label: this.t('summaryLabel'), labelColId: '', scope: 'filtered' };
    }
    if (input.enabled === false) return null;
    return {
      enabled: true,
      label: input.label ?? this.t('summaryLabel'),
      labelColId: input.labelColId ?? '',
      scope: input.scope ?? 'filtered',
    };
  }

  private computeAutoSummaryRow(cfg: Required<PinnedSummaryConfig>): PinnedRenderRow<TData> {
    const nodes =
      cfg.scope === 'all'
        ? this.rowModel.getAllNodes()
        : cfg.scope === 'displayed'
          ? this.rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow)
          : this.rowModel.getRealFilteredNodes();

    const cols = this.columnController.getDataColumns();
    const visibleCols = this.columnController
      .getDisplayedColumnsFlat()
      .filter((c) => !isUtilityColumn(c));
    const labelColId = cfg.labelColId || visibleCols[0]?.colId || '';
    const formattedCells: Record<string, string> = {};

    if (labelColId) {
      formattedCells[labelColId] = cfg.label;
    }

    const dummyNode: RowNode<TData> = {
      id: '__st_auto_summary__',
      data: {} as TData,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };

    for (const col of cols) {
      if (!col.aggFunc) continue;
      const aggValue = aggregate(col, nodes, this.api);

      if (col.summaryFormatter) {
        formattedCells[col.colId] = col.summaryFormatter({
          value: aggValue,
          colDef: col,
          api: this.api,
        });
      } else if (col.aggFunc === 'count') {
        formattedCells[col.colId] = String(aggValue ?? 0);
      } else if (col.aggFunc === 'avg' && typeof aggValue === 'number') {
        // At most two decimals (0.33, not 0.333333…), unless the formatter fixes its own
        formattedCells[col.colId] = getFormattedCellValue(
          dummyNode,
          col,
          averageForFormatter(col, aggValue),
          this.api,
        );
      } else {
        formattedCells[col.colId] = getFormattedCellValue(dummyNode, col, aggValue, this.api);
      }
    }

    return {
      id: '__st_auto_summary__',
      formattedCells,
    };
  }

  /** Parses text typed into a built-in text, number, date or select editor. */
  private parseCellValue(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    rawInputValue: string,
    editorType: CellEditorType,
  ): unknown {
    if (colDef.valueParser) {
      return colDef.valueParser({
        oldValue,
        newValue: rawInputValue,
        data: node.data,
        node,
        colDef,
        api: this.api,
      });
    }
    if (colDef.dataType === 'number' || editorType === 'number') {
      if (rawInputValue.trim() === '') return null;
      const num = Number(rawInputValue);
      return Number.isNaN(num) ? rawInputValue : num;
    }
    if (colDef.dataType === 'date' || editorType === 'date') {
      if (rawInputValue.trim() === '') return null;
      // Keep Date-typed data as Date objects instead of replacing them with strings
      if (oldValue instanceof Date) return parseLocalDate(rawInputValue) ?? rawInputValue;
      return rawInputValue;
    }
    return rawInputValue;
  }

  /**
   * Commits an edited value. `textEditorType` is set when `value` is text from a built-in
   * editor that still needs parsing; other values (checkbox booleans, typed select options,
   * custom editors) are committed as they are.
   */
  private handleCommitCellEdit(
    rowId: string,
    colId: string,
    value: unknown,
    textEditorType?: CellEditorType,
  ): { ok: true } | { ok: false; error: string } {
    const node = this.rowModel.getNodeById(rowId);
    const colDef = this.columnController.getColumn(colId);
    if (!node || !colDef) return { ok: true };

    const oldValue = getRawCellValue(node, colDef, this.api);
    const newValue =
      textEditorType && typeof value === 'string'
        ? this.parseCellValue(node, colDef, oldValue, value, textEditorType)
        : value;

    if (colDef.validator) {
      const error = colDef.validator({
        value: newValue,
        oldValue,
        data: node.data,
        node,
        colDef,
        api: this.api,
      });
      if (error) {
        return { ok: false, error };
      }
    }

    if (sameCellValue(oldValue, newValue)) {
      return { ok: true };
    }

    this.applyCellValueChange(node, colDef, oldValue, newValue, 'edit');
    return { ok: true };
  }

  private applyCellValueChange(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    newValue: unknown,
    source: CellValueChangedEvent['source'],
  ): boolean {
    return this.applyCellValueChanges([{ node, colDef, oldValue, newValue }], source).length > 0;
  }

  /**
   * Writes several cell values, re-renders once, records them as one undo step (not for
   * `undo`/`redo` themselves) and then fires `cellValueChanged` for each. The undo step comes
   * before the events, so a throwing handler cannot leave the change un-undoable.
   * Returns the changes that were applied (a `valueSetter` can refuse one).
   */
  private applyCellValueChanges(
    list: PendingCellChange<TData>[],
    source: CellValueChangedEvent['source'],
  ): PendingCellChange<TData>[] {
    const applied: PendingCellChange<TData>[] = [];
    const changes = new Map<string, CellChangePatch>();
    for (const change of list) {
      const { node, colDef, oldValue, newValue } = change;
      if (colDef.valueSetter) {
        const ok = colDef.valueSetter({
          oldValue,
          newValue,
          data: node.data,
          node,
          colDef,
          api: this.api,
        });
        if (!ok) continue;
      } else if (colDef.field) {
        // A refused field path (one with a __proto__ segment, say) stores nothing
        if (!setFieldValue(node.data as Record<string, unknown>, colDef.field, newValue)) continue;
      } else {
        continue;
      }
      // A valueSetter can store something else than it was given: undo and redo compare the
      // cell with what was really written
      const written = getRawCellValue(node, colDef, this.api);
      if (change.record) change.record.written = written;
      applied.push({ ...change, written });

      const flashEnabled =
        colDef.enableCellChangeFlash ?? this.options.enableCellChangeFlash ?? false;
      let flash: CellFlashDirection | undefined;
      if (flashEnabled) {
        flash = 'change';
        if (typeof oldValue === 'number' && typeof newValue === 'number') {
          flash = newValue > oldValue ? 'up' : 'down';
        }
      }
      changes.set(`${node.id}\u0001${colDef.colId}`, { flash });
      this.markRowChanged(changes, node);
    }
    if (applied.length === 0) return applied;

    // The rows changed in place: their search text must be read again (all rows when a
    // valueSetter ran, as it may write anywhere)
    if (applied.some((c) => c.colDef.valueSetter)) this.rowModel.quickFilterCache.clear();
    else this.rowModel.quickFilterCache.invalidate(applied.map((c) => c.node));
    // Any column's getter or formatter can read the changed fields: list every column afresh
    this.rowModel.invalidateDistinctValues();
    this.recomputeDataOnly(changes);

    if (source !== 'undo' && source !== 'redo' && (this.options.undoRedoCellEditing ?? true)) {
      this.undoRedoStack.push(
        applied.map(({ node, colDef, oldValue, newValue, written }) => ({
          rowId: node.id,
          colId: colDef.colId,
          oldValue,
          newValue,
          written,
        })),
      );
    }

    for (const { node, colDef, oldValue, newValue } of applied) {
      const payload: CellValueChangedEvent<TData, unknown> = {
        api: this.api,
        node,
        data: node.data,
        colDef,
        colId: colDef.colId,
        oldValue,
        newValue,
        source,
      };
      this.emit('cellValueChanged', payload);
    }
    return applied;
  }

  /**
   * Undo (old values back) or redo one step of edits. A cell that no longer holds the value
   * the grid last wrote to it (a transaction or the app changed it since) is skipped, so a step
   * never overwrites a newer value. Returns whether any cell changed.
   */
  private applyEditStep(step: CellEditRecord[], source: 'undo' | 'redo'): boolean {
    const list: PendingCellChange<TData>[] = [];
    for (const rec of step) {
      const cell = this.liveEditCell(rec, source);
      if (!cell) continue;
      list.push({
        ...cell,
        oldValue: cell.current,
        newValue: source === 'undo' ? rec.oldValue : rec.newValue,
        record: rec,
      });
    }
    return this.applyCellValueChanges(list, source).length > 0;
  }

  /**
   * The cell of an undo record when its row and column still exist and it still holds the
   * value the grid last wrote to it (`stack`: whether the record waits on the undo or the redo
   * stack); otherwise null.
   */
  private liveEditCell(
    rec: CellEditRecord,
    stack: 'undo' | 'redo',
  ): { node: RowNode<TData>; colDef: ResolvedColDef<TData, unknown>; current: unknown } | null {
    const node = this.rowModel.getNodeById(rec.rowId);
    const colDef = this.columnController.getColumn(rec.colId);
    if (!node || !colDef) return null;
    const current = getRawCellValue(node, colDef, this.api);
    const expected =
      'written' in rec ? rec.written : stack === 'undo' ? rec.newValue : rec.oldValue;
    return sameEditValue(current, expected) ? { node, colDef, current } : null;
  }

  /**
   * After the rows were replaced: drops the undo records whose row left the data or whose cell
   * no longer holds the value the grid wrote (the new data has a newer one); only the record of
   * a cell that applies next is checked (see `UndoRedoStack.prune`). Records for rows
   * that came back as copies with the same id and value stay, so apps that send copied rows
   * after each change (immutable or controlled data) keep their history.
   */
  private pruneEditHistory(): void {
    this.undoRedoStack.prune((rec, stack) => this.liveEditCell(rec, stack) !== null);
  }

  /** The selected block as inclusive display indices, or `null`. */
  private getCellRangeBounds(): {
    top: number;
    bottom: number;
    left: number;
    right: number;
    anchor: GridFocusPosition;
  } | null {
    const r = this.cellRange;
    if (!r || !this.options.cellSelection) return null;
    return {
      top: Math.min(r.anchor.rowIndex, r.focus.rowIndex),
      bottom: Math.max(r.anchor.rowIndex, r.focus.rowIndex),
      left: Math.min(r.anchor.colIndex, r.focus.colIndex),
      right: Math.max(r.anchor.colIndex, r.focus.colIndex),
      anchor: r.anchor,
    };
  }

  /** `cellSelection` with `cellSelectionSummary` on: the renderer reserves the status strip. */
  private isCellRangeSummaryEnabled(): boolean {
    return Boolean(this.options.cellSelection) && this.options.cellSelectionSummary !== false;
  }

  /** Totals of the selected block of cells (two or more), for the summary bar and the API. */
  private computeCellRangeSummary(): CellRangeSummary | null {
    const b = this.getCellRangeBounds();
    if (!b || (b.bottom === b.top && b.right === b.left)) return null;
    const rows = this.rowModel.getDisplayedNodes().slice(b.top, b.bottom + 1);
    const cols = this.columnController
      .getDisplayedColumnsFlat()
      .slice(b.left, b.right + 1)
      .filter((c) => !isUtilityColumn(c));
    let count = 0;
    let numberCount = 0;
    let sum = 0;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    const numberCols = new Set<ResolvedColDef<TData, unknown>>();
    for (const node of rows) {
      if (node.isGroupRow) continue;
      for (const col of cols) {
        const raw = getRawCellValue(node, col, this.api);
        if (!isCountedCell(raw)) continue;
        count++;
        if (!isNumericCell(raw, col)) continue;
        const n = Number(raw);
        numberCount++;
        sum += n;
        if (n < min) min = n;
        if (n > max) max = n;
        numberCols.add(col);
      }
    }
    const out: CellRangeSummary = { count, numberCount, formatted: {} };
    if (numberCount === 0) return out;
    out.sum = sum;
    out.avg = sum / numberCount;
    out.min = min;
    out.max = max;
    // One column, or columns sharing a formatter: format the totals like their cells
    const formatters = new Set([...numberCols].map((c) => c.valueFormatter));
    const col = formatters.size === 1 ? [...numberCols][0]! : null;
    const plain = getNumberFormat(this.options.locale);
    const dummyNode: RowNode<TData> = {
      id: '__st_range_summary__',
      data: {} as TData,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };
    const format = (value: number) => {
      if (col?.valueFormatter) {
        try {
          return getFormattedCellValue(dummyNode, col, value, this.api);
        } catch {
          // fall through
        }
      }
      return plain(value);
    };
    // Two decimals (€133.33, not €133.33333333333334), unless the formatter fixes its own
    const avg = col ? averageForFormatter(col, out.avg, true) : roundAggregate(out.avg);
    out.formatted = { sum: format(sum), avg: format(avg), min: format(min), max: format(max) };
    return out;
  }

  private getCellRange(): CellRange | null {
    const b = this.getCellRangeBounds();
    if (!b) return null;
    const flat = this.columnController.getDisplayedColumnsFlat();
    return {
      startRowIndex: b.top,
      endRowIndex: b.bottom,
      colIds: flat.slice(b.left, b.right + 1).map((c) => c.colId),
    };
  }

  /**
   * Sets the selected block (`focus` defaults to `anchor`) or clears it with `null`.
   * Returns whether there was a block before.
   */
  private setCellRangeInternal(
    anchor: GridFocusPosition | null,
    focus: GridFocusPosition = anchor ?? { rowIndex: 0, colIndex: 0 },
    render = true,
  ): boolean {
    const had = this.cellRange !== null;
    const prev = this.getCellRange();
    this.cellRange = anchor && this.options.cellSelection ? { anchor, focus } : null;
    const next = this.getCellRange();
    if (render) this.renderer.syncCellRange();
    const same =
      prev === next ||
      (prev !== null &&
        next !== null &&
        prev.startRowIndex === next.startRowIndex &&
        prev.endRowIndex === next.endRowIndex &&
        prev.colIds.join('\u0001') === next.colIds.join('\u0001'));
    if (!same) {
      if (next && (next.endRowIndex > next.startRowIndex || next.colIds.length > 1)) {
        this.renderer.announce(
          this.t('cellsSelected', {
            rows: next.endRowIndex - next.startRowIndex + 1,
            columns: next.colIds.length,
          }),
        );
      }
      const payload = { api: this.api, range: next };
      this.emit('cellSelectionChanged', payload);
    }
    return had;
  }

  /**
   * Pastes clipboard text into the editable cells from the top-left cell of the selected
   * block (or the focused cell): clipboard columns go to the data columns at or after it,
   * utility columns passed over, and cells a span covers are skipped. A single value fills
   * the whole block. One undo step.
   */
  private handlePaste(text: string, focused: GridFocusPosition | null): void {
    const cfg = this.options.cellSelection;
    if (!cfg || (typeof cfg === 'object' && cfg.paste === false)) return;
    let table = parseClipboardTable(text);
    if (table.length === 0) return;
    // Undo the `'` that copy puts before formula-like text, so a copy within the grid
    // pastes back unchanged
    if (this.options.clipboardSanitizeFormulas !== false) {
      table = table.map((row) => row.map(stripFormulaGuard));
    }
    const bounds =
      this.getCellRangeBounds() ??
      (focused
        ? {
            top: focused.rowIndex,
            bottom: focused.rowIndex,
            left: focused.colIndex,
            right: focused.colIndex,
          }
        : null);
    if (!bounds) return;

    const rows = this.rowModel.getDisplayedNodes();
    const cols = this.columnController.getDisplayedColumnsFlat();
    const fill =
      table.length === 1 &&
      table[0]!.length === 1 &&
      (bounds.bottom > bounds.top || bounds.right > bounds.left);
    // Clipboard lines past the last row have nowhere to go
    const height = Math.min(
      fill ? bounds.bottom - bounds.top + 1 : table.length,
      Math.max(0, rows.length - bounds.top),
    );
    // Clipboard columns map onto data columns only, the way copy leaves utility columns
    // (selection, row number, ...) out: a copied block pastes back where it came from
    const targets: number[] = [];
    for (let i = bounds.left; i < cols.length && (!fill || i <= bounds.right); i++) {
      if (!isUtilityColumn(cols[i]!)) targets.push(i);
    }
    // A loop, not Math.max(...): spreading one argument per line overflows on a huge paste
    let width = targets.length;
    if (!fill) {
      let widest = 0;
      for (let r = 0; r < height && widest < width; r++) {
        widest = Math.max(widest, table[r]!.length);
      }
      width = Math.min(width, widest);
    }
    const covered = this.spanCoverage();
    // The grid's own copy: numbers it wrote as `String(value)` (`1.234`) are read as written,
    // not in the locale (where `1.234` could be 1234). Text from elsewhere is read by locale.
    const own =
      this.lastCopy && this.lastCopy.key === clipboardTextKey(text) ? this.lastCopy : null;
    const isPlain = (row: number, col: number) =>
      own !== null && own.plain[own.headerRow ? row - 1 : row]?.[col] === true;

    const list: PendingCellChange<TData>[] = [];
    let skipped = 0;
    const firstCol = targets[0] ?? bounds.left;
    let lastRow = bounds.top;
    let lastCol = firstCol;
    for (let r = 0; r < height; r++) {
      const node = rows[bounds.top + r];
      if (!node) break;
      for (let c = 0; c < width; c++) {
        const index = targets[c]!;
        const cellText = fill ? table[0]![0]! : table[r]?.[c];
        if (cellText === undefined) continue;
        lastRow = Math.max(lastRow, bounds.top + r);
        lastCol = Math.max(lastCol, index);
        // A cell a span covers is not shown, so it is not edited
        if (covered(node, index)) {
          skipped++;
          continue;
        }
        const change = this.checkedCellChange(node, cols[index]!, {
          text: cellText,
          plain: fill ? isPlain(0, 0) : isPlain(r, c),
        });
        if (change === 'skip') skipped++;
        else if (change) list.push(change);
      }
    }

    const applied = this.applyCellValueChanges(list, 'paste');
    skipped += list.length - applied.length;
    // Select what was pasted, so it can be checked or copied again
    this.setCellRangeInternal(
      { rowIndex: bounds.top, colIndex: firstCol },
      { rowIndex: lastRow, colIndex: lastCol },
    );
    this.renderer.announce(
      skipped > 0
        ? this.t('pastedCellsSkipped', { count: applied.length, skipped })
        : this.t('pastedCells', { count: applied.length }),
    );
  }

  /**
   * A paste or fill writing one cell: `'skip'` when the cell can't take it (a group row, a
   * utility column, not editable, unparsable text, refused by the validator), `null` when
   * the value doesn't change. Text is parsed as the column's editor would; a value is used
   * as it is.
   */
  private checkedCellChange(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    next: { text: string; plain?: boolean } | { value: unknown },
  ): PendingCellChange<TData> | 'skip' | null {
    if (node.isGroupRow || isUtilityColumn(col) || !this.isCellEditable(node, col)) return 'skip';
    const oldValue = getRawCellValue(node, col, this.api);
    let value: unknown;
    if ('text' in next) {
      const parsed = this.parsePastedValue(node, col, oldValue, next.text, next.plain);
      if (!parsed.ok) return 'skip';
      value = parsed.value;
    } else {
      value = next.value;
    }
    if (col.validator) {
      const error = col.validator({
        value,
        oldValue,
        data: node.data,
        node,
        colDef: col,
        api: this.api,
      });
      if (error) return 'skip';
    }
    if (sameCellValue(oldValue, value)) return null;
    return { node, colDef: col, oldValue, newValue: value };
  }

  /**
   * Whether a cell is covered by another cell's column span (`colSpan`), so it is not shown:
   * a test by flat displayed column index. Paste, fill and find all leave covered cells
   * alone. Build it once per pass; it is always false when no displayed column spans.
   */
  private spanCoverage(): (node: RowNode<TData>, flatIndex: number) => boolean {
    const cols = this.columnController.getDisplayedColumnsFlat();
    if (!cols.some((c) => c.colSpan !== undefined)) return () => false;
    const byZone = this.columnController.getDisplayedColumnsByZone();
    const zones = [byZone.left, byZone.center, byZone.right];
    return (node, flatIndex) => spanOwnerIndex(node, zones, flatIndex, this.api) !== flatIndex;
  }

  /** The fill handle's settings (`cellSelection.handle`), or null when there is none. */
  private fillHandleConfig(): FillHandleOptions<TData> | null {
    const cfg = this.options.cellSelection;
    if (!cfg || typeof cfg !== 'object' || cfg.handle?.mode !== 'fill') return null;
    return cfg.handle;
  }

  /**
   * The fill handle was dropped: `target` is the selection it was dragged to, sharing one
   * corner with `source`. Bigger: the new cells are filled from the selected ones, per column
   * (up / down) or per row (sideways). Smaller: the cells left behind are cleared, unless
   * `suppressClearOnFillReduction`. One undo step.
   */
  private applyFill(
    source: { top: number; bottom: number; left: number; right: number },
    target: { top: number; bottom: number; left: number; right: number },
    alt: boolean,
  ): void {
    const cfg = this.fillHandleConfig();
    if (!cfg) return;
    const rows = this.rowModel.getDisplayedNodes();
    const cols = this.columnController.getDisplayedColumnsFlat();
    const list: PendingCellChange<TData>[] = [];
    let skipped = 0;
    const take = (change: PendingCellChange<TData> | 'skip' | null) => {
      if (change === 'skip') skipped++;
      else if (change) list.push(change);
    };
    const fillable = (col: ResolvedColDef<TData, unknown> | undefined) =>
      Boolean(col && !col.suppressFillHandle && !isUtilityColumn(col));
    // Cells a span covers are not shown, so they are not filled either
    const covered = this.spanCoverage();

    const vertical = target.top !== source.top || target.bottom !== source.bottom;
    const grows = vertical
      ? target.bottom - target.top > source.bottom - source.top
      : target.right - target.left > source.right - source.left;

    if (!grows) {
      // Shrunk: clear the cells between the new and the old edge
      if (!cfg.suppressClearOnFillReduction) {
        for (let r = source.top; r <= source.bottom; r++) {
          for (let c = source.left; c <= source.right; c++) {
            if (r >= target.top && r <= target.bottom && c >= target.left && c <= target.right) {
              continue;
            }
            const node = rows[r];
            const col = cols[c];
            if (!node || !col || !fillable(col) || covered(node, c)) continue;
            take(this.checkedCellChange(node, col, { text: '' }));
          }
        }
      }
    } else if (vertical) {
      const down = target.bottom > source.bottom;
      const count = down ? target.bottom - source.bottom : source.top - target.top;
      for (let c = source.left; c <= source.right; c++) {
        const col = cols[c];
        if (!col || !fillable(col)) continue;
        const initial: unknown[] = [];
        for (let r = source.top; r <= source.bottom; r++) {
          const node = rows[r];
          if (node) initial.push(getRawCellValue(node, col, this.api));
        }
        if (!down) initial.reverse();
        const values = fillSeries(initial, count, { alt });
        for (let i = 0; i < count; i++) {
          const node = rows[down ? source.bottom + 1 + i : source.top - 1 - i];
          if (!node) break;
          if (covered(node, c)) continue;
          const value = this.customFillValue(cfg, {
            initial,
            index: i,
            value: values[i],
            direction: down ? 'down' : 'up',
            node,
            col,
          });
          take(this.checkedCellChange(node, col, { value }));
        }
      }
    } else {
      const right = target.right > source.right;
      const count = right ? target.right - source.right : source.left - target.left;
      for (let r = source.top; r <= source.bottom; r++) {
        const node = rows[r];
        if (!node) continue;
        const initial: unknown[] = [];
        for (let c = source.left; c <= source.right; c++) {
          const col = cols[c];
          if (col && !isUtilityColumn(col)) initial.push(getRawCellValue(node, col, this.api));
        }
        if (!right) initial.reverse();
        const values = fillSeries(initial, count, { alt });
        for (let i = 0; i < count; i++) {
          const c = right ? source.right + 1 + i : source.left - 1 - i;
          const col = cols[c];
          if (!col) break;
          if (!fillable(col) || covered(node, c)) continue;
          const value = this.customFillValue(cfg, {
            initial,
            index: i,
            value: values[i],
            direction: right ? 'right' : 'left',
            node,
            col,
          });
          // Another column: through text, so it gets that column's type
          take(
            this.checkedCellChange(node, col, {
              text: fillValueText(value),
              plain: typeof value === 'number',
            }),
          );
        }
      }
    }

    const applied = this.applyCellValueChanges(list, 'fill');
    skipped += list.length - applied.length;
    // Select the result; the focus end is where the fill went, so that end is in view
    const upOrLeft = target.top < source.top || target.left < source.left;
    this.setCellRangeInternal(
      upOrLeft
        ? { rowIndex: target.bottom, colIndex: target.right }
        : { rowIndex: target.top, colIndex: target.left },
      upOrLeft
        ? { rowIndex: target.top, colIndex: target.left }
        : { rowIndex: target.bottom, colIndex: target.right },
    );
    this.renderer.announce(
      skipped > 0
        ? this.t('filledCellsSkipped', { count: applied.length, skipped })
        : this.t('filledCells', { count: applied.length }),
    );
  }

  private customFillValue(
    cfg: FillHandleOptions<TData>,
    p: {
      initial: unknown[];
      index: number;
      value: unknown;
      direction: FillOperationParams<TData>['direction'];
      node: RowNode<TData>;
      col: ResolvedColDef<TData, unknown>;
    },
  ): unknown {
    if (!cfg.setFillValue) return p.value;
    const custom = cfg.setFillValue({
      initialValues: [...p.initial],
      currentIndex: p.index,
      currentCellValue: getRawCellValue(p.node, p.col, this.api),
      direction: p.direction,
      value: p.value,
      node: p.node,
      data: p.node.data,
      colDef: p.col,
      api: this.api,
    });
    return custom === false ? p.value : custom;
  }

  /**
   * Converts pasted text to the column's value type, reading it the way the column shows
   * values: number presets read their own format (locale, percent scale), date columns their
   * formatted dates, boolean columns their labels. `plain` marks a number the grid itself
   * wrote as `String(value)` (a fill, or a paste of its own copy of a number in a column
   * without a `valueFormatter`), which is read as it is rather than in a locale.
   */
  private parsePastedValue(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    text: string,
    plain = false,
  ): { ok: true; value: unknown } | { ok: false } {
    if (col.valueParser) {
      return { ok: true, value: this.parseCellValue(node, col, oldValue, text, 'text') };
    }
    const editor = resolveCellEditor(node, col, {
      api: this.api,
      registry: this.options.cellEditors,
      mountAdapter: this.options.componentMountAdapter,
    });
    const type: CellEditorType =
      editor.kind === 'builtin'
        ? editor.type
        : col.dataType === 'number' || col.dataType === 'date'
          ? col.dataType
          : 'text';
    const trimmed = text.trim();
    if (type === 'number' || col.dataType === 'number') {
      if (trimmed === '') return { ok: true, value: null };
      const parse = getPasteNumberParser(col.valueFormatter);
      const num =
        plain && isPlainNumberText(trimmed)
          ? Number(trimmed)
          : parse
            ? parse(trimmed, this.options.locale)
            : parsePastedNumber(trimmed, this.options.locale);
      return num === null ? { ok: false } : { ok: true, value: num };
    }
    if (type === 'checkbox' || col.dataType === 'boolean') {
      const lower = normalizeShownText(trimmed);
      // The column's own labels first (booleanColumn's trueLabel / falseLabel, localized)
      const yes = this.formatPastedCandidate(node, col, true);
      const no = this.formatPastedCandidate(node, col, false);
      if (yes !== null && no !== null && normalizeShownText(yes) !== normalizeShownText(no)) {
        if (lower !== '' && lower === normalizeShownText(yes)) return { ok: true, value: true };
        if (lower !== '' && lower === normalizeShownText(no)) return { ok: true, value: false };
      }
      if (['true', 'yes', 'on', '1', 'x', '✓'].includes(lower)) return { ok: true, value: true };
      if (['false', 'no', 'off', '0', ''].includes(lower)) return { ok: true, value: false };
      return { ok: false };
    }
    if (type === 'select' && editor.params.values) {
      const options = normalizeEditorOptions(editor.params.values);
      const match =
        options.find((o) => String(o.value) === trimmed) ??
        options.find((o) => o.label.toLowerCase() === trimmed.toLowerCase());
      return match ? { ok: true, value: match.value } : { ok: false };
    }
    if (type === 'date' || col.dataType === 'date') {
      return parsePastedDate(text, oldValue, (value) =>
        this.formatPastedCandidate(node, col, value),
      );
    }
    return { ok: true, value: this.parseCellValue(node, col, oldValue, text, type) };
  }

  /** The text a cell would show for `value`, or null when the column's formatter throws. */
  private formatPastedCandidate(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    value: unknown,
  ): string | null {
    try {
      return getFormattedCellValue(node, col, value, this.api);
    } catch {
      return null;
    }
  }

  /** `filterPanel`: the columns with a section, and the kind of control each gets. */
  private filterPanelColumns(): Array<{
    col: ResolvedColDef<TData, unknown>;
    kind: 'set' | 'number' | 'date' | 'text';
  }> {
    const f = this.options.filterPanel;
    const listed = typeof f === 'object' && f.columns ? f.columns : null;
    const all = this.columnController.getAllColumns();
    const pick = listed
      ? listed
          .map((id) => all.find((c) => c.colId === id))
          .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c))
      : all;
    const out: Array<{
      col: ResolvedColDef<TData, unknown>;
      kind: 'set' | 'number' | 'date' | 'text';
    }> = [];
    for (const col of pick) {
      if (isUtilityColumn(col)) continue;
      const type = resolveColumnFilterType(col);
      if (!type) continue;
      if (type === 'text' && !listed) continue;
      out.push({
        col,
        kind: type === 'set' || type === 'number' || type === 'date' ? type : 'text',
      });
    }
    return out;
  }

  /**
   * `filterPanel` checkboxes: each value of these columns with the number of rows that pass
   * the search and every other column's filter (a column's own filter doesn't narrow its own
   * counts). One pass over the rows: a row failing no filter counts for every column, a row
   * failing only one column's filter counts for that column. Server-side rows give the
   * known values without counts.
   */
  private computeFacetValues(
    colIds: string[],
  ): Record<string, Array<{ key: string; count: number | null }>> {
    const cols = colIds
      .map((id) => this.columnController.getAllColumns().find((c) => c.colId === id))
      .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
    const out: Record<string, Array<{ key: string; count: number | null }>> = {};
    if (this.rowModel.getMode() !== 'clientSide') {
      for (const col of cols) {
        out[col.colId] = this.renderer
          ? this.rowModel
              .getDistinctValues(col, this.api, false)
              .map((key) => ({ key, count: null }))
          : [];
      }
      return out;
    }
    const allCols = this.columnController.getAllColumns();
    const external = this.getExternalFilter();
    const nodes = this.rowModel
      .getAllNodes()
      .filter((n) => !n.isGroupRow && (!external || external(n)));
    const searched = this.quickFilterText.trim()
      ? filterRowNodes(
          nodes,
          allCols,
          {},
          this.quickFilterText,
          this.api,
          this.options.searchSyntax !== false,
          null,
          this.options.locale,
          this.rowModel.quickFilterCache,
        )
      : nodes;
    const active = Object.entries(this.filterModel)
      .map(([colId, model]) => ({ colId, col: allCols.find((c) => c.colId === colId), model }))
      .filter(
        (
          e,
        ): e is { colId: string; col: ResolvedColDef<TData, unknown>; model: ColumnFilterModel } =>
          Boolean(e.col && e.model),
      );
    const counts = new Map<string, Map<string, number>>(cols.map((c) => [c.colId, new Map()]));
    const keyOf = (node: RowNode<TData>, col: ResolvedColDef<TData, unknown>) =>
      getCellSetKey(node, col, getRawCellValue(node, col, this.api), this.api);
    for (const node of searched) {
      let failedCol: string | null = null;
      let failures = 0;
      for (const { colId, col, model } of active) {
        if (!matchesColumnFilter(node, col, model, this.api)) {
          failures++;
          failedCol = colId;
          if (failures > 1) break;
        }
      }
      if (failures > 1) continue;
      for (const col of cols) {
        if (failures === 1 && failedCol !== col.colId) continue;
        const key = keyOf(node, col);
        const m = counts.get(col.colId)!;
        m.set(key, (m.get(key) ?? 0) + 1);
      }
    }
    for (const col of cols) {
      const m = counts.get(col.colId)!;
      // Values the set filter offers (filterValues) show too, with 0 when no row has them
      const fv = col.filterValues;
      const offered = Array.isArray(fv)
        ? fv
        : typeof fv === 'function'
          ? fv({ values: [...m.keys()], colDef: col, api: this.api })
          : [];
      for (const v of offered) if (!m.has(v)) m.set(v, 0);
      out[col.colId] = [...m.entries()].map(([key, count]) => ({ key, count }));
    }
    return out;
  }

  /** `api.getColumnInsights` and the column menu's summary. */
  private computeColumnInsights(colId: string): ColumnInsights | null {
    if (this.rowModel.getMode() !== 'clientSide') return null;
    const col = this.columnController.getAllColumns().find((c) => c.colId === colId);
    if (!col || isUtilityColumn(col)) return null;
    const nodes = this.rowModel.getRealFilteredNodes().filter((n) => !n.isGroupRow);
    const distinct = new Set<string>();
    let empty = 0;
    let numCount = 0;
    let sum = 0;
    let min: { key: number; raw: unknown } | null = null;
    let max: { key: number; raw: unknown } | null = null;
    const isDate = col.dataType === 'date';
    const toKey = (raw: unknown): number | null => {
      if (isDate) {
        if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
        if (typeof raw === 'number') return raw;
        if (typeof raw === 'string') {
          const d = parseLocalDate(raw) ?? new Date(raw);
          return Number.isNaN(d.getTime()) ? null : d.getTime();
        }
        return null;
      }
      return isNumericCell(raw, col) ? Number(raw) : null;
    };
    for (const node of nodes) {
      const raw = getRawCellValue(node, col, this.api);
      if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && !raw.length)) {
        empty++;
        continue;
      }
      distinct.add(
        raw instanceof Date
          ? String(raw.getTime())
          : typeof raw === 'object'
            ? JSON.stringify(raw)
            : String(raw),
      );
      const key = toKey(raw);
      if (key === null) continue;
      numCount++;
      sum += key;
      if (!min || key < min.key) min = { key, raw };
      if (!max || key > max.key) max = { key, raw };
    }
    const filtered = this.hasActiveFilter();
    const out: ColumnInsights = {
      rowCount: nodes.length,
      emptyCount: empty,
      distinctCount: distinct.size,
      filtered,
    };
    // Numbers and dates only when (nearly) all values are: a text column with one number
    // in it is not a number column
    const nonEmpty = nodes.length - empty;
    if (min && max && numCount >= Math.max(1, nonEmpty * 0.9)) {
      const dummyNode: RowNode<TData> = {
        id: '__st_insights__',
        data: {} as TData,
        sourceIndex: -1,
        rowIndex: -1,
        selected: false,
      };
      const format = (raw: unknown) => {
        try {
          return getFormattedCellValue(dummyNode, col, raw, this.api);
        } catch {
          return String(raw);
        }
      };
      out.min = format(min.raw);
      out.max = format(max.raw);
      if (!isDate) {
        const avg = sum / numCount;
        out.avg = format(averageForFormatter(col, avg));
      }
    }
    return out;
  }

  /**
   * `rowDragManaged`: rows can only be moved where the order on screen is their own order.
   * Without it the app decides, so dragging is always on.
   */
  private rowDragBlockedReason(): string | null {
    if (!this.options.rowDragManaged) return null;
    const blocked =
      this.rowModel.getMode() !== 'clientSide' ||
      this.sortModel.length > 0 ||
      // The external filter counts while it is on, and while the rows it hid are still hidden
      this.hasActiveFilter() ||
      this.externalFilterOn ||
      Boolean(this.options.pagination) ||
      Boolean(this.options.treeData) ||
      this.isRowGroupingActive();
    return blocked ? this.t('rowDragBlocked') : null;
  }

  private handleRowDragEnd(rowId: string, fromIndex: number, toIndex: number): void {
    const node = this.rowModel.getNodeById(rowId);
    if (!node || fromIndex === toIndex) return;
    if (this.options.rowDragManaged) {
      if (this.rowDragBlockedReason()) return;
      if (this.rowModel.moveRow(rowId, toIndex)) this.recomputeAndRender();
    }
    this.renderer.announce(
      this.t('rowMoved', {
        position: toIndex + 1,
        count: this.rowModel.getDisplayedNodes().length,
      }),
    );
    const payload = { api: this.api, node, data: node.data, fromIndex, toIndex };
    this.emit('rowDragEnd', payload);
  }

  /** Classes from `getRowClass` and `rowClassRules` for a body row. */
  private resolveRowClasses(node: RowNode<TData>, rowIndex: number): string[] {
    const { getRowClass, rowClassRules } = this.options;
    if (!getRowClass && !rowClassRules) return [];
    const params = { data: node.data, node, rowIndex, api: this.api };
    const out: string[] = [];
    const add = (value: string | string[] | null | undefined) => {
      for (const part of Array.isArray(value) ? value : (value ?? '').split(' ')) {
        const cls = part.trim();
        if (cls && !out.includes(cls)) out.push(cls);
      }
    };
    if (getRowClass) add(getRowClass(params));
    if (rowClassRules) {
      for (const [cls, rule] of Object.entries(rowClassRules)) {
        if (rule(params)) add(cls);
      }
    }
    return out;
  }

  private createPluginHost(): GridPluginHost<TData> {
    return {
      api: this.api,
      rootEl: this.renderer.getRootElement(),
      mainEl: this.renderer.getMainElement(),
      refreshToolbar: () => {
        if (!this.destroyed) this.renderer.refreshToolbar();
      },
    };
  }

  private collectPluginToolbarItems(): GridPluginToolbarItem[] {
    if (this.pluginEntries.size === 0) return [];
    const items: GridPluginToolbarItem[] = [];
    for (const entry of this.pluginEntries.values()) {
      const contributed = this.callPlugin(entry.plugin, 'getToolbarItems', () =>
        entry.instance.getToolbarItems?.(),
      );
      if (contributed && contributed.length > 0) items.push(...contributed);
    }
    return items;
  }

  private collectPluginContextMenuItems(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
  ): ContextMenuItemDef<TData>[] {
    if (this.pluginEntries.size === 0) return [];
    const params: ContextMenuParams<TData> = {
      api: this.api,
      node,
      data: node.data,
      colDef,
      value: getRawCellValue(node, colDef, this.api),
      rowIndex,
    };
    const items: ContextMenuItemDef<TData>[] = [];
    for (const entry of this.pluginEntries.values()) {
      const contributed = this.callPlugin(entry.plugin, 'getContextMenuItems', () =>
        entry.instance.getContextMenuItems?.(params),
      );
      if (contributed && contributed.length > 0) items.push(...contributed);
    }
    return items;
  }

  private syncOptionPlugins(nextPlugins: GridPlugin<TData>[] = []): void {
    // A late update from a framework after destroy must not set plugins up again
    if (this.destroyed) return;
    const nextById = new Map<string, GridPlugin<TData>>();
    for (const plugin of nextPlugins) {
      if (plugin) nextById.set(plugin.id, plugin);
    }
    let toolbarMayHaveChanged = false;
    for (const [id, entry] of [...this.pluginEntries]) {
      if (entry.imperative) continue;
      if (!nextById.has(id)) {
        this.pluginEntries.delete(id);
        this.callPlugin(entry.plugin, 'destroy', () => entry.instance.destroy?.());
        toolbarMayHaveChanged = true;
      }
    }
    const host = this.createPluginHost();
    for (const [id, plugin] of nextById) {
      const existing = this.pluginEntries.get(id);
      if (existing) {
        existing.plugin = plugin;
        this.callPlugin(plugin, 'update', () => existing.instance.update?.(plugin));
        toolbarMayHaveChanged = true;
        continue;
      }
      const instance = this.setupPlugin(plugin, host);
      if (!instance) continue;
      this.pluginEntries.set(id, { plugin, instance, imperative: false, registration: null });
      toolbarMayHaveChanged = true;
    }
    if (toolbarMayHaveChanged && !this.destroyed) {
      this.renderer.refreshToolbar();
    }
  }

  /**
   * Fires a grid event: first the `on*` handler from the options, then the `api.on`
   * listeners. A handler that throws is reported with `console.error` and the others still
   * run, so an app bug cannot cut the grid's own work short. While the constructor runs, events
   * other than `gridReady` are held and fire right after it.
   */
  private emit<K extends keyof GridEventMap<TData>>(
    event: K,
    payload: GridEventMap<TData>[K],
  ): void {
    if (this.constructing && event !== 'gridReady') {
      this.heldEvents.push(() => this.emit(event, payload));
      return;
    }
    const handler = this.options[EVENT_OPTION[event]] as
      | ((payload: GridEventMap<TData>[K]) => void)
      | undefined;
    // What a listener changes through the API is its own change, not the user's
    this.withSource('api', () => {
      if (handler) {
        try {
          handler.call(this.options, payload);
        } catch (err) {
          console.error(`[stramien] ${event} listener failed.`, err);
        }
      }
      this.eventBus.emit(event, payload);
    });
  }

  /**
   * Runs `run` with `source` as the `source` of the sort, filter and column events it fires.
   * The grid's own controls change the grid through the API, inside `withSource('ui', …)`.
   */
  private withSource<R>(source: GridEventSource, run: () => R): R {
    const previous = this.changeSource;
    this.changeSource = source;
    try {
      return run();
    } finally {
      this.changeSource = previous;
    }
  }

  /**
   * Runs a hook of a plugin. A plugin that throws is reported, and the grid goes on without
   * what the hook would have given.
   */
  private callPlugin<R>(plugin: GridPlugin<TData>, hook: string, run: () => R): R | undefined {
    try {
      return run();
    } catch (err) {
      console.error(`[stramien] plugin "${plugin.id}" failed in ${hook}.`, err);
      return undefined;
    }
  }

  /**
   * Runs `plugin.setup`. A plugin that throws is reported and left out, so that it cannot
   * take the grid down with it.
   */
  private setupPlugin(
    plugin: GridPlugin<TData>,
    host: GridPluginHost<TData>,
  ): GridPluginInstance<TData> | null {
    try {
      return plugin.setup(host) ?? {};
    } catch (err) {
      console.error(`[stramien] plugin "${plugin.id}" failed in setup and was skipped.`, err);
      return null;
    }
  }

  private registerPluginInternal(plugin: GridPlugin<TData>): () => void {
    if (this.destroyed) return () => {};
    // The unregister function below removes the entry only while this call still owns it:
    // a later `registerPlugin` with the same id takes it over, an option sync does not
    const registration = {};
    const existing = this.pluginEntries.get(plugin.id);
    if (existing) {
      existing.plugin = plugin;
      existing.imperative = true;
      existing.registration = registration;
      this.callPlugin(plugin, 'update', () => existing.instance.update?.(plugin));
      this.renderer.refreshToolbar();
    } else {
      const instance = this.setupPlugin(plugin, this.createPluginHost());
      if (!instance) return () => {};
      this.pluginEntries.set(plugin.id, { plugin, instance, imperative: true, registration });
      this.renderer.refreshToolbar();
    }
    return () => {
      const current = this.pluginEntries.get(plugin.id);
      if (!current || current.registration !== registration) return;
      this.pluginEntries.delete(plugin.id);
      this.callPlugin(current.plugin, 'destroy', () => current.instance.destroy?.());
      if (!this.destroyed) this.renderer.refreshToolbar();
    };
  }

  /** Items of the context menu for a cell, or `null` for the browser's own menu. */
  private resolveContextMenuItems(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
  ): ContextMenuItemDef<TData>[] | null {
    const { contextMenu, getContextMenuItems } = this.options;
    const pluginItems =
      contextMenu === false ? [] : this.collectPluginContextMenuItems(node, colDef, rowIndex);
    if (
      contextMenu === false ||
      (!contextMenu && !getContextMenuItems && pluginItems.length === 0)
    ) {
      return null;
    }
    const defaultItems: ContextMenuBuiltInItem[] = ['copy', 'copyWithHeaders', 'separator'];
    if (this.rowModel.getMode() === 'clientSide' || this.options.csvExport) {
      defaultItems.push('exportCsv');
    }
    if (this.options.excelExport) defaultItems.push('exportExcel');
    const items: ContextMenuItemDef<TData>[] | null | undefined = getContextMenuItems
      ? getContextMenuItems({
          api: this.api,
          node,
          data: node.data,
          colDef,
          value: getRawCellValue(node, colDef, this.api),
          rowIndex,
          defaultItems: [...defaultItems],
        })
      : defaultItems;
    // A handler that returns no items asks for no menu on this cell: plugins don't add one
    if (!items || items.length === 0) return null;
    if (pluginItems.length === 0) return items;
    // Plugin items come last, whatever the handler did with `defaultItems`
    return items.at(-1) === 'separator'
      ? [...items, ...pluginItems]
      : [...items, 'separator', ...pluginItems];
  }

  /**
   * The selected rows to copy, in the order on screen (the tree order with grouping or tree
   * data, collapsed rows included), leaving out rows a filter hides. Server-side rows keep the
   * selection order, with the selected rows of other pages.
   */
  private getSelectedNodesInDisplayOrder(): RowNode<TData>[] {
    const selected = this.selectionController.getSelectedNodes(this.rowModel.getAllNodes());
    if (selected.length === 0 || this.rowModel.getMode() === 'serverSide') return selected;
    const ordered =
      this.options.treeData || this.isRowGroupingActive()
        ? this.rowModel.getTreeOrderedNodes()
        : this.rowModel.getSortedNodes();
    const wanted = new Set(selected);
    return ordered.filter((n) => wanted.has(n));
  }

  /**
   * Copies cells as tab-separated text. Ctrl/Cmd+C copies the selected block of cells, else
   * the selected rows, else the focused cell. From the context menu: the block or the
   * selected rows only when the clicked cell is part of them, else just that cell. A cell
   * with a tab or line break is quoted, as spreadsheets do; formula-like text gets a `'`
   * unless `clipboardSanitizeFormulas` is `false`.
   */
  private handleCopy(
    rowIndex: number,
    colIndex: number,
    { fromMenu = false, withHeaders = false } = {},
  ): void {
    const selectedNodes = this.getSelectedNodesInDisplayOrder();
    const range = this.getCellRangeBounds();
    const displayedCols = this.columnController.getDisplayedColumnsFlat();
    const clickedNode = this.rowModel.getDisplayedNodes()[rowIndex];
    const inRange =
      range &&
      rowIndex >= range.top &&
      rowIndex <= range.bottom &&
      colIndex >= range.left &&
      colIndex <= range.right;
    // The block to copy: formatted cell text by row and column, and its columns
    let block: { rows: RowNode<TData>[]; cols: ResolvedColDef<TData, unknown>[] } | null = null;
    let single: {
      col: ResolvedColDef<TData, unknown>;
      text: string;
      raw?: unknown;
      plain: boolean;
    } | null = null;
    if (range && (range.bottom > range.top || range.right > range.left) && (!fromMenu || inRange)) {
      block = {
        rows: this.rowModel.getDisplayedNodes().slice(range.top, range.bottom + 1),
        cols: displayedCols.slice(range.left, range.right + 1),
      };
    } else if (
      selectedNodes.length > 0 &&
      (!fromMenu || (clickedNode?.selected && selectedNodes.length > 1))
    ) {
      block = { rows: selectedNodes, cols: displayedCols };
    } else {
      const node = clickedNode;
      const col = displayedCols[colIndex];
      if (!node || !col || isUtilityColumn(col)) return;
      if (
        node.isGroupRow &&
        this.isRowGroupingActive() &&
        col.colId === this.resolveTreeColumnId()
      ) {
        // The hierarchy cell of a group row shows (and copies) the group key
        single = { col, text: this.groupRowLabel(node), plain: false };
      } else {
        const raw = getRawCellValue(node, col, this.api);
        // Copied text keeps the raw number of columns without a valueFormatter
        single = {
          col,
          text: getFormattedCellValue(node, col, raw, this.api, { implicitFormat: false }),
          raw,
          plain: !col.valueFormatter && typeof raw === 'number',
        };
      }
    }

    // Formula-like text gets a `'` (as in CSV export) so a spreadsheet shows it as text
    const sanitize = this.options.clipboardSanitizeFormulas !== false;
    const safe = (text: string, raw?: unknown) =>
      sanitize ? neutraliseClipboardText(text, raw) : text;
    let text: string;
    let html: string | null = null;
    // Per copied cell: a number written as `String(value)` (no valueFormatter)
    let plain: boolean[][];
    if (block) {
      const cols = block.cols.filter((c) => !isUtilityColumn(c) && !c.hide);
      const cells = block.rows.map((node) =>
        cols.map((col) => {
          const raw = getRawCellValue(node, col, this.api);
          return {
            text: safe(
              getFormattedCellValue(node, col, raw, this.api, { implicitFormat: false }),
              raw,
            ),
            plain: !col.valueFormatter && typeof raw === 'number',
          };
        }),
      );
      const body = cells.map((r) => r.map((c) => c.text));
      plain = cells.map((r) => r.map((c) => c.plain));
      const header = withHeaders ? cols.map((c) => safe(c.headerName)) : null;
      text = [...(header ? [header] : []), ...body]
        .map((r) => r.map(toTsvField).join('\t'))
        .join('\n');
      if (this.options.copyHtml !== false) {
        html = buildHtmlTable(
          header,
          body,
          cols.map((c) => c.align === 'right' || c.dataType === 'number'),
        );
      }
    } else if (single) {
      const value = toTsvField(safe(single.text, single.raw));
      text = withHeaders ? `${toTsvField(safe(single.col.headerName))}\n${value}` : value;
      plain = [[single.plain]];
    } else {
      return;
    }
    if (!text) return;
    this.lastCopy = { key: clipboardTextKey(text), headerRow: withHeaders, plain };
    this.writeClipboard(text, html);
  }

  /**
   * Puts text on the clipboard, with an HTML version next to it when given (pasting into a
   * document or chat app then keeps the table). Falls back to text only where the browser
   * can't write HTML.
   */
  private writeClipboard(text: string, html: string | null): void {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    const done = () => this.renderer.announce(this.t('copied'));
    const failed = () => this.renderer.announce(this.t('copyFailed'));
    const writeText = () => {
      if (!navigator.clipboard.writeText) return failed();
      navigator.clipboard.writeText(text).then(done, failed);
    };
    if (html && typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
      const item = new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      });
      navigator.clipboard.write([item]).then(done, writeText);
      return;
    }
    writeText();
  }

  private emitStateChanged(): void {
    const payload = { api: this.api, state: this.api.getState() };
    this.emit('stateChanged', payload);
  }

  /** Whether the rows come from a cursor datasource (`getRowsAfter`). */
  private isCursorSource(): boolean {
    return (
      this.rowModel.getMode() === 'serverSide' &&
      this.serverDatasource !== null &&
      'getRowsAfter' in this.serverDatasource
    );
  }

  /** Whether the rows come from an offset datasource (`getRows`) without pagination. */
  private isOffsetScrollSource(): boolean {
    return (
      this.rowModel.getMode() === 'serverSide' &&
      this.serverDatasource !== null &&
      !('getRowsAfter' in this.serverDatasource) &&
      !this.rowModel.getPaginationState().enabled
    );
  }

  /** Whether scrolling near the end loads more rows from the server. */
  private loadsMoreOnScroll(): boolean {
    return this.isCursorSource() || this.isOffsetScrollSource();
  }

  /** Loads the next cursor page or offset block, when one follows and none is loading. */
  private loadMoreRows(): void {
    if (this.isCursorSource()) void this.fetchCursorPage(false);
    else if (this.isOffsetScrollSource()) void this.fetchOffsetBlock();
  }

  /**
   * Offset datasource without pagination: what a block from `startRow`, asked with `requested`
   * rows, says about the rows after it. A block shorter than asked (or empty) ends the list,
   * as does reaching `totalRows`. At the end, the total is the rows loaded, so the grid never
   * counts rows it cannot reach.
   */
  private offsetBlockEnd(
    startRow: number,
    requested: number,
    received: number,
    totalRows: number,
  ): { nextRow: number; hasMore: boolean; total: number } {
    // The next block starts where this one ended on the server, not at the loaded row count:
    // rows dropped as already loaded (same id) must not make the grid ask the same block again
    const nextRow = startRow + received;
    const hasMore = received > 0 && received >= requested && nextRow < totalRows;
    // A total of 0 makes the row model count the rows it holds
    return { nextRow, hasMore, total: hasMore ? totalRows : 0 };
  }

  /** The rows an offset datasource without pagination is asked for at once. */
  private offsetBlockSize(): number {
    return Math.max(50, this.rowModel.getPaginationState().pageSize);
  }

  /**
   * Offset datasource without pagination: loads the block after the rows loaded so far
   * (`startRow` is where the previous block ended). A failed block keeps the loaded rows and
   * offers to try again; a block for an older query is dropped.
   */
  private async fetchOffsetBlock(): Promise<void> {
    const ds = this.serverDatasource as ServerSideDatasource<TData> | null;
    if (this.destroyed || !ds || !this.isOffsetScrollSource()) return;
    if (this.cursorLoadingMore || !this.offsetHasMore || this.loading) return;

    const controller = new AbortController();
    this.cursorMoreController = controller;
    const seq = this.serverRequestSeq;
    const pageSize = this.offsetBlockSize();
    const startRow = this.offsetNextRow;

    this.cursorLoadingMore = true;
    this.renderer.setLoadMoreError(null);
    this.renderer.setLoadingMore(true);

    const stale = () =>
      this.destroyed || seq !== this.serverRequestSeq || controller.signal.aborted;
    // Guarded like the first block: rendering and events come after, so an error in an app's
    // event handler is not shown as a load error with Retry.
    try {
      const res = await ds.getRows({
        startRow,
        endRow: startRow + pageSize,
        page: Math.floor(startRow / pageSize),
        pageSize,
        sortModel: copyPlain(this.sortModel),
        filterModel: copyPlain(this.filterModel),
        quickFilterText: this.quickFilterText,
        signal: controller.signal,
      });
      if (stale()) return;
      const end = this.offsetBlockEnd(startRow, pageSize, res.rows.length, res.totalRows);
      this.rowModel.appendServerRows(
        res.rows,
        this.options.getRowId,
        this.selectionController.getSelectedIds(),
        res.distinctValues,
        end.total,
      );
      // Taken in only once the rows are, so a bad response retries the same block
      this.offsetNextRow = end.nextRow;
      this.offsetHasMore = end.hasMore;
    } catch (err) {
      if (stale()) return;
      this.cursorLoadingMore = false;
      this.renderer.setLoadingMore(false);
      this.renderer.setLoadMoreError(err instanceof Error ? err.message : this.t('loadError'));
      return;
    }
    this.cursorMoreController = null;
    this.cursorLoadingMore = false;
    this.renderer.setLoadingMore(false);
    this.syncSelectionAndExpansion();
    this.renderServerRows();
    // A block shorter than the viewport: check again whether the end is still in view
    this.renderer.scheduleVisibleEndCheck();
    this.emitModelUpdated();
  }

  /**
   * Cursor datasource: loads the first page (`reset`, after a sort, filter or search change)
   * or the next one. A failed first page shows the error overlay; a failed later page keeps
   * the loaded rows and offers to try again. Responses for an older query are dropped.
   */
  private async fetchCursorPage(reset: boolean): Promise<void> {
    const ds = this.serverDatasource as CursorDatasource<TData> | null;
    if (this.destroyed || !ds || !this.isCursorSource()) return;
    if (!reset && (this.cursorLoadingMore || !this.cursorHasMore || this.loading)) return;

    if (reset) {
      this.activeAbortController?.abort();
      this.cursorMoreController?.abort();
      this.cursorMoreController = null;
      this.cursorLoadingMore = false;
    }
    const controller = new AbortController();
    if (reset) this.activeAbortController = controller;
    else this.cursorMoreController = controller;
    const seq = reset ? ++this.serverRequestSeq : this.serverRequestSeq;
    const cursor = reset ? null : this.cursorNext;

    if (reset) {
      this.loading = true;
      this.errorMessage = null;
      this.renderer.setLoadMoreError(null);
      this.renderer.setLoadingState(true);
    } else {
      this.cursorLoadingMore = true;
      this.renderer.setLoadMoreError(null);
      this.renderer.setLoadingMore(true);
    }

    const stale = () =>
      this.destroyed || seq !== this.serverRequestSeq || controller.signal.aborted;
    // The request and taking in its rows are guarded: a failed request or a bad response is a
    // load error. Rendering and events come after, so that an error in an app's event handler
    // is not shown as a load error with Retry.
    let res: Awaited<ReturnType<CursorDatasource<TData>['getRowsAfter']>>;
    try {
      res = await ds.getRowsAfter({
        cursor,
        pageSize: Math.max(1, this.options.paginationPageSize ?? 50),
        sortModel: copyPlain(this.sortModel),
        filterModel: copyPlain(this.filterModel),
        quickFilterText: this.quickFilterText,
        signal: controller.signal,
      });
      if (stale()) return;
      if (reset) {
        this.rowModel.setServerPageData(
          res.rows,
          res.rows.length,
          this.options.getRowId,
          this.selectionController.getSelectedIds(),
          res.distinctValues,
        );
        // A new first page: undo steps for the old rows would write stale values. Cleared only
        // once the rows are taken in, so a bad response keeps the history of the rows shown.
        this.undoRedoStack.clear();
      } else {
        this.rowModel.appendServerRows(
          res.rows,
          this.options.getRowId,
          this.selectionController.getSelectedIds(),
          res.distinctValues,
        );
      }
    } catch (err) {
      if (stale()) return;
      const message = err instanceof Error ? err.message : this.t('loadError');
      if (reset) {
        this.loading = false;
        this.errorMessage = message;
        this.renderer.renderBody();
      } else {
        this.cursorLoadingMore = false;
        this.renderer.setLoadingMore(false);
        this.renderer.setLoadMoreError(message);
      }
      return;
    }
    this.cursorNext = res.nextCursor ?? null;
    this.cursorHasMore = res.hasMore ?? (res.nextCursor !== null && res.nextCursor !== undefined);
    // An empty page ends the list, even if the server says there is more (no endless loop)
    if (res.rows.length === 0) this.cursorHasMore = false;
    if (reset) {
      this.loading = false;
      // New results start at the top, not where the previous ones were scrolled to
      this.renderer.resetBodyScroll();
    } else {
      this.cursorLoadingMore = false;
      this.renderer.setLoadingMore(false);
    }
    this.syncSelectionAndExpansion();
    this.renderServerRows();
    // A page shorter than the viewport: check again whether the end is still in view
    this.rowsNearEndFiredCount = -1;
    this.renderer.scheduleVisibleEndCheck();
    this.emitModelUpdated();
  }

  /**
   * Ends the server requests in flight: aborts their signals and makes any late response
   * stale, so rows from a datasource or row model that is no longer in use never land. The
   * loading state of those requests (the overlay, the loading bar) is cleared with them.
   */
  private invalidateServerRequests(): void {
    this.activeAbortController?.abort();
    this.activeAbortController = null;
    this.cursorMoreController?.abort();
    this.cursorMoreController = null;
    this.serverRequestSeq++;
    if (this.destroyed) return;
    if (this.cursorLoadingMore) {
      this.cursorLoadingMore = false;
      this.renderer.setLoadingMore(false);
    }
    // A Retry for a next page of the old datasource has nothing left to retry
    this.renderer.setLoadMoreError(null);
    // The loading option of the app stays; only the loading of the requests ends
    const loading = Boolean(this.options.loading);
    if (this.loading !== loading) {
      this.loading = loading;
      this.renderer.setLoadingState(loading);
    }
  }

  /**
   * The page size to keep when pagination is configured again: the current one (from
   * initialState or picked by the user), unless `paginationPageSize` itself changed.
   */
  private currentPageSize(pageSizeOptionChanged = false): number {
    return pageSizeOptionChanged
      ? (this.options.paginationPageSize ?? 25)
      : this.rowModel.getPaginationState().pageSize;
  }

  private async fetchServerSideRows(): Promise<void> {
    if (this.destroyed || this.rowModel.getMode() !== 'serverSide' || !this.serverDatasource) {
      return;
    }
    if ('getRowsAfter' in this.serverDatasource) {
      await this.fetchCursorPage(true);
      return;
    }

    this.activeAbortController?.abort();
    // A next block for the old query has nothing to add to the new rows
    this.cursorMoreController?.abort();
    this.cursorMoreController = null;
    if (this.cursorLoadingMore) {
      this.cursorLoadingMore = false;
      this.renderer.setLoadingMore(false);
    }
    this.renderer.setLoadMoreError(null);
    this.offsetHasMore = false;
    const controller = new AbortController();
    this.activeAbortController = controller;
    const seq = ++this.serverRequestSeq;

    const pagination = this.rowModel.getPaginationState();
    const pageSize = pagination.enabled ? pagination.pageSize : this.offsetBlockSize();
    const startRow = pagination.enabled ? pagination.currentPage * pageSize : 0;
    const endRow = startRow + pageSize;
    // Rows loaded on scroll past the first block: their scroll position means nothing for the
    // new first block. A list that fits in one block keeps its place (a refresh, say).
    const loadedOnScroll = !pagination.enabled && this.rowModel.getAllNodes().length > pageSize;

    this.loading = true;
    this.errorMessage = null;
    this.renderer.setLoadingState(true);

    const stale = () =>
      this.destroyed || seq !== this.serverRequestSeq || controller.signal.aborted;
    // The request and taking in its rows are guarded: a failed request or a bad response is a
    // load error. Rendering and events come after, so that an error in an app's event handler
    // is not shown as a load error with Retry.
    try {
      const res = await (this.serverDatasource as ServerSideDatasource<TData>).getRows({
        startRow,
        endRow,
        // Without pagination this is block 0; currentPage may be left over from paging
        page: pagination.enabled ? pagination.currentPage : 0,
        pageSize,
        sortModel: copyPlain(this.sortModel),
        filterModel: copyPlain(this.filterModel),
        quickFilterText: this.quickFilterText,
        signal: controller.signal,
      });
      if (stale()) return;
      // Without pagination this is the first block of rows loaded on scroll
      const end = pagination.enabled
        ? null
        : this.offsetBlockEnd(0, pageSize, res.rows.length, res.totalRows);
      this.rowModel.setServerPageData(
        res.rows,
        end ? Math.max(end.total, res.rows.length) : res.totalRows,
        this.options.getRowId,
        this.selectionController.getSelectedIds(),
        res.distinctValues,
      );
      if (end) {
        this.offsetNextRow = end.nextRow;
        this.offsetHasMore = end.hasMore;
      }
      // Fresh rows from the server: undo steps for the old ones would write stale values.
      // Cleared only once the rows are taken in, so a bad response keeps the history.
      this.undoRedoStack.clear();
    } catch (err) {
      if (stale()) return;
      this.loading = false;
      this.errorMessage = err instanceof Error ? err.message : this.t('loadError');
      this.renderer.renderBody();
      return;
    }

    this.loading = false;
    this.errorMessage = null;
    // New rows start at the top, not where blocks loaded on scroll were scrolled to
    if (loadedOnScroll) this.renderer.resetBodyScroll();
    this.syncSelectionAndExpansion();
    this.renderServerRows();
    // A first block shorter than the viewport: check whether the end is already in view
    this.renderer.scheduleVisibleEndCheck();
    this.emitModelUpdated();
  }

  /**
   * Renders rows taken in from the server. New inferred columns, or a row number column that
   * widens with the row count, move every column, so those render everything.
   */
  private renderServerRows(): void {
    const columnsChanged = this.syncInferredColumns();
    const rowNumbersWidened = this.syncRowNumberWidth();
    if (columnsChanged || rowNumbersWidened) this.renderer.renderAll();
    else this.renderer.renderDataUpdate();
  }

  private getSelectionScopeNodes(): RowNode<TData>[] {
    const scope = this.selectionController.getConfig()?.selectAll ?? 'filtered';
    if (scope === 'all') return this.rowModel.getAllNodes();
    if (scope === 'currentPage') {
      return this.rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow);
    }
    return this.rowModel.getRealFilteredNodes();
  }

  /**
   * The column definitions in use: `columnDefs`, or columns picked from the data when it is
   * left out. Inferred columns keep their objects while the data has the same fields and
   * types, so the user's widths and order stay.
   */
  private resolveColumnDefs(): ColumnDefItem<TData>[] {
    if (this.options.columnDefs !== undefined) {
      this.inferredColumns = null;
      return this.options.columnDefs;
    }
    // Only a sample is looked at: no need to map every row on each recompute
    const nodes = this.rowModel.getAllNodes();
    const sample =
      nodes.length > 0
        ? nodes.slice(0, 100).map((n) => n.data)
        : (this.options.rowData ?? []).slice(0, 100);
    const defs = inferColumnDefs<TData>(sample);
    const signature = inferredColumnsSignature(defs as ColumnDefItem<unknown>[]);
    if (this.inferredColumns?.signature === signature) return this.inferredColumns.defs;
    this.inferredColumns = { signature, defs };
    return defs;
  }

  /**
   * Without `columnDefs`: picks columns again from the current data, and applies them when
   * the fields or their types changed. Returns whether the columns changed.
   */
  private syncInferredColumns(): boolean {
    if (this.options.columnDefs !== undefined) return false;
    const before = this.inferredColumns?.signature;
    const defs = this.resolveColumnDefs();
    if (this.inferredColumns?.signature === before) return false;
    this.columnController.setRowNumbers(this.options.rowNumbers);
    this.columnController.setColumnDefs(
      defs,
      this.options.defaultColDef,
      this.selectionController.getConfig(),
      Boolean(this.options.masterDetail),
      this.options.columnTypes,
    );
    const w = this.renderer?.getColumnFitWidth() ?? 0;
    if (w > 0) this.columnController.setViewportWidth(w);
    return true;
  }

  /** A restored page waits (see pendingPage) until the grid has rows. */
  private hasPendingPageToApply(): boolean {
    return this.pendingPage !== undefined && this.rowModel.getTotalCount() > 0;
  }

  /** Back to the first page, dropping a restored page that is still waiting for rows. */
  private resetPage(): void {
    this.pendingPage = undefined;
    this.rowModel.resetPage();
  }

  /**
   * Recomputes the rows and renders everything again. `keepRows` (sort and filter changes):
   * rows that stay displayed keep their DOM and mounted cell renderers and are only
   * re-indexed, unless the columns change on the way. Group rows are rebuilt, so their
   * changed aggregates are patched.
   */
  private recomputeAndRender(keepRows = false): void {
    if (this.destroyed) return;
    const columnsChanged = this.syncInferredColumns();
    this.syncRowGroupState();
    const groupWidthChanged = this.syncAutoGroupWidth();
    this.applyExternalFilter();
    // Pivot rows and columns follow the filtered rows: those render from scratch
    let reuse = keepRows && !columnsChanged && !groupWidthChanged && !this.isPivotActive();
    const aggBefore = reuse ? this.snapshotTreeAggregates() : null;
    this.rowModel.recompute(
      this.columnController.getAllColumns(),
      this.filterModel,
      this.quickFilterText,
      this.sortModel,
      this.api,
      this.buildTreeConfig(),
    );
    if (this.hasPendingPageToApply()) {
      this.rowModel.setCurrentPage(this.pendingPage!);
      this.pendingPage = undefined;
    }
    this.syncRefreshTimers();
    const selectionPruned = this.syncSelectionAndExpansion();
    // Sorting, filtering or new columns move the cells: drop the selected block
    if (this.cellRange) this.setCellRangeInternal(null, undefined, false);
    // A digit more or less resizes the row number column: every row renders again
    if (this.syncRowNumberWidth()) reuse = false;
    // Columns or formats may have changed: every cell is counted again
    this.findDirtyRows = null;
    this.refreshFind('data');
    let cellChanges: Map<string, CellChangePatch> | undefined;
    if (reuse && aggBefore) {
      cellChanges = new Map();
      this.addTreeAggregateChanges(cellChanges, aggBefore);
    }
    this.renderer.renderAll(reuse ? 'data' : 'full', cellChanges);
    if (selectionPruned) this.emitSelectionChanged();
    this.emitModelUpdated();
  }

  /** The row number column grows with the digits of the row count. */
  private syncRowNumberWidth(): boolean {
    if (!this.options.rowNumbers) return false;
    const total = this.rowModel.getPaginationState().totalRows;
    return this.columnController.setRowNumberDigits(String(Math.max(1, total)).length);
  }

  /**
   * Starts one timer per distinct `ColDef.refreshInterval` that renders those columns' cells
   * on screen again, and stops timers no column needs any more. Runs on every full recompute,
   * so it compares a signature first.
   */
  private syncRefreshTimers(): void {
    const byInterval = new Map<number, Set<string>>();
    for (const col of this.columnController.getAllColumns()) {
      const ms = col.refreshInterval;
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) continue;
      const interval = Math.max(1000, Math.round(ms));
      const ids = byInterval.get(interval) ?? new Set<string>();
      ids.add(col.colId);
      byInterval.set(interval, ids);
    }
    const signature = [...byInterval]
      .map(([ms, ids]) => `${ms}:${[...ids].join(',')}`)
      .sort()
      .join('|');
    if (signature === this.refreshSignature) return;
    this.refreshSignature = signature;
    this.stopRefreshTimers();
    this.refreshColumns = byInterval;
    for (const [interval, ids] of byInterval) {
      this.refreshTimers.push(
        setInterval(() => {
          if (this.destroyed || document.visibilityState === 'hidden') return;
          this.refreshTickingColumns(ids);
        }, interval),
      );
    }
    if (byInterval.size > 0) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private stopRefreshTimers(): void {
    for (const timer of this.refreshTimers) clearInterval(timer);
    this.refreshTimers = [];
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  /**
   * Re-applies selection flags to the current nodes and forgets expanded rows that no longer
   * exist. Returns true when selected rows were dropped because they left the data set.
   */
  private syncSelectionAndExpansion(): boolean {
    const allNodes = this.rowModel.getAllNodes();
    const pruned = this.selectionController.syncNodes(allNodes);
    if (this.rowModel.getMode() === 'clientSide' && this.expandedRowIds.size > 0) {
      for (const id of [...this.expandedRowIds]) {
        if (!this.rowModel.getNodeById(id)) this.expandedRowIds.delete(id);
      }
    }
    return pruned;
  }

  /**
   * The columns whose cells a data change is diffed over. Pivot-generated columns are left
   * out: data rows hold nothing in them (group rows are rebuilt), and with hundreds of pivot
   * keys they would make every transaction read every row hundreds of times.
   */
  private diffedColumns(): ResolvedColDef<TData, unknown>[] {
    return this.columnController
      .getAllColumns()
      .filter((c) => !isUtilityColumn(c) && c.pivotRole === undefined);
  }

  /** The cell values of `nodes` (every row by default), to diff after a data change. */
  private snapshotCellValues(
    nodes: readonly RowNode<TData>[] = this.rowModel.getAllNodes(),
  ): CellSnapshot<TData> {
    const dataCols = this.diffedColumns();
    const rows = new Map<string, { data: TData; values: unknown[] }>();
    for (const node of nodes) {
      const values = new Array<unknown>(dataCols.length);
      for (let i = 0; i < dataCols.length; i++) {
        values[i] = getRawCellValue(node, dataCols[i]!, this.api);
      }
      rows.set(node.id, { data: node.data, values });
    }
    return { colIds: dataCols.map((c) => c.colId), rows };
  }

  /**
   * Adds a row-level entry (empty column id) for a row whose data changed. The renderer then
   * re-renders that row's cells that can read other fields of the row (see `dependsOnRowData`
   * in the renderer) and its open detail panel. Only rendered rows are expanded to cells, so a
   * full data replacement stays cheap.
   */
  private markRowChanged(changes: Map<string, CellChangePatch>, node: RowNode<TData>): void {
    const key = `${node.id}\u0001`;
    if (!changes.has(key)) changes.set(key, {});
  }

  /**
   * The cells (and rows) of `nodes` (every row by default) whose values differ from the
   * snapshot. Past `MAX_DIFFED_CHANGES` it stops and returns only `ALL_ROWS_CHANGED`: the
   * renderer then refreshes every rendered cell.
   */
  private computeCellChanges(
    prevSnapshot: CellSnapshot<TData>,
    nodes: readonly RowNode<TData>[] = this.rowModel.getAllNodes(),
  ): Map<string, CellChangePatch> {
    const changes = new Map<string, CellChangePatch>();
    if (prevSnapshot.rows.size === 0) return changes;

    const dataCols = this.diffedColumns();
    // The columns are the ones of the snapshot, unless they changed in between
    const sameCols =
      dataCols.length === prevSnapshot.colIds.length &&
      dataCols.every((c, i) => c.colId === prevSnapshot.colIds[i]);
    const prevIndexById = sameCols
      ? null
      : new Map(prevSnapshot.colIds.map((id, i) => [id, i] as const));
    const flashEnabled = dataCols.map(
      (col) => col.enableCellChangeFlash ?? this.options.enableCellChangeFlash ?? false,
    );

    let changedCells = 0;
    for (const node of nodes) {
      const prev = prevSnapshot.rows.get(node.id);
      if (!prev) continue;
      let rowChanged = prev.data !== node.data;
      for (let i = 0; i < dataCols.length; i++) {
        const col = dataCols[i]!;
        const prevIdx = prevIndexById ? prevIndexById.get(col.colId) : i;
        if (prevIdx === undefined) continue;
        const prevVal = prev.values[prevIdx];
        const nextVal = getRawCellValue(node, col, this.api);
        if (sameCellValue(prevVal, nextVal)) continue;
        let flash: CellFlashDirection | undefined;
        if (flashEnabled[i]) {
          flash = 'change';
          const [a, b] = [prevVal, nextVal].map((v) => (v instanceof Date ? v.getTime() : v));
          if (typeof a === 'number' && typeof b === 'number') {
            flash = b > a ? 'up' : 'down';
          }
        }
        changes.set(`${node.id}\u0001${col.colId}`, { flash });
        changedCells++;
        rowChanged = true;
      }
      if (rowChanged) this.markRowChanged(changes, node);
      if (changedCells > MAX_DIFFED_CHANGES) return new Map([[ALL_ROWS_CHANGED, {}]]);
    }
    return changes;
  }

  private recomputeDataOnly(
    cellChanges?: Map<string, CellChangePatch>,
    bodyMode?: RenderBodyMode,
  ): void {
    if (this.destroyed) return;
    // New inferred columns, or the first rows for a restored page: everything re-renders
    if (this.syncInferredColumns() || this.hasPendingPageToApply()) {
      this.recomputeAndRender();
      return;
    }
    this.syncRowGroupState();
    const aggBefore = cellChanges ? this.snapshotTreeAggregates() : null;
    // The first rows of a grouped grid size its automatic group column
    this.pivotColumnsChanged = this.syncAutoGroupWidth();
    this.applyExternalFilter();
    this.rowModel.recompute(
      this.columnController.getAllColumns(),
      this.filterModel,
      this.quickFilterText,
      this.sortModel,
      this.api,
      this.buildTreeConfig(),
    );
    const selectionPruned = this.syncSelectionAndExpansion();
    if (this.pivotColumnsChanged) {
      // New pivot keys (data or filter changed them), or a resized automatic group column:
      // the columns and header change
      this.pivotColumnsChanged = false;
      if (this.cellRange) this.setCellRangeInternal(null, undefined, false);
      this.renderer.renderAll();
      if (selectionPruned) this.emitSelectionChanged();
      this.emitModelUpdated();
      return;
    }
    if (cellChanges && aggBefore) this.addTreeAggregateChanges(cellChanges, aggBefore);
    this.refreshFind('data');
    if (this.syncRowNumberWidth()) {
      // A digit more: the column widens, so everything moves
      this.renderer.renderAll();
      if (selectionPruned) this.emitSelectionChanged();
      this.emitModelUpdated();
      return;
    }
    this.renderer.renderDataUpdate(cellChanges, bodyMode);
    if (selectionPruned) this.emitSelectionChanged();
    this.emitModelUpdated();
  }

  /**
   * Tree data / row grouping, after the expansion state changed: flattens the tree the last
   * recompute built again, so expanding or collapsing a group does not filter, group,
   * aggregate or sort the rows again. Falls back to `recomputeDataOnly` when there is no
   * such tree, it was built with another filter state (an external filter switched on or off
   * without `onFilterChanged`) or another tree column (a column moved or hidden), or a
   * restored page still waits for its rows.
   */
  private recomputeExpansion(): void {
    if (this.destroyed) return;
    const config = this.buildTreeConfig();
    if (
      !config ||
      this.hasPendingPageToApply() ||
      (this.getExternalFilter() !== null) !== this.externalFilterOn ||
      !this.rowModel.reflattenTree(config, this.hasActiveFilter())
    ) {
      this.recomputeDataOnly(undefined, 'expand');
      return;
    }
    // The rows, columns and every node of the tree are unchanged, so find's matches are too
    if (this.syncRowNumberWidth()) {
      // A digit more: the column widens, so everything moves
      this.renderer.renderAll();
    } else {
      this.renderer.renderDataUpdate(undefined, 'expand');
    }
    this.emitModelUpdated();
  }

  /**
   * Tree data / row grouping: aggregated values of the displayed rows with children, by row
   * and column.
   * Group rows are rebuilt with the same ids when their descendants change, so a patch that
   * only follows changed leaves would leave their aggregates stale.
   */
  private snapshotTreeAggregates(): Map<string, unknown[]> | null {
    if (!this.isHierarchyActive()) return null;
    const aggCols = this.columnController.getAllColumns().filter((c) => c.aggFunc);
    if (aggCols.length === 0) return null;
    const out = new Map<string, unknown[]>();
    for (const node of this.rowModel.getDisplayedNodes()) {
      if (!node.isGroupRow && !node.hasChildren) continue;
      out.set(
        node.id,
        aggCols.map((c) => getRawCellValue(node, c, this.api)),
      );
    }
    return out;
  }

  /** Marks the aggregate cells (and rows) whose values differ from the snapshot. */
  private addTreeAggregateChanges(
    cellChanges: Map<string, CellChangePatch>,
    before: Map<string, unknown[]>,
  ): void {
    const aggCols = this.columnController.getAllColumns().filter((c) => c.aggFunc);
    for (const node of this.rowModel.getDisplayedNodes()) {
      if (!node.isGroupRow && !node.hasChildren) continue;
      const prev = before.get(node.id);
      let rowChanged = !prev;
      aggCols.forEach((col, i) => {
        const value = getRawCellValue(node, col, this.api);
        if (prev && sameCellValue(prev[i], value)) return;
        rowChanged = true;
        const key = `${node.id}\u0001${col.colId}`;
        if (!cellChanges.has(key)) cellChanges.set(key, {});
      });
      if (rowChanged && !cellChanges.has(`${node.id}\u0001`)) {
        cellChanges.set(`${node.id}\u0001`, {});
      }
    }
  }

  private handleRowClick(node: RowNode<TData>, event: MouseEvent): void {
    const payload = {
      api: this.api,
      node,
      data: node.data,
      rowIndex: node.rowIndex,
      event,
    };
    this.emit('rowClicked', payload);

    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, .st-cell-editing')) return;

    // Ctrl/Cmd-click on a link row opens it in a new tab, as on the link itself
    if ((event.ctrlKey || event.metaKey) && !event.defaultPrevented) {
      const href = this.rowHref(node);
      if (href) {
        this.openInNewTab(href);
        return;
      }
    }

    if (this.options.masterDetail && this.options.expandOnRowClick && !node.isGroupRow) {
      this.api.toggleRowExpanded(node.id);
      const rawSel = this.options.rowSelection;
      const explicitClickSel =
        typeof rawSel === 'object' && rawSel !== null && rawSel.enableClickSelection === true;
      if (!explicitClickSel) return;
    }

    const selCfg = this.selectionController.getConfig();
    if (selCfg?.enableClickSelection) {
      this.handleToggleRowSelection(node, event.shiftKey);
    }
  }

  /**
   * `getRowHref` of a row; group rows the grid builds have none. A URL with a scheme other
   * than http(s), mailto, tel or one in `allowedUrlSchemes` (a `javascript:` URL from row
   * data) is ignored, so neither the link nor `window.open` gets it.
   */
  private rowHref(node: RowNode<TData>): string | undefined {
    const fn = this.options.getRowHref;
    if (!fn || node.isGroupRow) return undefined;
    const href = fn({ data: node.data, node, api: this.api });
    if (typeof href !== 'string' || href === '') return undefined;
    if (isSafeNavigationUrl(href, this.options.allowedUrlSchemes)) return href;
    if (!this.unsafeRowHrefWarned) {
      this.unsafeRowHrefWarned = true;
      console.warn(
        `Stramien: ignored a getRowHref URL with an unsafe scheme (row ${node.id}). Links may be relative or use http(s), mailto or tel; list other schemes in allowedUrlSchemes.`,
      );
    }
    return undefined;
  }

  private openInNewTab(href: string): void {
    window.open(href, '_blank', 'noopener');
  }

  /**
   * The column whose cells show the row link: the hierarchy column, else the first one. The
   * automatic group column is blank on data rows, so with it they link in the first other one.
   */
  private rowLinkColumnId(): string | undefined {
    if (!this.options.getRowHref) return undefined;
    if (this.isHierarchyActive()) {
      const treeColId = this.resolveTreeColumnId();
      if (treeColId !== AUTO_GROUP_COL_ID) return treeColId ?? undefined;
    }
    // The first column with text: not a picture (imageColumn) or buttons (actionsColumn)
    return this.columnController
      .getDisplayedColumnsFlat()
      .find(
        (c) =>
          !isUtilityColumn(c) &&
          c.pivotRole === undefined &&
          c.cardRole !== 'image' &&
          c.cardRole !== 'actions',
      )?.colId;
  }

  /**
   * Merges queued transactions into one: per row id, the last change wins (an add then a
   * remove cancel out; a remove or update then an add replaces an existing row and adds a
   * missing one). Null when they cannot merge: without `getRowId`, or with `addIndex`.
   */
  private mergeTransactions(txs: RowDataTransaction<TData>[]): RowDataTransaction<TData> | null {
    const getRowId = this.options.getRowId;
    if (!getRowId || txs.some((t) => t.addIndex !== undefined)) return null;
    type Op = { kind: 'add' | 'update' | 'remove'; data: TData };
    const ops = new Map<string, Op>();
    const idOf = (data: TData, index: number) => String(getRowId({ data, index }));
    for (const tx of txs) {
      // The order applyTransaction applies a transaction in
      (tx.remove ?? []).forEach((data, i) => {
        const id = idOf(data, i);
        if (ops.get(id)?.kind === 'add') ops.delete(id);
        else ops.set(id, { kind: 'remove', data });
      });
      (tx.update ?? []).forEach((data, i) => {
        const id = idOf(data, i);
        const prev = ops.get(id)?.kind;
        if (prev === 'remove') return;
        ops.set(id, { kind: prev === 'add' ? 'add' : 'update', data });
      });
      (tx.add ?? []).forEach((data, i) => {
        const id = idOf(data, i);
        const prev = ops.get(id)?.kind;
        // Removed (or updated) and added again: an existing row is replaced in place. A row
        // the grid does not have is added, as applying the transactions one by one would.
        const replaces =
          (prev === 'remove' || prev === 'update') && this.rowModel.getNodeById(id) !== undefined;
        ops.set(id, { kind: replaces ? 'update' : 'add', data });
      });
    }
    const pick = (kind: Op['kind']) =>
      [...ops.values()].filter((op) => op.kind === kind).map((op) => op.data);
    return { add: pick('add'), update: pick('update'), remove: pick('remove') };
  }

  private scheduleAsyncFlush(): void {
    if (this.asyncTimer !== null) return;
    const wait = Math.max(0, this.options.asyncTransactionWaitMillis ?? 50);
    this.asyncTimer = setTimeout(() => {
      this.asyncTimer = null;
      if (document.visibilityState === 'hidden') {
        // Hold the queue while nobody sees it; apply it when the page shows again
        document.addEventListener('visibilitychange', this.onAsyncVisibilityChange);
        return;
      }
      this.flushAsyncTransactions();
    }, wait);
  }

  private handleVisibleRowsEnd(lastVisibleRowIndex: number, rowCount: number): void {
    if (this.destroyed) return;
    const threshold = Math.max(0, Math.floor(this.options.rowsNearEndThreshold ?? 10));
    if (this.loadsMoreOnScroll()) {
      if (lastVisibleRowIndex >= rowCount - 1 - threshold) this.loadMoreRows();
      return;
    }
    if (this.options.pagination || this.rowModel.getMode() !== 'clientSide') return;
    if (lastVisibleRowIndex < rowCount - 1 - threshold) {
      // Scrolled away from the end: coming back fires again (say, after a failed load)
      this.rowsNearEndFiredCount = -1;
      return;
    }
    if (rowCount === this.rowsNearEndFiredCount) return;
    this.rowsNearEndFiredCount = rowCount;
    const payload = { api: this.api, lastVisibleRowIndex, rowCount };
    this.emit('rowsNearEnd', payload);
  }

  private clearAsyncQueue(): void {
    if (this.asyncTimer !== null) clearTimeout(this.asyncTimer);
    this.asyncTimer = null;
    this.asyncQueue = [];
    document.removeEventListener('visibilitychange', this.onAsyncVisibilityChange);
  }

  private flushAsyncTransactions(): void {
    const queue = this.asyncQueue;
    this.clearAsyncQueue();
    if (this.destroyed || queue.length === 0) return;
    const merged = this.mergeTransactions(queue.map((q) => q.tx));
    if (merged) {
      const result = this.api.applyTransaction(merged);
      for (const q of queue) q.callback?.(result);
      return;
    }
    for (const q of queue) {
      const result = this.api.applyTransaction(q.tx);
      q.callback?.(result);
    }
  }

  private handleToggleRowSelection(clicked: RowNode<TData>, shiftKey: boolean): void {
    // The model's current node for the row: group and pinned rows are not selectable
    const node = clicked.isGroupRow ? undefined : this.rowModel.getNodeById(clicked.id);
    if (!node || node.isGroupRow) return;
    const changed = shiftKey
      ? this.selectionController.selectRangeTo(
          node,
          this.rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow),
          this.rowModel.getAllNodes(),
        )
      : this.selectionController.selectRow(node, this.rowModel.getAllNodes());

    if (changed) {
      this.renderer.updateSelectionVisuals();
      this.emitSelectionChanged();
    }
  }

  private handleToggleHeaderCheckbox(): void {
    const scopeNodes = this.getSelectionScopeNodes();
    const state = this.selectionController.getHeaderCheckboxState(scopeNodes);
    const changed =
      state === 'checked'
        ? this.selectionController.deselectNodes(scopeNodes, this.rowModel.getAllNodes())
        : this.selectionController.selectAll(scopeNodes, this.rowModel.getAllNodes());

    if (changed) {
      this.renderer.updateSelectionVisuals();
      this.emitSelectionChanged();
    }
  }

  private emitModelUpdated(): void {
    const payload = { api: this.api };
    this.emit('modelUpdated', payload);
  }

  private emitThemeChanged(theme: GridThemeMode): void {
    const payload = { api: this.api, theme };
    this.emit('themeChanged', payload);
  }

  private emitLocaleTextChanged(): void {
    const payload = { api: this.api, localeText: this.options.localeText };
    this.emit('localeTextChanged', payload);
  }

  private emitSelectionChanged(): void {
    const selectedNodes = this.selectionController.getSelectedNodes(this.rowModel.getAllNodes());
    const payload = {
      api: this.api,
      selectedNodes,
      selectedRows: selectedNodes.map((n) => n.data),
    };
    this.emit('selectionChanged', payload);
  }

  private emitFilterChanged(): void {
    const payload = {
      api: this.api,
      filterModel: copyPlain(this.filterModel),
      quickFilterText: this.quickFilterText,
      source: this.changeSource,
    };
    this.emit('filterChanged', payload);
  }

  private emitSortChanged(): void {
    const payload = {
      api: this.api,
      sortModel: copyPlain(this.sortModel),
      source: this.changeSource,
    };
    this.emit('sortChanged', payload);
  }

  private emitPaginationChanged(): void {
    const state = this.rowModel.getPaginationState();
    const payload = {
      api: this.api,
      currentPage: state.currentPage,
      pageSize: state.pageSize,
      totalRows: state.totalRows,
      totalPages: state.totalPages,
    };
    this.emit('paginationChanged', payload);
  }

  /**
   * `applyTransaction`: patches the row model in place and reads only the rows the
   * transaction names (their cells for change flashes and find matches), so one changed row
   * costs about the same in a large data set as in a small one. Filtering, sorting and
   * grouping still run over all rows.
   */
  private applyTransactionNow(tx: RowDataTransaction<TData>): RowDataTransactionResult<TData> {
    const plan =
      this.rowModel.getMode() === 'clientSide'
        ? this.rowModel.planTransaction(tx, this.options.getRowId)
        : null;
    if (!plan) return this.applyTransactionFully(tx);

    const updated = [...new Set(plan.update.map((u) => u.node))];
    const prevSnapshot = this.snapshotCellValues(updated);
    const added = this.rowModel.patchRows(plan, this.selectionController.getSelectedIds());
    this.options.rowData = this.rowModel.getAllNodes().map((n) => n.data);
    const changes = this.computeCellChanges(prevSnapshot, updated);

    // Find counts these rows again and keeps the counts of the others
    const dirty = new Set<string>();
    for (const node of plan.remove) dirty.add(node.id);
    for (const node of updated) dirty.add(node.id);
    for (const node of added) dirty.add(node.id);
    this.findDirtyRows = dirty;
    try {
      this.recomputeDataOnly(changes);
    } finally {
      // Not counted (a recompute path without find): these rows' cached counts are stale
      if (this.findDirtyRows !== null) this.findCacheKey = '';
      this.findDirtyRows = null;
    }

    return {
      add: added,
      update: updated.sort((a, b) => a.sourceIndex - b.sourceIndex),
      remove: plan.remove,
    };
  }

  /**
   * Applies a transaction by rebuilding every row node and diffing every cell, as
   * `setRowData` does. Used when the rows cannot be patched in place (see
   * `RowModel.planTransaction`).
   */
  private applyTransactionFully(tx: RowDataTransaction<TData>): RowDataTransactionResult<TData> {
    const prevSnapshot = this.snapshotCellValues();
    const getRowId = this.options.getRowId;
    const resolveId = (data: TData, fallbackIdx: number): string | null =>
      getRowId ? String(getRowId({ data, index: fallbackIdx })) : null;

    const currentNodes = this.rowModel.getAllNodes();
    let nextRows = currentNodes.map((n) => n.data);
    const idToIndex = new Map<string, number>();
    currentNodes.forEach((node, idx) => {
      idToIndex.set(node.id, idx);
    });

    const removedNodes: RowNode<TData>[] = [];
    const updatedIds = new Set<string>();
    // Without getRowId, updated rows are known by their object
    const updatedData = new Set<TData>();
    const addedData = tx.add ?? [];

    // 1. Remove
    if (tx.remove && tx.remove.length > 0) {
      const removeIndices = new Set<number>();
      tx.remove.forEach((item, i) => {
        const id = resolveId(item, i);
        const idx = id !== null ? idToIndex.get(id) : nextRows.indexOf(item);
        if (idx !== undefined && idx >= 0) {
          removeIndices.add(idx);
          removedNodes.push(currentNodes[idx]!);
        }
      });
      if (removeIndices.size > 0) {
        nextRows = nextRows.filter((_, idx) => !removeIndices.has(idx));
      }
    }

    // Rebuild index lookup after removals
    const lookupAfterRemove = new Map<string, number>();
    if (getRowId) {
      nextRows.forEach((row, idx) => {
        lookupAfterRemove.set(String(getRowId({ data: row, index: idx })), idx);
      });
    }

    // 2. Update
    if (tx.update && tx.update.length > 0) {
      tx.update.forEach((item, i) => {
        const id = resolveId(item, i);
        const idx = id !== null ? lookupAfterRemove.get(id) : nextRows.indexOf(item);
        if (idx !== undefined && idx >= 0) {
          nextRows[idx] = item;
          if (id !== null) updatedIds.add(id);
          else updatedData.add(item);
        }
      });
    }

    // 3. Add
    if (addedData.length > 0) {
      const insertIdx =
        tx.addIndex !== undefined
          ? Math.max(0, Math.min(nextRows.length, tx.addIndex))
          : nextRows.length;
      // Avoid spreading large arrays into call arguments (stack overflow on big batches)
      nextRows = [...nextRows.slice(0, insertIdx), ...addedData, ...nextRows.slice(insertIdx)];
    }

    this.options.rowData = nextRows;
    this.rowModel.setRowData(
      nextRows,
      this.options.getRowId,
      this.selectionController.getSelectedIds(),
    );

    const changes = this.computeCellChanges(prevSnapshot);
    this.recomputeDataOnly(changes);

    const addedSet = new Set(addedData);
    const allAfter = this.rowModel.getAllNodes();
    return {
      add: allAfter.filter((n) => addedSet.has(n.data)),
      update: allAfter.filter(
        (n) => updatedIds.has(n.id) || (updatedData.has(n.data) && !addedSet.has(n.data)),
      ),
      remove: removedNodes,
    };
  }

  private createApi(): GridApi<TData> {
    return this.guardApi({
      setRowData: (rowData: TData[]) => {
        // The new data replaces what queued transactions would change
        this.clearAsyncQueue();
        this.rowsNearEndFiredCount = -1;
        this.renderer.scheduleVisibleEndCheck();
        const prevSnapshot = this.snapshotCellValues();
        this.options.rowData = rowData;
        this.rowModel.setRowData(
          rowData,
          this.options.getRowId,
          this.selectionController.getSelectedIds(),
        );
        // Undo steps for rows that left or got newer values would write stale values
        this.pruneEditHistory();
        const changes = this.computeCellChanges(prevSnapshot);
        this.recomputeDataOnly(changes);
      },

      applyTransactionAsync: (
        tx: RowDataTransaction<TData>,
        callback?: (result: RowDataTransactionResult<TData>) => void,
      ) => {
        if (this.destroyed) return;
        this.asyncQueue.push({ tx, callback });
        this.scheduleAsyncFlush();
      },

      flushAsyncTransactions: () => this.flushAsyncTransactions(),

      applyTransaction: (tx: RowDataTransaction<TData>): RowDataTransactionResult<TData> =>
        this.applyTransactionNow(tx),

      setColumnDefs: (columnDefs: ColumnDefItem<TData>[]) => {
        validateColumnDefs(columnDefs, this.options.defaultColDef, this.options.columnTypes);
        this.options.columnDefs = columnDefs;
        this.columnController.setRowNumbers(this.options.rowNumbers);
        this.columnController.setColumnDefs(
          columnDefs,
          this.options.defaultColDef,
          this.selectionController.getConfig(),
          Boolean(this.options.masterDetail),
          this.options.columnTypes,
        );
        const w = this.renderer.getColumnFitWidth();
        if (w > 0) this.columnController.setViewportWidth(w);
        this.recomputeAndRender();
      },

      updateOptions: (partial: Partial<GridOptions<TData>>) => {
        if (optionValidationEnabled()) {
          validateGridOptions(partial, { ...this.options, ...partial }, KNOWN_OPTION_KEYS);
        }
        // Any option can change how cells read (formats, locale texts): the next transaction
        // counts every find match again
        this.findCacheKey = '';
        // The options before this update (the merge below makes a new object). A key passed
        // as undefined means "back to the default", but only when it was set before: an
        // option that was never set must not undo what the api or the user changed.
        const prev = this.options;
        /** Whether `key` is passed and differs from its previous option value. */
        const changed = <K extends keyof GridOptions<TData>>(
          key: K,
          same: (a: GridOptions<TData>[K], b: GridOptions<TData>[K]) => boolean = Object.is,
        ): boolean => key in partial && !same(partial[key] as GridOptions<TData>[K], prev[key]);
        /** Whether `key` is passed as undefined while it was set before. */
        const unset = (key: keyof GridOptions<TData>): boolean =>
          key in partial && partial[key] === undefined && prev[key] !== undefined;

        // Locale, column types and the like change how cells read: search rows afresh. Options
        // that do not (theme, row classes, cellSelection, event handlers, the search text) keep
        // the cached text, as adapters pass every option whose identity changed on a re-render.
        if (
          (Object.keys(partial) as (keyof GridOptions<TData>)[]).some((key) =>
            changesCellText(key, partial[key], prev[key]),
          )
        ) {
          this.rowModel.quickFilterCache.clear();
          this.rowModel.invalidateDistinctValues();
        }

        const prevRowData = prev.rowData;
        const prevQuickFilter = this.quickFilterText;
        const prevLocale = this.options.locale;
        const prevTheme = this.theme;
        const prevDensity = this.density;
        const prevLoading = this.loading;
        const prevRowModelType = this.rowModel.getMode();
        const prevDatasource = this.serverDatasource;
        // pivotMode passed again unchanged (as framework adapters do) keeps a mode the user
        // switched in the grid; only a new value applies
        const keepPivotMode =
          'pivotMode' in partial && Boolean(partial.pivotMode) === Boolean(this.pivotModeOption);
        const currentPivotMode = this.options.pivotMode;
        if ('pivotMode' in partial) this.pivotModeOption = partial.pivotMode;
        const prevSummaryStrip = this.isCellRangeSummaryEnabled();
        const prevCellSelectionOn = Boolean(prev.cellSelection);
        const prevCellRange = this.getCellRange();

        const prevSnapshot =
          this.rowModel.getMode() === 'clientSide' &&
          partial.rowData !== undefined &&
          partial.rowData !== prevRowData
            ? this.snapshotCellValues()
            : null;

        this.options = { ...this.options, ...partial };
        if (keepPivotMode) this.options.pivotMode = currentPivotMode;
        // cellSelection switched off drops the selected block, so switching it back on does
        // not bring an old block back
        const cellSelectionOn = Boolean(this.options.cellSelection);
        const cellRangeCleared = !cellSelectionOn && this.cellRange !== null;
        if (cellRangeCleared) this.cellRange = null;
        if ('getRowClass' in partial || 'rowClassRules' in partial) {
          this.renderer.refreshRowClasses();
        }
        if (
          'onRowsNearEnd' in partial ||
          'rowsNearEndThreshold' in partial ||
          'pagination' in partial
        ) {
          this.renderer.scheduleVisibleEndCheck();
        }

        let structuralChange = false;
        let needsServerFetch = false;
        let pinnedChanged = false;

        if (changed('pinnedTopRowData')) {
          this.pinnedTopRows = [...(partial.pinnedTopRowData ?? [])];
          pinnedChanged = true;
        }
        if (changed('pinnedBottomRowData')) {
          this.pinnedBottomRows = [...(partial.pinnedBottomRowData ?? [])];
          pinnedChanged = true;
        }
        if (changed('pinnedBottomSummary', shallowEqual)) pinnedChanged = true;

        if (changed('responsivePinning', shallowEqual)) {
          if (this.columnController.setResponsivePinning(this.options.responsivePinning)) {
            structuralChange = true;
          }
        }

        if ('fitColumns' in partial && Boolean(partial.fitColumns) !== Boolean(prev.fitColumns)) {
          this.columnController.setFitColumns(Boolean(partial.fitColumns));
          this.columnController.applyFlexWidths(this.renderer.getColumnFitWidth());
          structuralChange = true;
        }

        if (partial.undoRedoCellEditingLimit !== undefined) {
          this.undoRedoStack.setLimit(partial.undoRedoCellEditingLimit);
        } else if (unset('undoRedoCellEditingLimit')) {
          this.undoRedoStack.setLimit(50);
        }

        const nextRowModelType = partial.rowModelType ?? 'clientSide';
        if (
          (partial.rowModelType !== undefined || unset('rowModelType')) &&
          nextRowModelType !== prevRowModelType
        ) {
          // A response for the old row model must not replace the rows of the new one
          this.invalidateServerRequests();
          this.rowModel.setMode(nextRowModelType);
          this.selectionController.setRetainMissing(nextRowModelType === 'serverSide');
          this.resetPage();
          this.errorMessage = null;
          structuralChange = true;
          if (nextRowModelType === 'serverSide') {
            needsServerFetch = true;
          }
        }

        if (
          (partial.serverSideDatasource !== undefined || unset('serverSideDatasource')) &&
          (partial.serverSideDatasource ?? null) !== prevDatasource
        ) {
          this.invalidateServerRequests();
          this.serverDatasource = partial.serverSideDatasource ?? null;
          this.rowModel.configurePagination(
            Boolean(this.options.pagination) && !this.isCursorSource(),
            this.currentPageSize(changed('paginationPageSize')),
          );
          this.resetPage();
          this.errorMessage = null;
          if (this.rowModel.getMode() === 'serverSide' && this.serverDatasource) {
            needsServerFetch = true;
          }
        }

        // false and undefined both mean no selection
        const selectionChanged = changed('rowSelection', (a, b) =>
          !a && !b ? true : shallowEqual(a, b),
        );
        if (selectionChanged) {
          this.selectionController.setConfig(normalizeSelectionConfig(this.options.rowSelection));
        }

        if (
          (partial.columnDefs !== undefined && partial.columnDefs !== prev.columnDefs) ||
          changed('defaultColDef', shallowEqual) ||
          changed('columnTypes', shallowEqual) ||
          selectionChanged ||
          ('masterDetail' in partial &&
            Boolean(partial.masterDetail) !== Boolean(prev.masterDetail)) ||
          changed('rowNumbers', shallowEqual)
        ) {
          this.columnController.setRowNumbers(this.options.rowNumbers);
          this.columnController.setColumnDefs(
            this.resolveColumnDefs(),
            this.options.defaultColDef,
            this.selectionController.getConfig(),
            Boolean(this.options.masterDetail),
            this.options.columnTypes,
          );
          const w = this.renderer.getColumnFitWidth();
          if (w > 0) this.columnController.setViewportWidth(w);
          structuralChange = true;
        }

        if (
          ('pagination' in partial && Boolean(partial.pagination) !== Boolean(prev.pagination)) ||
          changed('paginationPageSize')
        ) {
          this.rowModel.configurePagination(
            Boolean(this.options.pagination) && !this.isCursorSource(),
            this.currentPageSize(changed('paginationPageSize')),
          );
          structuralChange = true;
          if (this.rowModel.getMode() === 'serverSide') {
            needsServerFetch = true;
          }
        }

        if (partial.layout !== undefined && partial.layout !== this.layout) {
          this.layout = partial.layout;
          structuralChange = true;
        }
        if ('galleryLayout' in partial || 'cardLayout' in partial) structuralChange = true;
        if ('searchSyntax' in partial) {
          const next = partial.searchSyntax !== false;
          this.rowModel.setSearchSyntax(next);
          if (this.quickFilterText.trim()) structuralChange = true;
        }
        // Numbers typed in the search read in the locale: filter again with the new one
        if ('locale' in partial && partial.locale !== prevLocale) {
          this.rowModel.setLocale(this.options.locale);
          structuralChange = true;
        }
        // A new external filter function filters again while one is (or was) on, so React and
        // Vue props that close over the app's state need no api.onFilterChanged(). Inline
        // functions change on every render, so this is the cheap data-only pass that live
        // updates use: it keeps open groups, an open editor and the scroll position.
        let externalFilterChanged = false;
        let queueFindValue: string | null = null;
        if (
          (changed('isExternalFilterPresent') || changed('doesExternalFilterPass')) &&
          (this.externalFilterOn || this.getExternalFilter() !== null)
        ) {
          externalFilterChanged = true;
        }
        // Only a changed option: adapters pass every option on each update, and an unchanged
        // one must not undo what was typed in the find box. Applied after the rest of the
        // update, so the matches see the new rows and columns.
        if (changed('findSearchValue')) {
          queueFindValue = partial.findSearchValue ?? '';
        }
        if (
          (partial.quickFilterText !== undefined || unset('quickFilterText')) &&
          (partial.quickFilterText ?? '') !== prevQuickFilter
        ) {
          this.quickFilterText = partial.quickFilterText ?? '';
          this.treeFilterCollapsedIds.clear();
          this.resetPage();
          structuralChange = true;
          if (this.rowModel.getMode() === 'serverSide') {
            needsServerFetch = true;
          }
        }

        if (
          ('treeData' in partial && Boolean(partial.treeData) !== Boolean(prev.treeData)) ||
          changed('groupDefaultExpanded')
        ) {
          this.treeExpandedOverrides.clear();
          this.treeExpandAllMode = null;
          this.treeFilterCollapsedIds.clear();
          structuralChange = true;
        } else if (changed('getDataPath') || changed('treeColumnId')) {
          if (this.isHierarchyActive()) {
            structuralChange = true;
          }
        }
        if (changed('treeColumnId') || changed('autoGroupColumn', shallowEqual)) {
          this.syncAutoGroupConfig();
          if (this.isRowGroupingActive()) structuralChange = true;
        }

        // treeData, the row model type and groupHideGroupedColumns decide whether row grouping
        // applies and which columns it hides
        if (this.syncRowGroupEnv()) structuralChange = true;
        if (changed('groupHideGroupedColumns') && this.isRowGroupingActive()) {
          structuralChange = true;
        }
        if (this.isPivotActive() && (changed('pivotRowTotals') || changed('pivotMaxColumns'))) {
          structuralChange = true;
        }

        if (partial.theme !== undefined) this.theme = partial.theme;
        else if (unset('theme')) this.theme = 'auto';
        if (partial.density !== undefined) this.density = partial.density;
        else if (unset('density')) this.density = 'default';
        if (partial.loading !== undefined) this.loading = partial.loading;
        else if (unset('loading')) this.loading = false;

        const getRowIdChanged = changed('getRowId');
        // Back to client-side rows: the row model takes the rows of the options again
        const rowDataChanged =
          this.rowModel.getMode() === 'clientSide' &&
          ((partial.rowData !== undefined && partial.rowData !== prevRowData) ||
            prevRowModelType !== 'clientSide' ||
            getRowIdChanged);
        if (rowDataChanged) {
          if (partial.rowData !== undefined) {
            this.clearAsyncQueue();
            this.rowsNearEndFiredCount = -1;
            this.renderer.scheduleVisibleEndCheck();
          }
          // The history of server rows does not carry over to client-side rows
          if (prevRowModelType !== 'clientSide') this.undoRedoStack.clear();
          this.rowModel.setRowData(
            this.options.rowData ?? [],
            this.options.getRowId,
            this.selectionController.getSelectedIds(),
          );
          // New rows (or new ids): keep only the steps whose cells still hold their value
          this.pruneEditHistory();
        }

        // The status strip below the rows and aria-multiselectable come and go with
        // cellSelection(Summary); compared as flags, so a fresh cellSelection config object
        // does not re-render everything
        const renderOnlyChanged =
          RENDER_OPTION_KEYS.some((key) => changed(key, shallowEqual)) ||
          this.isCellRangeSummaryEnabled() !== prevSummaryStrip ||
          cellSelectionOn !== prevCellSelectionOn;
        const localeChanged = changed('localeText', shallowEqual);
        // The toolbar and pagination are built once; rebuild them with the new text. The
        // filter panel, its toolbar button and the layout buttons follow their options on
        // every render, so filterPanel and layoutToggle need only the re-render.
        if (localeChanged) this.renderer.resetStaticChrome();
        // Cells show built-in texts too (booleanColumn labels, the blank group key): filter,
        // group and count the find matches again on the new ones
        if (localeChanged) structuralChange = true;

        const rowSizingChanged = this.density !== prevDensity || changed('rowHeight');
        const layoutChanged =
          changed('heightMode') || changed('maxHeight') || changed('stickyHeader', shallowEqual);
        if (
          this.theme !== prevTheme ||
          rowSizingChanged ||
          layoutChanged ||
          changed('headerHeight') ||
          changed('ariaLabel') ||
          localeChanged
        ) {
          this.applyAppearance();
        }
        // Another layout means another visible row range
        if (layoutChanged && !structuralChange && !needsServerFetch) this.renderer.renderBody();

        if (needsServerFetch) {
          this.renderer.renderAll();
          void this.fetchServerSideRows();
        } else if (structuralChange) {
          this.recomputeAndRender();
        } else {
          if (rowDataChanged) {
            const changes = prevSnapshot ? this.computeCellChanges(prevSnapshot) : undefined;
            this.recomputeDataOnly(changes);
          } else if (externalFilterChanged) {
            this.recomputeDataOnly();
          }
          if (renderOnlyChanged) {
            this.renderer.renderAll();
          } else {
            if (pinnedChanged && !rowDataChanged) this.renderer.renderPinnedRows();
            // The virtual window depends on the row height, so re-window the body
            if (rowSizingChanged && !rowDataChanged) this.renderer.renderBody();
          }
          if (this.loading !== prevLoading) {
            this.renderer.setLoadingState(this.loading);
          }
        }

        // The drawn block and its fill handle follow the new cellSelection config
        if (changed('cellSelection')) this.renderer.syncCellRange();
        if (this.theme !== prevTheme) this.emitThemeChanged(this.theme);
        if (localeChanged) this.emitLocaleTextChanged();
        if (cellRangeCleared && prevCellRange) {
          this.emit('cellSelectionChanged', { api: this.api, range: null });
        }
        if ('plugins' in partial) {
          this.syncOptionPlugins(partial.plugins ?? []);
        }
        if (queueFindValue !== null) this.setFindQuery(queueFindValue);
      },

      getRowNode: (id: string) => this.rowModel.getNodeById(id),
      getDisplayedRows: () => [...this.rowModel.getDisplayedNodes()],
      getFilteredRows: () => [...this.rowModel.getRealFilteredNodes()],
      getAllRows: () => [...this.rowModel.getAllNodes()],
      getFilteredRowCount: () => this.rowModel.getFilteredCount(),
      getTotalRowCount: () => this.rowModel.getTotalCount(),
      hasMoreRows: () => {
        if (this.rowModel.getMode() !== 'serverSide') return false;
        if (this.isCursorSource()) return this.cursorHasMore;
        if (this.isOffsetScrollSource()) return this.offsetHasMore;
        return this.rowModel.getFilteredCount() > this.rowModel.getRealFilteredNodes().length;
      },

      setQuickFilter: (text: string) => {
        if (text === this.quickFilterText) return;
        this.quickFilterText = text;
        this.treeFilterCollapsedIds.clear();
        this.resetPage();
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderToolbar();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender(true);
          const count = this.rowModel.getFilteredCount();
          this.renderer.announce(
            text.trim()
              ? this.t('searchMatched', { query: text.trim(), count })
              : this.t('searchCleared', { count }),
          );
        }
        this.emitFilterChanged();
        this.emitStateChanged();
      },

      getQuickFilter: () => this.quickFilterText,

      setFilterModel: (model: FilterModel) => {
        validateFilterModel(model, 'setFilterModel');
        const next = normalizeFilters(model);
        if (sameEditValue(next, this.filterModel)) return;
        this.filterModel = next;
        this.treeFilterCollapsedIds.clear();
        this.resetPage();
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderHeader();
          this.renderer.renderFloatingFilters();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender(true);
        }
        this.validateModelColumnIds('setFilterModel', undefined, false, true);
        this.emitFilterChanged();
        this.emitStateChanged();
      },

      getFilterModel: () => copyPlain(this.filterModel),

      setColumnFilter: (colId: string, model: ColumnFilterModel | null) => {
        validateColumnFilter(colId, model, 'setColumnFilter');
        const next = { ...this.filterModel };
        if (model === null) {
          delete next[colId];
        } else {
          next[colId] = normalizeFilterModel(copyPlain(model));
        }
        this.filterModel = next;
        this.treeFilterCollapsedIds.clear();
        this.resetPage();
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderHeader();
          this.renderer.renderFloatingFilters();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender(true);
          this.renderer.announce(
            this.t('filterUpdated', { count: this.rowModel.getFilteredCount() }),
          );
        }
        this.emitFilterChanged();
        this.emitStateChanged();
      },

      onFilterChanged: () => {
        if (this.rowModel.getMode() === 'serverSide') return;
        this.treeFilterCollapsedIds.clear();
        this.resetPage();
        this.recomputeAndRender(true);
        this.renderer.announce(
          this.t('filterUpdated', { count: this.rowModel.getFilteredCount() }),
        );
        this.emitFilterChanged();
      },

      findNext: () => this.stepFind(1),
      findPrevious: () => this.stepFind(-1),
      findGoTo: (matchNumber: number) => {
        if (Number.isFinite(matchNumber)) this.goToFindMatch(Math.floor(matchNumber) - 1);
      },
      findClearActive: () => {
        if (!this.findActive) return;
        this.findActive = null;
        this.pushFindState();
      },
      findGetTotalMatches: () => this.findTotal,
      findGetActiveMatch: () => this.buildFindMatch(),

      doesRowPassExternalFilter: (node: RowNode<TData>) => {
        const external = this.getExternalFilter();
        return !external || external(node);
      },

      clearAllFilters: () => {
        const hadFilters =
          Object.keys(this.filterModel).length > 0 || this.quickFilterText.length > 0;
        if (!hadFilters) return;
        this.filterModel = {};
        this.quickFilterText = '';
        this.treeFilterCollapsedIds.clear();
        this.resetPage();
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderAll();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender(true);
          this.renderer.announce(
            this.t('filtersCleared', { count: this.rowModel.getFilteredCount() }),
          );
        }
        this.emitFilterChanged();
        this.emitStateChanged();
      },

      setSortModel: (model: SortModelItem[]) => {
        validateSortModel(model, 'setSortModel');
        if (sameEditValue(model, this.sortModel)) return;
        this.sortModel = copyPlain(model);
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderHeader();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender(true);
        }
        this.validateModelColumnIds('setSortModel', undefined, true, false);
        this.emitSortChanged();
        this.emitStateChanged();
      },

      getSortModel: () => copyPlain(this.sortModel),

      toggleColumnSort: (colId: string, multiSort = false) => {
        const col = this.columnController.getColumn(colId);
        if (!col?.sortable) return;

        const existingIdx = this.sortModel.findIndex((s) => s.colId === colId);
        const existing = existingIdx >= 0 ? this.sortModel[existingIdx] : undefined;

        let nextSort: 'asc' | 'desc' | null;
        if (!existing) nextSort = 'asc';
        else if (existing.sort === 'asc') nextSort = 'desc';
        else nextSort = null;

        let nextModel: SortModelItem[];
        if (multiSort) {
          nextModel = [...this.sortModel];
          if (existingIdx >= 0) {
            if (nextSort === null) {
              nextModel.splice(existingIdx, 1);
            } else {
              nextModel[existingIdx] = { colId, sort: nextSort };
            }
          } else if (nextSort !== null) {
            nextModel.push({ colId, sort: nextSort });
          }
        } else {
          nextModel = nextSort ? [{ colId, sort: nextSort }] : [];
        }

        this.sortModel = nextModel;
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderHeader();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender(true);
          const rowCount = this.rowModel.getFilteredCount();
          this.renderer.announce(
            nextSort
              ? this.t('sortedBy', {
                  column: col.headerName,
                  direction: this.t(nextSort === 'asc' ? 'sortAscending' : 'sortDescending'),
                  count: rowCount,
                })
              : this.t('sortCleared', { column: col.headerName }),
          );
        }
        this.emitSortChanged();
        this.emitStateChanged();
      },

      ensureRowVisible: (rowId: string, align?: ScrollAlign) => {
        const node = this.rowModel.getNodeById(String(rowId));
        const index = node ? this.rowModel.getSortedNodes().indexOf(node) : -1;
        return index >= 0 && this.api.ensureIndexVisible(index, align);
      },

      ensureIndexVisible: (index: number, align?: ScrollAlign) => {
        if (this.destroyed || !Number.isInteger(index) || index < 0) return false;
        let pageIndex = index;
        const paging = this.rowModel.getPaginationState();
        // Client-side pages are slices of the sorted rows; server-side, only the loaded page
        if (paging.enabled && this.rowModel.getMode() === 'clientSide') {
          if (index >= this.rowModel.getSortedNodes().length) return false;
          const page = Math.floor(index / paging.pageSize);
          if (page !== paging.currentPage) this.api.goToPage(page);
          pageIndex = index - page * paging.pageSize;
        }
        return this.renderer.scrollRowIntoView(pageIndex, align ?? 'auto');
      },

      getScrollPosition: () => this.renderer.getScrollPosition(),

      setScrollPosition: (position: { top?: number; left?: number }) => {
        if (this.destroyed) return;
        this.renderer.setScrollPosition(position);
      },

      goToPage: (pageIndex: number) => {
        this.pendingPage = undefined;
        if (!this.rowModel.setCurrentPage(pageIndex)) return;
        if (this.cellRange) this.setCellRangeInternal(null, undefined, false);
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderPagination();
          void this.fetchServerSideRows();
        } else {
          this.renderer.updateHeaderCheckboxState();
          this.renderer.renderBody();
          this.renderer.renderPagination();
        }
        const state = this.rowModel.getPaginationState();
        this.renderer.announce(
          this.t('pageOf', { page: state.currentPage + 1, total: state.totalPages }),
        );
        this.emitPaginationChanged();
        this.emitStateChanged();
      },

      goToNextPage: () => {
        const state = this.rowModel.getPaginationState();
        this.api.goToPage(state.currentPage + 1);
      },

      goToPreviousPage: () => {
        const state = this.rowModel.getPaginationState();
        this.api.goToPage(state.currentPage - 1);
      },

      goToFirstPage: () => this.api.goToPage(0),

      goToLastPage: () => {
        const state = this.rowModel.getPaginationState();
        this.api.goToPage(Math.max(0, state.totalPages - 1));
      },

      setPageSize: (pageSize: number) => {
        this.pendingPage = undefined;
        if (!this.rowModel.setPageSize(pageSize)) return;
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderPagination();
          void this.fetchServerSideRows();
        } else {
          this.renderer.updateHeaderCheckboxState();
          this.renderer.renderBody();
          this.renderer.renderPagination();
        }
        this.emitPaginationChanged();
        this.emitStateChanged();
      },

      getPaginationState: () => this.rowModel.getPaginationState(),

      // The automatic group column only while it shows the hierarchy
      getColumns: () =>
        this.columnController
          .getAllColumns()
          .filter(
            (c) => c.colId !== AUTO_GROUP_COL_ID || this.columnController.isAutoGroupInEffect(),
          ),

      setColumnWidth: (colId: string, width: number, finished = true) => {
        const clamped = this.columnController.setColumnWidth(colId, width);
        if (clamped === null) return;
        if (finished && this.columnController.updatePinningCollapse()) {
          this.renderer.renderAll();
        } else {
          this.renderer.updateColumnWidthsOnly(finished);
        }
        const payload = {
          api: this.api,
          colId,
          width: clamped,
          finished,
          source: this.changeSource,
        };
        this.emit('columnResized', payload);
        if (finished) this.emitStateChanged();
      },

      setColumnPinned: (colId: string, pinned: PinnedDirection) => {
        if (!this.columnController.setColumnPinned(colId, pinned)) return;
        this.renderer.renderAll();
        const payload = { api: this.api, colId, pinned, source: this.changeSource };
        this.emit('columnPinned', payload);
        this.emitStateChanged();
      },

      moveColumn: (colId: string, toIndex: number, targetPinned?: PinnedDirection) => {
        if (!this.columnController.moveColumn(colId, toIndex, targetPinned)) return;
        const col = this.columnController.getColumn(colId)!;
        this.renderer.renderAll();
        const payload = {
          api: this.api,
          colId,
          toIndex,
          pinned: col.pinned,
          source: this.changeSource,
        };
        this.emit('columnMoved', payload);
        this.emitStateChanged();
      },

      setColumnVisible: (colId: string, visible: boolean) => {
        if (!this.columnController.setColumnVisible(colId, visible)) return;
        this.renderer.renderAll();
        const payload = { api: this.api, colId, visible, source: this.changeSource };
        this.emit('columnVisibilityChanged', payload);
        this.emitStateChanged();
      },

      sizeColumnsToFit: () => {
        const width = this.renderer.getColumnFitWidth();
        const wasCollapsed = this.columnController.isPinningCollapsed();
        if (this.columnController.sizeColumnsToFit(width)) {
          if (this.columnController.isPinningCollapsed() !== wasCollapsed) {
            this.renderer.renderAll();
          } else {
            this.renderer.updateColumnWidthsOnly();
          }
        }
      },

      getColumnInsights: (colId: string) => this.computeColumnInsights(colId),
      autoSizeColumn: (colId: string) => {
        const col = this.columnController.getColumn(colId);
        if (!col?.resizable) return;
        const measured = this.renderer.measureColumnContentWidth(colId);
        if (measured > 0) {
          this.api.setColumnWidth(colId, measured, true);
        }
      },

      autoSizeAllColumns: () => {
        // Measure every column's cells, also those outside the rendered column window
        this.renderer.withAllColumnsRendered(() => {
          for (const col of this.columnController.getVisibleColumns()) {
            if (col.resizable && !isUtilityColumn(col)) {
              this.api.autoSizeColumn(col.colId);
            }
          }
        });
      },

      selectRow: (rowId: string, selected?: boolean) => {
        const node = this.rowModel.getNodeById(rowId);
        // Group and tree filler rows are not selectable rows of the data
        if (!node || node.isGroupRow) return;
        if (this.selectionController.selectRow(node, this.rowModel.getAllNodes(), selected)) {
          this.renderer.updateSelectionVisuals();
          this.emitSelectionChanged();
        }
      },

      selectAll: (scope?: 'all' | 'filtered' | 'currentPage') => {
        const resolvedScope =
          scope ?? this.selectionController.getConfig()?.selectAll ?? 'filtered';
        const targets =
          resolvedScope === 'all'
            ? this.rowModel.getAllNodes()
            : resolvedScope === 'currentPage'
              ? this.rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow)
              : this.rowModel.getRealFilteredNodes();

        if (this.selectionController.selectAll(targets, this.rowModel.getAllNodes())) {
          this.renderer.updateSelectionVisuals();
          this.emitSelectionChanged();
        }
      },

      deselectAll: () => {
        if (this.selectionController.deselectAll(this.rowModel.getAllNodes())) {
          this.renderer.updateSelectionVisuals();
          this.emitSelectionChanged();
        }
      },

      setSelectedRows: (rowIds: string[]) => {
        const nodes: RowNode<TData>[] = [];
        for (const id of rowIds) {
          const node = this.rowModel.getNodeById(id);
          if (node) nodes.push(node);
        }
        if (this.selectionController.setSelection(nodes, this.rowModel.getAllNodes())) {
          this.renderer.updateSelectionVisuals();
          this.emitSelectionChanged();
        }
      },

      getSelectedNodes: () =>
        this.selectionController.getSelectedNodes(this.rowModel.getAllNodes()),
      getSelectedRows: () =>
        this.selectionController.getSelectedNodes(this.rowModel.getAllNodes()).map((n) => n.data),

      startEditingCell: ({ rowId, colId }) => {
        this.renderer.startEditingCell(rowId, colId);
      },

      stopEditing: (cancel = false) => {
        this.renderer.stopEditing(cancel);
      },

      undoCellEditing: () => {
        const step = this.undoRedoStack.popUndo();
        if (!step) return false;
        return this.applyEditStep(step, 'undo');
      },

      redoCellEditing: () => {
        const step = this.undoRedoStack.popRedo();
        if (!step) return false;
        return this.applyEditStep(step, 'redo');
      },

      getCellRange: () => this.getCellRange(),
      getCellRangeSummary: () => this.computeCellRangeSummary(),
      getLayout: () => this.layout,
      setLayout: (layout: GridLayout) => {
        if (layout === this.layout) return;
        this.layout = layout;
        this.renderer.renderAll();
        this.emitStateChanged();
      },

      setCellRange: (range: CellRangeParams | null) => {
        if (!range) {
          this.setCellRangeInternal(null);
          return;
        }
        const flat = this.columnController.getDisplayedColumnsFlat();
        const startCol = flat.findIndex((c) => c.colId === range.startColId);
        const endCol = flat.findIndex((c) => c.colId === range.endColId);
        const rowCount = this.rowModel.getDisplayedNodes().length;
        if (startCol === -1 || endCol === -1 || rowCount === 0) return;
        const clampRow = (r: number) => Math.max(0, Math.min(rowCount - 1, r));
        this.setCellRangeInternal(
          { rowIndex: clampRow(range.startRowIndex), colIndex: startCol },
          { rowIndex: clampRow(range.endRowIndex), colIndex: endCol },
        );
      },

      canUndo: () => this.undoRedoStack.canUndo(),
      canRedo: () => this.undoRedoStack.canRedo(),

      getState: (): GridState => {
        const pag = this.rowModel.getPaginationState();
        return {
          columns: this.columnController.getColumnState(),
          rowGroupColumns: this.columnController.getRowGroupColumnIds(),
          pivot: {
            mode: Boolean(this.options.pivotMode),
            columns: this.columnController.getPivotColumnIds(),
          },
          ...(this.options.layoutToggle ? { layout: this.layout } : {}),
          sortModel: copyPlain(this.sortModel),
          filterModel: copyPlain(this.filterModel),
          quickFilterText: this.quickFilterText,
          // A restored page still waiting for rows is the page the grid will show
          pagination: pag.enabled
            ? { currentPage: this.pendingPage ?? pag.currentPage, pageSize: pag.pageSize }
            : undefined,
        };
      },

      applyState: (restored: PartialGridState) => {
        // Restored state often comes from JSON.parse: drop what is invalid instead of throwing
        const state = normalizeStateWithWarning(restored, this.stateWarnings);
        if (state.layout) this.layout = state.layout;
        if (state.columns) {
          this.columnController.applyColumnState(state.columns);
        }
        if (Array.isArray(state.rowGroupColumns)) {
          this.columnController.setRowGroupColumns(state.rowGroupColumns);
        }
        // Before the sort: a sort can name generated pivot columns
        let pivotChanged = false;
        if (state.pivot) {
          const columnsBefore = this.columnController.getPivotColumnIds().join('\u0001');
          const modeBefore = Boolean(this.options.pivotMode);
          this.options.pivotMode = Boolean(state.pivot.mode);
          if (Array.isArray(state.pivot.columns)) {
            this.columnController.setPivotColumns(state.pivot.columns);
          }
          this.syncRowGroupEnv();
          pivotChanged =
            modeBefore !== this.options.pivotMode ||
            columnsBefore !== this.columnController.getPivotColumnIds().join('\u0001');
        }
        let sortChanged = false;
        let filterChanged = false;
        if (state.sortModel !== undefined && !sameEditValue(state.sortModel, this.sortModel)) {
          this.sortModel = copyPlain(state.sortModel);
          sortChanged = true;
        }
        if (state.filterModel !== undefined) {
          const filterModel = normalizeFilters(state.filterModel);
          if (!sameEditValue(filterModel, this.filterModel)) {
            this.filterModel = filterModel;
            filterChanged = true;
          }
        }
        if (state.quickFilterText !== undefined && state.quickFilterText !== this.quickFilterText) {
          this.quickFilterText = state.quickFilterText;
          filterChanged = true;
        }
        if (state.pagination) {
          this.pendingPage = undefined;
          if (state.pagination.pageSize) {
            this.rowModel.setPageSize(state.pagination.pageSize);
          }
          if (state.pagination.currentPage !== undefined) {
            // Client-side rows: paged once the restored filters and sort are applied below
            if (this.rowModel.getMode() === 'clientSide') {
              this.pendingPage = state.pagination.currentPage;
            } else {
              this.rowModel.setCurrentPage(state.pagination.currentPage);
            }
          }
        }
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderAll();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender();
        }
        this.validateModelColumnIds(
          'applyState',
          state.columns,
          state.sortModel !== undefined,
          state.filterModel !== undefined,
        );
        if (pivotChanged) this.emitPivotChanged();
        this.withSource('state', () => {
          if (sortChanged) this.emitSortChanged();
          if (filterChanged) this.emitFilterChanged();
        });
        this.emitStateChanged();
      },

      resetState: () => {
        this.layout = this.options.layout ?? 'table';
        this.columnController.resetUserState();
        this.columnController.setRowNumbers(this.options.rowNumbers);
        this.columnController.setColumnDefs(
          this.resolveColumnDefs(),
          this.options.defaultColDef,
          this.selectionController.getConfig(),
          Boolean(this.options.masterDetail),
          this.options.columnTypes,
        );
        const w = this.renderer.getColumnFitWidth();
        if (w > 0) this.columnController.setViewportWidth(w);
        this.sortModel = [];
        this.filterModel = {};
        this.quickFilterText = '';
        this.treeFilterCollapsedIds.clear();
        this.resetPage();
        if (this.rowModel.getMode() === 'serverSide') {
          this.renderer.renderAll();
          void this.fetchServerSideRows();
        } else {
          this.recomputeAndRender();
        }
        this.emitStateChanged();
      },

      getDataAsCsv: (params?: CsvExportParams) =>
        buildCsvString(this.getExportRows(), this.getExportColumns(), this.api, params),

      exportDataAsCsv: (params?: CsvExportParams) => {
        this.exportCsv(params);
      },

      getDataAsExcel: (params?: ExcelExportParams) => {
        const bytes = buildExcelFile(
          this.getExportRows(),
          this.getExportColumns(),
          this.api,
          params,
        );
        return new Blob([bytes as BlobPart], { type: XLSX_MIME });
      },

      exportDataAsExcel: (params?: ExcelExportParams) => {
        return this.exportExcel(params).then(() => undefined);
      },

      setServerSideDatasource: (
        datasource: ServerSideDatasource<TData> | CursorDatasource<TData> | null,
      ) => {
        // Rows of the previous datasource must not land after this one took over
        this.invalidateServerRequests();
        this.serverDatasource = datasource;
        this.options.serverSideDatasource = datasource;
        this.errorMessage = null;
        this.resetPage();
        if (datasource) {
          this.rowModel.setMode('serverSide');
          this.rowModel.configurePagination(
            Boolean(this.options.pagination) && !this.isCursorSource(),
            this.currentPageSize(),
          );
          this.selectionController.setRetainMissing(true);
          this.options.rowModelType = 'serverSide';
          const columnsChanged = this.syncRowGroupEnv();
          this.syncRowGroupState();
          if (columnsChanged) this.renderer.renderAll();
          void this.fetchServerSideRows();
        }
      },

      refreshServerSide: () => {
        if (this.rowModel.getMode() === 'serverSide' && this.serverDatasource) {
          void this.fetchServerSideRows();
        }
      },

      setRowExpanded: (rowId: string, expanded: boolean) => {
        const node = this.rowModel.getNodeById(rowId);
        if (!node) return;
        const already = this.expandedRowIds.has(rowId);
        if (already === expanded) return;
        if (expanded) {
          if (!this.isMasterRow(node)) return;
          this.expandedRowIds.add(rowId);
        } else {
          this.expandedRowIds.delete(rowId);
        }
        this.renderer.renderBody(undefined, 'expand');
        const payload = { api: this.api, node, data: node.data, expanded };
        this.emit('rowDetailToggled', payload);
      },

      toggleRowExpanded: (rowId: string) => {
        this.api.setRowExpanded(rowId, !this.expandedRowIds.has(rowId));
      },

      expandAllRows: () => {
        let changed = false;
        for (const node of this.rowModel.getDisplayedNodes()) {
          if (!this.isMasterRow(node)) continue;
          if (!this.expandedRowIds.has(node.id)) {
            this.expandedRowIds.add(node.id);
            changed = true;
          }
        }
        if (changed) this.renderer.renderBody(undefined, 'expand');
      },

      collapseAllRows: () => {
        if (this.expandedRowIds.size === 0) return;
        this.expandedRowIds.clear();
        this.renderer.renderBody(undefined, 'expand');
      },

      getExpandedRowIds: () => [...this.expandedRowIds],

      setTreeNodeExpanded: (rowId: string, expanded: boolean) => {
        if (!this.isHierarchyActive()) return;
        const node = this.rowModel.getNodeById(rowId);
        if (!node?.hasChildren) return;
        if (Boolean(node.expanded) === expanded) return;
        if (this.hasActiveFilter()) {
          if (expanded) {
            this.treeFilterCollapsedIds.delete(rowId);
            this.treeExpandedOverrides.set(rowId, true);
          } else {
            this.treeFilterCollapsedIds.add(rowId);
            this.treeExpandedOverrides.set(rowId, false);
          }
        } else {
          this.treeExpandedOverrides.set(rowId, expanded);
        }
        this.recomputeExpansion();
        const updated = this.rowModel.getNodeById(rowId) ?? node;
        const label = this.groupRowLabel(updated) || updated.id;
        this.renderer.announce(this.t(expanded ? 'nodeExpanded' : 'nodeCollapsed', { label }));
        const payload = { api: this.api, node: updated, data: updated.data, expanded };
        this.emit('treeNodeToggled', payload);
        this.emitTreeExpansionChanged('node', expanded, updated);
      },

      toggleTreeNodeExpanded: (rowId: string) => {
        if (!this.isHierarchyActive()) return;
        const node = this.rowModel.getNodeById(rowId);
        if (!node?.hasChildren) return;
        this.api.setTreeNodeExpanded(rowId, !node.expanded);
      },

      expandAllTreeNodes: () => {
        if (!this.isHierarchyActive()) return;
        this.treeExpandAllMode = 'all';
        this.treeExpandedOverrides.clear();
        this.treeFilterCollapsedIds.clear();
        this.recomputeExpansion();
        this.renderer.announce(this.t('expandedAll'));
        this.emitTreeExpansionChanged('expandAll', true);
      },

      collapseAllTreeNodes: () => {
        if (!this.isHierarchyActive()) return;
        this.treeExpandAllMode = 'none';
        this.treeExpandedOverrides.clear();
        this.treeFilterCollapsedIds.clear();
        if (this.hasActiveFilter()) {
          for (const id of this.rowModel.getExpandableTreeNodeIds()) {
            this.treeFilterCollapsedIds.add(id);
          }
        }
        this.recomputeExpansion();
        this.renderer.announce(this.t('collapsedAll'));
        this.emitTreeExpansionChanged('collapseAll', false);
      },

      getExpandedTreeNodeIds: () => this.rowModel.getExpandedTreeNodeIds(),

      setRowGroupColumns: (colIds: string[]) => {
        if (!this.columnController.setRowGroupColumns(colIds)) return;
        if (this.rowModel.getMode() === 'serverSide') {
          this.syncRowGroupState();
          this.renderer.renderAll();
        } else {
          this.recomputeAndRender();
        }
        this.emitStateChanged();
      },

      getRowGroupColumns: () => this.columnController.getRowGroupColumnIds(),

      setPivotMode: (pivotMode: boolean) => {
        if (Boolean(this.options.pivotMode) === pivotMode) return;
        this.options.pivotMode = pivotMode;
        this.syncRowGroupEnv();
        this.recomputeAndRender();
        this.emitPivotChanged();
        this.emitStateChanged();
      },

      isPivotMode: () => Boolean(this.options.pivotMode),

      setPivotColumns: (colIds: string[]) => {
        if (!this.columnController.setPivotColumns(colIds)) return;
        if (this.columnController.isPivotActive()) this.recomputeAndRender();
        this.emitPivotChanged();
        this.emitStateChanged();
      },

      getPivotColumns: () => this.columnController.getPivotColumnIds(),

      setColumnAggFunc: (colId: string, aggFunc: AggFunc<TData> | null) => {
        if (!this.columnController.setColumnAggFunc(colId, aggFunc)) return;
        if (this.rowModel.getMode() === 'serverSide') this.renderer.renderAll();
        else this.recomputeAndRender();
        this.emitStateChanged();
      },

      getValueColumns: () => this.columnController.getValueColumnIds(),

      getPivotResultColumns: () =>
        this.columnController.isPivotActive()
          ? [...this.columnController.getPivotGeneratedColumns()]
          : [],

      setPinnedTopRowData: (rows: TData[]) => {
        this.pinnedTopRows = [...rows];
        this.options.pinnedTopRowData = this.pinnedTopRows;
        this.renderer.renderPinnedRows();
      },

      setPinnedBottomRowData: (rows: TData[]) => {
        this.pinnedBottomRows = [...rows];
        this.options.pinnedBottomRowData = this.pinnedBottomRows;
        this.renderer.renderPinnedRows();
      },

      setTheme: (theme: GridThemeMode) => {
        const prev = this.theme;
        this.theme = theme;
        this.options.theme = theme;
        this.applyAppearance();
        if (prev !== theme) this.emitThemeChanged(theme);
      },

      getTheme: () => this.theme,

      setDensity: (density: GridDensity) => {
        if (density === this.density) return;
        this.density = density;
        this.options.density = density;
        this.applyAppearance();
        this.renderer.renderBody();
      },

      setLoading: (loading: boolean) => {
        this.loading = loading;
        this.options.loading = loading;
        this.renderer.setLoadingState(loading);
      },

      getRootElement: () => this.renderer.getRootElement(),

      getLocaleText: () => this.options.localeText,

      getLocale: () => this.options.locale,

      registerPlugin: (plugin: GridPlugin<TData>) => this.registerPluginInternal(plugin),

      refreshCells: (params?: RefreshCellsParams) => {
        if (this.destroyed) return;
        // The app changed rows (or what its getters read) in place: search them afresh
        this.rowModel.quickFilterCache.clear();
        this.rowModel.invalidateDistinctValues();
        // The cells read something the grid does not see: cached find counts are stale
        this.findCacheKey = '';
        this.renderer.refreshCells(
          params?.rowIds ? new Set(params.rowIds.map(String)) : undefined,
          params?.columns ? new Set(params.columns) : undefined,
        );
      },

      on: (event, listener) => {
        // gridReady fires once, inside createGrid: a listener added after that gets it on
        // the next microtask (unless it is removed or the grid destroyed before then)
        const ready = this.readyPayload;
        if (event === 'gridReady' && ready) {
          let active = true;
          queueMicrotask(() => {
            if (!active || this.destroyed) return;
            try {
              (listener as (payload: GridEventMap<TData>['gridReady']) => void)(ready);
            } catch (err) {
              console.error('[stramien] gridReady listener failed.', err);
            }
          });
          return () => {
            active = false;
          };
        }
        const off = this.eventBus.on(event, listener);
        if (event === 'rowsNearEnd') this.renderer.scheduleVisibleEndCheck();
        return off;
      },

      destroy: () => {
        if (this.destroyed) return;
        this.destroyed = true;
        for (const entry of this.pluginEntries.values()) {
          this.callPlugin(entry.plugin, 'destroy', () => entry.instance.destroy?.());
        }
        this.pluginEntries.clear();
        this.stopRefreshTimers();
        this.clearAsyncQueue();
        this.invalidateServerRequests();
        this.eventBus.clear();
        this.renderer.destroy();
        // An api reference the app keeps must not hold the data set
        this.options.rowData = [];
        this.rowModel.clear();
        this.pinnedTopRows = [];
        this.pinnedBottomRows = [];
        this.options.pinnedTopRowData = undefined;
        this.options.pinnedBottomRowData = undefined;
        this.findCells = [];
        this.findTotal = 0;
        this.findActive = null;
        this.findRowsRef = null;
        this.findRowCache.clear();
        // The generated pivot columns keep reading the node keys through this holder
        this.pivotBuild?.keys.keyOf.clear();
        this.pivotBuild = null;
        this.undoRedoStack.clear();
        this.apiClosed = true;
      },
    });
  }

  /**
   * Wraps every API method that is not a read so that, once `destroy()` has finished, it does
   * nothing and returns its empty value (see {@link ClosedApiResults}). The first such call logs
   * one warning per grid. Reads keep answering from the released state.
   */
  private guardApi(api: GridApi<TData>): GridApi<TData> {
    const closedResults: ClosedApiResults<TData> = {
      applyTransaction: () => ({ add: [], update: [], remove: [] }),
      ensureRowVisible: () => false,
      ensureIndexVisible: () => false,
      undoCellEditing: () => false,
      redoCellEditing: () => false,
      exportDataAsExcel: () => Promise.resolve(),
      registerPlugin: () => () => {},
      on: () => () => {},
    };
    const results = closedResults as Partial<Record<string, () => unknown>>;
    const guarded: Record<string, unknown> = {};
    for (const [name, method] of Object.entries(api) as [
      string,
      (...args: unknown[]) => unknown,
    ][]) {
      if (name === 'destroy' || isReadMethod(name)) {
        guarded[name] = method;
        continue;
      }
      guarded[name] = (...args: unknown[]) => {
        if (!this.apiClosed) return method(...args);
        if (!this.apiClosedWarned) {
          this.apiClosedWarned = true;
          console.warn(
            `[stramien] api.${name}() was called after the grid was destroyed. API calls on a destroyed grid do nothing.`,
          );
        }
        return results[name]?.();
      };
    }
    return guarded as unknown as GridApi<TData>;
  }
}

export function createGrid<TData = Record<string, unknown>>(
  container: HTMLElement,
  options: GridOptions<TData>,
): GridApi<TData> {
  const instance = new StramienGridCore<TData>(container, options);
  return instance.api;
}
