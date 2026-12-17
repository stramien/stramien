/**
 * `@stramien/core/modular`: the grid with its optional features opt-in (finding C77).
 *
 * `createGridCore(container, options, modules)` makes a grid that runs only the feature modules
 * it is given, so a bundler can leave the others out. `createGrid` from `@stramien/core` stays
 * the full-featured grid. Both return the same `GridApi`. A method or an option of a module the
 * grid was created without does nothing, and warns once in development (see
 * core/missing-features.ts).
 *
 * This entry exports the same public types and helpers as `@stramien/core`, re-exported from
 * their own source files. It never imports index.ts, core/create-grid.ts or features/all.ts:
 * those pull in `createGrid` and every module, which is what this entry leaves out.
 *
 * @packageDocumentation
 */
import type { GridApi, GridOptions } from './api/types.js';
import type { GridModule } from './core/grid-module.js';
import { GridCore } from './core/st-grid.js';

export type {
  AggFunc,
  AggFuncParams,
  AutoGroupColumnDef,
  BuiltInAggFunc,
  CardLayoutConfig,
  CellClassParams,
  CellClickedEvent,
  CellContextMenuEvent,
  CellEditorComponentParams,
  CellEditorOption,
  CellEditorParams,
  CellEditorSelectorParams,
  CellEditorSpec,
  CellEditorType,
  CellRange,
  CellRangeParams,
  CellRangeSummary,
  CellRenderer,
  CellRendererParams,
  CellSelectionChangedEvent,
  CellSelectionConfig,
  CellTone,
  CellTooltipParams,
  CellValidatorParams,
  CellValueChangedEvent,
  ColDef,
  ColGroupDef,
  ColSpanParams,
  ColumnDefItem,
  ColumnFilterModel,
  ColumnInsights,
  ColumnMovedEvent,
  ColumnPinnedEvent,
  ColumnResizedEvent,
  ColumnStateItem,
  ColumnTypeDef,
  ColumnVisibilityChangedEvent,
  ComponentMountAdapter,
  ContextMenuBuiltInItem,
  ContextMenuItem,
  ContextMenuItemDef,
  ContextMenuParams,
  CsvExportParams,
  CursorDatasource,
  CursorGetRowsRequest,
  CursorGetRowsResult,
  CustomFilterDef,
  DateFilterCondition,
  DateFilterModel,
  DateFilterOperator,
  DetailCellRenderer,
  DetailCellRendererParams,
  EditableParams,
  ExcelExportParams,
  FillHandleOptions,
  FillOperationParams,
  FilterChangedEvent,
  FilterJoin,
  FilterModel,
  FilterPanelConfig,
  FilterType,
  FindChangedEvent,
  FindMatch,
  GalleryLayoutConfig,
  GetContextMenuItemsParams,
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
  GridReadyEvent,
  GridState,
  GridThemeMode,
  HeaderGroupMeta,
  LocaleTextChangedEvent,
  ModelUpdatedEvent,
  MountedComponentHandle,
  NumberFilterCondition,
  NumberFilterModel,
  NumberFilterOperator,
  PaginationChangedEvent,
  PaginationState,
  PartialGridState,
  PinnedDirection,
  PinnedSummaryConfig,
  PivotChangedEvent,
  QuickFilterTextParams,
  RefreshCellsParams,
  ResolvedColDef,
  ResponsivePinningConfig,
  RowClassParams,
  RowClickedEvent,
  RowDataTransaction,
  RowDataTransactionResult,
  RowDetailToggledEvent,
  RowDragEndEvent,
  RowHeightParams,
  RowHrefParams,
  RowModelType,
  RowNode,
  RowNumbersOptions,
  RowSelectionConfig,
  RowsNearEndEvent,
  ScrollAlign,
  SelectionChangedEvent,
  ServerSideDatasource,
  ServerSideGetRowsRequest,
  ServerSideGetRowsResult,
  SetFilterModel,
  SortChangedEvent,
  SortDirection,
  SortModelItem,
  StateChangedEvent,
  TextFilterCondition,
  TextFilterModel,
  TextFilterOperator,
  ThemeChangedEvent,
  TreeExpandAllControl,
  TreeExpansionChangedEvent,
  TreeExpansionChangeSource,
  TreeNodeToggledEvent,
  TreeToggleLabelParams,
  ValueFormatterParams,
  ValueGetterParams,
  ValueParserParams,
  ValueSetterParams,
  VanillaCellEditorFn,
  VanillaCellEditorInstance,
  VanillaCellRendererFn,
  VanillaDetailCellRendererFn,
  VirtualizationConfig,
} from './api/types.js';
export { isColGroupDef } from './api/types.js';
export { colDef } from './columns/col-def.js';
export {
  type ActionButtonDef,
  type ActionButtonParams,
  type ActionButtonTone,
  type ActionButtonVariant,
  type ActionsColumnOptions,
  actionsColumn,
  type BadgeColumnOptions,
  type BadgeStyleConfig,
  type BadgeTone,
  type BarColumnOptions,
  type BarColumnThresholds,
  type BooleanColumnOptions,
  type BuiltInActionIcon,
  badgeColumn,
  barColumn,
  booleanColumn,
  type CurrencyColumnOptions,
  createBuiltInColumnTypes,
  currencyColumn,
  type ImageColumnOptions,
  imageColumn,
  markVanillaRenderer,
  type NumberColumnOptions,
  numberColumn,
  type PercentColumnOptions,
  percentColumn,
  type RatingColumnOptions,
  type RelativeTimeColumnOptions,
  ratingColumn,
  relativeTimeColumn,
  type SparklineColumnOptions,
  sparklineColumn,
  type ToneColumnOptions,
  toneColumn,
  VANILLA_RENDERER_SYMBOL,
} from './columns/column-types.js';
export {
  type InferColumnDefsOptions,
  inferColumnDefs,
} from './columns/infer-columns.js';
/** The type of an optional feature module, as `createGridCore` and the adapters' `modules` take it. */
export type { GridModule } from './core/grid-module.js';
export {
  buildCsvString,
  buildHtmlTable,
  buildTsvString,
  downloadCsvFile,
} from './export/csv-exporter.js';
export { cardLayoutModule } from './features/card-layout.js';
export { cellEditingModule } from './features/cell-editing.js';
export { cellSelectionModule } from './features/cell-selection.js';
export { columnMenuModule } from './features/column-menu.js';
export { contextMenuModule } from './features/context-menu.js';
export { excelExportModule } from './features/excel-export.js';
export { fillHandleModule } from './features/fill-handle.js';
export {
  filterPanelModule,
  filterPopoverModule,
  floatingFiltersModule,
} from './features/filter-ui.js';
export { findModule } from './features/find.js';
export { groupBarModule } from './features/group-bar.js';
export { inferColumnsModule } from './features/infer-columns.js';
export { masterDetailModule } from './features/master-detail.js';
export { paginationModule } from './features/pagination.js';
export { pivotModule } from './features/pivot.js';
export { rowDragModule } from './features/row-drag.js';
export { serverSideModule } from './features/server-side.js';
export {
  type CompleteLocaleText,
  DEFAULT_LOCALE_TEXT,
  formatLocaleText,
  type LocaleText,
  type LocaleTextKey,
  type LocaleTextParams,
  type LocaleTextValue,
  plural,
} from './i18n/locale-text.js';
export {
  BLANK_SET_KEY,
  filterRowNodes,
  getFormattedCellValue,
  getRawCellValue,
  matchesColumnFilter,
  resolveColumnFilterType,
  setFilterKey,
} from './pipeline/filter-engine.js';
export type { FormatCellValueOptions } from './values/cell-value.js';

/**
 * Creates a grid in `container` that runs the feature modules in `modules` and no others.
 *
 * An optional feature that is a module is left out unless it is passed here. A module listed
 * twice is set up once, and a module comes after the modules it requires. The modules are listed
 * under "Smaller bundles" in node_modules/@stramien/core/README.md; llms.txt next to it maps the
 * rest of the docs, which ship in the package.
 *
 * @param container The element the grid renders into.
 * @param options The grid options, as for `createGrid`.
 * @param modules The optional features this grid runs. None by default.
 * @returns The grid api.
 */
export function createGridCore<TData = Record<string, unknown>>(
  container: HTMLElement,
  options: GridOptions<TData>,
  modules: readonly GridModule<TData>[] = [],
): GridApi<TData> {
  return new GridCore<TData>(container, options, modules).api;
}
