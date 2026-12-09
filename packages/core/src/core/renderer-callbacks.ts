import type { GlobalSearchConfig, VirtualizationConfig } from '../api/types.js';
import { resolveCellEditor } from '../editing/cell-editors.js';
import type { Translate } from '../i18n/locale-text.js';
import { getRawCellValue } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from '../renderer/dom-renderer.js';
import { exportExcel } from './excel-export.js';
import type { GridCoreInternals } from './grid-core-internals.js';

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
 * What the renderer callbacks read of the grid core. This file is the one place where the
 * core is adapted to the renderer, so the port is wide here and only here.
 */
export type RendererCallbacksHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'api'
  | 'buildPinnedBottomRenderRows'
  | 'buildPinnedTopRenderRows'
  | 'cellRange'
  | 'clipboard'
  | 'columnController'
  | 'computeColumnInsights'
  | 'computeFacetValues'
  | 'density'
  | 'destroyed'
  | 'edit'
  | 'emit'
  | 'errorMessage'
  | 'eventBus'
  | 'expandedRowIds'
  | 'exporter'
  | 'fill'
  | 'filterModel'
  | 'filterPanelColumns'
  | 'find'
  | 'getSelectionScopeNodes'
  | 'handleRowClick'
  | 'handleRowDragEnd'
  | 'handleToggleHeaderCheckbox'
  | 'handleToggleRowSelection'
  | 'hierarchy'
  | 'isMasterRow'
  | 'layout'
  | 'loading'
  | 'openInNewTab'
  | 'options'
  | 'plugins'
  | 'quickFilterText'
  | 'renderer'
  | 'resolveRowClasses'
  | 'rowDragBlockedReason'
  | 'rowHref'
  | 'rowLinkColumnId'
  | 'rowModel'
  | 'selectionController'
  | 'serverSide'
  | 'sortModel'
  | 't'
  | 'withSource'
>;

/**
 * The callbacks the grid core gives its DomRenderer: how the renderer reads the grid's state
 * and asks it for changes. Every read is lazy (inside a callback) except `translate`; the
 * renderer is only read from callbacks that run after it is constructed.
 */
export function buildRendererCallbacks<TData>(
  host: RendererCallbacksHost<TData>,
): RendererCallbacks<TData> {
  return {
    getApi: () => host.api,
    translate: host.t,
    getColumnsByZone: () => host.columnController.getDisplayedColumnsByZone(),
    getHeaderGroupRows: () => host.columnController.getHeaderGroupRows(),
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getAllColumns: () => host.columnController.getAllColumns(),
    hasAutoHeightColumns: () => host.columnController.hasAutoHeightColumns(),
    getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
    getPinnedTopRows: () => host.buildPinnedTopRenderRows(),
    getPinnedBottomRows: () => host.buildPinnedBottomRenderRows(),
    getFilteredRowCount: () => host.rowModel.getFilteredCount(),
    getVisibleRowCount: () => host.rowModel.getVisibleRowCount(),
    getTotalRowCount: () => host.rowModel.getTotalCount(),
    isTreeDataEnabled: () => host.hierarchy.isHierarchyActive(),
    isRowGroupingActive: () => host.hierarchy.isRowGroupingActive(),
    canRowGroup: () => !host.options.treeData && host.rowModel.getMode() === 'clientSide',
    getRowGroupColumnIds: () => host.columnController.getRowGroupColumnIds(),
    isColumnGroupHidden: (colId) => host.columnController.isGroupHidden(colId),
    onSetRowGroupColumns: (colIds) => host.api.setRowGroupColumns(colIds),
    isPivotMode: () => Boolean(host.options.pivotMode),
    getPivotColumnIds: () => host.columnController.getPivotColumnIds(),
    onSetPivotColumns: (colIds) => host.api.setPivotColumns(colIds),
    onSetPivotMode: (pivotMode) => host.api.setPivotMode(pivotMode),
    getGroupBar: () => {
      if (host.options.treeData || host.rowModel.getMode() !== 'clientSide') return null;
      const rowsShow = host.options.rowGroupPanelShow ?? 'never';
      const pivotShow = host.options.pivotPanelShow ?? 'never';
      const pivot =
        pivotShow === 'always' || (pivotShow === 'onlyWhenPivoting' && !!host.options.pivotMode);
      const rows =
        pivot ||
        rowsShow === 'always' ||
        (rowsShow === 'onlyWhenGrouping' &&
          host.columnController.getRowGroupColumnIds().length > 0);
      return rows ? { rows, pivot } : null;
    },
    onSetColumnAggFunc: (colId, aggFunc) => host.api.setColumnAggFunc(colId, aggFunc),
    getTreeColumnId: () => host.hierarchy.resolveTreeColumnId(),
    getTreeShowChildCount: () => host.options.treeShowChildCount !== false,
    getTreeIndentPx: () => host.options.treeIndentPx ?? 22,
    getTreeToggleLabel: () => host.options.treeToggleLabel,
    isSingleClickEdit: (col) => col.singleClickEdit ?? host.options.singleClickEdit ?? false,
    onToggleTreeNodeExpanded: (rowId) => host.api.toggleTreeNodeExpanded(rowId),
    getTreeExpandAllControl: () => host.hierarchy.resolveTreeExpandAllControl(),
    isCellSelectionEnabled: () => Boolean(host.options.cellSelection),
    beforeRender: () => host.find.syncIfStale(),
    getFillHandleDirection: () => {
      const cfg = host.fill.handleConfig();
      return cfg ? (cfg.direction ?? 'xy') : null;
    },
    onFillRange: (source, target, alt) => host.fill.apply(source, target, alt),
    getFindSearchValue: () => host.find.getQuery(),
    getFindBarConfig: () => {
      const cfg = host.options.find;
      return cfg ? (typeof cfg === 'object' ? cfg : {}) : null;
    },
    onFindInput: (text) => host.find.setQuery(text),
    onFindNext: () => host.find.step(1),
    onFindPrevious: () => host.find.step(-1),
    hasColSpanColumns: () =>
      host.columnController.getDisplayedColumnsFlat().some((c) => c.colSpan !== undefined),
    isRowNumberCellSelection: () => {
      const cfg = host.options.rowNumbers;
      return Boolean(cfg) && !(typeof cfg === 'object' && cfg.suppressCellSelectionIntegration);
    },
    getCellRangeBounds: () => host.cellRange.getBounds(),
    onSetCellRange: (anchor, focus) => host.cellRange.set(anchor, focus),
    onClearCellRange: () => host.cellRange.set(null),
    onPasteCells: (text, focused) => host.clipboard.handlePaste(text, focused),
    getTreeExpandAllState: () => host.hierarchy.getTreeExpandAllState(),
    onExpandAllTreeNodes: () => host.api.expandAllTreeNodes(),
    onCollapseAllTreeNodes: () => host.api.collapseAllTreeNodes(),
    onSetTreeNodeExpanded: (rowId, expanded) => host.api.setTreeNodeExpanded(rowId, expanded),
    getSortModel: () => host.sortModel,
    getFilterModel: () => host.filterModel,
    getQuickFilterText: () => host.quickFilterText,
    getLocale: () => host.options.locale,
    getGlobalSearchConfig: () => normalizeGlobalSearch(host.options.globalSearch, host.t),
    getColumnChooserEnabled: () => Boolean(host.options.columnChooser),
    getCsvExportEnabled: () => Boolean(host.options.csvExport),
    getExcelExportEnabled: () => Boolean(host.options.excelExport),
    getVirtualizationConfig: () => normalizeVirtualization(host.options.virtualization),
    getRowHeight: (node) => {
      const fn = host.options.getRowHeight;
      if (!fn || node.isGroupRow) return undefined;
      const h = fn({ data: node.data, node, api: host.api });
      return typeof h === 'number' && Number.isFinite(h) && h > 0 ? Math.round(h) : undefined;
    },
    hasRowHeightCallback: () => Boolean(host.options.getRowHeight),
    getRowHref: (node) => host.rowHref(node),
    getRowLinkColumnId: () => host.rowLinkColumnId(),
    onOpenRowInNewTab: (node) => {
      const href = host.rowHref(node);
      if (href) host.openInNewTab(href);
    },
    getRowHeightPx: () =>
      host.options.rowHeight ??
      (host.density === 'compact' ? 30 : host.density === 'comfortable' ? 44 : 40),
    getDetailRowHeight: () => host.options.detailRowHeight,
    getDetailCellRenderer: () => host.options.detailCellRenderer,
    isExpandOnRowClick: () => Boolean(host.options.masterDetail && host.options.expandOnRowClick),
    isRowMaster: (node) => host.isMasterRow(node),
    isRowExpanded: (rowId) => host.expandedRowIds.has(rowId),
    hasExpandedRows: () => host.expandedRowIds.size > 0,
    onToggleRowExpanded: (rowId) => host.api.toggleRowExpanded(rowId),
    getSelectionConfig: () => host.selectionController.getConfig(),
    getHeaderCheckboxState: () =>
      host.selectionController.getHeaderCheckboxState(host.getSelectionScopeNodes()),
    getPaginationState: () => host.rowModel.getPaginationState(),
    getPageSizeSelector: () =>
      host.options.paginationPageSizeSelector !== undefined
        ? host.options.paginationPageSizeSelector
        : [10, 25, 50, 100],
    getDistinctValues: (colId) => {
      const col = host.columnController.getColumn(colId);
      if (!col) return [];
      const fv = col.filterValues;
      if (Array.isArray(fv)) return fv;
      // The row model's cached list, not a copy: only the app's own function gets one
      const values = host.rowModel.getDistinctValues(col, host.api, Boolean(host.options.treeData));
      return typeof fv === 'function'
        ? fv({ values: [...values], colDef: col, api: host.api })
        : values;
    },
    getGroupKeyLabel: (node) => host.hierarchy.groupRowLabel(node),
    getMountAdapter: () => host.options.componentMountAdapter,
    getLoading: () => host.loading,
    getErrorMessage: () => host.errorMessage,
    getNoRowsMessage: () => host.options.noRowsMessage ?? host.t('noRows'),
    getNoMatchingRowsMessage: () => host.options.noMatchingRowsMessage ?? host.t('noMatchingRows'),
    isCellEditable: (node, colDef) => host.edit.isCellEditable(node, colDef),
    onQuickFilterInput: (text) => host.withSource('ui', () => host.api.setQuickFilter(text)),
    onToggleSort: (colId, multiSort) =>
      host.withSource('ui', () => host.api.toggleColumnSort(colId, multiSort)),
    onColumnFilterChange: (colId, model) =>
      host.withSource('ui', () => host.api.setColumnFilter(colId, model)),
    onClearAllFilters: () => host.withSource('ui', () => host.api.clearAllFilters()),
    onExportCsv: () => {
      const cfg = typeof host.options.csvExport === 'object' ? host.options.csvExport : undefined;
      return host.exporter.exportCsv(cfg);
    },
    onExportExcel: () => {
      const cfg =
        typeof host.options.excelExport === 'object' ? host.options.excelExport : undefined;
      // A failure is already logged; the renderer announces it and handles the rejection
      return exportExcel(host.exporter, cfg);
    },
    isExportOnlySelected: (kind) => {
      const cfg = kind === 'csv' ? host.options.csvExport : host.options.excelExport;
      return typeof cfg === 'object' && cfg !== null && Boolean(cfg.onlySelected);
    },
    onResetState: () => host.api.resetState(),
    onRetryServerSide: () => host.api.refreshServerSide(),
    onCommitCellEdit: (rowId, colId, value, textEditorType) =>
      host.edit.handleCommitCellEdit(rowId, colId, value, textEditorType),
    resolveCellEditor: (node, colDef) =>
      resolveCellEditor(node, colDef, {
        api: host.api,
        registry: host.options.cellEditors,
        mountAdapter: host.options.componentMountAdapter,
      }),
    onCopy: (rowIndex, colIndex) => host.clipboard.handleCopy(rowIndex, colIndex),
    onContextMenuCopy: (rowIndex, colIndex, withHeaders) =>
      host.clipboard.handleCopy(rowIndex, colIndex, { fromMenu: true, withHeaders }),
    getPluginToolbarItems: () => host.plugins.collectPluginToolbarItems(),
    getRowClasses: (node, rowIndex) => host.resolveRowClasses(node, rowIndex),
    isLoadingSkeleton: () => host.options.loadingSkeleton !== false,
    isAnimateRows: () => host.options.animateRows !== false,
    getRowDragBlockedReason: () => host.rowDragBlockedReason(),
    getViewLayout: () => {
      const c = host.options.cardLayout;
      const card = typeof c === 'object' ? c : {};
      const g = host.options.galleryLayout ?? {};
      return {
        mode: host.layout,
        breakpoint: c ? Math.max(0, card.breakpoint ?? 600) : null,
        fields: Math.max(0, Math.floor(card.fields ?? 5)),
        galleryFields: Math.max(0, Math.floor(g.fields ?? 3)),
        minCardWidth: Math.max(120, g.minCardWidth ?? 220),
        imageHeight: Math.max(40, g.imageHeight ?? 150),
        hierarchical: Boolean(host.options.treeData) || host.hierarchy.isRowGroupingActive(),
      };
    },
    getFilterPanelConfig: () => {
      const f = host.options.filterPanel;
      if (!f) return null;
      const cfg = typeof f === 'object' ? f : {};
      return { position: cfg.position ?? 'left', open: cfg.open ?? true };
    },
    getFilterPanelColumns: () => host.filterPanelColumns(),
    getFacetValues: (colIds) => host.computeFacetValues(colIds),
    getLayoutToggle: () => {
      const t = host.options.layoutToggle;
      if (!t) return null;
      return Array.isArray(t) ? t : ['table', 'gallery'];
    },
    getLayout: () => host.layout,
    onSetLayout: (layout) => host.api.setLayout(layout),
    onCardLayoutChange: (on) => {
      host.columnController.setForcePinningCollapsed(on);
    },
    onSetSortModel: (model) => host.withSource('ui', () => host.api.setSortModel(model)),
    onRowDragEnd: (rowId, fromIndex, toIndex) => host.handleRowDragEnd(rowId, fromIndex, toIndex),
    getCellRangeSummary: () =>
      host.options.cellSelectionSummary === false ? null : host.cellRange.computeSummary(),
    isCellRangeSummaryEnabled: () => host.cellRange.isSummaryEnabled(),
    getColumnInsights: (colId) =>
      host.options.columnMenuInsights === false ? null : host.computeColumnInsights(colId),
    isTruncatedTextTooltipEnabled: () => host.options.truncatedTextTooltip !== false,
    getContextMenuItems: (node, colDef, rowIndex) =>
      host.plugins.resolveContextMenuItems(node, colDef, rowIndex),
    onCellContextMenu: (node, colDef, rowIndex, event) => {
      const payload = {
        api: host.api,
        node,
        data: node.data,
        colDef,
        value: getRawCellValue(node, colDef, host.api),
        rowIndex,
        event,
      };
      host.emit('cellContextMenu', payload);
    },
    onUndo: () => host.api.undoCellEditing(),
    onRedo: () => host.api.redoCellEditing(),
    onRowClick: (node, event) => host.handleRowClick(node, event),
    onCellClick: (node, colDef, value, event) => {
      const payload = {
        api: host.api,
        node,
        data: node.data,
        colDef,
        value,
        rowIndex: node.rowIndex,
        event,
      };
      host.emit('cellClicked', payload);
    },
    onToggleRowSelection: (node, shiftKey) => host.handleToggleRowSelection(node, shiftKey),
    onToggleHeaderCheckbox: () => host.handleToggleHeaderCheckbox(),
    onResizeColumn: (colId, width, finished) =>
      host.withSource('ui', () => host.api.setColumnWidth(colId, width, finished)),
    onAutoSizeColumn: (colId) => host.withSource('ui', () => host.api.autoSizeColumn(colId)),
    onMoveColumn: (colId, toIndex, pinned) =>
      host.withSource('ui', () => host.api.moveColumn(colId, toIndex, pinned)),
    previewColumnMove: (colId, toIndex, pinned) =>
      host.columnController.previewMove(colId, toIndex, pinned),
    isPinningCollapsed: () => host.columnController.isPinningCollapsed(),
    onPinColumn: (colId, pinned) =>
      host.withSource('ui', () => host.api.setColumnPinned(colId, pinned)),
    onSetColumnVisible: (colId, visible) =>
      host.withSource('ui', () => host.api.setColumnVisible(colId, visible)),
    onSizeColumnsToFit: () => host.api.sizeColumnsToFit(),
    onGoToPage: (page) => host.api.goToPage(page),
    onSetPageSize: (size) => host.api.setPageSize(size),
    onVisibleRowsEnd: (lastVisibleRowIndex, rowCount) =>
      host.serverSide.handleVisibleRowsEnd(lastVisibleRowIndex, rowCount),
    wantsVisibleRowsEnd: () =>
      !host.destroyed &&
      (host.serverSide.loadsMoreOnScroll() ||
        (!host.options.pagination &&
          host.rowModel.getMode() === 'clientSide' &&
          (Boolean(host.options.onRowsNearEnd) || host.eventBus.hasListeners('rowsNearEnd')))),
    onRetryLoadMore: () => host.serverSide.loadMoreRows(),
    onViewportResize: () => {
      // The width columns can fill: without the pinned zones' borders and a scrollbar
      const width = host.renderer.getColumnFitWidth();
      const { widthsChanged, zonesChanged } = host.columnController.setViewportWidth(width);
      if (zonesChanged) {
        host.renderer.renderAll();
      } else if (widthsChanged) {
        host.renderer.updateColumnWidthsOnly();
      }
    },
  };
}
