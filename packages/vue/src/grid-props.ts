/**
 * The grid options and events of the Vue component: the options it passes on to the grid
 * (OPTION_KEYS), its props (gridProps) and its emits (gridEmits). The public prop and emit
 * types in StramienGrid.ts take their names from these tables.
 */
import type {
  CellClickedEvent,
  CellContextMenuEvent,
  CellSelectionChangedEvent,
  CellValueChangedEvent,
  ColDef,
  ColumnDefItem,
  ColumnMovedEvent,
  ColumnPinnedEvent,
  ColumnResizedEvent,
  ColumnTypeDef,
  ColumnVisibilityChangedEvent,
  CsvExportParams,
  CursorDatasource,
  DetailCellRenderer,
  ExcelExportParams,
  FilterChangedEvent,
  FilterModel,
  FindChangedEvent,
  GlobalSearchConfig,
  GridDensity,
  GridOptions,
  GridPlugin,
  GridReadyEvent,
  GridThemeMode,
  LocaleTextChangedEvent,
  ModelUpdatedEvent,
  PaginationChangedEvent,
  PartialGridState,
  PinnedSummaryConfig,
  PivotChangedEvent,
  ResponsivePinningConfig,
  RowClickedEvent,
  RowDetailToggledEvent,
  RowDragEndEvent,
  RowModelType,
  RowNode,
  RowSelectionConfig,
  RowsNearEndEvent,
  SelectionChangedEvent,
  ServerSideDatasource,
  SortChangedEvent,
  SortModelItem,
  StateChangedEvent,
  ThemeChangedEvent,
  TreeExpandAllControl,
  TreeExpansionChangedEvent,
  TreeNodeToggledEvent,
  VirtualizationConfig,
} from '@stramien/core';
import type { PropType } from 'vue';

export const OPTION_KEYS = [
  'rowData',
  'columnDefs',
  'defaultColDef',
  'columnTypes',
  'rowModelType',
  'serverSideDatasource',
  'masterDetail',
  'rowNumbers',
  'findSearchValue',
  'find',
  'detailRowHeight',
  'detailCellRenderer',
  'expandOnRowClick',
  'treeData',
  'treeColumnId',
  'autoGroupColumn',
  'groupDefaultExpanded',
  'treeShowChildCount',
  'treeIndentPx',
  'treeToggleLabel',
  'treeExpandAllControl',
  'groupHideGroupedColumns',
  'rowGroupPanelShow',
  'pivotMode',
  'pivotRowTotals',
  'pivotMaxColumns',
  'pivotPanelShow',
  'pinnedTopRowData',
  'pinnedBottomRowData',
  'pinnedBottomSummary',
  'globalSearch',
  'quickFilterText',
  'columnChooser',
  'csvExport',
  'excelExport',
  'rowSelection',
  'pagination',
  'paginationPageSize',
  'paginationPageSizeSelector',
  'virtualization',
  'responsivePinning',
  'cellEditors',
  'singleClickEdit',
  'undoRedoCellEditing',
  'undoRedoCellEditingLimit',
  'initialState',
  'initialSortModel',
  'initialFilterModel',
  'heightMode',
  'maxHeight',
  'stickyHeader',
  'rowHeight',
  'fitColumns',
  'getRowHeight',
  'getRowHref',
  'allowedUrlSchemes',
  'getRowClass',
  'isExternalFilterPresent',
  'doesExternalFilterPass',
  'rowClassRules',
  'truncatedTextTooltip',
  'columnMenuInsights',
  'copyHtml',
  'clipboardSanitizeFormulas',
  'searchSyntax',
  'locale',
  'cellSelectionSummary',
  'loadingSkeleton',
  'animateRows',
  'rowDragManaged',
  'cardLayout',
  'layout',
  'galleryLayout',
  'layoutToggle',
  'filterPanel',
  'contextMenu',
  'getContextMenuItems',
  'asyncTransactionWaitMillis',
  'rowsNearEndThreshold',
  'headerHeight',
  'theme',
  'density',
  'enableCellChangeFlash',
  'ariaLabel',
  'noRowsMessage',
  'noMatchingRowsMessage',
  'localeText',
  'cellSelection',
  'loading',
  'plugins',
] as const;

/**
 * Props of the runtime component. The public prop types ({@link StramienGridProps}) take their
 * names from this table, not from the `defineComponent` result, so the published `.d.ts` does
 * not depend on the shape of Vue's `DefineComponent` type, which changes between minor releases.
 */
export const gridProps = {
  rowData: { type: Array as PropType<any[]>, default: () => [] },
  // Left out (undefined): the grid picks columns from the data
  columnDefs: { type: Array as PropType<ColumnDefItem<any>[]>, default: undefined },
  defaultColDef: { type: Object as PropType<Partial<ColDef<any, any>>>, default: undefined },
  columnTypes: {
    type: Object as PropType<Record<string, ColumnTypeDef<any>>>,
    default: undefined,
  },
  getRowId: {
    type: Function as PropType<(params: { data: any; index: number }) => string>,
    default: undefined,
  },
  rowModelType: { type: String as PropType<RowModelType>, default: undefined },
  serverSideDatasource: {
    type: Object as PropType<ServerSideDatasource<any> | CursorDatasource<any> | null>,
    default: undefined,
  },
  masterDetail: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  rowNumbers: {
    type: [Boolean, Object] as PropType<GridOptions<any>['rowNumbers']>,
    default: undefined,
  },
  findSearchValue: { type: String as PropType<string | undefined>, default: undefined },
  find: {
    type: [Boolean, Object] as PropType<GridOptions<any>['find']>,
    default: undefined,
  },
  isRowMaster: {
    type: Function as PropType<(data: any, node: RowNode<any>) => boolean>,
    default: undefined,
  },
  detailRowHeight: { type: Number, default: undefined },
  detailCellRenderer: {
    type: [Function, Object] as PropType<DetailCellRenderer<any>>,
    default: undefined,
  },
  expandOnRowClick: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  treeData: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  getDataPath: {
    type: Function as PropType<(data: any) => string[]>,
    default: undefined,
  },
  treeColumnId: { type: String, default: undefined },
  // An explicit undefined default: Vue would cast an absent Boolean prop to false (off)
  autoGroupColumn: {
    type: [Boolean, Object] as PropType<GridOptions<any>['autoGroupColumn']>,
    default: undefined,
  },
  groupDefaultExpanded: { type: Number, default: undefined },
  treeShowChildCount: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  treeIndentPx: { type: Number, default: undefined },
  treeToggleLabel: {
    type: Function as PropType<GridOptions<any>['treeToggleLabel']>,
    default: undefined,
  },
  treeExpandAllControl: {
    type: [Boolean, String] as PropType<TreeExpandAllControl | undefined>,
    default: undefined,
  },
  groupHideGroupedColumns: {
    type: Boolean as PropType<boolean | undefined>,
    default: undefined,
  },
  pivotMode: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  pivotRowTotals: {
    type: String as PropType<'before' | 'after' | undefined>,
    default: undefined,
  },
  pivotMaxColumns: { type: Number as PropType<number | undefined>, default: undefined },
  rowGroupPanelShow: {
    type: String as PropType<'always' | 'onlyWhenGrouping' | 'never' | undefined>,
    default: undefined,
  },
  pivotPanelShow: {
    type: String as PropType<'always' | 'onlyWhenPivoting' | 'never' | undefined>,
    default: undefined,
  },
  pinnedTopRowData: { type: Array as PropType<any[]>, default: undefined },
  pinnedBottomRowData: { type: Array as PropType<any[]>, default: undefined },
  pinnedBottomSummary: {
    type: [Boolean, Object] as PropType<boolean | PinnedSummaryConfig>,
    default: undefined,
  },
  globalSearch: {
    type: [Boolean, Object] as PropType<boolean | GlobalSearchConfig>,
    default: undefined,
  },
  quickFilterText: { type: String, default: undefined },
  columnChooser: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  csvExport: {
    type: [Boolean, Object] as PropType<boolean | CsvExportParams>,
    default: undefined,
  },
  excelExport: {
    type: [Boolean, Object] as PropType<boolean | ExcelExportParams>,
    default: undefined,
  },
  rowSelection: {
    type: [String, Object, Boolean] as PropType<
      'single' | 'multiple' | RowSelectionConfig<any> | false
    >,
    default: undefined,
  },
  pagination: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  paginationPageSize: { type: Number, default: undefined },
  paginationPageSizeSelector: {
    type: [Array, Boolean] as PropType<number[] | false>,
    default: undefined,
  },
  virtualization: {
    type: [Boolean, Object] as PropType<boolean | VirtualizationConfig>,
    default: undefined,
  },
  responsivePinning: {
    type: [Boolean, Object] as PropType<boolean | ResponsivePinningConfig>,
    default: undefined,
  },
  cellEditors: {
    type: Object as PropType<Record<string, unknown> | undefined>,
    default: undefined,
  },
  singleClickEdit: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  undoRedoCellEditing: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  undoRedoCellEditingLimit: { type: Number, default: undefined },
  initialState: { type: Object as PropType<PartialGridState>, default: undefined },
  initialSortModel: { type: Array as PropType<SortModelItem[]>, default: undefined },
  initialFilterModel: { type: Object as PropType<FilterModel>, default: undefined },
  heightMode: {
    type: String as PropType<'fill' | 'content' | undefined>,
    default: undefined,
  },
  maxHeight: { type: String, default: undefined },
  stickyHeader: {
    type: [Boolean, Object] as PropType<boolean | { top?: string } | undefined>,
    default: undefined,
  },
  rowHeight: { type: Number, default: undefined },
  fitColumns: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  getRowHeight: {
    type: Function as PropType<GridOptions<any>['getRowHeight']>,
    default: undefined,
  },
  getRowHref: {
    type: Function as PropType<GridOptions<any>['getRowHref']>,
    default: undefined,
  },
  allowedUrlSchemes: { type: Array as PropType<string[]>, default: undefined },
  getRowClass: {
    type: Function as PropType<GridOptions<any>['getRowClass']>,
    default: undefined,
  },
  isExternalFilterPresent: {
    type: Function as PropType<GridOptions<any>['isExternalFilterPresent']>,
    default: undefined,
  },
  doesExternalFilterPass: {
    type: Function as PropType<GridOptions<any>['doesExternalFilterPass']>,
    default: undefined,
  },
  rowClassRules: {
    type: Object as PropType<GridOptions<any>['rowClassRules']>,
    default: undefined,
  },
  truncatedTextTooltip: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  contextMenu: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  columnMenuInsights: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  copyHtml: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  clipboardSanitizeFormulas: {
    type: Boolean as PropType<boolean | undefined>,
    default: undefined,
  },
  searchSyntax: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  locale: { type: String as PropType<string | undefined>, default: undefined },
  cellSelectionSummary: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  loadingSkeleton: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  animateRows: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  rowDragManaged: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  cardLayout: {
    type: [Boolean, Object] as PropType<GridOptions<any>['cardLayout']>,
    default: undefined,
  },
  layout: { type: String as PropType<GridOptions<any>['layout']>, default: undefined },
  galleryLayout: {
    type: Object as PropType<GridOptions<any>['galleryLayout']>,
    default: undefined,
  },
  layoutToggle: {
    type: [Boolean, Array] as PropType<GridOptions<any>['layoutToggle']>,
    default: undefined,
  },
  filterPanel: {
    type: [Boolean, Object] as PropType<GridOptions<any>['filterPanel']>,
    default: undefined,
  },
  getContextMenuItems: {
    type: Function as PropType<GridOptions<any>['getContextMenuItems']>,
    default: undefined,
  },
  asyncTransactionWaitMillis: { type: Number, default: undefined },
  rowsNearEndThreshold: { type: Number, default: undefined },
  headerHeight: { type: Number, default: undefined },
  theme: { type: String as PropType<GridThemeMode>, default: undefined },
  density: { type: String as PropType<GridDensity>, default: undefined },
  enableCellChangeFlash: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  ariaLabel: { type: String, default: undefined },
  noRowsMessage: { type: String, default: undefined },
  noMatchingRowsMessage: { type: String, default: undefined },
  localeText: { type: Object as PropType<GridOptions<any>['localeText']>, default: undefined },
  cellSelection: {
    type: [Boolean, Object] as PropType<GridOptions<any>['cellSelection']>,
    default: undefined,
  },
  loading: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  plugins: { type: Array as PropType<GridPlugin<any>[]>, default: undefined },
};

/** Emits of the runtime component; {@link StramienGridEmits} takes its event names from here. */
export const gridEmits = {
  gridReady: (_e: GridReadyEvent<any>) => true,
  rowClicked: (_e: RowClickedEvent<any>) => true,
  cellClicked: (_e: CellClickedEvent<any>) => true,
  cellContextMenu: (_e: CellContextMenuEvent<any>) => true,
  cellValueChanged: (_e: CellValueChangedEvent<any, any>) => true,
  selectionChanged: (_e: SelectionChangedEvent<any>) => true,
  sortChanged: (_e: SortChangedEvent<any>) => true,
  filterChanged: (_e: FilterChangedEvent<any>) => true,
  columnResized: (_e: ColumnResizedEvent<any>) => true,
  columnMoved: (_e: ColumnMovedEvent<any>) => true,
  columnPinned: (_e: ColumnPinnedEvent<any>) => true,
  columnVisibilityChanged: (_e: ColumnVisibilityChangedEvent<any>) => true,
  paginationChanged: (_e: PaginationChangedEvent<any>) => true,
  stateChanged: (_e: StateChangedEvent<any>) => true,
  rowDetailToggled: (_e: RowDetailToggledEvent<any>) => true,
  treeNodeToggled: (_e: TreeNodeToggledEvent<any>) => true,
  treeExpansionChanged: (_e: TreeExpansionChangedEvent<any>) => true,
  pivotChanged: (_e: PivotChangedEvent<any>) => true,
  findChanged: (_e: FindChangedEvent<any>) => true,
  cellSelectionChanged: (_e: CellSelectionChangedEvent<any>) => true,
  rowsNearEnd: (_e: RowsNearEndEvent<any>) => true,
  rowDragEnd: (_e: RowDragEndEvent<any>) => true,
  modelUpdated: (_e: ModelUpdatedEvent<any>) => true,
  themeChanged: (_e: ThemeChangedEvent<any>) => true,
  localeTextChanged: (_e: LocaleTextChangedEvent<any>) => true,
};

/** Names of the grid option props (`rowData`, `columnDefs`, ...), taken from the props table. */
export type GridPropKey = keyof typeof gridProps;

/** Event handler props (`onGridReady`, `onCellClicked`, ...), taken from the emits table. */
export type GridEventPropKey = `on${Capitalize<keyof typeof gridEmits>}`;

/**
 * Grid options the component has neither a prop nor an event for. `_AssertNever` keeps it
 * empty: a GridOptions key added to core fails the typecheck until gridProps or gridEmits has
 * it. componentMountAdapter is the component's own (it mounts Vue renderers).
 */
type UnwiredGridOption = Exclude<
  keyof GridOptions<any>,
  GridPropKey | GridEventPropKey | 'componentMountAdapter'
>;
type _AssertNever<T extends never> = T;
type _EveryGridOptionWired = _AssertNever<UnwiredGridOption>;
