import type { LocaleText } from '../i18n/locale-text.js';

export type PinnedDirection = 'left' | 'right' | null;

export type SortDirection = 'asc' | 'desc';

export interface SortModelItem {
  colId: string;
  sort: SortDirection;
}

export type FilterType = 'text' | 'number' | 'date' | 'set';

export type TextFilterOperator =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEqual'
  | 'startsWith'
  | 'endsWith'
  | 'blank'
  | 'notBlank';

export type NumberFilterOperator =
  | 'equals'
  | 'notEqual'
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'greaterThan'
  | 'greaterThanOrEqual'
  | 'inRange'
  | 'blank'
  | 'notBlank';

export type DateFilterOperator = 'equals' | 'before' | 'after' | 'inRange' | 'blank' | 'notBlank';

/** Passed to a column's `colSpan` function. */
export interface ColSpanParams<TData = Record<string, unknown>, TValue = unknown> {
  node: RowNode<TData>;
  data: TData;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

/** Settings of the row number column (`rowNumbers`). */
export interface RowNumbersOptions {
  /** Width in pixels. By default it grows with the number of digits of the row count. */
  width?: number;
  /** Clicking a number does not select the row's cells (with `cellSelection`). */
  suppressCellSelectionIntegration?: boolean;
}

/** How a filter's second condition combines with the first. */
export type FilterJoin = 'and' | 'or';

/** One condition of a text filter. */
export interface TextFilterCondition {
  operator: TextFilterOperator;
  value?: string;
}

/** One condition of a number filter. */
export interface NumberFilterCondition {
  operator: NumberFilterOperator;
  value?: number | null;
  valueTo?: number | null;
}

/**
 * One condition of a date filter. A value is a day (`YYYY-MM-DD`), which stands for the whole
 * day, or a day with a time (`YYYY-MM-DDTHH:mm`, local time), which stands for that minute:
 * `equals` matches any moment in it, `before` and `after` the moments outside it, and
 * `inRange` includes both ends. The two ends of a range may differ in this.
 */
export interface DateFilterCondition {
  operator: DateFilterOperator;
  value?: string | null;
  valueTo?: string | null;
}

/**
 * A text filter: its first condition, and optionally a second one (`condition2`) that
 * `join` combines with it (`'and'` by default). An incomplete second condition (no value
 * where its operator needs one) is ignored.
 */
export interface TextFilterModel extends TextFilterCondition {
  filterType: 'text';
  join?: FilterJoin;
  condition2?: TextFilterCondition;
}

/** A number filter, with an optional second condition (see {@link TextFilterModel}). */
export interface NumberFilterModel extends NumberFilterCondition {
  filterType: 'number';
  join?: FilterJoin;
  condition2?: NumberFilterCondition;
}

/** A date filter, with an optional second condition (see {@link TextFilterModel}). */
export interface DateFilterModel extends DateFilterCondition {
  filterType: 'date';
  join?: FilterJoin;
  condition2?: DateFilterCondition;
}

export interface SetFilterModel {
  filterType: 'set';
  values: string[];
}

export type ColumnFilterModel =
  | TextFilterModel
  | NumberFilterModel
  | DateFilterModel
  | SetFilterModel;

export type FilterModel = Record<string, ColumnFilterModel>;

export interface RowNode<TData = Record<string, unknown>> {
  id: string;
  data: TData;
  sourceIndex: number;
  rowIndex: number;
  selected: boolean;
  /**
   * Zero-based nesting depth when `treeData` or row grouping is active (`0` for root rows).
   * The fields below are set in both modes and cleared when neither is active.
   */
  treeLevel?: number;
  /** Parent node ID (`null` for root rows). */
  parentId?: string | null;
  /**
   * Hierarchy path segments for this row. With row grouping: the group keys of its ancestors
   * followed by the row's own id for a data row (a group row's path ends at its own key).
   */
  treePath?: string[];
  /** True when this row has one or more child rows. */
  hasChildren?: boolean;
  /** Number of direct child rows. */
  childCount?: number;
  /** Total number of real descendant rows under this node. */
  descendantCount?: number;
  /** True when this branch is currently expanded. */
  expanded?: boolean;
  /**
   * True for synthesized group rows: tree data path segments without a backing row, and the
   * group rows of row grouping.
   */
  isGroupRow?: boolean;
  /**
   * Group rows only: the aggregate of every column with an `aggFunc`, by column id, whether
   * the column reads a `field` or a `valueGetter`. This is the value the group row shows,
   * sorts by and exports for that column. A column's `valueGetter` is never called for a
   * group row, so a computed column without an `aggFunc` is empty there.
   */
  aggData?: Record<string, unknown>;
  /**
   * Group rows only: by column id, the values of the grouped columns down to this row's
   * level (row grouping) and this row's key in the tree column.
   */
  groupData?: Record<string, unknown>;
  /**
   * Segment label for this tree node (the last entry in `treePath`). For a row grouping group
   * row, the group key: the grouped column's displayed text, or `'(Blank)'` for empty values.
   * A `dataType: 'number'` column without a `valueFormatter` keys on the raw number
   * (`'12345.678'`), which the group row shows in the grid's `locale`.
   */
  treeGroupKey?: string;
}

export interface TreeToggleLabelParams<TData = Record<string, unknown>> {
  node: RowNode<TData>;
  data: TData;
  /** The tree cell's displayed text (the path segment for group rows). */
  label: string;
  expanded: boolean;
  api: GridApi<TData>;
}

export interface ValueGetterParams<TData = Record<string, unknown>> {
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, unknown>;
  api: GridApi<TData>;
}

/** Params of `ColDef.getQuickFilterText`: the row, plus the cell's value from `field` or `valueGetter`. */
export interface QuickFilterTextParams<TData = Record<string, unknown>, TValue = unknown>
  extends ValueGetterParams<TData> {
  value: TValue;
}

/**
 * Where `ensureRowVisible` / `ensureIndexVisible` put the row: `'auto'` scrolls as little as
 * needed (not at all when the row is already in view), the others align it with the top,
 * middle or bottom of what the body shows.
 */
export type ScrollAlign = 'auto' | 'start' | 'center' | 'end';

/** Params of `GridOptions.getRowHref`. */
export interface RowHrefParams<TData = Record<string, unknown>> {
  data: TData;
  node: RowNode<TData>;
  api: GridApi<TData>;
}

/** Params of `GridOptions.getRowHeight`. */
export interface RowHeightParams<TData = Record<string, unknown>> {
  data: TData;
  node: RowNode<TData>;
  api: GridApi<TData>;
}

/** Params of `GridOptions.getRowClass` and the functions in `GridOptions.rowClassRules`. */
export interface RowClassParams<TData = Record<string, unknown>> {
  data: TData;
  node: RowNode<TData>;
  /** Displayed position of the row (on the current page with pagination). */
  rowIndex: number;
  api: GridApi<TData>;
}

/** Params of a `ColDef.tooltip` function. */
export interface CellTooltipParams<TData = Record<string, unknown>, TValue = unknown> {
  value: TValue;
  formattedValue: string;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

/** What a context menu was opened on: a body cell. */
export interface ContextMenuParams<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  colDef: ResolvedColDef<TData, unknown>;
  value: unknown;
  rowIndex: number;
}

/** Totals of the selected block of cells (`cellSelectionSummary`, `api.getCellRangeSummary`). */
export interface CellRangeSummary {
  /** Cells in the block with a value (not `null`, `undefined` or `''`). */
  count: number;
  /**
   * Cells with a number (sum, average, lowest and highest count these): a finite number, or
   * text that is one (`'12'`), as for the built-in `aggFunc`s. Blank text is not 0.
   */
  numberCount: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
  /**
   * The same, formatted: like the column when all numbers come from one column (or columns
   * with the same formatter), else as plain numbers.
   */
  formatted: { sum?: string; avg?: string; min?: string; max?: string };
}

export interface CardLayoutConfig {
  /** Below this grid width (px) rows show as cards. Default 600. */
  breakpoint?: number;
  /** Columns after the title shown in a card. Default 5. */
  fields?: number;
}

/** What a column holds, as shown at the top of its column menu (`columnMenuInsights`). */
export interface ColumnInsights {
  /** Rows counted (data rows that pass the filters). */
  rowCount: number;
  /** Rows with no value (empty text, `null`, `undefined`). */
  emptyCount: number;
  /** Distinct non-empty values. */
  distinctCount: number;
  /**
   * For number and date columns (at least 90% of the values are numbers or dates; numeric
   * text such as `'12'` counts as a number, as for the built-in `aggFunc`s): lowest, highest
   * and (numbers) average, formatted.
   */
  min?: string;
  max?: string;
  avg?: string;
  /** Whether filters or the global search limit the rows counted. */
  filtered: boolean;
}

/** Built-in context menu items. */
export type ContextMenuBuiltInItem =
  | 'copy'
  | 'copyWithHeaders'
  | 'exportCsv'
  | 'exportExcel'
  | 'separator';

/** An item of your own in the context menu. */
export interface ContextMenuItem<TData = Record<string, unknown>> {
  label: string;
  /** Runs when the item is chosen; the menu closes first. */
  action: (params: ContextMenuParams<TData>) => void;
  /** Shown greyed out, and cannot be chosen. */
  disabled?: boolean;
  /** Red text, for actions such as delete. */
  danger?: boolean;
  /** Hint shown at the right, e.g. `'⌘C'`. Display only: it does not bind the key. */
  shortcut?: string;
}

export type ContextMenuItemDef<TData = Record<string, unknown>> =
  | ContextMenuBuiltInItem
  | ContextMenuItem<TData>;

/** Params of `GridOptions.getContextMenuItems`. */
export interface GetContextMenuItemsParams<TData = Record<string, unknown>>
  extends ContextMenuParams<TData> {
  /** The items the menu shows without `getContextMenuItems`, to extend or reorder. */
  defaultItems: ContextMenuBuiltInItem[];
}

/** Toolbar button contributed by a `GridPlugin`. */
export interface GridPluginToolbarItem {
  /** Unique among the toolbar items of all plugins; the button keeps it across renders. */
  id: string;
  label: string;
  /** For a toggle button: whether it is on (`aria-pressed`). Leave out for a plain button. */
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** What a plugin gets from the grid in `GridPlugin.setup()`. */
export interface GridPluginHost<TData = Record<string, unknown>> {
  readonly api: GridApi<TData>;
  /** The grid's root element (`.st-grid`): a panel appended here sits below the rows. */
  readonly rootEl: HTMLElement;
  /** The row of the table and its side panels: a panel appended here sits beside the rows. */
  readonly mainEl: HTMLElement;
  /** Renders the toolbar again, after what `getToolbarItems()` returns has changed. */
  refreshToolbar: () => void;
}

/** A plugin at work in one grid, as returned by `GridPlugin.setup()`. Every member is optional. */
export interface GridPluginInstance<TData = Record<string, unknown>> {
  /**
   * Items for the context menu of a cell. They come after the grid's own items or those of
   * `getContextMenuItems`, and they turn the menu on for a grid that has `contextMenu` unset
   * (not for `contextMenu: false`, and not where `getContextMenuItems` returns no items).
   */
  getContextMenuItems?: (params: ContextMenuParams<TData>) => ContextMenuItemDef<TData>[];
  /** Buttons for the grid's toolbar, read on every toolbar render. */
  getToolbarItems?: () => GridPluginToolbarItem[];
  /** Called with the new plugin object when one with the same `id` is passed again. */
  update?: (plugin: GridPlugin<TData>) => void;
  /** Called when the plugin is removed or the grid is destroyed. */
  destroy?: () => void;
}

/**
 * An extension of the grid, passed in `GridOptions.plugins` or to `api.registerPlugin()`.
 * A grid runs one instance per `id`.
 */
export interface GridPlugin<TData = any> {
  readonly id: string;
  /** Runs once per grid. A `setup` that throws is logged and the plugin is left out. */
  setup: (host: GridPluginHost<TData>) => GridPluginInstance<TData> | undefined;
}

/** Which cells `api.refreshCells` renders again; leave both out for every rendered cell. */
export interface RefreshCellsParams {
  /** Column ids. */
  columns?: string[];
  /** Row ids (as from `getRowId`). */
  rowIds?: string[];
}

export interface ValueFormatterParams<TData = Record<string, unknown>, TValue = unknown> {
  value: TValue;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

/** Semantic color of a cell value (`ColDef.cellTone`), the same set as `badgeColumn` tones. */
export type CellTone = 'success' | 'info' | 'warning' | 'danger' | 'purple' | 'neutral';

export interface CellClassParams<TData = Record<string, unknown>, TValue = unknown> {
  value: TValue;
  formattedValue: string;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

export interface CellRendererParams<TData = Record<string, unknown>, TValue = unknown> {
  value: TValue;
  formattedValue: string;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
  eGridCell: HTMLElement;
  /**
   * The column's resolved `cellSubtitle` for this cell (`''` when it has none). The default
   * renderer draws it; custom renderers and templates can place it themselves.
   */
  subtitle?: string;
}

export interface MountedComponentHandle {
  /**
   * Optional: re-renders the mounted component with new params (the row's data changed),
   * keeping its local state. Without it, the grid destroys and mounts the component again.
   * Handles returned by `mountDetail` receive `DetailCellRendererParams`.
   */
  update?: (params: CellRendererParams<any, any>) => void;
  destroy: () => void;
}

/**
 * Vanilla DOM cell renderer function returning an HTMLElement, text string, or nothing
 * (if rendering directly into params.eGridCell).
 */
export type VanillaCellRendererFn<TData = Record<string, unknown>, TValue = unknown> = (
  params: CellRendererParams<TData, TValue>,
) => HTMLElement | string | null | undefined;

/**
 * A cell renderer: a {@link VanillaCellRendererFn}, or a framework component (React
 * component, Vue component, Angular component class) that a registered
 * `ComponentMountAdapter` mounts. A renderer name (string) is not a renderer: nothing in
 * the grid looks names up.
 */
export type CellRenderer<TData = Record<string, unknown>, TValue = unknown> =
  | VanillaCellRendererFn<TData, TValue>
  | (object & { readonly __stFrameworkComponent?: unknown })
  | (abstract new (
      ...args: any[]
    ) => any);

export interface DetailCellRendererParams<TData = Record<string, unknown>> {
  data: TData;
  node: RowNode<TData>;
  api: GridApi<TData>;
  eDetailPanel: HTMLElement;
}

export type VanillaDetailCellRendererFn<TData = Record<string, unknown>> = (
  params: DetailCellRendererParams<TData>,
) => HTMLElement | string | null | undefined;

/**
 * A detail panel renderer: a {@link VanillaDetailCellRendererFn}, or a framework component
 * that a registered `ComponentMountAdapter` mounts. Strings are not accepted.
 */
export type DetailCellRenderer<TData = Record<string, unknown>> =
  | VanillaDetailCellRendererFn<TData>
  | (object & { readonly __stFrameworkComponent?: unknown })
  | (abstract new (
      ...args: any[]
    ) => any);

export interface RowDetailToggledEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  expanded: boolean;
}

export interface TreeNodeToggledEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  expanded: boolean;
}

/** What changed the expanded tree nodes: one node, or expand/collapse all. */
export type TreeExpansionChangeSource = 'node' | 'expandAll' | 'collapseAll';

/** A match of find (`findSearchValue`). */
export interface FindMatch<TData = Record<string, unknown>> {
  node: RowNode<TData>;
  colId: string;
  /** Which match within the cell, from 1. */
  numInMatch: number;
  /** Which match over the whole grid, from 1. */
  matchNumber: number;
}

export interface FindChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  findSearchValue: string;
  /** The active match, if any. */
  activeMatch: FindMatch<TData> | undefined;
  totalMatches: number;
}

/** Fired after pivot mode or the pivot columns changed (API, menus or `applyState`). */
export interface PivotChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  pivotMode: boolean;
  /** Column ids the columns are pivoted by, outermost first. */
  pivotColumns: string[];
}

/**
 * Fired after any change to the expanded tree nodes: a single node (also fires
 * `treeNodeToggled`) or `expandAllTreeNodes()` / `collapseAllTreeNodes()`, including the
 * built-in expand/collapse-all controls.
 */
export interface TreeExpansionChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  source: TreeExpansionChangeSource;
  /** The toggled node, for `source: 'node'`. */
  node?: RowNode<TData>;
  /** Whether the change expanded (`true`) or collapsed (`false`). */
  expanded: boolean;
  /** The ids of all expanded tree nodes after the change (as `getExpandedTreeNodeIds()`). */
  expandedIds: string[];
}

/**
 * Where the grid shows its expand/collapse-all control for tree data: `'header'` (a chevron
 * in the tree column's header), `'toolbar'` ("Expand All" / "Collapse All" buttons),
 * `'both'`, or `false` for none. `true` means `'header'`.
 */
export type TreeExpandAllControl = 'header' | 'toolbar' | 'both' | boolean;

/** A rectangular block of body cells: displayed row indices and the columns, left to right. */
export interface CellRange {
  /** First displayed row (0-based, on the current page). */
  startRowIndex: number;
  /** Last displayed row, inclusive. */
  endRowIndex: number;
  /** Ids of the columns in the range, in display order. */
  colIds: string[];
}

/** Input of `api.setCellRange()`: the corner cells, in any order. */
export interface CellRangeParams {
  startRowIndex: number;
  endRowIndex: number;
  startColId: string;
  endColId: string;
}

export interface CellSelectionConfig<TData = Record<string, unknown>> {
  /**
   * Paste clipboard text (e.g. a block copied from a spreadsheet) into the editable cells
   * from the top-left cell of the range. Defaults to `true`.
   */
  paste?: boolean;
  /**
   * A fill handle at the bottom-right corner of the selected cells: drag it to fill more
   * cells, continuing number and date series and repeating anything else, as in a
   * spreadsheet. Dragging it back into the selection clears the cells it leaves.
   */
  handle?: FillHandleOptions<TData>;
}

export interface FillHandleOptions<TData = Record<string, unknown>> {
  mode: 'fill';
  /** The directions it fills in: `'x'` sideways, `'y'` up and down. Default: `'xy'`. */
  direction?: 'x' | 'y' | 'xy';
  /** Dragging back into the selection only shrinks it, without clearing cells. */
  suppressClearOnFillReduction?: boolean;
  /** Your own value for each new cell; return `false` for the built-in one. */
  setFillValue?: (params: FillOperationParams<TData>) => unknown;
}

export interface FillOperationParams<TData = Record<string, unknown>> {
  /** The selected values the fill starts from, in the fill direction. */
  initialValues: unknown[];
  /** Which new cell this is, from 0 (nearest the selection). */
  currentIndex: number;
  /** The new cell's value now. */
  currentCellValue: unknown;
  direction: 'up' | 'down' | 'left' | 'right';
  /** The built-in fill value. */
  value: unknown;
  node: RowNode<TData>;
  data: TData;
  colDef: ResolvedColDef<TData, unknown>;
  api: GridApi<TData>;
}

export interface CellSelectionChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  /** The selected block, or `null` when it was cleared. */
  range: CellRange | null;
}

export type BuiltInAggFunc = 'sum' | 'avg' | 'min' | 'max' | 'count';

export interface AggFuncParams<TData = Record<string, unknown>> {
  /**
   * The raw cell values of `nodes`, in the same order. Read on first access, so a function
   * that only uses `nodes` skips the pass over the rows.
   */
  values: unknown[];
  /** The data rows to aggregate (a group's descendants, or every row for the summary). */
  nodes: RowNode<TData>[];
  colDef: ResolvedColDef<TData, unknown>;
  api: GridApi<TData>;
}

export type AggFunc<TData = Record<string, unknown>> =
  | BuiltInAggFunc
  | ((params: AggFuncParams<TData>) => unknown);

/** Configuration for the auto-aggregated pinned bottom summary row. */
export interface PinnedSummaryConfig {
  enabled?: boolean;
  /** Text label placed in `labelColId` (defaults to `'Summary'`). */
  label?: string;
  /** Column ID where `label` is rendered. */
  labelColId?: string;
  /** Which rows to aggregate: `'filtered'` (default), `'all'`, or `'displayed'` (current page). */
  scope?: 'filtered' | 'all' | 'displayed';
}

export interface HeaderGroupMeta {
  groupId: string;
  headerName: string;
  headerClass?: string | string[];
}

/** Nested column group definition for multi-level column headers. */
export interface ColGroupDef<TData = Record<string, unknown>> {
  groupId?: string;
  headerName: string;
  headerClass?: string | string[];
  /** Leaf columns or nested child column groups. */
  children: Array<ColDef<TData, any> | ColGroupDef<TData>>;
}

export type ColumnDefItem<TData = Record<string, unknown>> =
  | ColDef<TData, any>
  | ColGroupDef<TData>;

export function isColGroupDef<TData>(def: ColumnDefItem<TData>): def is ColGroupDef<TData> {
  return Array.isArray((def as ColGroupDef<TData>).children);
}

export interface ComponentMountAdapter {
  canMount: (renderer: unknown, colId: string) => boolean;
  mount: (
    container: HTMLElement,
    renderer: unknown,
    params: CellRendererParams<any, any>,
  ) => MountedComponentHandle;
  /**
   * Whether the adapter mounts this custom editor. `editor` is the component (from
   * `{ component }` or `GridOptions.cellEditors`), or `undefined` for a name that is only
   * known to the adapter (e.g. an Angular `stEditor` template).
   */
  canMountEditor?: (editor: unknown, name: string | undefined) => boolean;
  mountEditor?: (
    container: HTMLElement,
    editor: unknown,
    params: CellEditorComponentParams<any, any>,
  ) => MountedComponentHandle;
  canMountDetail?: (renderer: unknown) => boolean;
  mountDetail?: (
    container: HTMLElement,
    renderer: unknown,
    params: DetailCellRendererParams<any>,
  ) => MountedComponentHandle;
}

export interface CustomFilterDef<TData = Record<string, unknown>> {
  type: FilterType;
  predicate?: (value: unknown, filterModel: ColumnFilterModel, node: RowNode<TData>) => boolean;
}

/**
 * Built-in editors. `largeText` opens a multi-line text box over the cell: Enter saves,
 * Shift+Enter adds a line, Escape cancels.
 */
export type CellEditorType = 'text' | 'largeText' | 'number' | 'select' | 'date' | 'checkbox';

/**
 * Which editor a cell uses:
 * - a built-in {@link CellEditorType};
 * - the name of a custom editor registered in `GridOptions.cellEditors` (or, in
 *   `@stramien/angular`, an `<ng-template stEditor="name">`; in `@stramien/vue`, an
 *   `#editor-name` slot);
 * - `{ component }`: a custom editor given directly (a framework component, or in vanilla
 *   TypeScript a {@link VanillaCellEditorFn}).
 */
export type CellEditorSpec =
  | CellEditorType
  // `string & {}` keeps editor-name autocompletion for the built-in types
  | (string & {})
  | { component: unknown };

/** Passed to function forms of `cellEditor` and `cellEditorParams`. */
export interface CellEditorSelectorParams<TData = Record<string, unknown>, TValue = unknown> {
  /** The cell's current value. */
  value: TValue;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

/** A `select` editor option whose value is not a plain string. */
export interface CellEditorOption {
  value: unknown;
  /** Text shown in the list. Defaults to `String(value)`. */
  label?: string;
}

export interface CellEditorParams {
  /**
   * Options for the `select` editor. Strings are committed as strings (through
   * `valueParser` when the column has one); numbers, booleans and {@link CellEditorOption}
   * values are committed as they are.
   */
  values?: ReadonlyArray<string | number | boolean | CellEditorOption>;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  /** `largeText`: the most characters (none by default). */
  maxLength?: number;
  /** `largeText`: the height of the text box in lines (default `6`). */
  rows?: number;
  /**
   * Accessible name of the editor control (and of the always-visible checkbox of a
   * `checkbox` cell). Defaults to the column's header name. Use the function form of
   * `cellEditorParams` to name it after the row, e.g. `Desired value of passcodeMinLength`.
   */
  ariaLabel?: string;
  /** Anything else is passed through to custom editors as `editorParams`. */
  [key: string]: unknown;
}

/** Params given to a custom cell editor (framework component, template or vanilla factory). */
export interface CellEditorComponentParams<TData = Record<string, unknown>, TValue = unknown> {
  /** The value when editing started (or the unsaved value, when an edit is resumed). */
  value: TValue;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
  /** The resolved `cellEditorParams` for this cell. */
  editorParams: CellEditorParams;
  /** The editor name when the editor was chosen by name, otherwise `undefined`. */
  editorName: string | undefined;
  /** The cell element the editor is rendered in. */
  eGridCell: HTMLElement;
  /**
   * Sets the value that will be committed. Values keep their type: no `valueParser` runs.
   * `validator`, `valueSetter`, `onCellValueChanged` and undo/redo apply as for any edit.
   */
  setValue: (value: TValue) => void;
  /**
   * Ends editing. Commits the value given to `setValue` (nothing is written when it was
   * never called), or discards it with `cancel: true`. Returns `false` when the validator
   * rejected the value; the editor then stays open and shows the message. Called while the
   * editor is still being built, it ends the edit right after the editor has mounted and
   * returns `true`.
   */
  stopEditing: (cancel?: boolean) => boolean;
}

/** What a {@link VanillaCellEditorFn} returns when it needs more than an element. */
export interface VanillaCellEditorInstance {
  element: HTMLElement;
  /** Value to commit. Without it, the last value given to `params.setValue` is used. */
  getValue?: () => unknown;
  /** Focuses the editor. Without it, the first focusable element inside it is focused. */
  focus?: () => void;
  destroy?: () => void;
}

/**
 * A plain DOM custom editor. In `@stramien/react` and `@stramien/vue`, wrap it in
 * `vanillaRenderer()` (or `markVanillaRenderer()`) so it is not mounted as a component.
 */
export type VanillaCellEditorFn<TData = Record<string, unknown>, TValue = unknown> = (
  params: CellEditorComponentParams<TData, TValue>,
) => HTMLElement | VanillaCellEditorInstance;

export interface EditableParams<TData = Record<string, unknown>> {
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, unknown>;
  api: GridApi<TData>;
}

export interface ValueParserParams<TData = Record<string, unknown>> {
  oldValue: unknown;
  newValue: string;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, unknown>;
  api: GridApi<TData>;
}

export interface ValueSetterParams<TData = Record<string, unknown>, TValue = unknown> {
  oldValue: TValue;
  newValue: TValue;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

export interface CellValidatorParams<TData = Record<string, unknown>, TValue = unknown> {
  value: TValue;
  oldValue: TValue;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

export interface CellValueChangedEvent<TData = Record<string, unknown>, TValue = unknown> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  colDef: ResolvedColDef<TData, TValue>;
  colId: string;
  oldValue: TValue;
  newValue: TValue;
  source: 'edit' | 'undo' | 'redo' | 'paste' | 'fill';
}

export interface ColumnStateItem {
  colId: string;
  /**
   * Left out with `fitColumns` for columns the grid sizes itself, so restoring the state
   * keeps only the widths the user chose. The automatic group column of row grouping
   * (`__st_auto_group__`) has an entry only once the user resizes it, and only its width
   * is restored.
   */
  width?: number;
  pinned: PinnedDirection;
  hide: boolean;
  /**
   * The aggFunc the user gave the column (the group bar or `setColumnAggFunc`), when it can be
   * saved: a built-in name, or `null` for none. Left out when the column uses its definition's.
   */
  aggFunc?: BuiltInAggFunc | null;
}

/** How rows show (`layout`): a table, a list of cards, or a gallery of cards. */
export type GridLayout = 'table' | 'list' | 'gallery';

export interface FilterPanelConfig {
  /** Column ids with a section, in this order. Default: the set, number and date filters. */
  columns?: string[];
  /** Side of the grid. Default `'left'`. */
  position?: 'left' | 'right';
  /** Shown when the grid opens (on a wide grid). Default `true`. */
  open?: boolean;
}

export interface GalleryLayoutConfig {
  /** Narrowest a gallery card gets (px); as many fit on a line as the width allows. Default 220. */
  minCardWidth?: number;
  /** Height of the card's picture (`cardRole: 'image'`, e.g. `imageColumn`), px. Default 150. */
  imageHeight?: number;
  /** Fields under the title. Default 3. */
  fields?: number;
}

export interface GridState {
  columns: ColumnStateItem[];
  /** `layout` (table, list or gallery), when the user can switch (`layoutToggle`). */
  layout?: GridLayout;
  /**
   * Column ids the rows are grouped by, outermost first (`[]` for no grouping). Always set by
   * `getState()`; `applyState()` leaves grouping unchanged when it is missing.
   */
  rowGroupColumns?: string[];
  /**
   * Pivot mode and the pivot columns. Always set by `getState()`; `applyState()` leaves
   * pivoting unchanged when it is missing.
   */
  pivot?: { mode: boolean; columns: string[] };
  sortModel: SortModelItem[];
  filterModel: FilterModel;
  quickFilterText: string;
  pagination?: {
    currentPage: number;
    pageSize: number;
  };
}

/**
 * A state to restore (`initialState`, `applyState`): any part of a {@link GridState}, and of
 * its `pagination` the page or the page size alone. What is left out stays as it is.
 */
export type PartialGridState = Omit<Partial<GridState>, 'pagination'> & {
  pagination?: Partial<NonNullable<GridState['pagination']>>;
};

export interface StateChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  state: GridState;
}

export interface CsvExportParams {
  fileName?: string;
  onlySelected?: boolean;
  includeHiddenColumns?: boolean;
  columnSeparator?: string;
  columnIds?: string[];
  skipHeader?: boolean;
  /**
   * Prefix text cells that start with `=`, `+`, `-`, `@`, tab or carriage return with a `'`
   * so spreadsheet apps show them as text instead of running them as formulas (CSV
   * injection). Numeric values such as `-5` are left untouched, and so is signed text that a
   * `valueFormatter` produced from a numeric raw value (`-$1,250`, `-5%`, `+3.2%`) unless the
   * text after the sign contains formula syntax (`=`, `+`, `-`, `(`, `|`, `!`, `@`, `"`).
   * Default: `true`.
   */
  sanitizeFormulas?: boolean;
}

/**
 * Options for Excel export (`getDataAsExcel`, `exportDataAsExcel`, `excelExport`). Numbers,
 * dates and booleans go out as real Excel values; other cells as the text the grid shows.
 */
export interface ExcelExportParams {
  /** Default: `'export.xlsx'`. `.xlsx` is added when missing. */
  fileName?: string;
  /** The worksheet's name (at most 31 characters, without `[]:*?/\`). Default: `'Sheet1'`. */
  sheetName?: string;
  onlySelected?: boolean;
  includeHiddenColumns?: boolean;
  columnIds?: string[];
  skipHeader?: boolean;
  /** Column group headers as merged rows above the column headers. Default: `true`. */
  columnGroups?: boolean;
  /** Keep the header rows in view while scrolling in Excel. Default: `true`. */
  freezeHeader?: boolean;
  /** Filter buttons on the column headers in Excel. Default: `true`. */
  autoFilter?: boolean;
}

export interface VirtualizationConfig {
  enabled?: boolean;
  overscan?: number;
  threshold?: number;
  /**
   * Render only the center columns near the visible area (plus a buffer) when they do not
   * all fit. Pinned columns, headers and pinned rows are always rendered in full. Not used
   * with `autoHeight` columns. Defaults to `true`.
   */
  columns?: boolean;
}

/**
 * Automatically unpins left/right columns into the horizontally scrollable center zone when
 * the viewport is too narrow to keep a usable center scroll area.
 */
export interface ResponsivePinningConfig {
  /** Enable automatic unpinning on narrow viewports. Defaults to `true`. */
  enabled?: boolean;
  /** Minimum center viewport width (px) required to keep pinned zones active. Defaults to `220`. */
  minCenterWidth?: number;
}

export type RowModelType = 'clientSide' | 'serverSide';

/**
 * Request of `ServerSideDatasource.getRows`: the rows from `startRow` up to (not including)
 * `endRow`. With `pagination` that is one page; without it, a block of `max(50,
 * paginationPageSize)` rows, the next one starting where the previous block ended.
 */
export interface ServerSideGetRowsRequest {
  startRow: number;
  endRow: number;
  /** The page (with `pagination`) or block number, from 0. */
  page: number;
  /** Rows asked for: `endRow - startRow`. */
  pageSize: number;
  sortModel: SortModelItem[];
  filterModel: FilterModel;
  quickFilterText: string;
  signal: AbortSignal;
}

export interface ServerSideGetRowsResult<TData = Record<string, unknown>> {
  rows: TData[];
  /**
   * All matching rows on the server. Without `pagination`, loading on scroll stops once this
   * many rows are loaded, or at a block with fewer rows than asked.
   */
  totalRows: number;
  distinctValues?: Record<string, string[]>;
}

export interface ServerSideDatasource<TData = Record<string, unknown>> {
  getRows: (request: ServerSideGetRowsRequest) => Promise<ServerSideGetRowsResult<TData>>;
}

/** Request of `CursorDatasource.getRowsAfter`: the next rows after `cursor`. */
export interface CursorGetRowsRequest {
  /** `null` for the first page, else the `nextCursor` of the previous page. */
  cursor: string | null;
  /** Rows to ask for (`paginationPageSize`, default 50). */
  pageSize: number;
  sortModel: SortModelItem[];
  filterModel: FilterModel;
  quickFilterText: string;
  /** Aborted when the rows are no longer wanted (a sort or filter change). */
  signal: AbortSignal;
}

export interface CursorGetRowsResult<TData = Record<string, unknown>> {
  rows: TData[];
  /** Cursor of the page after this one; `null` or left out at the end. */
  nextCursor?: string | null;
  /** Whether more rows follow; defaults to whether `nextCursor` is set. */
  hasMore?: boolean;
  distinctValues?: Record<string, string[]>;
}

/**
 * A server that pages with cursors ("the next 50 after this one") instead of offsets. Pass
 * it as `serverSideDatasource` (with `rowModelType: 'serverSide'`): the grid loads the first
 * page, and the next one as the user scrolls near the end (infinite scroll). Sorting,
 * filtering and the global search are the server's, as with `getRows`; a change starts over
 * from the first page. `pagination` does not apply.
 */
export interface CursorDatasource<TData = Record<string, unknown>> {
  getRowsAfter: (request: CursorGetRowsRequest) => Promise<CursorGetRowsResult<TData>>;
}

/** Reusable column preset merged between `defaultColDef` and an individual `ColDef`. */
export type ColumnTypeDef<TData = Record<string, unknown>> = Partial<ColDef<TData, any>>;

/**
 * Leaf column definition configuring rendering, editing, sizing, sorting, filtering, and aggregation.
 *
 * `TValue` is the type of the cell value that callbacks such as `valueFormatter` receive. It
 * defaults to `any`, so a `ColDef<Row>[]` can hold columns of different value types (and the
 * `currencyColumn()`-style presets). For typed callback params, give it explicitly
 * (`ColDef<Row, number>`) or build the column with {@link colDef}, which infers it from the field.
 */
export interface ColDef<TData = Record<string, unknown>, TValue = any> {
  /**
   * Unique column ID (defaults to `field`). An explicit `colId` wins over IDs derived from
   * `field` or generated: those get a suffix (`name_1`) around it. When two columns ask for
   * the same `colId`, the first keeps it, the other gets a suffix and a warning is logged.
   */
  colId?: string;
  /**
   * Data property name (supports dot-paths such as `'address.city'`). A path with a
   * `__proto__`, `constructor` or `prototype` segment is never read or written: it reads as
   * empty and edits to it are dropped, so untrusted data cannot reach `Object.prototype`.
   * Editors suggest the keys of `TData`; any other string (a dot-path) is accepted too.
   */
  // `string & {}` keeps the keys of TData as suggestions (a plain `| string` swallows them)
  field?: Extract<keyof TData, string> | (string & {});
  /** Header title (auto-formatted from `field` if omitted). */
  headerName?: string;
  /**
   * One or more named column types defined in `GridOptions.columnTypes`.
   * Applied in order after `defaultColDef` and before properties on this `ColDef`.
   */
  type?: string | string[];

  // Data access & formatting
  /**
   * Computes the cell's value from the row (`params.data`), instead of reading `field`.
   * Called for data rows only: on a group row (row grouping, or a tree data path segment
   * without a row of its own) the column shows its `aggFunc` aggregate
   * ({@link RowNode.aggData}), or nothing when it has no `aggFunc`.
   */
  valueGetter?: (params: ValueGetterParams<TData>) => TValue;
  valueFormatter?: (params: ValueFormatterParams<TData, TValue>) => string;
  /**
   * Secondary text shown muted next to the value (e.g. an ID beside a device name). It is
   * searched by the quick filter and matched by the column's text filter, and shown in
   * the cell's tooltip. Sorting, set filters and CSV export use the value only. Only drawn
   * by the default renderer; a `cellRenderer` draws the cell itself.
   */
  cellSubtitle?:
    | string
    | ((params: ValueFormatterParams<TData, TValue>) => string | null | undefined);
  /** Where `cellSubtitle` goes: `'inline'` (after the value, default) or `'below'` it. */
  cellSubtitlePosition?: 'inline' | 'below';
  cellRenderer?: CellRenderer<TData, TValue>;
  /**
   * Renders this column's cells on screen again every so many ms (at least 1000), for text
   * that changes with the clock: a relative time, a countdown. Paused while the page is
   * hidden, and run once when it shows again. `relativeTimeColumn()` sets it.
   */
  refreshInterval?: number;

  // Inline Editing
  /** Enables inline cell editing via double-click, `Enter`, or `F2`. */
  editable?: boolean | ((params: EditableParams<TData>) => boolean);
  /** Per-column override of `GridOptions.singleClickEdit`. */
  singleClickEdit?: boolean;
  /**
   * Editor for this column, or a function that picks one per row (e.g. by the row's value
   * type). Defaults to an editor that fits `dataType`. Cells whose editor is `'checkbox'`
   * show a checkbox that a click, `Space`, `Enter` or `F2` toggles without an edit state
   * (unless the column has a `cellRenderer`, which is shown instead; the keys still toggle).
   */
  cellEditor?:
    | CellEditorSpec
    | ((params: CellEditorSelectorParams<TData, TValue>) => CellEditorSpec | null | undefined);
  /** Editor options, or a function that returns them per row. */
  cellEditorParams?:
    | CellEditorParams
    | ((params: CellEditorSelectorParams<TData, TValue>) => CellEditorParams | null | undefined);
  valueParser?: (params: ValueParserParams<TData>) => TValue;
  valueSetter?: (params: ValueSetterParams<TData, TValue>) => boolean;
  /** Return an error message string to reject an invalid edit and display a validation banner. */
  validator?: (params: CellValidatorParams<TData, TValue>) => string | null | undefined;

  // Sizing & layout
  /** Width in px (default 160). With `fitColumns` the column never gets narrower than this. */
  width?: number;
  /**
   * Narrowest width in px, for resizing and fitting (at least 36). Defaults to 64, or to
   * `width` when that is smaller, so `width: 44` stays 44.
   */
  minWidth?: number;
  maxWidth?: number;
  /**
   * Takes this share of the width the other columns leave (`flex: 2` gets twice what
   * `flex: 1` gets), following the grid's width. Set `minWidth` when combined with `wrapText`.
   * Ignored with `GridOptions.fitColumns`, which sizes every column.
   */
  flex?: number;
  resizable?: boolean;
  movable?: boolean;
  pinned?: PinnedDirection;
  hide?: boolean;
  align?: 'left' | 'center' | 'right';

  // Sorting & Filtering
  sortable?: boolean;
  /**
   * What the column holds; picks the default sort, editor and filter. Without a `comparator`,
   * sorting reads each value once by this type: `'number'` sorts finite numbers and text that
   * is a number as written (`'12'`); `'date'` sorts `Date`s, timestamps and parseable text,
   * with `YYYY-MM-DD` as local midnight; `'boolean'` sorts false before true, reading the text
   * `'false'`, `'0'`, `'no'`, `'off'` as false as `booleanColumn` shows it. `NaN`, `Infinity`,
   * placeholders such as `'N/A'` in a number column and unparseable dates sort as blanks.
   */
  dataType?: 'text' | 'number' | 'date' | 'boolean';
  /** Custom sort comparator. It receives the raw cell values. */
  comparator?: (a: TValue, b: TValue, nodeA: RowNode<TData>, nodeB: RowNode<TData>) => number;
  /**
   * Keeps blank values at the bottom in both ascending and descending sort even when a custom
   * `comparator` is provided. Pass `true` to use the grid's default blank check (`null`,
   * `undefined`, `''`, `NaN`, and without a `comparator` also values the `dataType` cannot
   * read, such as `'N/A'` in a number column) or a predicate `(value) => boolean`, which gets
   * the raw value, to define what counts as blank for this column. Without a `comparator` the
   * default check applies unless this is `false`.
   */
  sortBlanksLast?: boolean | ((value: TValue) => boolean);
  filter?: boolean | FilterType | CustomFilterDef<TData>;
  /**
   * Date filters: adds a time field next to each date in the column's filter and the filter
   * panel, for columns whose values have a time. The time is optional: without one the filter
   * is about the whole day. With one, the filter model's value is `YYYY-MM-DDTHH:mm`. The
   * floating filter takes a day only, and shows a filter with a time read-only.
   * Default: `false`.
   */
  filterTime?: boolean;
  floatingFilter?: boolean;
  /**
   * Options of this column's set filter (the floating dropdown and the menu's checkbox
   * list), as the texts cells display. An array replaces the values found in the data; a
   * function receives those (`values`) and returns the list to show, e.g. to add values
   * that do not occur yet or to sort them in a domain order. Empty cells are `'(Blank)'`.
   */
  filterValues?:
    | string[]
    | ((params: {
        values: string[];
        colDef: ResolvedColDef<TData, TValue>;
        api: GridApi<TData>;
      }) => string[]);

  // Global search
  searchable?: boolean;
  getQuickFilterText?: (params: QuickFilterTextParams<TData, TValue>) => string;

  // Export
  /**
   * Leave this column out of CSV and Excel export (`getDataAsCsv`, `exportDataAsCsv`,
   * `getDataAsExcel`, `exportDataAsExcel` and the toolbar buttons), even when it is listed in
   * `columnIds`. Set by `actionsColumn()`. Clipboard copy is unaffected. Default: `false`.
   */
  suppressCsvExport?: boolean;
  /**
   * Excel number format for this column's cells in Excel export, such as `'#,##0.00'`,
   * `'0.0%'` or `'dd-mm-yyyy'`. Number and date cells use it; text cells ignore it.
   * `currencyColumn()` and `percentColumn()` set one. Default: none for numbers (Excel's
   * General), `'yyyy-mm-dd'` (or `'yyyy-mm-dd hh:mm'` with a time) for dates.
   */
  excelNumberFormat?: string;

  // Styling & Text Wrap
  cellClass?: string | string[] | ((params: CellClassParams<TData, TValue>) => string | string[]);
  /**
   * Colors the cell's value by what it means: `'danger'` (red), `'warning'` (amber),
   * `'success'` (green), `'info'`, `'purple'` or `'neutral'`, from a function of the cell
   * (nothing for no color), e.g. `({ value }) => value < 15 ? 'danger' : undefined`. The
   * background stays as it is. See `toneColumn()` for thresholds.
   */
  cellTone?: CellTone | ((params: CellClassParams<TData, TValue>) => CellTone | null | undefined);
  /**
   * How `cellTone` shows: `'text'` colors the value (default), `'dot'` puts a small marker
   * before it whose shape also differs per tone (circle, diamond for warning, triangle for
   * danger), for readers who don't tell the colors apart.
   */
  cellToneStyle?: 'text' | 'dot';
  /**
   * Shows a grip in this column's cells that drags the row to another place (or moves it
   * with Alt+Arrow Up/Down when the grip has focus). Often a narrow column of its own:
   * `{ colId: 'drag', rowDrag: true, width: 44, headerName: '' }`. Such a grip-only column
   * (no `field` or `valueGetter`) has no column menu, is not sortable unless it sets
   * `sortable: true` itself, and keeps its width with `fitColumns` and `sizeColumnsToFit()`.
   * See `rowDragManaged` and `onRowDragEnd`.
   */
  rowDrag?: boolean;
  /** Leaves this column out of the cards of `cardLayout`. */
  cardHidden?: boolean;
  /**
   * The column's place in a card (`cardLayout`): `'image'` is the card's picture on the
   * left (set by `imageColumn`), `'actions'` puts its buttons at the bottom (set by
   * `actionsColumn`), `'title'` makes it the card's title instead of the first column.
   */
  cardRole?: 'image' | 'title' | 'actions';
  /**
   * Text shown when the pointer rests on a cell: `true` shows the cell's formatted value, a
   * function returns the text (nothing for no tooltip). Without it, cells whose text is cut
   * off show their full text (see `GridOptions.truncatedTextTooltip`). A native `title`, so
   * it shows for the mouse only.
   */
  tooltip?: boolean | ((params: CellTooltipParams<TData, TValue>) => string | null | undefined);
  /**
   * How many columns this cell covers, from here to the right (a number, or per row). The
   * covered cells are not shown. A span stops at the edge of the column's pinned zone. Export,
   * copy and filters still see every cell; paste, the fill handle and find leave covered cells
   * alone.
   */
  colSpan?: number | ((params: ColSpanParams<TData, TValue>) => number);
  /** The fill handle leaves this column's cells alone. */
  suppressFillHandle?: boolean;
  headerClass?: string | string[];
  enableCellChangeFlash?: boolean;
  /** Wraps cell text onto multiple lines instead of truncating with an ellipsis. */
  wrapText?: boolean;
  /** Automatically measures row height across pinned and center zones to fit wrapped content. */
  autoHeight?: boolean;

  // Row grouping
  /**
   * Group the rows by this column's values (client-side row model only; ignored with
   * `treeData`). Group rows show the group key and, for columns with an `aggFunc`, the
   * aggregate of their rows. See `GridOptions.groupHideGroupedColumns`.
   */
  rowGroup?: boolean;
  /**
   * Order of this column among the grouped columns (lower first). Columns without it follow in
   * definition order. Setting it also groups by the column unless `rowGroup` is `false`.
   */
  rowGroupIndex?: number;
  /**
   * Adds "Group by <column>" (or "Ungroup <column>" while grouped) to this column's menu, and
   * lets the group bar (`rowGroupPanelShow`, `pivotPanelShow`) add it to the Rows. While the
   * rows are grouped by such columns and the bar is not shown, every column menu lists their
   * "Ungroup" items, so hidden grouped columns can be ungrouped too. Default: `false`.
   */
  enableRowGroup?: boolean;

  // Pivoting
  /**
   * In pivot mode (`GridOptions.pivotMode`), turn this column's values into columns: one per
   * distinct value (per combination, with more pivot columns), under which each value column
   * (a column with an `aggFunc`) shows its aggregate. Client-side rows only.
   */
  pivot?: boolean;
  /**
   * Order of this column among the pivot columns (lower first, outermost header first).
   * Setting it also pivots by the column unless `pivot` is `false`.
   */
  pivotIndex?: number;
  /**
   * Adds "Pivot by <column>" to this column's menu (it also turns pivot mode on), and lets the
   * group bar (`pivotPanelShow`) add it to the pivot columns. While pivoted without the bar,
   * every column menu lists "Pivot by" for the other such columns, "Stop Pivoting by" items and
   * "Leave Pivot Mode". Default: `false`.
   */
  enablePivot?: boolean;
  /**
   * Lets the group bar add this column to the values (with `defaultAggFunc`) and change its
   * aggFunc. Default: `false`.
   */
  enableValue?: boolean;
  /** The aggFuncs the group bar offers for this column. Default: all built-in ones. */
  allowedAggFuncs?: BuiltInAggFunc[];
  /** The aggFunc the group bar uses when it adds this column to the values. Default: `'sum'`. */
  defaultAggFunc?: BuiltInAggFunc;

  // Aggregation (for pinned summary rows, tree data and row grouping)
  /**
   * Built-in (`'sum' | 'avg' | 'min' | 'max' | 'count'`) or custom aggregator for
   * `pinnedBottomSummary` and for the group rows of tree data and row grouping. It
   * aggregates the column's values from `field` or `valueGetter`; a group row keeps the
   * result in {@link RowNode.aggData} under the column's id.
   */
  aggFunc?: AggFunc<TData>;
  /** Formats the aggregated value rendered in the pinned bottom summary row. */
  summaryFormatter?: (params: {
    value: unknown;
    colDef: ResolvedColDef<TData, TValue>;
    api: GridApi<TData>;
  }) => string;
}

export interface ResolvedColDef<TData = Record<string, unknown>, TValue = unknown>
  extends Omit<ColDef<TData, TValue>, 'colId' | 'headerName'> {
  colId: string;
  headerName: string;
  width: number;
  minWidth: number;
  maxWidth: number;
  resizable: boolean;
  movable: boolean;
  sortable: boolean;
  pinned: PinnedDirection;
  hide: boolean;
  searchable: boolean;
  wrapText: boolean;
  autoHeight: boolean;
  headerGroupPath: HeaderGroupMeta[];
  isSelectionColumn?: boolean;
  isDetailColumn?: boolean;
  /** The row number column of `rowNumbers`. */
  isRowNumberColumn?: boolean;
  /**
   * Set by the grid on a row-drag grip column (`rowDrag` with no `field` and no
   * `valueGetter`): its header has no column menu button, and `fitColumns` and
   * `sizeColumnsToFit()` keep its width.
   */
  noHeaderMenu?: boolean;
  /**
   * Set on the columns the grid generates: `'group'` (the row keys: pivot mode's group column,
   * or the automatic group column of row grouping), `'result'` (one value column under one
   * pivot key) or `'total'` (a value column over all pivot keys).
   */
  pivotRole?: 'group' | 'result' | 'total';
  /** On a `'result'` column: the pivot key path it shows, outermost first (display text). */
  pivotKeys?: string[];
  /** On `'result'` and `'total'` columns: the value column they aggregate. */
  pivotValueColId?: string;
}

/** Settings of the automatic group column (`GridOptions.autoGroupColumn`). */
export interface AutoGroupColumnDef {
  /** The header text. Defaults to the grouped columns' headers joined by ` › `. */
  headerName?: string;
  /** A fixed width in pixels. Defaults to a width estimated from the longest group key. */
  width?: number;
  /** The narrowest the user can make the column. Defaults to `80`. */
  minWidth?: number;
}

export interface GlobalSearchConfig {
  enabled?: boolean;
  placeholder?: string;
  debounceMs?: number;
  showResultCount?: boolean;
  ariaLabel?: string;
}

export interface RowSelectionConfig<TData = Record<string, unknown>> {
  mode: 'single' | 'multiple';
  checkboxes?: boolean;
  headerCheckbox?: boolean;
  selectAll?: 'all' | 'filtered' | 'currentPage';
  enableClickSelection?: boolean;
  isRowSelectable?: (node: RowNode<TData>) => boolean;
}

/**
 * `'auto'` follows the operating system, `'light'` and `'dark'` force one, `'inherit'`
 * follows the `color-scheme` of the page (or a wrapper element), for apps with their own
 * light/dark switch.
 */
export type GridThemeMode = 'auto' | 'light' | 'dark' | 'inherit';
export type GridDensity = 'default' | 'compact' | 'comfortable';

export interface GridReadyEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
}

export interface RowClickedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  rowIndex: number;
  event: MouseEvent;
}

export interface CellClickedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  colDef: ResolvedColDef<TData, unknown>;
  value: unknown;
  rowIndex: number;
  event: MouseEvent;
}

/** A right-click (or the context menu key) on a body cell. */
export interface CellContextMenuEvent<TData = Record<string, unknown>>
  extends ContextMenuParams<TData> {
  /** `contextmenu` for the mouse and the context menu key, `keydown` for Shift+F10. */
  event: MouseEvent | KeyboardEvent;
}

/** A row dropped at another place (`ColDef.rowDrag`). Indices are displayed positions. */
export interface RowDragEndEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  node: RowNode<TData>;
  data: TData;
  fromIndex: number;
  toIndex: number;
}

export interface SelectionChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  selectedNodes: RowNode<TData>[];
  selectedRows: TData[];
}

/**
 * Who made the change a sort, filter or column event reports:
 * - `'ui'`: the user, with the grid's own controls (a header click, a filter, the column menu,
 *   dragging a column or its resize handle, the toolbar).
 * - `'api'`: a call of a `GridApi` method, also one made by an event listener or a plugin.
 * - `'state'`: `api.applyState()`.
 *
 * An app that keeps the sort or filter in the URL or in storage can skip its own restores
 * (`'state'`, or `'api'` when it calls `setSortModel` itself).
 */
export type GridEventSource = 'api' | 'ui' | 'state';

export interface SortChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  sortModel: SortModelItem[];
  /** Who changed the sort: the user (`'ui'`), an API call (`'api'`) or `applyState` (`'state'`). */
  source: GridEventSource;
}

export interface FilterChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  filterModel: FilterModel;
  quickFilterText: string;
  /**
   * Who changed the filters: the user (`'ui'`), an API call (`'api'`, also
   * `onFilterChanged()` after an external filter changed) or `applyState` (`'state'`).
   */
  source: GridEventSource;
}

export interface ColumnResizedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  colId: string;
  width: number;
  finished: boolean;
  /** `'ui'` for the resize handle and auto-size from the header, `'api'` for API calls. */
  source: GridEventSource;
}

export interface ColumnMovedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  colId: string;
  toIndex: number;
  pinned: PinnedDirection;
  /** `'ui'` for a header drag or the column menu, `'api'` for `moveColumn()`. */
  source: GridEventSource;
}

export interface ColumnPinnedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  colId: string;
  pinned: PinnedDirection;
  /** `'ui'` for the column menu, `'api'` for `setColumnPinned()`. */
  source: GridEventSource;
}

export interface ColumnVisibilityChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  colId: string;
  visible: boolean;
  /** `'ui'` for the column menu and its column list, `'api'` for `setColumnVisible()`. */
  source: GridEventSource;
}

export interface PaginationChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  currentPage: number;
  pageSize: number;
  totalRows: number;
  totalPages: number;
}

export interface RowsNearEndEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  /**
   * Index of the last row the user can see, among the displayed (filtered, sorted) rows;
   * `-1` when there are no rows.
   */
  lastVisibleRowIndex: number;
  /** Number of displayed rows. */
  rowCount: number;
}

export interface ModelUpdatedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
}

export interface ThemeChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  theme: GridThemeMode;
}

/** Fired after `localeText` changed, for code that shows text in the grid's language. */
export interface LocaleTextChangedEvent<TData = Record<string, unknown>> {
  api: GridApi<TData>;
  localeText: LocaleText | undefined;
}

export interface GridEventMap<TData = Record<string, unknown>> {
  gridReady: GridReadyEvent<TData>;
  modelUpdated: ModelUpdatedEvent<TData>;
  themeChanged: ThemeChangedEvent<TData>;
  localeTextChanged: LocaleTextChangedEvent<TData>;
  rowClicked: RowClickedEvent<TData>;
  cellClicked: CellClickedEvent<TData>;
  cellContextMenu: CellContextMenuEvent<TData>;
  rowDragEnd: RowDragEndEvent<TData>;
  selectionChanged: SelectionChangedEvent<TData>;
  sortChanged: SortChangedEvent<TData>;
  filterChanged: FilterChangedEvent<TData>;
  columnResized: ColumnResizedEvent<TData>;
  columnMoved: ColumnMovedEvent<TData>;
  columnPinned: ColumnPinnedEvent<TData>;
  columnVisibilityChanged: ColumnVisibilityChangedEvent<TData>;
  paginationChanged: PaginationChangedEvent<TData>;
  cellValueChanged: CellValueChangedEvent<TData, any>;
  stateChanged: StateChangedEvent<TData>;
  rowDetailToggled: RowDetailToggledEvent<TData>;
  treeNodeToggled: TreeNodeToggledEvent<TData>;
  cellSelectionChanged: CellSelectionChangedEvent<TData>;
  treeExpansionChanged: TreeExpansionChangedEvent<TData>;
  pivotChanged: PivotChangedEvent<TData>;
  findChanged: FindChangedEvent<TData>;
  rowsNearEnd: RowsNearEndEvent<TData>;
}

/**
 * Top-level configuration options for `createGrid()`, `<stramien-grid>`, and `<StramienGrid>`.
 * Every key, with its default, is in docs/api.md of @stramien/core (shipped in the package).
 */
export interface GridOptions<TData = Record<string, unknown>> {
  /**
   * The rows, for the client-side row model. Defaults to `[]`. The server-side row model
   * loads rows from `serverSideDatasource` and ignores it.
   */
  rowData?: TData[];
  /**
   * The columns. Leave it out (`undefined`, not `[]`) to have the grid pick columns from the
   * data: one per field, typed from the values (see `inferColumnDefs`), updated when new
   * data has other fields.
   */
  columnDefs?: ColumnDefItem<TData>[];
  defaultColDef?: Partial<ColDef<TData, any>>;
  /**
   * Named reusable column presets referenced by `ColDef.type`.
   * Precedence: `defaultColDef` -> `columnTypes` (left-to-right) -> `colDef`.
   */
  columnTypes?: Record<string, ColumnTypeDef<TData>>;
  /**
   * Stable unique row ID extractor. Required for `applyTransaction` and preserving
   * selection/expansion across updates. Duplicate IDs log a warning (once per grid): lookups
   * by ID then reach only one of the rows.
   */
  getRowId?: (params: { data: TData; index: number }) => string;
  /**
   * How long `applyTransactionAsync` collects transactions before applying them together, in
   * ms (default `50`). Longer waits mean fewer renders and less row movement in a sorted grid.
   */
  asyncTransactionWaitMillis?: number;

  // Row model & Server-side data source
  rowModelType?: RowModelType;
  serverSideDatasource?: ServerSideDatasource<TData> | CursorDatasource<TData> | null;

  // Master-Detail
  masterDetail?: boolean;
  /**
   * A column at the start of the grid with each row's number (its position in the displayed
   * rows, counted over all pages). With `cellSelection`, clicking a number selects the row's
   * cells; dragging over numbers selects several rows.
   */
  rowNumbers?: boolean | RowNumbersOptions;
  isRowMaster?: (data: TData, node: RowNode<TData>) => boolean;
  detailRowHeight?: number;
  detailCellRenderer?: DetailCellRenderer<TData>;
  /**
   * Expands or collapses a row's Master–Detail panel on a single row click (ignoring interactive
   * controls like checkboxes, buttons, inputs, or active cell editors). When enabled, click-to-select
   * is suppressed unless `rowSelection.enableClickSelection` is explicitly set to `true`.
   */
  expandOnRowClick?: boolean;

  // Tree Data (Hierarchical Rows). The tree options below also apply to row grouping
  // (`ColDef.rowGroup`), except `treeData` and `getDataPath`.
  /** Enables hierarchical tree rows built from `getDataPath`. Row grouping is ignored while it is on. */
  treeData?: boolean;
  /** Returns the hierarchy path segments for each row, e.g. `['VP Engineering', 'Platform', 'Alice']`. */
  getDataPath?: (data: TData) => string[];
  /**
   * Column ID that renders tree indentation, expand/collapse toggles, and child counts.
   * Defaults to the first visible non-utility column. With row grouping, the automatic group
   * column (`autoGroupColumn`) takes over while this column is unset, hidden or itself grouped.
   */
  treeColumnId?: string;
  /**
   * Row grouping: an automatic group column for the group keys, child counts and toggles,
   * placed first (pinned left). It is used while `treeColumnId` is unset, not displayed, or
   * itself one of the grouped columns, so the keys never show under an unrelated column's
   * header. Its header joins the grouped columns' headers (`Region › Product`). Its width is
   * estimated from the longest key (at most 400px) when the grouping changes or the first rows
   * arrive; a width the user drags stays, and only that width is part of the column state.
   * Leaf rows leave it blank, and it is left out of CSV and Excel exports (the grouped
   * columns carry the keys there). `false` puts the keys in `treeColumnId` or
   * the first displayed column that is not grouped, as before. An object keeps the column and
   * sets its `headerName`, `width` and `minWidth`. Not used in pivot mode, which has its own
   * group column, nor with tree data. Defaults to `true`.
   */
  autoGroupColumn?: boolean | AutoGroupColumnDef;
  /**
   * Number of tree levels expanded by default (`0` = all collapsed, `1` = root level expanded,
   * `-1` = all levels expanded). Defaults to `0`.
   */
  groupDefaultExpanded?: number;
  /** Whether to show a descendant count badge next to expandable parent nodes. Defaults to `true`. */
  treeShowChildCount?: boolean;
  /** Indentation in pixels per hierarchy level in `treeData` mode. Defaults to `22`. */
  treeIndentPx?: number;
  /**
   * Accessible name of a tree row's expand/collapse button. Defaults to `Toggle <label>`,
   * where the label is the tree cell's displayed value (the path segment for group rows).
   */
  treeToggleLabel?: (params: TreeToggleLabelParams<TData>) => string;
  /**
   * Built-in expand/collapse-all control for tree data: `'header'` puts a chevron in front of
   * the tree column's header text (it expands all while any node is collapsed, otherwise
   * collapses all), `'toolbar'` adds "Expand All" / "Collapse All" toolbar buttons, `'both'`
   * shows both. `true` means `'header'`. Defaults to `false`.
   */
  treeExpandAllControl?: TreeExpandAllControl;

  // Row grouping (see ColDef.rowGroup)
  /**
   * Hide the columns the rows are grouped by, as their values show in the group rows. They come
   * back when ungrouped, are still exported to CSV, and are not stored as hidden in the column
   * state. When every visible column is grouped, none is hidden. Defaults to `true`.
   */
  groupHideGroupedColumns?: boolean;
  /**
   * The group bar above the header with the columns the rows are grouped by (Rows), as chips
   * you can remove, with a + to add columns that have `enableRowGroup`. `'onlyWhenGrouping'`
   * shows it while the rows are grouped. Client-side rows only; not with `treeData` or cards.
   * Default: `'never'`.
   */
  rowGroupPanelShow?: 'always' | 'onlyWhenGrouping' | 'never';

  // External filter
  /**
   * Whether your own filter is on (asked before every filtering). While it returns `true`,
   * rows must also pass `doesExternalFilterPass`. Call `api.onFilterChanged()` when your filter
   * changes. Client-side rows only.
   */
  isExternalFilterPresent?: () => boolean;
  /** Your own filter: `false` leaves the row out, as a column filter would. */
  doesExternalFilterPass?: (node: RowNode<TData>) => boolean;

  // Pivoting (see ColDef.pivot)
  /**
   * Shows the rows as a pivot table: one row per group of the row group columns (only group
   * rows; the data rows are left out), and one column per pivot key and value column. Without
   * row group columns, one Total row. Client-side rows only; ignored with `treeData`.
   * Default: `false`.
   */
  pivotMode?: boolean;
  /**
   * In pivot mode, a total column per value column over all pivot keys, before or after the
   * pivot columns. Default: none. Grand totals per column: `pinnedBottomSummary`.
   */
  pivotRowTotals?: 'before' | 'after';
  /**
   * The most columns pivot mode generates (pivot keys times value columns); the rest are left
   * out, with a console warning. Default: `200`.
   */
  pivotMaxColumns?: number;
  /**
   * The pivot part of the group bar: a Pivot switch, and the Rows, Columns (pivot columns,
   * from columns with `enablePivot`) and Values (from columns with `enableValue`, each with a
   * picker for its aggFunc) as chips to add and remove. `'onlyWhenPivoting'` shows it in pivot
   * mode only. While it shows, column menus leave out the items that change other columns.
   * Default: `'never'`.
   */
  pivotPanelShow?: 'always' | 'onlyWhenPivoting' | 'never';

  // Pinned Summary Rows
  pinnedTopRowData?: TData[];
  pinnedBottomRowData?: TData[];
  pinnedBottomSummary?: boolean | PinnedSummaryConfig;

  // Global search & Toolbar tools
  globalSearch?: boolean | GlobalSearchConfig;
  quickFilterText?: string;
  /**
   * Column terms in the global search: `status:active`, `battery<20`, `hired>=2024-01-01`,
   * `city:"new york"`, `state=done` (exact) and `-status:done` (exclude), next to free
   * words. A term names a column by its id, field or header (case and spaces ignored);
   * other text with a colon (`10:30`, a URL) is searched as typed. Client-side rows; a
   * server-side datasource gets the text as typed. Default: `true`.
   */
  searchSyntax?: boolean;
  /**
   * BCP 47 locale for numbers, shown and typed, and for the grid's date fields. Default:
   * `undefined`, the runtime's default locale (the browser language).
   *
   * - **Shown:** a `dataType: 'number'` column without a `valueFormatter` shows numbers with
   *   at most two decimals and thousands separators from five digits on (`12,345` and `3.14`
   *   in `'en-US'`, `12.345` and `3,14` in `'de-DE'`; years such as `2024` stay as they are).
   *   So do its averages in group rows, the summary row, the selected-cells summary and
   *   column insights, and `numberColumn()` without its own `locale`. CSV export, copy and
   *   set-filter values keep the raw number. Any `valueFormatter` replaces this format.
   * - **Typed:** the floating number filter, number terms in the global search and pasted
   *   numbers. Its decimal separator is always decimal; the other separator is a thousands
   *   separator when it follows 1 to 3 digits (not starting with 0) and exactly three digits
   *   follow it, so `1,500` is 1500 in `'en-US'` and `1.500` is 1500 in `'de-DE'` (where
   *   `1,5` is 1.5). After a longer or zero integer part it is decimal (`1234.567` and
   *   `0.001` in `'de-DE'`). The grid's own copies paste back exactly: `1.234` copied from a
   *   number column without a `valueFormatter` pastes back as 1.234, also in `'de-DE'`.
   * - **Date fields:** the date filters and the date editor write dates in this locale
   *   (`31-12-2026` in `'nl-NL'`) and open a calendar with its month names and first day of
   *   the week. Without a `locale` they are the browser's own date fields, which always
   *   follow the browser's language. How cells show dates is up to their `valueFormatter`.
   *
   * `currencyColumn` and `percentColumn` take their own `locale` for display.
   */
  locale?: string;
  columnChooser?: boolean;
  /**
   * Shows what is in a column at the top of its column menu: how many values, distinct and
   * empty ones, and for numbers and dates the lowest, highest (and average) value. Counted
   * over the rows that pass the filters (client-side rows only). Default: `true`.
   */
  columnMenuInsights?: boolean;
  csvExport?: boolean | CsvExportParams;
  /**
   * An Export Excel button in the toolbar and an "Export All Rows to Excel" item in the
   * context menu.
   * Pass `ExcelExportParams` to set the file name, sheet name and columns. Default: `false`.
   */
  excelExport?: boolean | ExcelExportParams;

  // Selection
  /**
   * Row selection: `'single'`, `'multiple'` (with checkboxes) or a `RowSelectionConfig`.
   * `false` (or leaving it out) means no row selection. Default: off.
   */
  rowSelection?: 'single' | 'multiple' | RowSelectionConfig<TData> | false;

  // Pagination & Virtualization
  pagination?: boolean;
  paginationPageSize?: number;
  paginationPageSizeSelector?: number[] | false;
  virtualization?: boolean | VirtualizationConfig;
  /** Auto-unpins columns on narrow viewports so center columns stay reachable. Defaults to `true` (`minCenterWidth: 220`). */
  responsivePinning?: boolean | ResponsivePinningConfig;

  // Inline Editing & Undo/Redo
  /**
   * Start editing with a single click instead of a double click (checkbox cells toggle on a
   * click anywhere in the cell). `ColDef.singleClickEdit` overrides it per column.
   */
  singleClickEdit?: boolean;
  /**
   * Custom cell editors by name, for use as `cellEditor: 'name'` (also from the function
   * form). Values are framework components or, in vanilla TypeScript, {@link VanillaCellEditorFn}s.
   */
  cellEditors?: Record<string, unknown>;
  undoRedoCellEditing?: boolean;
  undoRedoCellEditingLimit?: number;
  /**
   * Select a block of cells by dragging, Shift+click or Shift+arrow keys. Ctrl/Cmd+C copies
   * it as tab-separated text; with `paste` (default on), Ctrl/Cmd+V pastes clipboard text
   * into the editable cells from its top-left cell, as one undo step: clipboard columns go to
   * data columns only (the selection and row-number columns are passed over, as copy leaves
   * them out), and cells a `colSpan` covers are skipped. A single copied value fills the whole
   * block. Defaults to `false`.
   */
  cellSelection?: boolean | CellSelectionConfig<TData>;
  /**
   * While a block of two or more cells is selected (`cellSelection`), a status strip below
   * the rows (above the pagination footer) shows their Sum, Average, Min, Max and Count, as in
   * a spreadsheet. The strip keeps its place while cell selection is on, so the rows do not
   * move when a block is selected, and it never covers a cell. Default: `true`.
   */
  cellSelectionSummary?: boolean;

  // Initial state
  /**
   * State to restore when the grid is created (from `getState()`, often saved in storage).
   * Invalid fields and entries are dropped with one console warning; the rest is applied.
   * With client-side rows the saved page waits for the first rows when there are none yet.
   */
  initialState?: PartialGridState;
  initialSortModel?: SortModelItem[];
  initialFilterModel?: FilterModel;

  // Layout
  /**
   * `'fill'` (default): the grid fills its container's height and scrolls its rows inside.
   * `'content'`: the grid is as tall as its rows. Without `maxHeight` the page (or the
   * nearest scrolling ancestor) scrolls them, rows are still virtualized against what is on
   * screen, the header sticks (see `stickyHeader`) and the horizontal scrollbar sticks to
   * the bottom of the screen. With `maxHeight` it grows up to that height and then scrolls
   * inside.
   */
  heightMode?: 'fill' | 'content';
  /** CSS length (e.g. `'70vh'`, `'600px'`) capping a `heightMode: 'content'` grid. */
  maxHeight?: string;
  /**
   * In `heightMode: 'content'` without `maxHeight`: keeps the group headers, column
   * headers, floating filters and pinned top rows at the top of the screen while the page
   * scrolls. `top` is a CSS length for content above it, such as an app bar
   * (`'var(--topbar-h)'`). Default `true` in that mode; ignored otherwise, as the body then
   * scrolls by itself under a fixed header.
   */
  stickyHeader?: boolean | { top?: string };

  // Appearance & accessibility
  rowHeight?: number;
  /**
   * The columns grow to fill the grid's width, in proportion to their `width`: on first
   * display, when the grid resizes, and when columns are shown, hidden or pinned. A column
   * the user resizes keeps that width (also in `getState`), and the others fit around it;
   * `resetState()` lets it fit again. Columns only grow: none gets narrower than its `width`
   * (or its `minWidth` without a `width`), so when they do not fit the grid scrolls sideways;
   * `ColDef.flex` shrinks a column with the grid. Row-drag grip columns keep their width.
   */
  fitColumns?: boolean;
  /**
   * Height in px of one body row, from its data, for rows whose height is known before they
   * render. Return `undefined` for `rowHeight`. With `autoHeight` columns it is the row's
   * minimum. Called for every row on each render, so keep it cheap.
   */
  getRowHeight?: (params: RowHeightParams<TData>) => number | null | undefined;
  /**
   * Makes rows links: the URL of a row, or nothing for no link. The row's first column (the
   * hierarchy column with tree data or row grouping) shows its text as a real link, so
   * clicking it, middle-clicking, Ctrl/Cmd-clicking and the browser's "Open in new tab" work
   * as on any link. Middle-click and Ctrl/Cmd-click elsewhere on the row open it in a new
   * tab, and Enter on the link cell follows it (Ctrl/Cmd+Enter: new tab) unless the cell is
   * editable. In a single-page app, call `event.preventDefault()` in `onCellClicked` or
   * `onRowClicked` and navigate with your router.
   *
   * Only relative, `http(s)`, `mailto` and `tel` URLs, plus the schemes in
   * `allowedUrlSchemes`, are used; any other URL (such as `javascript:`) gives the row no
   * link, and the grid warns once in the console.
   */
  getRowHref?: (params: RowHrefParams<TData>) => string | null | undefined;
  /**
   * Extra URL schemes `getRowHref` may return besides relative, `http(s)`, `mailto` and
   * `tel` URLs, e.g. `['myapp']` for a custom app protocol (case and a trailing `:` don't
   * matter). Only list schemes you trust: never `javascript`, and `data` only for URLs you
   * build yourself.
   */
  allowedUrlSchemes?: string[];
  /**
   * CSS class(es) for a body row, from its data, e.g. `({ data }) => data.overdue ? 'overdue'
   * : undefined`. Set on the row in every zone (pinned and center), and updated when the
   * row's data changes. Not used for pinned top/bottom rows. Row backgrounds: see
   * docs/theming.md (in this package).
   */
  getRowClass?: (params: RowClassParams<TData>) => string | string[] | null | undefined;
  /**
   * The grid puts a dragged row (`ColDef.rowDrag`) in its new place itself; `onRowDragEnd`
   * still tells you, to save the order (a new `rowData` replaces it). Dragging is off while
   * rows are sorted, filtered, grouped, paged or server-side, as the order on screen then
   * isn't the rows' own order. Without it, the grid only reports the drop. Default `false`.
   */
  rowDragManaged?: boolean;
  /**
   * On a narrow screen (the grid narrower than `breakpoint`, default 600px), rows become
   * cards: the first column as the title, then up to `fields` (default 5) more columns as
   * label and value, without horizontal scrolling. A "Sort by" control replaces the header.
   * Set `ColDef.cardHidden` to leave a column out. Default: off.
   */
  cardLayout?: boolean | CardLayoutConfig;
  /**
   * How rows show: `'table'` (default), `'list'` (one card per line, as `cardLayout` on a
   * narrow screen) or `'gallery'` (cards side by side, picture on top, as many per line as
   * fit). Cards use `cardRole`, `cardHidden` and the column order. Tree data and row
   * grouping always show as a table.
   */
  layout?: GridLayout;
  /** Card size, picture height and fields of `layout: 'gallery'`. */
  galleryLayout?: GalleryLayoutConfig;
  /**
   * Buttons in the toolbar to switch the layout: `true` for Table and Gallery, or the
   * layouts to offer, e.g. `['table', 'list', 'gallery']`. The choice is part of the grid
   * state (`getState`, `onStateChanged`).
   */
  layoutToggle?: boolean | GridLayout[];
  /**
   * Filters in a sidebar next to the rows, as in a web shop: checkboxes with how many rows
   * have each value (counting the rows that pass the other filters), min–max for numbers,
   * from–to for dates. It uses the ordinary column filters, so column menus, floating
   * filters and `getState` stay in step. A Filters button in the toolbar shows and hides it;
   * on a narrow grid (below 760px) it opens as a drawer. `true` gives a section to every
   * column with a set, number or date filter (hidden columns too); `columns` picks and
   * orders them (text columns get a "Contains…" field).
   */
  filterPanel?: boolean | FilterPanelConfig;
  /**
   * Classes that body rows get while their rule returns true, e.g.
   * `{ 'row-overdue': ({ data }) => data.dueAt < Date.now() }`. Combined with `getRowClass`.
   */
  rowClassRules?: Record<string, (params: RowClassParams<TData>) => boolean>;
  /**
   * Shows the full text when the pointer rests on a cell or header whose text is cut off
   * with an ellipsis. Cells with a `tooltip` or a `cellRenderer` are left alone, apart from
   * the badges of `badgeColumn()` and `booleanColumn({ style: 'pill' })`. Default: `true`.
   */
  truncatedTextTooltip?: boolean;
  /**
   * Copying more than one cell (Ctrl/Cmd+C, the context menu) also puts an HTML table on the
   * clipboard, so pasting into a document, email or chat app keeps the table, and a
   * spreadsheet still gets one value per cell. Plain text fields get the tab-separated text.
   * Default: `true`.
   */
  copyHtml?: boolean;
  /**
   * Copying cells prefixes text a spreadsheet would run as a formula (starting with `=`, `+`,
   * `-`, `@`, tab or carriage return) with `'`, by the same rule as
   * `CsvExportParams.sanitizeFormulas`: numbers such as `-5` are left as they are. Applies to
   * the text and the HTML table on the clipboard. Text that already starts with `'` before one
   * of those characters gets one more (`'=x` copies as `''=x`). Pasting into the grid drops one
   * leading `'` before those characters again, so a copy within the grid round-trips; pasted
   * text from elsewhere loses such an apostrophe too (`'abc` keeps it). `false` copies and
   * pastes text unchanged. Default: `true`.
   */
  clipboardSanitizeFormulas?: boolean;
  /**
   * Opens the grid's own menu on a right-click on a body cell (and with the context menu key
   * or Shift+F10 on the focused cell): Copy, Copy With Headers, Export All Rows as CSV
   * (client-side rows, or with `csvExport`) and Export All Rows to Excel (with
   * `excelExport`), or the items from `getContextMenuItems`. Cells being edited and detail
   * panels keep the browser's menu. Default: `false`, or `true` when `getContextMenuItems` is
   * set.
   */
  contextMenu?: boolean;
  /**
   * The items of the context menu for a cell: built-in items by name (`'copy'`,
   * `'copyWithHeaders'`, `'exportCsv'`, `'exportExcel'`, `'separator'`) and items of your own.
   * `params.defaultItems` holds the grid's own items for the cell. Return an empty
   * array to show the browser's menu for that cell instead.
   */
  getContextMenuItems?: (params: GetContextMenuItemsParams<TData>) => ContextMenuItemDef<TData>[];
  headerHeight?: number;
  theme?: GridThemeMode;
  density?: GridDensity;
  enableCellChangeFlash?: boolean;
  ariaLabel?: string;
  noRowsMessage?: string;
  noMatchingRowsMessage?: string;
  loading?: boolean;
  /**
   * While the first rows load (`loading`, or a server-side datasource) the body shows grey
   * placeholder rows shaped like the columns instead of a "Loading…" message. Default:
   * `true`.
   */
  loadingSkeleton?: boolean;
  /**
   * Rows slide to their new place when sorting, filtering or new data moves them, and rows
   * that come into view fade in, so you can follow what moved. Not while scrolling or
   * paging, with an open detail panel or editor, or when the system asks for reduced
   * motion. Default: `true`.
   */
  animateRows?: boolean;
  /**
   * Overrides for the grid's built-in text: labels, placeholders, menus, filter operators and
   * screen reader announcements. Keys and English defaults are in `DEFAULT_LOCALE_TEXT`;
   * values are strings with `{name}` placeholders or functions of those values. Options that
   * set a text themselves (`noRowsMessage`, `ariaLabel`, `globalSearch.placeholder`,
   * `treeToggleLabel`, …) take precedence.
   */
  localeText?: LocaleText;

  /**
   * How framework components are mounted as cells, editors and detail panels. The Angular,
   * React and Vue components set it themselves: leave it unset.
   */
  componentMountAdapter?: ComponentMountAdapter;
  /** External plugins (such as `@stramien/charts`'s `gridCharts()`). */
  plugins?: GridPlugin<TData>[];

  // Event callbacks
  /**
   * Called once, inside `createGrid`, when the grid is built. It comes before every other
   * event: the events raised while building (such as the first `modelUpdated`) follow it.
   */
  onGridReady?: (event: GridReadyEvent<TData>) => void;
  onRowClicked?: (event: RowClickedEvent<TData>) => void;
  onCellClicked?: (event: CellClickedEvent<TData>) => void;
  /**
   * A row was dragged to another place. Without `rowDragManaged`, update your `rowData` in
   * the new order here; the grid shows what you give it.
   */
  onRowDragEnd?: (event: RowDragEndEvent<TData>) => void;
  /**
   * Right-click (or the context menu key, or Shift+F10) on a body cell, with or without
   * `contextMenu`. Not in editors, links, form controls or detail panels.
   */
  onCellContextMenu?: (event: CellContextMenuEvent<TData>) => void;
  onCellValueChanged?: (event: CellValueChangedEvent<TData, any>) => void;
  onSelectionChanged?: (event: SelectionChangedEvent<TData>) => void;
  onSortChanged?: (event: SortChangedEvent<TData>) => void;
  onFilterChanged?: (event: FilterChangedEvent<TData>) => void;
  onColumnResized?: (event: ColumnResizedEvent<TData>) => void;
  onColumnMoved?: (event: ColumnMovedEvent<TData>) => void;
  onColumnPinned?: (event: ColumnPinnedEvent<TData>) => void;
  onColumnVisibilityChanged?: (event: ColumnVisibilityChangedEvent<TData>) => void;
  onPaginationChanged?: (event: PaginationChangedEvent<TData>) => void;
  onStateChanged?: (event: StateChangedEvent<TData>) => void;
  onRowDetailToggled?: (event: RowDetailToggledEvent<TData>) => void;
  onTreeNodeToggled?: (event: TreeNodeToggledEvent<TData>) => void;
  onTreeExpansionChanged?: (event: TreeExpansionChangedEvent<TData>) => void;
  onPivotChanged?: (event: PivotChangedEvent<TData>) => void;

  // Find
  /**
   * Text to find in the displayed columns: matches are highlighted (ignoring case and accents)
   * without filtering any row. Rows inside collapsed groups count too. Step through them with
   * `api.findNext()` / `findPrevious()`, which expand the groups a match is in.
   */
  findSearchValue?: string;
  /**
   * A find box in the toolbar, with the match count and previous / next buttons. Ctrl/Cmd+F
   * inside the grid focuses it.
   */
  find?: boolean | { placeholder?: string };
  /** After the find text, the active match or the matches changed. */
  onFindChanged?: (event: FindChangedEvent<TData>) => void;
  onCellSelectionChanged?: (event: CellSelectionChangedEvent<TData>) => void;
  /**
   * Called after the rows the grid shows were worked out again: new or changed data, a sort,
   * filter, search or grouping, or a page of rows that arrived from a server datasource. Not
   * for a change of page in the browser: listen to `onPaginationChanged` for that.
   */
  onModelUpdated?: (event: ModelUpdatedEvent<TData>) => void;
  /** Called when the theme mode changes, with `updateOptions` or `api.setTheme()`. */
  onThemeChanged?: (event: ThemeChangedEvent<TData>) => void;
  /** Called when `localeText` changes to other texts. */
  onLocaleTextChanged?: (event: LocaleTextChangedEvent<TData>) => void;
  /**
   * Called when the user scrolls to within `rowsNearEndThreshold` rows of the last row, so the
   * app can load the next batch (infinite scroll with client-side row data). It fires once per
   * row count, not on every scroll: again after rows were added or the row data was replaced,
   * or after the user scrolled away from the end and back (to retry a failed load).
   * It also fires when the rows don't fill the grid, including when there are none. Not
   * called while `loading` is set, with pagination or with the server-side row model.
   */
  onRowsNearEnd?: (event: RowsNearEndEvent<TData>) => void;
  /** How many rows before the end `onRowsNearEnd` fires (default `10`). */
  rowsNearEndThreshold?: number;
}

export interface PaginationState {
  enabled: boolean;
  currentPage: number;
  pageSize: number;
  totalRows: number;
  totalPages: number;
  startRow: number;
  endRow: number;
}

export interface RowDataTransaction<TData = Record<string, unknown>> {
  add?: TData[];
  addIndex?: number;
  update?: TData[];
  remove?: TData[];
}

export interface RowDataTransactionResult<TData = Record<string, unknown>> {
  add: RowNode<TData>[];
  update: RowNode<TData>[];
  remove: RowNode<TData>[];
}

/** Imperative API returned by `createGrid()` and emitted via the `gridReady` event. */
export interface GridApi<TData = Record<string, unknown>> {
  // Data
  /**
   * Replaces all rows. Undo/redo steps for rows that left the data or now hold another value
   * are dropped; steps for rows that came back with the same id and value (copies) stay.
   */
  setRowData: (rowData: TData[]) => void;
  /**
   * Incrementally adds, updates, or removes rows by `getRowId` (by object without it) with
   * surgical in-place DOM patching. Only the rows it names are read, for change flashes and
   * find matches; filtering, sorting and grouping still run over all rows.
   */
  applyTransaction: (transaction: RowDataTransaction<TData>) => RowDataTransactionResult<TData>;
  /**
   * Queues a transaction and applies the queue together after `asyncTransactionWaitMillis`,
   * for frequent live updates. With `getRowId`, the queued changes of one row merge into one
   * (the last update wins). While the page is hidden the queue is held, and applied when it
   * shows again. `callback` gets the result of the batch the transaction was applied in.
   * New `rowData` (or `setRowData`) drops queued transactions, as it replaces the data.
   */
  applyTransactionAsync: (
    transaction: RowDataTransaction<TData>,
    callback?: (result: RowDataTransactionResult<TData>) => void,
  ) => void;
  /** Applies queued `applyTransactionAsync` transactions now. */
  flushAsyncTransactions: () => void;
  setColumnDefs: (columnDefs: ColumnDefItem<TData>[]) => void;
  updateOptions: (partial: Partial<GridOptions<TData>>) => void;
  getRowNode: (id: string) => RowNode<TData> | undefined;
  getDisplayedRows: () => RowNode<TData>[];
  /**
   * Real data rows matching the active filter and global search, across all pages. In the
   * server-side row model the grid holds only the rows it loaded, so these are the loaded rows.
   */
  getFilteredRows: () => RowNode<TData>[];
  /** All row nodes currently held by the grid's row model. */
  getAllRows: () => RowNode<TData>[];
  getFilteredRowCount: () => number;
  getTotalRowCount: () => number;
  /**
   * Whether the server has matching rows that the grid has not loaded: rows on other pages of
   * a paged server-side datasource, a next block of an offset datasource without pagination,
   * or a next page of a cursor datasource. Always `false` in the client-side row model, where
   * the grid holds all rows.
   */
  hasMoreRows: () => boolean;

  // Global search & filters
  setQuickFilter: (text: string) => void;
  getQuickFilter: () => string;
  /**
   * Filters the rows again: after your external filter (`isExternalFilterPresent` /
   * `doesExternalFilterPass`) changed. Fires `filterChanged`.
   */
  onFilterChanged: () => void;
  /** Whether a row passes the external filter (`true` when none is present). */
  doesRowPassExternalFilter: (node: RowNode<TData>) => boolean;
  /**
   * Replaces all column filters. A model with the same content as the current one changes
   * nothing: no reload, no page reset and no `filterChanged` or `stateChanged`.
   */
  setFilterModel: (model: FilterModel) => void;
  /** A copy of the column filters: changing it does not change the grid. */
  getFilterModel: () => FilterModel;
  setColumnFilter: (colId: string, model: ColumnFilterModel | null) => void;
  clearAllFilters: () => void;

  // Sorting
  /**
   * Replaces the sort. A model with the same columns and directions as the current one changes
   * nothing: no reload and no `sortChanged` or `stateChanged`.
   */
  setSortModel: (model: SortModelItem[]) => void;
  /** A copy of the sort: changing it does not change the grid. */
  getSortModel: () => SortModelItem[];
  toggleColumnSort: (colId: string, multiSort?: boolean) => void;

  // Scrolling
  /**
   * Scrolls the body (or the page, in page-scroll mode) to a displayed row, first moving to
   * its page when paginated. False when the row is not displayed (filtered out, under a
   * collapsed group, or not loaded).
   */
  ensureRowVisible: (rowId: string, align?: ScrollAlign) => boolean;
  /** `ensureRowVisible` by position among the filtered and sorted rows, over all pages. */
  ensureIndexVisible: (index: number, align?: ScrollAlign) => boolean;
  /**
   * How far the body is scrolled, in px: `top` from the first row (in page-scroll mode, how
   * far the page has scrolled past the body's top), `left` of the unpinned columns.
   */
  getScrollPosition: () => { top: number; left: number };
  /** Scrolls the body to a position from `getScrollPosition`, e.g. to restore a view. */
  setScrollPosition: (position: { top?: number; left?: number }) => void;

  // Pagination
  goToPage: (pageIndex: number) => void;
  goToNextPage: () => void;
  goToPreviousPage: () => void;
  goToFirstPage: () => void;
  goToLastPage: () => void;
  setPageSize: (pageSize: number) => void;
  getPaginationState: () => PaginationState;

  // Columns
  getColumns: () => ResolvedColDef<TData, unknown>[];
  setColumnWidth: (colId: string, width: number, finished?: boolean) => void;
  setColumnPinned: (colId: string, pinned: PinnedDirection) => void;
  moveColumn: (colId: string, toIndex: number, targetPinned?: PinnedDirection) => void;
  setColumnVisible: (colId: string, visible: boolean) => void;
  sizeColumnsToFit: () => void;
  autoSizeColumn: (colId: string) => void;
  /**
   * What a column holds over the rows that pass the filters: counts, and lowest / highest /
   * average for numbers and dates (formatted like the column). `null` with server-side rows
   * or an unknown column.
   */
  getColumnInsights: (colId: string) => ColumnInsights | null;
  autoSizeAllColumns: () => void;

  // Selection
  selectRow: (rowId: string, selected?: boolean) => void;
  selectAll: (scope?: 'all' | 'filtered' | 'currentPage') => void;
  deselectAll: () => void;
  /**
   * Replaces the selection with these rows and fires `selectionChanged` once (not at all when
   * the selection stays the same). Ids the grid does not hold and rows that are not selectable
   * are left out; in single selection mode the first row is selected.
   */
  setSelectedRows: (rowIds: string[]) => void;
  getSelectedNodes: () => RowNode<TData>[];
  getSelectedRows: () => TData[];

  // Inline Editing & Undo/Redo
  startEditingCell: (params: { rowId: string; colId: string }) => void;
  stopEditing: (cancel?: boolean) => void;
  /**
   * Undoes the last edit step (one edit, paste or fill). A cell whose value changed since the
   * step (by a transaction or the app) keeps its newer value. Returns whether a cell changed.
   * Arrays and plain objects compare by content. New `rowData` and `setRowData` keep the steps
   * whose rows came back with the same id and value; each server-side load of fresh rows clears
   * the history.
   */
  undoCellEditing: () => boolean;
  /** Redoes the last undone step, skipping cells that changed since the undo. */
  redoCellEditing: () => boolean;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Cell selection
  /** The selected block of cells (with `cellSelection`), or `null`. */
  getCellRange: () => CellRange | null;
  /** Count, sum, average, lowest and highest of the selected block of cells, or `null`. */
  getCellRangeSummary: () => CellRangeSummary | null;
  /** The layout in use: `'table'`, `'list'` or `'gallery'` (see `layout`). */
  getLayout: () => GridLayout;
  /** Switches the layout (and saves it in the grid state). */
  setLayout: (layout: GridLayout) => void;
  /** Selects a block of cells, or clears the selection with `null`. */
  setCellRange: (range: CellRangeParams | null) => void;

  // State Persistence
  getState: () => GridState;
  /**
   * Restores the given parts of the state. Invalid fields and entries are dropped with one
   * console warning; the rest is applied. With client-side rows the page is applied after the
   * restored filters and sort, and waits for the first rows when the grid has none.
   */
  applyState: (state: PartialGridState) => void;
  resetState: () => void;

  // Export & Clipboard
  getDataAsCsv: (params?: CsvExportParams) => string;
  exportDataAsCsv: (params?: CsvExportParams) => void;
  /**
   * The rows as an Excel workbook (.xlsx): the same rows and columns as `getDataAsCsv`, with
   * numbers, dates and booleans as real Excel values, column group headers as merged cells,
   * a frozen header and filter buttons. A sheet holds at most 1,048,576 rows (Excel's limit,
   * header rows included): rows past it are left out, with a `console.warn`. More than
   * 16,384 exported columns (Excel's column limit) throws an error.
   */
  getDataAsExcel: (params?: ExcelExportParams) => Blob;
  /**
   * Downloads the rows as an Excel file (default `export.xlsx`), compressed where the browser
   * has `CompressionStream` (all current browsers), which makes it about ten times smaller
   * than `getDataAsExcel`. The rows are read at once; the download follows a moment later.
   * The promise resolves once the download has started. When the file can't be built it
   * rejects with the error, which is also logged with `console.error`. The same row and
   * column limits as `getDataAsExcel` apply; too many columns rejects.
   */
  exportDataAsExcel: (params?: ExcelExportParams) => Promise<void>;

  // Server-Side Data Source
  setServerSideDatasource: (
    datasource: ServerSideDatasource<TData> | CursorDatasource<TData> | null,
  ) => void;
  refreshServerSide: () => void;

  // Master-Detail
  setRowExpanded: (rowId: string, expanded: boolean) => void;
  toggleRowExpanded: (rowId: string) => void;
  expandAllRows: () => void;
  collapseAllRows: () => void;
  getExpandedRowIds: () => string[];

  // Tree Data
  setTreeNodeExpanded: (rowId: string, expanded: boolean) => void;
  toggleTreeNodeExpanded: (rowId: string) => void;
  expandAllTreeNodes: () => void;
  collapseAllTreeNodes: () => void;
  getExpandedTreeNodeIds: () => string[];

  // Row grouping
  /**
   * Groups the rows by these columns, outermost first (`[]` removes grouping). Unknown ids are
   * ignored. Overrides the `rowGroup` / `rowGroupIndex` of the column definitions until the
   * definitions change their grouping or `resetState()` is called.
   */
  setRowGroupColumns: (colIds: string[]) => void;
  /** Column ids the rows are grouped by, outermost first (`[]` for no grouping). */
  getRowGroupColumns: () => string[];

  // Pivoting
  /** Turns pivot mode on or off (as `GridOptions.pivotMode`). */
  setPivotMode: (pivotMode: boolean) => void;
  /** Whether pivot mode is on (it only applies with client-side rows and without tree data). */
  isPivotMode: () => boolean;
  /**
   * Pivots by these columns, outermost first (`[]` for none). Unknown ids are ignored.
   * Overrides the `pivot` / `pivotIndex` of the column definitions until the definitions
   * change their pivot columns or `resetState()` is called.
   */
  setPivotColumns: (colIds: string[]) => void;
  getPivotColumns: () => string[];
  /**
   * Makes a column a value column with this aggFunc, or (`null`) stops it aggregating. Value
   * columns give the group rows, the pinned summary and the pivot table their aggregates.
   * Overrides the definition's `aggFunc` until the definitions change it or `resetState()`.
   */
  setColumnAggFunc: (colId: string, aggFunc: AggFunc<TData> | null) => void;
  /** Ids of the columns with an aggFunc, in column order. */
  getValueColumns: () => string[];
  /** The columns pivot mode generated, in display order (`[]` outside pivot mode). */
  getPivotResultColumns: () => ResolvedColDef<TData, unknown>[];

  // Find (findSearchValue)
  /**
   * Makes the next match active (after the last, the first), expands the collapsed groups it
   * is in and scrolls to it. When the active match is hidden in a collapsed group (typing made
   * it active), shows that one first.
   */
  findNext: () => void;
  /**
   * Makes the previous match active (before the first, the last), expands the collapsed groups
   * it is in and scrolls to it. A hidden active match is shown first, as with `findNext`.
   */
  findPrevious: () => void;
  /** Makes match number `matchNumber` (from 1) active, expands its groups and scrolls to it. */
  findGoTo: (matchNumber: number) => void;
  /** No active match; the matches stay highlighted. */
  findClearActive: () => void;
  findGetTotalMatches: () => number;
  findGetActiveMatch: () => FindMatch<TData> | undefined;

  // Pinned Summary Rows
  setPinnedTopRowData: (rows: TData[]) => void;
  setPinnedBottomRowData: (rows: TData[]) => void;

  // Theme & Lifecycle
  setTheme: (theme: GridThemeMode) => void;
  getTheme: () => GridThemeMode;
  setDensity: (density: GridDensity) => void;
  setLoading: (loading: boolean) => void;
  getRootElement: () => HTMLElement;
  getLocaleText: () => LocaleText | undefined;
  /**
   * The grid's `locale` option (`undefined`: the runtime locale), the locale that number
   * columns without a `valueFormatter` and typed numbers use.
   */
  getLocale: () => string | undefined;
  /** Registers a plugin imperatively and returns an unregister/destroy callback. */
  registerPlugin: (plugin: GridPlugin<TData>) => () => void;
  /**
   * Renders cells again in place from the current row data, for values that change without
   * a data update (a relative time, data mutated in place). Does not filter or sort again,
   * but the next global search reads every row's text afresh.
   */
  refreshCells: (params?: RefreshCellsParams) => void;
  /**
   * Subscribes to a grid event and returns the function that unsubscribes. `gridReady` fires
   * once, inside `createGrid`: a `gridReady` listener added after that is called once on the
   * next microtask, unless it is removed or the grid destroyed first.
   */
  on: <K extends keyof GridEventMap<TData>>(
    event: K,
    listener: (payload: GridEventMap<TData>[K]) => void,
  ) => () => void;
  /**
   * Removes the grid and lets go of its rows. Afterwards the methods that change something do
   * nothing and return their empty value (the first such call logs a warning); read methods
   * (`get…`, `is…`, `has…`, `can…`) still answer, with no rows.
   */
  destroy: () => void;
}
