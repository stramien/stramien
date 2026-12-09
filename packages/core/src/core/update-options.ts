import type { GridOptions } from '../api/types.js';
import { normalizeSelectionConfig } from '../selection/selection-controller.js';
import type { GridCoreInternals } from './grid-core-internals.js';
import { dropMissingOptions } from './missing-features.js';
import { optionValidationEnabled, validateGridOptions } from './validate-options.js';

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
export const KNOWN_OPTION_KEYS: ReadonlySet<string> = new Set(Object.keys(OPTION_EFFECT));

/** What updateOptions reads and changes on the grid core. */
export type UpdateOptionsHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'layout'
  | 'quickFilterText'
  | 'theme'
  | 'density'
  | 'loading'
  | 'errorMessage'
  | 'pinnedTopRows'
  | 'pinnedBottomRows'
  | 'externalFilterOn'
  | 'api'
  | 'columnController'
  | 'rowModel'
  | 'selectionController'
  | 'undoRedoStack'
  | 'edit'
  | 'renderer'
  | 'pivot'
  | 'hierarchy'
  | 'transactions'
  | 'find'
  | 'cellRange'
  | 'plugins'
  | 'serverSide'
  | 'rowsNearEnd'
  | 'missingModule'
  | 'missingColumnModule'
  | 'missingValueModule'
  | 'resetPage'
  | 'currentPageSize'
  | 'resolveColumnDefs'
  | 'getExternalFilter'
  | 'isPivotActive'
  | 'applyAppearance'
  | 'recomputeAndRender'
  | 'recomputeDataOnly'
  | 'emit'
  | 'emitThemeChanged'
  | 'emitLocaleTextChanged'
>;

/**
 * `api.updateOptions`: merges `partial` into the options and applies what changed, from a
 * re-render up to a new row model (see OPTION_EFFECT).
 */
export function applyOptionsUpdate<TData>(
  host: UpdateOptionsHost<TData>,
  partial: Partial<GridOptions<TData>>,
): void {
  if (optionValidationEnabled()) {
    validateGridOptions(
      partial,
      { ...host.options, ...partial },
      KNOWN_OPTION_KEYS,
      host.missingModule,
      host.missingColumnModule,
      host.missingValueModule,
    );
  }
  // Most options can change how cells read (formats, locale texts): the next transaction
  // counts every find match again. Only options that leave the cell text as it is (pinned
  // rows, the search input, paging, layout) keep the counts of the rows it does not name.
  const passedKeys = Object.keys(partial);
  if (passedKeys.length === 0 || !passedKeys.every((key) => KEEPS_CELL_TEXT.has(key))) {
    host.find?.invalidateCache();
  }
  // The options before this update (the merge below makes a new object). A key passed
  // as undefined means "back to the default", but only when it was set before: an
  // option that was never set must not undo what the api or the user changed.
  const prev = host.options;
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
    host.rowModel.quickFilterCache.clear();
    host.rowModel.invalidateDistinctValues();
  }

  const prevRowData = prev.rowData;
  const prevQuickFilter = host.quickFilterText;
  const prevLocale = host.options.locale;
  const prevTheme = host.theme;
  const prevDensity = host.density;
  const prevLoading = host.loading;
  const prevRowModelType = host.rowModel.getMode();
  const prevDatasource = host.serverSide?.datasource ?? null;
  // pivotMode passed again unchanged (as framework adapters do) keeps a mode the user
  // switched in the grid; only a new value applies
  const keepPivotMode =
    'pivotMode' in partial && Boolean(partial.pivotMode) === Boolean(host.pivot.modeOption);
  const currentPivotMode = host.options.pivotMode;
  if ('pivotMode' in partial) host.pivot.modeOption = partial.pivotMode;
  const prevSummaryStrip = host.cellRange?.isSummaryEnabled() ?? false;
  const prevCellSelectionOn = Boolean(prev.cellSelection);
  const prevCellRange = host.cellRange?.getRange() ?? null;

  const prevSnapshot =
    host.rowModel.getMode() === 'clientSide' &&
    partial.rowData !== undefined &&
    partial.rowData !== prevRowData
      ? host.transactions.snapshotCells()
      : null;

  host.options = { ...host.options, ...partial };
  if (keepPivotMode) host.options.pivotMode = currentPivotMode;
  // An option of an absent module is ignored: the grid's copy leaves it out
  dropMissingOptions(host.options, host.missingModule);
  // cellSelection switched off drops the selected block, so switching it back on does
  // not bring an old block back
  const cellSelectionOn = Boolean(host.options.cellSelection);
  const cellRangeCleared = !cellSelectionOn && (host.cellRange?.drop() ?? false);
  if ('getRowClass' in partial || 'rowClassRules' in partial) {
    host.renderer.refreshRowClasses();
  }
  if ('onRowsNearEnd' in partial || 'rowsNearEndThreshold' in partial || 'pagination' in partial) {
    host.renderer.scheduleVisibleEndCheck();
  }

  let structuralChange = false;
  let needsServerFetch = false;
  let pinnedChanged = false;

  if (changed('pinnedTopRowData')) {
    host.pinnedTopRows = [...(partial.pinnedTopRowData ?? [])];
    pinnedChanged = true;
  }
  if (changed('pinnedBottomRowData')) {
    host.pinnedBottomRows = [...(partial.pinnedBottomRowData ?? [])];
    pinnedChanged = true;
  }
  if (changed('pinnedBottomSummary', shallowEqual)) pinnedChanged = true;

  if (changed('responsivePinning', shallowEqual)) {
    if (host.columnController.setResponsivePinning(host.options.responsivePinning)) {
      structuralChange = true;
    }
  }

  if ('fitColumns' in partial && Boolean(partial.fitColumns) !== Boolean(prev.fitColumns)) {
    host.columnController.setFitColumns(Boolean(partial.fitColumns));
    host.columnController.applyFlexWidths(host.renderer.getColumnFitWidth());
    structuralChange = true;
  }

  if (partial.undoRedoCellEditingLimit !== undefined) {
    host.undoRedoStack.setLimit(partial.undoRedoCellEditingLimit);
  } else if (unset('undoRedoCellEditingLimit')) {
    host.undoRedoStack.setLimit(50);
  }

  const nextRowModelType = partial.rowModelType ?? 'clientSide';
  if (
    (partial.rowModelType !== undefined || unset('rowModelType')) &&
    nextRowModelType !== prevRowModelType
  ) {
    // A response for the old row model must not replace the rows of the new one
    host.serverSide?.invalidateServerRequests();
    host.rowModel.setMode(nextRowModelType);
    host.selectionController.setRetainMissing(nextRowModelType === 'serverSide');
    host.resetPage();
    host.errorMessage = null;
    structuralChange = true;
    if (nextRowModelType === 'serverSide') {
      needsServerFetch = true;
      // Without the server-side module no rows come: the client-side rows go, so the grid is
      // empty under its error overlay, as one created with the server-side row model is
      if (!host.serverSide) host.rowModel.clear();
    }
  }

  // Without the server-side module `serverSideDatasource` is ignored
  if (
    host.serverSide &&
    (partial.serverSideDatasource !== undefined || unset('serverSideDatasource')) &&
    (partial.serverSideDatasource ?? null) !== prevDatasource
  ) {
    host.serverSide.invalidateServerRequests();
    host.serverSide.datasource = partial.serverSideDatasource ?? null;
    host.rowModel.configurePagination(
      Boolean(host.options.pagination) && !host.serverSide.isCursorSource(),
      host.currentPageSize(changed('paginationPageSize')),
    );
    host.resetPage();
    host.errorMessage = null;
    if (host.rowModel.getMode() === 'serverSide' && host.serverSide.datasource) {
      needsServerFetch = true;
    }
  }

  // false and undefined both mean no selection
  const selectionChanged = changed('rowSelection', (a, b) =>
    !a && !b ? true : shallowEqual(a, b),
  );
  if (selectionChanged) {
    host.selectionController.setConfig(normalizeSelectionConfig(host.options.rowSelection));
  }

  if (
    (partial.columnDefs !== undefined && partial.columnDefs !== prev.columnDefs) ||
    changed('defaultColDef', shallowEqual) ||
    changed('columnTypes', shallowEqual) ||
    selectionChanged ||
    // The grid's copy: without the master-detail module `masterDetail` is dropped, so it
    // changes no column
    ('masterDetail' in partial &&
      Boolean(host.options.masterDetail) !== Boolean(prev.masterDetail)) ||
    changed('rowNumbers', shallowEqual)
  ) {
    host.columnController.setRowNumbers(host.options.rowNumbers);
    host.columnController.setColumnDefs(
      host.resolveColumnDefs(),
      host.options.defaultColDef,
      host.selectionController.getConfig(),
      Boolean(host.options.masterDetail),
      host.options.columnTypes,
    );
    const w = host.renderer.getColumnFitWidth();
    if (w > 0) host.columnController.setViewportWidth(w);
    structuralChange = true;
  }

  if (
    ('pagination' in partial && Boolean(partial.pagination) !== Boolean(prev.pagination)) ||
    changed('paginationPageSize')
  ) {
    host.rowModel.configurePagination(
      Boolean(host.options.pagination) && !host.serverSide?.isCursorSource(),
      host.currentPageSize(changed('paginationPageSize')),
    );
    structuralChange = true;
    if (host.rowModel.getMode() === 'serverSide') {
      needsServerFetch = true;
    }
  }

  // The grid's copy: without the card layout module it has no `layout` (rows are a table)
  if (
    partial.layout !== undefined &&
    host.options.layout !== undefined &&
    partial.layout !== host.layout
  ) {
    host.layout = partial.layout;
    structuralChange = true;
  }
  if ('galleryLayout' in partial || 'cardLayout' in partial) structuralChange = true;
  if ('searchSyntax' in partial) {
    const next = partial.searchSyntax !== false;
    host.rowModel.setSearchSyntax(next);
    if (host.quickFilterText.trim()) structuralChange = true;
  }
  // Numbers typed in the search read in the locale: filter again with the new one
  if ('locale' in partial && partial.locale !== prevLocale) {
    host.rowModel.setLocale(host.options.locale);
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
    (host.externalFilterOn || host.getExternalFilter() !== null)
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
    host.quickFilterText = partial.quickFilterText ?? '';
    host.hierarchy.clearFilterCollapsed();
    host.resetPage();
    structuralChange = true;
    if (host.rowModel.getMode() === 'serverSide') {
      needsServerFetch = true;
    }
  }

  if (
    ('treeData' in partial && Boolean(partial.treeData) !== Boolean(prev.treeData)) ||
    changed('groupDefaultExpanded')
  ) {
    host.hierarchy.resetExpansion();
    structuralChange = true;
  } else if (changed('getDataPath') || changed('treeColumnId')) {
    if (host.hierarchy.isHierarchyActive()) {
      structuralChange = true;
    }
  }
  if (changed('treeColumnId') || changed('autoGroupColumn', shallowEqual)) {
    host.hierarchy.syncAutoGroupConfig();
    if (host.hierarchy.isRowGroupingActive()) structuralChange = true;
  }

  // treeData, the row model type and groupHideGroupedColumns decide whether row grouping
  // applies and which columns it hides
  if (host.hierarchy.syncRowGroupEnv()) structuralChange = true;
  if (changed('groupHideGroupedColumns') && host.hierarchy.isRowGroupingActive()) {
    structuralChange = true;
  }
  if (host.isPivotActive() && (changed('pivotRowTotals') || changed('pivotMaxColumns'))) {
    structuralChange = true;
  }

  if (partial.theme !== undefined) host.theme = partial.theme;
  else if (unset('theme')) host.theme = 'auto';
  if (partial.density !== undefined) host.density = partial.density;
  else if (unset('density')) host.density = 'default';
  if (partial.loading !== undefined) host.loading = partial.loading;
  else if (unset('loading')) host.loading = false;

  const getRowIdChanged = changed('getRowId');
  // Back to client-side rows: the row model takes the rows of the options again
  const rowDataChanged =
    host.rowModel.getMode() === 'clientSide' &&
    ((partial.rowData !== undefined && partial.rowData !== prevRowData) ||
      prevRowModelType !== 'clientSide' ||
      getRowIdChanged);
  if (rowDataChanged) {
    if (partial.rowData !== undefined) {
      host.transactions.clear();
      host.rowsNearEnd.resetRowsNearEnd();
      host.renderer.scheduleVisibleEndCheck();
    }
    // The history of server rows does not carry over to client-side rows
    if (prevRowModelType !== 'clientSide') host.undoRedoStack.clear();
    host.rowModel.setRowData(
      host.options.rowData ?? [],
      host.options.getRowId,
      host.selectionController.getSelectedIds(),
    );
    // New rows (or new ids): keep only the steps whose cells still hold their value
    host.edit.pruneEditHistory();
  }

  // The status strip below the rows and aria-multiselectable come and go with
  // cellSelection(Summary); compared as flags, so a fresh cellSelection config object
  // does not re-render everything
  const renderOnlyChanged =
    RENDER_OPTION_KEYS.some((key) => changed(key, shallowEqual)) ||
    (host.cellRange?.isSummaryEnabled() ?? false) !== prevSummaryStrip ||
    cellSelectionOn !== prevCellSelectionOn;
  const localeChanged = changed('localeText', shallowEqual);
  // The toolbar and pagination are built once; rebuild them with the new text. The
  // filter panel, its toolbar button and the layout buttons follow their options on
  // every render, so filterPanel and layoutToggle need only the re-render.
  if (localeChanged) host.renderer.resetStaticChrome();
  // Cells show built-in texts too (booleanColumn labels, the blank group key): filter,
  // group and count the find matches again on the new ones
  if (localeChanged) structuralChange = true;

  const rowSizingChanged = host.density !== prevDensity || changed('rowHeight');
  const layoutChanged =
    changed('heightMode') || changed('maxHeight') || changed('stickyHeader', shallowEqual);
  if (
    host.theme !== prevTheme ||
    rowSizingChanged ||
    layoutChanged ||
    changed('headerHeight') ||
    changed('ariaLabel') ||
    localeChanged
  ) {
    host.applyAppearance();
  }
  // Another layout means another visible row range
  if (layoutChanged && !structuralChange && !needsServerFetch) host.renderer.renderBody();

  if (needsServerFetch) {
    host.renderer.renderAll();
    void host.serverSide?.fetchServerSideRows();
  } else if (structuralChange) {
    host.recomputeAndRender();
  } else {
    if (rowDataChanged) {
      const changes = prevSnapshot ? host.transactions.cellChanges(prevSnapshot) : undefined;
      host.recomputeDataOnly(changes);
    } else if (externalFilterChanged) {
      host.recomputeDataOnly();
    }
    if (renderOnlyChanged) {
      host.renderer.renderAll();
    } else {
      if (pinnedChanged && !rowDataChanged) host.renderer.renderPinnedRows();
      // The virtual window depends on the row height, so re-window the body
      if (rowSizingChanged && !rowDataChanged) host.renderer.renderBody();
    }
    if (host.loading !== prevLoading) {
      host.renderer.setLoadingState(host.loading);
    }
  }

  // The drawn block and its fill handle follow the new cellSelection config
  if (changed('cellSelection')) host.renderer.syncCellRange();
  if (host.theme !== prevTheme) host.emitThemeChanged(host.theme);
  if (localeChanged) host.emitLocaleTextChanged();
  if (cellRangeCleared && prevCellRange) {
    host.emit('cellSelectionChanged', { api: host.api, range: null });
  }
  if ('plugins' in partial) {
    host.plugins.syncOptionPlugins(partial.plugins ?? []);
  }
  if (queueFindValue !== null) host.find?.setQuery(queueFindValue);
}
