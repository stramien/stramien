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
import type { ColumnController } from '../columns/column-controller.js';
import type { UndoRedoStack } from '../editing/undo-redo-stack.js';
import type { Translate } from '../i18n/locale-text.js';
import type { RowModel } from '../pipeline/row-model.js';
import type {
  CellChangePatch,
  DomRenderer,
  PinnedRenderRow,
  RenderBodyMode,
} from '../renderer/dom-renderer.js';
import type {
  HeaderCheckboxState,
  PatchedRows,
  SelectionController,
} from '../selection/selection-controller.js';
import type { EventBus } from '../state/event-bus.js';
import type { CellRangePort } from './cell-range-port.js';
import type { ClipboardController } from './clipboard-controller.js';
import type { FacetValue, FilterPanelColumn } from './column-facets.js';
import type { EditController } from './edit-controller.js';
import type { ExportController } from './export-controller.js';
import type { FindPort } from './find-port.js';
import type { AfterRecomputeStage, ModuleRegistry } from './grid-module.js';
import type { HierarchyController } from './hierarchy-controller.js';
import type { PivotState } from './pivot-state.js';
import type { PluginHostController } from './plugin-host.js';
import type { RowsNearEnd } from './rows-near-end.js';
import type { ServerSidePort } from './server-side-port.js';
import type { TransactionQueue } from './transactions.js';

/**
 * The grid core's state and helpers that code split out of `GridCore` works on:
 * updateOptions, the api builders and the renderer callbacks. The core implements it with
 * `@internal` public members (the class is only exported from the unstable `/internal`
 * entry). Nothing takes this interface whole: each consumer declares its own host as a
 * `Pick<GridCoreInternals<TData>, ...>` of the members it uses, so its port stays visible and
 * type-checked. A consumer that needs another member adds it here first.
 */
export interface GridCoreInternals<TData> {
  // ---------------------------------------------------------------- State
  /** The current options; updateOptions replaces the object with a merged copy. */
  options: GridOptions<TData>;
  /** `layout`, or the user's choice from `layoutToggle`. */
  layout: GridLayout;
  quickFilterText: string;
  theme: GridThemeMode;
  density: GridDensity;
  loading: boolean;
  errorMessage: string | null;
  pinnedTopRows: TData[];
  pinnedBottomRows: TData[];
  /** Whether the last filtering applied the external filter. */
  readonly externalFilterOn: boolean;
  readonly api: GridApi<TData>;
  sortModel: SortModelItem[];
  filterModel: FilterModel;
  /** The `source` of the sort, filter and column events fired now (see withSource). */
  readonly changeSource: GridEventSource;
  /** Master rows whose detail panel is open. */
  readonly expandedRowIds: Set<string>;
  /** Set when `destroy()` starts. */
  destroyed: boolean;
  /** Set when `destroy()` has finished: from then on API calls other than reads are no-ops. */
  apiClosed: boolean;
  /** The `gridReady` payload once it is fired, for `api.on('gridReady')` added later. */
  readonly readyPayload: GridEventMap<TData>['gridReady'] | null;
  /**
   * A restored page of client-side rows (`initialState` or `applyState`), applied after the
   * rows are next filtered and sorted; changing the page or the filters drops it.
   */
  pendingPage: number | undefined;
  /** Warnings about invalid restored state given so far, so each is given once. */
  readonly stateWarnings: Set<string>;
  /** Built-in text, with the `localeText` overrides. */
  readonly t: Translate;

  // ---------------------------------------------------------------- Collaborators
  readonly columnController: ColumnController<TData>;
  readonly rowModel: RowModel<TData>;
  readonly selectionController: SelectionController<TData>;
  readonly undoRedoStack: UndoRedoStack;
  readonly edit: EditController<TData>;
  readonly renderer: DomRenderer<TData>;
  /** Whether pivot mode is in effect (the pivot module generates its columns). */
  readonly pivot: PivotState<TData>;
  readonly hierarchy: HierarchyController<TData>;
  readonly transactions: TransactionQueue<TData>;
  /** Find (the find module gives it), or null without it. */
  readonly find: FindPort | null;
  /** The modules' stages that run after each recompute (find's recount), in setup order. */
  readonly afterRecomputeStages: readonly AfterRecomputeStage[];
  /** The selected block of cells (the cell selection module gives it), or null without it. */
  readonly cellRange: CellRangePort | null;
  readonly plugins: PluginHostController<TData>;
  /** The server-side rows (the server-side module gives them), or null without them. */
  readonly serverSide: ServerSidePort | null;
  /** Loads more server rows near the end, or fires `rowsNearEnd` for client-side rows. */
  readonly rowsNearEnd: RowsNearEnd<TData>;
  readonly eventBus: EventBus<GridEventMap<TData>>;
  readonly clipboard: ClipboardController<TData>;
  readonly exporter: ExportController<TData>;
  /** The grid's modules: their core halves and the hooks those give. */
  readonly modules: ModuleRegistry<TData>;
  /**
   * The id of the absent module that owns option `key`, or undefined (see
   * missing-features.ts). The option checks warn when such an option is set.
   */
  readonly missingModule: (key: string) => string | undefined;
  /**
   * The id of the absent module that owns column definition key `key`, or undefined (see
   * missing-features.ts). The column checks warn when a column sets such a key.
   */
  readonly missingColumnModule: (key: string) => string | undefined;
  /**
   * The id of the absent module that owns value `value` of option `key`, or undefined (see
   * MODULE_OPTION_VALUES). The option checks warn when such a value is set.
   */
  readonly missingValueModule: (key: string, value: unknown) => string | undefined;

  // ---------------------------------------------------------------- Helpers
  /** Back to the first page, dropping a restored page that is still waiting for rows. */
  resetPage(): void;
  /**
   * The page size to keep when pagination is configured again: the current one, unless
   * `paginationPageSize` itself changed.
   */
  currentPageSize(pageSizeOptionChanged?: boolean): number;
  /** The column definitions in use: `columnDefs`, or the columns inferred from the data. */
  resolveColumnDefs(): ColumnDefItem<TData>[];
  /** The app's external filter while it says it is present, for the next filtering. */
  getExternalFilter(): ((node: RowNode<TData>) => boolean) | null;
  /** Pivot mode in effect: `pivotMode` on, client-side rows, no tree data. */
  isPivotActive(): boolean;
  applyAppearance(): void;
  /** Stops the `ColDef.refreshInterval` timers. */
  stopRefreshTimers(): void;
  /** Whether a column filter, the quick filter or the external filter is in effect. */
  hasActiveFilter(): boolean;
  /** Applies the app's external filter to the next filtering. */
  applyExternalFilter(): void;
  /**
   * Without `columnDefs`: picks columns again from the current data, and applies them when
   * the fields or their types changed. Returns whether the columns changed.
   */
  syncInferredColumns(): boolean;
  /** A restored page waits (see pendingPage) until the grid has rows. */
  hasPendingPageToApply(): boolean;
  /** Starts and stops the `ColDef.refreshInterval` timers the columns need now. */
  syncRefreshTimers(): void;
  /**
   * Re-applies selection flags to the current nodes and forgets expanded rows that no longer
   * exist. Returns true when selected rows were dropped because they left the data set.
   * `patchedRows`: after a transaction patched the rows in place, only the rows that can
   * change are synced.
   */
  syncSelectionAndExpansion(patchedRows?: PatchedRows<TData>): boolean;
  /** The row number column grows with the digits of the row count; true when it resized. */
  syncRowNumberWidth(): boolean;
  /**
   * Tree data / row grouping, after the expansion state changed: flattens the tree the last
   * recompute built again, or falls back to `recomputeDataOnly`.
   */
  recomputeExpansion(): void;
  /** Recomputes the rows and renders everything again. */
  recomputeAndRender(keepRows?: boolean): void;
  /** Recomputes the rows for a data change and patches the rendered cells. */
  recomputeDataOnly(
    cellChanges?: Map<string, CellChangePatch>,
    bodyMode?: RenderBodyMode,
    patchedRows?: PatchedRows<TData>,
  ): void;
  /** Fires a grid event to its option handler and the `api.on` listeners. */
  emit<K extends keyof GridEventMap<TData>>(event: K, payload: GridEventMap<TData>[K]): void;
  emitFilterChanged(): void;
  emitSelectionChanged(): void;
  emitModelUpdated(): void;
  emitSortChanged(): void;
  emitPaginationChanged(): void;
  emitStateChanged(): void;
  /**
   * Development only: warns about column ids in the sort model, the filter model and restored
   * column state that no column has.
   */
  validateModelColumnIds(
    source: string,
    stateColumns: readonly { colId: string }[] | undefined,
    sort?: boolean,
    filter?: boolean,
  ): void;
  emitThemeChanged(theme: GridThemeMode): void;
  emitLocaleTextChanged(): void;
  /** Runs `run` with `source` as the `source` of the sort, filter and column events it fires. */
  withSource<R>(source: GridEventSource, run: () => R): R;
  buildPinnedTopRenderRows(): PinnedRenderRow<TData>[];
  buildPinnedBottomRenderRows(): PinnedRenderRow<TData>[];
  /** `filterPanel`: the columns with a section, and the kind of control each gets. */
  filterPanelColumns(): FilterPanelColumn<TData>[];
  /** `filterPanel` checkboxes with their counts. */
  computeFacetValues(colIds: string[]): Record<string, FacetValue[]>;
  /** `api.getColumnInsights` and the column menu's summary. */
  computeColumnInsights(colId: string): ColumnInsights | null;
  /** Classes from `getRowClass` and `rowClassRules` for a body row. */
  resolveRowClasses(node: RowNode<TData>, rowIndex: number): string[];
  /** The rows the header checkbox selects (`selectAll` scope). */
  getSelectionScopeNodes(): RowNode<TData>[];
  /** The header checkbox state of the `selectAll` scope, from the kept counts. */
  headerCheckboxState(): HeaderCheckboxState;
  handleRowClick(node: RowNode<TData>, event: MouseEvent): void;
  handleToggleRowSelection(clicked: RowNode<TData>, shiftKey: boolean): void;
  handleToggleHeaderCheckbox(): void;
  /** `getRowHref` of a row, if its URL is safe. */
  rowHref(node: RowNode<TData>): string | undefined;
  /** The column whose cells show the row link. */
  rowLinkColumnId(): string | undefined;
  openInNewTab(href: string): void;
}
