import { type GridFocusPosition, KeyboardNavigationController } from '../a11y/keyboard-nav.js';
import type {
  BuiltInAggFunc,
  CellEditorType,
  CellRangeSummary,
  ColumnFilterModel,
  ColumnInsights,
  ComponentMountAdapter,
  ContextMenuItemDef,
  DetailCellRenderer,
  FilterModel,
  GlobalSearchConfig,
  GridApi,
  GridDensity,
  GridLayout,
  GridPluginToolbarItem,
  GridThemeMode,
  PaginationState,
  PinnedDirection,
  ResolvedColDef,
  RowNode,
  RowSelectionConfig,
  ScrollAlign,
  SortModelItem,
  TreeToggleLabelParams,
  VirtualizationConfig,
} from '../api/types.js';

export { dependsOnRowData } from './body-cells.js';
export { fillTarget } from './fill-handle-view.js';
export type { FindRenderState } from './find-view.js';
export type { PinnedRenderRow } from './pinned-rows-view.js';
export type { CellChangePatch, CellFlashDirection, RenderBodyMode } from './render-types.js';
export { ALL_ROWS_CHANGED } from './render-types.js';

import type { ColumnZones, HeaderGroupRowZones } from '../columns/column-controller.js';
import type { RendererModulePort } from '../core/grid-module.js';
import type { ResolvedCellEditor } from '../editing/cell-editors.js';
import type { LocaleTextKey, LocaleTextParams, Translate } from '../i18n/locale-text.js';
import type { HeaderCheckboxState } from '../selection/selection-controller.js';
import { BodyCells } from './body-cells.js';
import { BodyLoadingStates } from './body-loading.js';
import { BodyView, type PooledRowEntry } from './body-view.js';
import { CardLayout } from './card-layout.js';
import { CellEditorController } from './cell-editor.js';
import { CellRangeView } from './cell-range-view.js';
import { CheckboxCells } from './checkbox-cells.js';
import { ColumnDragController } from './column-drag.js';
import { ColumnMenus } from './column-menus.js';
import { ColumnWindowController } from './column-window.js';
import { ContextMenuView, createContextMenuEl } from './context-menu-view.js';
import { ExportControls } from './export-controls.js';
import { type CellBounds, FillHandleView } from './fill-handle-view.js';
import type { FacetKind } from './filter-panel.js';
import { FilterPanelHost } from './filter-panel-host.js';
import { FilterPopover } from './filter-popover.js';
import { type FindRenderState, FindView } from './find-view.js';
import { FloatingFilterRow } from './floating-filter-row.js';
import { GroupBarView } from './group-bar-view.js';
import { HeaderView, setHeaderCellWidth } from './header-view.js';
import { buildKeyHandlers, KeyboardController } from './keyboard-controller.js';
import { MasterDetailView } from './master-detail-view.js';
import { PaginationView } from './pagination-view.js';
import { type PinnedRenderRow, PinnedRowsView } from './pinned-rows-view.js';
import { PopoverHost } from './popover-host.js';
import type { CellChangePatch, RenderBodyMode } from './render-types.js';
import { createRendererContext, type RendererContext } from './renderer-context.js';
import { RowAnimator } from './row-animator.js';
import { RowDragController } from './row-drag.js';
import { RowHeights } from './row-heights.js';
import { ToolbarView } from './toolbar-view.js';
import { TreeRowDecorator } from './tree-rows.js';
import { Viewport } from './viewport.js';

/** What an export from the toolbar or context menu wrote: shown and announced afterwards. */
export interface ExportOutcome {
  rowCount: number;
  fileName: string;
}

export interface RendererCallbacks<TData> {
  getApi: () => GridApi<TData>;
  /** Built-in text, with the grid's `localeText` overrides. */
  translate: Translate;
  getColumnsByZone: () => ColumnZones<TData>;
  getHeaderGroupRows: () => HeaderGroupRowZones[];
  getDisplayedColumnsFlat: () => ResolvedColDef<TData, unknown>[];
  getAllColumns: () => ResolvedColDef<TData, unknown>[];
  hasAutoHeightColumns: () => boolean;
  getDisplayedRows: () => RowNode<TData>[];
  getPinnedTopRows: () => PinnedRenderRow<TData>[];
  getPinnedBottomRows: () => PinnedRenderRow<TData>[];
  getFilteredRowCount: () => number;
  getVisibleRowCount: () => number;
  getTotalRowCount: () => number;
  /** Tree data or row grouping is active (rows form a hierarchy). */
  isTreeDataEnabled: () => boolean;
  /** Row grouping (not tree data) is active. */
  isRowGroupingActive: () => boolean;
  /** Row grouping can apply (client-side row model, no tree data). */
  canRowGroup: () => boolean;
  /** Configured group columns, outermost first. */
  getRowGroupColumnIds: () => string[];
  /** True when a column is hidden only because the rows are grouped by it. */
  isColumnGroupHidden: (colId: string) => boolean;
  onSetRowGroupColumns: (colIds: string[]) => void;
  isPivotMode: () => boolean;
  getPivotColumnIds: () => string[];
  onSetPivotColumns: (colIds: string[]) => void;
  onSetPivotMode: (pivotMode: boolean) => void;
  /** Which parts of the group bar show (`rowGroupPanelShow`, `pivotPanelShow`), or null. */
  getGroupBar: () => { rows: boolean; pivot: boolean } | null;
  onSetColumnAggFunc: (colId: string, aggFunc: BuiltInAggFunc | null) => void;
  getTreeColumnId: () => string | null;
  getTreeShowChildCount: () => boolean;
  getTreeIndentPx: () => number;
  isSingleClickEdit: (col: ResolvedColDef<TData, unknown>) => boolean;
  getTreeToggleLabel: () => ((params: TreeToggleLabelParams<TData>) => string) | undefined;
  onToggleTreeNodeExpanded: (rowId: string) => void;
  /** Where the expand/collapse-all control shows, or `null` when it is off. */
  getTreeExpandAllControl: () => { header: boolean; toolbar: boolean } | null;
  getTreeExpandAllState: () => { expandable: boolean; allExpanded: boolean };
  onExpandAllTreeNodes: () => void;
  onCollapseAllTreeNodes: () => void;
  isCellSelectionEnabled: () => boolean;
  /**
   * Before rendering: lets the grid bring derived state up to date with changes that render
   * without a recompute (columns hidden, moved or pinned; rows loaded).
   */
  beforeRender: () => void;
  /** The fill handle's directions (`cellSelection.handle`), or null without one. */
  getFillHandleDirection: () => 'x' | 'y' | 'xy' | null;
  /** The fill handle was dropped: fill (or clear) from `source` to `target`. */
  onFillRange: (source: CellBounds, target: CellBounds, alt: boolean) => void;
  /** The find text (`findSearchValue` or the find box). */
  getFindSearchValue: () => string;
  /** The toolbar find box (`find`), or null. */
  getFindBarConfig: () => { placeholder?: string } | null;
  onFindInput: (text: string) => void;
  onFindNext: () => void;
  onFindPrevious: () => void;
  /** Whether a displayed column has `colSpan`. */
  hasColSpanColumns: () => boolean;
  /** Whether clicking a row number selects the row's cells (`rowNumbers`). */
  isRowNumberCellSelection: () => boolean;
  /** The selected cell block as inclusive display indices, with its fixed corner. */
  getCellRangeBounds: () => {
    top: number;
    bottom: number;
    left: number;
    right: number;
    anchor: GridFocusPosition;
  } | null;
  onSetCellRange: (anchor: GridFocusPosition, focus: GridFocusPosition) => void;
  /** Clears the cell block; returns whether there was one. */
  onClearCellRange: () => boolean;
  onPasteCells: (text: string, focused: GridFocusPosition | null) => void;
  onSetTreeNodeExpanded: (rowId: string, expanded: boolean) => void;
  getSortModel: () => SortModelItem[];
  getFilterModel: () => FilterModel;
  getQuickFilterText: () => string;
  /** The grid's `locale`, for numbers in the floating number filter and filter summaries. */
  getLocale: () => string | undefined;
  getGlobalSearchConfig: () => Required<GlobalSearchConfig> | null;
  getColumnChooserEnabled: () => boolean;
  getCsvExportEnabled: () => boolean;
  getExcelExportEnabled: () => boolean;
  getVirtualizationConfig: () => Required<VirtualizationConfig>;
  /** `getRowHeight` of this row in px, or undefined for the default row height. */
  getRowHeight: (node: RowNode<TData>) => number | undefined;
  hasRowHeightCallback: () => boolean;
  /** `getRowHref` of a row, or undefined for no link. */
  getRowHref: (node: RowNode<TData>) => string | undefined;
  /** The column whose cells show the row link (undefined without `getRowHref`). */
  getRowLinkColumnId: () => string | undefined;
  onOpenRowInNewTab: (node: RowNode<TData>) => void;
  getRowHeightPx: () => number;
  getDetailRowHeight: () => number | undefined;
  getDetailCellRenderer: () => DetailCellRenderer<TData> | undefined;
  isExpandOnRowClick: () => boolean;
  isRowMaster: (node: RowNode<TData>) => boolean;
  isRowExpanded: (rowId: string) => boolean;
  hasExpandedRows: () => boolean;
  onToggleRowExpanded: (rowId: string) => void;
  getSelectionConfig: () => RowSelectionConfig<TData> | null;
  getHeaderCheckboxState: () => HeaderCheckboxState;
  getPaginationState: () => PaginationState;
  getPageSizeSelector: () => number[] | false;
  getDistinctValues: (colId: string) => readonly string[];
  /** The text a group row's key shows (translated `(Blank)` and boolean keys). */
  getGroupKeyLabel: (node: RowNode<TData>) => string;
  getMountAdapter: () => ComponentMountAdapter | undefined;
  getLoading: () => boolean;
  getErrorMessage: () => string | null;
  getNoRowsMessage: () => string;
  getNoMatchingRowsMessage: () => string;
  isCellEditable: (node: RowNode<TData>, colDef: ResolvedColDef<TData, unknown>) => boolean;
  onQuickFilterInput: (text: string) => void;
  onToggleSort: (colId: string, multiSort: boolean) => void;
  onColumnFilterChange: (colId: string, model: ColumnFilterModel | null) => void;
  onClearAllFilters: () => void;
  /** Downloads the grid as CSV; returns what was written, for the confirmation. */
  onExportCsv: () => ExportOutcome | null;
  /**
   * Starts the Excel download; settles once the workbook is built and handed to the browser,
   * and rejects (after logging) when it cannot be built.
   */
  onExportExcel: () => Promise<ExportOutcome | null>;
  /** Whether that export's config has `onlySelected`, so its menu item names the selection. */
  isExportOnlySelected: (kind: 'csv' | 'excel') => boolean;
  onResetState: () => void;
  onRetryServerSide: () => void;
  /**
   * `textEditorType` is set when `value` is text from a built-in editor that still needs
   * parsing; other values are committed as they are.
   */
  onCommitCellEdit: (
    rowId: string,
    colId: string,
    value: unknown,
    textEditorType?: CellEditorType,
  ) => { ok: true } | { ok: false; error: string };
  resolveCellEditor: (
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
  ) => ResolvedCellEditor;
  onCopy: (rowIndex: number, colIndex: number) => void;
  onUndo: () => boolean;
  onRedo: () => boolean;
  onRowClick: (node: RowNode<TData>, event: MouseEvent) => void;
  onCellClick: (
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    value: unknown,
    event: MouseEvent,
  ) => void;
  onToggleRowSelection: (node: RowNode<TData>, shiftKey: boolean) => void;
  onToggleHeaderCheckbox: () => void;
  onResizeColumn: (colId: string, width: number, finished: boolean) => void;
  onAutoSizeColumn: (colId: string) => void;
  onMoveColumn: (colId: string, toIndex: number, pinned: PinnedDirection | undefined) => void;
  /** Where a move would put the column, without moving it (`null`: it cannot move). */
  previewColumnMove: (
    colId: string,
    toIndex: number,
    pinned: PinnedDirection | undefined,
  ) => { order: string[]; pinned: PinnedDirection } | null;
  /** True while pinned columns are shown in the center zone because the grid is too narrow. */
  isPinningCollapsed: () => boolean;
  onPinColumn: (colId: string, pinned: PinnedDirection) => void;
  onSetColumnVisible: (colId: string, visible: boolean) => void;
  onSizeColumnsToFit: () => void;
  onGoToPage: (page: number) => void;
  onSetPageSize: (size: number) => void;
  onViewportResize: (width: number) => void;
  /** Index of the last row the user can see (in displayed rows), after a scroll or render. */
  onVisibleRowsEnd: (lastVisibleRowIndex: number, rowCount: number) => void;
  /** Whether anything listens to `onVisibleRowsEnd` (skips the check when not). */
  wantsVisibleRowsEnd: () => boolean;
  /**
   * `layout`, `cardLayout` and `galleryLayout`, resolved. `breakpoint` is null without
   * `cardLayout`; `hierarchical` (tree data, grouping) keeps the table.
   */
  getViewLayout: () => {
    mode: GridLayout;
    breakpoint: number | null;
    fields: number;
    galleryFields: number;
    minCardWidth: number;
    imageHeight: number;
    hierarchical: boolean;
  };
  /** Card layout turned on or off (the grid's width crossed the breakpoint). */
  onCardLayoutChange: (on: boolean) => void;
  /** `filterPanel`, resolved; null when off. */
  getFilterPanelConfig: () => { position: 'left' | 'right'; open: boolean } | null;
  /** Columns with a section in the filter panel, and how they filter. */
  getFilterPanelColumns: () => Array<{ col: ResolvedColDef<TData, unknown>; kind: FacetKind }>;
  /** Checkbox values with counts (see `FilterPanelDeps.getFacetValues`). */
  getFacetValues: (
    colIds: string[],
  ) => Record<string, Array<{ key: string; count: number | null }>>;
  /** `layoutToggle`: the layouts offered in the toolbar, or null for no toggle. */
  getLayoutToggle: () => GridLayout[] | null;
  getLayout: () => GridLayout;
  onSetLayout: (layout: GridLayout) => void;
  onSetSortModel: (model: SortModelItem[]) => void;
  /** `rowDrag`: why rows can't be dragged now (sorted, filtered…), or null when they can. */
  getRowDragBlockedReason: () => string | null;
  /** `rowDrag`: a row was dropped at another displayed index. */
  onRowDragEnd: (rowId: string, fromIndex: number, toIndex: number) => void;
  /** `animateRows`: rows slide to their new place on sort, filter and data changes. */
  isAnimateRows: () => boolean;
  /** Cursor datasource: try loading the next page again after it failed. */
  onRetryLoadMore: () => void;
  /** `loadingSkeleton`: placeholder rows instead of the "Loading…" text. */
  isLoadingSkeleton: () => boolean;
  /** Totals of the selected block of cells, or null for no summary bar. */
  getCellRangeSummary: () => CellRangeSummary | null;
  /**
   * `cellSelection` with `cellSelectionSummary` on: the status strip below the rows is
   * reserved for the summary, even while no block is selected.
   */
  isCellRangeSummaryEnabled: () => boolean;
  /** Summary for the top of the column menu, or null to leave it out. */
  getColumnInsights: (colId: string) => ColumnInsights | null;
  /** Classes from `getRowClass` and `rowClassRules` for a body row. */
  getRowClasses: (node: RowNode<TData>, rowIndex: number) => string[];
  /** `truncatedTextTooltip`: full text on hover for text cut off with an ellipsis. */
  isTruncatedTextTooltipEnabled: () => boolean;
  /**
   * Items of the context menu for a body cell, or `null` for the browser's own menu (no
   * `contextMenu`, or `getContextMenuItems` returned nothing).
   */
  getContextMenuItems: (
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
  ) => ContextMenuItemDef<TData>[] | null;
  /** `cellContextMenu` event, before the grid's menu opens. */
  onCellContextMenu: (
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
    event: MouseEvent | KeyboardEvent,
  ) => void;
  /** Context menu "Copy" / "Copy with headers" for the cell it was opened on. */
  onContextMenuCopy: (rowIndex: number, colIndex: number, withHeaders: boolean) => void;
  /** Toolbar buttons contributed by active plugins. */
  getPluginToolbarItems: () => GridPluginToolbarItem[];
}

let popoverIdCounter = 0;

/** Grids at most this wide (px) get the compact `.st-narrow` toolbar and pagination layout. */
const NARROW_GRID_WIDTH = 600;

export class DomRenderer<TData = Record<string, unknown>> {
  private readonly host: HTMLElement;
  private readonly callbacks: RendererCallbacks<TData>;
  private readonly keyboardNav = new KeyboardNavigationController();

  private rootEl!: HTMLDivElement;
  private liveRegionEl!: HTMLDivElement;
  /** What the views share (see RendererContext); built right after the shell. */
  private ctx!: RendererContext<TData>;
  /** The toolbar. Created with the shell, then handed to toolbarView, which owns it. */
  private toolbarEl!: HTMLDivElement;
  /** The search box, result count and toolbar buttons, in `toolbarEl`. */
  private toolbarView!: ToolbarView<TData>;
  /**
   * rowGroupPanelShow / pivotPanelShow: the Rows, Columns and Values chips. Created with the
   * shell, then handed to groupBarView, which owns it.
   */
  private groupBarEl!: HTMLDivElement;
  private groupBarView!: GroupBarView<TData>;
  /** The column chooser and the column menus; they open in the shared popover. */
  private columnMenus!: ColumnMenus<TData>;
  /** The filter of a column; it opens in the shared popover. */
  private filterPopover!: FilterPopover<TData>;
  /** The floating filter row, in the floating* elements created with the shell. */
  private floatingFilterRow!: FloatingFilterRow<TData>;
  /** The cell editor: the edit in progress, its suspend and resume. */
  private cellEditor!: CellEditorController<TData>;
  /** Editable boolean cells: the always-visible checkbox that toggles in place. */
  private checkboxCells!: CheckboxCells<TData>;
  /** `cellSelection`: mouse selection of cell blocks, paste, the block and its summary. */
  private cellRange!: CellRangeView<TData>;
  /** The fill handle on the selected block (`cellSelection.handle`). */
  private fillHandle!: FillHandleView<TData>;
  /** `ColDef.rowDrag`: the row grips, their pointer drag and Alt+Arrow moves. */
  private rowDrag!: RowDragController<TData>;
  /** `ColDef.movable`: dragging a header cell to move its column. */
  private columnDrag!: ColumnDragController<TData>;
  /** The header cells, the header group rows, the header's tab stop, focus and keys. */
  private headerView!: HeaderView<TData>;
  /** The pinned top and bottom rows and their counts for aria-rowindex / rowcount. */
  private pinnedRows!: PinnedRowsView<TData>;

  private surfaceEl!: HTMLDivElement;
  private loadingBarEl!: HTMLDivElement;
  private headerGroupsRootEl!: HTMLDivElement;
  private headerRootEl!: HTMLDivElement;
  private headerLeftEl!: HTMLDivElement;
  private headerCenterEl!: HTMLDivElement;
  private headerCenterInnerEl!: HTMLDivElement;
  private headerRightEl!: HTMLDivElement;

  private floatingRootEl!: HTMLDivElement;
  private floatingLeftEl!: HTMLDivElement;
  private floatingCenterEl!: HTMLDivElement;
  private floatingCenterInnerEl!: HTMLDivElement;
  private floatingRightEl!: HTMLDivElement;

  private pinnedTopRootEl!: HTMLDivElement;
  private pinnedBottomRootEl!: HTMLDivElement;

  private bodyViewportEl!: HTMLDivElement;
  private bodyLeftEl!: HTMLDivElement;
  private bodyCenterEl!: HTMLDivElement;
  private bodyCenterInnerEl!: HTMLDivElement;
  private bodyRightEl!: HTMLDivElement;

  private overlayEl!: HTMLDivElement;
  private hScrollEl!: HTMLDivElement;
  private hScrollLeftSpacerEl!: HTMLDivElement;
  private hScrollViewportEl!: HTMLDivElement;
  private hScrollInnerEl!: HTMLDivElement;
  private hScrollRightSpacerEl!: HTMLDivElement;
  private paginationEl!: HTMLDivElement;
  /** The shared popover of the column menu, the filter, the column chooser and the agg menu. */
  private popoverHost!: PopoverHost;

  private resizeObserver: ResizeObserver | null = null;
  /** The body cells: building, patching, `colSpan` and the components mounted in them. */
  private bodyCells!: BodyCells<TData>;
  /** The body rows: the row pool, rendering and patching them, their selection visuals. */
  private body!: BodyView<TData>;
  private suppressRowClick = false;
  /** Column virtualization of the center zone and the horizontal scroll sync. */
  private columnWindow!: ColumnWindowController<TData, PooledRowEntry<TData>>;
  /** The row height, `getRowHeight`, measured auto heights and the height index. */
  private rowHeights!: RowHeights<TData>;
  /** `masterDetail`: the detail panels under expanded master rows. */
  private masterDetail!: MasterDetailView<TData>;
  /** Vertical and page scrolling, the stretch, the sticky inset and the virtual row window. */
  private viewport!: Viewport<TData>;
  private headerStackEl!: HTMLDivElement;
  /** The pagination footer inside `paginationEl`; built right after the shell. */
  private paginationView!: PaginationView;
  private destroyed = false;
  /**
   * Aborted by destroy(): every listener the grid adds to the window or the document passes
   * its signal, so none outlives the grid (gesture listeners included).
   */
  private readonly lifetime = new AbortController();
  /**
   * Cancel hooks of the pointer gestures in progress (column resize, column drag, row drag).
   * destroy() runs them: they stop the gesture's frame loop and timers and fire no callback.
   */
  private readonly activeGestures = new Set<() => void>();
  private readonly anchorName: string;
  /**
   * The context menu (`contextMenu`): its own element, as it opens at the pointer. Created
   * with the shell, then handed to contextMenuView, which owns it.
   */
  private contextMenuEl!: HTMLDivElement;
  private contextMenuView!: ContextMenuView<TData>;
  /**
   * Strip below the rows (above the pagination footer) that holds the selection summary, so
   * it never covers a cell. Shown while `isCellRangeSummaryEnabled`, empty or not, so the
   * body does not change height when a block is selected.
   */
  private statusStripEl!: HTMLDivElement;
  /** Tree rows: their classes and aria, the tree cell's toggle, and the header's expand-all. */
  private treeRows!: TreeRowDecorator<TData>;
  /** `cardLayout` / `layout`: cards, the gallery, the card sort bar and the layout toggle. */
  private card!: CardLayout<TData>;
  /** `find`: the toolbar find box and the match highlights. */
  private findView: FindView<TData> | null = null;
  /** `csvExport` / `excelExport`: the toolbar's export buttons and status. */
  private exportControls!: ExportControls<TData>;
  /** Holds the filter panel and the surface side by side. */
  private mainEl!: HTMLDivElement;
  /** `filterPanel`: the filter panel as a sidebar or a drawer, and its toolbar button. */
  private filterPanelHost!: FilterPanelHost<TData>;
  /** `animateRows`: slides moved rows to their new place after a render. */
  private rowAnimator!: RowAnimator;
  /** The skeleton rows, the empty-body overlays and the cursor datasource's load-more bars. */
  private bodyLoading!: BodyLoadingStates<TData>;
  /** The keydown chain, focus moves between cells, the tab stops and the active-cell mark. */
  private keyboard!: KeyboardController<TData>;

  /** The grid's modules: their renderer halves and the hooks those give. */
  private readonly modules: RendererModulePort<TData>;

  constructor(
    host: HTMLElement,
    callbacks: RendererCallbacks<TData>,
    modules: RendererModulePort<TData>,
  ) {
    this.host = host;
    this.callbacks = callbacks;
    this.modules = modules;
    // Unique per grid instance, so popovers of two grids never anchor to each other
    this.anchorName = `--st-anchor-${++popoverIdCounter}`;
    this.buildShell();
    this.ctx = createRendererContext<TData>({
      host: this.host,
      rootEl: this.rootEl,
      liveRegionEl: this.liveRegionEl,
      callbacks: this.callbacks,
      lifetime: this.lifetime,
      activeGestures: this.activeGestures,
      isDestroyed: () => this.destroyed,
      anchorName: this.anchorName,
      setNavPosition: (pos) => this.keyboardNav.setPosition(pos),
    });
    // The modules' renderer halves, before the views that run their hooks
    this.modules.setupRenderer(this.ctx);
    // First: the views built next take its row pool
    this.body = new BodyView<TData>(this.ctx, {
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      getTotalRowCount: () => this.callbacks.getTotalRowCount(),
      getLoading: () => this.callbacks.getLoading(),
      getErrorMessage: () => this.callbacks.getErrorMessage(),
      getPaginationState: () => this.callbacks.getPaginationState(),
      isLoadingSkeleton: () => this.callbacks.isLoadingSkeleton(),
      hasAutoHeightColumns: () => this.callbacks.hasAutoHeightColumns(),
      hasRowHeightCallback: () => this.callbacks.hasRowHeightCallback(),
      getRowDragBlockedReason: () => this.callbacks.getRowDragBlockedReason(),
      getRowClasses: (node, rowIndex) => this.callbacks.getRowClasses(node, rowIndex),
      getSelectionConfig: () => this.callbacks.getSelectionConfig(),
      getRowHref: (node) => this.callbacks.getRowHref(node),
      onRowClick: (node, event) => this.callbacks.onRowClick(node, event),
      onOpenRowInNewTab: (node) => this.callbacks.onOpenRowInNewTab(node),
      beforeRender: () => this.callbacks.beforeRender(),
      bodyViewportEl: this.bodyViewportEl,
      bodyLeftEl: this.bodyLeftEl,
      bodyCenterEl: this.bodyCenterEl,
      bodyCenterInnerEl: this.bodyCenterInnerEl,
      bodyRightEl: this.bodyRightEl,
      overlayEl: this.overlayEl,
      loadingBarEl: this.loadingBarEl,
      viewport: () => this.viewport,
      columnWindow: () => this.columnWindow,
      heights: () => this.rowHeights,
      cells: () => this.bodyCells,
      loading: () => this.bodyLoading,
      detail: () => this.masterDetail,
      rowDrag: () => this.rowDrag,
      animator: () => this.rowAnimator,
      editor: () => this.cellEditor,
      card: () => this.card,
      treeRows: () => this.treeRows,
      keyboard: () => this.keyboard,
      findView: () => this.findView,
      syncCellRange: () => this.syncCellRange(),
      updateAriaRowCount: () => this.updateAriaRowCount(),
      headerAriaRowCount: () => this.headerAriaRowCount(),
      pinnedTopRowCount: () => this.pinnedRows.topRowCount,
      renderPinnedRows: () => this.renderPinnedRows(),
    });
    this.bodyLoading = new BodyLoadingStates<TData>(this.ctx, {
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getErrorMessage: () => this.callbacks.getErrorMessage(),
      getNoRowsMessage: () => this.callbacks.getNoRowsMessage(),
      getNoMatchingRowsMessage: () => this.callbacks.getNoMatchingRowsMessage(),
      onRetryLoadMore: () => this.callbacks.onRetryLoadMore(),
      onRetryServerSide: () => this.callbacks.onRetryServerSide(),
      onClearAllFilters: () => this.callbacks.onClearAllFilters(),
      surfaceEl: this.surfaceEl,
      bodyViewportEl: this.bodyViewportEl,
      overlayEl: this.overlayEl,
      loadingBarEl: this.loadingBarEl,
      bodyLeftEl: this.bodyLeftEl,
      bodyCenterInnerEl: this.bodyCenterInnerEl,
      bodyRightEl: this.bodyRightEl,
      rowHeightPx: () => this.rowHeights.rowHeightPx,
      isCardMode: () => this.card.active,
      galleryCols: () => this.card.galleryCols,
      renderBody: () => this.renderBody(),
    });
    this.treeRows = new TreeRowDecorator<TData>(this.ctx, {
      isTreeDataEnabled: () => this.callbacks.isTreeDataEnabled(),
      isPivotMode: () => this.callbacks.isPivotMode(),
      getTreeColumnId: () => this.callbacks.getTreeColumnId(),
      getTreeIndentPx: () => this.callbacks.getTreeIndentPx(),
      getTreeShowChildCount: () => this.callbacks.getTreeShowChildCount(),
      getGroupKeyLabel: (node) => this.callbacks.getGroupKeyLabel(node),
      getTreeToggleLabel: () => this.callbacks.getTreeToggleLabel(),
      getTreeExpandAllState: () => this.callbacks.getTreeExpandAllState(),
      onExpandAllTreeNodes: () => this.callbacks.onExpandAllTreeNodes(),
      onCollapseAllTreeNodes: () => this.callbacks.onCollapseAllTreeNodes(),
      onToggleTreeNodeExpanded: (rowId) => this.callbacks.onToggleTreeNodeExpanded(rowId),
      getAllColumns: () => this.callbacks.getAllColumns(),
      getApi: () => this.callbacks.getApi(),
      headerRootEl: this.headerRootEl,
    });
    this.masterDetail = new MasterDetailView<TData>(this.ctx, {
      getDetailRowHeight: () => this.callbacks.getDetailRowHeight(),
      getDetailCellRenderer: () => this.callbacks.getDetailCellRenderer(),
      isRowMaster: (node) => this.callbacks.isRowMaster(node),
      isRowExpanded: (rowId) => this.callbacks.isRowExpanded(rowId),
      onToggleRowExpanded: (rowId) => this.callbacks.onToggleRowExpanded(rowId),
      getMountAdapter: () => this.callbacks.getMountAdapter(),
      getAllColumns: () => this.callbacks.getAllColumns(),
      getApi: () => this.callbacks.getApi(),
      bodyViewportEl: this.bodyViewportEl,
      rowPool: this.body.rowPool,
      heights: {
        syncMeasuredHeightsToIndex: () => this.rowHeights.syncMeasuredHeightsToIndex(),
      },
    });
    this.bodyCells = new BodyCells<TData>(this.ctx, {
      getApi: () => this.callbacks.getApi(),
      getMountAdapter: () => this.callbacks.getMountAdapter(),
      getRowLinkColumnId: () => this.callbacks.getRowLinkColumnId(),
      getRowHref: (node) => this.callbacks.getRowHref(node),
      isCellEditable: (node, col) => this.callbacks.isCellEditable(node, col),
      isSingleClickEdit: (col) => this.callbacks.isSingleClickEdit(col),
      isTruncatedTextTooltipEnabled: () => this.callbacks.isTruncatedTextTooltipEnabled(),
      getTreeColumnId: () => this.callbacks.getTreeColumnId(),
      isTreeDataEnabled: () => this.callbacks.isTreeDataEnabled(),
      isRowGroupingActive: () => this.callbacks.isRowGroupingActive(),
      getGroupKeyLabel: (node) => this.callbacks.getGroupKeyLabel(node),
      getTreeIndentPx: () => this.callbacks.getTreeIndentPx(),
      getTreeShowChildCount: () => this.callbacks.getTreeShowChildCount(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      hasColSpanColumns: () => this.callbacks.hasColSpanColumns(),
      getPaginationState: () => this.callbacks.getPaginationState(),
      onToggleRowSelection: (node, shiftKey) => this.callbacks.onToggleRowSelection(node, shiftKey),
      isRowMaster: (node) => this.callbacks.isRowMaster(node),
      isRowExpanded: (rowId) => this.callbacks.isRowExpanded(rowId),
      onToggleRowExpanded: (rowId) => this.callbacks.onToggleRowExpanded(rowId),
      onCellClick: (node, col, value, event) => this.callbacks.onCellClick(node, col, value, event),
      treeRows: this.treeRows,
      masterDetail: this.masterDetail,
      rowPool: this.body.rowPool,
      findView: () => this.findView,
      fillHandle: () => this.fillHandle,
      editor: () => this.cellEditor,
      checkboxCells: () => this.checkboxCells,
      card: () => this.card,
      rowDrag: () => this.rowDrag,
    });
    this.rowHeights = new RowHeights<TData>(this.ctx, {
      getRowHeight: (node) => this.callbacks.getRowHeight(node),
      getRowHeightPx: () => this.callbacks.getRowHeightPx(),
      hasAutoHeightColumns: () => this.callbacks.hasAutoHeightColumns(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      isCardMode: () => this.card.active,
      cardRowHeightPx: () => this.card.rowHeightPx(),
      rowPool: this.body.rowPool,
      renderedRowIds: () => this.body.renderedIds,
      renderedVirtualRange: () => this.viewport.renderedRange,
      viewport: {
        getBodyScrollTop: () => this.viewport.getBodyScrollTop(),
        getBodyViewportHeight: () => this.viewport.getBodyViewportHeight(),
        setBodyScrollTop: (contentTop, scrollTop) =>
          this.viewport.setBodyScrollTop(contentTop, scrollTop),
        currentStretch: (virtualized) => this.viewport.currentStretch(virtualized),
        isStretched: () => this.viewport.isStretched(),
        setStretch: (stretch) => this.viewport.setStretch(stretch),
        setZoneVirtualPadding: (padTop, padBottom) =>
          this.body.setZoneVirtualPadding(padTop, padBottom),
        isPageScroll: () => this.viewport.isPageScroll(),
        hasPendingScrollTop: () => this.viewport.pendingScrollTop !== null,
      },
      detail: () => this.masterDetail,
    });
    this.viewport = new Viewport<TData>(this.ctx, {
      getVirtualizationConfig: () => this.callbacks.getVirtualizationConfig(),
      onVisibleRowsEnd: (lastVisibleRowIndex, rowCount) =>
        this.callbacks.onVisibleRowsEnd(lastVisibleRowIndex, rowCount),
      wantsVisibleRowsEnd: () => this.callbacks.wantsVisibleRowsEnd(),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getLoading: () => this.callbacks.getLoading(),
      bodyViewportEl: this.bodyViewportEl,
      headerStackEl: this.headerStackEl,
      heights: this.rowHeights,
      rowPool: this.body.rowPool,
      galleryColumns: () => (this.card.variant === 'gallery' ? this.card.galleryCols : 1),
      renderBody: (mode) => this.renderBody(undefined, mode),
      setZoneVirtualPadding: (padTop, padBottom) =>
        this.body.setZoneVirtualPadding(padTop, padBottom),
      syncDetailOffsets: () => this.masterDetail.syncOffsets(),
      closeContextMenu: () => this.contextMenuView.close(false),
      getScrollLeft: () => this.bodyCenterEl.scrollLeft,
      setScrollLeft: (left) => {
        this.bodyCenterEl.scrollLeft = left;
        this.columnWindow.syncHorizontalScroll(this.bodyCenterEl.scrollLeft, 'layout');
      },
    });
    this.columnWindow = new ColumnWindowController<TData, PooledRowEntry<TData>>(this.ctx, {
      getVirtualizationConfig: () => this.callbacks.getVirtualizationConfig(),
      hasAutoHeightColumns: () => this.callbacks.hasAutoHeightColumns(),
      hasColSpanColumns: () => this.callbacks.hasColSpanColumns(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      getTreeColumnId: () => this.callbacks.getTreeColumnId(),
      headerGroupsRootEl: this.headerGroupsRootEl,
      headerCenterEl: this.headerCenterEl,
      floatingCenterEl: this.floatingCenterEl,
      pinnedTopRootEl: this.pinnedTopRootEl,
      pinnedBottomRootEl: this.pinnedBottomRootEl,
      bodyViewportEl: this.bodyViewportEl,
      bodyLeftEl: this.bodyLeftEl,
      bodyCenterEl: this.bodyCenterEl,
      bodyCenterInnerEl: this.bodyCenterInnerEl,
      bodyRightEl: this.bodyRightEl,
      hScrollEl: this.hScrollEl,
      hScrollLeftSpacerEl: this.hScrollLeftSpacerEl,
      hScrollViewportEl: this.hScrollViewportEl,
      hScrollInnerEl: this.hScrollInnerEl,
      hScrollRightSpacerEl: this.hScrollRightSpacerEl,
      rowPool: this.body.rowPool,
      mountedHandleMap: this.bodyCells.mountedHandleMap,
      isCardMode: () => this.card.active,
      currentEdit: () => this.cellEditor.current,
      setScrollPosition: (position) => this.setScrollPosition(position),
      createBodyCell: (entry, col, flatColIndex) =>
        this.bodyCells.createBodyCell(entry, col, flatColIndex),
      reconcileZoneChildren: (container, desired) =>
        this.body.reconcileZoneChildren(container, desired),
      linkZoneRowsForAria: (zoneRows) => this.body.linkZoneRowsForAria(zoneRows),
      syncUserRowClasses: (entry) => this.body.syncUserRowClasses(entry),
      syncTreeRowState: (entry) => this.treeRows.syncRowState(entry),
      afterWindowChange: [
        () => this.syncCellRange(),
        () => this.keyboard.syncActiveCell(document.activeElement),
        () => {
          if (this.findView?.state) this.findView.syncFindHighlights();
        },
      ],
    });
    this.card = new CardLayout<TData>(this.ctx, {
      getViewLayout: () => this.callbacks.getViewLayout(),
      onCardLayoutChange: (on) => this.callbacks.onCardLayoutChange(on),
      getSortModel: () => this.callbacks.getSortModel(),
      onSetSortModel: (model) => this.callbacks.onSetSortModel(model),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getLayout: () => this.callbacks.getLayout(),
      onSetLayout: (layout) => this.callbacks.onSetLayout(layout),
      surfaceEl: this.surfaceEl,
      bodyViewportEl: this.bodyViewportEl,
      heightIndex: this.rowHeights.index,
      getBodyScrollTop: () => this.viewport.getBodyScrollTop(),
      onLayoutSwitched: () => {
        this.rowHeights.refreshRowHeightPx();
        this.body.forgetColumnSignature();
      },
      focusGridCell: (pos) => this.keyboard.focusGridCell(pos),
    });
    this.exportControls = new ExportControls<TData>(this.ctx, {
      getCsvExportEnabled: () => this.callbacks.getCsvExportEnabled(),
      getExcelExportEnabled: () => this.callbacks.getExcelExportEnabled(),
      onExportCsv: () => this.callbacks.onExportCsv(),
      onExportExcel: () => this.callbacks.onExportExcel(),
    });
    this.filterPanelHost = new FilterPanelHost<TData>(this.ctx, {
      getFilterPanelConfig: () => this.callbacks.getFilterPanelConfig(),
      getFilterPanelColumns: () => this.callbacks.getFilterPanelColumns(),
      getFilterModel: () => this.callbacks.getFilterModel(),
      onColumnFilterChange: (colId, model) => this.callbacks.onColumnFilterChange(colId, model),
      onClearAllFilters: () => this.callbacks.onClearAllFilters(),
      getFacetValues: (colIds) => this.callbacks.getFacetValues(colIds),
      getFilteredRowCount: () => this.callbacks.getFilteredRowCount(),
      onViewportResize: (width) => this.callbacks.onViewportResize(width),
      mainEl: this.mainEl,
      surfaceEl: this.surfaceEl,
      liveRegionEl: this.liveRegionEl,
      renderAll: () => this.renderAll(),
    });
    this.findView = new FindView<TData>(this.ctx, {
      getFindSearchValue: () => this.callbacks.getFindSearchValue(),
      onFindInput: (text) => this.callbacks.onFindInput(text),
      onFindNext: () => this.callbacks.onFindNext(),
      onFindPrevious: () => this.callbacks.onFindPrevious(),
      rowPool: this.body.rowPool,
    });
    this.paginationView = new PaginationView({
      el: this.paginationEl,
      t: this.ctx.t,
      getPaginationState: () => this.callbacks.getPaginationState(),
      getPageSizeSelector: () => this.callbacks.getPageSizeSelector(),
      onGoToPage: (page) => this.callbacks.onGoToPage(page),
      onSetPageSize: (size) => this.callbacks.onSetPageSize(size),
    });
    this.contextMenuView = new ContextMenuView<TData>(this.ctx, {
      el: this.contextMenuEl,
      bodyViewportEl: this.bodyViewportEl,
      getContextMenuItems: (node, col, rowIndex) =>
        this.callbacks.getContextMenuItems(node, col, rowIndex),
      onCellContextMenu: (node, col, rowIndex, event) =>
        this.callbacks.onCellContextMenu(node, col, rowIndex, event),
      onContextMenuCopy: (rowIndex, colIndex, withHeaders) =>
        this.callbacks.onContextMenuCopy(rowIndex, colIndex, withHeaders),
      isExportOnlySelected: (kind) => this.callbacks.isExportOnlySelected(kind),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getAllColumns: () => this.callbacks.getAllColumns(),
      getCellRangeBounds: () => this.callbacks.getCellRangeBounds(),
      onClearCellRange: () => this.callbacks.onClearCellRange(),
      getApi: () => this.callbacks.getApi(),
      closePopover: () => this.popoverHost.close(),
      focusGridCell: (pos, preventScroll) => this.keyboard.focusGridCell(pos, preventScroll),
      runExport: (kind) => this.exportControls.run(kind),
    });
    this.groupBarView = new GroupBarView<TData>(this.ctx, {
      el: this.groupBarEl,
      popoverHost: this.popoverHost,
      isCardMode: () => this.card.active,
      getGroupBar: () => this.callbacks.getGroupBar(),
      isPivotMode: () => this.callbacks.isPivotMode(),
      getRowGroupColumnIds: () => this.callbacks.getRowGroupColumnIds(),
      getPivotColumnIds: () => this.callbacks.getPivotColumnIds(),
      onSetRowGroupColumns: (colIds) => this.callbacks.onSetRowGroupColumns(colIds),
      onSetPivotColumns: (colIds) => this.callbacks.onSetPivotColumns(colIds),
      onSetPivotMode: (pivotMode) => this.callbacks.onSetPivotMode(pivotMode),
      onSetColumnAggFunc: (colId, aggFunc) => this.callbacks.onSetColumnAggFunc(colId, aggFunc),
      getAllColumns: () => this.callbacks.getAllColumns(),
    });
    this.columnMenus = new ColumnMenus<TData>(this.ctx, {
      popoverHost: this.popoverHost,
      headerCellFor: (colId) => this.headerView.headerCellFor(colId),
      openFilterPopover: (col, trigger, returnTo) =>
        this.filterPopover.open(col, trigger, returnTo),
      groupBarView: this.groupBarView,
      onResetState: () => this.callbacks.onResetState(),
      isPivotMode: () => this.callbacks.isPivotMode(),
      isColumnGroupHidden: (colId) => this.callbacks.isColumnGroupHidden(colId),
      onSetColumnVisible: (colId, visible) => this.callbacks.onSetColumnVisible(colId, visible),
      getAllColumns: () => this.callbacks.getAllColumns(),
      getColumnInsights: (colId) => this.callbacks.getColumnInsights(colId),
      getSortModel: () => this.callbacks.getSortModel(),
      onSetSortModel: (model) => this.callbacks.onSetSortModel(model),
      getFilterModel: () => this.callbacks.getFilterModel(),
      onColumnFilterChange: (colId, model) => this.callbacks.onColumnFilterChange(colId, model),
      getFilteredRowCount: () => this.callbacks.getFilteredRowCount(),
      getTreeExpandAllControl: () => this.callbacks.getTreeExpandAllControl(),
      getTreeColumnId: () => this.callbacks.getTreeColumnId(),
      getTreeExpandAllState: () => this.callbacks.getTreeExpandAllState(),
      onExpandAllTreeNodes: () => this.callbacks.onExpandAllTreeNodes(),
      onCollapseAllTreeNodes: () => this.callbacks.onCollapseAllTreeNodes(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      previewColumnMove: (colId, toIndex, pinned) =>
        this.callbacks.previewColumnMove(colId, toIndex, pinned),
      onMoveColumn: (colId, toIndex, pinned) => this.callbacks.onMoveColumn(colId, toIndex, pinned),
      isPinningCollapsed: () => this.callbacks.isPinningCollapsed(),
      onPinColumn: (colId, pinned) => this.callbacks.onPinColumn(colId, pinned),
      onAutoSizeColumn: (colId) => this.callbacks.onAutoSizeColumn(colId),
      onSizeColumnsToFit: () => this.callbacks.onSizeColumnsToFit(),
      getGroupBar: () => this.callbacks.getGroupBar(),
      canRowGroup: () => this.callbacks.canRowGroup(),
      getRowGroupColumnIds: () => this.callbacks.getRowGroupColumnIds(),
      onSetRowGroupColumns: (colIds) => this.callbacks.onSetRowGroupColumns(colIds),
      getPivotColumnIds: () => this.callbacks.getPivotColumnIds(),
      onSetPivotColumns: (colIds) => this.callbacks.onSetPivotColumns(colIds),
      onSetPivotMode: (pivotMode) => this.callbacks.onSetPivotMode(pivotMode),
    });
    this.toolbarView = new ToolbarView<TData>(this.ctx, {
      el: this.toolbarEl,
      groupBar: this.groupBarView,
      findView: this.findView,
      cardLayout: this.card,
      columnMenus: this.columnMenus,
      exportControls: this.exportControls,
      filterPanelHost: this.filterPanelHost,
      getGlobalSearchConfig: () => this.callbacks.getGlobalSearchConfig(),
      getColumnChooserEnabled: () => this.callbacks.getColumnChooserEnabled(),
      getCsvExportEnabled: () => this.callbacks.getCsvExportEnabled(),
      getExcelExportEnabled: () => this.callbacks.getExcelExportEnabled(),
      getTreeExpandAllControl: () => this.callbacks.getTreeExpandAllControl(),
      getLayoutToggle: () => this.callbacks.getLayoutToggle(),
      getFilterPanelConfig: () => this.callbacks.getFilterPanelConfig(),
      getPluginToolbarItems: () => this.callbacks.getPluginToolbarItems(),
      getFindBarConfig: () => this.callbacks.getFindBarConfig(),
      onQuickFilterInput: (text) => this.callbacks.onQuickFilterInput(text),
      onClearAllFilters: () => this.callbacks.onClearAllFilters(),
      onExpandAllTreeNodes: () => this.callbacks.onExpandAllTreeNodes(),
      onCollapseAllTreeNodes: () => this.callbacks.onCollapseAllTreeNodes(),
      getQuickFilterText: () => this.callbacks.getQuickFilterText(),
      getFilteredRowCount: () => this.callbacks.getFilteredRowCount(),
      getTotalRowCount: () => this.callbacks.getTotalRowCount(),
      getFilterModel: () => this.callbacks.getFilterModel(),
    });
    this.filterPopover = new FilterPopover<TData>(this.ctx, {
      popoverHost: this.popoverHost,
      restoreHeaderFocus: (colId, role) => this.headerView.restoreHeaderFocus(colId, role),
      floatingControlFor: (colId) => this.floatingFilterRow.controlFor(colId),
      getFilterModel: () => this.callbacks.getFilterModel(),
      getDistinctValues: (colId) => this.callbacks.getDistinctValues(colId),
      onColumnFilterChange: (colId, model) => this.callbacks.onColumnFilterChange(colId, model),
    });
    this.floatingFilterRow = new FloatingFilterRow<TData>(this.ctx, {
      rootEl: this.floatingRootEl,
      leftEl: this.floatingLeftEl,
      centerInnerEl: this.floatingCenterInnerEl,
      rightEl: this.floatingRightEl,
      getHeaderGroupRowCount: () => this.headerView.groupRowCount,
      updateAriaRowCount: () => this.updateAriaRowCount(),
      openFilterPopover: (col, trigger) => this.filterPopover.open(col, trigger),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      getFilterModel: () => this.callbacks.getFilterModel(),
      onColumnFilterChange: (colId, model) => this.callbacks.onColumnFilterChange(colId, model),
      getLocale: () => this.callbacks.getLocale(),
      translate: (key, params) => this.callbacks.translate(key, params),
      getAllColumns: () => this.callbacks.getAllColumns(),
      getDistinctValues: (colId) => this.callbacks.getDistinctValues(colId),
    });
    this.checkboxCells = new CheckboxCells<TData>(this.ctx, {
      isCellEditable: (node, col) => this.callbacks.isCellEditable(node, col),
      resolveCellEditor: (node, col) => this.callbacks.resolveCellEditor(node, col),
      onCommitCellEdit: (rowId, colId, value) =>
        this.callbacks.onCommitCellEdit(rowId, colId, value),
      getApi: () => this.callbacks.getApi(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      findBodyCell: (rowId, colId) => this.body.findBodyCell(rowId, colId),
      focusGridCell: (pos) => this.keyboard.focusGridCell(pos),
      currentEdit: () => this.cellEditor.current,
    });
    this.cellEditor = new CellEditorController<TData>(this.ctx, {
      isCellEditable: (node, col) => this.callbacks.isCellEditable(node, col),
      resolveCellEditor: (node, col) => this.callbacks.resolveCellEditor(node, col),
      onCommitCellEdit: (rowId, colId, value, textEditorType) =>
        this.callbacks.onCommitCellEdit(rowId, colId, value, textEditorType),
      getApi: () => this.callbacks.getApi(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getMountAdapter: () => this.callbacks.getMountAdapter(),
      getDistinctValues: (colId) => this.callbacks.getDistinctValues(colId),
      findBodyCell: (rowId, colId) => this.body.findBodyCell(rowId, colId),
      populateBodyCellContent: (cell, node, col, handleKey) =>
        this.bodyCells.populateBodyCellContent(cell, node, col, handleKey),
      ensureRowRendered: (rowIndex) => this.body.ensureRowRendered(rowIndex),
      isCellCovered: (node, flatIndex) => this.bodyCells.isCellCovered(node, flatIndex),
      focusGridCell: (pos) => this.keyboard.focusGridCell(pos),
      bodyViewportEl: this.bodyViewportEl,
      bodyCenterEl: this.bodyCenterEl,
      mountedHandleMap: this.bodyCells.mountedHandleMap,
      checkbox: this.checkboxCells,
    });
    this.fillHandle = new FillHandleView<TData>(this.ctx, {
      getFillHandleDirection: () => this.callbacks.getFillHandleDirection(),
      onFillRange: (source, target, alt) => this.callbacks.onFillRange(source, target, alt),
      getCellRangeBounds: () => this.callbacks.getCellRangeBounds(),
      bodyViewportEl: this.bodyViewportEl,
      rowPool: this.body.rowPool,
      isCellSelectionOn: () => this.cellRange.isCellSelectionOn(),
      bodyCellPosition: (target) => this.keyboard.bodyCellPosition(target),
      suppressNextRowClick: () => this.suppressNextRowClick(),
    });
    this.cellRange = new CellRangeView<TData>(this.ctx, {
      isCellSelectionEnabled: () => this.callbacks.isCellSelectionEnabled(),
      getCellRangeBounds: () => this.callbacks.getCellRangeBounds(),
      onSetCellRange: (anchor, focus) => this.callbacks.onSetCellRange(anchor, focus),
      isRowNumberCellSelection: () => this.callbacks.isRowNumberCellSelection(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getCellRangeSummary: () => this.callbacks.getCellRangeSummary(),
      onPasteCells: (text, focused) => this.callbacks.onPasteCells(text, focused),
      bodyViewportEl: this.bodyViewportEl,
      statusStripEl: this.statusStripEl,
      rowPool: this.body.rowPool,
      isCardMode: () => this.card.active,
      bodyCellPosition: (target) => this.keyboard.bodyCellPosition(target),
      suppressNextRowClick: () => this.suppressNextRowClick(),
      syncFillHandle: (bounds) => this.fillHandle.sync(bounds),
    });
    this.rowDrag = new RowDragController<TData>(this.ctx, {
      getRowDragBlockedReason: () => this.callbacks.getRowDragBlockedReason(),
      onRowDragEnd: (rowId, fromIndex, toIndex) =>
        this.callbacks.onRowDragEnd(rowId, fromIndex, toIndex),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getApi: () => this.callbacks.getApi(),
      bodyViewportEl: this.bodyViewportEl,
      rowPool: this.body.rowPool,
      isPageScroll: () => this.viewport.isPageScroll(),
      findBodyCell: (rowId, colId) => this.body.findBodyCell(rowId, colId),
      setOwnTabStop: (target) => this.keyboard.setOwnTabStop(target),
      suppressNextRowClick: () => this.suppressNextRowClick(),
    });
    this.columnDrag = new ColumnDragController<TData>(this.ctx, {
      previewColumnMove: (colId, toIndex, pinned) =>
        this.callbacks.previewColumnMove(colId, toIndex, pinned),
      onMoveColumn: (colId, toIndex, pinned) => this.callbacks.onMoveColumn(colId, toIndex, pinned),
      isPinningCollapsed: () => this.callbacks.isPinningCollapsed(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      headerRootEl: this.headerRootEl,
      headerGroupsRootEl: this.headerGroupsRootEl,
      headerLeftEl: this.headerLeftEl,
      headerCenterEl: this.headerCenterEl,
      headerRightEl: this.headerRightEl,
      bodyViewportEl: this.bodyViewportEl,
      bodyCenterEl: this.bodyCenterEl,
      setScrollPosition: (position) => this.viewport.setScrollPosition(position),
      closePopovers: () => this.popoverHost.close(),
    });
    this.headerView = new HeaderView<TData>(this.ctx, {
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      getHeaderGroupRows: () => this.callbacks.getHeaderGroupRows(),
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getSortModel: () => this.callbacks.getSortModel(),
      getFilterModel: () => this.callbacks.getFilterModel(),
      getSelectionConfig: () => this.callbacks.getSelectionConfig(),
      getHeaderCheckboxState: () => this.callbacks.getHeaderCheckboxState(),
      onToggleHeaderCheckbox: () => this.callbacks.onToggleHeaderCheckbox(),
      getTreeExpandAllControl: () => this.callbacks.getTreeExpandAllControl(),
      getTreeColumnId: () => this.callbacks.getTreeColumnId(),
      onToggleSort: (colId, multiSort) => this.callbacks.onToggleSort(colId, multiSort),
      onAutoSizeColumn: (colId) => this.callbacks.onAutoSizeColumn(colId),
      onResizeColumn: (colId, width, finished) =>
        this.callbacks.onResizeColumn(colId, width, finished),
      surfaceEl: this.surfaceEl,
      headerGroupsRootEl: this.headerGroupsRootEl,
      headerRootEl: this.headerRootEl,
      headerLeftEl: this.headerLeftEl,
      headerCenterInnerEl: this.headerCenterInnerEl,
      headerRightEl: this.headerRightEl,
      popoverHost: this.popoverHost,
      columnMenus: this.columnMenus,
      filterPopover: this.filterPopover,
      columnDrag: this.columnDrag,
      createExpandAllButton: () => this.treeRows.createExpandAllButton(),
      setOwnTabStop: (target) => this.keyboard.setOwnTabStop(target),
      refreshCachedSyncCenterEls: () => this.columnWindow.refreshCachedSyncCenterEls(),
      ownedCells: () => this.ownedCells(),
      isColumnOutsideWindow: (colId) => this.columnWindow.isColumnOutsideWindow(colId),
      withAllColumnsRendered: (fn) => this.withAllColumnsRendered(fn),
      scrollColumnIntoView: (colIndex) => this.columnWindow.scrollColumnIntoView(colIndex),
    });
    this.pinnedRows = new PinnedRowsView<TData>({
      getPinnedTopRows: () => this.callbacks.getPinnedTopRows(),
      getPinnedBottomRows: () => this.callbacks.getPinnedBottomRows(),
      getVisibleRowCount: () => this.callbacks.getVisibleRowCount(),
      getColumnsByZone: () => this.callbacks.getColumnsByZone(),
      getApi: () => this.callbacks.getApi(),
      pinnedTopRootEl: this.pinnedTopRootEl,
      pinnedBottomRootEl: this.pinnedBottomRootEl,
      headerAriaRowCount: () => this.headerAriaRowCount(),
      refreshCachedSyncCenterEls: () => this.columnWindow.refreshCachedSyncCenterEls(),
      updateAriaRowCount: () => this.updateAriaRowCount(),
      getZoneColumnSignature: () => this.body.getZoneColumnSignature(),
    });
    this.rowAnimator = new RowAnimator({
      isAnimateRows: () => this.callbacks.isAnimateRows(),
      hasExpandedRows: () => this.callbacks.hasExpandedRows(),
      bodyViewportEl: this.bodyViewportEl,
      overlayEl: this.overlayEl,
      rowPool: this.body.rowPool,
      renderedRowIds: () => this.body.renderedIds,
      isEditing: () => this.cellEditor.current !== null,
    });
    this.keyboard = new KeyboardController<TData>(this.ctx, {
      getDisplayedColumnsFlat: () => this.callbacks.getDisplayedColumnsFlat(),
      getDisplayedRows: () => this.callbacks.getDisplayedRows(),
      getPaginationState: () => this.callbacks.getPaginationState(),
      onGoToPage: (page) => this.callbacks.onGoToPage(page),
      onToggleRowSelection: (node, shiftKey) => this.callbacks.onToggleRowSelection(node, shiftKey),
      onCopy: (rowIndex, colIndex) => this.callbacks.onCopy(rowIndex, colIndex),
      onUndo: () => this.callbacks.onUndo(),
      onRedo: () => this.callbacks.onRedo(),
      getCellRangeBounds: () => this.callbacks.getCellRangeBounds(),
      onSetCellRange: (anchor, focus) => this.callbacks.onSetCellRange(anchor, focus),
      onClearCellRange: () => this.callbacks.onClearCellRange(),
      isTreeDataEnabled: () => this.callbacks.isTreeDataEnabled(),
      getTreeColumnId: () => this.callbacks.getTreeColumnId(),
      onSetTreeNodeExpanded: (rowId, expanded) =>
        this.callbacks.onSetTreeNodeExpanded(rowId, expanded),
      handlers: this.modules.keyHandlers(
        buildKeyHandlers<TData>({
          openContextMenuFromKey: (target, event) =>
            this.contextMenuView.openFromKey(target, event),
          handleHeaderCellKeys: (event) => this.headerView.handleHeaderCellKeys(event),
          handleGalleryKeys: (event) => this.card.handleGalleryKeys(event),
          handleRowDragKeys: (event) => this.rowDrag.handleRowDragKeys(event),
          rowNode: (rowId) => this.body.rowPool.get(rowId)?.node,
          onOpenRowInNewTab: (node) => this.callbacks.onOpenRowInNewTab(node),
          handleCheckboxCellKeys: (event) => this.checkboxCells.handleKeys(event),
          handleDetailToggleKeys: (event) => this.masterDetail.handleDetailToggleKeys(event),
        }),
      ),
      nav: this.keyboardNav,
      surfaceEl: this.surfaceEl,
      headerRootEl: this.headerRootEl,
      bodyViewportEl: this.bodyViewportEl,
      noteHeaderTabStop: (colId) => this.headerView.noteTabStop(colId),
      ensureRowRendered: (rowIndex) => this.body.ensureRowRendered(rowIndex),
      scrollColumnIntoView: (colIndex) => this.columnWindow.scrollColumnIntoView(colIndex),
      revealRowLine: (rowIndex) => this.viewport.revealRowLine(rowIndex),
      isStretched: () => this.viewport.isStretched(),
      isCardMode: () => this.card.active,
      isCellSelectionOn: () => this.cellRange.isCellSelectionOn(),
      startEditingCell: (rowId, colId) => this.cellEditor.startEditingCell(rowId, colId),
      getBodyViewportHeight: () => this.viewport.getBodyViewportHeight(),
      rowHeightPx: () => this.rowHeights.rowHeightPx,
    });
    this.cellRange.attachListeners();
    this.attachRowClickSuppression();
  }

  private buildShell(): void {
    this.host.replaceChildren();

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'st-grid';

    // Accessible live status region (never aria-live on the grid itself)
    this.liveRegionEl = document.createElement('div');
    this.liveRegionEl.className = 'st-sr-only';
    this.liveRegionEl.setAttribute('role', 'status');
    this.liveRegionEl.setAttribute('aria-live', 'polite');
    this.liveRegionEl.setAttribute('aria-atomic', 'true');
    this.rootEl.appendChild(this.liveRegionEl);

    // Global Search Toolbar
    this.toolbarEl = document.createElement('div');
    this.toolbarEl.className = 'st-toolbar';
    this.toolbarEl.hidden = true;
    this.rootEl.appendChild(this.toolbarEl);

    this.groupBarEl = document.createElement('div');
    this.groupBarEl.className = 'st-group-bar';
    this.groupBarEl.setAttribute('role', 'group');
    this.groupBarEl.hidden = true;
    this.rootEl.appendChild(this.groupBarEl);

    // Main Grid Surface (ARIA role="grid")
    this.surfaceEl = document.createElement('div');
    this.surfaceEl.className = 'st-grid-surface';
    this.surfaceEl.setAttribute('role', 'grid');
    this.surfaceEl.addEventListener('keydown', (e) => this.keyboard.handleGridKeyDown(e));
    // The active-cell mark follows focus (click, keyboard, script); see
    // KeyboardController.syncActiveCell
    this.surfaceEl.addEventListener('focusin', (e) => {
      // Focus moving into the header rows (Tab onto an off-screen header cell or floating
      // filter) is the user's next step, not an echo of a body scroll that may still hold the
      // leader: the browser's scroll of that zone must lead (handleZoneScroll), or the header
      // and the body stay apart
      if (e.target instanceof Node && this.headerStackEl.contains(e.target)) {
        this.columnWindow.releaseHScrollLeader();
      }
      this.keyboard.syncActiveCell(e.target);
      this.keyboard.followFocusWithTabStop(e.target);
    });
    this.surfaceEl.addEventListener('focusout', (e) =>
      this.keyboard.syncActiveCell((e as FocusEvent).relatedTarget),
    );
    this.rootEl.addEventListener('mouseover', (e) => this.bodyCells.syncTruncatedTextTooltip(e));

    // Subtle top progress bar for non-disruptive server-side / async reloads
    this.loadingBarEl = document.createElement('div');
    this.loadingBarEl.className = 'st-loading-bar';
    this.loadingBarEl.hidden = true;
    this.surfaceEl.appendChild(this.loadingBarEl);

    // The surface sits in a row with the filter panel (filterPanel)
    this.mainEl = document.createElement('div');
    this.mainEl.className = 'st-main';
    this.mainEl.appendChild(this.surfaceEl);
    this.rootEl.appendChild(this.mainEl);

    // Everything above the body (group headers, headers, floating filters, pinned top
    // rows). `display: contents` unless the header is sticky, which moves it as one block.
    this.headerStackEl = document.createElement('div');
    this.headerStackEl.className = 'st-header-stack';
    this.surfaceEl.appendChild(this.headerStackEl);

    // Multi-level Header Group Rows (hidden when flat columns)
    this.headerGroupsRootEl = document.createElement('div');
    this.headerGroupsRootEl.className = 'st-header-groups-root';
    this.headerGroupsRootEl.hidden = true;
    this.headerStackEl.appendChild(this.headerGroupsRootEl);

    // Header Row (3 zones)
    this.headerRootEl = document.createElement('div');
    this.headerRootEl.className = 'st-header-root';
    this.headerRootEl.setAttribute('role', 'row');
    this.headerRootEl.setAttribute('aria-rowindex', '1');
    this.headerLeftEl = document.createElement('div');
    this.headerLeftEl.className = 'st-zone-left';
    this.headerCenterEl = document.createElement('div');
    this.headerCenterEl.className = 'st-zone-center';
    this.headerCenterInnerEl = document.createElement('div');
    this.headerCenterInnerEl.className = 'st-zone-center-inner';
    this.headerCenterEl.appendChild(this.headerCenterInnerEl);
    this.headerRightEl = document.createElement('div');
    this.headerRightEl.className = 'st-zone-right';
    this.headerRootEl.append(this.headerLeftEl, this.headerCenterEl, this.headerRightEl);
    this.headerStackEl.appendChild(this.headerRootEl);

    // Floating Filter Row (3 zones)
    this.floatingRootEl = document.createElement('div');
    this.floatingRootEl.className = 'st-floating-root';
    this.floatingRootEl.hidden = true;
    // A grid row of its own (after the header row), so its controls sit in gridcells
    this.floatingRootEl.setAttribute('role', 'row');
    this.floatingLeftEl = document.createElement('div');
    this.floatingLeftEl.className = 'st-zone-left';
    this.floatingCenterEl = document.createElement('div');
    this.floatingCenterEl.className = 'st-zone-center';
    this.floatingCenterInnerEl = document.createElement('div');
    this.floatingCenterInnerEl.className = 'st-zone-center-inner';
    this.floatingCenterEl.appendChild(this.floatingCenterInnerEl);
    this.floatingRightEl = document.createElement('div');
    this.floatingRightEl.className = 'st-zone-right';
    this.floatingRootEl.append(this.floatingLeftEl, this.floatingCenterEl, this.floatingRightEl);
    this.headerStackEl.appendChild(this.floatingRootEl);

    // Pinned Top Summary Rows
    this.pinnedTopRootEl = document.createElement('div');
    this.pinnedTopRootEl.className = 'st-pinned-top-root';
    this.pinnedTopRootEl.hidden = true;
    this.headerStackEl.appendChild(this.pinnedTopRootEl);

    // Body Viewport (3 zones)
    this.bodyViewportEl = document.createElement('div');
    this.bodyViewportEl.className = 'st-body-viewport';
    this.bodyViewportEl.setAttribute('role', 'rowgroup');
    this.bodyViewportEl.addEventListener('contextmenu', (e) =>
      this.contextMenuView.handleBodyContextMenu(e),
    );

    this.bodyLeftEl = document.createElement('div');
    this.bodyLeftEl.className = 'st-body-left';
    this.bodyCenterEl = document.createElement('div');
    this.bodyCenterEl.className = 'st-body-center';
    // Not a tab stop: it scrolls sideways, and when the body's tab stop sits in a pinned zone
    // it holds none, so Chrome (and Firefox) would otherwise make the scroller itself an
    // extra, unnamed stop after the body cell whose arrow keys scroll it natively
    this.bodyCenterEl.tabIndex = -1;
    // That makes it focusable by a click, though: one beside the rows of a centre zone that
    // does not fill the width lets focus go, as it did before, instead of keeping it on the
    // scroller (where the arrow keys would scroll it)
    this.bodyCenterEl.addEventListener('focus', () => this.bodyCenterEl.blur());
    this.bodyCenterInnerEl = document.createElement('div');
    this.bodyCenterInnerEl.className = 'st-body-center-inner';
    this.bodyCenterEl.appendChild(this.bodyCenterInnerEl);
    this.bodyRightEl = document.createElement('div');
    this.bodyRightEl.className = 'st-body-right';

    const claimBodyLeader = () => this.columnWindow.claimHScrollLeader('body');
    this.bodyCenterEl.addEventListener('touchstart', claimBodyLeader, { passive: true });
    this.bodyCenterEl.addEventListener('pointerdown', claimBodyLeader, { passive: true });
    this.bodyCenterEl.addEventListener('wheel', claimBodyLeader, { passive: true });
    this.bodyCenterEl.addEventListener('scroll', () => this.columnWindow.handleBodyScroll(), {
      passive: true,
    });
    this.bodyViewportEl.addEventListener('scroll', () => this.viewport.handleVerticalScroll(), {
      passive: true,
    });

    // Empty / Loading Overlay (scoped strictly to the body viewport so headers & filters stay usable)
    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'st-overlay';
    this.overlayEl.hidden = true;

    this.bodyViewportEl.append(
      this.bodyLeftEl,
      this.bodyCenterEl,
      this.bodyRightEl,
      this.overlayEl,
    );
    this.surfaceEl.appendChild(this.bodyViewportEl);

    // Horizontal scrollbar for the center columns, sitting cleanly at the bottom edge of the
    // scrollable body (above the pinned summary / pagination footer). The body's own horizontal
    // scrollbar would sit below the last row inside the vertically scrolling viewport, so it is
    // hidden and this one is kept in sync with it.
    this.hScrollEl = document.createElement('div');
    this.hScrollEl.className = 'st-hscroll';
    this.hScrollEl.setAttribute('aria-hidden', 'true');
    this.hScrollEl.hidden = true;
    this.hScrollLeftSpacerEl = document.createElement('div');
    this.hScrollLeftSpacerEl.className = 'st-hscroll-spacer st-hscroll-spacer-left';
    this.hScrollViewportEl = document.createElement('div');
    this.hScrollViewportEl.className = 'st-hscroll-viewport';
    this.hScrollViewportEl.tabIndex = -1;
    this.hScrollInnerEl = document.createElement('div');
    this.hScrollInnerEl.className = 'st-hscroll-inner';
    this.hScrollViewportEl.appendChild(this.hScrollInnerEl);
    this.hScrollRightSpacerEl = document.createElement('div');
    this.hScrollRightSpacerEl.className = 'st-hscroll-spacer st-hscroll-spacer-right';
    this.hScrollEl.append(
      this.hScrollLeftSpacerEl,
      this.hScrollViewportEl,
      this.hScrollRightSpacerEl,
    );
    const claimBarLeader = () => this.columnWindow.claimHScrollLeader('bar');
    this.hScrollViewportEl.addEventListener('touchstart', claimBarLeader, { passive: true });
    this.hScrollViewportEl.addEventListener('pointerdown', claimBarLeader, { passive: true });
    this.hScrollViewportEl.addEventListener('wheel', claimBarLeader, { passive: true });
    this.hScrollViewportEl.addEventListener('scroll', () => this.columnWindow.handleBarScroll(), {
      passive: true,
    });
    this.surfaceEl.appendChild(this.hScrollEl);

    // Pinned Bottom Summary Rows
    this.pinnedBottomRootEl = document.createElement('div');
    this.pinnedBottomRootEl.className = 'st-pinned-bottom-root';
    this.pinnedBottomRootEl.hidden = true;
    this.surfaceEl.appendChild(this.pinnedBottomRootEl);

    // The center zones of the header, floating filter, group and pinned rows follow the body's
    // scrollLeft, but the browser still scrolls one (overflow: hidden) by itself to show a
    // focused control, e.g. on Tab. Scroll events do not bubble, so they are captured here
    // (the group and pinned rows are rebuilt, a listener on each zone would go stale).
    const onZoneScroll = (e: Event) => this.columnWindow.handleZoneScroll(e);
    for (const root of [this.headerStackEl, this.pinnedBottomRootEl]) {
      root.addEventListener('scroll', onZoneScroll, {
        capture: true,
        passive: true,
        signal: this.lifetime.signal,
      });
    }

    // Status strip (selection summary): outside the grid surface, whose children are rows
    this.statusStripEl = document.createElement('div');
    this.statusStripEl.className = 'st-status-strip';
    this.statusStripEl.hidden = true;
    this.rootEl.appendChild(this.statusStripEl);

    // Pagination Footer
    this.paginationEl = document.createElement('div');
    this.paginationEl.className = 'st-pagination';
    this.paginationEl.hidden = true;
    this.rootEl.appendChild(this.paginationEl);

    // Shared Popover for Column Menu / Filters
    this.popoverHost = new PopoverHost(
      { rootEl: this.rootEl, anchorName: this.anchorName, signal: this.lifetime.signal },
      {
        headerRootEl: () => this.headerRootEl,
        headerControlOf: (el) => this.headerView.headerControlOf(el),
        restoreHeaderFocus: (colId, role) => this.headerView.restoreHeaderFocus(colId, role),
      },
    );

    this.contextMenuEl = createContextMenuEl();
    this.rootEl.appendChild(this.contextMenuEl);

    this.host.appendChild(this.rootEl);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        // A size change can come with a different scroll container layout
        this.viewport.invalidatePageLayout();
        for (const entry of entries) {
          if (entry.target === this.headerStackEl) {
            this.viewport.syncStickyInset();
            // Lets focused cells scroll clear of a sticky header (scroll-margin-top)
            this.rootEl.style.setProperty(
              '--st-header-stack-height',
              `${Math.ceil(this.headerStackEl.getBoundingClientRect().height)}px`,
            );
            continue;
          }
          if (entry.target === this.bodyViewportEl) {
            this.viewport.handleBodyViewportResize(Math.floor(entry.contentRect.height));
            continue;
          }
          const width = Math.floor(entry.contentRect.width);
          if (width > 0) {
            this.rootEl.classList.toggle('st-narrow', width <= NARROW_GRID_WIDTH);
            // Sidebar or drawer, by the grid's width
            this.filterPanelHost.syncFilterPanel();
            if (this.card.sync(width)) {
              // Column widths (fitColumns, flex) still follow the new width
              this.callbacks.onViewportResize(width);
              this.renderAll();
              this.columnWindow.updateHorizontalScrollbar();
              continue;
            }
            this.callbacks.onViewportResize(width);
            this.columnWindow.updateHorizontalScrollbar();
          }
        }
      });
      this.resizeObserver.observe(this.surfaceEl);
      this.resizeObserver.observe(this.bodyViewportEl);
      this.resizeObserver.observe(this.headerStackEl);
    }
  }

  applyAppearance(options: {
    theme: GridThemeMode;
    density: GridDensity;
    rowHeight?: number;
    headerHeight?: number;
    ariaLabel?: string;
    heightMode?: 'fill' | 'content';
    maxHeight?: string;
    stickyHeader?: boolean | { top?: string };
  }): void {
    this.applyLayout(options);
    if (options.theme === 'auto') {
      this.rootEl.removeAttribute('data-st-theme');
    } else {
      this.rootEl.dataset.stTheme = options.theme;
    }

    if (options.density === 'default') {
      this.rootEl.removeAttribute('data-st-density');
    } else {
      this.rootEl.dataset.stDensity = options.density;
    }

    if (options.rowHeight) {
      this.rootEl.style.setProperty('--st-row-height', `${options.rowHeight}px`);
    } else {
      this.rootEl.style.removeProperty('--st-row-height');
    }

    if (options.headerHeight) {
      this.rootEl.style.setProperty('--st-header-height', `${options.headerHeight}px`);
    } else {
      this.rootEl.style.removeProperty('--st-header-height');
    }

    this.surfaceEl.setAttribute('aria-label', options.ariaLabel ?? this.t('gridLabel'));
  }

  /** Height mode, max height and sticky header (see the GridOptions of the same names). */
  private applyLayout(options: {
    heightMode?: 'fill' | 'content';
    maxHeight?: string;
    stickyHeader?: boolean | { top?: string };
  }): void {
    const content = options.heightMode === 'content';
    const pageScroll = content && !options.maxHeight;
    const sticky = pageScroll && options.stickyHeader !== false;

    if (content) this.rootEl.dataset.stHeight = 'content';
    else this.rootEl.removeAttribute('data-st-height');
    if (content && options.maxHeight) this.rootEl.style.maxHeight = options.maxHeight;
    else this.rootEl.style.removeProperty('max-height');
    this.rootEl.toggleAttribute('data-st-page-scroll', pageScroll);
    this.rootEl.toggleAttribute('data-st-sticky', sticky);
    const top = typeof options.stickyHeader === 'object' ? options.stickyHeader.top : undefined;
    if (sticky && top) this.rootEl.style.setProperty('--st-sticky-top', top);
    else this.rootEl.style.removeProperty('--st-sticky-top');
    this.viewport.syncStickyInset();
    this.viewport.setPageScroll(pageScroll);
  }

  /** Built-in text (see `localeText`). */
  private t(key: LocaleTextKey, params?: LocaleTextParams): string {
    return this.ctx.t(key, params);
  }

  /** See RendererContext.setValueLabel. */
  private setValueLabel(col: ResolvedColDef<TData, unknown> | undefined, key: string): string {
    return this.ctx.setValueLabel(col, key);
  }

  /**
   * Rebuilds the parts built once (toolbar, pagination, the filter panel's labels and
   * sections) on the next render, e.g. after the `localeText` changed.
   */
  resetStaticChrome(): void {
    this.toolbarView.reset();
    this.paginationView.reset();
    this.filterPanelHost.relabel();
  }

  getRootElement(): HTMLElement {
    return this.rootEl;
  }

  getMainElement(): HTMLElement {
    return this.mainEl;
  }

  refreshToolbar(): void {
    this.renderToolbar();
  }

  announce(message: string): void {
    this.ctx.announce(message);
  }

  getViewportWidth(): number {
    return Math.floor(this.surfaceEl.clientWidth);
  }

  /**
   * Width all columns can take without a horizontal scrollbar: the visible width of the
   * unpinned area plus the pinned zones' columns. Unlike `getViewportWidth`, this leaves out
   * the pinned zones' borders and a vertical scrollbar.
   */
  getColumnFitWidth(): number {
    const center = this.bodyCenterEl.clientWidth;
    if (center <= 0) return this.getViewportWidth();
    const zones = this.callbacks.getColumnsByZone();
    const pinned = [...zones.left, ...zones.right].reduce((sum, c) => sum + c.width, 0);
    return Math.floor(center + pinned);
  }

  /**
   * Renders the whole grid. `bodyMode` `'data'` (sort and filter changes) keeps the pooled
   * rows that stay displayed when the columns are the same, patching only the cells in
   * `cellChanges`; `'full'` renders every body row again.
   */
  renderAll(bodyMode: RenderBodyMode = 'full', cellChanges?: Map<string, CellChangePatch>): void {
    this.callbacks.beforeRender();
    this.filterPanelHost.syncFilterPanel();
    this.card.sync();
    this.syncGridRole();
    this.renderToolbar();
    this.headerView.renderHeaderGroups();
    this.renderHeader();
    this.renderFloatingFilters();
    this.renderPinnedRows();
    this.renderBody(cellChanges, bodyMode);
    this.syncStatusStrip();
    this.renderPagination();
    this.columnWindow.updateHorizontalScrollbar();
    this.columnWindow.syncHorizontalScroll();
  }

  /** Shows the status strip while it can hold a selection summary (see `statusStripEl`). */
  private syncStatusStrip(): void {
    const on = this.cellRange.isCellSelectionOn() && this.callbacks.isCellRangeSummaryEnabled();
    if (this.statusStripEl.hidden === !on) return;
    this.statusStripEl.hidden = !on;
    if (on) this.cellRange.scheduleRangeSummary();
  }

  private syncGridRole(): void {
    const nextRole = this.callbacks.isTreeDataEnabled() ? 'treegrid' : 'grid';
    if (this.surfaceEl.getAttribute('role') !== nextRole) {
      this.surfaceEl.setAttribute('role', nextRole);
    }
    // More than one row (rowSelection 'multiple') or cell (a cellSelection block) can be
    // selected at once
    const multi =
      this.callbacks.getSelectionConfig()?.mode === 'multiple' ||
      this.cellRange.isCellSelectionOn();
    if (multi) this.surfaceEl.setAttribute('aria-multiselectable', 'true');
    else this.surfaceEl.removeAttribute('aria-multiselectable');
    this.rootEl.classList.toggle('st-expand-on-row-click', this.callbacks.isExpandOnRowClick());
  }

  /**
   * Non-disruptive data update path for live streaming / reactive rowData changes:
   * preserves header DOM nodes, floating filter focus, pagination controls, scroll position,
   * and patches changed cells in-place whenever the displayed row order hasn't changed.
   */
  renderDataUpdate(cellChanges?: Map<string, CellChangePatch>, bodyMode?: RenderBodyMode): void {
    this.filterPanelHost.syncFilterPanel();
    this.syncGridRole();
    this.renderToolbar();
    this.updateHeaderCheckboxState();
    this.treeRows.syncExpandAllHeader();
    this.renderFloatingFilters();
    this.renderPinnedRows();

    if (cellChanges && cellChanges.size > 0) {
      this.rowHeights.invalidateMeasuredHeightsForChanges(cellChanges);
    }

    if (cellChanges && this.body.tryPatchBodyInPlace(cellChanges)) {
      this.rowHeights.syncAutoRowHeightsAndDetails();
      this.renderPagination();
      this.columnWindow.syncHorizontalScroll();
      return;
    }

    this.renderBody(cellChanges, bodyMode ?? (cellChanges ? 'data' : 'full'));
    this.renderPagination();
    this.columnWindow.syncHorizontalScroll();
  }

  renderPinnedRows(): void {
    this.pinnedRows.renderPinnedRows();
  }

  /** Rows above the pinned top rows: header group rows, the header row, floating filters. */
  private headerAriaRowCount(): number {
    return this.headerView.groupRowCount + 1 + this.floatingFilterRow.rowCount;
  }

  private updateAriaRowCount(): void {
    this.surfaceEl.setAttribute(
      'aria-rowcount',
      String(
        this.headerAriaRowCount() +
          this.pinnedRows.topRowCount +
          this.callbacks.getVisibleRowCount() +
          this.pinnedRows.bottomRowCount,
      ),
    );
  }

  /** `api.getScrollPosition`. */
  getScrollPosition(): { top: number; left: number } {
    return this.viewport.getScrollPosition();
  }

  /** `api.setScrollPosition`. */
  setScrollPosition(position: { top?: number; left?: number }): void {
    this.viewport.setScrollPosition(position);
  }

  /**
   * Scrolls a displayed row (index on the current page) into view: see `ScrollAlign`.
   * False when there is no such row.
   */
  scrollRowIntoView(rowIndex: number, align: ScrollAlign): boolean {
    return this.viewport.scrollRowIntoView(rowIndex, align);
  }

  /** Reports the last visible row once per frame (see `onVisibleRowsEnd`). */
  scheduleVisibleEndCheck(): void {
    this.viewport.scheduleVisibleEndCheck();
  }

  /** `api.refreshCells`; see BodyView.refreshCells. */
  refreshCells(rowIds?: ReadonlySet<string>, colIds?: ReadonlySet<string>): void {
    this.body.refreshCells(rowIds, colIds);
  }

  updateHeaderCheckboxState(): void {
    this.headerView.updateHeaderCheckboxState();
  }

  /**
   * Updates row & header selection visuals strictly in-place without rebuilding DOM nodes,
   * so single clicks never interrupt double-click cell editing or unmount custom cell components.
   */
  updateSelectionVisuals(): void {
    this.updateHeaderCheckboxState();
    this.body.updateSelectionVisuals();
  }

  renderToolbar(): void {
    this.toolbarView.render();
  }

  renderHeader(): void {
    this.headerView.renderHeader();
  }

  renderFloatingFilters(): void {
    this.floatingFilterRow.render();
  }

  renderBody(cellChanges?: Map<string, CellChangePatch>, mode: RenderBodyMode = 'full'): void {
    this.body.renderBody(cellChanges, mode);
  }

  /** Evaluates `getRowClass` / `rowClassRules` again for the rendered rows. */
  refreshRowClasses(): void {
    this.body.refreshRowClasses();
  }

  /** Cursor datasource: the progress bar while the next page loads. */
  setLoadingMore(loading: boolean): void {
    this.bodyLoading.setLoadingMore(loading);
  }

  /** Cursor datasource: a failed next page (`null` removes the bar); see BodyLoadingStates. */
  setLoadMoreError(message: string | null): void {
    this.bodyLoading.setLoadMoreError(message);
  }

  setLoadingState(loading: boolean): void {
    this.bodyLoading.setLoadingState(loading);
  }

  /** New matches or a new active match (`null`: find is off). Re-highlights the cells. */
  setFindState(state: FindRenderState | null): void {
    this.findView?.setFindState(state);
  }

  /** Scrolls the unpinned columns so a cell's column is in view (the row is already). */
  scrollCellIntoView(rowId: string, colId: string): void {
    const zones = this.callbacks.getColumnsByZone();
    const index = zones.center.findIndex((c) => c.colId === colId);
    if (index !== -1) this.columnWindow.scrollColumnIntoView(zones.left.length + index);
    // Rendering after the scroll may be asynchronous: highlight the cell once it is there
    const cell = this.body.findBodyCell(rowId, colId);
    if (cell) {
      this.findView?.applyFindToCell(cell, rowId, colId);
      // The grid may reach below the window: bring the cell on screen, as a browser's find does
      cell.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** Starts editing a cell (`api.startEditingCell`); see CellEditorController. */
  startEditingCell(rowId: string, colId: string): boolean {
    return this.cellEditor.startEditingCell(rowId, colId);
  }

  /** Ends the edit in progress (`api.stopEditing`); see CellEditorController. */
  stopEditing(cancel = false): void {
    this.cellEditor.stopEditing(cancel);
  }

  /** See RendererContext.ownsCell: whether `el` belongs to this grid, not a nested one. */
  private ownsCell(el: Element): boolean {
    return this.ctx.ownsCell(el);
  }

  /**
   * The cells of this grid that belong to a column (`data-st-col-id`): its header cells, its
   * pinned-row cells and its rendered body cells. Never the cells of a grid nested in one of
   * its detail panels, nor other elements that carry a column id (group bar chips).
   */
  private *ownedCells(): Generator<HTMLElement> {
    for (const zone of [this.headerLeftEl, this.headerCenterInnerEl, this.headerRightEl]) {
      for (const cell of zone.children) {
        if (cell instanceof HTMLElement && cell.dataset.stColId !== undefined) yield cell;
      }
    }
    for (const root of [this.pinnedTopRootEl, this.pinnedBottomRootEl]) {
      for (const cell of root.querySelectorAll<HTMLElement>('.st-cell[data-st-col-id]')) {
        if (this.ownsCell(cell)) yield cell;
      }
    }
    for (const entry of this.body.rowPool.values()) yield* entry.cellElsByColId.values();
  }

  /** The click that follows a cell range, fill or row drag gesture is not a row click. */
  private attachRowClickSuppression(): void {
    this.bodyViewportEl.addEventListener(
      'click',
      (e) => {
        if (!this.suppressRowClick) return;
        this.suppressRowClick = false;
        e.stopPropagation();
      },
      true,
    );
  }

  private suppressNextRowClick(): void {
    this.suppressRowClick = true;
    // Only the click of this gesture (dispatched right after mouseup)
    setTimeout(() => {
      this.suppressRowClick = false;
    }, 0);
  }

  /** Draws the selected cell block on the rendered body cells. */
  syncCellRange(): void {
    this.cellRange.syncCellRange();
  }

  /** Runs `fn` with every center column rendered (used to measure columns). */
  withAllColumnsRendered<T>(fn: () => T): T {
    return this.columnWindow.withAllColumnsRendered(fn);
  }

  /** Scrolls the body back to the first row (not the page in page-scroll mode). */
  resetBodyScroll(): void {
    this.viewport.resetBodyScroll();
  }

  renderPagination(): void {
    this.paginationView.render();
  }

  /**
   * Applies column widths to existing DOM. `syncRowHeights` re-measures auto-height rows;
   * skipped while a resize drag is in progress (it forces a reflow per row) and run once
   * when the drag ends.
   */
  updateColumnWidthsOnly(syncRowHeights = true): void {
    const zones = this.callbacks.getColumnsByZone();
    const widthByColId = new Map<string, number>();
    for (const col of [...zones.left, ...zones.center, ...zones.right]) {
      widthByColId.set(col.colId, col.width);
    }

    for (const cell of this.ownedCells()) {
      const w = widthByColId.get(cell.dataset.stColId!);
      if (w === undefined) continue;
      if (cell.classList.contains('st-header-cell')) setHeaderCellWidth(cell, w);
      else cell.style.width = `${w}px`;
    }
    // A spanning cell is as wide as the columns it covers
    for (const entry of this.body.rowPool.values()) this.bodyCells.applyRowSpans(entry);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.headerCenterInnerEl.style.width = `${centerWidth}px`;
    this.floatingCenterInnerEl.style.width = `${centerWidth}px`;
    this.bodyCenterInnerEl.style.width = `${centerWidth}px`;

    this.pinnedRows.syncCenterWidth(centerWidth);

    this.headerView.renderHeaderGroups();

    // Sync floating filter cell widths too
    const syncFloatingZone = (cols: ResolvedColDef<TData, unknown>[], el: HTMLElement) => {
      Array.from(el.children).forEach((child, idx) => {
        const col = cols[idx];
        if (col && child instanceof HTMLElement) {
          child.style.width = `${col.width}px`;
        }
      });
    };
    syncFloatingZone(zones.left, this.floatingLeftEl);
    syncFloatingZone(zones.center, this.floatingCenterInnerEl);
    syncFloatingZone(zones.right, this.floatingRightEl);
    if (syncRowHeights) {
      if (this.callbacks.hasAutoHeightColumns()) {
        this.rowHeights.forgetMeasuredRowHeights();
      }
      this.rowHeights.syncAutoRowHeightsAndDetails();
    }
    this.columnWindow.updateHorizontalScrollbar();
    this.columnWindow.syncHorizontalScroll();
  }

  /** See HeaderView.measureColumnContentWidth. */
  measureColumnContentWidth(colId: string): number {
    return this.headerView.measureColumnContentWidth(colId);
  }

  destroy(): void {
    this.destroyed = true;
    this.modules.destroyRenderer();
    this.findView?.destroy();
    this.fillHandle.endDrag();
    // Drop an open editor without committing: removing it would fire blur → commit
    this.cellEditor.suspend();
    this.viewport.cancelFrames();
    this.cellRange.cancelRangeSummary();
    this.columnWindow.destroy();
    this.toolbarView.destroy();
    this.exportControls.destroy();
    this.floatingFilterRow.destroy();
    // Gestures in progress stop their frame loops and timers and fire no callback
    for (const cancelGesture of [...this.activeGestures]) cancelGesture();
    this.activeGestures.clear();
    this.contextMenuView.close(false);
    // Every window and document listener, those of gestures and the context menu included
    this.lifetime.abort();
    this.filterPanelHost.destroy();
    this.paginationView.destroy();
    this.resizeObserver?.disconnect();
    this.viewport.destroy();
    this.bodyCells.destroyMountedComponents();
    this.masterDetail.destroy();
    this.viewport.invalidatePageLayout();
    this.host.replaceChildren();
  }
}
