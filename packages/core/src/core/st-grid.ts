import type {
  ColumnDefItem,
  ColumnInsights,
  FilterModel,
  GridApi,
  GridDensity,
  GridEventMap,
  GridEventSource,
  GridLayout,
  GridOptions,
  GridThemeMode,
  RowNode,
  SortModelItem,
} from '../api/types.js';
import { AUTO_GROUP_COL_ID, ColumnController } from '../columns/column-controller.js';
import { inferColumnDefs, inferredColumnsSignature } from '../columns/infer-columns.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { fillSeries } from '../editing/fill-series.js';
import { UndoRedoStack } from '../editing/undo-redo-stack.js';
import { downloadBlob } from '../export/csv-exporter.js';
import { createTranslator, type Translate } from '../i18n/locale-text.js';
import { RowModel } from '../pipeline/row-model.js';
import {
  type CellChangePatch,
  DomRenderer,
  type PinnedRenderRow,
  type RenderBodyMode,
} from '../renderer/dom-renderer.js';
import {
  type HeaderCheckboxState,
  normalizeSelectionConfig,
  type PatchedRows,
  SelectionController,
} from '../selection/selection-controller.js';
import { EventBus } from '../state/event-bus.js';
import { normalizeStateWithWarning } from '../state/normalize-state.js';
import { isSafeNavigationUrl } from '../values/url-safety.js';
import { appearanceApi } from './api/appearance-api.js';
import { columnsApi } from './api/columns-api.js';
import { editingApi } from './api/editing-api.js';
import { expansionApi } from './api/expansion-api.js';
import { exportApi } from './api/export-api.js';
import { findApi } from './api/find-api.js';
import { groupingApi } from './api/grouping-api.js';
import { guardApi } from './api/guard-api.js';
import { lifecycleApi } from './api/lifecycle-api.js';
import { rowsApi } from './api/rows-api.js';
import { selectionApi } from './api/selection-api.js';
import { serverSideApi } from './api/server-side-api.js';
import { sortFilterApi } from './api/sort-filter-api.js';
import { stateApi } from './api/state-api.js';
import { viewApi } from './api/view-api.js';
import { markRowChanged } from './cell-diff.js';
import { CellRangeController, type CellRangeHost } from './cell-range-controller.js';
import {
  browserClipboard,
  ClipboardController,
  type ClipboardHost,
} from './clipboard-controller.js';
import {
  computeColumnInsights,
  computeFacetValues,
  type FacetRows,
  type FacetValue,
  type FilterPanelColumn,
  filterPanelColumns,
} from './column-facets.js';
import { copyPlain, normalizeFilters } from './copy-plain.js';
import { EditController, type EditHost } from './edit-controller.js';
import { ExportController, type ExportHost } from './export-controller.js';
import { FillController, type FillHost } from './fill-controller.js';
import { FindController, type FindHost } from './find-controller.js';
import type { GridCoreInternals } from './grid-core-internals.js';
import { type GridModule, ModuleRegistry } from './grid-module.js';
import { HierarchyController, type HierarchyHost } from './hierarchy-controller.js';
import {
  dropMissingOptions,
  fillMissingFeatures,
  type ModuleMethodName,
  missingOptionModule,
  warnMissingState,
} from './missing-features.js';
import { buildPinnedBottomRenderRows, buildPinnedTopRenderRows } from './pinned-rows.js';
import { reflattenExpansion, runPipeline } from './pipeline.js';
import { PivotState, type PivotStateHost } from './pivot-state.js';
import { PluginHostController, type PluginHostDeps } from './plugin-host.js';
import { buildRendererCallbacks } from './renderer-callbacks.js';
import { type ServerSideHost, ServerSideLoader } from './server-side-loader.js';
import { type TransactionHost, TransactionQueue } from './transactions.js';
import { KNOWN_OPTION_KEYS } from './update-options.js';
import {
  optionValidationEnabled,
  validateColumnIds,
  validateGridOptions,
} from './validate-options.js';

/** Kept here for code that imports them from the grid. */
export { MAX_DIFFED_CHANGES } from './cell-diff.js';
export { OPTION_EFFECT, type OptionEffect } from './update-options.js';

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
 * The grid core: options, state, the row and column models, the renderer and the public api.
 * It runs the optional features it is given as modules (see grid-module.ts) and imports none
 * of them itself. `createGrid` builds it with every module there is (core/create-grid.ts).
 */
export class GridCore<TData = Record<string, unknown>> implements GridCoreInternals<TData> {
  /** @internal */
  options: GridOptions<TData>;
  /** @internal */
  readonly eventBus = new EventBus<GridEventMap<TData>>();
  /** Columns picked from the data (no `columnDefs`), with their signature. */
  /** @internal `layout`, or the user's choice from `layoutToggle`. */
  layout: GridLayout = 'table';
  private inferredColumns: { signature: string; defs: ColumnDefItem<TData>[] } | null = null;
  /** @internal Built-in text, with the `localeText` overrides. */
  readonly t: Translate = createTranslator(() => this.options.localeText);
  /** @internal */
  readonly columnController = new ColumnController<TData>();
  /** @internal */
  readonly rowModel = new RowModel<TData>();
  /** @internal */
  readonly selectionController = new SelectionController<TData>();
  /** @internal */
  readonly undoRedoStack: UndoRedoStack;
  /** @internal The cell value pipeline and the undo/redo steps (constructed with the stack). */
  readonly edit: EditController<TData>;
  /**
   * The fill handle's fill (constructed with the cell value pipeline it writes through).
   * @internal
   */
  readonly fill: FillController<TData>;
  /**
   * Copy and paste (constructed with the cell value pipeline a paste writes through).
   * @internal
   */
  readonly clipboard: ClipboardController<TData>;
  /** @internal */
  readonly renderer: DomRenderer<TData>;

  /** @internal */
  sortModel: SortModelItem[] = [];
  /** @internal */
  filterModel: FilterModel = {};
  /** @internal The `source` of the sort, filter and column events fired now (see withSource). */
  changeSource: GridEventSource = 'api';
  /** @internal */
  quickFilterText = '';
  /** @internal */
  theme: GridThemeMode = 'auto';
  /** @internal */
  density: GridDensity = 'default';
  /** @internal */
  loading = false;
  /** @internal */
  errorMessage: string | null = null;
  /** @internal */
  expandedRowIds = new Set<string>();
  /** Set once a `getRowHref` URL with an unsafe scheme was ignored and warned about. */
  private unsafeRowHrefWarned = false;
  /** @internal */
  pinnedTopRows: TData[] = [];
  /** @internal */
  pinnedBottomRows: TData[] = [];
  /** @internal */
  destroyed = false;
  /**
   * @internal Set when `destroy()` has finished: from then on API calls other than reads are
   * no-ops.
   */
  apiClosed = false;
  /**
   * True until the constructor has fired `gridReady`. Events raised while the grid is being
   * built wait in `heldEvents` and fire right after `gridReady`, so that event comes first.
   */
  private constructing = true;
  private heldEvents: (() => void)[] = [];
  /** @internal The `gridReady` payload once it is fired, for `api.on('gridReady')` added later. */
  readyPayload: GridEventMap<TData>['gridReady'] | null = null;
  /**
   * A restored page of client-side rows (`initialState` or `applyState`), applied after the
   * rows are next filtered and sorted. It waits while the grid has no rows, so a page restored
   * before the data loads is not lost; changing the page or the filters drops it.
   * @internal
   */
  pendingPage: number | undefined;
  /** @internal Warnings about invalid restored state given so far, so each is given once. */
  readonly stateWarnings = new Set<string>();
  /** `ColDef.refreshInterval` timers: interval → column ids, and their timer handles. */
  private refreshColumns = new Map<number, Set<string>>();
  private refreshTimers: ReturnType<typeof setInterval>[] = [];
  private refreshSignature = '';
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
    this.find.invalidateCache();
    this.renderer.refreshCells(undefined, ids);
  }

  readonly api: GridApi<TData>;

  /** @internal The grid's modules (set up in the constructor, in a fixed order). */
  readonly modules: ModuleRegistry<TData>;

  /** @internal The absent module that owns option `key`, if any (see missing-features.ts). */
  readonly missingModule = (key: string): string | undefined =>
    missingOptionModule(key, (id) => this.modules.has(id));

  /**
   * @param modules The optional features this grid runs (see grid-module.ts), set up in this
   *   order except that a module comes after the modules it requires.
   */
  constructor(
    container: HTMLElement,
    options: GridOptions<TData>,
    modules: readonly GridModule<TData>[],
  ) {
    this.modules = new ModuleRegistry<TData>(modules);
    // Development only: warns about misconfigurations TypeScript would catch
    validateGridOptions(options, options, KNOWN_OPTION_KEYS, this.missingModule);
    // An option of an absent module is ignored: the grid's copy leaves it out
    this.options = dropMissingOptions({ ...options }, this.missingModule);
    this.pivot.modeOption = options.pivotMode;
    this.undoRedoStack = new UndoRedoStack(options.undoRedoCellEditingLimit ?? 50);
    this.edit = new EditController<TData>(this.createEditHost());
    this.fill = new FillController<TData>(this.createFillHost());
    this.clipboard = new ClipboardController<TData>(this.createClipboardHost());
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
    this.serverSide.datasource = options.serverSideDatasource ?? null;
    this.pinnedTopRows = options.pinnedTopRowData ? [...options.pinnedTopRowData] : [];
    this.pinnedBottomRows = options.pinnedBottomRowData ? [...options.pinnedBottomRowData] : [];

    // Before the api is built: the modules' core halves read it only when their hooks run
    this.modules.setupCore(this);
    this.api = this.createApi();

    this.selectionController.setConfig(normalizeSelectionConfig(options.rowSelection));
    this.columnController.setResponsivePinning(options.responsivePinning);
    this.columnController.setFitColumns(Boolean(options.fitColumns));
    this.hierarchy.syncAutoGroupConfig();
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
    const pivotModule = this.missingModule('pivotMode');
    if (initialState.pivot && pivotModule) {
      // Without the pivot module the pivot state is dropped; pivot columns alone change nothing
      if (initialState.pivot.mode) {
        warnMissingState('initialState', 'pivot', pivotModule, this.stateWarnings);
      }
    } else if (initialState.pivot) {
      this.options.pivotMode = Boolean(initialState.pivot.mode);
      this.columnController.setPivotColumns(initialState.pivot.columns ?? []);
    }

    this.rowModel.setMode(options.rowModelType ?? 'clientSide');
    this.rowModel.setSearchSyntax(options.searchSyntax !== false);
    this.rowModel.setLocale(options.locale);
    this.hierarchy.syncRowGroupEnv();
    this.selectionController.setRetainMissing(this.rowModel.getMode() === 'serverSide');
    this.rowModel.configurePagination(
      Boolean(options.pagination) && !this.serverSide.isCursorSource(),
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

    this.renderer = new DomRenderer<TData>(container, buildRendererCallbacks(this), this.modules);

    this.applyAppearance();

    const initialWidth = this.renderer.getColumnFitWidth();
    if (initialWidth > 0) {
      this.columnController.setViewportWidth(initialWidth);
    }

    this.recomputeAndRender();
    if (options.findSearchValue) this.find.setQuery(options.findSearchValue);

    if (options.plugins && options.plugins.length > 0) {
      this.plugins.syncOptionPlugins(options.plugins);
    }

    if (this.rowModel.getMode() === 'serverSide' && this.serverSide.datasource) {
      void this.serverSide.fetchServerSideRows();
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
   * @internal
   */
  validateModelColumnIds(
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

  /** @internal */
  applyAppearance(): void {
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

  /**
   * Whether a row can show a detail panel. Group rows built for row grouping / tree data
   * have no data row to show details of.
   * @internal
   */
  isMasterRow(node: RowNode<TData>): boolean {
    if (node.isGroupRow) return false;
    return this.options.isRowMaster ? this.options.isRowMaster(node.data, node) : true;
  }

  /** @internal Pivot mode in effect: `pivotMode` on, client-side rows, no tree data. */
  isPivotActive(): boolean {
    return this.pivot.isPivotActive();
  }

  // ---------------------------------------------------------------- Export

  /** @internal */
  readonly exporter = new ExportController<TData>(this.createExportHost());

  private createExportHost(): ExportHost<TData> {
    return {
      getApi: () => this.api,
      rows: () => this.rowModel,
      columns: () => this.columnController,
      isRowGroupingActive: () => this.hierarchy.isRowGroupingActive(),
      downloadBlob: (blob, fileName) => downloadBlob(blob, fileName),
    };
  }

  // ---------------------------------------------------------------- Pivot

  /**
   * @internal Whether pivot mode is in effect; the pivot module (features/pivot.ts) generates
   * the pivot columns.
   */
  readonly pivot = new PivotState<TData>(this.createPivotHost());

  /**
   * @internal The pivot columns of the last build (null after destroy, or without the pivot
   * module).
   */
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: event-lifecycle.test.ts reads it
  private get pivotBuild(): unknown {
    return this.pivot.build;
  }

  private createPivotHost(): PivotStateHost<TData> {
    return {
      options: () => this.options,
      columns: () => this.columnController,
      rows: () => this.rowModel,
      getApi: () => this.api,
      stage: () => this.modules.resolveColumnsStage(),
      emitPivotChanged: (payload) => this.emit('pivotChanged', payload),
    };
  }

  // ---------------------------------------------------------------- Row grouping and tree data

  /**
   * @internal Row grouping, tree data and the automatic group column (after `pivot`, which it
   * uses).
   */
  readonly hierarchy = new HierarchyController<TData>(this.createHierarchyHost());

  private createHierarchyHost(): HierarchyHost<TData> {
    return {
      options: () => this.options,
      columnController: this.columnController,
      rowModel: this.rowModel,
      pivot: this.pivot,
      getApi: () => this.api,
      t: this.t,
      emitTreeExpansionChanged: (payload) => this.emit('treeExpansionChanged', payload),
      warn: (message) => console.warn(message),
    };
  }

  // ---------------------------------------------------------------- Transactions

  /** @internal */
  readonly transactions = new TransactionQueue<TData>(this.createTransactionHost());

  private createTransactionHost(): TransactionHost<TData> {
    return {
      rows: () => this.rowModel,
      columns: () => this.columnController,
      options: () => this.options,
      getApi: () => this.api,
      isDestroyed: () => this.destroyed,
      selectedIds: () => this.selectionController.getSelectedIds(),
      markFindDirty: (ids) => this.find.markDirty(ids),
      settleFindDirty: () => this.find.settleDirty(),
      recomputeDataOnly: (changes, patchedRows) =>
        this.recomputeDataOnly(changes, undefined, patchedRows),
    };
  }

  // ---------------------------------------------------------------- Find

  /** @internal */
  readonly find = new FindController<TData>(this.createFindHost());

  /** @internal The rows find last counted over (null after destroy). */
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: event-lifecycle.test.ts reads it
  private get findRowsRef(): readonly RowNode<TData>[] | null {
    return this.find.countedRows;
  }

  private createFindHost(): FindHost<TData> {
    return {
      getApi: () => this.api,
      getView: () => this.renderer,
      getRows: () => {
        if (this.rowModel.getMode() !== 'clientSide') return this.rowModel.getDisplayedNodes();
        return this.hierarchy.isHierarchyActive()
          ? this.rowModel.getTreeOrderedNodes()
          : this.rowModel.getSortedNodes();
      },
      getNodeById: (id) => this.rowModel.getNodeById(id),
      isClientSideHierarchy: () =>
        this.rowModel.getMode() === 'clientSide' && this.hierarchy.isHierarchyActive(),
      getDisplayedColumns: () => this.columnController.getDisplayedColumnsFlat(),
      getGroupLabelColumnId: () =>
        this.hierarchy.isHierarchyActive() && this.hierarchy.isRowGroupingActive()
          ? this.hierarchy.resolveTreeColumnId()
          : null,
      groupRowLabel: (node) => this.hierarchy.groupRowLabel(node),
      spanCoverage: () => this.cellRange.spanCoverage(),
      expandAncestors: (rowIds) => {
        for (const id of rowIds) this.api.setTreeNodeExpanded(id, true);
      },
      emitFindChanged: (payload) => this.emit('findChanged', payload),
    };
  }

  // ---------------------------------------------------------------- Cell range and fill

  /** @internal */
  readonly cellRange = new CellRangeController<TData>(this.createCellRangeHost());

  private createCellRangeHost(): CellRangeHost<TData> {
    return {
      options: () => this.options,
      getApi: () => this.api,
      getView: () => this.renderer,
      t: this.t,
      getDisplayedRows: () => this.rowModel.getDisplayedNodes(),
      getDisplayedColumns: () => this.columnController.getDisplayedColumnsFlat(),
      getColumnsByZone: () => this.columnController.getDisplayedColumnsByZone(),
      emitCellSelectionChanged: (payload) => this.emit('cellSelectionChanged', payload),
    };
  }

  private createFillHost(): FillHost<TData> {
    return {
      options: () => this.options,
      getApi: () => this.api,
      getView: () => this.renderer,
      t: this.t,
      getDisplayedRows: () => this.rowModel.getDisplayedNodes(),
      getDisplayedColumns: () => this.columnController.getDisplayedColumnsFlat(),
      range: this.cellRange,
      edits: this.edit,
      fillSeries,
    };
  }

  // ---------------------------------------------------------------- Copy and paste

  private createClipboardHost(): ClipboardHost<TData> {
    return {
      options: () => this.options,
      getApi: () => this.api,
      getView: () => this.renderer,
      t: this.t,
      range: this.cellRange,
      selection: {
        selectedNodes: () => this.selectionController.getSelectedNodes(this.rowModel.getAllNodes()),
      },
      rows: this.rowModel,
      getDisplayedColumns: () => this.columnController.getDisplayedColumnsFlat(),
      isRowGroupingActive: () => this.hierarchy.isRowGroupingActive(),
      resolveTreeColumnId: () => this.hierarchy.resolveTreeColumnId(),
      groupRowLabel: (node) => this.hierarchy.groupRowLabel(node),
      edits: this.edit,
      clipboard: browserClipboard,
    };
  }

  // ---------------------------------------------------------------- Cell editing

  private createEditHost(): EditHost<TData> {
    return {
      options: () => this.options,
      getApi: () => this.api,
      getRowNode: (id) => this.rowModel.getNodeById(id),
      getColumn: (id) => this.columnController.getColumn(id),
      undoRedoStack: this.undoRedoStack,
      rowCaches: () => this.rowModel,
      markRowChanged,
      recomputeDataOnly: (changes) => this.recomputeDataOnly(changes),
      emitCellValueChanged: (payload) => this.emit('cellValueChanged', payload),
      parsePastedValue: (node, col, oldValue, text, plain) =>
        this.clipboard.parsePastedValue(node, col, oldValue, text, plain),
    };
  }

  // ---------------------------------------------------------------- Plugins

  /** @internal */
  readonly plugins = new PluginHostController<TData>(this.createPluginHostDeps());

  private createPluginHostDeps(): PluginHostDeps<TData> {
    return {
      getApi: () => this.api,
      getView: () => this.renderer,
      options: () => this.options,
      isClientSide: () => this.rowModel.getMode() === 'clientSide',
      moduleContextMenuItems: () => this.modules.defaultContextMenuItems(),
      isDestroyed: () => this.destroyed,
    };
  }

  // ---------------------------------------------------------------- Server-side rows

  /** @internal */
  readonly serverSide = new ServerSideLoader<TData>(this.createServerSideHost());

  private createServerSideHost(): ServerSideHost<TData> {
    return {
      options: () => this.options,
      getRequestModels: () => ({
        sortModel: copyPlain(this.sortModel),
        filterModel: copyPlain(this.filterModel),
        quickFilterText: this.quickFilterText,
      }),
      rows: {
        getMode: () => this.rowModel.getMode(),
        getPaginationState: () => this.rowModel.getPaginationState(),
        loadedCount: () => this.rowModel.getAllNodes().length,
        setServerPage: (rows, totalRows, distinctValues) =>
          this.rowModel.setServerPageData(
            rows,
            totalRows,
            this.options.getRowId,
            this.selectionController.getSelectedIds(),
            distinctValues,
          ),
        appendServerRows: (rows, distinctValues, totalRows) =>
          this.rowModel.appendServerRows(
            rows,
            this.options.getRowId,
            this.selectionController.getSelectedIds(),
            distinctValues,
            totalRows,
          ),
      },
      clearUndo: () => this.undoRedoStack.clear(),
      getView: () => this.renderer,
      isLoading: () => this.loading,
      setLoading: (loading, error) => {
        this.loading = loading;
        if (error !== undefined) this.errorMessage = error;
      },
      afterRowsChanged: () => {
        this.syncSelectionAndExpansion();
        const columnsChanged = this.syncInferredColumns();
        const rowNumbersWidened = this.syncRowNumberWidth();
        return columnsChanged || rowNumbersWidened;
      },
      emitModelUpdated: () => this.emitModelUpdated(),
      emitRowsNearEnd: (lastVisibleRowIndex, rowCount) => {
        const payload = { api: this.api, lastVisibleRowIndex, rowCount };
        this.emit('rowsNearEnd', payload);
      },
      isDestroyed: () => this.destroyed,
      t: this.t,
    };
  }

  /** @internal */
  hasActiveFilter(): boolean {
    return (
      Object.keys(this.filterModel).length > 0 ||
      this.quickFilterText.trim().length > 0 ||
      this.getExternalFilter() !== null
    );
  }

  /** @internal Whether the last filtering applied the external filter. */
  externalFilterOn = false;

  /** @internal Applies the app's external filter to the next filtering. */
  applyExternalFilter(): void {
    const external = this.getExternalFilter();
    this.externalFilterOn = external !== null;
    this.rowModel.setExternalFilter(external);
  }

  /** @internal The app's external filter while it says it is present, for the next filtering. */
  getExternalFilter(): ((node: RowNode<TData>) => boolean) | null {
    const { isExternalFilterPresent, doesExternalFilterPass } = this.options;
    // Server-side rows are filtered by the server
    if (this.rowModel.getMode() === 'serverSide') return null;
    if (!doesExternalFilterPass || !isExternalFilterPresent?.()) return null;
    return (node) => doesExternalFilterPass(node);
  }

  /** @internal */
  buildPinnedTopRenderRows(): PinnedRenderRow<TData>[] {
    return buildPinnedTopRenderRows(this.pinnedTopRows);
  }

  /** @internal */
  buildPinnedBottomRenderRows(): PinnedRenderRow<TData>[] {
    return buildPinnedBottomRenderRows(this.pinnedBottomRows, this.options.pinnedBottomSummary, {
      rowModel: this.rowModel,
      columns: this.columnController,
      api: this.api,
      t: this.t,
    });
  }

  /** @internal `filterPanel`: the columns with a section, and the kind of control each gets. */
  filterPanelColumns(): FilterPanelColumn<TData>[] {
    return filterPanelColumns(this.options.filterPanel, this.columnController.getAllColumns());
  }

  /** @internal `filterPanel` checkboxes with their counts (see `computeFacetValues` in column-facets). */
  computeFacetValues(colIds: string[]): Record<string, FacetValue[]> {
    const rows: FacetRows<TData> =
      this.rowModel.getMode() !== 'clientSide'
        ? {
            clientSide: false,
            distinctValues: this.renderer
              ? (col) => this.rowModel.getDistinctValues(col, this.api, false)
              : null,
          }
        : {
            clientSide: true,
            nodes: this.rowModel.getAllNodes(),
            externalFilter: this.getExternalFilter(),
          };
    return computeFacetValues(
      colIds,
      this.columnController.getAllColumns(),
      rows,
      this.filterModel,
      {
        text: this.quickFilterText,
        searchSyntax: this.options.searchSyntax !== false,
        locale: this.options.locale,
        cache: this.rowModel.quickFilterCache,
      },
      this.api,
    );
  }

  /** @internal `api.getColumnInsights` and the column menu's summary. */
  computeColumnInsights(colId: string): ColumnInsights | null {
    return computeColumnInsights(
      colId,
      this.columnController.getAllColumns(),
      this.rowModel.getMode() === 'clientSide' ? this.rowModel.getRealFilteredNodes() : null,
      () => this.hasActiveFilter(),
      this.api,
    );
  }

  /**
   * `rowDragManaged`: rows can only be moved where the order on screen is their own order.
   * Without it the app decides, so dragging is always on.
   * @internal
   */
  rowDragBlockedReason(): string | null {
    if (!this.options.rowDragManaged) return null;
    const blocked =
      this.rowModel.getMode() !== 'clientSide' ||
      this.sortModel.length > 0 ||
      // The external filter counts while it is on, and while the rows it hid are still hidden
      this.hasActiveFilter() ||
      this.externalFilterOn ||
      Boolean(this.options.pagination) ||
      Boolean(this.options.treeData) ||
      this.hierarchy.isRowGroupingActive();
    return blocked ? this.t('rowDragBlocked') : null;
  }

  /** @internal */
  handleRowDragEnd(rowId: string, fromIndex: number, toIndex: number): void {
    const node = this.rowModel.getNodeById(rowId);
    if (!node || fromIndex === toIndex) return;
    if (this.options.rowDragManaged) {
      if (this.rowDragBlockedReason()) return;
      // The rows and columns stay: every row keeps its DOM and is only re-indexed
      if (this.rowModel.moveRow(rowId, toIndex)) this.recomputeAndRender(true);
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

  /** @internal Classes from `getRowClass` and `rowClassRules` for a body row. */
  resolveRowClasses(node: RowNode<TData>, rowIndex: number): string[] {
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

  /**
   * Fires a grid event: first the `on*` handler from the options, then the `api.on`
   * listeners. A handler that throws is reported with `console.error` and the others still
   * run, so an app bug cannot cut the grid's own work short. While the constructor runs, events
   * other than `gridReady` are held and fire right after it.
   * @internal
   */
  emit<K extends keyof GridEventMap<TData>>(event: K, payload: GridEventMap<TData>[K]): void {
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
   * @internal
   */
  withSource<R>(source: GridEventSource, run: () => R): R {
    const previous = this.changeSource;
    this.changeSource = source;
    try {
      return run();
    } finally {
      this.changeSource = previous;
    }
  }

  /** @internal */
  emitStateChanged(): void {
    const payload = { api: this.api, state: this.api.getState() };
    this.emit('stateChanged', payload);
  }

  /**
   * The page size to keep when pagination is configured again: the current one (from
   * initialState or picked by the user), unless `paginationPageSize` itself changed.
   * @internal
   */
  currentPageSize(pageSizeOptionChanged = false): number {
    return pageSizeOptionChanged
      ? (this.options.paginationPageSize ?? 25)
      : this.rowModel.getPaginationState().pageSize;
  }

  /** @internal */
  getSelectionScopeNodes(): RowNode<TData>[] {
    const scope = this.selectionController.getConfig()?.selectAll ?? 'filtered';
    if (scope === 'all') return this.rowModel.getAllNodes();
    if (scope === 'currentPage') {
      return this.rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow);
    }
    return this.rowModel.getRealFilteredNodes();
  }

  /**
   * The header checkbox state of the `selectAll` scope, from the counts the selection
   * controller keeps: the scope's rows are listed again only after they changed.
   * @internal
   */
  headerCheckboxState(): HeaderCheckboxState {
    const scope = this.selectionController.getConfig()?.selectAll ?? 'filtered';
    // The row model replaces these arrays whenever their rows change
    const scopeKey =
      scope === 'all'
        ? this.rowModel.getAllNodes()
        : scope === 'currentPage'
          ? this.rowModel.getDisplayedNodes()
          : this.rowModel.getRealFilteredNodes();
    return this.selectionController.getHeaderCheckboxState(
      () => this.getSelectionScopeNodes(),
      scopeKey,
    );
  }

  /**
   * The column definitions in use: `columnDefs`, or columns picked from the data when it is
   * left out. Inferred columns keep their objects while the data has the same fields and
   * types, so the user's widths and order stay.
   * @internal
   */
  resolveColumnDefs(): ColumnDefItem<TData>[] {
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
   * @internal
   */
  syncInferredColumns(): boolean {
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

  /** @internal A restored page waits (see pendingPage) until the grid has rows. */
  hasPendingPageToApply(): boolean {
    return this.pendingPage !== undefined && this.rowModel.getTotalCount() > 0;
  }

  /** @internal Back to the first page, dropping a restored page that is still waiting for rows. */
  resetPage(): void {
    this.pendingPage = undefined;
    this.rowModel.resetPage();
  }

  /**
   * Recomputes the rows and renders everything again. `keepRows` (sort and filter changes,
   * a managed row drag, applyState without column changes): rows that stay displayed keep
   * their DOM and mounted cell renderers and are only re-indexed, unless the columns change
   * on the way (see runPipeline).
   * @internal
   */
  recomputeAndRender(keepRows = false): void {
    runPipeline(this, { mode: 'full', keepRows });
  }

  /** @internal The row number column grows with the digits of the row count. */
  syncRowNumberWidth(): boolean {
    if (!this.options.rowNumbers) return false;
    const total = this.rowModel.getPaginationState().totalRows;
    return this.columnController.setRowNumberDigits(String(Math.max(1, total)).length);
  }

  /**
   * Starts one timer per distinct `ColDef.refreshInterval` that renders those columns' cells
   * on screen again, and stops timers no column needs any more. Runs on every full recompute,
   * so it compares a signature first.
   * @internal
   */
  syncRefreshTimers(): void {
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

  /** @internal */
  stopRefreshTimers(): void {
    for (const timer of this.refreshTimers) clearInterval(timer);
    this.refreshTimers = [];
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  /**
   * Re-applies selection flags to the current nodes and forgets expanded rows that no longer
   * exist. Returns true when selected rows were dropped because they left the data set.
   * `patchedRows`: after a transaction patched the rows in place, only the rows that can
   * change are synced.
   * @internal
   */
  syncSelectionAndExpansion(patchedRows?: PatchedRows<TData>): boolean {
    const allNodes = this.rowModel.getAllNodes();
    const pruned = patchedRows
      ? this.selectionController.syncPatchedNodes(
          allNodes,
          patchedRows,
          this.rowModel.dataNodeLookup(),
        )
      : this.selectionController.syncNodes(allNodes);
    if (this.rowModel.getMode() === 'clientSide' && this.expandedRowIds.size > 0) {
      for (const id of [...this.expandedRowIds]) {
        if (!this.rowModel.getNodeById(id)) this.expandedRowIds.delete(id);
      }
    }
    return pruned;
  }

  /**
   * Recomputes the rows for a data change and patches the rendered cells (see runPipeline).
   * @internal
   */
  recomputeDataOnly(
    cellChanges?: Map<string, CellChangePatch>,
    bodyMode?: RenderBodyMode,
    patchedRows?: PatchedRows<TData>,
  ): void {
    runPipeline(this, { mode: 'data', cellChanges, bodyMode, patchedRows });
  }

  /**
   * Tree data / row grouping, after the expansion state changed: flattens the tree the last
   * recompute built again, or falls back to the data pipeline (see reflattenExpansion).
   * @internal
   */
  recomputeExpansion(): void {
    reflattenExpansion(this);
  }

  /** @internal */
  handleRowClick(node: RowNode<TData>, event: MouseEvent): void {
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
   * @internal
   */
  rowHref(node: RowNode<TData>): string | undefined {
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

  /** @internal */
  openInNewTab(href: string): void {
    window.open(href, '_blank', 'noopener');
  }

  /**
   * The column whose cells show the row link: the hierarchy column, else the first one. The
   * automatic group column is blank on data rows, so with it they link in the first other one.
   * @internal
   */
  rowLinkColumnId(): string | undefined {
    if (!this.options.getRowHref) return undefined;
    if (this.hierarchy.isHierarchyActive()) {
      const treeColId = this.hierarchy.resolveTreeColumnId();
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

  /** @internal */
  handleToggleRowSelection(clicked: RowNode<TData>, shiftKey: boolean): void {
    // The model's current node for the row: group and pinned rows are not selectable
    const node = clicked.isGroupRow ? undefined : this.rowModel.getNodeById(clicked.id);
    if (!node || node.isGroupRow) return;
    // selectRangeTo skips the group rows between the ends
    const changed = shiftKey
      ? this.selectionController.selectRangeTo(
          node,
          this.rowModel.getDisplayedNodes(),
          this.rowModel.getAllNodes(),
        )
      : this.selectionController.selectRow(node, this.rowModel.getAllNodes());

    if (changed) {
      this.renderer.updateSelectionVisuals();
      this.emitSelectionChanged();
    }
  }

  /** @internal */
  handleToggleHeaderCheckbox(): void {
    const state = this.headerCheckboxState();
    const scopeNodes = this.getSelectionScopeNodes();
    const changed =
      state === 'checked'
        ? this.selectionController.deselectNodes(scopeNodes, this.rowModel.getAllNodes())
        : this.selectionController.selectAll(scopeNodes, this.rowModel.getAllNodes());

    if (changed) {
      this.renderer.updateSelectionVisuals();
      this.emitSelectionChanged();
    }
  }

  /** @internal */
  emitModelUpdated(): void {
    const payload = { api: this.api };
    this.emit('modelUpdated', payload);
  }

  /** @internal */
  emitThemeChanged(theme: GridThemeMode): void {
    const payload = { api: this.api, theme };
    this.emit('themeChanged', payload);
  }

  /** @internal */
  emitLocaleTextChanged(): void {
    const payload = { api: this.api, localeText: this.options.localeText };
    this.emit('localeTextChanged', payload);
  }

  /** @internal */
  emitSelectionChanged(): void {
    // Listed now, not when a listener reads them: the payload is a snapshot of this change,
    // also when read later or after another listener changed the selection. A few selected
    // rows are found by id, not by a scan of every row (at 100k rows, most of a click's cost).
    const selectedNodes = this.selectionController.getSelectedNodes(
      this.rowModel.getAllNodes(),
      (ids) => this.rowModel.findNodesInOrder(ids),
    );
    const payload = {
      api: this.api,
      selectedNodes,
      selectedRows: selectedNodes.map((n) => n.data),
    };
    this.emit('selectionChanged', payload);
  }

  /** @internal */
  emitFilterChanged(): void {
    const payload = {
      api: this.api,
      filterModel: copyPlain(this.filterModel),
      quickFilterText: this.quickFilterText,
      source: this.changeSource,
    };
    this.emit('filterChanged', payload);
  }

  /** @internal */
  emitSortChanged(): void {
    const payload = {
      api: this.api,
      sortModel: copyPlain(this.sortModel),
      source: this.changeSource,
    };
    this.emit('sortChanged', payload);
  }

  /** @internal */
  emitPaginationChanged(): void {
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
   * The public api: the members of every api builder (`core/api/`), wrapped by guardApi so
   * that calls other than reads do nothing once the grid is destroyed.
   */
  private createApi(): GridApi<TData> {
    // Typed as the whole api but the module-owned methods, so that a member no builder
    // builds does not compile
    const api: Omit<GridApi<TData>, ModuleMethodName> = {
      ...rowsApi(this),
      ...sortFilterApi(this),
      ...findApi(this),
      ...viewApi(this),
      ...columnsApi(this),
      ...selectionApi(this),
      ...editingApi(this),
      ...stateApi(this),
      ...exportApi(this),
      ...serverSideApi(this),
      ...expansionApi(this),
      ...groupingApi(this),
      ...appearanceApi(this),
      ...lifecycleApi(this),
    };
    // The methods the modules build; those of absent modules answer with a stub
    // (missing-features.ts). Both are guarded like the rest
    Object.assign(api, this.modules.apiMethods());
    fillMissingFeatures(api, (id) => this.modules.has(id));
    return guardApi(this, api as GridApi<TData>);
  }
}
