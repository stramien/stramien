import { type GridFocusPosition, KeyboardNavigationController } from '../a11y/keyboard-nav.js';
import type {
  BuiltInAggFunc,
  CellEditorComponentParams,
  CellEditorType,
  CellRangeSummary,
  CellRendererParams,
  ColumnFilterModel,
  ColumnInsights,
  ComponentMountAdapter,
  ContextMenuItemDef,
  ContextMenuParams,
  DateFilterCondition,
  DateFilterModel,
  DetailCellRenderer,
  DetailCellRendererParams,
  FilterModel,
  FilterType,
  GlobalSearchConfig,
  GridApi,
  GridDensity,
  GridLayout,
  GridPluginToolbarItem,
  GridThemeMode,
  MountedComponentHandle,
  NumberFilterCondition,
  NumberFilterModel,
  PaginationState,
  PinnedDirection,
  ResolvedColDef,
  RowNode,
  RowSelectionConfig,
  ScrollAlign,
  SortDirection,
  SortModelItem,
  TextFilterCondition,
  TextFilterModel,
  TreeToggleLabelParams,
  VanillaCellEditorInstance,
  VirtualizationConfig,
} from '../api/types.js';
import { computeZoneSpans, spanOwnerIndex } from '../columns/col-span.js';
import { type FindActive, findTextRanges } from '../core/find.js';

type CellBounds = { top: number; bottom: number; left: number; right: number };

/**
 * Where the fill handle, dragged from `src`'s bottom-right corner to the cell at `pos`, makes
 * the selection: grown up, down or sideways (whichever the pointer is further out), or, with
 * the pointer inside, shrunk from the bottom or right edge.
 */
export function fillTarget(
  src: CellBounds,
  pos: { rowIndex: number; colIndex: number },
  direction: 'x' | 'y' | 'xy',
): CellBounds {
  const allowY = direction !== 'x';
  const allowX = direction !== 'y';
  const below = pos.rowIndex - src.bottom;
  const above = src.top - pos.rowIndex;
  const right = pos.colIndex - src.right;
  const left = src.left - pos.colIndex;
  const outY = allowY ? Math.max(below, above, 0) : 0;
  const outX = allowX ? Math.max(right, left, 0) : 0;
  if (outY > 0 && outY >= outX) {
    return below > 0 ? { ...src, bottom: pos.rowIndex } : { ...src, top: pos.rowIndex };
  }
  if (outX > 0) {
    return right > 0 ? { ...src, right: pos.colIndex } : { ...src, left: pos.colIndex };
  }
  const inY = allowY && pos.rowIndex >= src.top ? src.bottom - pos.rowIndex : 0;
  const inX = allowX && pos.colIndex >= src.left ? src.right - pos.colIndex : 0;
  if (inY > 0 && inY >= inX) return { ...src, bottom: pos.rowIndex };
  if (inX > 0) return { ...src, right: pos.colIndex };
  return src;
}

/** What find highlights: the text, the cells with matches and the active match. */
export interface FindRenderState {
  query: string;
  /** Matches per cell, by `rowId \u0001 colId`. */
  counts: Map<string, number>;
  active: FindActive | null;
  total: number;
  /** The active match's number (from 1), or 0. */
  activeNumber: number;
}

/**
 * The page's find highlights (`::highlight(st-find)`, `::highlight(st-find-active)`), shared
 * by every grid on it: each grid adds and removes only its own ranges. `null` where the
 * browser has no CSS Custom Highlight API; the match classes on cells still show.
 */
let sharedFindHighlights: { match: Highlight; active: Highlight } | null | undefined;

/**
 * Parts of a cell that are not its value: find counts matches in the formatted value only,
 * so text in these (card labels, subtitles, child counts, grips) is never highlighted.
 */
const FIND_SKIP_SELECTOR =
  '.st-card-label, .st-cell-subtitle, .st-tree-count, .st-row-drag-handle, .st-tree-toggle-btn, .st-fill-handle';

function findHighlights(): { match: Highlight; active: Highlight } | null {
  if (sharedFindHighlights !== undefined) return sharedFindHighlights;
  const registry =
    typeof CSS !== 'undefined' ? (CSS as { highlights?: HighlightRegistry }).highlights : undefined;
  if (!registry || typeof Highlight === 'undefined') {
    sharedFindHighlights = null;
    return null;
  }
  const get = (name: string) => {
    let h = registry.get(name);
    if (!h) {
      h = new Highlight();
      registry.set(name, h);
    }
    return h;
  };
  sharedFindHighlights = { match: get('st-find'), active: get('st-find-active') };
  return sharedFindHighlights;
}

import type { ColumnZones, HeaderGroupRowZones } from '../columns/column-controller.js';
import { columnAccessibleName, ROW_NUMBER_COL_ID } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import {
  isCheckedValue,
  normalizeEditorOptions,
  type ResolvedCellEditor,
} from '../editing/cell-editors.js';
import type { LocaleTextKey, LocaleTextParams, Translate } from '../i18n/locale-text.js';
import {
  BLANK_SET_KEY,
  formatLocalDate,
  getCellSubtitle,
  getFormattedCellValue,
  getRawCellValue,
  resolveColumnFilterType,
  sameCellValue,
  secondFilterCondition,
  setKeyLabel,
} from '../pipeline/filter-engine.js';
import {
  describeFilterModel,
  formatNumberFilterText,
  parseNumberFilterText,
} from '../pipeline/filter-text.js';
import type { HeaderCheckboxState } from '../selection/selection-controller.js';
import { conditionInputValues, readFilterCondition } from './filter-conditions.js';
import { type FacetKind, FilterPanel } from './filter-panel.js';
import {
  CHEVRON_ICON,
  DRAG_ICON,
  FILTER_ICON,
  MENU_ICON,
  SEARCH_ICON,
  svgIcon,
} from './svg-icon.js';
import {
  computeScrollStretch,
  contentToScrollOffset,
  type ScrollStretch,
  scrollToContentOffset,
  stretchWindow,
  VirtualHeightIndex,
} from './virtual-height-index.js';

export type RenderBodyMode = 'full' | 'scroll' | 'expand' | 'data';

export type CellFlashDirection = 'up' | 'down' | 'change';

export interface CellChangePatch {
  flash?: CellFlashDirection;
}

/**
 * Key of a change map entry meaning "too many changes to list": every rendered row is treated
 * as changed and all its cells are rendered again (without flashing). Cell keys are
 * `<rowId>\u0001<colId>` and row keys `<rowId>\u0001`, so this key never collides with one.
 */
export const ALL_ROWS_CHANGED = '\u0002all';

/** Whether a change map marks the data of this row as changed. */
function isRowChanged(cellChanges: Map<string, CellChangePatch>, rowId: string): boolean {
  return cellChanges.has(ALL_ROWS_CHANGED) || cellChanges.has(`${rowId}\u0001`);
}

/** What an export from the toolbar or context menu wrote: shown and announced afterwards. */
export interface ExportOutcome {
  rowCount: number;
  fileName: string;
}

export interface PinnedRenderRow<TData> {
  id: string;
  data?: TData;
  formattedCells?: Record<string, string>;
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

/** Space between gallery cards (px), across and down. */
const GALLERY_GAP = 14;
/** How long the toolbar shows the confirmation of an export. */
const EXPORT_STATUS_MS = 4000;

let popoverIdCounter = 0;

/**
 * The controls in a header cell that keep focus across a rebuild; filter and menu also
 * anchor a popover. 'cell' is the header cell itself.
 */
type HeaderControlRole = 'sort' | 'filter' | 'menu' | 'expandAll' | 'checkbox' | 'cell';

const HEADER_CONTROL_SELECTORS: Record<Exclude<HeaderControlRole, 'cell'>, string> = {
  sort: '.st-header-sort-btn',
  filter: '.st-filter-btn',
  menu: '.st-menu-btn',
  expandAll: '.st-tree-expand-all-btn',
  checkbox: '.st-checkbox',
};

function supportsNativePopover(): boolean {
  return typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
}

function supportsAnchorPositioning(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('position-area: block-end')
  );
}

/** Whether a context menu entry renders as an item (not a separator or an unknown name). */
function isContextMenuEntry(item: unknown): boolean {
  if (typeof item === 'object') return item !== null;
  return (
    item === 'copy' || item === 'copyWithHeaders' || item === 'exportCsv' || item === 'exportExcel'
  );
}

/** The items of a menu that can take focus, in order. */
function enabledMenuItems(list: HTMLElement): HTMLButtonElement[] {
  return [...list.querySelectorAll<HTMLButtonElement>('.st-menu-item:not(:disabled)')];
}

/**
 * Keyboard use of a menu (context menu, column menu): ArrowDown / ArrowUp move focus between
 * the enabled items and wrap around, Home and End go to the first and last, and Escape or Tab
 * call `close`. The keys stop here, so the grid's own keyboard navigation does not see them.
 */
function wireMenuKeys(list: HTMLElement, close: () => void): void {
  list.addEventListener('keydown', (e) => {
    const enabled = enabledMenuItems(list);
    const idx = enabled.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (e.key === 'ArrowDown') next = enabled[(idx + 1) % enabled.length];
    else if (e.key === 'ArrowUp') next = enabled[(idx - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
  });
}

/** String shown in an inline text/number/date editor for a raw cell value. */
function toEditorInputValue(rawVal: unknown, editorType: string): string {
  if (rawVal == null) return '';
  if (editorType === 'date') {
    if (rawVal instanceof Date) return formatLocalDate(rawVal);
    const iso = /^\d{4}-\d{2}-\d{2}/.exec(String(rawVal));
    return iso ? iso[0] : '';
  }
  return String(rawVal);
}

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

interface SuspendedEdit {
  rowId: string;
  colId: string;
  value: unknown;
  /** Set when `value` is editor text that still needs parsing. */
  textEditorType?: CellEditorType;
  /** Whether the value differs from the cell value when editing started. */
  changed: boolean;
  focused: boolean;
}

/** The DOM of one rendered pinned row, kept across renders while its id and columns stay. */
interface PinnedRowDom {
  id: string;
  wrap: HTMLDivElement;
  centerInner: HTMLDivElement;
  /** Each cell by column id, with its text holder (`null` for utility columns). */
  cells: Map<string, { cell: HTMLDivElement; value: HTMLSpanElement | null }>;
}

interface PooledRowEntry<TData> {
  rowId: string;
  node: RowNode<TData>;
  rowIdx: number;
  leftEl: HTMLDivElement | null;
  centerEl: HTMLDivElement | null;
  rightEl: HTMLDivElement | null;
  linkedRows: HTMLElement[];
  cellElsByColId: Map<string, HTMLDivElement>;
  cellHandleKeys: string[];
  expanded: boolean;
  detailEl: HTMLDivElement | null;
  detailHandle: MountedComponentHandle | null;
  leftSpacerEl: HTMLDivElement | null;
  centerSpacerEl: HTMLDivElement | null;
  rightSpacerEl: HTMLDivElement | null;
  /** Center column range whose cells this row renders (see `ColumnWindow`). */
  centerColStart: number;
  centerColEnd: number;
  /** Whether a cell of the row spans columns (`colSpan`), so spans must be undone. */
  hasSpans?: boolean;
  /** Classes from `getRowClass` / `rowClassRules` currently on the row's elements. */
  userRowClasses: string[];
  /** Whether the row's auto height must be measured again (new, or a cell changed). */
  heightDirty: boolean;
}

/**
 * The center columns whose body cells are rendered: `[start, end)`, with the width of the
 * columns before `start` as row padding. Inactive (all columns) when they all fit or the
 * width is unknown.
 */
interface ColumnWindow {
  start: number;
  end: number;
  padLeft: number;
  active: boolean;
}

/** Fewer center columns than this are always rendered in full. */
const MIN_COLUMNS_TO_WINDOW = 8;
/** Extra width rendered on each side of the visible center columns (px, at least). */
const COLUMN_OVERSCAN_PX = 240;
/** A resize handle gesture becomes a resize once the pointer has moved this far (px). */
const RESIZE_DRAG_THRESHOLD_PX = 2;
/** Alt+ArrowLeft/Right on a header cell resizes its column by this much (px)... */
const KEYBOARD_RESIZE_STEP_PX = 10;
/** ...and by this much with Shift. */
const KEYBOARD_RESIZE_LARGE_STEP_PX = 50;
/**
 * Space between the header buttons and the header cell's end edge (`.st-header-actions`): the
 * hidden state's inset and the shown state's end margin.
 */
const HEADER_ACTIONS_INSET_PX = 4;
/**
 * Header cells narrower than this get `.st-header-narrow`: on touch screens, where the filter
 * and menu buttons always show at 28px each, the filter button folds into the column menu
 * (its Filter… item) there, so the label keeps room (st-grid.css).
 */
const HEADER_NARROW_PX = 120;

/** Sets a header cell's width, and whether it counts as narrow (HEADER_NARROW_PX). */
function setHeaderCellWidth(cell: HTMLElement, width: number): void {
  cell.style.width = `${width}px`;
  cell.classList.toggle('st-header-narrow', width < HEADER_NARROW_PX);
}

/**
 * True when a column's rendered cell can change although its own value did not: it has no
 * field of its own, or derives its output through a getter, formatter, renderer or a per-row
 * class/editable callback, any of which may read other fields of the row.
 */
export function dependsOnRowData<TData>(col: ResolvedColDef<TData, unknown>): boolean {
  // Grid-owned columns (checkbox, detail toggle) are built by the renderer, not from data
  if (isUtilityColumn(col)) return false;
  return (
    !col.field ||
    col.valueGetter !== undefined ||
    col.valueFormatter !== undefined ||
    col.cellRenderer !== undefined ||
    typeof col.cellClass === 'function' ||
    typeof col.tooltip === 'function' ||
    typeof col.cellTone === 'function' ||
    typeof col.editable === 'function' ||
    typeof col.cellSubtitle === 'function' ||
    typeof col.cellEditor === 'function' ||
    typeof col.cellEditorParams === 'function'
  );
}

/** Grids at most this wide (px) get the compact `.st-narrow` toolbar and pagination layout. */
const NARROW_GRID_WIDTH = 600;

/** Value of the floating set filter's "N selected" placeholder option. */
const FLOATING_MULTI_VALUE = '\u0001st-multi';

/** Value of the floating set filter's "More…" option, which opens the column's filter. */
const FLOATING_MORE_VALUE = '\u0001st-more';

/**
 * Most values a set filter list shows at once (the filter popover's checkboxes, the floating
 * select's options). The rest are found through the search, or the popover's "More…".
 */
const SET_FILTER_LIST_CAP = 500;

/**
 * The first SET_FILTER_LIST_CAP of a column's distinct values, for a select editor without
 * `values`, and how many were left out. The cell's current value always stays (first when it
 * is past the cap); when it is not among the values the editor adds it, so one value less is
 * taken and the list never passes the cap.
 */
function capEditorValues(
  distinct: readonly string[],
  current: string,
): { values: string[]; hidden: number } {
  if (distinct.length <= SET_FILTER_LIST_CAP) return { values: [...distinct], hidden: 0 };
  const at = distinct.indexOf(current);
  if (at !== -1 && at < SET_FILTER_LIST_CAP) {
    return {
      values: distinct.slice(0, SET_FILTER_LIST_CAP),
      hidden: distinct.length - SET_FILTER_LIST_CAP,
    };
  }
  const values = distinct.slice(0, SET_FILTER_LIST_CAP - 1);
  if (at !== -1) values.unshift(current);
  return { values, hidden: distinct.length - values.length };
}

/** Pause in typing (ms) after which the set filter's search rebuilds its list. */
const SET_FILTER_SEARCH_DEBOUNCE_MS = 150;

export class DomRenderer<TData = Record<string, unknown>> {
  private readonly host: HTMLElement;
  private readonly callbacks: RendererCallbacks<TData>;
  private readonly keyboardNav = new KeyboardNavigationController();

  private rootEl!: HTMLDivElement;
  private liveRegionEl!: HTMLDivElement;
  private toolbarEl!: HTMLDivElement;
  /** rowGroupPanelShow / pivotPanelShow: the Rows, Columns and Values chips. */
  private groupBarEl!: HTMLDivElement;
  /** What the group bar shows; it is built again only when this changes. */
  private groupBarKey = '';
  private searchBoxEl: HTMLDivElement | null = null;
  private searchInputEl: HTMLInputElement | null = null;
  private searchClearBtn: HTMLButtonElement | null = null;
  private resultCountEl: HTMLSpanElement | null = null;
  private clearFiltersBtn: HTMLButtonElement | null = null;
  private columnChooserBtn: HTMLButtonElement | null = null;
  private exportCsvBtn: HTMLButtonElement | null = null;
  private exportExcelBtn: HTMLButtonElement | null = null;
  /** Toolbar text confirming the last export; clears itself after a few seconds. */
  private exportStatusEl: HTMLSpanElement | null = null;
  private exportStatusTimer: ReturnType<typeof setTimeout> | null = null;
  /** An Excel workbook is being built: further Excel exports wait for it. */
  private excelExportPending = false;
  private expandAllTreeBtn: HTMLButtonElement | null = null;
  private collapseAllTreeBtn: HTMLButtonElement | null = null;
  private pluginToolbarEl: HTMLDivElement | null = null;
  private pluginToolbarButtons = new Map<string, { btn: HTMLButtonElement; onClick: () => void }>();
  private toolbarBuilt = false;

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
  private popoverEl!: HTMLDivElement;

  private resizeObserver: ResizeObserver | null = null;
  /**
   * Observes the open detail panels (`mountRowDetail` / `teardownRowDetail`); created once,
   * on the first panel.
   */
  private detailResizeObserver: ResizeObserver | null = null;
  /**
   * Layout reads of page-scroll mode that only change with a resize or a layout option: the
   * scroll parent (null: the window), its top padding and the sticky header's `top` (null:
   * not read yet). Null when not read since the last `invalidatePageLayout`.
   */
  private pageLayout: {
    scrollParent: HTMLElement | null;
    paddingTop: number;
    headerTop: number | null;
  } | null = null;
  private mountedHandleMap = new Map<string, MountedComponentHandle>();
  private mountedDetailHandles = new Set<MountedComponentHandle>();
  private renderedDetailEls: HTMLDivElement[] = [];
  private linkedBodyRows: HTMLElement[][] = [];
  private renderedRowIds: string[] = [];
  private renderedZoneColSig = '';
  private readonly rowPool = new Map<string, PooledRowEntry<TData>>();
  /** Pinned rows rendered in the pinned top and bottom containers, with their column signature. */
  private readonly pinnedRowDom = new Map<
    HTMLDivElement,
    { colSig: string; rows: PinnedRowDom[] }
  >();
  private findBoxEl: HTMLElement | null = null;
  private findInputEl: HTMLInputElement | null = null;
  private findCountEl: HTMLElement | null = null;
  private findPrevBtn: HTMLButtonElement | null = null;
  private findNextBtn: HTMLButtonElement | null = null;
  private findDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  /** Mouse drag selecting a cell block. */
  private rangeDrag: { anchor: GridFocusPosition; moved: boolean; wholeRows?: boolean } | null =
    null;
  private suppressRowClick = false;
  /** Rendered center column range of the body rows. */
  private colWindow: ColumnWindow = { start: 0, end: 0, padLeft: 0, active: false };
  /** While > 0 every center column is rendered (e.g. to measure them all). */
  private columnWindowSuspended = 0;
  private readonly heightIndex = new VirtualHeightIndex();
  private readonly measuredRowHeights = new Map<string, number>();
  private readonly measuredDetailHeights = new Map<string, number>();
  /** Column widths `measuredRowHeights` were measured at (see `columnWidthKey`). */
  private measuredColumnWidthKey = '';
  private lastMeasuredRowHeightPx = 40;
  private renderedVirtualRange: { start: number; end: number; virtualized: boolean } = {
    start: 0,
    end: 0,
    virtualized: false,
  };
  /** How the rendered body maps scroll px onto row px: null until stretched (see C83). */
  private bodyStretch: ScrollStretch | null = null;
  /**
   * The content offset the grid last scrolled a stretched body to, and the body's `scrollTop`
   * after it. One scroll px holds several px of rows: reading the content offset back from
   * `scrollTop` (rounded by the browser) would land up to that many px off.
   */
  private stretchAnchor: { scrollTop: number; contentTop: number } | null = null;
  private scrollRafId: number | null = null;
  private hScrollLeader: 'body' | 'bar' | null = null;
  private hScrollLeaderTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSyncedBarScrollLeft = 0;
  private lastSyncedBodyScrollLeft = 0;
  private cachedSyncCenterEls: HTMLElement[] = [];
  /** The scrollLeft the grid last gave each center zone outside the body (to spot echoes). */
  private zoneSyncedScrollLeft = new WeakMap<HTMLElement, number>();
  private cachedMaxScrollLeft = 0;
  private scrolledLeftState = false;
  private scrolledRightState = false;
  private rowHeightPx = 40;
  private pendingScrollTop: number | null = null;
  /** Content height without `maxHeight`: the page (or a scrolling ancestor) scrolls the rows. */
  private pageScroll = false;
  private pageScrollHandler: (() => void) | null = null;
  private nearEndRafId: number | null = null;
  private pageResizeHandler: (() => void) | null = null;
  private headerStackEl!: HTMLDivElement;
  private rowHeightProbeEl: HTMLDivElement | null = null;
  private lastViewportHeight = 0;
  private editingCell: {
    rowId: string;
    colId: string;
    cancel: () => void;
    commit: () => boolean;
    /**
     * Ends the edit without committing or restoring the cell (its DOM is about to be
     * replaced) and returns the in-progress value, or null when nothing should be restored.
     */
    suspend: () => SuspendedEdit | null;
  } | null = null;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private floatingDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private floatingLayoutSignature = '';
  /** Floating row cells of filterable columns without a floating control. */
  private floatingSummaryCells = new Map<string, HTMLElement>();
  private floatingControls = new Map<string, HTMLInputElement | HTMLSelectElement>();
  private paginationBuilt = false;
  private paginationRangeEl: HTMLSpanElement | null = null;
  private paginationPageTextEl: HTMLSpanElement | null = null;
  private paginationSelectEl: HTMLSelectElement | null = null;
  private paginationSizesKey = '';
  private paginationBtns: {
    first: HTMLButtonElement;
    prev: HTMLButtonElement;
    next: HTMLButtonElement;
    last: HTMLButtonElement;
  } | null = null;
  /** The column a header drag is moving, while it runs. */
  private columnDragColId: string | null = null;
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
  /**
   * Row counts used for aria-rowindex / aria-rowcount (header group rows, the floating
   * filter row when shown, pinned rows).
   */
  private headerGroupRowCount = 0;
  private floatingFilterRowCount = 0;
  private pinnedTopRowCount = 0;
  private pinnedBottomRowCount = 0;
  private ariaCellIdCounter = 0;
  private readonly appliedCellClasses = new WeakMap<HTMLElement, string[]>();
  private anchoredTrigger: HTMLElement | null = null;
  private readonly anchorName: string;
  private activePopoverTrigger: HTMLElement | null = null;
  /** The button that carries aria-expanded="true" while its popover is open (markPopoverTrigger). */
  private expandedTrigger: HTMLElement | null = null;
  /**
   * The header control the open popover was opened from (filter button, column menu
   * button), so renderHeader can move the popover to the new button; null for other triggers.
   * `returnTo` is where focus goes when it closes: the button itself, or the header cell
   * when the popover was opened with keys on the cell.
   */
  private popoverHeaderOrigin: {
    colId: string;
    role: 'filter' | 'menu';
    returnTo: HeaderControlRole;
  } | null = null;
  /** The column whose header cell is the header row's tab stop (the body keeps its own). */
  private headerTabStopColId: string | null = null;
  /** The context menu (`contextMenu`): its own element, as it opens at the pointer. */
  private contextMenuEl!: HTMLDivElement;
  /**
   * Strip below the rows (above the pagination footer) that holds the selection summary, so
   * it never covers a cell. Shown while `isCellRangeSummaryEnabled`, empty or not, so the
   * body does not change height when a block is selected.
   */
  private statusStripEl!: HTMLDivElement;
  /** `cellSelectionSummary` bar in the status strip, created on first use. */
  private rangeSummaryEl: HTMLDivElement | null = null;
  private rangeSummaryRafId: number | null = null;
  /** Cursor datasource: the "could not load more" bar. */
  private loadMoreErrorEl: HTMLDivElement | null = null;
  /** `cardLayout`: rows show as cards (the grid is narrower than the breakpoint). */
  private cardMode = false;
  /** `cardLayout` / `layout`: one card per line, or a gallery of several. */
  private cardVariant: 'list' | 'gallery' | null = null;
  /** Cards per line in the gallery. */
  private galleryCols = 1;
  /** Gallery: the first card in view before the cards per line changed. */
  private galleryAnchorRow: number | null = null;
  /** Column of the last focused body cell (cards skip hidden fields in that direction). */
  private lastFocusedColIndex = 0;
  private cardSortBarEl: HTMLDivElement | null = null;
  private layoutToggleEl: HTMLDivElement | null = null;
  /** Holds the filter panel and the surface side by side. */
  private mainEl!: HTMLDivElement;
  private filterPanel: FilterPanel<TData> | null = null;
  /** The panel shows (wide grid) or the drawer is open (narrow grid). */
  private filterPanelOpen: boolean | null = null;
  /** The `filterPanel` config the panel was last placed with, to follow later changes. */
  private filterPanelCfg: { position: 'left' | 'right'; open: boolean } | null = null;
  private filterDrawerOpen = false;
  /** While the drawer is open: the scrim over the rest of the grid. */
  private filterScrimEl: HTMLDivElement | null = null;
  /** While the drawer is open: the grid parts made inert behind it. */
  private filterInertEls: HTMLElement[] = [];
  private filterOutsideListening = false;
  private filterPanelBtn: HTMLButtonElement | null = null;
  /** `animateRows`: running row animations, cancelled by the next render. */
  private rowAnimations: Animation[] = [];
  /** Placeholder rows shown while loading (`loadingSkeleton`). */
  private skeletonEls: HTMLElement[] = [];
  /** Cell the open context menu belongs to (focus returns there). */
  private contextMenuCell: HTMLElement | null = null;
  /**
   * Body cell marked `st-cell-active`: the cell holding focus (typing, paste and Delete act
   * there), whatever the input method, since `:focus-visible` skips pointer focus.
   */
  private activeCellEl: HTMLElement | null = null;
  private contextMenuDismissHandler: ((e: Event) => void) | null = null;
  /**
   * Shift+F10 is handled on keydown; the `contextmenu` event some browsers send right after
   * it is not handled (nor emitted) again. `opened`: whether the grid's menu opened.
   */
  private contextMenuKeyHandled: { at: number; opened: boolean } | null = null;

  constructor(host: HTMLElement, callbacks: RendererCallbacks<TData>) {
    this.host = host;
    this.callbacks = callbacks;
    // Unique per grid instance, so popovers of two grids never anchor to each other
    this.anchorName = `--st-anchor-${++popoverIdCounter}`;
    this.buildShell();
    this.attachCellRangeListeners();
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
    this.surfaceEl.addEventListener('keydown', (e) => this.handleGridKeyDown(e));
    // The active-cell mark follows focus (click, keyboard, script); see syncActiveCell
    this.surfaceEl.addEventListener('focusin', (e) => {
      // Focus moving into the header rows (Tab onto an off-screen header cell or floating
      // filter) is the user's next step, not an echo of a body scroll that may still hold the
      // leader: the browser's scroll of that zone must lead (handleZoneScroll), or the header
      // and the body stay apart
      if (e.target instanceof Node && this.headerStackEl.contains(e.target)) {
        this.releaseHScrollLeader();
      }
      this.syncActiveCell(e.target);
      this.followFocusWithTabStop(e.target);
    });
    this.surfaceEl.addEventListener('focusout', (e) =>
      this.syncActiveCell((e as FocusEvent).relatedTarget),
    );
    this.rootEl.addEventListener('mouseover', (e) => this.syncTruncatedTextTooltip(e));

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
    this.bodyViewportEl.addEventListener('contextmenu', (e) => this.handleBodyContextMenu(e));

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

    const claimBodyLeader = () => this.claimHScrollLeader('body');
    this.bodyCenterEl.addEventListener('touchstart', claimBodyLeader, { passive: true });
    this.bodyCenterEl.addEventListener('pointerdown', claimBodyLeader, { passive: true });
    this.bodyCenterEl.addEventListener('wheel', claimBodyLeader, { passive: true });
    this.bodyCenterEl.addEventListener(
      'scroll',
      () => {
        const left = this.bodyCenterEl.scrollLeft;
        if (this.hScrollLeader === 'bar') return;
        if (this.hScrollLeader === null && Math.abs(left - this.lastSyncedBodyScrollLeft) < 0.5) {
          return;
        }
        // Remember it, so a later programmatic scroll back here (e.g. by focusing a cell) is
        // not mistaken for the echo of a scrollbar sync
        this.lastSyncedBodyScrollLeft = left;
        this.claimHScrollLeader('body');
        this.syncHorizontalScroll(left, 'body');
      },
      { passive: true },
    );
    this.bodyViewportEl.addEventListener('scroll', () => this.handleVerticalScroll(), {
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
    const claimBarLeader = () => this.claimHScrollLeader('bar');
    this.hScrollViewportEl.addEventListener('touchstart', claimBarLeader, { passive: true });
    this.hScrollViewportEl.addEventListener('pointerdown', claimBarLeader, { passive: true });
    this.hScrollViewportEl.addEventListener('wheel', claimBarLeader, { passive: true });
    this.hScrollViewportEl.addEventListener(
      'scroll',
      () => {
        const left = this.hScrollViewportEl.scrollLeft;
        if (this.hScrollLeader === 'body') return;
        if (this.hScrollLeader === null && Math.abs(left - this.lastSyncedBarScrollLeft) < 0.5) {
          return;
        }
        this.claimHScrollLeader('bar');
        this.lastSyncedBodyScrollLeft = left;
        if (Math.abs(this.bodyCenterEl.scrollLeft - left) >= 0.5) {
          this.bodyCenterEl.scrollLeft = left;
        }
        this.syncHorizontalScroll(left, 'bar');
      },
      { passive: true },
    );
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
    const onZoneScroll = (e: Event) => this.handleZoneScroll(e);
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
    this.popoverEl = document.createElement('div');
    this.popoverEl.className = 'st-popover';
    this.popoverEl.id = `st-popover-${popoverIdCounter}`;
    if (supportsNativePopover()) {
      this.popoverEl.setAttribute('popover', 'auto');
    } else {
      this.popoverEl.dataset.stPopoverOpen = 'false';
      this.popoverEl.style.position = 'fixed';
    }
    // Escape from inside the popover closes it and returns focus to its button. Handled here
    // rather than left to the browser's light dismiss, which would focus a button that a
    // header rebuild replaced, and which the non-native fallback does not have.
    this.popoverEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.isPopoverOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      this.closePopover(true);
    });
    // Native light dismiss hides the popover without closePopover: drop the button's open
    // state then too. Checks the state rather than the event, which can be stale or coalesced.
    this.popoverEl.addEventListener('toggle', () => {
      if (!this.isPopoverOpen()) this.markPopoverTrigger(null);
    });
    this.rootEl.appendChild(this.popoverEl);

    this.contextMenuEl = document.createElement('div');
    this.contextMenuEl.className = 'st-popover st-context-menu';
    if (supportsNativePopover()) this.contextMenuEl.setAttribute('popover', 'manual');
    this.contextMenuEl.hidden = !supportsNativePopover();
    this.rootEl.appendChild(this.contextMenuEl);

    document.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        if (supportsNativePopover()) return;
        if (this.popoverEl.dataset.stPopoverOpen !== 'true') return;
        const target = e.target as Node;
        if (!this.popoverEl.contains(target) && !this.activePopoverTrigger?.contains(target)) {
          this.closePopover();
        }
      },
      { signal: this.lifetime.signal },
    );

    document.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape' && this.popoverEl.dataset.stPopoverOpen === 'true') {
          this.closePopover();
        }
      },
      { signal: this.lifetime.signal },
    );

    this.host.appendChild(this.rootEl);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        // A size change can come with a different scroll container layout
        this.invalidatePageLayout();
        for (const entry of entries) {
          if (entry.target === this.headerStackEl) {
            this.syncStickyInset();
            // Lets focused cells scroll clear of a sticky header (scroll-margin-top)
            this.rootEl.style.setProperty(
              '--st-header-stack-height',
              `${Math.ceil(this.headerStackEl.getBoundingClientRect().height)}px`,
            );
            continue;
          }
          if (entry.target === this.bodyViewportEl) {
            // A taller (or shorter) viewport needs a different set of virtual rows
            const height = Math.floor(entry.contentRect.height);
            if (height !== this.lastViewportHeight) {
              this.lastViewportHeight = height;
              this.rewindowIfNeeded();
            }
            continue;
          }
          const width = Math.floor(entry.contentRect.width);
          if (width > 0) {
            this.rootEl.classList.toggle('st-narrow', width <= NARROW_GRID_WIDTH);
            // Sidebar or drawer, by the grid's width
            this.syncFilterPanel();
            if (this.syncCardLayout(width)) {
              // Column widths (fitColumns, flex) still follow the new width
              this.callbacks.onViewportResize(width);
              this.renderAll();
              this.updateHorizontalScrollbar();
              continue;
            }
            this.callbacks.onViewportResize(width);
            this.updateHorizontalScrollbar();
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
    this.syncStickyInset();

    if (pageScroll === this.pageScroll) return;
    this.pageScroll = pageScroll;
    if (pageScroll) {
      // Scroll events do not bubble; a capturing listener on the window sees the page and
      // any scrolling ancestor
      this.pageScrollHandler = () => {
        this.closeContextMenu(false);
        this.rewindowIfNeeded();
        this.scheduleVisibleEndCheck();
      };
      this.pageResizeHandler = () => {
        // A responsive layout may change the scroll container's padding
        this.syncStickyInset();
        this.rewindowIfNeeded();
      };
      const signal = this.lifetime.signal;
      window.addEventListener('scroll', this.pageScrollHandler, {
        capture: true,
        passive: true,
        signal,
      });
      window.addEventListener('resize', this.pageResizeHandler, { passive: true, signal });
    } else {
      this.removePageScrollListeners();
    }
  }

  private removePageScrollListeners(): void {
    if (!this.pageScrollHandler) return;
    window.removeEventListener('scroll', this.pageScrollHandler, { capture: true });
    if (this.pageResizeHandler) window.removeEventListener('resize', this.pageResizeHandler);
    this.pageScrollHandler = null;
    this.pageResizeHandler = null;
  }

  /**
   * Sets `--st-sticky-inset` to the top padding of the scroll container the sticky header
   * sticks in, which CSS would otherwise add to the header's `top`. The window has none.
   */
  private syncStickyInset(): void {
    // Called on everything that can move the grid or change its scroll container's layout
    this.invalidatePageLayout();
    const padding = this.rootEl.hasAttribute('data-st-sticky')
      ? this.readPageLayout().paddingTop
      : 0;
    const value = padding > 0 ? `${padding}px` : '';
    if (this.rootEl.style.getPropertyValue('--st-sticky-inset') === value) return;
    if (value) this.rootEl.style.setProperty('--st-sticky-inset', value);
    else this.rootEl.style.removeProperty('--st-sticky-inset');
  }

  /** Built-in text (see `localeText`). */
  private t(key: LocaleTextKey, params?: LocaleTextParams): string {
    return this.callbacks.translate(key, params);
  }

  /**
   * Display label of a set filter key of `col`: the translated `blankValue` for `(Blank)`, the
   * translated label of a `booleanColumn()` key, other keys as they are.
   */
  private setValueLabel(col: ResolvedColDef<TData, unknown> | undefined, key: string): string {
    return setKeyLabel(col, key, this.callbacks.translate);
  }

  /**
   * Rebuilds the parts built once (toolbar, pagination, the filter panel's labels and
   * sections) on the next render, e.g. after the `localeText` changed.
   */
  resetStaticChrome(): void {
    this.toolbarBuilt = false;
    this.paginationBuilt = false;
    this.paginationSizesKey = '';
    this.pluginToolbarEl = null;
    this.pluginToolbarButtons.clear();
    this.filterPanel?.relabel();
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
    this.liveRegionEl.textContent = '';
    // Re-assign so assistive technologies announce repeated state transitions
    this.liveRegionEl.textContent = message;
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
    this.syncFilterPanel();
    this.syncCardLayout();
    this.syncGridRole();
    this.renderToolbar();
    this.renderHeaderGroups();
    this.renderHeader();
    this.renderFloatingFilters();
    this.renderPinnedRows();
    this.renderBody(cellChanges, bodyMode);
    this.syncStatusStrip();
    this.renderPagination();
    this.updateHorizontalScrollbar();
    this.syncHorizontalScroll();
  }

  /** Shows the status strip while it can hold a selection summary (see `statusStripEl`). */
  private syncStatusStrip(): void {
    const on = this.isCellSelectionOn() && this.callbacks.isCellRangeSummaryEnabled();
    if (this.statusStripEl.hidden === !on) return;
    this.statusStripEl.hidden = !on;
    if (on) this.scheduleRangeSummary();
  }

  private syncGridRole(): void {
    const nextRole = this.callbacks.isTreeDataEnabled() ? 'treegrid' : 'grid';
    if (this.surfaceEl.getAttribute('role') !== nextRole) {
      this.surfaceEl.setAttribute('role', nextRole);
    }
    // More than one row (rowSelection 'multiple') or cell (a cellSelection block) can be
    // selected at once
    const multi =
      this.callbacks.getSelectionConfig()?.mode === 'multiple' || this.isCellSelectionOn();
    if (multi) this.surfaceEl.setAttribute('aria-multiselectable', 'true');
    else this.surfaceEl.removeAttribute('aria-multiselectable');
    this.rootEl.classList.toggle('st-expand-on-row-click', this.callbacks.isExpandOnRowClick());
  }

  /**
   * aria-selected marks a row as selectable, so it is only written with a row selection
   * mode; without one, screen readers would announce "not selected" on every row.
   */
  private syncRowAriaSelected(rowEl: HTMLElement, selected: boolean): void {
    if (this.callbacks.getSelectionConfig()) {
      rowEl.setAttribute('aria-selected', selected ? 'true' : 'false');
    } else {
      rowEl.removeAttribute('aria-selected');
    }
  }

  /**
   * Non-disruptive data update path for live streaming / reactive rowData changes:
   * preserves header DOM nodes, floating filter focus, pagination controls, scroll position,
   * and patches changed cells in-place whenever the displayed row order hasn't changed.
   */
  renderDataUpdate(cellChanges?: Map<string, CellChangePatch>, bodyMode?: RenderBodyMode): void {
    this.syncFilterPanel();
    this.syncGridRole();
    this.renderToolbar();
    this.updateHeaderCheckboxState();
    this.syncTreeExpandAllHeader();
    this.renderFloatingFilters();
    this.renderPinnedRows();

    if (cellChanges && cellChanges.size > 0) {
      this.invalidateMeasuredHeightsForChanges(cellChanges);
    }

    if (cellChanges && this.tryPatchBodyInPlace(cellChanges)) {
      this.syncAutoRowHeightsAndDetails();
      this.renderPagination();
      this.syncHorizontalScroll();
      return;
    }

    this.renderBody(cellChanges, bodyMode ?? (cellChanges ? 'data' : 'full'));
    this.renderPagination();
    this.syncHorizontalScroll();
  }

  private invalidateMeasuredHeightsForChanges(cellChanges: Map<string, CellChangePatch>): void {
    // Every changed row has a row-level entry (`<rowId>\u0001`); walk the smaller collection
    if (this.measuredRowHeights.size === 0) return;
    if (cellChanges.has(ALL_ROWS_CHANGED)) {
      this.measuredRowHeights.clear();
      return;
    }
    for (const rowId of [...this.measuredRowHeights.keys()]) {
      if (cellChanges.has(`${rowId}\u0001`)) this.measuredRowHeights.delete(rowId);
    }
  }

  /**
   * The cells of one rendered row to patch: cells listed in `cellChanges`, plus, when the row
   * has a row-level entry (its data changed), the cells that can read other fields of the row.
   * Looks up keys per rendered row, so the cost does not grow with the number of changed rows.
   * With `ALL_ROWS_CHANGED` every data cell of the row is patched.
   */
  private collectRowPatches(
    rowId: string,
    cols: Iterable<ResolvedColDef<TData, unknown>>,
    cellChanges: Map<string, CellChangePatch>,
  ): Array<{ col: ResolvedColDef<TData, unknown>; patch: CellChangePatch }> | undefined {
    const allChanged = cellChanges.has(ALL_ROWS_CHANGED);
    const rowChanged = allChanged || cellChanges.has(`${rowId}\u0001`);
    let out: Array<{ col: ResolvedColDef<TData, unknown>; patch: CellChangePatch }> | undefined;
    for (const col of cols) {
      const refresh = allChanged ? !isUtilityColumn(col) : rowChanged && dependsOnRowData(col);
      const patch = cellChanges.get(`${rowId}\u0001${col.colId}`) ?? (refresh ? {} : undefined);
      if (!patch) continue;
      out ??= [];
      out.push({ col, patch });
    }
    return out;
  }

  /**
   * Patches the cells of a pooled row that `cellChanges` touches among `cols` (see
   * `collectRowPatches`). Only rendered cells are patched: a column without a cell in the row
   * (outside the column window) renders fresh when it scrolls in. Returns whether any of
   * `cols` had a patch, rendered or not.
   */
  private patchPooledRow(
    entry: PooledRowEntry<TData>,
    cols: Iterable<ResolvedColDef<TData, unknown>>,
    cellChanges: Map<string, CellChangePatch>,
  ): boolean {
    const patches = this.collectRowPatches(entry.rowId, cols, cellChanges);
    if (!patches) return false;
    for (const { col, patch } of patches) {
      const cellEl = entry.cellElsByColId.get(col.colId);
      if (cellEl) this.patchPooledCell(entry, col, cellEl, patch.flash);
    }
    return true;
  }

  /**
   * Renders one cell of a pooled row again from the row's current data, unless it is the
   * cell being edited. A framework component mounted for it is registered with the row, so
   * evicting the row destroys it. Returns whether the cell was patched.
   */
  private patchPooledCell(
    entry: PooledRowEntry<TData>,
    col: ResolvedColDef<TData, unknown>,
    cellEl: HTMLDivElement,
    flash?: CellFlashDirection,
  ): boolean {
    // Do not clobber a cell actively being edited by the user
    if (this.editingCell?.rowId === entry.rowId && this.editingCell.colId === col.colId) {
      return false;
    }
    const handleKey = `${entry.rowId}\u0001${col.colId}`;
    this.patchSingleCellElement(cellEl, entry.node, col, handleKey, flash);
    entry.heightDirty = true;
    if (this.mountedHandleMap.has(handleKey) && !entry.cellHandleKeys.includes(handleKey)) {
      entry.cellHandleKeys.push(handleKey);
    }
    return true;
  }

  renderHeaderGroups(): void {
    const groupRows = this.callbacks.getHeaderGroupRows();
    this.headerGroupRowCount = groupRows.length;
    this.headerRootEl.setAttribute('aria-rowindex', String(groupRows.length + 1));
    if (groupRows.length === 0) {
      this.headerGroupsRootEl.hidden = true;
      this.headerGroupsRootEl.replaceChildren();
      this.refreshCachedSyncCenterEls();
      return;
    }

    this.headerGroupsRootEl.hidden = false;
    this.headerGroupsRootEl.replaceChildren();
    const zones = this.callbacks.getColumnsByZone();
    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    const flatIndexById = new Map<string, number>();
    for (const col of [...zones.left, ...zones.center, ...zones.right]) {
      flatIndexById.set(col.colId, flatIndexById.size);
    }

    groupRows.forEach((rowZones, level) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'st-header-group-row';
      rowEl.setAttribute('role', 'row');
      rowEl.setAttribute('aria-rowindex', String(level + 1));

      const leftEl = document.createElement('div');
      leftEl.className = 'st-zone-left';
      const centerEl = document.createElement('div');
      centerEl.className = 'st-zone-center';
      const centerInnerEl = document.createElement('div');
      centerInnerEl.className = 'st-zone-center-inner';
      centerInnerEl.style.width = `${centerWidth}px`;
      centerEl.appendChild(centerInnerEl);
      const rightEl = document.createElement('div');
      rightEl.className = 'st-zone-right';

      // Every span, spacers included, is a columnheader with the aria-colindex of its first
      // column (counted left, centre, right like renderHeader), so assistive tech maps each
      // group to the columns it covers
      const fillSpans = (spans: HeaderGroupRowZones['left'], container: HTMLElement) => {
        for (const span of spans) {
          const cell = document.createElement('div');
          cell.className = 'st-header-group-cell';
          cell.setAttribute('role', 'columnheader');
          const firstColId = span.colIds[0];
          const flatIndex = firstColId === undefined ? undefined : flatIndexById.get(firstColId);
          if (flatIndex !== undefined) cell.setAttribute('aria-colindex', String(flatIndex + 1));
          cell.setAttribute('aria-colspan', String(span.colIds.length));
          if (!span.groupId) {
            cell.classList.add('st-header-group-empty');
          } else {
            const label = document.createElement('span');
            label.className = 'st-header-group-label';
            label.textContent = span.headerName;
            cell.appendChild(label);
          }
          if (span.headerClass) {
            const list = Array.isArray(span.headerClass)
              ? span.headerClass
              : span.headerClass.split(' ');
            for (const cls of list) {
              if (cls.trim()) cell.classList.add(cls.trim());
            }
          }
          cell.style.width = `${span.width}px`;
          container.appendChild(cell);
        }
      };

      fillSpans(rowZones.left, leftEl);
      fillSpans(rowZones.center, centerInnerEl);
      fillSpans(rowZones.right, rightEl);

      rowEl.append(leftEl, centerEl, rightEl);
      this.headerGroupsRootEl.appendChild(rowEl);
    });
    this.refreshCachedSyncCenterEls();
  }

  renderPinnedRows(): void {
    const topRows = this.callbacks.getPinnedTopRows();
    const bottomRows = this.callbacks.getPinnedBottomRows();
    this.pinnedTopRowCount = topRows.length;
    this.pinnedBottomRowCount = bottomRows.length;
    const headerRows = this.headerAriaRowCount();
    const topRebuilt = this.renderPinnedContainer(this.pinnedTopRootEl, topRows, headerRows + 1);
    const bottomRebuilt = this.renderPinnedContainer(
      this.pinnedBottomRootEl,
      bottomRows,
      headerRows + topRows.length + this.callbacks.getVisibleRowCount() + 1,
    );
    if (topRebuilt || bottomRebuilt) this.refreshCachedSyncCenterEls();
    this.updateAriaRowCount();
  }

  private refreshCachedSyncCenterEls(): void {
    this.cachedSyncCenterEls = [
      ...this.headerGroupsRootEl.querySelectorAll<HTMLElement>('.st-zone-center'),
      ...this.pinnedTopRootEl.querySelectorAll<HTMLElement>('.st-zone-center'),
      ...this.pinnedBottomRootEl.querySelectorAll<HTMLElement>('.st-zone-center'),
    ];
  }

  /** Ends the body's or the scrollbar's lead early, so the zones may lead again. */
  private releaseHScrollLeader(): void {
    if (this.hScrollLeaderTimer !== null) clearTimeout(this.hScrollLeaderTimer);
    this.hScrollLeaderTimer = null;
    this.hScrollLeader = null;
  }

  private claimHScrollLeader(leader: 'body' | 'bar'): void {
    this.hScrollLeader = leader;
    if (this.hScrollLeaderTimer !== null) clearTimeout(this.hScrollLeaderTimer);
    this.hScrollLeaderTimer = setTimeout(() => {
      this.hScrollLeader = null;
      this.hScrollLeaderTimer = null;
    }, 160);
  }

  /** Rows above the pinned top rows: header group rows, the header row, floating filters. */
  private headerAriaRowCount(): number {
    return this.headerGroupRowCount + 1 + this.floatingFilterRowCount;
  }

  private updateAriaRowCount(): void {
    this.surfaceEl.setAttribute(
      'aria-rowcount',
      String(
        this.headerAriaRowCount() +
          this.pinnedTopRowCount +
          this.callbacks.getVisibleRowCount() +
          this.pinnedBottomRowCount,
      ),
    );
  }

  /** The text of one pinned row cell: its formatted summary text, or its formatted value. */
  private pinnedCellText(
    pinnedRow: PinnedRenderRow<TData>,
    col: ResolvedColDef<TData, unknown>,
    api: GridApi<TData>,
  ): string {
    if (pinnedRow.formattedCells && Object.hasOwn(pinnedRow.formattedCells, col.colId)) {
      return pinnedRow.formattedCells[col.colId] ?? '';
    }
    if (!pinnedRow.data) return '';
    const node: RowNode<TData> = {
      id: pinnedRow.id,
      data: pinnedRow.data,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };
    return getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
  }

  /**
   * Renders the pinned rows of one container. Rows with the same ids under the same columns
   * keep their DOM: only changed texts, widths and row indexes are written, so a live data
   * tick does not rebuild the summary row. Returns whether the container's DOM was rebuilt.
   */
  private renderPinnedContainer(
    container: HTMLDivElement,
    rows: PinnedRenderRow<TData>[],
    firstAriaRowIndex: number,
  ): boolean {
    const prev = this.pinnedRowDom.get(container);
    if (rows.length === 0) {
      this.pinnedRowDom.delete(container);
      if (container.hidden && !container.firstChild) return false;
      container.hidden = true;
      container.replaceChildren();
      return true;
    }

    const zones = this.callbacks.getColumnsByZone();
    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    const api = this.callbacks.getApi();
    const colSig = this.getZoneColumnSignature();

    if (
      prev &&
      prev.colSig === colSig &&
      prev.rows.length === rows.length &&
      prev.rows.every((dom, i) => dom.id === rows[i]!.id)
    ) {
      const allCols = [...zones.left, ...zones.center, ...zones.right];
      const centerWidthPx = `${centerWidth}px`;
      rows.forEach((pinnedRow, pinnedIdx) => {
        const dom = prev.rows[pinnedIdx]!;
        const ariaRow = String(firstAriaRowIndex + pinnedIdx);
        if (dom.wrap.getAttribute('aria-rowindex') !== ariaRow) {
          dom.wrap.setAttribute('aria-rowindex', ariaRow);
        }
        if (dom.centerInner.style.width !== centerWidthPx) {
          dom.centerInner.style.width = centerWidthPx;
        }
        for (const col of allCols) {
          const cellDom = dom.cells.get(col.colId);
          if (!cellDom) continue;
          const widthPx = `${col.width}px`;
          if (cellDom.cell.style.width !== widthPx) cellDom.cell.style.width = widthPx;
          cellDom.cell.classList.toggle('st-cell-align-right', col.align === 'right');
          cellDom.cell.classList.toggle('st-cell-align-center', col.align === 'center');
          if (!cellDom.value) continue;
          const text = this.pinnedCellText(pinnedRow, col, api);
          if (cellDom.value.textContent !== text) cellDom.value.textContent = text;
        }
      });
      return false;
    }

    container.hidden = false;
    container.replaceChildren();
    const built: PinnedRowDom[] = [];

    rows.forEach((pinnedRow, pinnedIdx) => {
      const wrap = document.createElement('div');
      wrap.className = 'st-pinned-row-wrap';
      wrap.setAttribute('role', 'row');
      wrap.setAttribute('aria-rowindex', String(firstAriaRowIndex + pinnedIdx));

      const leftZone = document.createElement('div');
      leftZone.className = 'st-zone-left';
      const centerZone = document.createElement('div');
      centerZone.className = 'st-zone-center';
      const centerInner = document.createElement('div');
      centerInner.className = 'st-zone-center-inner';
      centerInner.style.width = `${centerWidth}px`;
      centerZone.appendChild(centerInner);
      const rightZone = document.createElement('div');
      rightZone.className = 'st-zone-right';

      const cells: PinnedRowDom['cells'] = new Map();

      const renderZone = (
        cols: ResolvedColDef<TData, unknown>[],
        target: HTMLElement,
        colStart: number,
      ) => {
        if (cols.length === 0) return;
        const rowEl = document.createElement('div');
        rowEl.className = 'st-row st-row-pinned-summary';

        cols.forEach((col, localIdx) => {
          const cell = document.createElement('div');
          cell.className = 'st-cell';
          cell.setAttribute('role', 'gridcell');
          cell.setAttribute('aria-colindex', String(colStart + localIdx + 1));
          cell.dataset.stColId = col.colId;
          cell.style.width = `${col.width}px`;
          if (col.align === 'right') cell.classList.add('st-cell-align-right');
          if (col.align === 'center') cell.classList.add('st-cell-align-center');

          let value: HTMLSpanElement | null = null;
          if (!isUtilityColumn(col)) {
            value = document.createElement('span');
            value.className = 'st-cell-value';
            value.textContent = this.pinnedCellText(pinnedRow, col, api);
            cell.appendChild(value);
          }
          cells.set(col.colId, { cell, value });

          rowEl.appendChild(cell);
        });

        target.appendChild(rowEl);
      };

      renderZone(zones.left, leftZone, 0);
      renderZone(zones.center, centerInner, zones.left.length);
      renderZone(zones.right, rightZone, zones.left.length + zones.center.length);

      wrap.append(leftZone, centerZone, rightZone);
      container.appendChild(wrap);
      built.push({ id: pinnedRow.id, wrap, centerInner, cells });
    });
    this.pinnedRowDom.set(container, { colSig, rows: built });
    return true;
  }

  private getZoneColumnSignature(): string {
    const zones = this.callbacks.getColumnsByZone();
    const ids = (cols: ResolvedColDef<TData, unknown>[]) => cols.map((c) => c.colId).join(',');
    return `${ids(zones.left)}|${ids(zones.center)}|${ids(zones.right)}`;
  }

  /**
   * Row height used for virtualization. Reads the effective `--st-row-height` so a theme
   * that overrides the token in CSS keeps the scroll math in step with the rendered rows;
   * falls back to the option/density value when the token cannot be read.
   */
  private resolveRowHeightPx(): number {
    if (this.cardMode) {
      // The CSS height and the height index follow the shown fields (hidden columns too)
      const h = this.cardHeightPx();
      this.rootEl.style.setProperty('--st-card-height', `${h}px`);
      // Gallery: N cards share a line, so each row takes 1/N of a line in the height index
      return this.cardVariant === 'gallery' ? (h + GALLERY_GAP) / this.galleryCols : h;
    }
    // Let layout resolve the token (rem, em, calc(), ...) to pixels
    if (!this.rowHeightProbeEl) {
      this.rowHeightProbeEl = document.createElement('div');
      this.rowHeightProbeEl.className = 'st-row-height-probe';
      this.rowHeightProbeEl.setAttribute('aria-hidden', 'true');
      this.rootEl.appendChild(this.rowHeightProbeEl);
    }
    const measured = this.rowHeightProbeEl.getBoundingClientRect().height;
    if (measured > 0) return measured;
    // No layout (e.g. not attached yet): accept a plain px token, else the configured value
    if (typeof getComputedStyle === 'function') {
      const token = getComputedStyle(this.rootEl).getPropertyValue('--st-row-height').trim();
      const px = /^(\d+(?:\.\d+)?)px$/.exec(token);
      if (px && Number(px[1]) > 0) return Number(px[1]);
    }
    return Math.max(1, this.callbacks.getRowHeightPx());
  }

  private getEstimatedDetailHeight(): number {
    const configured = this.callbacks.getDetailRowHeight();
    return configured && configured > 0 ? configured : 110;
  }

  /** Height of a body row without auto height: `getRowHeight`, else `rowHeight`. */
  private baseRowHeight(node: RowNode<TData>): number {
    if (this.cardMode) return this.rowHeightPx;
    return this.callbacks.getRowHeight(node) ?? this.rowHeightPx;
  }

  /**
   * Gives the row's elements its `getRowHeight` (the CSS row height follows the variable).
   * Returns whether that changed the element's height.
   */
  private applyRowHeight(rowEl: HTMLElement, node: RowNode<TData>): boolean {
    const h = this.cardMode ? undefined : this.callbacks.getRowHeight(node);
    const next = h !== undefined ? `${h}px` : '';
    if (rowEl.style.getPropertyValue('--st-row-height') === next) return false;
    if (next) rowEl.style.setProperty('--st-row-height', next);
    else rowEl.style.removeProperty('--st-row-height');
    return true;
  }

  private getEstimatedRowSlotHeight(node: RowNode<TData>, hasAutoHeight: boolean): number {
    const rowId = node.id;
    const base = this.baseRowHeight(node);
    const rowH = hasAutoHeight ? Math.max(base, this.measuredRowHeights.get(rowId) ?? base) : base;
    const detailH = this.callbacks.isRowExpanded(rowId)
      ? (this.measuredDetailHeights.get(rowId) ?? this.getEstimatedDetailHeight())
      : 0;
    return rowH + detailH;
  }

  private rebuildHeightIndex(rows: RowNode<TData>[]): void {
    // Forget measurements of rows that left the data (streaming data with new ids, replaced
    // data sets), so the caches stay bounded by the number of rows
    if (
      this.measuredRowHeights.size > rows.length ||
      this.measuredDetailHeights.size > rows.length
    ) {
      const ids = new Set(rows.map((r) => r.id));
      for (const id of this.measuredRowHeights.keys()) {
        if (!ids.has(id)) this.measuredRowHeights.delete(id);
      }
      for (const id of this.measuredDetailHeights.keys()) {
        if (!ids.has(id)) this.measuredDetailHeights.delete(id);
      }
    }
    const hasAutoHeight = this.callbacks.hasAutoHeightColumns() && !this.cardMode;
    this.heightIndex.build(rows.length, (i) =>
      this.getEstimatedRowSlotHeight(rows[i]!, hasAutoHeight),
    );
  }

  /**
   * Offset of the body's visible top from its first row, in row px (also when the body is
   * stretched). With page scrolling (content height without `maxHeight`) that is how far the
   * page has scrolled past the body's top.
   */
  private getBodyScrollTop(): number {
    if (!this.pageScroll) {
      const scrollTop = this.bodyViewportEl.scrollTop;
      const stretch = this.bodyStretch;
      if (!stretch?.stretched) return scrollTop;
      const anchor = this.stretchAnchor;
      if (anchor && scrollTop === anchor.scrollTop) return anchor.contentTop;
      return scrollToContentOffset(scrollTop, stretch);
    }
    const view = this.getPageViewport();
    const rect = this.bodyViewportEl.getBoundingClientRect();
    return Math.max(0, view.top + this.stickyHeaderHeight() - rect.top);
  }

  /** Height of the part of the page (or scroll container) the body can be seen through. */
  private getBodyViewportHeight(): number {
    if (!this.pageScroll) return this.bodyViewportEl.clientHeight || 480;
    const view = this.getPageViewport();
    return Math.max(1, view.height - this.stickyHeaderHeight()) || 480;
  }

  /** Height the sticky header covers at the top of the page viewport. */
  private stickyHeaderHeight(): number {
    if (!this.rootEl.hasAttribute('data-st-sticky')) return 0;
    const layout = this.readPageLayout();
    // Read after syncStickyInset, as its `top` subtracts the inset
    layout.headerTop ??= Number.parseFloat(getComputedStyle(this.headerStackEl).top) || 0;
    // A sticky `top` counts from the scroll container's content box, below its top padding
    return Math.max(0, layout.paddingTop + layout.headerTop + this.headerStackEl.offsetHeight);
  }

  /** The nearest scrolling ancestor (or the window) the grid scrolls with in page mode. */
  private getScrollParent(): HTMLElement | null {
    return this.readPageLayout().scrollParent;
  }

  /**
   * The page-scroll layout reads (see `pageLayout`), from the cache when it is still about
   * the grid's current place. Page scrolling reads them several times per frame; walking
   * the ancestors with getComputedStyle each time would cost a style read per ancestor.
   */
  private readPageLayout(): {
    scrollParent: HTMLElement | null;
    paddingTop: number;
    headerTop: number | null;
  } {
    const cached = this.pageLayout;
    if (
      cached &&
      (cached.scrollParent ? cached.scrollParent.contains(this.rootEl) : this.rootEl.isConnected)
    ) {
      return cached;
    }
    const scrollParent = this.findScrollParent();
    const layout = {
      scrollParent,
      paddingTop: scrollParent
        ? Number.parseFloat(getComputedStyle(scrollParent).paddingTop) || 0
        : 0,
      headerTop: null,
    };
    // A grid outside the document has no layout to keep
    this.pageLayout = this.rootEl.isConnected ? layout : null;
    return layout;
  }

  /** Forgets the page-scroll layout reads: on resize and layout option changes. */
  private invalidatePageLayout(): void {
    this.pageLayout = null;
  }

  private findScrollParent(): HTMLElement | null {
    let el = this.rootEl.parentElement;
    while (el && el !== document.body && el !== document.documentElement) {
      const { overflowY } = getComputedStyle(el);
      if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return el;
      el = el.parentElement;
    }
    return null;
  }

  private getPageViewport(): { top: number; height: number } {
    const parent = this.getScrollParent();
    if (!parent) {
      return { top: 0, height: window.innerHeight || document.documentElement.clientHeight };
    }
    const rect = parent.getBoundingClientRect();
    return { top: rect.top + parent.clientTop, height: parent.clientHeight };
  }

  /** `api.getScrollPosition`. */
  getScrollPosition(): { top: number; left: number } {
    return { top: Math.round(this.getBodyScrollTop()), left: this.bodyCenterEl.scrollLeft };
  }

  /** `api.setScrollPosition`. */
  setScrollPosition(position: { top?: number; left?: number }): void {
    if (position.left !== undefined && Number.isFinite(position.left)) {
      this.bodyCenterEl.scrollLeft = Math.max(0, position.left);
      this.syncHorizontalScroll(this.bodyCenterEl.scrollLeft, 'layout');
    }
    if (position.top !== undefined && Number.isFinite(position.top)) {
      this.scrollBodyTo(position.top);
    }
  }

  /**
   * Scrolls a displayed row (index on the current page) into view: see `ScrollAlign`.
   * False when there is no such row.
   */
  scrollRowIntoView(rowIndex: number, align: ScrollAlign): boolean {
    if (rowIndex < 0 || rowIndex >= this.callbacks.getDisplayedRows().length) return false;
    // The index may predate a page change or new data: measure against the current rows
    if (this.heightIndex.getCount() !== this.callbacks.getDisplayedRows().length) {
      this.rebuildHeightIndex(this.callbacks.getDisplayedRows());
    }
    const viewHeight = this.getBodyViewportHeight();
    const rowTop = this.heightIndex.getRowOffset(rowIndex);
    const rowHeight = this.heightIndex.getRowHeight(rowIndex) || this.rowHeightPx;
    // In page-scroll mode the body's top may still be below the visible area (negative)
    const current = this.pageScroll ? this.getPageScrollPastBody() : this.getBodyScrollTop();
    let next: number;
    if (align === 'start') next = rowTop;
    else if (align === 'end') next = rowTop + rowHeight - viewHeight;
    else if (align === 'center') next = rowTop + rowHeight / 2 - viewHeight / 2;
    else if (rowTop >= current && rowTop + rowHeight <= current + viewHeight) return true;
    else next = rowTop < current ? rowTop : rowTop + rowHeight - viewHeight;
    this.scrollBodyTo(next, current);
    return true;
  }

  /**
   * Scrolls the least that brings a displayed row's own line (without its open detail panel)
   * into view, as the browser's focus scroll would. A line taller than the viewport that is
   * partly in view stays where it is, so moving focus along it doesn't jump.
   */
  private revealRowLine(rowIndex: number): void {
    const rows = this.callbacks.getDisplayedRows();
    if (this.heightIndex.getCount() !== rows.length) this.rebuildHeightIndex(rows);
    const viewHeight = this.getBodyViewportHeight();
    const current = this.getBodyScrollTop();
    const top = this.heightIndex.getRowOffset(rowIndex);
    let height = this.heightIndex.getRowHeight(rowIndex) || this.rowHeightPx;
    const id = rows[rowIndex]?.id;
    if (id !== undefined && this.rowPool.get(id)?.expanded) {
      const detail = this.measuredDetailHeights.get(id) ?? this.getEstimatedDetailHeight();
      height = Math.max(1, height - detail);
    }
    const bottom = top + height;
    let next: number;
    if (height > viewHeight) {
      if (top < current + viewHeight && bottom > current) return;
      next = top;
    } else if (top >= current && bottom <= current + viewHeight) {
      return;
    } else {
      next = top < current ? top : bottom - viewHeight;
    }
    this.scrollBodyTo(next, current);
  }

  /** Scrolls so the body shows from `top` px below its first row. */
  private scrollBodyTo(
    top: number,
    current = this.pageScroll ? this.getPageScrollPastBody() : this.getBodyScrollTop(),
  ): void {
    if (this.pageScroll) {
      // The page clamps it; the body may not start at the top of the page
      this.scrollPageBy(top - current);
      this.renderBodyAt(Math.max(0, this.getBodyScrollTop()), 'scroll');
      return;
    }
    const max = Math.max(0, this.heightIndex.getTotalHeight() - this.getBodyViewportHeight());
    const next = Math.min(max, Math.max(0, Math.round(top)));
    this.setBodyScrollTop(next);
    this.renderBodyAt(next, 'scroll');
  }

  /**
   * The stretch for a body laid out now: `virtualized` rows taller than the browser lets an
   * element be scroll through a capped height (C83). Never with page scrolling: the page's
   * own scroll position can't be remapped.
   */
  private currentStretch(virtualized: boolean): ScrollStretch | null {
    if (this.pageScroll || !virtualized) return null;
    const stretch = computeScrollStretch(
      this.heightIndex.getTotalHeight(),
      this.getBodyViewportHeight(),
    );
    return stretch.stretched ? stretch : null;
  }

  /**
   * Scrolls the body (not the page) so its top shows `contentTop` px of rows, at scroll
   * position `scrollTop`: the same number unless the body is stretched.
   */
  private setBodyScrollTop(
    contentTop: number,
    scrollTop = this.bodyStretch ? contentToScrollOffset(contentTop, this.bodyStretch) : contentTop,
  ): void {
    if (this.pageScroll) return;
    if (!this.bodyStretch) {
      this.stretchAnchor = null;
      this.bodyViewportEl.scrollTop = scrollTop;
      return;
    }
    // Most renders keep the position: don't write (and so scroll) for nothing
    if (Math.abs(this.bodyViewportEl.scrollTop - scrollTop) >= 0.5) {
      this.bodyViewportEl.scrollTop = scrollTop;
    }
    // The position as the browser keeps it (rounded): a scroll the user makes from there,
    // however small, reads as a new position
    this.stretchAnchor = { scrollTop: this.bodyViewportEl.scrollTop, contentTop };
  }

  /** Like `getBodyScrollTop` in page-scroll mode, but negative while the body is below. */
  private getPageScrollPastBody(): number {
    const view = this.getPageViewport();
    const rect = this.bodyViewportEl.getBoundingClientRect();
    return view.top + this.stickyHeaderHeight() - rect.top;
  }

  private scrollPageBy(delta: number): void {
    if (Math.abs(delta) < 1) return;
    const parent = this.getScrollParent();
    if (parent) parent.scrollTop += delta;
    else window.scrollBy(0, delta);
  }

  private computeVirtualWindow(
    rows: RowNode<TData>[],
    scrollTop = this.getBodyScrollTop(),
    reuseHeightIndex = false,
  ): {
    start: number;
    end: number;
    virtualized: boolean;
    rowHeight: number;
    padTop: number;
    padBottom: number;
    clampedScrollTop: number;
    /** Scroll position for `clampedScrollTop`; padding is in scroll px too (see stretch). */
    scrollTop: number;
    stretch: ScrollStretch | null;
  } {
    const cfg = this.callbacks.getVirtualizationConfig();
    const rowHeight = this.rowHeightPx;
    const totalRows = rows.length;
    if (!cfg.enabled || totalRows <= cfg.threshold) {
      if (!reuseHeightIndex) this.rebuildHeightIndex(rows);
      return {
        start: 0,
        end: totalRows,
        virtualized: false,
        rowHeight,
        padTop: 0,
        padBottom: 0,
        clampedScrollTop: Math.max(0, scrollTop),
        scrollTop: Math.max(0, scrollTop),
        stretch: null,
      };
    }
    if (!reuseHeightIndex || this.heightIndex.getCount() !== totalRows) {
      this.rebuildHeightIndex(rows);
    }
    const range = this.heightIndex.computeRange(
      scrollTop,
      this.getBodyViewportHeight(),
      cfg.overscan,
    );
    const stretch = this.currentStretch(true);
    if (this.cardVariant === 'gallery' && this.galleryCols > 1) {
      // Whole lines of cards: the window starts and ends at a line, and a short last line
      // still takes a full line's height
      const n = this.galleryCols;
      const start = Math.floor(range.start / n) * n;
      const end = Math.min(totalRows, Math.ceil(range.end / n) * n);
      // A short last line takes a full line: once rendered it does so itself, before that
      // the padding holds the missing part (so the height stays the same near the end)
      const missing = end < totalRows ? (n - (totalRows % n)) % n : 0;
      // Lines stay whole: no trimming of a stretched window
      const win = stretchWindow(
        this.heightIndex,
        {
          start,
          end,
          padTop: this.heightIndex.getRowOffset(start),
          padBottom:
            this.heightIndex.getTotalHeight() -
            this.heightIndex.getRowOffset(end) +
            missing * rowHeight,
          clampedScrollTop: range.clampedScrollTop,
        },
        stretch,
        false,
      );
      return {
        ...win,
        virtualized: true,
        rowHeight,
        clampedScrollTop: range.clampedScrollTop,
        stretch,
      };
    }
    const win = stretchWindow(this.heightIndex, range, stretch);
    return {
      ...win,
      virtualized: true,
      rowHeight,
      clampedScrollTop: range.clampedScrollTop,
      stretch,
    };
  }

  private handleVerticalScroll(): void {
    this.closeContextMenu(false);
    this.rewindowIfNeeded();
    this.scheduleVisibleEndCheck();
  }

  /** Reports the last visible row once per frame (see `onVisibleRowsEnd`). */
  scheduleVisibleEndCheck(): void {
    if (this.nearEndRafId !== null || !this.callbacks.wantsVisibleRowsEnd()) return;
    this.nearEndRafId = requestAnimationFrame(() => {
      this.nearEndRafId = null;
      this.reportVisibleRowsEnd();
    });
  }

  private reportVisibleRowsEnd(): void {
    if (this.destroyed || this.callbacks.getLoading()) return;
    const rowCount = this.callbacks.getDisplayedRows().length;
    if (rowCount === 0) {
      this.callbacks.onVisibleRowsEnd(-1, 0);
      return;
    }
    if (this.heightIndex.getCount() !== rowCount) return;
    const top = this.pageScroll ? this.getPageScrollPastBody() : this.getBodyScrollTop();
    const bottom = top + this.getBodyViewportHeight();
    // In page-scroll mode the body can still be below the fold
    if (bottom <= 0) return;
    const last = this.heightIndex.findRowAtOffset(Math.max(0, bottom - 1));
    this.callbacks.onVisibleRowsEnd(last, rowCount);
  }

  /** Re-renders the body when the visible row range changed (scroll or viewport resize). */
  private rewindowIfNeeded(): void {
    if (!this.renderedVirtualRange.virtualized) return;
    if (this.scrollRafId !== null) return;
    this.scrollRafId = requestAnimationFrame(() => {
      this.scrollRafId = null;
      const rows = this.callbacks.getDisplayedRows();
      const next = this.computeVirtualWindow(rows, this.getBodyScrollTop(), true);
      if (
        next.start !== this.renderedVirtualRange.start ||
        next.end !== this.renderedVirtualRange.end ||
        !next.stretch !== !this.bodyStretch
      ) {
        this.renderBody(undefined, 'scroll');
      } else if (next.stretch) {
        // Stretched, a scroll px moves the rows further than one px: the same rows move up
        this.bodyStretch = next.stretch;
        this.setZoneVirtualPadding(next.padTop, next.padBottom);
        // A resized viewport maps the same rows to another scroll position
        this.setBodyScrollTop(next.clampedScrollTop, next.scrollTop);
        this.syncDetailPanelOffsets();
      }
    });
  }

  private tryPatchBodyInPlace(cellChanges: Map<string, CellChangePatch>): boolean {
    if (this.callbacks.getLoading() || this.callbacks.getErrorMessage() || !this.overlayEl.hidden) {
      return false;
    }
    const rows = this.callbacks.getDisplayedRows();
    if (rows.length === 0) return false;

    const nextColSig = this.getZoneColumnSignature();
    if (nextColSig !== this.renderedZoneColSig) return false;

    if (this.callbacks.hasRowHeightCallback()) {
      // New data can mean new `getRowHeight`s: rows outside the window that changed height
      // change the padding around it, which only renderBody sets
      const firstOffset = () => this.heightIndex.getRowOffset(this.renderedVirtualRange.start);
      const before = [this.heightIndex.getTotalHeight(), firstOffset()];
      this.rebuildHeightIndex(rows);
      if (this.heightIndex.getTotalHeight() !== before[0] || firstOffset() !== before[1]) {
        return false;
      }
    }

    const win = this.computeVirtualWindow(rows, this.getBodyScrollTop(), true);
    const visibleSlice = win.virtualized ? rows.slice(win.start, win.end) : rows;
    if (visibleSlice.length !== this.renderedRowIds.length) return false;
    for (let i = 0; i < visibleSlice.length; i++) {
      if (visibleSlice[i]!.id !== this.renderedRowIds[i]) return false;
    }
    const entries: PooledRowEntry<TData>[] = [];
    for (const node of visibleSlice) {
      // renderBody pools every row it renders: a row without an entry is left to it
      const entry = this.rowPool.get(node.id);
      if (!entry) return false;
      // A changed row with an open detail panel needs that panel rendered again: leave it to
      // renderBody, which reconciles detail panels
      if (entry.expanded && isRowChanged(cellChanges, node.id)) return false;
      entries.push(entry);
    }

    entries.forEach((entry, idx) => {
      const node = visibleSlice[idx]!;
      // Keep pooled node references & row selection visuals in sync
      entry.node = node;
      entry.rowIdx = win.start + idx;
      this.syncRowNumberCell(entry);
      this.applyRowSpans(entry);
      // New data can mean new row classes, also from fields that have no column
      this.syncUserRowClasses(entry);
      for (const rowEl of entry.linkedRows) {
        if (this.applyRowHeight(rowEl, node)) entry.heightDirty = true;
        rowEl.classList.toggle('st-row-selected', node.selected);
        if (rowEl.getAttribute('role') === 'row') {
          this.syncRowAriaSelected(rowEl, node.selected);
        }
        const cb = rowEl.querySelector<HTMLInputElement>('.st-checkbox');
        if (cb && cb.checked !== node.selected) {
          cb.checked = node.selected;
        }
      }
    });

    if (cellChanges.size === 0) {
      return true;
    }

    const colById = new Map<string, ResolvedColDef<TData, unknown>>();
    for (const col of this.callbacks.getDisplayedColumnsFlat()) colById.set(col.colId, col);
    for (const entry of entries) {
      // Only the row's rendered cells: with the column window on, most columns of a wide grid
      // have none
      const renderedCols: ResolvedColDef<TData, unknown>[] = [];
      for (const colId of entry.cellElsByColId.keys()) {
        const col = colById.get(colId);
        if (col) renderedCols.push(col);
      }
      this.patchPooledRow(entry, renderedCols, cellChanges);
    }

    return true;
  }

  /**
   * `api.refreshCells`: renders the rendered body cells of these rows and columns (all when
   * left out) again in place from their rows' current data. Cell components with an
   * `update` keep their state; the cell being edited is left alone. A full refresh renders
   * the pinned rows again too. Rows outside the window render fresh when scrolled to.
   */
  refreshCells(rowIds?: ReadonlySet<string>, colIds?: ReadonlySet<string>): void {
    // A theme may have changed the row height token since the last render: lay the rows out
    // again first (keeping their elements)
    if (!rowIds && !colIds && this.resolveRowHeightPx() !== this.rowHeightPx) {
      this.renderBody(undefined, 'data');
    }
    const colById = new Map<string, ResolvedColDef<TData, unknown>>();
    for (const col of this.callbacks.getDisplayedColumnsFlat()) colById.set(col.colId, col);
    let patched = false;
    for (const entry of this.rowPool.values()) {
      if (rowIds && !rowIds.has(entry.rowId)) continue;
      if (!colIds) this.syncUserRowClasses(entry);
      for (const [colId, cellEl] of entry.cellElsByColId) {
        if (colIds && !colIds.has(colId)) continue;
        const col = colById.get(colId);
        if (!col || isUtilityColumn(col)) continue;
        if (this.patchPooledCell(entry, col, cellEl)) patched = true;
      }
    }
    if (!rowIds && !colIds) this.renderPinnedRows();
    if (patched) this.syncAutoRowHeightsAndDetails();
  }

  private patchSingleCellElement(
    cellEl: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
    flash?: CellFlashDirection,
  ): void {
    const prevHandle = this.mountedHandleMap.get(handleKey);
    // A framework component that can take new params is updated in place, keeping its
    // local state; anything else is unmounted and rendered again
    const updateInPlace = Boolean(prevHandle?.update) && cellEl.isConnected;
    if (prevHandle && !updateInPlace) {
      this.safeDestroy(prevHandle, 'cell', handleKey);
      this.mountedHandleMap.delete(handleKey);
    }

    // Rebuilding the content would drop keyboard focus from a control inside the cell (e.g.
    // an action button during a live update): remember it and restore it afterwards
    const active = document.activeElement;
    const focusInside =
      active instanceof HTMLElement && active !== cellEl && cellEl.contains(active);
    const focusedAction = focusInside ? active.dataset.stAction : undefined;

    if (!updateInPlace) cellEl.replaceChildren();
    cellEl.classList.toggle('st-cell-editable', this.callbacks.isCellEditable(node, col));
    this.populateBodyCellContent(
      cellEl,
      node,
      col,
      handleKey,
      updateInPlace ? prevHandle : undefined,
    );

    if (focusInside && !cellEl.contains(document.activeElement)) {
      const same =
        focusedAction !== undefined
          ? cellEl.querySelector<HTMLElement>(
              `[data-st-action="${escapeAttr(focusedAction)}"]:not(:disabled)`,
            )
          : null;
      (same ?? cellEl).focus();
    }

    // Re-trigger flash animation cleanly if enabled
    cellEl.classList.remove('st-cell-flash-up', 'st-cell-flash-down', 'st-cell-flash-change');
    if (flash) {
      void cellEl.offsetWidth;
      if (flash === 'up') cellEl.classList.add('st-cell-flash-up');
      else if (flash === 'down') cellEl.classList.add('st-cell-flash-down');
      else cellEl.classList.add('st-cell-flash-change');
    }
  }

  updateHeaderCheckboxState(): void {
    const cb = this.headerRootEl.querySelector<HTMLInputElement>('.st-checkbox');
    if (!cb) return;
    const state = this.callbacks.getHeaderCheckboxState();
    cb.checked = state === 'checked';
    cb.indeterminate = state === 'indeterminate';
  }

  /**
   * Updates row & header selection visuals strictly in-place without rebuilding DOM nodes,
   * so single clicks never interrupt double-click cell editing or unmount custom cell components.
   */
  updateSelectionVisuals(): void {
    this.updateHeaderCheckboxState();
    const rows = this.callbacks.getDisplayedRows();
    const byId = new Map<string, boolean>();
    for (const node of rows) {
      byId.set(node.id, node.selected);
    }
    for (const rowEl of this.bodyViewportEl.querySelectorAll<HTMLElement>(
      '.st-row[data-st-row-id]',
    )) {
      // A grid nested in a detail panel keeps its own selection
      if (!this.ownsCell(rowEl)) continue;
      const id = rowEl.dataset.stRowId!;
      const selected = byId.get(id) ?? false;
      rowEl.classList.toggle('st-row-selected', selected);
      if (rowEl.getAttribute('role') === 'row') {
        this.syncRowAriaSelected(rowEl, selected);
      }
      const cb = rowEl.querySelector<HTMLInputElement>('.st-checkbox');
      if (cb && cb.checked !== selected) {
        cb.checked = selected;
      }
    }
  }

  renderToolbar(): void {
    this.renderGroupBar();
    const config = this.callbacks.getGlobalSearchConfig();
    const showSearch = Boolean(config?.enabled);
    const showChooser = this.callbacks.getColumnChooserEnabled();
    const showExport = this.callbacks.getCsvExportEnabled();
    const showExcel = this.callbacks.getExcelExportEnabled();
    const showTreeButtons = Boolean(this.callbacks.getTreeExpandAllControl()?.toolbar);
    const layouts = this.callbacks.getLayoutToggle();
    const showLayouts = layouts !== null && layouts.length > 1;
    const showFilterToggle = this.callbacks.getFilterPanelConfig() !== null;
    const pluginToolbarItems = this.callbacks.getPluginToolbarItems();
    const findBar = this.callbacks.getFindBarConfig();

    if (
      !findBar &&
      !showSearch &&
      !showChooser &&
      !showExport &&
      !showExcel &&
      !showTreeButtons &&
      !showLayouts &&
      !showFilterToggle &&
      pluginToolbarItems.length === 0
    ) {
      this.toolbarEl.hidden = true;
      this.syncPluginToolbarItems(pluginToolbarItems);
      return;
    }
    this.toolbarEl.hidden = false;

    if (!this.toolbarBuilt) {
      this.toolbarEl.replaceChildren();

      const box = document.createElement('div');
      box.className = 'st-search-box';
      box.replaceChildren(svgIcon(SEARCH_ICON));

      const input = document.createElement('input');
      input.type = 'search';
      input.className = 'st-search-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.addEventListener('input', () => {
        const val = input.value;
        this.updateSearchClearVisibility(val);
        if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
        const delay = this.callbacks.getGlobalSearchConfig()?.debounceMs ?? 150;
        if (delay <= 0) {
          this.callbacks.onQuickFilterInput(val);
        } else {
          this.searchDebounceTimer = setTimeout(() => {
            this.callbacks.onQuickFilterInput(val);
          }, delay);
        }
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && input.value) {
          e.preventDefault();
          input.value = '';
          this.updateSearchClearVisibility('');
          if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
          this.callbacks.onQuickFilterInput('');
        }
      });

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'st-search-clear';
      clearBtn.setAttribute('aria-label', this.t('clearSearch'));
      clearBtn.textContent = '×';
      clearBtn.hidden = true;
      clearBtn.addEventListener('click', () => {
        input.value = '';
        this.updateSearchClearVisibility('');
        if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
        this.callbacks.onQuickFilterInput('');
        input.focus();
      });

      box.append(input, clearBtn);

      const meta = document.createElement('div');
      meta.className = 'st-toolbar-meta';

      const countSpan = document.createElement('span');
      countSpan.className = 'st-result-count';

      const clearFiltersBtn = document.createElement('button');
      clearFiltersBtn.type = 'button';
      clearFiltersBtn.className = 'st-clear-filters-btn';
      clearFiltersBtn.textContent = this.t('clearFilters');
      clearFiltersBtn.hidden = true;
      clearFiltersBtn.addEventListener('click', () => {
        this.callbacks.onClearAllFilters();
      });

      const chooserBtn = document.createElement('button');
      chooserBtn.type = 'button';
      chooserBtn.className = 'st-toolbar-btn st-column-chooser-btn';
      chooserBtn.textContent = this.t('columns');
      chooserBtn.setAttribute('aria-haspopup', 'dialog');
      chooserBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openColumnChooserPopover(chooserBtn);
      });

      const exportBtn = document.createElement('button');
      exportBtn.type = 'button';
      exportBtn.className = 'st-toolbar-btn st-export-csv-btn';
      exportBtn.textContent = this.t('exportCsv');
      exportBtn.addEventListener('click', () => this.exportCsv());

      const excelBtn = document.createElement('button');
      excelBtn.type = 'button';
      excelBtn.className = 'st-toolbar-btn st-export-excel-btn';
      excelBtn.textContent = this.t('exportExcel');
      excelBtn.addEventListener('click', () => this.exportExcel());

      const exportStatus = document.createElement('span');
      exportStatus.className = 'st-export-status';
      // Read out through the grid's live region; this is the visible copy
      exportStatus.setAttribute('aria-hidden', 'true');
      exportStatus.hidden = true;

      const expandAllBtn = document.createElement('button');
      expandAllBtn.type = 'button';
      expandAllBtn.className = 'st-toolbar-btn st-expand-all-btn';
      expandAllBtn.textContent = this.t('expandAll');
      expandAllBtn.addEventListener('click', () => this.callbacks.onExpandAllTreeNodes());

      const collapseAllBtn = document.createElement('button');
      collapseAllBtn.type = 'button';
      collapseAllBtn.className = 'st-toolbar-btn st-collapse-all-btn';
      collapseAllBtn.textContent = this.t('collapseAll');
      collapseAllBtn.addEventListener('click', () => this.callbacks.onCollapseAllTreeNodes());

      const layoutGroup = document.createElement('div');
      layoutGroup.className = 'st-layout-toggle';
      layoutGroup.setAttribute('role', 'group');
      layoutGroup.setAttribute('aria-label', this.t('layoutToggle'));

      const filtersBtn = document.createElement('button');
      filtersBtn.type = 'button';
      filtersBtn.className = 'st-toolbar-btn st-filter-panel-btn';
      filtersBtn.addEventListener('click', () => this.toggleFilterPanel());

      const pluginToolbarEl = document.createElement('div');
      pluginToolbarEl.className = 'st-plugin-toolbar-items';
      pluginToolbarEl.style.display = 'contents';

      meta.append(
        countSpan,
        clearFiltersBtn,
        expandAllBtn,
        collapseAllBtn,
        filtersBtn,
        layoutGroup,
        pluginToolbarEl,
        chooserBtn,
        exportBtn,
        excelBtn,
        exportStatus,
      );
      this.layoutToggleEl = layoutGroup;
      this.filterPanelBtn = filtersBtn;
      this.pluginToolbarEl = pluginToolbarEl;
      const findBox = this.createFindBox();
      this.toolbarEl.append(box, findBox, meta);

      this.searchBoxEl = box;
      this.searchInputEl = input;
      this.searchClearBtn = clearBtn;
      this.resultCountEl = countSpan;
      this.clearFiltersBtn = clearFiltersBtn;
      this.columnChooserBtn = chooserBtn;
      this.exportCsvBtn = exportBtn;
      this.exportExcelBtn = excelBtn;
      this.exportStatusEl = exportStatus;
      this.expandAllTreeBtn = expandAllBtn;
      this.collapseAllTreeBtn = collapseAllBtn;
      this.toolbarBuilt = true;
    }

    if (this.searchBoxEl) {
      this.searchBoxEl.hidden = !showSearch;
    }
    if (this.findBoxEl) {
      this.findBoxEl.hidden = !findBar;
      if (this.findInputEl) {
        this.findInputEl.placeholder = findBar?.placeholder ?? this.t('findPlaceholder');
      }
      this.updateFindBar();
    }
    this.renderLayoutToggle(showLayouts ? layouts : null);
    this.syncFilterPanelButton(showFilterToggle);
    if (this.searchInputEl && config) {
      this.searchInputEl.placeholder = config.placeholder;
      this.searchInputEl.setAttribute('aria-label', config.ariaLabel);
    }

    const currentQuery = this.callbacks.getQuickFilterText();
    if (
      this.searchInputEl &&
      document.activeElement !== this.searchInputEl &&
      this.searchInputEl.value !== currentQuery
    ) {
      this.searchInputEl.value = currentQuery;
    }
    if (this.searchInputEl) {
      this.updateSearchClearVisibility(this.searchInputEl.value);
    }

    const filtered = this.callbacks.getFilteredRowCount();
    const total = this.callbacks.getTotalRowCount();
    const hasColumnFilters = Object.keys(this.callbacks.getFilterModel()).length > 0;
    const hasSearch = currentQuery.trim().length > 0;

    if (this.resultCountEl) {
      this.resultCountEl.hidden = !(config ? config.showResultCount : true);
      // Filtered wording whenever rows are hidden, by an external filter too
      this.resultCountEl.textContent =
        hasColumnFilters || hasSearch || filtered !== total
          ? this.t('rowCountFiltered', {
              filtered: filtered.toLocaleString(),
              total: total.toLocaleString(),
            })
          : this.t('rowCount', { count: total.toLocaleString() });
    }

    if (this.clearFiltersBtn) {
      this.clearFiltersBtn.hidden = !(hasColumnFilters || hasSearch);
    }
    if (this.columnChooserBtn) {
      this.columnChooserBtn.hidden = !showChooser;
    }
    if (this.exportCsvBtn) {
      this.exportCsvBtn.hidden = !showExport;
    }
    if (this.exportExcelBtn) this.exportExcelBtn.hidden = !showExcel;
    if (this.expandAllTreeBtn) this.expandAllTreeBtn.hidden = !showTreeButtons;
    if (this.collapseAllTreeBtn) this.collapseAllTreeBtn.hidden = !showTreeButtons;
    this.syncPluginToolbarItems(pluginToolbarItems);
  }

  /** Downloads the CSV export and confirms it. */
  private exportCsv(): void {
    this.confirmExport(this.callbacks.onExportCsv());
  }

  /**
   * Starts the Excel export: the toolbar button is `aria-busy` until the workbook is built,
   * and the download is confirmed then, or the failure announced (it is already logged). A
   * second request while one is building is ignored.
   */
  private exportExcel(): void {
    if (this.excelExportPending) return;
    const done = () => {
      this.excelExportPending = false;
      this.exportExcelBtn?.removeAttribute('aria-busy');
    };
    this.excelExportPending = true;
    this.exportExcelBtn?.setAttribute('aria-busy', 'true');
    let pending: Promise<ExportOutcome | null>;
    try {
      // The sheet is built at once (a value getter may throw); only the deflating is async
      pending = this.callbacks.onExportExcel();
    } catch (err) {
      done();
      throw err;
    }
    void pending
      .then(
        (outcome) => {
          if (!this.destroyed) this.confirmExport(outcome);
        },
        () => {
          if (!this.destroyed) this.showExportStatus(this.t('exportFailed'));
        },
      )
      .finally(done);
  }

  /** Announces a finished export and shows it in the toolbar for a few seconds. */
  private confirmExport(outcome: ExportOutcome | null): void {
    if (!outcome) return;
    this.showExportStatus(
      this.t('exportDone', {
        count: outcome.rowCount.toLocaleString(),
        fileName: outcome.fileName,
      }),
    );
  }

  /** Announces an export's outcome and shows it in the toolbar for a few seconds. */
  private showExportStatus(message: string): void {
    this.announce(message);
    const status = this.exportStatusEl;
    if (!status) return;
    status.textContent = message;
    status.hidden = false;
    if (this.exportStatusTimer) clearTimeout(this.exportStatusTimer);
    this.exportStatusTimer = setTimeout(() => {
      this.exportStatusTimer = null;
      status.hidden = true;
      status.textContent = '';
    }, EXPORT_STATUS_MS);
  }

  private syncPluginToolbarItems(items: GridPluginToolbarItem[]): void {
    const host = this.pluginToolbarEl;
    if (!host) return;
    const nextIds = new Set(items.map((item) => item.id));
    for (const [id, entry] of [...this.pluginToolbarButtons]) {
      if (!nextIds.has(id)) {
        entry.btn.remove();
        this.pluginToolbarButtons.delete(id);
      }
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      let entry = this.pluginToolbarButtons.get(item.id);
      if (!entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-toolbar-btn st-plugin-toolbar-btn';
        btn.dataset.stPluginItem = item.id;
        const created = { btn, onClick: item.onClick };
        btn.addEventListener('click', () => created.onClick());
        this.pluginToolbarButtons.set(item.id, created);
        entry = created;
      } else {
        entry.onClick = item.onClick;
      }
      const btn = entry.btn;
      if (btn.textContent !== item.label) btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      if (item.active !== undefined) {
        btn.setAttribute('aria-pressed', String(Boolean(item.active)));
        btn.classList.toggle('is-active', Boolean(item.active));
      } else {
        btn.removeAttribute('aria-pressed');
        btn.classList.remove('is-active');
      }
      // Only a button that is new or out of order moves: moving one drops its keyboard focus
      if (host.children[i] !== btn) host.insertBefore(btn, host.children[i] ?? null);
    }
  }

  private updateSearchClearVisibility(val: string): void {
    if (this.searchClearBtn) {
      this.searchClearBtn.hidden = val.length === 0;
    }
  }

  renderHeader(): void {
    const zones = this.callbacks.getColumnsByZone();
    const flatCols = this.callbacks.getDisplayedColumnsFlat();
    const sortModel = this.callbacks.getSortModel();
    const filterModel = this.callbacks.getFilterModel();

    this.surfaceEl.setAttribute('aria-colcount', String(flatCols.length));

    // The header is built from scratch, which destroys the focused button (a sort from the
    // keyboard, app code changing the sort or filters): focus goes to the new one afterwards
    const active = document.activeElement;
    const focusedControl =
      active && this.headerRootEl.contains(active) ? this.headerControlOf(active) : null;

    this.headerLeftEl.replaceChildren();
    this.headerCenterInnerEl.replaceChildren();
    this.headerRightEl.replaceChildren();

    let flatIdx = 0;
    const renderZone = (cols: ResolvedColDef<TData, unknown>[], container: HTMLElement) => {
      for (const col of cols) {
        const cell = this.createHeaderCell(col, flatIdx, sortModel, filterModel);
        container.appendChild(cell);
        flatIdx++;
      }
    };

    renderZone(zones.left, this.headerLeftEl);
    renderZone(zones.center, this.headerCenterInnerEl);
    renderZone(zones.right, this.headerRightEl);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.headerCenterInnerEl.style.width = `${centerWidth}px`;

    // The header row keeps one tab stop: on the same column, else (that column is gone) on
    // the first header cell
    const stop =
      (this.headerTabStopColId !== null ? this.headerCellFor(this.headerTabStopColId) : null) ??
      this.headerRootEl.querySelector<HTMLElement>('.st-header-cell');
    if (stop) this.setOwnTabStop(stop);

    if (focusedControl) this.restoreHeaderFocus(focusedControl.colId, focusedControl.role);
    this.reanchorHeaderPopover();
  }

  /** The column and role of a header control; 'cell' for the header cell or anything else in it. */
  private headerControlOf(el: Element): { colId: string; role: HeaderControlRole } | null {
    const cell = el.closest<HTMLElement>('.st-header-cell');
    const colId = cell?.dataset.stColId;
    if (!cell || colId === undefined) return null;
    for (const [role, selector] of Object.entries(HEADER_CONTROL_SELECTORS)) {
      const control = el.closest(selector);
      if (control && cell.contains(control)) return { colId, role: role as HeaderControlRole };
    }
    return { colId, role: 'cell' };
  }

  /** This grid's header cell for a column, if the column is displayed. */
  private headerCellFor(colId: string): HTMLElement | null {
    return this.headerRootEl.querySelector<HTMLElement>(
      `.st-header-cell[data-st-col-id="${escapeAttr(colId)}"]`,
    );
  }

  /**
   * Focuses a control (sort, filter or column menu button, ...) of a column's header cell,
   * for when the header was built again under the control that had focus (sort, filter
   * Apply/Clear, column menu items, app code). When that control is gone, focus goes where
   * arrow keys would put it: the header cell. The cell becomes the header row's tab stop and
   * keyboard navigation carries on from it.
   * Returns false when the column is no longer displayed.
   */
  private restoreHeaderFocus(colId: string, role: HeaderControlRole): boolean {
    const cell = this.headerCellFor(colId);
    if (!cell) return false;
    const control =
      role === 'cell' ? null : cell.querySelector<HTMLElement>(HEADER_CONTROL_SELECTORS[role]);
    // A control the CSS hides (the funnel of a narrow header on a touch screen) cannot take focus
    const target = control && getComputedStyle(control).display !== 'none' ? control : cell;
    this.keyboardNav.setPosition({ rowIndex: -1, colIndex: Number(cell.dataset.stColIndex) });
    this.setOwnTabStop(cell);
    target.focus({ preventScroll: true });
    return true;
  }

  /**
   * After a header rebuild, a popover opened from a header button would lose its anchor (and
   * jump to the viewport's corner): it moves to the new button for the same column and role,
   * or closes when that column is gone.
   */
  private reanchorHeaderPopover(): void {
    const origin = this.popoverHeaderOrigin;
    const trigger = this.activePopoverTrigger;
    if (!origin || !trigger || trigger.isConnected || !this.isPopoverOpen()) return;
    const next = this.headerCellFor(origin.colId)?.querySelector<HTMLElement>(
      HEADER_CONTROL_SELECTORS[origin.role],
    );
    if (!next) {
      this.closePopover();
      return;
    }
    this.activePopoverTrigger = next;
    this.markPopoverTrigger(next);
    if (supportsNativePopover() && supportsAnchorPositioning()) {
      trigger.style.removeProperty('anchor-name');
      next.style.setProperty('anchor-name', this.anchorName);
      this.anchoredTrigger = next;
    } else {
      this.positionPopoverFallback(next);
    }
  }

  private createHeaderCell(
    col: ResolvedColDef<TData, unknown>,
    flatIndex: number,
    sortModel: SortModelItem[],
    filterModel: FilterModel,
  ): HTMLDivElement {
    const cell = document.createElement('div');
    cell.className = 'st-header-cell';
    cell.setAttribute('role', 'columnheader');
    cell.setAttribute('aria-colindex', String(flatIndex + 1));
    cell.dataset.stColId = col.colId;
    cell.dataset.stRowIndex = '-1';
    cell.dataset.stColIndex = String(flatIndex);
    cell.tabIndex = -1;
    setHeaderCellWidth(cell, col.width);

    if (col.align === 'right') cell.classList.add('st-header-align-right');
    if (col.align === 'center') cell.classList.add('st-header-align-center');
    if (col.headerClass) {
      const classes = Array.isArray(col.headerClass) ? col.headerClass : col.headerClass.split(' ');
      for (const cls of classes) {
        if (cls.trim()) cell.classList.add(cls.trim());
      }
    }

    // Selection header checkbox
    if (col.isSelectionColumn) {
      const selCfg = this.callbacks.getSelectionConfig();
      if (selCfg?.mode === 'multiple' && selCfg.headerCheckbox) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'st-checkbox';
        cb.setAttribute('aria-label', this.t('selectAllRows'));
        // Space or Enter on the header cell toggles it (see handleHeaderCellKeys)
        cb.tabIndex = -1;
        const state = this.callbacks.getHeaderCheckboxState();
        cb.checked = state === 'checked';
        cb.indeterminate = state === 'indeterminate';
        cb.addEventListener('change', () => this.callbacks.onToggleHeaderCheckbox());
        cell.style.justifyContent = 'center';
        cell.appendChild(cb);
      }
      return cell;
    }

    if (col.isRowNumberColumn) {
      cell.classList.add('st-header-row-number');
      cell.setAttribute('aria-label', this.t('rowNumberHeader'));
      return cell;
    }

    if (col.isDetailColumn) {
      return cell;
    }

    // The header's name is the column name alone: without this it is built from all of its
    // content, filter and menu button labels included ("Name Filter Name Column actions…"),
    // which screen readers read on every move into the column. The buttons keep their labels.
    // A header left empty is still named (from the field or id), except a row-drag grip's
    const accessibleName = columnAccessibleName(col);
    if (col.headerName || !col.noHeaderMenu) cell.setAttribute('aria-label', accessibleName);

    // Set aria-sort ONLY when sorted (never aria-sort="none")
    const sortIndex = sortModel.findIndex((s) => s.colId === col.colId);
    const sortEntry = sortIndex >= 0 ? sortModel[sortIndex] : undefined;
    if (sortEntry) {
      cell.setAttribute('aria-sort', sortEntry.sort === 'asc' ? 'ascending' : 'descending');
    }

    const content = document.createElement('div');
    content.className = 'st-header-content';

    if (
      this.callbacks.getTreeExpandAllControl()?.header &&
      col.colId === this.callbacks.getTreeColumnId()
    ) {
      cell.classList.add('st-header-has-expand-all');
      const expandAllBtn = this.createTreeExpandAllButton();
      content.appendChild(expandAllBtn);
    }

    if (col.sortable) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-header-sort-btn';
      // Header buttons are not tab stops: the header cell is (one roving stop for the row).
      // Enter on the cell sorts, Alt+ArrowDown opens the column menu (handleHeaderCellKeys)
      btn.tabIndex = -1;

      const label = document.createElement('span');
      label.className = 'st-header-label';
      label.textContent = col.headerName;

      const sortIcon = document.createElement('span');
      sortIcon.className = 'st-sort-indicator';
      sortIcon.setAttribute('aria-hidden', 'true');

      btn.append(label, sortIcon);

      if (sortEntry && sortModel.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'st-sort-order';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = String(sortIndex + 1);
        btn.appendChild(badge);
      }

      btn.addEventListener('click', (e) => {
        this.callbacks.onToggleSort(col.colId, e.shiftKey);
      });

      content.appendChild(btn);
    } else {
      const label = document.createElement('span');
      label.className = 'st-header-label st-header-static';
      label.textContent = col.headerName;
      content.appendChild(label);
    }

    cell.appendChild(content);

    // Filter + Column Menu buttons
    const actions = document.createElement('div');
    actions.className = 'st-header-actions';

    const filterType = resolveColumnFilterType(col);
    if (filterType) {
      const filterBtn = document.createElement('button');
      filterBtn.type = 'button';
      filterBtn.className = 'st-header-icon-btn st-filter-btn';
      filterBtn.tabIndex = -1;
      filterBtn.setAttribute('aria-label', this.t('filterColumn', { column: accessibleName }));
      filterBtn.setAttribute('aria-haspopup', 'dialog');
      filterBtn.replaceChildren(svgIcon(FILTER_ICON));
      if (filterModel[col.colId]) {
        filterBtn.classList.add('st-active');
      }
      filterBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openFilterPopover(col, filterBtn);
      });
      actions.appendChild(filterBtn);
    }

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'st-header-icon-btn st-menu-btn';
    menuBtn.tabIndex = -1;
    menuBtn.setAttribute('aria-label', this.t('columnActions', { column: accessibleName }));
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.replaceChildren(svgIcon(MENU_ICON));
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openColumnMenuPopover(col, menuBtn);
    });
    // A row-drag grip column has nothing to name in a column menu
    if (!col.noHeaderMenu) actions.appendChild(menuBtn);

    cell.appendChild(actions);

    // Column reordering: a pointer drag from the header (see startColumnDrag)
    if (col.movable) {
      cell.classList.add('st-header-movable');
      cell.addEventListener('pointerdown', (e) => this.startColumnDrag(col.colId, e));
      // The header renders again during a drag (auto-scroll, data): keep the source marked
      if (this.columnDragColId === col.colId) cell.classList.add('st-dragging');
    }

    // Column Resize Handle
    if (col.resizable) {
      const handle = document.createElement('div');
      handle.className = 'st-resize-handle';
      handle.setAttribute('aria-hidden', 'true');
      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.callbacks.onAutoSizeColumn(col.colId);
      });
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startWidth = col.width;
        let lastX = startX;
        let frame: number | null = null;
        // A click on the handle (or a click that jitters a pixel) is not a resize: until the
        // pointer has moved a few pixels nothing is sent, so a flex column keeps flexing
        let resizing = false;
        const hasMoved = () => {
          if (!resizing && Math.abs(lastX - startX) >= RESIZE_DRAG_THRESHOLD_PX) resizing = true;
          return resizing;
        };
        handle.classList.add('st-resizing');
        // Capture keeps move/up events coming even if the pointer leaves the window
        try {
          handle.setPointerCapture?.(e.pointerId);
        } catch {
          // Not supported for this pointer (e.g. synthetic events)
        }

        const onMove = (moveEvent: PointerEvent) => {
          lastX = moveEvent.clientX;
          if (!hasMoved()) return;
          // At most one layout update per frame, however fast the pointer moves
          if (frame !== null) return;
          frame = requestAnimationFrame(() => {
            frame = null;
            this.callbacks.onResizeColumn(col.colId, startWidth + (lastX - startX), false);
          });
        };
        /** Ends the gesture without a callback; destroy() calls it for a resize in progress. */
        const cancelGesture = () => {
          this.activeGestures.delete(cancelGesture);
          handle.classList.remove('st-resizing');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finish);
          window.removeEventListener('pointercancel', finish);
          handle.removeEventListener('lostpointercapture', finish);
          if (frame !== null) {
            cancelAnimationFrame(frame);
            frame = null;
          }
        };
        const finish = (endEvent: PointerEvent) => {
          cancelGesture();
          if (this.destroyed) return;
          if (endEvent.type === 'pointerup') lastX = endEvent.clientX;
          // Once live updates went out the gesture always finishes, even back at the start
          if (!hasMoved()) return;
          this.callbacks.onResizeColumn(col.colId, startWidth + (lastX - startX), true);
        };

        const signal = this.lifetime.signal;
        window.addEventListener('pointermove', onMove, { signal });
        window.addEventListener('pointerup', finish, { signal });
        window.addEventListener('pointercancel', finish, { signal });
        handle.addEventListener('lostpointercapture', finish, { signal });
        this.activeGestures.add(cancelGesture);
      });
      cell.appendChild(handle);
    }

    return cell;
  }

  /**
   * Moves a column by dragging its header. It starts once the pointer has moved a few pixels
   * (a touch first holds still), so a click still sorts. Where it lands comes from the
   * pointer's x anywhere on the page, worked out from the column model rather than the header
   * cells, which render again during the drag. The drop line shows the landing that
   * `moveColumn` will give, and nothing when the drop would change nothing. The center
   * scrolls when the pointer nears its edges; Escape cancels.
   */
  private startColumnDrag(colId: string, down: PointerEvent): void {
    if (down.button !== 0 || this.columnDragColId !== null) return;
    const target = down.target instanceof Element ? down.target : null;
    if (target?.closest('.st-header-icon-btn, .st-resize-handle, input, select, textarea, a')) {
      return;
    }
    const source = this.callbacks.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!source) return;
    const touch = down.pointerType === 'touch';
    const startX = down.clientX;
    const startY = down.clientY;
    let lastX = startX;
    let started = false;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    let ghost: HTMLDivElement | null = null;
    let line: HTMLDivElement | null = null;
    let raf: number | null = null;
    let landing: { index: number; pinned: PinnedDirection | undefined; noOp: boolean } | null =
      null;

    /** Where each displayed column is on screen, from the zones and the column widths. */
    const layout = () => {
      const zones = this.callbacks.getColumnsByZone();
      const leftR = this.headerLeftEl.getBoundingClientRect();
      const centerR = this.headerCenterEl.getBoundingClientRect();
      const rightR = this.headerRightEl.getBoundingClientRect();
      const pos = new Map<string, { left: number; right: number }>();
      const place = (cols: ResolvedColDef<TData, unknown>[], x: number) => {
        for (const c of cols) {
          pos.set(c.colId, { left: x, right: x + c.width });
          x += c.width;
        }
      };
      place(zones.left, leftR.left);
      place(zones.center, centerR.left - this.headerCenterEl.scrollLeft);
      place(zones.right, rightR.left);
      return { zones, pos, leftR, centerR, rightR };
    };

    const landingAt = (clientX: number) => {
      const { zones, pos, leftR, rightR } = layout();
      const collapsed = this.callbacks.isPinningCollapsed();
      let zone: 'left' | 'center' | 'right' = 'center';
      if (!collapsed && zones.left.length > 0 && clientX < leftR.right) zone = 'left';
      else if (!collapsed && zones.right.length > 0 && clientX >= rightR.left) zone = 'right';
      const zoneCols = zones[zone];
      const flatWithout = this.callbacks.getDisplayedColumnsFlat().filter((c) => c.colId !== colId);
      // The first column whose middle is right of the pointer: the column lands before it
      let b = zoneCols.findIndex((c) => {
        const p = pos.get(c.colId)!;
        return clientX < (p.left + p.right) / 2;
      });
      if (b === -1) b = zoneCols.length;
      const anchor = zoneCols.slice(b).find((c) => c.colId !== colId);
      const last = [...zoneCols].reverse().find((c) => c.colId !== colId);
      let index: number;
      if (anchor) index = flatWithout.indexOf(anchor);
      else if (last) index = flatWithout.indexOf(last) + 1;
      else if (zone === 'left') index = 0;
      else if (zone === 'right') index = flatWithout.length;
      else index = flatWithout.filter((c) => c.pinned === 'left').length;
      const pinned: PinnedDirection | undefined = collapsed
        ? undefined
        : zone === 'center'
          ? null
          : zone;
      const preview = this.callbacks.previewColumnMove(colId, index, pinned);
      if (!preview) return null;
      const current = this.callbacks.getDisplayedColumnsFlat().map((c) => c.colId);
      const noOp =
        preview.pinned === (source.pinned ?? null) &&
        preview.order.length === current.length &&
        preview.order.every((id, i) => id === current[i]);
      return { index, pinned, noOp, order: preview.order, zone };
    };

    const placeLine = (l: ReturnType<typeof landingAt>) => {
      if (!line) return;
      if (!l || l.noOp) {
        line.hidden = true;
        return;
      }
      const { zones, pos, leftR, centerR, rightR } = layout();
      const zoneIds = new Set(zones[l.zone].map((c) => c.colId));
      const i = l.order.indexOf(colId);
      const next = l.order.slice(i + 1).find((id) => id !== colId && zoneIds.has(id));
      const prevId = [...l.order.slice(0, i)].reverse().find((id) => zoneIds.has(id));
      const zoneRect = l.zone === 'left' ? leftR : l.zone === 'right' ? rightR : centerR;
      let x = next ? pos.get(next)!.left : prevId ? pos.get(prevId)!.right : zoneRect.left;
      x = Math.min(Math.max(x, zoneRect.left), zoneRect.right);
      // The header stack has no box of its own (display: contents): from the first header row
      const groups = this.headerGroupsRootEl.getBoundingClientRect();
      const top = groups.height > 0 ? groups.top : this.headerRootEl.getBoundingClientRect().top;
      const bottom = Math.min(
        this.bodyViewportEl.getBoundingClientRect().bottom,
        window.innerHeight,
      );
      line.hidden = false;
      line.style.left = `${Math.round(x) - 1}px`;
      line.style.top = `${Math.round(top)}px`;
      line.style.height = `${Math.max(0, Math.round(bottom - top))}px`;
    };

    const update = () => {
      const l = landingAt(lastX);
      landing = l ? { index: l.index, pinned: l.pinned, noOp: l.noOp } : null;
      placeLine(l);
    };

    const markSource = (on: boolean) => {
      const el = this.headerRootEl.querySelector<HTMLElement>(
        `.st-header-cell[data-st-col-id="${escapeAttr(colId)}"]`,
      );
      el?.classList.toggle('st-dragging', on);
    };

    // Near the edges of the center, the center scrolls so the far columns come into reach
    const autoScroll = () => {
      raf = null;
      if (!started) return;
      const centerR = this.headerCenterEl.getBoundingClientRect();
      const zones = this.callbacks.getColumnsByZone();
      const rightR = this.headerRightEl.getBoundingClientRect();
      const leftR = this.headerLeftEl.getBoundingClientRect();
      const edge = 40;
      let dx = 0;
      const pastLeft = zones.left.length === 0 || lastX > leftR.right;
      const pastRight = zones.right.length === 0 || lastX < rightR.left;
      if (lastX < centerR.left + edge && pastLeft) {
        dx = -Math.min(30, Math.ceil((centerR.left + edge - lastX) / 4));
      } else if (lastX > centerR.right - edge && pastRight) {
        dx = Math.min(30, Math.ceil((lastX - (centerR.right - edge)) / 4));
      }
      if (dx !== 0) {
        const before = this.bodyCenterEl.scrollLeft;
        this.setScrollPosition({ left: before + dx });
        if (this.bodyCenterEl.scrollLeft !== before) update();
      }
      raf = requestAnimationFrame(autoScroll);
    };

    const begin = () => {
      started = true;
      this.columnDragColId = colId;
      this.closePopover();
      this.rootEl.classList.add('st-column-dragging-active');
      markSource(true);
      window.getSelection?.()?.removeAllRanges();
      ghost = document.createElement('div');
      ghost.className = 'st-column-drag-ghost';
      ghost.textContent = source.headerName;
      this.rootEl.appendChild(ghost);
      line = document.createElement('div');
      line.className = 'st-column-drop-line';
      line.hidden = true;
      this.rootEl.appendChild(line);
      raf = requestAnimationFrame(autoScroll);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      lastX = e.clientX;
      if (!started) {
        const moved = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (touch) {
          // A touch that moves before the hold is a scroll, not a drag
          if (moved > 8) finish(false);
          return;
        }
        if (moved < 4) return;
        begin();
      }
      if (ghost) {
        ghost.style.left = `${e.clientX + 12}px`;
        ghost.style.top = `${e.clientY - 14}px`;
      }
      update();
    };
    // Once a touch drag runs, the page must not scroll under it
    const onTouchMove = (e: TouchEvent) => {
      if (started && e.cancelable) e.preventDefault();
    };
    const finish = (commit: boolean) => {
      this.activeGestures.delete(cancelGesture);
      if (holdTimer !== null) clearTimeout(holdTimer);
      holdTimer = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('touchmove', onTouchMove);
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      ghost?.remove();
      line?.remove();
      this.rootEl.classList.remove('st-column-dragging-active');
      if (!started) return;
      started = false;
      markSource(false);
      this.columnDragColId = null;
      if (this.destroyed) return;
      // The drag ends with a click on whatever is under the pointer: not a sort
      const swallow = (e: MouseEvent) => {
        window.removeEventListener('click', swallow, true);
        if (!(e.target instanceof Node) || !this.rootEl.contains(e.target)) return;
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, signal: this.lifetime.signal });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (commit && landing && !landing.noOp) {
        this.callbacks.onMoveColumn(colId, landing.index, landing.pinned);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (started) {
        lastX = e.clientX;
        update();
      }
      finish(true);
    };
    const onCancel = () => finish(false);
    /** Ends the drag without moving the column; destroy() calls it for a drag in progress. */
    const cancelGesture = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !started) return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    const signal = this.lifetime.signal;
    window.addEventListener('pointermove', onMove, { signal });
    window.addEventListener('pointerup', onUp, { signal });
    window.addEventListener('pointercancel', onCancel, { signal });
    window.addEventListener('keydown', onKey, { capture: true, signal });
    window.addEventListener('touchmove', onTouchMove, { passive: false, signal });
    this.activeGestures.add(cancelGesture);
    if (touch) {
      holdTimer = setTimeout(() => {
        holdTimer = null;
        begin();
        update();
      }, 350);
    }
  }

  renderFloatingFilters(): void {
    const flatCols = this.callbacks.getDisplayedColumnsFlat();
    const hasFloating = flatCols.some((c) => c.floatingFilter && resolveColumnFilterType(c));
    this.floatingRootEl.hidden = !hasFloating;
    // A hidden row is out of the accessibility tree: count it only while it shows
    const rowCount = hasFloating ? 1 : 0;
    if (rowCount !== this.floatingFilterRowCount) {
      this.floatingFilterRowCount = rowCount;
      this.updateAriaRowCount();
    }
    this.floatingRootEl.setAttribute('aria-rowindex', String(this.headerGroupRowCount + 2));
    if (!hasFloating) {
      this.floatingLayoutSignature = '';
      this.floatingControls.clear();
      return;
    }

    const zones = this.callbacks.getColumnsByZone();
    const filterModel = this.callbacks.getFilterModel();

    const zoneSig = (cols: ResolvedColDef<TData, unknown>[]) =>
      cols
        .map((c) => {
          const ft = c.floatingFilter ? resolveColumnFilterType(c) : null;
          return `${c.colId}:${ft ?? ''}`;
        })
        .join('|');
    const signature = `${zoneSig(zones.left)}||${zoneSig(zones.center)}||${zoneSig(zones.right)}`;

    // Reuse existing floating filter inputs when columns haven't changed so typing/filtering never loses focus
    if (signature === this.floatingLayoutSignature) {
      const syncZone = (cols: ResolvedColDef<TData, unknown>[], container: HTMLElement) => {
        Array.from(container.children).forEach((child, idx) => {
          const col = cols[idx];
          if (col && child instanceof HTMLElement) {
            child.style.width = `${col.width}px`;
          }
        });
      };
      syncZone(zones.left, this.floatingLeftEl);
      syncZone(zones.center, this.floatingCenterInnerEl);
      syncZone(zones.right, this.floatingRightEl);
      this.floatingCenterInnerEl.style.width = `${zones.center.reduce((sum, c) => sum + c.width, 0)}px`;

      this.syncFloatingFilterValues(filterModel);
      return;
    }

    this.floatingLayoutSignature = signature;
    this.floatingControls.clear();
    this.floatingLeftEl.replaceChildren();
    this.floatingCenterInnerEl.replaceChildren();
    this.floatingRightEl.replaceChildren();

    this.floatingSummaryCells.clear();
    const buildZone = (
      cols: ResolvedColDef<TData, unknown>[],
      container: HTMLElement,
      zoneStartIndex: number,
    ) => {
      cols.forEach((col, i) => {
        const cell = document.createElement('div');
        cell.className = 'st-floating-cell';
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-colindex', String(zoneStartIndex + i + 1));
        cell.style.width = `${col.width}px`;

        const filterType = col.floatingFilter ? resolveColumnFilterType(col) : null;
        if (filterType === 'set') {
          const select = document.createElement('select');
          select.className = 'st-floating-select';
          select.setAttribute(
            'aria-label',
            this.t('filterColumn', { column: columnAccessibleName(col) }),
          );
          select.addEventListener('change', () => {
            if (select.value === FLOATING_MULTI_VALUE) return;
            if (select.value === FLOATING_MORE_VALUE) {
              // Not a filter: back to what the filter is, and the column's filter (with its
              // search) for the values past the list cap
              this.fillFloatingSelect(
                select,
                col.colId,
                this.callbacks.getFilterModel()[col.colId],
              );
              this.openFilterPopover(col, select);
              return;
            }
            this.callbacks.onColumnFilterChange(
              col.colId,
              select.value ? { filterType: 'set', values: [select.value] } : null,
            );
          });
          this.floatingControls.set(col.colId, select);
          cell.appendChild(select);
        } else if (filterType) {
          const input = document.createElement('input');
          input.className = 'st-floating-input';
          input.dataset.stFilterType = filterType;
          // Number filters take text so comparisons like "<20" or "10-20" can be typed
          input.type = filterType === 'date' ? 'date' : 'text';
          if (filterType === 'number') {
            input.inputMode = 'decimal';
            input.title = this.t('floatingNumberFilterHint');
          }
          input.placeholder = this.t('floatingFilterPlaceholder', { column: col.headerName });
          input.setAttribute(
            'aria-label',
            this.t('filterColumn', { column: columnAccessibleName(col) }),
          );
          input.addEventListener('input', () => {
            const existingTimer = this.floatingDebounceTimers.get(col.colId);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(() => this.applyFloatingInput(col, filterType, input), 150);
            this.floatingDebounceTimers.set(col.colId, timer);
          });
          this.floatingControls.set(col.colId, input);
          cell.appendChild(input);
        } else if (resolveColumnFilterType(col)) {
          // No floating control: show the active filter (set in the column menu) instead
          this.floatingSummaryCells.set(col.colId, cell);
        }
        container.appendChild(cell);
      });
    };

    buildZone(zones.left, this.floatingLeftEl, 0);
    buildZone(zones.center, this.floatingCenterInnerEl, zones.left.length);
    buildZone(zones.right, this.floatingRightEl, zones.left.length + zones.center.length);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.floatingCenterInnerEl.style.width = `${centerWidth}px`;
    this.syncFloatingFilterValues(filterModel);
  }

  /** Commits the text of a floating text, number or date filter input. */
  private applyFloatingInput(
    col: ResolvedColDef<TData, unknown>,
    filterType: Exclude<FilterType, 'set'>,
    input: HTMLInputElement,
  ): void {
    const raw = input.value.trim();
    if (!raw) {
      this.callbacks.onColumnFilterChange(col.colId, null);
      return;
    }
    if (filterType === 'number') {
      const model = parseNumberFilterText(raw, this.callbacks.getLocale());
      // Incomplete text (e.g. just "<") leaves the current filter alone
      if (model !== undefined) this.callbacks.onColumnFilterChange(col.colId, model);
      return;
    }
    // Keep an operator chosen in the filter popover (e.g. "starts with"); only blank and
    // notBlank, which take no value, fall back to the default
    const existing = this.callbacks.getFilterModel()[col.colId];
    const reuse =
      existing &&
      existing.filterType === filterType &&
      'operator' in existing &&
      existing.operator !== 'blank' &&
      existing.operator !== 'notBlank'
        ? (({ condition2: _c, join: _j, ...first }) => first)(existing)
        : null;
    if (filterType === 'date') {
      this.callbacks.onColumnFilterChange(
        col.colId,
        reuse?.filterType === 'date'
          ? { ...reuse, value: raw }
          : { filterType: 'date', operator: 'equals', value: raw },
      );
    } else {
      this.callbacks.onColumnFilterChange(
        col.colId,
        reuse?.filterType === 'text'
          ? { ...reuse, value: raw }
          : { filterType: 'text', operator: 'contains', value: raw },
      );
    }
  }

  /**
   * Shows the filter model in the floating row: control values (except the focused one),
   * set filter options, and summaries for columns without a floating control.
   */
  private syncFloatingFilterValues(filterModel: FilterModel): void {
    for (const [colId, control] of this.floatingControls.entries()) {
      const current = filterModel[colId];
      if (control instanceof HTMLSelectElement) {
        this.fillFloatingSelect(control, colId, current);
        continue;
      }
      if (document.activeElement === control) continue;
      // Two conditions don't fit one input: show them read-only (the column menu edits them)
      const combined = current ? secondFilterCondition(current) !== null : false;
      if (control.readOnly !== combined) {
        control.readOnly = combined;
        control.classList.toggle('st-floating-input-combined', combined);
        if (control.dataset.stFilterType === 'date') control.type = combined ? 'text' : 'date';
        // Back to one condition: the input's own hint again
        if (!combined) {
          control.title =
            control.dataset.stFilterType === 'number' ? this.t('floatingNumberFilterHint') : '';
        }
      }
      if (combined && current) {
        control.value = describeFilterModel(
          current,
          this.callbacks.translate,
          this.callbacks.getLocale(),
          this.callbacks.getAllColumns().find((c) => c.colId === colId),
        );
        control.title = control.value;
        continue;
      }
      if (current?.filterType === 'number') {
        control.value = formatNumberFilterText(current, this.callbacks.getLocale());
      } else {
        control.value =
          current && 'value' in current && current.value != null ? String(current.value) : '';
      }
    }

    for (const [colId, cell] of this.floatingSummaryCells.entries()) {
      const model = filterModel[colId];
      const text = model
        ? describeFilterModel(
            model,
            this.callbacks.translate,
            this.callbacks.getLocale(),
            this.callbacks.getAllColumns().find((c) => c.colId === colId),
          )
        : '';
      const existing = cell.querySelector<HTMLElement>(':scope > .st-floating-summary');
      if (!model) {
        existing?.remove();
        continue;
      }
      if (existing?.dataset.stSummary === text) continue;
      existing?.remove();
      const col = this.callbacks.getAllColumns().find((c) => c.colId === colId);
      const header = col?.headerName ?? colId;
      const chip = document.createElement('span');
      chip.className = 'st-floating-summary';
      chip.dataset.stSummary = text;
      const label = document.createElement('span');
      label.className = 'st-floating-summary-text';
      label.textContent = text;
      label.title = `${header}: ${text}`;
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'st-floating-summary-clear';
      clear.setAttribute('aria-label', this.t('clearColumnFilter', { column: header }));
      clear.textContent = '×';
      clear.addEventListener('click', () => this.callbacks.onColumnFilterChange(colId, null));
      chip.append(label, clear);
      cell.appendChild(chip);
    }
  }

  /**
   * Options of a floating set filter: All, the first SET_FILTER_LIST_CAP values (and the
   * chosen value when it is past them), "More…" to open the column's filter for the rest,
   * and "N selected" for multi-value filters. Runs on every data update, so the options are
   * rebuilt only when what they show changes.
   */
  private fillFloatingSelect(
    select: HTMLSelectElement,
    colId: string,
    current: ColumnFilterModel | undefined,
  ): void {
    const distinct = this.callbacks.getDistinctValues(colId);
    const setValues = current?.filterType === 'set' ? current.values : null;
    const multi =
      setValues && setValues.length !== 1
        ? this.t('selectedCount', { count: setValues.length })
        : null;
    const single = setValues?.length === 1 ? setValues[0]! : null;
    const capped =
      distinct.length > SET_FILTER_LIST_CAP ? distinct.slice(0, SET_FILTER_LIST_CAP) : distinct;
    const more = capped.length < distinct.length;
    const values = single !== null && !capped.includes(single) ? [single, ...capped] : capped;
    const col = this.callbacks.getAllColumns().find((c) => c.colId === colId);
    const labels = values.map((v) => this.setValueLabel(col, v));
    // What the options show, so at most a few hundred keys: never every distinct value. The
    // labels too, which a language switch changes while the keys stay.
    const signature = `${multi ?? ''}\u0001${more ? 'more' : ''}\u0001${values.join('\u0001')}\u0002${labels.join('\u0001')}`;
    if (select.dataset.stOptions !== signature) {
      select.dataset.stOptions = signature;
      select.replaceChildren();
      const add = (value: string, text: string, hidden = false) => {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = text;
        opt.hidden = hidden;
        select.appendChild(opt);
      };
      add('', this.t('floatingSetAll'));
      // Several values chosen in the column menu: shown, but not offered as a choice
      if (multi) add(FLOATING_MULTI_VALUE, multi, true);
      for (let i = 0; i < values.length; i++) add(values[i]!, labels[i]!);
      if (more) add(FLOATING_MORE_VALUE, this.t('setFilterMoreValues'));
    }
    select.value = multi ? FLOATING_MULTI_VALUE : (single ?? '');
    select.classList.toggle('st-floating-active', Boolean(setValues));
  }

  renderBody(cellChanges?: Map<string, CellChangePatch>, mode: RenderBodyMode = 'full'): void {
    this.callbacks.beforeRender();
    const suspended = this.renderBodyContent(cellChanges, mode);
    if (suspended) this.resumeSuspendedEdit(suspended);
  }

  private resumeSuspendedEdit(edit: SuspendedEdit): void {
    if (
      this.findBodyCell(edit.rowId, edit.colId) &&
      this.startEditingCell(edit.rowId, edit.colId, edit)
    ) {
      return;
    }
    // The row left the rendered window (or the data set): commit as a blur would. Deferred
    // so the commit's own re-render does not run inside this one.
    if (!edit.changed) return;
    queueMicrotask(() => {
      if (this.destroyed) return;
      const res = this.callbacks.onCommitCellEdit(
        edit.rowId,
        edit.colId,
        edit.value,
        edit.textEditorType,
      );
      if (!res.ok) this.announce(this.t('editNotSaved', { error: res.error ?? '' }));
    });
  }

  private findBodyCell(rowId: string, colId: string): HTMLDivElement | null {
    // A pooled row holds all its rendered cells: a column it has none for is not rendered
    // (outside the column window), so searching the DOM would only miss
    const entry = this.rowPool.get(rowId);
    if (entry) return entry.cellElsByColId.get(colId) ?? null;
    return this.ownQuery<HTMLDivElement>(
      this.bodyViewportEl,
      `.st-row[data-st-row-id="${escapeAttr(rowId)}"] .st-cell[data-st-col-id="${escapeAttr(colId)}"]`,
    );
  }

  private evictPooledRow(entry: PooledRowEntry<TData>): void {
    for (const key of entry.cellHandleKeys) {
      const handle = this.mountedHandleMap.get(key);
      if (handle) {
        this.safeDestroy(handle, 'cell', key);
        this.mountedHandleMap.delete(key);
      }
    }
    this.teardownRowDetail(entry, false);
    entry.leftEl?.remove();
    entry.centerEl?.remove();
    entry.rightEl?.remove();
    this.rowPool.delete(entry.rowId);
  }

  private teardownRowDetail(entry: PooledRowEntry<TData>, clearMeasuredHeight: boolean): void {
    if (entry.detailHandle) {
      this.safeDestroy(entry.detailHandle, 'detail', entry.rowId);
      this.mountedDetailHandles.delete(entry.detailHandle);
      entry.detailHandle = null;
    }
    if (entry.detailEl) {
      this.detailResizeObserver?.unobserve(entry.detailEl);
      entry.detailEl.remove();
    }
    entry.detailEl = null;
    entry.leftSpacerEl?.remove();
    entry.leftSpacerEl = null;
    entry.centerSpacerEl?.remove();
    entry.centerSpacerEl = null;
    entry.rightSpacerEl?.remove();
    entry.rightSpacerEl = null;
    entry.expanded = false;
    if (clearMeasuredHeight) {
      this.measuredDetailHeights.delete(entry.rowId);
    }
  }

  private mountRowDetail(entry: PooledRowEntry<TData>, zones: ColumnZones<TData>): HTMLDivElement {
    const makeSpacer = (cols: ResolvedColDef<TData, unknown>[]) => {
      if (cols.length === 0) return null;
      const sp = document.createElement('div');
      sp.className = 'st-detail-spacer';
      sp.dataset.stDetailFor = entry.rowId;
      return sp;
    };
    entry.leftSpacerEl = makeSpacer(zones.left);
    entry.centerSpacerEl = makeSpacer(zones.center);
    entry.rightSpacerEl = makeSpacer(zones.right);
    const { detailEl, handle } = this.createDetailPanel(entry.node);
    entry.detailEl = detailEl;
    entry.detailHandle = handle;
    entry.expanded = true;
    this.getDetailResizeObserver()?.observe(detailEl);
    return detailEl;
  }

  /**
   * The observer that positions the detail panels again when one changes size (content that
   * loads later), created on first use. Sizes that match the last measurement, such as the
   * first notification after `observe`, do nothing.
   */
  private getDetailResizeObserver(): ResizeObserver | null {
    if (this.detailResizeObserver || typeof ResizeObserver === 'undefined') {
      return this.detailResizeObserver;
    }
    this.detailResizeObserver = new ResizeObserver((entries) => {
      // A fixed detailRowHeight does not follow the content
      if (this.destroyed || this.callbacks.getDetailRowHeight()) return;
      const changed = entries.some(({ target }) => {
        const rowId = target instanceof HTMLElement ? target.dataset.stDetailFor : undefined;
        if (!rowId || !target.isConnected) return false;
        return (
          this.measureDetailPanel(target as HTMLElement) !== this.measuredDetailHeights.get(rowId)
        );
      });
      if (!changed) return;
      this.positionDetailPanels();
      this.syncMeasuredHeightsToIndex(this.getBodyScrollTop());
    });
    return this.detailResizeObserver;
  }

  /** Height a detail panel takes, as `positionDetailPanels` stores it. */
  private measureDetailPanel(detailEl: HTMLElement): number {
    return Math.max(64, Math.ceil(detailEl.offsetHeight || detailEl.scrollHeight || 110));
  }

  private reconcileZoneChildren(container: HTMLElement, desired: HTMLElement[]): void {
    let cursor: ChildNode | null = container.firstChild;
    for (const el of desired) {
      if (el === cursor) {
        cursor = cursor.nextSibling;
      } else {
        container.insertBefore(el, cursor);
      }
    }
    while (cursor) {
      const next = cursor.nextSibling;
      container.removeChild(cursor);
      cursor = next;
    }
  }

  private setZoneVirtualPadding(padTop: number, padBottom: number): void {
    const topStr = padTop > 0 ? `${padTop}px` : '';
    const bottomStr = padBottom > 0 ? `${padBottom}px` : '';
    if (this.bodyLeftEl.style.paddingTop !== topStr) this.bodyLeftEl.style.paddingTop = topStr;
    if (this.bodyLeftEl.style.paddingBottom !== bottomStr) {
      this.bodyLeftEl.style.paddingBottom = bottomStr;
    }
    if (this.bodyCenterInnerEl.style.paddingTop !== topStr) {
      this.bodyCenterInnerEl.style.paddingTop = topStr;
    }
    if (this.bodyCenterInnerEl.style.paddingBottom !== bottomStr) {
      this.bodyCenterInnerEl.style.paddingBottom = bottomStr;
    }
    if (this.bodyRightEl.style.paddingTop !== topStr) this.bodyRightEl.style.paddingTop = topStr;
    if (this.bodyRightEl.style.paddingBottom !== bottomStr) {
      this.bodyRightEl.style.paddingBottom = bottomStr;
    }
  }

  private renderBodyContent(
    cellChanges?: Map<string, CellChangePatch>,
    mode: RenderBodyMode = 'full',
  ): SuspendedEdit | null {
    this.removeSkeletonRows();
    const flipFrom = this.captureRowPositions(mode);
    // Capture scroll & focused body element before re-rendering so live updates stay seamless
    let prevScrollTop = this.pendingScrollTop ?? this.getBodyScrollTop();
    if (this.galleryAnchorRow !== null) {
      // Gallery cards per line changed: the line of the card that was first in view
      prevScrollTop =
        Math.floor(this.galleryAnchorRow / this.galleryCols) * this.galleryCols * this.rowHeightPx;
      this.galleryAnchorRow = null;
    }
    const prevScrollLeft = this.bodyCenterEl.scrollLeft;
    let focusedCellKey: { rowId: string; colId: string; isCheckbox: boolean } | null = null;
    const activeEl = document.activeElement;
    if (
      activeEl instanceof HTMLElement &&
      this.bodyViewportEl.contains(activeEl) &&
      this.ownsCell(activeEl)
    ) {
      const cellEl = activeEl.closest<HTMLElement>('[data-st-col-id]');
      const rowEl = activeEl.closest<HTMLElement>('[data-st-row-id]');
      if (cellEl?.dataset.stColId && rowEl?.dataset.stRowId) {
        focusedCellKey = {
          rowId: rowEl.dataset.stRowId,
          colId: cellEl.dataset.stColId,
          isCheckbox: activeEl instanceof HTMLInputElement && activeEl.type === 'checkbox',
        };
      }
    }

    const zones = this.callbacks.getColumnsByZone();
    const rows = this.callbacks.getDisplayedRows();
    const totalRows = this.callbacks.getTotalRowCount();
    const loading = this.callbacks.getLoading();
    const errorMessage = this.callbacks.getErrorMessage();
    const nextColSig = this.getZoneColumnSignature();

    this.updateAriaRowCount();
    // aria-rowindex of the first data row on this page: after the header rows (and the
    // floating filter row), the pinned top rows and the rows of earlier pages
    const pagination = this.callbacks.getPaginationState();
    const pageOffset = pagination.enabled ? pagination.currentPage * pagination.pageSize : 0;
    const firstBodyAriaRow = this.headerAriaRowCount() + this.pinnedTopRowCount + pageOffset + 1;

    // Show non-disruptive top progress bar when reloading while rows are already displayed
    this.loadingBarEl.hidden = !(loading && rows.length > 0);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.bodyCenterInnerEl.style.width = `${centerWidth}px`;

    const clearToOverlay = (): SuspendedEdit | null => {
      const suspended = this.editingCell?.suspend() ?? null;
      this.destroyMountedComponents();
      this.bodyLeftEl.replaceChildren();
      this.bodyCenterInnerEl.replaceChildren();
      this.bodyRightEl.replaceChildren();
      this.resetZoneVirtualPadding();
      this.linkedBodyRows = [];
      this.renderedRowIds = [];
      this.renderedZoneColSig = '';
      this.renderedVirtualRange = { start: 0, end: 0, virtualized: false };
      this.bodyStretch = null;
      this.stretchAnchor = null;
      this.heightIndex.build(0, () => this.rowHeightPx);
      return suspended;
    };

    if (errorMessage) {
      const suspended = clearToOverlay();
      this.overlayEl.hidden = false;
      this.overlayEl.replaceChildren();
      const msg = document.createElement('span');
      msg.textContent = errorMessage;
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'st-btn st-btn-primary';
      retryBtn.textContent = this.t('retry');
      retryBtn.addEventListener('click', () => this.callbacks.onRetryServerSide());
      this.overlayEl.append(msg, retryBtn);
      return suspended;
    }

    const hasColumns = zones.left.length + zones.center.length + zones.right.length > 0;
    if (loading && rows.length === 0 && hasColumns && this.callbacks.isLoadingSkeleton()) {
      const suspended = clearToOverlay();
      this.overlayEl.hidden = true;
      this.renderSkeletonRows(zones);
      return suspended;
    }

    if (loading && rows.length === 0) {
      const suspended = clearToOverlay();
      this.overlayEl.hidden = false;
      this.overlayEl.replaceChildren();
      const msg = document.createElement('span');
      msg.textContent = this.t('loading');
      this.overlayEl.appendChild(msg);
      return suspended;
    }

    if (rows.length === 0) {
      const suspended = clearToOverlay();
      this.scheduleVisibleEndCheck();
      this.overlayEl.hidden = false;
      this.overlayEl.replaceChildren();
      const msg = document.createElement('span');
      msg.textContent =
        totalRows > 0
          ? this.callbacks.getNoMatchingRowsMessage()
          : this.callbacks.getNoRowsMessage();
      this.overlayEl.appendChild(msg);

      if (totalRows > 0) {
        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'st-btn';
        clearBtn.textContent = this.t('clearFilters');
        clearBtn.addEventListener('click', () => this.callbacks.onClearAllFilters());
        this.overlayEl.appendChild(clearBtn);
      }
      return suspended;
    }

    // Resolve row height and invalidate cached row measurements if density/token/columns changed
    this.rowHeightPx = this.resolveRowHeightPx();
    if (this.rowHeightPx !== this.lastMeasuredRowHeightPx) {
      this.measuredRowHeights.clear();
      this.lastMeasuredRowHeightPx = this.rowHeightPx;
    }
    if (nextColSig !== this.renderedZoneColSig) {
      this.measuredRowHeights.clear();
    }

    // Preserve scroll anchor when expanding/collapsing rows strictly above the current viewport
    let effectiveScrollTop = prevScrollTop;
    let expandAnchor: { index: number; subOffset: number } | null = null;
    if (
      mode === 'expand' &&
      prevScrollTop > 0 &&
      this.pendingScrollTop === null &&
      this.heightIndex.getCount() === rows.length
    ) {
      const anchorIndex = this.heightIndex.findRowAtOffset(prevScrollTop);
      expandAnchor = {
        index: anchorIndex,
        subOffset: prevScrollTop - this.heightIndex.getRowOffset(anchorIndex),
      };
    }

    const reuseHeightIndex = mode === 'scroll' && this.heightIndex.getCount() === rows.length;
    if (!reuseHeightIndex) {
      this.rebuildHeightIndex(rows);
      if (expandAnchor) {
        effectiveScrollTop = Math.max(
          0,
          this.heightIndex.getRowOffset(expandAnchor.index) + expandAnchor.subOffset,
        );
      }
    }

    const win = this.computeVirtualWindow(rows, effectiveScrollTop, true);
    const visibleRows = win.virtualized ? rows.slice(win.start, win.end) : rows;
    const nextVisibleIdSet = new Set(visibleRows.map((r) => r.id));

    const canReusePool =
      mode !== 'full' &&
      this.rowPool.size > 0 &&
      this.overlayEl.hidden &&
      nextColSig === this.renderedZoneColSig;

    let suspended: SuspendedEdit | null = null;
    if (canReusePool) {
      // Only suspend an open editor if its row is leaving the window; staying rows keep
      // their editor DOM node and focus completely untouched.
      if (this.editingCell && !nextVisibleIdSet.has(this.editingCell.rowId)) {
        suspended = this.editingCell.suspend();
      }
      // Evict only rows that left the visible window
      for (const [rowId, entry] of [...this.rowPool.entries()]) {
        if (!nextVisibleIdSet.has(rowId)) {
          this.evictPooledRow(entry);
        }
      }
    } else {
      suspended = this.editingCell?.suspend() ?? null;
      this.destroyMountedComponents();
      this.bodyLeftEl.replaceChildren();
      this.bodyCenterInnerEl.replaceChildren();
      this.bodyRightEl.replaceChildren();
    }

    this.overlayEl.hidden = true;
    this.bodyStretch = win.stretch;
    this.setZoneVirtualPadding(win.padTop, win.padBottom);

    this.renderedVirtualRange = {
      start: win.start,
      end: win.end,
      virtualized: win.virtualized,
    };
    this.renderedRowIds = visibleRows.map((r) => r.id);
    this.renderedZoneColSig = nextColSig;
    this.scheduleVisibleEndCheck();

    const leftOffset = 0;
    const centerOffset = zones.left.length;
    const rightOffset = zones.left.length + zones.center.length;
    const hasAutoHeight = this.callbacks.hasAutoHeightColumns();

    const flatCols = this.callbacks.getDisplayedColumnsFlat();
    this.colWindow = this.computeColumnWindow(zones.center, prevScrollLeft);
    const hasRowDrag = canReusePool && flatCols.some((c) => c.rowDrag);
    const rowDragBlocked = hasRowDrag ? this.callbacks.getRowDragBlockedReason() : null;

    const desiredLeft: HTMLElement[] = [];
    const desiredCenter: HTMLElement[] = [];
    const desiredRight: HTMLElement[] = [];
    const newDetailEls: HTMLDivElement[] = [];

    this.linkedBodyRows = [];
    this.renderedDetailEls = [];

    visibleRows.forEach((node, localRowIdx) => {
      const rowIdx = win.start + localRowIdx;
      const shouldBeExpanded =
        this.callbacks.isRowExpanded(node.id) && this.callbacks.isRowMaster(node);

      let entry = canReusePool ? this.rowPool.get(node.id) : undefined;
      if (entry) {
        // Reuse existing pooled row in-place: keep DOM nodes & mounted framework components intact
        entry.node = node;
        entry.rowIdx = rowIdx;
        for (const rowEl of entry.linkedRows) {
          if (rowEl.classList.contains('st-row-auto-height') !== hasAutoHeight) {
            rowEl.classList.toggle('st-row-auto-height', hasAutoHeight);
            entry.heightDirty = true;
          }
          rowEl.classList.toggle('st-row-even', rowIdx % 2 === 1);
          rowEl.classList.toggle('st-row-selected', node.selected);
          rowEl.dataset.stRowIndex = String(rowIdx);
          if (this.applyRowHeight(rowEl, node)) entry.heightDirty = true;
          if (rowEl.getAttribute('role') === 'row') {
            rowEl.setAttribute('aria-rowindex', String(firstBodyAriaRow + rowIdx));
            this.syncRowAriaSelected(rowEl, node.selected);
          }
          const cb = rowEl.querySelector<HTMLInputElement>('.st-checkbox');
          if (cb) {
            if (cb.checked !== node.selected) cb.checked = node.selected;
            cb.setAttribute('aria-label', this.t('selectRow', { index: rowIdx + 1 }));
          }
          // Sorting and filtering block row dragging (and clearing them unblocks it)
          if (hasRowDrag) {
            const grip = rowEl.querySelector<HTMLButtonElement>('.st-row-drag-handle');
            if (grip) this.syncRowDragHandle(grip, rowDragBlocked);
          }
          const toggleBtn = rowEl.querySelector<HTMLButtonElement>('.st-detail-toggle-btn');
          if (toggleBtn) {
            toggleBtn.setAttribute('aria-expanded', shouldBeExpanded ? 'true' : 'false');
            toggleBtn.setAttribute(
              'aria-label',
              this.t(shouldBeExpanded ? 'collapseRowDetails' : 'expandRowDetails'),
            );
          }
        }
        this.syncCenterCells(entry, zones.center, centerOffset);
        for (const cellEl of entry.cellElsByColId.values()) {
          cellEl.dataset.stRowIndex = String(rowIdx);
        }
        this.syncRowNumberCell(entry);
        this.applyRowSpans(entry);
        this.syncTreeRowState(entry);

        // Patch only specifically changed cells on this reused row
        const rowPatched =
          cellChanges && cellChanges.size > 0
            ? this.patchPooledRow(entry, flatCols, cellChanges)
            : false;

        // Reconcile Master-Detail expansion state on reused row. An open panel of a row
        // whose data changed gets the new data (in place when its component supports it).
        if (shouldBeExpanded && entry.expanded && rowPatched) {
          if (entry.detailHandle?.update) {
            const detailParams: DetailCellRendererParams<TData> = {
              data: node.data,
              node,
              api: this.callbacks.getApi(),
              eDetailPanel: entry.detailEl!,
            };
            // Adapters receive the same params object they were mounted with
            entry.detailHandle.update(detailParams as unknown as CellRendererParams<TData>);
          } else {
            this.teardownRowDetail(entry, false);
            newDetailEls.push(this.mountRowDetail(entry, zones));
          }
        } else if (shouldBeExpanded && !entry.expanded) {
          newDetailEls.push(this.mountRowDetail(entry, zones));
        } else if (!shouldBeExpanded && entry.expanded) {
          this.teardownRowDetail(entry, true);
        }
      } else {
        // Create new pooled row for entering row
        entry = this.createPooledRow(
          node,
          rowIdx,
          firstBodyAriaRow,
          zones,
          leftOffset,
          centerOffset,
          rightOffset,
          hasAutoHeight,
          cellChanges,
        );
        this.rowPool.set(node.id, entry);
        if (shouldBeExpanded) {
          newDetailEls.push(this.mountRowDetail(entry, zones));
        }
      }

      this.linkedBodyRows.push(entry.linkedRows);
      if (entry.leftEl) desiredLeft.push(entry.leftEl);
      if (entry.leftSpacerEl) desiredLeft.push(entry.leftSpacerEl);
      if (entry.centerEl) desiredCenter.push(entry.centerEl);
      if (entry.centerSpacerEl) desiredCenter.push(entry.centerSpacerEl);
      if (entry.rightEl) desiredRight.push(entry.rightEl);
      if (entry.rightSpacerEl) desiredRight.push(entry.rightSpacerEl);
      if (entry.detailEl) this.renderedDetailEls.push(entry.detailEl);
    });

    if (canReusePool) {
      this.reconcileZoneChildren(this.bodyLeftEl, desiredLeft);
      this.reconcileZoneChildren(this.bodyCenterInnerEl, desiredCenter);
      this.reconcileZoneChildren(this.bodyRightEl, desiredRight);
      if (newDetailEls.length > 0) {
        const frag = document.createDocumentFragment();
        for (const detailEl of newDetailEls) frag.appendChild(detailEl);
        this.bodyViewportEl.appendChild(frag);
      }
    } else {
      const appendAll = (container: HTMLElement, els: HTMLElement[]) => {
        if (els.length === 0) return;
        const frag = document.createDocumentFragment();
        for (const el of els) frag.appendChild(el);
        container.appendChild(frag);
      };
      appendAll(this.bodyLeftEl, desiredLeft);
      appendAll(this.bodyCenterInnerEl, desiredCenter);
      appendAll(this.bodyRightEl, desiredRight);
      appendAll(this.bodyViewportEl, newDetailEls);
    }

    const appliedScrollTop = win.virtualized ? win.clampedScrollTop : effectiveScrollTop;
    // With page scrolling the body has no scroll position of its own to restore
    this.setBodyScrollTop(appliedScrollTop, win.virtualized ? win.scrollTop : appliedScrollTop);
    this.bodyCenterEl.scrollLeft = prevScrollLeft;

    this.syncAutoRowHeightsAndDetails(appliedScrollTop);

    // Restore previously focused body cell/checkbox when a full rebuild replaced its DOM node
    const stillFocusedInBody =
      document.activeElement instanceof HTMLElement &&
      this.bodyViewportEl.contains(document.activeElement) &&
      this.ownsCell(document.activeElement);
    let restored = stillFocusedInBody;
    if (!restored && focusedCellKey) {
      const targetCell = this.findBodyCell(focusedCellKey.rowId, focusedCellKey.colId);
      if (targetCell) {
        if (focusedCellKey.isCheckbox) {
          const cb = targetCell.querySelector<HTMLInputElement>('.st-checkbox');
          cb?.focus({ preventScroll: true });
        } else {
          this.setOwnTabStop(targetCell);
          targetCell.focus({ preventScroll: true });
        }
        restored = true;
      }
    }
    if (!restored && !this.hasBodyTabStop()) {
      const firstCell = this.ownCellAt(win.start, 0);
      if (firstCell) this.setOwnTabStop(firstCell);
    }
    this.syncCellRange();
    // Rows may have left, been rebuilt or reused: the mark goes where focus is now
    this.syncActiveCell(document.activeElement);
    if (this.findState) this.syncFindHighlights();
    if (flipFrom) this.animateRowMoves(flipFrom);

    return suspended;
  }

  /**
   * `cardLayout`: turns cards on below the breakpoint and off above it. Returns true when it
   * switched (the caller renders everything again).
   */
  private syncCardLayout(knownWidth?: number): boolean {
    const view = this.callbacks.getViewLayout();
    // Only measure when cards can show
    if (view.mode === 'table' && view.breakpoint === null && !this.cardMode) return false;
    const width = knownWidth ?? this.surfaceEl.clientWidth;
    let variant: 'list' | 'gallery' | null = null;
    if (!view.hierarchical) {
      if (view.mode === 'gallery') variant = 'gallery';
      else if (view.mode === 'list') variant = 'list';
      else if (view.breakpoint !== null && width > 0 && width < view.breakpoint) variant = 'list';
    }
    const next = variant !== null;
    const cols =
      variant === 'gallery' && width > 0
        ? Math.max(1, Math.floor((width - 28 + GALLERY_GAP) / (view.minCardWidth + GALLERY_GAP)))
        : 1;
    if (next === this.cardMode && variant === this.cardVariant && cols === this.galleryCols) {
      if (next) this.renderCardSortBar();
      return false;
    }
    // More or fewer cards per line: keep the first card in view where it was
    if (
      variant === 'gallery' &&
      this.cardVariant === 'gallery' &&
      this.heightIndex.getCount() > 0
    ) {
      this.galleryAnchorRow = this.heightIndex.findRowAtOffset(this.getBodyScrollTop());
    }
    this.cardMode = next;
    this.cardVariant = variant;
    this.galleryCols = cols;
    this.rootEl.classList.toggle('st-card-layout', next);
    this.rootEl.classList.toggle('st-card-gallery', variant === 'gallery');
    this.rootEl.style.setProperty('--st-gallery-cols', String(cols));
    this.rootEl.style.setProperty('--st-gallery-image-height', `${view.imageHeight}px`);
    this.callbacks.onCardLayoutChange(next);
    // Rows are rebuilt for the other layout (labels, height)
    this.rowHeightPx = this.resolveRowHeightPx();
    this.renderedZoneColSig = '';
    if (next) this.renderCardSortBar();
    else {
      this.cardSortBarEl?.remove();
      this.cardSortBarEl = null;
    }
    return true;
  }

  /**
   * The parts of a card: its picture (`cardRole: 'image'`), title (`cardRole: 'title'`, else
   * the first column), up to `fields` more columns, and the buttons (`cardRole: 'actions'`).
   */
  private cardParts(): {
    image: ResolvedColDef<TData, unknown> | null;
    title: ResolvedColDef<TData, unknown> | null;
    fields: ResolvedColDef<TData, unknown>[];
    actions: ResolvedColDef<TData, unknown> | null;
  } {
    const view = this.callbacks.getViewLayout();
    const max = this.cardVariant === 'gallery' ? view.galleryFields : view.fields;
    const cols = this.callbacks
      .getDisplayedColumnsFlat()
      .filter((c) => !isUtilityColumn(c) && !c.cardHidden);
    const image = cols.find((c) => c.cardRole === 'image') ?? null;
    const actions = cols.find((c) => c.cardRole === 'actions') ?? null;
    const rest = cols.filter((c) => c !== image && c !== actions);
    const title = rest.find((c) => c.cardRole === 'title') ?? rest[0] ?? null;
    const fields = rest.filter((c) => c !== title).slice(0, max);
    return { image, title, fields, actions };
  }

  private cardRole(
    col: ResolvedColDef<TData, unknown>,
  ): 'title' | 'field' | 'image' | 'actions' | 'hidden' | 'system' {
    if (isUtilityColumn(col)) return 'system';
    const parts = this.cardParts();
    if (col === parts.image) return 'image';
    if (col === parts.actions) return 'actions';
    if (col === parts.title) return 'title';
    return parts.fields.includes(col) ? 'field' : 'hidden';
  }

  /** A column shows two lines in a card when it has a subtitle below its value. */
  private isTwoLineCardCell(col: ResolvedColDef<TData, unknown>): boolean {
    return Boolean(col.cellSubtitle) && col.cellSubtitlePosition === 'below';
  }

  /**
   * Card height, the same for every card (virtual scrolling needs that): padding, the
   * title, the fields (two lines for a subtitle below), the buttons, and at least the
   * picture.
   */
  private cardHeightPx(): number {
    const { image, title, fields, actions } = this.cardParts();
    if (this.cardVariant === 'gallery') {
      // Picture on top, then the title, the fields (labels hidden) and the buttons
      let h = (image ? this.callbacks.getViewLayout().imageHeight + 10 : 12) + 12;
      if (title) h += this.isTwoLineCardCell(title) ? 42 : 24;
      for (const f of fields) h += this.isTwoLineCardCell(f) ? 38 : 22;
      if (actions) h += 44;
      this.rootEl.style.setProperty('--st-card-lines', '1');
      this.rootEl.classList.toggle('st-card-has-image', image !== null);
      return h;
    }
    let lines = 0;
    let h = 20;
    if (title) {
      h += this.isTwoLineCardCell(title) ? 44 : 26;
      lines++;
    }
    for (const f of fields) {
      h += this.isTwoLineCardCell(f) ? 40 : 24;
      lines++;
    }
    if (actions) {
      h += 40;
      lines++;
    }
    this.rootEl.style.setProperty('--st-card-lines', String(Math.max(1, lines)));
    this.rootEl.classList.toggle('st-card-has-image', image !== null);
    return image ? Math.max(h, 20 + 76) : h;
  }

  /**
   * `cardLayout`: "Sort by" (the header is hidden) above the cards. Built once and updated
   * in place on every render, so the select or direction button a keyboard user is on
   * keeps focus when the sort it changed renders the grid again.
   */
  private renderCardSortBar(): void {
    let bar = this.cardSortBarEl;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'st-card-sortbar';
      const label = document.createElement('label');
      label.className = 'st-card-sort-label';
      const select = document.createElement('select');
      select.className = 'st-popover-select st-card-sort-select';
      const id = `${this.anchorName.replace(/^--/, '')}-card-sort`;
      select.id = id;
      label.htmlFor = id;
      const dir = document.createElement('button');
      dir.type = 'button';
      dir.className = 'st-btn st-card-sort-dir';
      // Both read the sort at event time: the controls outlive the render that drew them
      select.addEventListener('change', () => {
        const colId = select.value;
        const current = this.callbacks.getSortModel()[0];
        this.callbacks.onSetSortModel(colId ? [{ colId, sort: current?.sort ?? 'asc' }] : []);
      });
      dir.addEventListener('click', () => {
        const current = this.callbacks.getSortModel()[0];
        if (!current) return;
        this.callbacks.onSetSortModel([
          { colId: current.colId, sort: current.sort === 'desc' ? 'asc' : 'desc' },
        ]);
      });
      bar.append(label, select, dir);
      this.surfaceEl.insertBefore(bar, this.bodyViewportEl);
      this.cardSortBarEl = bar;
    }
    const label = bar.querySelector<HTMLLabelElement>('.st-card-sort-label')!;
    const select = bar.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    const dir = bar.querySelector<HTMLButtonElement>('.st-card-sort-dir')!;
    const labelText = this.t('cardSortBy');
    if (label.textContent !== labelText) label.textContent = labelText;
    // The options change only with the sortable columns, their headers or the locale
    const choices: Array<[string, string]> = [['', this.t('cardSortNone')]];
    for (const col of this.callbacks.getDisplayedColumnsFlat()) {
      if (isUtilityColumn(col) || col.sortable === false) continue;
      choices.push([col.colId, col.headerName]);
    }
    const sig = JSON.stringify(choices);
    if (select.dataset.stSig !== sig) {
      select.dataset.stSig = sig;
      select.replaceChildren(
        ...choices.map(([value, text]) => {
          const opt = document.createElement('option');
          opt.value = value;
          opt.textContent = text;
          return opt;
        }),
      );
    }
    const current = this.callbacks.getSortModel()[0];
    const value = current && choices.some(([v]) => v === current.colId) ? current.colId : '';
    if (select.value !== value) select.value = value;
    const desc = current?.sort === 'desc';
    const arrow = desc ? '↓' : '↑';
    if (dir.textContent !== arrow) dir.textContent = arrow;
    dir.setAttribute('aria-label', this.t(desc ? 'cardSortDescending' : 'cardSortAscending'));
    dir.disabled = !current;
  }

  /** Below this grid width (px) the filter panel is a drawer over the grid. */
  private static readonly FILTER_DRAWER_WIDTH = 760;

  /** `filterPanel`: creates, places and refreshes the panel (or removes it when off). */
  private syncFilterPanel(): void {
    const cfg = this.callbacks.getFilterPanelConfig();
    if (!cfg) {
      if (this.filterPanel) {
        this.filterDrawerOpen = false;
        this.syncFilterDrawerModal(false);
        this.filterPanel.destroy();
        this.filterPanel = null;
        this.filterPanelCfg = null;
        this.rootEl.classList.remove('st-has-filter-panel', 'st-filter-drawer-mode');
      }
      return;
    }
    const last = this.filterPanelCfg;
    // A new `open` in the options (updateOptions) shows or hides the panel again
    if (this.filterPanel && last && last.open !== cfg.open) this.filterPanelOpen = cfg.open;
    const moved = last !== null && last.position !== cfg.position;
    this.filterPanelCfg = cfg;
    if (!this.filterPanel) {
      this.filterPanel = new FilterPanel<TData>({
        getColumns: () => this.callbacks.getFilterPanelColumns(),
        getFilterModel: () => this.callbacks.getFilterModel(),
        setColumnFilter: (colId, model) => this.callbacks.onColumnFilterChange(colId, model),
        clearAll: () => this.callbacks.onClearAllFilters(),
        getFacetValues: (colIds) => this.callbacks.getFacetValues(colIds),
        getRowCount: () => this.callbacks.getFilteredRowCount(),
        t: (key, params) => this.t(key, params),
        onClose: () => this.closeFilterDrawer(true),
      });
      this.filterPanelOpen = cfg.open;
    }
    const panel = this.filterPanel;
    const drawer =
      (this.rootEl.clientWidth || this.host.clientWidth) < DomRenderer.FILTER_DRAWER_WIDTH &&
      (this.rootEl.clientWidth || this.host.clientWidth) > 0;
    this.rootEl.classList.add('st-has-filter-panel');
    this.rootEl.classList.toggle('st-filter-drawer-mode', drawer);
    panel.setDrawer(drawer);
    panel.el.classList.toggle('st-filter-panel-right', cfg.position === 'right');
    // A grid that widens (a phone turned sideways) shows the sidebar and drops the drawer
    if (!drawer) this.filterDrawerOpen = false;
    const shown = drawer ? this.filterDrawerOpen : Boolean(this.filterPanelOpen);
    panel.el.hidden = !shown;
    if (drawer) {
      if (panel.el.parentElement !== this.rootEl) this.rootEl.appendChild(panel.el);
    } else if (panel.el.parentElement !== this.mainEl || moved) {
      if (cfg.position === 'right') this.mainEl.appendChild(panel.el);
      else this.mainEl.insertBefore(panel.el, this.surfaceEl);
    }
    this.syncFilterDrawerModal(drawer && shown);
    if (shown) panel.render();
  }

  /**
   * The open drawer is modal: a scrim covers the rest of the grid, the grid's other parts are
   * inert (the live region stays live), and a tap on the scrim or outside the grid closes it.
   */
  private syncFilterDrawerModal(open: boolean): void {
    const panel = this.filterPanel;
    if (!open || !panel) {
      this.filterScrimEl?.remove();
      this.filterScrimEl = null;
      for (const el of this.filterInertEls) el.removeAttribute('inert');
      this.filterInertEls = [];
      return;
    }
    if (!this.filterScrimEl) {
      const scrim = document.createElement('div');
      scrim.className = 'st-filter-scrim';
      scrim.setAttribute('aria-hidden', 'true');
      // No focus move or text selection on press. It closes on click, not on pointerdown: the
      // scrim gone at pointerdown, a touch tap's click would land on what it covered
      scrim.addEventListener('pointerdown', (e) => e.preventDefault());
      scrim.addEventListener('click', () => this.closeFilterDrawer(true));
      this.filterScrimEl = scrim;
    }
    if (panel.el.previousElementSibling !== this.filterScrimEl) {
      this.rootEl.insertBefore(this.filterScrimEl, panel.el);
    }
    for (const child of this.rootEl.children) {
      if (
        !(child instanceof HTMLElement) ||
        child === panel.el ||
        child === this.filterScrimEl ||
        child === this.liveRegionEl ||
        child.hasAttribute('inert')
      ) {
        continue;
      }
      child.setAttribute('inert', '');
      this.filterInertEls.push(child);
    }
    if (!this.filterOutsideListening) {
      this.filterOutsideListening = true;
      document.addEventListener('pointerdown', (e) => this.onFilterDrawerOutsidePointer(e), {
        capture: true,
        signal: this.lifetime.signal,
      });
    }
  }

  /** A pointerdown outside the grid closes the open drawer; focus goes where the user tapped. */
  private onFilterDrawerOutsidePointer(e: Event): void {
    if (!this.filterScrimEl) return;
    // Inside the grid there is only the drawer and the scrim (the rest is inert). The path,
    // not the target: in a shadow root the target is the host
    if (e.composedPath().includes(this.rootEl)) return;
    this.closeFilterDrawer(false);
  }

  /** The toolbar's Filters button: shows or hides the panel (opens the drawer when narrow). */
  private toggleFilterPanel(): void {
    if (this.rootEl.classList.contains('st-filter-drawer-mode')) {
      if (this.filterDrawerOpen) this.closeFilterDrawer(true);
      else {
        this.filterDrawerOpen = true;
        this.syncFilterPanel();
        this.syncFilterPanelButton(true);
        this.filterPanel?.focusFirst();
      }
      return;
    }
    this.filterPanelOpen = !this.filterPanelOpen;
    this.syncFilterPanel();
    this.syncFilterPanelButton(true);
    // The body is narrower or wider now: cards per line, column fit
    this.callbacks.onViewportResize(this.surfaceEl.clientWidth);
    this.renderAll();
  }

  private closeFilterDrawer(restoreFocus: boolean): void {
    this.filterDrawerOpen = false;
    this.syncFilterPanel();
    this.syncFilterPanelButton(true);
    if (restoreFocus) this.filterPanelBtn?.focus();
  }

  /** "Filters" with the number of active filters; pressed while the panel shows. */
  private syncFilterPanelButton(show: boolean): void {
    const btn = this.filterPanelBtn;
    if (!btn) return;
    btn.hidden = !show;
    if (!show) return;
    const count = Object.keys(this.callbacks.getFilterModel()).length;
    btn.textContent =
      count > 0 ? this.t('filterPanelToggleActive', { count }) : this.t('filterPanelToggle');
    const drawer = this.rootEl.classList.contains('st-filter-drawer-mode');
    btn.setAttribute(
      'aria-expanded',
      String(drawer ? this.filterDrawerOpen : Boolean(this.filterPanelOpen)),
    );
  }

  /** `layoutToggle`: one pressed button per layout. */
  private renderLayoutToggle(layouts: GridLayout[] | null): void {
    const group = this.layoutToggleEl;
    if (!group) return;
    group.hidden = layouts === null;
    if (!layouts) return;
    const current = this.callbacks.getLayout();
    const sig = `${layouts.join(',')}|${current}`;
    if (group.dataset.stSig === sig) return;
    group.dataset.stSig = sig;
    const hadFocus = group.contains(document.activeElement);
    group.replaceChildren();
    for (const layout of layouts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-toolbar-btn st-layout-btn';
      btn.dataset.layout = layout;
      btn.textContent = this.t(
        layout === 'gallery' ? 'layoutGallery' : layout === 'list' ? 'layoutList' : 'layoutTable',
      );
      btn.setAttribute('aria-pressed', layout === current ? 'true' : 'false');
      btn.addEventListener('click', () => this.callbacks.onSetLayout(layout));
      group.appendChild(btn);
      if (hadFocus && layout === current) queueMicrotask(() => btn.focus());
    }
  }

  /**
   * Marks a row drag grip disabled, with the reason as its tooltip, while sorting, filtering
   * or grouping blocks managed row dragging.
   */
  private syncRowDragHandle(btn: HTMLButtonElement, blocked: string | null): void {
    if (blocked) {
      btn.setAttribute('aria-disabled', 'true');
      btn.title = blocked;
    } else {
      btn.removeAttribute('aria-disabled');
      btn.title = this.t('rowDragHandle');
    }
  }

  /** The grip of a `rowDrag` cell. */
  private createRowDragHandle(rowId: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-row-drag-handle';
    btn.tabIndex = -1;
    btn.replaceChildren(svgIcon(DRAG_ICON));
    btn.setAttribute('aria-label', this.t('rowDragHandle'));
    this.syncRowDragHandle(btn, this.callbacks.getRowDragBlockedReason());
    btn.addEventListener('pointerdown', (e) => this.startRowDrag(rowId, e));
    // A click on the grip is not a row click (selection, expand)
    btn.addEventListener('click', (e) => e.stopPropagation());
    return btn;
  }

  /**
   * Gallery: the arrow keys move between cards, Left/Right to the previous or next card and
   * Up/Down a line of cards, keeping the field. Returns true when handled.
   */
  private handleGalleryKeys(event: KeyboardEvent): boolean {
    if (this.cardVariant !== 'gallery') return false;
    if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      return this.moveWithinCard(event);
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const step =
      event.key === 'ArrowLeft'
        ? -1
        : event.key === 'ArrowRight'
          ? 1
          : event.key === 'ArrowUp'
            ? -this.galleryCols
            : event.key === 'ArrowDown'
              ? this.galleryCols
              : 0;
    if (step === 0) return false;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, select, textarea, .st-cell-editing')) return false;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    if (!cell || !this.bodyViewportEl.contains(cell)) return false;
    event.preventDefault();
    const rowIndex = Number(cell.dataset.stRowIndex) + step;
    const count = this.callbacks.getDisplayedRows().length;
    if (rowIndex < 0 || rowIndex >= count) return true;
    const pos = { rowIndex, colIndex: Number(cell.dataset.stColIndex) };
    this.keyboardNav.setPosition(pos);
    this.focusGridCell(pos);
    return true;
  }

  /**
   * Gallery: Tab and Shift+Tab go through the fields of a card (to its link and buttons),
   * and leave the grid after the last one, as in any other part of the page.
   */
  private moveWithinCard(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    const row = cell?.closest<HTMLElement>('.st-row');
    if (!cell || !row || !this.bodyViewportEl.contains(row)) return false;
    // A button inside the card gets Tab too: the next button, else the next field
    const stops = [...row.querySelectorAll<HTMLElement>('.st-cell')]
      .filter((c) => !c.classList.contains('st-card-hidden') && c.offsetParent !== null)
      .flatMap((c) => {
        const inner = [...c.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')];
        return inner.length > 0 ? inner : [c];
      });
    const i = stops.indexOf(target!);
    const at = i >= 0 ? i : stops.indexOf(cell);
    const next = stops[at + (event.shiftKey ? -1 : 1)];
    if (!next) return false;
    event.preventDefault();
    next.focus();
    return true;
  }

  /**
   * Alt+Arrow Up/Down on a cell with a `rowDrag` grip (or on the grip): moves the row one
   * place and keeps focus on the moved row. Returns true when handled.
   */
  private handleRowDragKeys(event: KeyboardEvent): boolean {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return false;
    if (event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const target = event.target as HTMLElement | null;
    // In an editor or form control, Alt/Option+arrows belong to it (caret, select list)
    if (target?.closest('input, select, textarea, .st-cell-editing')) return false;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    const rowId = cell?.closest<HTMLElement>('.st-row')?.dataset.stRowId;
    const entry = rowId !== undefined ? this.rowPool.get(rowId) : undefined;
    // Any cell of a row with a grip (often in a narrow column of its own)
    const handle = entry?.linkedRows
      .map((r) => r.querySelector<HTMLButtonElement>('.st-row-drag-handle'))
      .find(Boolean);
    if (!cell || !handle) return false;
    event.preventDefault();
    event.stopPropagation();
    if (this.callbacks.getRowDragBlockedReason()) {
      this.announce(this.callbacks.getRowDragBlockedReason()!);
      return true;
    }
    const rows = this.callbacks.getDisplayedRows();
    const from = Number(cell.dataset.stRowIndex);
    const node = rows[from];
    const to = from + (event.key === 'ArrowUp' ? -1 : 1);
    if (!node || to < 0 || to >= rows.length) return true;
    const colId = cell.dataset.stColId!;
    const onHandle = target?.classList.contains('st-row-drag-handle') ?? false;
    this.callbacks.onRowDragEnd(node.id, from, to);
    const moved = this.findBodyCell(node.id, colId);
    if (moved) {
      const focusEl = onHandle
        ? moved.querySelector<HTMLButtonElement>('.st-row-drag-handle')
        : (moved as HTMLElement);
      if (!onHandle) {
        this.keyboardNav.setPosition({ rowIndex: to, colIndex: Number(moved.dataset.stColIndex) });
        this.setOwnTabStop(moved as HTMLElement);
      }
      focusEl?.focus({ preventScroll: true });
    }
    return true;
  }

  /**
   * Pointer drag of a row by its grip: a ghost follows the pointer, a line shows where the
   * row goes, the body scrolls near its edges, Escape cancels. Rows are found by their
   * position on screen, so recycled (virtual) rows don't matter.
   */
  private startRowDrag(rowId: string, down: PointerEvent): void {
    if (down.button !== 0) return;
    down.preventDefault();
    down.stopPropagation();
    if (this.callbacks.getRowDragBlockedReason()) return;
    const rows = this.callbacks.getDisplayedRows();
    const fromIndex = rows.findIndex((n) => n.id === rowId);
    if (fromIndex < 0) return;
    const handle = down.currentTarget as HTMLElement;
    const startY = down.clientY;
    let started = false;
    let boundary = fromIndex;
    let ghost: HTMLDivElement | null = null;
    let line: HTMLDivElement | null = null;
    let autoScrollRaf: number | null = null;
    let lastY = startY;

    const sourceEls = () => this.rowPool.get(rowId)?.linkedRows ?? [];
    const boundaryAt = (clientY: number): number => {
      const entries = [...this.rowPool.values()].sort((a, b) => a.rowIdx - b.rowIdx);
      let best = -1;
      for (const entry of entries) {
        const el = entry.centerEl ?? entry.leftEl ?? entry.rightEl;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (clientY < r.top + r.height / 2) return entry.rowIdx;
        best = entry.rowIdx + 1;
      }
      return best < 0 ? fromIndex : best;
    };
    const placeLine = () => {
      if (!line) return;
      const vp = this.bodyViewportEl.getBoundingClientRect();
      const entry = [...this.rowPool.values()].find((e) => e.rowIdx === boundary);
      const prev = [...this.rowPool.values()].find((e) => e.rowIdx === boundary - 1);
      const ref = (entry ?? prev)?.centerEl ?? (entry ?? prev)?.leftEl;
      if (!ref) return;
      const r = ref.getBoundingClientRect();
      const y = entry ? r.top : r.bottom;
      line.style.top = `${Math.round(Math.min(Math.max(y, vp.top), vp.bottom)) - 1}px`;
      line.style.left = `${Math.round(vp.left)}px`;
      line.style.width = `${Math.round(vp.width)}px`;
    };
    const autoScroll = () => {
      autoScrollRaf = null;
      if (!started) return;
      const vp = this.bodyViewportEl.getBoundingClientRect();
      const top = Math.max(vp.top, 0);
      const bottom = Math.min(vp.bottom, window.innerHeight);
      const edge = 40;
      let dy = 0;
      if (lastY < top + edge) dy = -Math.ceil((top + edge - lastY) / 4);
      else if (lastY > bottom - edge) dy = Math.ceil((lastY - (bottom - edge)) / 4);
      if (dy !== 0) {
        if (this.pageScroll) window.scrollBy(0, dy);
        else this.bodyViewportEl.scrollTop += dy;
        boundary = boundaryAt(lastY);
        placeLine();
      }
      autoScrollRaf = requestAnimationFrame(autoScroll);
    };
    const onMove = (e: PointerEvent) => {
      lastY = e.clientY;
      if (!started) {
        if (Math.abs(e.clientY - startY) < 4) return;
        started = true;
        this.rootEl.classList.add('st-row-dragging-active');
        for (const el of sourceEls()) el.classList.add('st-row-drag-source');
        ghost = document.createElement('div');
        ghost.className = 'st-row-drag-ghost';
        ghost.textContent = this.rowDragLabel(rows[fromIndex]!);
        this.rootEl.appendChild(ghost);
        line = document.createElement('div');
        line.className = 'st-row-drop-line';
        this.rootEl.appendChild(line);
        autoScrollRaf = requestAnimationFrame(autoScroll);
      }
      if (ghost) {
        ghost.style.left = `${e.clientX + 12}px`;
        ghost.style.top = `${e.clientY - 14}px`;
      }
      boundary = boundaryAt(e.clientY);
      placeLine();
    };
    const finish = (commit: boolean) => {
      this.activeGestures.delete(cancelGesture);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      if (autoScrollRaf !== null) cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
      ghost?.remove();
      line?.remove();
      this.rootEl.classList.remove('st-row-dragging-active');
      for (const el of sourceEls()) el.classList.remove('st-row-drag-source');
      if (!commit || !started || this.destroyed) return;
      const toIndex = boundary > fromIndex ? boundary - 1 : boundary;
      if (toIndex !== fromIndex) this.callbacks.onRowDragEnd(rowId, fromIndex, toIndex);
      // The drag ends with a click on whatever is under the pointer: not a row click
      this.suppressNextRowClick();
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    /** Ends the drag without moving the row; destroy() calls it for a drag in progress. */
    const cancelGesture = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    };
    const signal = this.lifetime.signal;
    window.addEventListener('pointermove', onMove, { signal });
    window.addEventListener('pointerup', onUp, { signal });
    window.addEventListener('pointercancel', onCancel, { signal });
    window.addEventListener('keydown', onKey, { capture: true, signal });
    this.activeGestures.add(cancelGesture);
    handle.focus({ preventScroll: true });
  }

  /** Text of the drag ghost: the row's first value that has text. */
  private rowDragLabel(node: RowNode<TData>): string {
    const api = this.callbacks.getApi();
    for (const col of this.callbacks.getDisplayedColumnsFlat()) {
      if (isUtilityColumn(col)) continue;
      const text = getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
      if (text) return text;
    }
    return this.t('rowDragHandle');
  }

  /**
   * `animateRows`: where each rendered row is on screen before a render that can move rows
   * (sort, filter, new data), keyed by row id. `null` when there is nothing to animate:
   * scrolling, expanding, no rows, reduced motion, an open detail panel or an editor.
   */
  private captureRowPositions(
    mode: RenderBodyMode,
  ): Map<string, { top: number; left: number }> | null {
    // A new render cancels the previous animations; rows were measured where they are now
    for (const a of this.rowAnimations) a.cancel();
    this.rowAnimations = [];
    if (mode === 'scroll' || mode === 'expand' || this.rowPool.size === 0) return null;
    if (!this.callbacks.isAnimateRows() || !this.overlayEl.hidden) return null;
    if (this.callbacks.hasExpandedRows() || this.editingCell) return null;
    if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
      return null;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
    const tops = new Map<string, { top: number; left: number }>();
    for (const entry of this.rowPool.values()) {
      const el = entry.centerEl ?? entry.leftEl ?? entry.rightEl;
      if (!el?.isConnected) continue;
      const r = el.getBoundingClientRect();
      tops.set(entry.rowId, { top: r.top, left: r.left });
    }
    return tops.size > 0 ? tops : null;
  }

  /**
   * Slides rows that moved from their old to their new place (all zones of a row together),
   * and fades in rows that came into view, when some rows stayed (not a page change).
   */
  private animateRowMoves(from: Map<string, { top: number; left: number }>): void {
    const maxShift = Math.max(this.bodyViewportEl.clientHeight, 400) * 1.5;
    const moves: Array<[HTMLElement[], number, number]> = [];
    const entering: HTMLElement[][] = [];
    // In display order: reused rows keep their place in the pool from earlier renders
    for (const rowId of this.renderedRowIds) {
      const entry = this.rowPool.get(rowId);
      if (!entry) continue;
      const el = entry.centerEl ?? entry.leftEl ?? entry.rightEl;
      if (!el) continue;
      const before = from.get(entry.rowId);
      if (before === undefined) {
        entering.push(entry.linkedRows);
        continue;
      }
      const now = el.getBoundingClientRect();
      const delta = before.top - now.top;
      // Gallery cards also move sideways
      const dx = before.left - now.left;
      if ((Math.abs(delta) >= 1 || Math.abs(dx) >= 1) && Math.abs(delta) <= maxShift) {
        moves.push([entry.linkedRows, delta, dx]);
      }
    }
    // Nothing stayed in view (a page change, a new data set): no animation
    if (entering.length > 0 && entering.length === this.rowPool.size) return;
    const timing: KeyframeAnimationOptions = {
      duration: 260,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    };
    for (const [els, delta, dx] of moves) {
      // Rows only move down or up (pinned zones line up); cards in a gallery move both ways
      const from = dx ? `translate(${dx}px, ${delta}px)` : `translateY(${delta}px)`;
      const to = dx ? 'translate(0, 0)' : 'translateY(0)';
      for (const el of els) {
        this.rowAnimations.push(el.animate([{ transform: from }, { transform: to }], timing));
      }
    }
    for (const els of entering) {
      for (const el of els) {
        this.rowAnimations.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 }));
      }
    }
  }

  private createPooledRow(
    node: RowNode<TData>,
    rowIdx: number,
    firstBodyAriaRow: number,
    zones: ColumnZones<TData>,
    leftOffset: number,
    centerOffset: number,
    rightOffset: number,
    hasAutoHeight: boolean,
    cellChanges?: Map<string, CellChangePatch>,
  ): PooledRowEntry<TData> {
    const linkedRows: HTMLElement[] = [];
    const cellElsByColId = new Map<string, HTMLDivElement>();
    const cellHandleKeys: string[] = [];

    const entry: PooledRowEntry<TData> = {
      rowId: node.id,
      node,
      rowIdx,
      leftEl: null,
      centerEl: null,
      rightEl: null,
      linkedRows,
      cellElsByColId,
      cellHandleKeys,
      expanded: false,
      detailEl: null,
      detailHandle: null,
      leftSpacerEl: null,
      centerSpacerEl: null,
      rightSpacerEl: null,
      centerColStart: 0,
      centerColEnd: zones.center.length,
      userRowClasses: [],
      heightDirty: true,
    };

    const createZoneRow = (
      zoneCols: ResolvedColDef<TData, unknown>[],
      zoneStartIndex: number,
      isCenter = false,
    ): HTMLDivElement | null => {
      if (zoneCols.length === 0) return null;
      const win = isCenter ? this.colWindow : null;
      const cols = win ? zoneCols.slice(win.start, win.end) : zoneCols;
      const colStartIndex = win ? zoneStartIndex + win.start : zoneStartIndex;
      const rowEl = document.createElement('div');
      rowEl.className = 'st-row';
      if (hasAutoHeight) rowEl.classList.add('st-row-auto-height');
      if (rowIdx % 2 === 1) rowEl.classList.add('st-row-even');
      if (node.selected) rowEl.classList.add('st-row-selected');
      rowEl.setAttribute('role', 'row');
      rowEl.setAttribute('aria-rowindex', String(firstBodyAriaRow + rowIdx));
      this.syncRowAriaSelected(rowEl, node.selected);
      rowEl.dataset.stRowId = node.id;
      // The same displayed-row index as the row's cells carry
      rowEl.dataset.stRowIndex = String(rowIdx);
      this.applyRowHeight(rowEl, node);

      rowEl.addEventListener('mouseenter', () => {
        for (const el of entry.linkedRows) el.classList.add('st-row-hovered');
      });
      rowEl.addEventListener('mouseleave', () => {
        for (const el of entry.linkedRows) el.classList.remove('st-row-hovered');
      });
      rowEl.addEventListener('click', (e) => {
        this.callbacks.onRowClick(entry.node, e);
      });
      // getRowHref: middle-click anywhere on the row opens it in a new tab, like the link
      rowEl.addEventListener('mousedown', (e) => {
        // No autoscroll cursor on a link row (the link itself never shows one)
        if (e.button === 1 && !this.isInLink(e) && this.callbacks.getRowHref(entry.node)) {
          e.preventDefault();
        }
      });
      rowEl.addEventListener('auxclick', (e) => {
        if (e.button !== 1 || this.isInLink(e) || this.isInControl(e)) return;
        if (!this.callbacks.getRowHref(entry.node)) return;
        e.preventDefault();
        this.callbacks.onOpenRowInNewTab(entry.node);
      });

      cols.forEach((col, localIdx) => {
        const handleKey = `${node.id}\u0001${col.colId}`;
        const patch = cellChanges?.get(handleKey);
        const cellEl = this.createBodyCell(entry, col, colStartIndex + localIdx, patch?.flash);
        cellElsByColId.set(col.colId, cellEl);
        if (this.mountedHandleMap.has(handleKey)) {
          cellHandleKeys.push(handleKey);
        }
        rowEl.appendChild(cellEl);
      });
      if (win) {
        entry.centerColStart = win.start;
        entry.centerColEnd = win.end;
        if (win.padLeft > 0) rowEl.style.paddingInlineStart = `${win.padLeft}px`;
      }

      linkedRows.push(rowEl);
      return rowEl;
    };

    entry.leftEl = createZoneRow(zones.left, leftOffset);
    entry.centerEl = createZoneRow(zones.center, centerOffset, true);
    entry.rightEl = createZoneRow(zones.right, rightOffset);
    this.applyRowSpans(entry);
    this.linkZoneRowsForAria(linkedRows);
    this.syncTreeRowAriaAndClasses(entry);
    return entry;
  }

  /** Right-click (or the context menu key) in the body: the grid's menu, when enabled. */
  private handleBodyContextMenu(event: MouseEvent): void {
    const key = this.contextMenuKeyHandled;
    this.contextMenuKeyHandled = null;
    if (key && Date.now() - key.at < 300) {
      // The browser's follow-up to Shift+F10, which was handled on keydown
      if (key.opened) event.preventDefault();
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target) return;
    // A keyboard-opened menu (context menu key) has no pointer position inside the cell
    const cell = target.closest<HTMLElement>('.st-cell');
    const rect = cell?.getBoundingClientRect();
    const atPointer =
      rect &&
      (event.clientX !== 0 || event.clientY !== 0) &&
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    const point = atPointer ? { x: event.clientX, y: event.clientY } : null;
    if (this.openContextMenuForTarget(target, event, point)) event.preventDefault();
  }

  /**
   * Emits `cellContextMenu` for the body cell at `target` and opens the grid's menu there.
   * Returns false (browser menu) outside a data cell, in an editor, a detail panel or a link,
   * and when the menu is off or has no items for the cell (separators alone are no items).
   */
  private openContextMenuForTarget(
    target: HTMLElement,
    event: MouseEvent | KeyboardEvent,
    point: { x: number; y: number } | null,
  ): boolean {
    const cell = target.closest<HTMLElement>('.st-cell[data-st-row-index]');
    if (!cell || !this.bodyViewportEl.contains(cell)) return false;
    // Content of a detail panel (even a nested grid) is the app's own
    const detail = target.closest('.st-detail-row');
    if (detail && this.bodyViewportEl.contains(detail)) return false;
    if (cell.classList.contains('st-cell-editing')) return false;
    if (target.closest('a[href], input, textarea, select')) return false;
    const rowIndex = Number(cell.dataset.stRowIndex);
    const colIndex = Number(cell.dataset.stColIndex);
    if (!(rowIndex >= 0)) return false;
    const node = this.callbacks.getDisplayedRows()[rowIndex];
    const col = this.callbacks.getDisplayedColumnsFlat()[colIndex];
    if (!node || !col) return false;
    this.callbacks.onCellContextMenu(node, col, rowIndex, event);
    if (isUtilityColumn(col)) return false;
    const items = this.callbacks.getContextMenuItems(node, col, rowIndex);
    // Nothing to show (e.g. only separators): the browser's menu, and no selection change
    if (!items?.some(isContextMenuEntry)) return false;

    // Like a spreadsheet: a right-click outside the selected block selects the cell
    const range = this.callbacks.getCellRangeBounds();
    const inRange =
      range &&
      rowIndex >= range.top &&
      rowIndex <= range.bottom &&
      colIndex >= range.left &&
      colIndex <= range.right;
    if (!inRange) {
      if (range) this.callbacks.onClearCellRange();
      this.keyboardNav.setPosition({ rowIndex, colIndex });
      // No scroll: a scroll closes the menu (a partly hidden row would scroll into view)
      this.focusGridCell({ rowIndex, colIndex }, true);
    }
    return this.openContextMenu(cell, node.id, col.colId, items, point);
  }

  /** Builds and shows the context menu; false when no item rendered, so nothing opened. */
  private openContextMenu(
    cell: HTMLElement,
    rowId: string,
    colId: string,
    items: ContextMenuItemDef<TData>[],
    point: { x: number; y: number } | null,
  ): boolean {
    this.closeContextMenu(false);
    this.closePopover();
    const menu = this.contextMenuEl;
    menu.replaceChildren();
    const list = document.createElement('div');
    list.className = 'st-menu-list';
    list.setAttribute('role', 'menu');
    // Takes focus when no item is enabled, so Escape and Tab (wireMenuKeys) still close it
    list.tabIndex = -1;
    list.setAttribute('aria-label', this.t('contextMenu'));

    // The row and column at the time the item is chosen (data may have changed meanwhile)
    const currentParams = (): ContextMenuParams<TData> | null => {
      const api = this.callbacks.getApi();
      const node = api.getRowNode(rowId);
      const col = this.callbacks.getAllColumns().find((c) => c.colId === colId);
      if (!node || !col) return null;
      return {
        api,
        node,
        data: node.data,
        colDef: col,
        value: getRawCellValue(node, col, api),
        rowIndex: this.callbacks.getDisplayedRows().findIndex((n) => n.id === rowId),
      };
    };
    const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

    let lastWasSeparator = true;
    for (const item of items) {
      if (item === 'separator') {
        if (lastWasSeparator) continue;
        const div = document.createElement('div');
        div.className = 'st-menu-divider';
        div.setAttribute('role', 'separator');
        list.appendChild(div);
        lastWasSeparator = true;
        continue;
      }
      let label: string;
      let run: () => void;
      let disabled = false;
      let danger = false;
      let shortcut: string | undefined;
      if (item === 'copy' || item === 'copyWithHeaders') {
        const withHeaders = item === 'copyWithHeaders';
        label = this.t(withHeaders ? 'contextMenuCopyWithHeaders' : 'contextMenuCopy');
        if (!withHeaders) shortcut = isMac ? '⌘C' : 'Ctrl+C';
        run = () => {
          // Where the cell is now: a sort or live update may have moved it
          const nowRow = this.callbacks.getDisplayedRows().findIndex((n) => n.id === rowId);
          const nowCol = this.callbacks
            .getDisplayedColumnsFlat()
            .findIndex((c) => c.colId === colId);
          if (nowRow >= 0 && nowCol >= 0) {
            this.callbacks.onContextMenuCopy(nowRow, nowCol, withHeaders);
          }
        };
      } else if (item === 'exportCsv') {
        label = this.t(
          this.callbacks.isExportOnlySelected('csv')
            ? 'contextMenuExportSelectedCsv'
            : 'contextMenuExportCsv',
        );
        run = () => this.exportCsv();
      } else if (item === 'exportExcel') {
        label = this.t(
          this.callbacks.isExportOnlySelected('excel')
            ? 'contextMenuExportSelectedExcel'
            : 'contextMenuExportExcel',
        );
        run = () => this.exportExcel();
      } else if (typeof item === 'object' && item) {
        label = item.label;
        disabled = Boolean(item.disabled);
        danger = Boolean(item.danger);
        shortcut = item.shortcut;
        run = () => {
          const params = currentParams();
          if (params) item.action(params);
        };
      } else {
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = danger ? 'st-menu-item st-menu-item-danger' : 'st-menu-item';
      btn.setAttribute('role', 'menuitem');
      btn.tabIndex = -1;
      btn.disabled = disabled;
      const text = document.createElement('span');
      text.textContent = label;
      btn.appendChild(text);
      if (shortcut) {
        const hint = document.createElement('span');
        hint.className = 'st-menu-shortcut';
        hint.setAttribute('aria-hidden', 'true');
        hint.textContent = shortcut;
        btn.appendChild(hint);
      }
      btn.addEventListener('click', () => {
        this.closeContextMenu(true);
        run();
      });
      list.appendChild(btn);
      lastWasSeparator = false;
    }
    if (list.lastElementChild?.classList.contains('st-menu-divider')) {
      list.lastElementChild.remove();
    }
    if (!list.querySelector('.st-menu-item')) return false;

    wireMenuKeys(list, () => this.closeContextMenu(true));
    menu.appendChild(list);
    this.contextMenuCell = cell;
    // Shows which cell (and row) the menu acts on while focus is in the menu
    cell.classList.add('st-cell-context-target');

    if (supportsNativePopover()) {
      try {
        (menu as unknown as { showPopover: () => void }).showPopover();
      } catch {
        // Already open or unsupported environment
      }
    } else {
      menu.hidden = false;
    }
    const anchor =
      point ??
      (() => {
        const r = cell.getBoundingClientRect();
        return { x: r.left + 8, y: r.bottom };
      })();
    this.positionContextMenu(anchor.x, anchor.y);

    // Close on a press outside the menu, on blur of the window, or on a resize
    const dismiss = (e: Event) => {
      if (e.type === 'pointerdown' && menu.contains(e.target as Node)) return;
      this.closeContextMenu(false);
    };
    this.contextMenuDismissHandler = dismiss;
    const signal = this.lifetime.signal;
    document.addEventListener('pointerdown', dismiss, { capture: true, signal });
    window.addEventListener('blur', dismiss, { signal });
    window.addEventListener('resize', dismiss, { signal });

    (enabledMenuItems(list)[0] ?? list).focus();
    return true;
  }

  /** Places the context menu at a point, kept inside the window. */
  private positionContextMenu(x: number, y: number): void {
    const menu = this.contextMenuEl;
    menu.style.position = 'fixed';
    menu.style.margin = '0';
    menu.style.inset = 'auto';
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const width = rect.width || 200;
    const height = rect.height || 120;
    const left = x + width > vw - 8 ? Math.max(8, x - width) : x;
    const top = y + height > vh - 8 ? Math.max(8, y - height) : y;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  /** Closes the context menu; `restoreFocus` returns focus to its cell (Escape, an item). */
  private closeContextMenu(restoreFocus: boolean): void {
    const cell = this.contextMenuCell;
    if (!cell) return;
    this.contextMenuCell = null;
    cell.classList.remove('st-cell-context-target');
    const menu = this.contextMenuEl;
    if (this.contextMenuDismissHandler) {
      document.removeEventListener('pointerdown', this.contextMenuDismissHandler, true);
      window.removeEventListener('blur', this.contextMenuDismissHandler);
      window.removeEventListener('resize', this.contextMenuDismissHandler);
      this.contextMenuDismissHandler = null;
    }
    const hadFocus = menu.contains(document.activeElement);
    if (supportsNativePopover()) {
      try {
        (menu as unknown as { hidePopover: () => void }).hidePopover();
      } catch {
        // Already closed
      }
    } else {
      menu.hidden = true;
    }
    menu.replaceChildren();
    if ((restoreFocus || hadFocus) && cell.isConnected) cell.focus({ preventScroll: true });
  }

  /**
   * `truncatedTextTooltip`: when the pointer enters text cut off with an ellipsis (a cell
   * value, header label or group header), its full text becomes the native tooltip. Checked
   * on each hover, as widths and values change. Text with a tooltip of its own (`ColDef.tooltip`,
   * the `cellSubtitle` wrap) is left alone.
   */
  private syncTruncatedTextTooltip(event: MouseEvent): void {
    if (!this.callbacks.isTruncatedTextTooltipEnabled()) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const el = target.closest<HTMLElement>(
      '.st-cell-value, .st-badge-text, .st-header-label, .st-header-group-cell',
    );
    if (!el || !this.rootEl.contains(el)) return;
    const auto = el.dataset.stAutoTitle !== undefined;
    if (!auto && el.hasAttribute('title')) return;
    const owner = el.parentElement?.closest('[title]');
    if (owner && this.rootEl.contains(owner)) return;
    // A group header's label may clip itself (an ellipsized .st-header-group-label) or
    // overflow the cell: either counts
    const label = el.classList.contains('st-header-group-cell')
      ? el.querySelector<HTMLElement>('.st-header-group-label')
      : null;
    const truncated = [el, label].some((n) => n !== null && n.scrollWidth > n.clientWidth + 1);
    const text = el.textContent?.trim() ?? '';
    if (truncated && text) {
      el.title = text;
      el.dataset.stAutoTitle = '';
    } else if (auto) {
      el.removeAttribute('title');
      delete el.dataset.stAutoTitle;
    }
  }

  /** Puts the classes from `getRowClass` / `rowClassRules` on the row's elements. */
  private syncUserRowClasses(entry: PooledRowEntry<TData>): void {
    const next = this.callbacks.getRowClasses(entry.node, entry.rowIdx);
    const prev = entry.userRowClasses;
    if (next.length === prev.length && next.every((c, i) => c === prev[i])) return;
    for (const rowEl of entry.linkedRows) {
      if (prev.length) rowEl.classList.remove(...prev);
      if (next.length) rowEl.classList.add(...next);
    }
    entry.userRowClasses = next;
  }

  /** Evaluates `getRowClass` / `rowClassRules` again for the rendered rows. */
  refreshRowClasses(): void {
    for (const entry of this.rowPool.values()) this.syncUserRowClasses(entry);
  }

  private syncTreeRowAriaAndClasses(entry: PooledRowEntry<TData>): void {
    this.syncUserRowClasses(entry);
    const isTree = this.callbacks.isTreeDataEnabled();
    const node = entry.node;
    // A pivot table's innermost groups are its data rows: they look like ordinary rows, and
    // only the subtotal rows above them stand out
    const pivotGroup = isTree && this.callbacks.isPivotMode() && Boolean(node.isGroupRow);
    for (const rowEl of entry.linkedRows) {
      rowEl.classList.toggle('st-row-tree-parent', isTree && Boolean(node.hasChildren));
      rowEl.classList.toggle('st-row-tree-group', isTree && Boolean(node.isGroupRow));
      rowEl.classList.toggle('st-row-pivot-subtotal', pivotGroup && Boolean(node.hasChildren));
      rowEl.classList.toggle('st-row-pivot-leaf', pivotGroup && !node.hasChildren);
      if (rowEl.getAttribute('role') === 'row') {
        if (isTree) {
          rowEl.setAttribute('aria-level', String((node.treeLevel ?? 0) + 1));
          if (node.hasChildren) {
            rowEl.setAttribute('aria-expanded', node.expanded ? 'true' : 'false');
          } else {
            rowEl.removeAttribute('aria-expanded');
          }
        } else {
          rowEl.removeAttribute('aria-level');
          rowEl.removeAttribute('aria-expanded');
        }
      }
    }
  }

  private syncTreeRowState(entry: PooledRowEntry<TData>): void {
    this.syncTreeRowAriaAndClasses(entry);
    const isTree = this.callbacks.isTreeDataEnabled();
    const treeColId = this.callbacks.getTreeColumnId();
    if (!isTree || !treeColId) return;
    const cellEl = entry.cellElsByColId.get(treeColId);
    if (!cellEl) return;
    const wrap = cellEl.querySelector<HTMLDivElement>(':scope > .st-tree-cell-wrap');
    if (!wrap) return;
    const node = entry.node;
    const level = node.treeLevel ?? 0;
    const indentPx = this.callbacks.getTreeIndentPx();
    wrap.style.setProperty('--st-tree-level', String(level));
    wrap.style.setProperty('--st-tree-indent', `${indentPx}px`);
    wrap.classList.toggle('st-tree-has-guides', level > 0);

    const existingBtn = wrap.querySelector<HTMLButtonElement>(':scope > .st-tree-toggle-btn');
    const existingSpacer = wrap.querySelector<HTMLSpanElement>(':scope > .st-tree-leaf-spacer');
    const label = this.treeToggleName(node);

    if (node.hasChildren) {
      if (existingSpacer) existingSpacer.remove();
      if (existingBtn) {
        existingBtn.setAttribute('aria-expanded', node.expanded ? 'true' : 'false');
        existingBtn.setAttribute('aria-label', label);
      } else {
        wrap.prepend(this.createTreeToggleButton(entry.rowId, Boolean(node.expanded), label));
      }
    } else {
      if (existingBtn) existingBtn.remove();
      if (!existingSpacer) {
        const spacer = document.createElement('span');
        spacer.className = 'st-tree-leaf-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        wrap.prepend(spacer);
      }
    }

    const showCount = this.callbacks.getTreeShowChildCount();
    const existingCount = wrap.querySelector<HTMLSpanElement>(':scope > .st-tree-count');
    if (node.hasChildren && showCount) {
      const countText = String(node.descendantCount ?? node.childCount ?? 0);
      if (existingCount) {
        existingCount.textContent = countText;
      } else {
        const countEl = document.createElement('span');
        countEl.className = 'st-tree-count';
        countEl.setAttribute('aria-hidden', 'true');
        countEl.textContent = countText;
        wrap.appendChild(countEl);
      }
    } else if (existingCount) {
      existingCount.remove();
    }
  }

  /**
   * Accessible name of a tree row's toggle: `Toggle <displayed tree cell text>` (the path
   * segment for group rows), or the `treeToggleLabel` option's result.
   */
  private treeToggleName(node: RowNode<TData>): string {
    const api = this.callbacks.getApi();
    const treeColId = this.callbacks.getTreeColumnId();
    const col = treeColId
      ? this.callbacks.getAllColumns().find((c) => c.colId === treeColId)
      : undefined;
    let label = '';
    if (!node.isGroupRow && col) {
      label = getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
    }
    if (!label) label = this.callbacks.getGroupKeyLabel(node) || node.id;
    const custom = this.callbacks.getTreeToggleLabel();
    if (custom) {
      return custom({ node, data: node.data, label, expanded: Boolean(node.expanded), api });
    }
    return this.t('treeToggle', { label });
  }

  /**
   * The expand/collapse-all chevron in the tree column's header: expands all while any node
   * is collapsed, otherwise collapses all.
   */
  private createTreeExpandAllButton(): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-tree-expand-all-btn';
    // Not a tab stop: the tree column's menu has Expand all / Collapse all for the keyboard
    btn.tabIndex = -1;
    btn.replaceChildren(svgIcon(CHEVRON_ICON));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.callbacks.getTreeExpandAllState().allExpanded) {
        this.callbacks.onCollapseAllTreeNodes();
      } else {
        this.callbacks.onExpandAllTreeNodes();
      }
    });
    btn.addEventListener('dblclick', (e) => e.stopPropagation());
    this.syncTreeExpandAllButton(btn);
    return btn;
  }

  private syncTreeExpandAllButton(btn: HTMLButtonElement): void {
    const { expandable, allExpanded } = this.callbacks.getTreeExpandAllState();
    const label = this.t(allExpanded ? 'collapseAll' : 'expandAll');
    btn.setAttribute('aria-expanded', allExpanded ? 'true' : 'false');
    btn.setAttribute('aria-label', label);
    btn.title = label;
    // Keeps its space so the header text stays in line with the rows' text
    btn.classList.toggle('st-tree-expand-all-empty', !expandable);
  }

  /** Updates the header expand/collapse-all chevron in place (it keeps focus). */
  private syncTreeExpandAllHeader(): void {
    for (const btn of this.rootEl.querySelectorAll<HTMLButtonElement>('.st-tree-expand-all-btn')) {
      this.syncTreeExpandAllButton(btn);
    }
  }

  private createTreeToggleButton(
    rowId: string,
    expanded: boolean,
    label: string,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-tree-toggle-btn';
    btn.tabIndex = -1;
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    btn.setAttribute('aria-label', label);
    btn.replaceChildren(svgIcon(CHEVRON_ICON));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleTreeNodeExpanded(rowId);
    });
    btn.addEventListener('dblclick', (e) => {
      e.stopPropagation();
    });
    return btn;
  }

  /**
   * A data row is drawn as up to three elements, one per column zone (left / center /
   * right), because the zones scroll independently. Expose them as a single row: the
   * first element keeps role="row" and owns the other zones' cells via aria-owns (owned
   * elements follow the row's own children, preserving visual column order); the other
   * elements become role="none". Safe to run again when a zone's cells change (the column
   * window in syncCenterCells): cells keep their ids and the list is rebuilt.
   */
  private linkZoneRowsForAria(zoneRows: HTMLElement[]): void {
    if (zoneRows.length < 2) return;
    const [primary, ...others] = zoneRows as [HTMLElement, ...HTMLElement[]];
    const ownedIds: string[] = [];
    for (const rowEl of others) {
      rowEl.setAttribute('role', 'none');
      rowEl.removeAttribute('aria-rowindex');
      rowEl.removeAttribute('aria-selected');
      for (const cell of rowEl.children) {
        if (!cell.id) cell.id = `${this.anchorName.slice(2)}-c${++this.ariaCellIdCounter}`;
        ownedIds.push(cell.id);
      }
    }
    primary.setAttribute('aria-owns', ownedIds.join(' '));
  }

  private resetZoneVirtualPadding(): void {
    this.bodyLeftEl.style.paddingTop = '';
    this.bodyLeftEl.style.paddingBottom = '';
    this.bodyCenterInnerEl.style.paddingTop = '';
    this.bodyCenterInnerEl.style.paddingBottom = '';
    this.bodyRightEl.style.paddingTop = '';
    this.bodyRightEl.style.paddingBottom = '';
  }

  private createDetailPanel(node: RowNode<TData>): {
    detailEl: HTMLDivElement;
    handle: MountedComponentHandle | null;
  } {
    const detailEl = document.createElement('div');
    detailEl.className = 'st-detail-row';
    detailEl.dataset.stDetailFor = node.id;
    detailEl.setAttribute('role', 'region');
    detailEl.setAttribute('aria-label', this.t('rowDetails', { id: node.id }));

    const fixedHeight = this.callbacks.getDetailRowHeight();
    if (fixedHeight && fixedHeight > 0) {
      detailEl.style.height = `${fixedHeight}px`;
      detailEl.style.overflowY = 'auto';
    }

    const api = this.callbacks.getApi();
    const params: DetailCellRendererParams<TData> = {
      data: node.data,
      node,
      api,
      eDetailPanel: detailEl,
    };

    const renderer = this.callbacks.getDetailCellRenderer();
    const mountAdapter = this.callbacks.getMountAdapter();

    if (
      mountAdapter?.canMountDetail &&
      mountAdapter.mountDetail &&
      mountAdapter.canMountDetail(renderer)
    ) {
      const handle = mountAdapter.mountDetail(detailEl, renderer, params);
      this.mountedDetailHandles.add(handle);
      return { detailEl, handle };
    }

    if (typeof renderer === 'function') {
      const result = (renderer as (p: DetailCellRendererParams<TData>) => unknown)(params);
      if (result instanceof HTMLElement) {
        detailEl.appendChild(result);
      } else if (typeof result === 'string') {
        detailEl.textContent = result;
      }
      return { detailEl, handle: null };
    }

    // Clean default detail summary grid when no custom detailCellRenderer is provided
    const grid = document.createElement('div');
    grid.className = 'st-detail-default-grid';
    for (const col of this.callbacks.getAllColumns()) {
      if (isUtilityColumn(col)) continue;
      const item = document.createElement('div');
      item.className = 'st-detail-default-item';
      const lbl = document.createElement('span');
      lbl.className = 'st-detail-default-label';
      lbl.textContent = col.headerName;
      const val = document.createElement('span');
      val.className = 'st-detail-default-value';
      const raw = getRawCellValue(node, col, api);
      val.textContent = getFormattedCellValue(node, col, raw, api) || '—';
      item.append(lbl, val);
      grid.appendChild(item);
    }
    detailEl.appendChild(grid);
    return { detailEl, handle: null };
  }

  private syncAutoRowHeightsAndDetails(anchorScrollTop = this.getBodyScrollTop()): void {
    // Cards have a fixed height
    const hasAutoHeight = this.callbacks.hasAutoHeightColumns() && !this.cardMode;
    const minHeight = this.rowHeightPx;

    if (hasAutoHeight) {
      // Wrapped text is as tall as its column is narrow: other widths, other heights
      const widthKey = this.columnWidthKey();
      if (widthKey !== this.measuredColumnWidthKey) {
        this.measuredRowHeights.clear();
        this.measuredColumnWidthKey = widthKey;
      }
    }

    if (hasAutoHeight && this.renderedRowIds.length > 0) {
      // Batched clear -> read -> write across the rows to measure (avoids per-row layout
      // thrash). A pooled row whose content and height inputs did not change since it was
      // measured keeps its measurement and its written height.
      const activeEntries: PooledRowEntry<TData>[] = [];
      for (const rowId of this.renderedRowIds) {
        const entry = this.rowPool.get(rowId);
        if (!entry || entry.linkedRows.length === 0) continue;
        if (!entry.heightDirty && this.measuredRowHeights.has(rowId)) continue;
        entry.heightDirty = false;
        activeEntries.push(entry);
        for (const rowEl of entry.linkedRows) {
          rowEl.style.height = '';
        }
      }
      // null: the row is not laid out (a hidden grid, e.g. in an inactive tab or a closed
      // dialog), so there is nothing to measure yet
      const measuredHeights: Array<number | null> = [];
      for (const entry of activeEntries) {
        let maxH = this.callbacks.getRowHeight(entry.node) ?? minHeight;
        let laidOut = false;
        for (const rowEl of entry.linkedRows) {
          const h = Math.ceil(Math.max(rowEl.offsetHeight, rowEl.scrollHeight));
          if (h > 0) laidOut = true;
          if (h > maxH) maxH = h;
        }
        measuredHeights.push(laidOut ? maxH : null);
      }
      for (let i = 0; i < activeEntries.length; i++) {
        const entry = activeEntries[i]!;
        const maxH = measuredHeights[i];
        if (maxH === null || maxH === undefined) {
          // Measure it on a render after the grid is shown, not at the row height minimum
          entry.heightDirty = true;
          continue;
        }
        this.measuredRowHeights.set(entry.rowId, maxH);
        if (entry.linkedRows.length > 1) {
          for (const rowEl of entry.linkedRows) {
            rowEl.style.height = `${maxH}px`;
          }
        }
      }
    }

    // The panels are observed from mountRowDetail to teardownRowDetail
    if (this.renderedDetailEls.length > 0) this.positionDetailPanels();

    this.syncMeasuredHeightsToIndex(anchorScrollTop);
  }

  /** The displayed columns' widths, one key. */
  private columnWidthKey(): string {
    const zones = this.callbacks.getColumnsByZone();
    let key = '';
    for (const col of [...zones.left, ...zones.center, ...zones.right]) {
      key += `${col.colId}:${col.width},`;
    }
    return key;
  }

  private positionDetailPanels(): void {
    if (this.renderedDetailEls.length === 0) return;
    const configuredHeight = this.callbacks.getDetailRowHeight();
    for (const detailEl of this.renderedDetailEls) {
      const rowId = detailEl.dataset.stDetailFor;
      if (!rowId) continue;
      const measured =
        configuredHeight && configuredHeight > 0
          ? configuredHeight
          : this.measureDetailPanel(detailEl);
      this.measuredDetailHeights.set(rowId, measured);
      const entry = this.rowPool.get(rowId);
      const spacers = entry
        ? [entry.leftSpacerEl, entry.centerSpacerEl, entry.rightSpacerEl].filter(
            (sp): sp is HTMLDivElement => sp !== null,
          )
        : Array.from(
            this.bodyViewportEl.querySelectorAll<HTMLElement>(
              `.st-detail-spacer[data-st-detail-for="${escapeAttr(rowId)}"]`,
            ),
          );
      for (const sp of spacers) {
        if (sp.style.height !== `${measured}px`) {
          sp.style.height = `${measured}px`;
        }
      }
    }
    this.syncDetailPanelOffsets();
  }

  private syncDetailPanelOffsets(): void {
    if (this.renderedDetailEls.length === 0) return;
    for (const detailEl of this.renderedDetailEls) {
      const rowId = detailEl.dataset.stDetailFor;
      if (!rowId) continue;
      const entry = this.rowPool.get(rowId);
      const refSpacer =
        entry?.leftSpacerEl ??
        entry?.centerSpacerEl ??
        entry?.rightSpacerEl ??
        this.bodyViewportEl.querySelector<HTMLElement>(
          `.st-detail-spacer[data-st-detail-for="${escapeAttr(rowId)}"]`,
        );
      if (refSpacer) {
        const nextTop = `${refSpacer.offsetTop}px`;
        if (detailEl.style.top !== nextTop) {
          detailEl.style.top = nextTop;
        }
      }
    }
  }

  /**
   * Feeds freshly measured row and detail heights back into the Fenwick tree, updates
   * virtual padding, and compensates `scrollTop` if rows strictly above the viewport top
   * changed size (preventing visible rows from jumping).
   */
  private syncMeasuredHeightsToIndex(anchorScrollTop: number): void {
    if (!this.renderedVirtualRange.virtualized) return;
    const hasAutoHeight = this.callbacks.hasAutoHeightColumns();
    let scrollAnchorDelta = 0;
    let anyChanged = false;
    // A viewport scrolled to the end should stay at the end when the measured rows turn out
    // taller or shorter than estimated (e.g. after jumping to the bottom with wrapped text)
    const viewportHeight = this.getBodyViewportHeight();
    const wasAtBottom =
      anchorScrollTop > 0 &&
      this.renderedVirtualRange.end >= this.heightIndex.getCount() &&
      anchorScrollTop >= this.heightIndex.getTotalHeight() - viewportHeight - 1;

    for (const rowId of this.renderedRowIds) {
      const entry = this.rowPool.get(rowId);
      if (!entry) continue;
      const base = this.baseRowHeight(entry.node);
      const measuredRowH = hasAutoHeight
        ? Math.max(base, this.measuredRowHeights.get(rowId) ?? base)
        : base;
      const measuredDetailH = entry.expanded
        ? (this.measuredDetailHeights.get(rowId) ?? this.getEstimatedDetailHeight())
        : 0;
      const slotH = measuredRowH + measuredDetailH;
      const rowOffset = this.heightIndex.getRowOffset(entry.rowIdx);
      const delta = this.heightIndex.updateHeight(entry.rowIdx, slotH);
      if (delta !== 0) {
        anyChanged = true;
        if (rowOffset < anchorScrollTop + scrollAnchorDelta) {
          scrollAnchorDelta += delta;
        }
      }
    }

    if (!anyChanged) return;

    let nextTop: number | null = null;
    if (this.pageScroll) {
      // The page scrolls: the browser's own scroll anchoring keeps the visible rows in place
    } else if (wasAtBottom && this.pendingScrollTop === null) {
      nextTop = Math.max(0, this.heightIndex.getTotalHeight() - viewportHeight);
    } else if (scrollAnchorDelta !== 0 && anchorScrollTop > 0 && this.pendingScrollTop === null) {
      nextTop = Math.max(0, anchorScrollTop + scrollAnchorDelta);
    }

    const { start, end } = this.renderedVirtualRange;
    // A stretched body maps differently now that it is taller or shorter: lay the same rows
    // out again for the same row offset
    const wasStretched = this.bodyStretch !== null;
    const stretch = this.currentStretch(true);
    const total = this.heightIndex.getTotalHeight();
    const contentTop = Math.min(
      Math.max(0, nextTop ?? anchorScrollTop),
      Math.max(0, total - viewportHeight),
    );
    const win = stretchWindow(
      this.heightIndex,
      {
        start,
        end,
        padTop: this.heightIndex.getRowOffset(start),
        padBottom: Math.max(0, total - this.heightIndex.getRowOffset(end)),
        clampedScrollTop: contentTop,
      },
      stretch,
      false,
    );
    this.bodyStretch = stretch;
    this.setZoneVirtualPadding(win.padTop, win.padBottom);
    // The padding is laid out for `win.scrollTop`: a stretched body goes there either way
    if (stretch || wasStretched) this.setBodyScrollTop(contentTop, win.scrollTop);
    else if (nextTop !== null) this.setBodyScrollTop(nextTop);

    // Reposition detail panels after padTop changes so their `top` matches spacer.offsetTop
    this.syncDetailPanelOffsets();
  }

  /**
   * `loadingSkeleton`: grey placeholder rows in every zone, shaped like the columns, while the
   * first rows load. Hidden from screen readers, which get the "Loading…" text instead.
   * `append` adds a few at the end of the rows instead (the next page of a cursor datasource).
   */
  private renderSkeletonRows(zones: ColumnZones<TData>, append = false): void {
    this.removeSkeletonRows();
    const viewportH = this.bodyViewportEl.clientHeight || 0;
    const count = append
      ? 3
      : this.cardMode
        ? this.galleryCols * 2
        : Math.min(14, Math.max(5, Math.ceil(viewportH / Math.max(1, this.rowHeightPx))));
    const zoneEls: Array<[ResolvedColDef<TData, unknown>[], HTMLElement]> = [
      [zones.left, this.bodyLeftEl],
      [zones.center, this.bodyCenterInnerEl],
      [zones.right, this.bodyRightEl],
    ];
    for (let r = 0; r < count; r++) {
      for (const [cols, container] of zoneEls) {
        if (cols.length === 0) continue;
        const row = document.createElement('div');
        row.className = 'st-row st-skeleton-row';
        row.setAttribute('aria-hidden', 'true');
        // Cards take their height from the card CSS
        if (!this.cardMode) row.style.height = `${this.rowHeightPx}px`;
        cols.forEach((col, i) => {
          const cell = document.createElement('div');
          cell.className = 'st-cell';
          cell.style.width = `${col.width}px`;
          if (!isUtilityColumn(col)) {
            const bar = document.createElement('span');
            bar.className = 'st-skeleton-bar';
            // Varied widths look like text rather than a pattern
            bar.style.width = `${40 + ((r * 7 + i * 13) % 45)}%`;
            cell.appendChild(bar);
          }
          row.appendChild(cell);
        });
        container.appendChild(row);
        this.skeletonEls.push(row);
      }
    }
    if (!append) {
      const sr = document.createElement('span');
      sr.className = 'st-sr-only';
      sr.textContent = this.t('loading');
      this.bodyCenterInnerEl.appendChild(sr);
      this.skeletonEls.push(sr);
    }
    this.surfaceEl.setAttribute('aria-busy', 'true');
  }

  private removeSkeletonRows(): void {
    if (this.skeletonEls.length === 0) return;
    for (const el of this.skeletonEls) el.remove();
    this.skeletonEls = [];
    this.surfaceEl.removeAttribute('aria-busy');
  }

  /** Cursor datasource: the progress bar while the next page loads. */
  setLoadingMore(loading: boolean): void {
    this.loadingBarEl.hidden = !loading;
  }

  /**
   * Cursor datasource: a failed next page. The loaded rows stay; a bar at the bottom of the
   * body says what went wrong and offers to try again. `null` removes it.
   */
  setLoadMoreError(message: string | null): void {
    if (!message) {
      this.loadMoreErrorEl?.remove();
      this.loadMoreErrorEl = null;
      return;
    }
    if (!this.loadMoreErrorEl) {
      this.loadMoreErrorEl = document.createElement('div');
      this.loadMoreErrorEl.className = 'st-load-more-error';
      this.loadMoreErrorEl.setAttribute('role', 'alert');
      this.surfaceEl.appendChild(this.loadMoreErrorEl);
    }
    const el = this.loadMoreErrorEl;
    el.replaceChildren();
    const msg = document.createElement('span');
    msg.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'st-btn st-btn-primary';
    retry.textContent = this.t('retry');
    retry.addEventListener('click', () => {
      this.setLoadMoreError(null);
      this.callbacks.onRetryLoadMore();
    });
    el.append(msg, retry);
    const offset = Math.max(
      0,
      this.surfaceEl.getBoundingClientRect().bottom -
        this.bodyViewportEl.getBoundingClientRect().bottom,
    );
    el.style.bottom = `${Math.round(offset) + 10}px`;
  }

  setLoadingState(loading: boolean): void {
    const rows = this.callbacks.getDisplayedRows();
    if (rows.length > 0 && !this.callbacks.getErrorMessage()) {
      this.loadingBarEl.hidden = !loading;
    } else {
      this.renderBody();
    }
  }

  /**
   * `colSpan`: widens each spanning cell of a rendered row over the columns it covers and
   * hides those; undoes spans the row no longer has.
   */
  private applyRowSpans(entry: PooledRowEntry<TData>): void {
    if (!entry.hasSpans && !this.callbacks.hasColSpanColumns()) return;
    const zones = this.callbacks.getColumnsByZone();
    const api = this.callbacks.getApi();
    let any = false;
    let offset = 0;
    for (const cols of [zones.left, zones.center, zones.right]) {
      const spans = computeZoneSpans(entry.node, cols, api);
      let owner = 0;
      cols.forEach((col, i) => {
        const cell = entry.cellElsByColId.get(col.colId);
        const span = spans ? spans[i]! : 1;
        if (span > 0) owner = i;
        if (!cell) return;
        if (span === 0) {
          any = true;
          cell.classList.add('st-cell-span-covered');
          cell.dataset.stSpanOwner = String(offset + owner);
          return;
        }
        cell.classList.remove('st-cell-span-covered');
        delete cell.dataset.stSpanOwner;
        let width = col.width;
        for (let k = 1; k < span; k++) width += cols[i + k]!.width;
        cell.style.width = `${width}px`;
        if (span > 1) {
          any = true;
          cell.classList.add('st-cell-spanning');
          cell.setAttribute('aria-colspan', String(span));
        } else if (cell.classList.contains('st-cell-spanning')) {
          cell.classList.remove('st-cell-spanning');
          cell.removeAttribute('aria-colspan');
        }
      });
      offset += cols.length;
    }
    entry.hasSpans = any;
  }

  // ---------------------------------------------------------------- Find

  private findState: FindRenderState | null = null;
  /**
   * Text ranges this grid added to the shared find highlights, per cell, with the find state
   * they were made for.
   */
  private findRanges = new Map<
    HTMLElement,
    { ranges: Range[]; active: Range | null; state: FindRenderState }
  >();

  /** New matches or a new active match (`null`: find is off). Re-highlights the cells. */
  setFindState(state: FindRenderState | null): void {
    if (!state && !this.findState) return;
    this.findState = state;
    this.syncFindHighlights(true);
    this.updateFindBar();
  }

  /**
   * Highlights the matches in this grid's rendered body cells. `full` (the find state
   * changed) redoes every cell; a body render only adds the cells it created or refilled
   * and keeps the ranges of the others. Only this grid's own cells are touched: a grid
   * nested in a detail panel keeps its own find marks.
   */
  private syncFindHighlights(full = false): void {
    const cells = new Set<HTMLElement>();
    for (const entry of this.rowPool.values()) {
      for (const cell of entry.cellElsByColId.values()) cells.add(cell);
    }
    // Cells that left the body (and every cell when the matches changed)
    for (const cell of [...this.findRanges.keys()]) {
      if (full || !cells.has(cell)) this.removeFindRanges(cell);
    }
    for (const entry of this.rowPool.values()) {
      for (const [colId, cell] of entry.cellElsByColId) {
        this.applyFindToCell(cell, entry.rowId, colId, !full);
      }
    }
  }

  /**
   * One cell: the match classes (for any cell content, custom renderers included), and the
   * matched text through the CSS Custom Highlight API where the browser has it.
   * `keepCurrent`: leave the cell's ranges alone when they were made for this find state
   * and still point into its content.
   */
  private applyFindToCell(
    cell: HTMLElement,
    rowId: string,
    colId: string,
    keepCurrent = false,
  ): void {
    const state = this.findState;
    const count = state?.counts.get(`${rowId}\u0001${colId}`) ?? 0;
    const isActive = Boolean(
      state?.active && state.active.rowId === rowId && state.active.colId === colId,
    );
    cell.classList.toggle('st-find-match', count > 0);
    cell.classList.toggle('st-find-active', count > 0 && isActive);
    if (keepCurrent && count > 0 && state && this.hasCurrentFindRanges(cell, state)) return;
    this.removeFindRanges(cell);
    if (!state || count === 0) return;
    const highlights = findHighlights();
    if (!highlights) return;
    const ranges: Range[] = [];
    // The value's text only: what the grid counted (labels, subtitles and badges are not)
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return (node as Element).matches(FIND_SKIP_SELECTOR)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? '';
      for (const [start, end] of findTextRanges(text, state.query)) {
        const range = document.createRange();
        range.setStart(n, start);
        range.setEnd(n, end);
        ranges.push(range);
      }
    }
    const active = isActive ? (ranges[state.active!.occurrence] ?? null) : null;
    for (const range of ranges) {
      if (range === active) highlights.active.add(range);
      else highlights.match.add(range);
    }
    this.findRanges.set(cell, { ranges, active, state });
  }

  /**
   * Whether the cell's ranges were made for `state` and all still lie in its content (a
   * refilled cell has new text nodes). A cell with no ranges is looked at again: custom
   * renderers may draw their text after the first pass.
   */
  private hasCurrentFindRanges(cell: HTMLElement, state: FindRenderState): boolean {
    const own = this.findRanges.get(cell);
    if (!own || own.state !== state || own.ranges.length === 0) return false;
    return own.ranges.every(
      (r) => !r.collapsed && r.startContainer.isConnected && cell.contains(r.startContainer),
    );
  }

  private removeFindRanges(cell: HTMLElement): void {
    const own = this.findRanges.get(cell);
    if (!own) return;
    const highlights = findHighlights();
    for (const range of own.ranges) {
      highlights?.match.delete(range);
      highlights?.active.delete(range);
    }
    this.findRanges.delete(cell);
  }

  private clearFindRanges(): void {
    for (const cell of [...this.findRanges.keys()]) this.removeFindRanges(cell);
  }

  /** Scrolls the unpinned columns so a cell's column is in view (the row is already). */
  scrollCellIntoView(rowId: string, colId: string): void {
    const zones = this.callbacks.getColumnsByZone();
    const index = zones.center.findIndex((c) => c.colId === colId);
    if (index !== -1) this.scrollColumnIntoView(zones.left.length + index);
    // Rendering after the scroll may be asynchronous: highlight the cell once it is there
    const cell = this.findBodyCell(rowId, colId);
    if (cell) {
      this.applyFindToCell(cell, rowId, colId);
      // The grid may reach below the window: bring the cell on screen, as a browser's find does
      cell.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** The toolbar find box (`find`): text, match count, previous and next. */
  private createFindBox(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'st-find-box';
    box.setAttribute('role', 'search');
    box.hidden = true;
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'st-find-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', this.t('findLabel'));
    const count = document.createElement('span');
    count.className = 'st-find-count';
    count.setAttribute('aria-live', 'polite');
    const button = (cls: string, label: string, icon: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `st-find-btn ${cls}`;
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.textContent = icon;
      btn.addEventListener('click', onClick);
      return btn;
    };
    const flush = () => {
      if (this.findDebounceTimer) clearTimeout(this.findDebounceTimer);
      this.findDebounceTimer = null;
      if (input.value !== this.callbacks.getFindSearchValue()) {
        this.callbacks.onFindInput(input.value);
      }
    };
    const prev = button('st-find-prev', this.t('findPrevious'), '‹', () => {
      flush();
      this.callbacks.onFindPrevious();
    });
    const next = button('st-find-next', this.t('findNext'), '›', () => {
      flush();
      this.callbacks.onFindNext();
    });
    input.addEventListener('input', () => {
      if (this.findDebounceTimer) clearTimeout(this.findDebounceTimer);
      this.findDebounceTimer = setTimeout(flush, 150);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        flush();
        if (e.shiftKey) this.callbacks.onFindPrevious();
        else this.callbacks.onFindNext();
      } else if (e.key === 'Escape' && input.value) {
        e.preventDefault();
        input.value = '';
        flush();
      }
    });
    // Ctrl/Cmd+F inside the grid goes to the find box instead of the browser's own find
    this.rootEl.addEventListener('keydown', (e) => {
      if (box.hidden || e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') {
        return;
      }
      // Not from a grid nested in a detail panel (that grid has its own find box, or none)
      if (!(e.target instanceof Element) || e.target.closest('.st-grid') !== this.rootEl) return;
      e.preventDefault();
      input.focus();
      input.select();
    });
    box.append(input, count, prev, next);
    this.findBoxEl = box;
    this.findInputEl = input;
    this.findCountEl = count;
    this.findPrevBtn = prev;
    this.findNextBtn = next;
    return box;
  }

  /** The toolbar find box: its count and buttons (and its text, unless being typed in). */
  private updateFindBar(): void {
    const input = this.findInputEl;
    if (!input || !this.findCountEl) return;
    const state = this.findState;
    const value = this.callbacks.getFindSearchValue();
    if (document.activeElement !== input && input.value !== value) input.value = value;
    const query = input.value.trim();
    this.findCountEl.textContent = !query
      ? ''
      : !state || state.total === 0
        ? this.t('findNone')
        : state.activeNumber > 0
          ? this.t('findCount', {
              current: state.activeNumber.toLocaleString(),
              total: state.total.toLocaleString(),
            })
          : this.t('findTotal', { total: state.total.toLocaleString() });
    const none = !state || state.total === 0;
    if (this.findPrevBtn) this.findPrevBtn.disabled = none;
    if (this.findNextBtn) this.findNextBtn.disabled = none;
  }

  /** Whether another cell of the row spans over the displayed column at `flatIndex`. */
  private isCellCovered(node: RowNode<TData>, flatIndex: number): boolean {
    if (!this.callbacks.hasColSpanColumns()) return false;
    const zones = this.callbacks.getColumnsByZone();
    const api = this.callbacks.getApi();
    return (
      spanOwnerIndex(node, [zones.left, zones.center, zones.right], flatIndex, api) !== flatIndex
    );
  }

  /** A row's number: its position in the displayed rows, counted over all pages. */
  private rowNumberText(rowIdx: number): string {
    const page = this.callbacks.getPaginationState();
    const offset = page.enabled && page.startRow > 0 ? page.startRow - 1 : 0;
    return String(offset + rowIdx + 1);
  }

  /** A reused row shows the number of its new position. */
  private syncRowNumberCell(entry: PooledRowEntry<TData>): void {
    const cell = entry.cellElsByColId.get(ROW_NUMBER_COL_ID);
    if (!cell) return;
    const text = this.rowNumberText(entry.rowIdx);
    if (cell.textContent !== text) cell.textContent = text;
  }

  private createBodyCell(
    entry: PooledRowEntry<TData>,
    col: ResolvedColDef<TData, unknown>,
    flatColIndex: number,
    flash?: CellFlashDirection,
  ): HTMLDivElement {
    const node = entry.node;
    const rowIndex = entry.rowIdx;
    const api = this.callbacks.getApi();
    const cell = document.createElement('div');
    cell.className = 'st-cell';
    if (flash === 'up') cell.classList.add('st-cell-flash-up');
    else if (flash === 'down') cell.classList.add('st-cell-flash-down');
    else if (flash === 'change') cell.classList.add('st-cell-flash-change');
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-colindex', String(flatColIndex + 1));
    cell.dataset.stRowIndex = String(rowIndex);
    cell.dataset.stColIndex = String(flatColIndex);
    cell.dataset.stColId = col.colId;
    cell.tabIndex = -1;
    cell.style.width = `${col.width}px`;

    if (col.align === 'right') cell.classList.add('st-cell-align-right');
    if (col.align === 'center') cell.classList.add('st-cell-align-center');
    if (col.wrapText) cell.classList.add('st-cell-wrap');
    if (col.pivotRole === 'total') cell.classList.add('st-cell-pivot-total');

    if (col.isSelectionColumn) {
      if (!node.isGroupRow) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'st-checkbox';
        cb.checked = node.selected;
        cb.setAttribute('aria-label', this.t('selectRow', { index: rowIndex + 1 }));
        // Not a tab stop (roving tabindex): Space on the cell selects the row
        cb.tabIndex = -1;
        cb.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onToggleRowSelection(entry.node, e.shiftKey);
        });
        cell.appendChild(cb);
      }
      return cell;
    }

    if (col.isRowNumberColumn) {
      cell.classList.add('st-cell-row-number');
      cell.textContent = this.rowNumberText(rowIndex);
      return cell;
    }

    if (col.isDetailColumn) {
      if (this.callbacks.isRowMaster(node)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-detail-toggle-btn';
        // Not a tab stop (roving tabindex): Enter or Space on the cell toggles it
        btn.tabIndex = -1;
        const expanded = this.callbacks.isRowExpanded(node.id);
        btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        btn.setAttribute(
          'aria-label',
          this.t(expanded ? 'collapseRowDetails' : 'expandRowDetails'),
        );
        btn.replaceChildren(svgIcon(CHEVRON_ICON));
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onToggleRowExpanded(entry.rowId);
        });
        cell.appendChild(btn);
      }
      return cell;
    }

    cell.addEventListener('click', (e) => {
      this.keyboardNav.setPosition({ rowIndex: entry.rowIdx, colIndex: flatColIndex });
      const currentNode = api.getRowNode(entry.rowId) ?? entry.node;
      const val = getRawCellValue(currentNode, col, api);
      this.callbacks.onCellClick(currentNode, col, val, e);
      if (
        cell.classList.contains('st-cell-editable') &&
        !cell.classList.contains('st-cell-editing') &&
        this.callbacks.isSingleClickEdit(col) &&
        !(e.target as HTMLElement | null)?.closest('button, a, input, select, textarea')
      ) {
        this.activateEditableCell(entry.rowId, col.colId, e.target);
      }
    });

    // Editability can change with the row's data (editable callbacks), so the listener is
    // always attached and startEditingCell re-checks it; the class is refreshed on patches
    cell.classList.toggle('st-cell-editable', this.callbacks.isCellEditable(node, col));
    cell.addEventListener('dblclick', (e) => {
      if (!cell.classList.contains('st-cell-editable')) return;
      e.stopPropagation();
      this.activateEditableCell(entry.rowId, col.colId, e.target);
    });

    this.populateBodyCellContent(cell, node, col, `${node.id}\u0001${col.colId}`);
    return cell;
  }

  /** Whether the cell is an editable cell whose editor is the built-in checkbox. */
  private isCheckboxCell(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>): boolean {
    if (!this.callbacks.isCellEditable(node, col)) return false;
    const editor = this.callbacks.resolveCellEditor(node, col);
    return editor.kind === 'builtin' && editor.type === 'checkbox';
  }

  /**
   * Double-click on an editable cell: toggles a checkbox cell (unless the click was on the
   * checkbox itself, which toggles on its own), otherwise starts editing.
   */
  private activateEditableCell(rowId: string, colId: string, target?: EventTarget | null): void {
    const api = this.callbacks.getApi();
    const node = api.getRowNode(rowId);
    const col = this.callbacks.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col) return;
    if (this.isCheckboxCell(node, col)) {
      if (target instanceof HTMLElement && target.closest('.st-cell-checkbox')) return;
      this.toggleCheckboxCell(rowId, colId);
      return;
    }
    this.startEditingCell(rowId, colId);
  }

  /**
   * Toggles a checkbox cell through the normal edit pipeline (validator, valueSetter,
   * onCellValueChanged, undo/redo) and keeps focus on the cell.
   */
  toggleCheckboxCell(rowId: string, colId: string): boolean {
    if (this.editingCell && !this.editingCell.commit()) return false;
    const api = this.callbacks.getApi();
    const node = api.getRowNode(rowId);
    const col = this.callbacks.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col || !this.isCheckboxCell(node, col)) return false;
    const next = !isCheckedValue(getRawCellValue(node, col, api));
    const res = this.callbacks.onCommitCellEdit(rowId, colId, next);
    if (!res.ok) this.announce(this.t('editNotSaved', { error: res.error ?? '' }));
    const cell = this.findBodyCell(rowId, colId);
    if (cell) {
      this.focusGridCell({
        rowIndex: Number(cell.dataset.stRowIndex),
        colIndex: Number(cell.dataset.stColIndex),
      });
      this.keyboardNav.setPosition({
        rowIndex: Number(cell.dataset.stRowIndex),
        colIndex: Number(cell.dataset.stColIndex),
      });
    }
    return res.ok;
  }

  /** Space, Enter and F2 on a checkbox cell toggle it. Returns true when handled. */
  private handleCheckboxCellKeys(event: KeyboardEvent): boolean {
    if (event.key !== ' ' && event.key !== 'Enter' && event.key !== 'F2') return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    if (!cell || cell.classList.contains('st-cell-editing')) return false;
    if (target !== cell && !target?.classList.contains('st-cell-checkbox')) return false;
    const rowIndex = Number(cell.dataset.stRowIndex);
    if (rowIndex < 0) return false;
    const node = this.callbacks.getDisplayedRows()[rowIndex];
    const col = this.callbacks.getDisplayedColumnsFlat()[Number(cell.dataset.stColIndex)];
    if (!node || !col || !this.isCheckboxCell(node, col)) return false;
    event.preventDefault();
    event.stopPropagation();
    this.toggleCheckboxCell(node.id, col.colId);
    return true;
  }

  startEditingCell(rowId: string, colId: string, resume?: SuspendedEdit): boolean {
    if (this.editingCell) {
      if (this.editingCell.rowId === rowId && this.editingCell.colId === colId) return true;
      if (!this.editingCell.commit()) return false;
    }

    const api = this.callbacks.getApi();
    const node = api.getRowNode(rowId);
    const col = this.callbacks.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col || !this.callbacks.isCellEditable(node, col)) return false;

    const cellEl = this.findBodyCell(rowId, colId);
    if (!cellEl) return false;
    // A cell another one spans over is not shown, so it is not edited either
    if (cellEl.classList.contains('st-cell-span-covered')) return false;

    const editor = this.callbacks.resolveCellEditor(node, col);
    const editorParams = editor.params;

    // Checkbox cells have no edit state: they toggle in place. Starting an edit on one
    // (API, Tab from a neighbouring editor) only moves focus to it.
    if (editor.kind === 'builtin' && editor.type === 'checkbox') {
      this.focusGridCell({
        rowIndex: Number(cellEl.dataset.stRowIndex),
        colIndex: Number(cellEl.dataset.stColIndex),
      });
      return true;
    }

    const handleKey = `${rowId}\u0001${colId}`;
    const prevHandle = this.mountedHandleMap.get(handleKey);
    if (prevHandle) {
      this.safeDestroy(prevHandle, 'cell', handleKey);
      this.mountedHandleMap.delete(handleKey);
    }

    const rawVal = getRawCellValue(node, col, api);
    const ariaLabel = editorParams.ariaLabel ?? this.t('editCell', { column: col.headerName });
    const listeners = new AbortController();

    cellEl.classList.add('st-cell-editing');
    cellEl.replaceChildren();

    /** The editor's DOM root inside the cell; refreshing the cell is skipped once it is gone. */
    let root: HTMLElement;
    /** Current editor value; for text editors, the text still to be parsed. */
    let readValue: () => unknown;
    /** Whether the value differs from the cell value when editing started. */
    let isChanged: () => boolean;
    let textEditorType: CellEditorType | undefined;
    let focusEditor: (preventScroll: boolean) => void;
    let destroyEditor: () => void = () => {};
    /** The single built-in control, for its blur and change handling. */
    let control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null = null;
    /** Text that the number editor cannot read as a number (its value is then ''). */
    let hasBadInput: () => boolean = () => false;
    /** Set once the session can commit or cancel; until then a custom editor's stopEditing waits. */
    let ready = false;

    if (editor.kind === 'custom') {
      const wrapper = document.createElement('div');
      wrapper.className = 'st-cell-editor-custom';
      cellEl.appendChild(wrapper);
      root = wrapper;

      // An untouched editor resumes with the fresh value, so it never writes back stale data
      let pending: unknown = resume?.changed ? resume.value : rawVal;
      let instance: VanillaCellEditorInstance | null = null;
      let handle: { destroy(): void } | null = null;

      const params: CellEditorComponentParams<TData, unknown> = {
        value: pending,
        data: node.data,
        node,
        colDef: col,
        api,
        editorParams,
        editorName: editor.name,
        eGridCell: cellEl,
        setValue: (value) => {
          pending = value;
        },
        stopEditing: (cancelEdit = false) => {
          // Called while the editor is still being built (it found it cannot edit, say):
          // end the session once it exists
          if (!ready) {
            queueMicrotask(() => {
              if (cancelEdit) cancel();
              else commit();
            });
            return true;
          }
          if (cancelEdit) {
            cancel();
            return true;
          }
          return commit();
        },
      };

      const mountAdapter = this.callbacks.getMountAdapter();
      try {
        if (editor.viaAdapter && mountAdapter?.mountEditor) {
          handle = mountAdapter.mountEditor(wrapper, editor.component, params);
        } else {
          const result = (
            editor.component as (
              p: CellEditorComponentParams<TData, unknown>,
            ) => HTMLElement | VanillaCellEditorInstance
          )(params);
          instance = result instanceof HTMLElement ? { element: result } : result;
          wrapper.appendChild(instance.element);
        }
      } catch (err) {
        console.error('[stramien] A cell editor threw an error while mounting', err);
      }

      readValue = () => (instance?.getValue ? instance.getValue() : pending);
      isChanged = () => !sameCellValue(readValue(), rawVal);
      destroyEditor = () => {
        const [h, i] = [handle, instance];
        handle = null;
        instance = null;
        const key = `${rowId}\u0001${colId}`;
        if (h) this.safeDestroy(h, 'editor', key);
        if (i?.destroy) this.safeDestroy({ destroy: () => i.destroy?.() }, 'editor', key);
      };
      const focusInside = (preventScroll: boolean) => {
        if (finished) return;
        if (instance?.focus) {
          instance.focus();
          return;
        }
        wrapper
          .querySelector<HTMLElement>(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
          )
          ?.focus({ preventScroll });
      };
      // Framework editors render on a microtask (React, Vue): try again once they have, but
      // only while focus has not moved since editing started (never pull it back from
      // somewhere the user moved it, nor from inside the editor)
      focusEditor = (preventScroll) => {
        const activeAtStart = document.activeElement;
        focusInside(preventScroll);
        const retry = () => {
          if (editorHadFocus) return;
          const active = document.activeElement;
          if (active && active !== activeAtStart && active !== cellEl && active !== document.body)
            return;
          focusInside(preventScroll);
        };
        queueMicrotask(retry);
        setTimeout(retry, 0);
      };

      let editorHadFocus = false;
      wrapper.addEventListener(
        'focusin',
        () => {
          editorHadFocus = true;
        },
        { signal: listeners.signal },
      );

      // Focus moving out of the cell commits, as a blur does for the built-in editors
      cellEl.addEventListener(
        'focusout',
        (event) => {
          const next = (event as FocusEvent).relatedTarget as Node | null;
          if (next && cellEl.contains(next)) return;
          setTimeout(() => {
            if (finished) return;
            const active = document.activeElement;
            if (active && active !== cellEl && cellEl.contains(active)) return;
            commit(undefined, true);
          }, 0);
        },
        { signal: listeners.signal },
      );
    } else {
      const editorType = editor.type;
      if (editorType === 'select') {
        const select = document.createElement('select');
        select.className = 'st-cell-editor-select';
        select.setAttribute('aria-label', ariaLabel);
        const currentStr = rawVal == null ? '' : String(rawVal);
        // Without `values` the column's own values are offered, at most SET_FILTER_LIST_CAP
        let hiddenValues = 0;
        let options: Array<{ value: unknown; label: string }>;
        if (editorParams.values) {
          options = normalizeEditorOptions(editorParams.values);
        } else {
          const capped = capEditorValues(
            this.callbacks.getDistinctValues(col.colId).filter((v) => v !== BLANK_SET_KEY),
            currentStr,
          );
          hiddenValues = capped.hidden;
          options = capped.values.map((v) => ({ value: v, label: v }));
        }
        let selectedIdx = options.findIndex((o) => Object.is(o.value, rawVal));
        if (selectedIdx === -1) {
          selectedIdx = options.findIndex(
            (o) => typeof o.value === 'string' && o.value === currentStr,
          );
        }
        if (selectedIdx === -1) {
          // Includes '' for empty cells, so opening and leaving the editor writes nothing
          options.unshift({ value: currentStr, label: currentStr });
          selectedIdx = 0;
        }
        options.forEach((opt, idx) => {
          const el = document.createElement('option');
          el.value = opt.value == null ? '' : String(opt.value);
          el.textContent = opt.label;
          el.selected = idx === selectedIdx;
          select.appendChild(el);
        });
        if (hiddenValues > 0) {
          // Says the list is cut off; it is last and disabled, so it is never chosen and the
          // option indexes still match `options`
          const note = document.createElement('option');
          note.className = 'st-cell-editor-select-more';
          note.disabled = true;
          note.value = '';
          note.textContent = this.t('cellEditorMoreValues', { count: hiddenValues });
          select.appendChild(note);
        }
        const initialIdx = selectedIdx;
        if (resume?.changed) {
          const resumeIdx = options.findIndex((o) => Object.is(o.value, resume.value));
          if (resumeIdx !== -1) select.selectedIndex = resumeIdx;
        }
        const selected = () => options[select.selectedIndex] ?? options[initialIdx]!;
        readValue = () => selected().value;
        isChanged = () => select.selectedIndex !== initialIdx;
        control = select;
        root = select;
        // Plain string options go through valueParser like typed text; typed options do not
        const updateTextType = () => {
          textEditorType = typeof selected().value === 'string' ? 'select' : undefined;
        };
        updateTextType();
        select.addEventListener('change', updateTextType, { signal: listeners.signal });
      } else if (editorType === 'largeText') {
        // The cell keeps showing its text; the text box opens in a panel over it, as wide as
        // the cell or wider, since a cell is too small (and clipped) for several lines
        const shown = document.createElement('span');
        shown.className = 'st-cell-content';
        shown.textContent = toEditorInputValue(rawVal, 'text');
        const panel = document.createElement('div');
        panel.className = 'st-cell-editor-large';
        const area = document.createElement('textarea');
        area.className = 'st-cell-editor-textarea';
        area.rows = Math.max(2, Math.round(Number(editorParams.rows) || 6));
        if (typeof editorParams.maxLength === 'number' && editorParams.maxLength > 0) {
          area.maxLength = editorParams.maxLength;
        }
        if (editorParams.placeholder) area.placeholder = editorParams.placeholder;
        area.value = toEditorInputValue(rawVal, 'text');
        area.setAttribute('aria-label', ariaLabel);
        const initialText = area.value;
        if (resume?.changed && typeof resume.value === 'string') area.value = resume.value;
        readValue = () => area.value;
        isChanged = () => area.value !== initialText;
        textEditorType = 'text';
        panel.appendChild(area);
        // Enter saves in this multi-line box, so the footer says which key does what
        const footer = document.createElement('div');
        footer.className = 'st-large-editor-footer';
        const hint = document.createElement('span');
        hint.className = 'st-large-editor-hint';
        hint.id = `${this.anchorName.slice(2)}-large-hint`;
        hint.textContent = this.t('largeTextEditorHint');
        footer.appendChild(hint);
        const describedBy = [hint.id];
        if (area.maxLength > 0) {
          const counter = document.createElement('span');
          counter.className = 'st-large-editor-counter';
          counter.id = `${this.anchorName.slice(2)}-large-counter`;
          const max = area.maxLength;
          const updateCounter = () => {
            counter.textContent = this.t('largeTextEditorCounter', {
              count: area.value.length.toLocaleString(),
              max: max.toLocaleString(),
            });
          };
          updateCounter();
          area.addEventListener('input', updateCounter, { signal: listeners.signal });
          footer.appendChild(counter);
          describedBy.push(counter.id);
        }
        area.setAttribute('aria-describedby', describedBy.join(' '));
        panel.appendChild(footer);
        // A click on the footer or the panel's edge keeps the text box focused (a blur saves)
        panel.addEventListener(
          'mousedown',
          (e) => {
            if (e.target !== area) e.preventDefault();
          },
          { signal: listeners.signal },
        );
        this.rootEl.appendChild(panel);
        // Kept inside the grid (and the window): at least 320px wide, right-aligned to the
        // cell when it would cross the grid's right edge, and opening upward near the bottom.
        // Falls back to the window when the grid is too small to hold it.
        const place = () => {
          if (!cellEl.isConnected) return;
          const r = cellEl.getBoundingClientRect();
          const g = this.rootEl.getBoundingClientRect();
          const margin = 8;
          const winLeft = margin;
          const winRight = window.innerWidth - margin;
          const winTop = margin;
          const winBottom = window.innerHeight - margin;
          const gridLeft = Math.max(winLeft, g.left);
          const gridRight = Math.min(winRight, g.right);
          const useGridX = gridRight - gridLeft >= 200;
          const minX = useGridX ? gridLeft : winLeft;
          const maxX = useGridX ? gridRight : winRight;
          const width = Math.min(Math.max(r.width, 320), maxX - minX);
          let left = r.left;
          if (left + width > maxX) left = Math.min(r.right, maxX) - width;
          left = Math.max(minX, Math.min(left, maxX - width));
          panel.style.width = `${Math.round(width)}px`;
          panel.style.left = `${Math.round(left)}px`;
          const height = panel.offsetHeight;
          const gridTop = Math.max(winTop, g.top);
          const gridBottom = Math.min(winBottom, g.bottom);
          const useGridY = gridBottom - gridTop >= height && g.height > 0;
          const minY = useGridY ? gridTop : winTop;
          const maxY = useGridY ? gridBottom : winBottom;
          let top = r.top;
          if (top + height > maxY) top = Math.min(r.bottom, maxY) - height;
          top = Math.max(minY, top);
          panel.style.top = `${Math.round(top)}px`;
        };
        place();
        const onScroll = () => place();
        this.bodyViewportEl.addEventListener('scroll', onScroll, { signal: listeners.signal });
        this.bodyCenterEl.addEventListener('scroll', onScroll, { signal: listeners.signal });
        window.addEventListener('scroll', onScroll, { capture: true, signal: listeners.signal });
        window.addEventListener('resize', onScroll, { signal: listeners.signal });
        // The panel is outside the cell, so its keys are handled here: Enter saves, Shift+Enter
        // is a new line, and no key reaches the grid's own keyboard handling
        panel.addEventListener(
          'keydown',
          (e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
              e.preventDefault();
              commit();
            } else if (e.key === 'Tab') {
              e.preventDefault();
              commit(e.shiftKey ? -1 : 1);
            }
            e.stopPropagation();
          },
          { signal: listeners.signal },
        );
        destroyEditor = () => panel.remove();
        control = area;
        root = shown;
      } else {
        const input = document.createElement('input');
        input.type = editorType === 'number' ? 'number' : editorType === 'date' ? 'date' : 'text';
        input.className = 'st-cell-editor-input';
        input.value = toEditorInputValue(rawVal, editorType);
        if (editorParams.min !== undefined) input.min = String(editorParams.min);
        if (editorParams.max !== undefined) input.max = String(editorParams.max);
        if (editorParams.step !== undefined) input.step = String(editorParams.step);
        if (editorParams.placeholder) input.placeholder = editorParams.placeholder;
        input.setAttribute('aria-label', ariaLabel);
        const initialText = input.value;
        if (resume?.changed && typeof resume.value === 'string') input.value = resume.value;
        readValue = () => input.value;
        // Unchanged input: nothing to write (avoids e.g. '' replacing null)
        isChanged = () => input.value !== initialText;
        // A number input reports '' for text it cannot parse ('-', '1e', '12,5' in Firefox);
        // that is not the user emptying the field, so it must not commit null
        if (input.type === 'number') hasBadInput = () => input.validity.badInput;
        textEditorType = editorType;
        control = input;
        root = input;
      }
      cellEl.appendChild(root);
      const builtIn = control;
      focusEditor = (preventScroll) => {
        builtIn.focus({ preventScroll });
        if (builtIn instanceof HTMLTextAreaElement) {
          builtIn.setSelectionRange(builtIn.value.length, builtIn.value.length);
          return;
        }
        if (
          !resume &&
          builtIn instanceof HTMLInputElement &&
          (builtIn.type === 'text' || builtIn.type === 'number')
        ) {
          builtIn.select();
        }
      };
    }

    let errorEl: HTMLDivElement | null = null;
    const showError = (msg: string) => {
      root.classList.add('st-cell-editor-invalid');
      if (!errorEl) {
        errorEl = document.createElement('div');
        errorEl.className = 'st-cell-editor-error';
        errorEl.setAttribute('role', 'alert');
        cellEl.appendChild(errorEl);
      }
      errorEl.textContent = msg;
    };

    let finished = false;
    let committing = false;

    /** Ends the session: removes listeners and the editor, and re-renders the cell. */
    const finish = (refresh: boolean) => {
      finished = true;
      this.editingCell = null;
      listeners.abort();
      destroyEditor();
      cellEl.classList.remove('st-cell-editing');
      if (refresh) {
        cellEl.replaceChildren();
        const latestNode = api.getRowNode(rowId) ?? node;
        this.populateBodyCellContent(cellEl, latestNode, col, handleKey);
      }
    };

    const focusAfterEdit = () => {
      const target = cellEl.isConnected ? cellEl : this.findBodyCell(rowId, colId);
      if (target) {
        target.tabIndex = 0;
        target.focus({ preventScroll: true });
      }
    };

    const cancel = () => {
      if (finished) return;
      finish(true);
      cellEl.tabIndex = 0;
      cellEl.focus({ preventScroll: true });
    };

    const suspend = (): SuspendedEdit | null => {
      if (finished) return null;
      const snapshot: SuspendedEdit = {
        rowId,
        colId,
        value: readValue(),
        textEditorType,
        // Unreadable number text cannot be carried over; resume with the cell value instead
        changed: isChanged() && !hasBadInput(),
        focused: cellEl.contains(document.activeElement) && document.activeElement !== cellEl,
      };
      finished = true;
      this.editingCell = null;
      listeners.abort();
      destroyEditor();
      // A commit in flight re-renders the body itself; nothing to restore afterwards
      if (committing) return null;
      return snapshot;
    };

    const commit = (moveNext?: 1 | -1, fromBlur = false): boolean => {
      if (finished) return true;
      if (hasBadInput()) {
        showError(this.t('editorInvalidNumber'));
        focusEditor(true);
        return false;
      }
      if (isChanged()) {
        committing = true;
        let res: ReturnType<RendererCallbacks<TData>['onCommitCellEdit']>;
        try {
          res = this.callbacks.onCommitCellEdit(rowId, colId, readValue(), textEditorType);
        } finally {
          committing = false;
        }
        if (!res.ok) {
          if (finished) return false;
          showError(res.error);
          focusEditor(true);
          return false;
        }
      }
      // Refresh this cell's DOM if the commit did not already re-render it
      finish(cellEl.isConnected && cellEl.contains(root));
      if (moveNext) {
        // No further editable cell (or it could not be shown): keep focus in the grid
        if (!this.moveEditToAdjacentCell(rowId, colId, moveNext)) focusAfterEdit();
      } else if (!fromBlur) {
        // On blur, focus already moved somewhere the user chose; do not pull it back
        focusAfterEdit();
      }
      return true;
    };

    // Keys are handled on the cell, so custom editors can keep a key (e.g. Enter to add a
    // tag) by stopping its propagation
    cellEl.addEventListener(
      'keydown',
      (event: Event) => {
        const e = event as KeyboardEvent;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          commit(e.shiftKey ? -1 : 1);
        }
      },
      { signal: listeners.signal },
    );

    if (control) {
      control.addEventListener(
        'blur',
        () => {
          if (!finished) commit(undefined, true);
        },
        { signal: listeners.signal },
      );
      if (control instanceof HTMLSelectElement) {
        // A pick from the opened list commits at once. Arrow keys and type-ahead on a closed
        // select also fire 'change' (Windows, Linux, Firefox), so a keyboard user browsing
        // the options commits with Enter, Tab or by leaving the cell instead.
        let pointerPick = false;
        control.addEventListener(
          'pointerdown',
          () => {
            pointerPick = true;
          },
          { signal: listeners.signal },
        );
        control.addEventListener(
          'change',
          () => {
            if (pointerPick) commit();
          },
          { signal: listeners.signal },
        );
      }
    }

    ready = true;
    this.editingCell = { rowId, colId, cancel, commit: () => commit(), suspend };
    if (resume && !resume.focused) return true;
    focusEditor(Boolean(resume));
    return true;
  }

  stopEditing(cancel = false): void {
    if (!this.editingCell) return;
    if (cancel) this.editingCell.cancel();
    else this.editingCell.commit();
  }

  /** Starts editing the next/previous editable cell. Returns false if there is none. */
  private moveEditToAdjacentCell(rowId: string, colId: string, dir: 1 | -1): boolean {
    const rows = this.callbacks.getDisplayedRows();
    const cols = this.callbacks.getDisplayedColumnsFlat();
    const rowIdx = rows.findIndex((r) => r.id === rowId);
    const colIdx = cols.findIndex((c) => c.colId === colId);
    if (rowIdx === -1 || colIdx === -1) return false;

    let r = rowIdx;
    let c = colIdx + dir;
    while (r >= 0 && r < rows.length) {
      while (c >= 0 && c < cols.length) {
        const candidateRow = rows[r]!;
        const candidateCol = cols[c]!;
        if (
          this.callbacks.isCellEditable(candidateRow, candidateCol) &&
          !this.isCellCovered(candidateRow, c)
        ) {
          // The next row may be outside the virtual window; render it first
          this.ensureRowRendered(r);
          return this.startEditingCell(candidateRow.id, candidateCol.colId);
        }
        c += dir;
      }
      r += dir;
      c = dir > 0 ? 0 : cols.length - 1;
    }
    return false;
  }

  /**
   * Whether `el` belongs to this grid itself. The content of its detail panels is the app's
   * own, and may be a whole grid of its own (master-detail with a nested grid) whose cells
   * carry the same data attributes and often the same column ids. Event handlers and DOM
   * lookups that start from `rootEl` must skip what this returns false for.
   */
  private ownsCell(el: Element): boolean {
    return el.closest('.st-grid, .st-detail-row') === this.rootEl;
  }

  /** The first element under `scope` matching `selector` that this grid owns (see ownsCell). */
  private ownQuery<E extends Element = HTMLElement>(scope: ParentNode, selector: string): E | null {
    const first = scope.querySelector<E>(selector);
    if (!first || this.ownsCell(first)) return first;
    for (const el of scope.querySelectorAll<E>(selector)) {
      if (this.ownsCell(el)) return el;
    }
    return null;
  }

  /** This grid's own cell at a focus position (row -1 is the header), or `null`. */
  private ownCellAt(rowIndex: number, colIndex: number): HTMLElement | null {
    return this.ownQuery(
      this.surfaceEl,
      `[data-st-row-index="${rowIndex}"][data-st-col-index="${colIndex}"]`,
    );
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
    for (const entry of this.rowPool.values()) yield* entry.cellElsByColId.values();
  }

  /**
   * Moves the `st-cell-active` mark to the body cell holding `focused` (the cell itself, or a
   * checkbox or editor inside it), or removes it when focus is elsewhere: in a header, a menu,
   * a nested grid or outside the grid.
   */
  private syncActiveCell(focused: EventTarget | null): void {
    let cell: HTMLElement | null = null;
    if (focused instanceof Element && this.bodyCellPosition(focused)) {
      cell = focused.closest<HTMLElement>('.st-cell[data-st-row-index][data-st-col-index]');
    }
    if (cell === this.activeCellEl && (!cell || cell.classList.contains('st-cell-active'))) return;
    if (this.activeCellEl !== cell) this.activeCellEl?.classList.remove('st-cell-active');
    cell?.classList.add('st-cell-active');
    this.activeCellEl = cell;
  }

  /** Body cell position of an event target, or `null` outside this grid's own body cells. */
  private bodyCellPosition(target: EventTarget | null): GridFocusPosition | null {
    if (!(target instanceof Element)) return null;
    const el = target.closest<HTMLElement>('.st-cell[data-st-row-index][data-st-col-index]');
    if (!el || !this.bodyViewportEl.contains(el) || !this.ownsCell(el)) return null;
    const rowIndex = Number(el.dataset.stRowIndex);
    const colIndex = Number(el.dataset.stColIndex);
    return rowIndex >= 0 && Number.isFinite(colIndex) ? { rowIndex, colIndex } : null;
  }

  /** Mouse selection of cell blocks (drag, Shift+click) and paste (`cellSelection`). */
  private attachCellRangeListeners(): void {
    this.bodyViewportEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.isCellSelectionOn()) return;
      const target = e.target as HTMLElement;
      if (target.closest('button, a, input, select, textarea, .st-cell-editing')) return;
      const pos = this.bodyCellPosition(target);
      if (!pos) return;
      const bounds = this.callbacks.getCellRangeBounds();
      const rowSpan = this.rowNumberRangeColumns(target);
      if (rowSpan) {
        // A row number: the whole row, from the last column to the first data column (the
        // focus end, so the grid does not scroll sideways); Shift or a drag adds rows
        e.preventDefault();
        const focus = { rowIndex: pos.rowIndex, colIndex: rowSpan.first };
        const anchor =
          e.shiftKey && bounds
            ? { rowIndex: bounds.anchor.rowIndex, colIndex: rowSpan.last }
            : { rowIndex: pos.rowIndex, colIndex: rowSpan.last };
        this.callbacks.onSetCellRange(anchor, focus);
        if (e.shiftKey) {
          this.suppressNextRowClick();
          return;
        }
        this.rangeDrag = { anchor, moved: false, wholeRows: true };
        return;
      }
      if (e.shiftKey && bounds) {
        // Extend from the fixed corner; no text selection, no row range selection
        e.preventDefault();
        this.callbacks.onSetCellRange(bounds.anchor, pos);
        this.suppressNextRowClick();
        return;
      }
      this.rangeDrag = { anchor: pos, moved: false };
      this.callbacks.onSetCellRange(pos, pos);
    });
    this.bodyViewportEl.addEventListener('mouseover', (e) => {
      const drag = this.rangeDrag;
      if (!drag) return;
      let pos = this.bodyCellPosition(e.target);
      if (!pos) return;
      if (drag.wholeRows) {
        const first = this.rowNumberRangeColumns(null)?.first ?? pos.colIndex;
        pos = { rowIndex: pos.rowIndex, colIndex: first };
        if (!drag.moved && pos.rowIndex === drag.anchor.rowIndex) return;
      }
      if (
        !drag.moved &&
        (pos.rowIndex !== drag.anchor.rowIndex || pos.colIndex !== drag.anchor.colIndex)
      ) {
        drag.moved = true;
        this.rootEl.classList.add('st-range-dragging');
        window.getSelection?.()?.removeAllRanges();
      }
      this.callbacks.onSetCellRange(drag.anchor, pos);
    });
    document.addEventListener(
      'mouseup',
      () => {
        const drag = this.rangeDrag;
        if (!drag) return;
        this.rangeDrag = null;
        this.rootEl.classList.remove('st-range-dragging');
        // The click that follows a drag across cells must not select or expand the row
        if (drag.moved) this.suppressNextRowClick();
      },
      { signal: this.lifetime.signal },
    );
    this.bodyViewportEl.addEventListener(
      'click',
      (e) => {
        if (!this.suppressRowClick) return;
        this.suppressRowClick = false;
        e.stopPropagation();
      },
      true,
    );
    this.rootEl.addEventListener('paste', (e) => {
      if (!this.isCellSelectionOn()) return;
      const target = e.target as HTMLElement;
      // Not a paste into a detail panel (or a grid nested in one)
      if (!this.bodyViewportEl.contains(target) || !this.ownsCell(target)) return;
      if (target.closest('input, textarea, select, [contenteditable="true"], .st-cell-editing')) {
        return;
      }
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (!text) return;
      e.preventDefault();
      this.callbacks.onPasteCells(text, this.bodyCellPosition(target));
    });
  }

  /**
   * For a mousedown on a row number (or `null` to just ask): the first data column and the
   * last column of a whole-row selection, or `null` when row numbers don't select cells.
   */
  private rowNumberRangeColumns(
    target: HTMLElement | null,
  ): { first: number; last: number } | null {
    if (target && !target.closest('.st-cell-row-number')) return null;
    if (!this.callbacks.isRowNumberCellSelection()) return null;
    const cols = this.callbacks.getDisplayedColumnsFlat();
    const first = cols.findIndex((c) => !isUtilityColumn(c));
    if (first === -1) return null;
    return { first, last: cols.length - 1 };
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
    const b = this.callbacks.getCellRangeBounds();
    this.syncFillHandle(b);
    const multi = b && (b.bottom > b.top || b.right > b.left) ? b : null;
    this.scheduleRangeSummary();
    if (!multi && !this.rootEl.classList.contains('st-has-cell-range')) return;
    this.rootEl.classList.toggle('st-has-cell-range', multi !== null);
    for (const entry of this.rowPool.values()) {
      for (const cell of entry.cellElsByColId.values()) {
        const r = Number(cell.dataset.stRowIndex);
        const c = Number(cell.dataset.stColIndex);
        const inside =
          multi !== null &&
          r >= multi.top &&
          r <= multi.bottom &&
          c >= multi.left &&
          c <= multi.right;
        cell.classList.toggle('st-cell-range', inside);
        cell.classList.toggle('st-range-top', inside && r === multi!.top);
        cell.classList.toggle('st-range-bottom', inside && r === multi!.bottom);
        cell.classList.toggle('st-range-left', inside && c === multi!.left);
        cell.classList.toggle('st-range-right', inside && c === multi!.right);
        if (inside) cell.setAttribute('aria-selected', 'true');
        else cell.removeAttribute('aria-selected');
      }
    }
  }

  // ---------------------------------------------------------------- Fill handle

  private fillHandleEl: HTMLElement | null = null;
  private fillHandleCell: HTMLElement | null = null;
  private fillDrag: {
    source: CellBounds;
    target: CellBounds;
    alt: boolean;
    direction: 'x' | 'y' | 'xy';
    cleanup: () => void;
  } | null = null;

  /** Puts the fill handle on the bottom-right cell of the selection, when it is rendered. */
  private syncFillHandle(b: CellBounds | null): void {
    if (this.fillDrag) return;
    const direction = this.isCellSelectionOn() ? this.callbacks.getFillHandleDirection() : null;
    const cell =
      direction && b
        ? this.ownQuery(
            this.bodyViewportEl,
            `.st-cell[data-st-row-index="${b.bottom}"][data-st-col-index="${b.right}"]:not(.st-cell-span-covered)`,
          )
        : null;
    if (this.fillHandleCell && this.fillHandleCell !== cell) {
      this.fillHandleCell.classList.remove('st-fill-handle-cell');
    }
    this.fillHandleCell = cell;
    if (!cell) {
      this.fillHandleEl?.remove();
      return;
    }
    const handle = this.fillHandleEl ?? this.createFillHandle();
    cell.classList.add('st-fill-handle-cell');
    if (handle.parentElement !== cell) cell.appendChild(handle);
  }

  private createFillHandle(): HTMLElement {
    const handle = document.createElement('div');
    handle.className = 'st-fill-handle';
    handle.setAttribute('aria-hidden', 'true');
    handle.title = this.t('fillHandle');
    // Not the cell's own mousedown (a new selection, a row drag, a row click)
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    handle.addEventListener('click', (e) => e.stopPropagation());
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const b = this.callbacks.getCellRangeBounds();
      const direction = this.callbacks.getFillHandleDirection();
      if (!b || !direction) return;
      e.preventDefault();
      e.stopPropagation();
      const source = { top: b.top, bottom: b.bottom, left: b.left, right: b.right };
      const move = (ev: PointerEvent) => {
        const drag = this.fillDrag;
        if (!drag) return;
        const hit =
          typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(ev.clientX, ev.clientY)
            : (ev.target as Element | null);
        const pos = this.bodyCellPosition(hit);
        drag.alt = ev.altKey;
        if (!pos) return;
        drag.target = fillTarget(drag.source, pos, drag.direction);
        this.syncFillPreview();
      };
      const up = (ev: PointerEvent) => {
        const drag = this.fillDrag;
        if (!drag) return;
        drag.alt = drag.alt || ev.altKey;
        this.endFillDrag();
        const t = drag.target;
        const s = drag.source;
        if (t.top !== s.top || t.bottom !== s.bottom || t.left !== s.left || t.right !== s.right) {
          this.callbacks.onFillRange(s, t, drag.alt);
        }
        this.suppressNextRowClick();
      };
      const cancel = () => this.endFillDrag();
      const signal = this.lifetime.signal;
      document.addEventListener('pointermove', move, { signal });
      document.addEventListener('pointerup', up, { signal });
      document.addEventListener('pointercancel', cancel, { signal });
      this.fillDrag = {
        source,
        target: source,
        alt: e.altKey,
        direction,
        cleanup: () => {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', up);
          document.removeEventListener('pointercancel', cancel);
        },
      };
      this.rootEl.classList.add('st-fill-dragging');
      window.getSelection?.()?.removeAllRanges();
    });
    this.fillHandleEl = handle;
    return handle;
  }

  private endFillDrag(): void {
    const drag = this.fillDrag;
    if (!drag) return;
    drag.cleanup();
    this.fillDrag = null;
    this.rootEl.classList.remove('st-fill-dragging');
    for (const cell of this.rootEl.querySelectorAll('.st-fill-preview, .st-fill-clear')) {
      cell.classList.remove('st-fill-preview', 'st-fill-clear');
    }
    this.syncFillHandle(this.callbacks.getCellRangeBounds());
  }

  /** While dragging the fill handle: the cells it will fill, or clear. */
  private syncFillPreview(): void {
    const drag = this.fillDrag;
    if (!drag) return;
    const { source: s, target: t } = drag;
    for (const entry of this.rowPool.values()) {
      for (const cell of entry.cellElsByColId.values()) {
        const r = Number(cell.dataset.stRowIndex);
        const c = Number(cell.dataset.stColIndex);
        const inS = r >= s.top && r <= s.bottom && c >= s.left && c <= s.right;
        const inT = r >= t.top && r <= t.bottom && c >= t.left && c <= t.right;
        cell.classList.toggle('st-fill-preview', inT && !inS);
        cell.classList.toggle('st-fill-clear', inS && !inT);
      }
    }
  }

  /** Updates the selection summary bar once per frame (a drag changes the range often). */
  private scheduleRangeSummary(): void {
    if (this.rangeSummaryRafId !== null) return;
    if (typeof requestAnimationFrame === 'undefined') {
      this.renderRangeSummary();
      return;
    }
    this.rangeSummaryRafId = requestAnimationFrame(() => {
      this.rangeSummaryRafId = null;
      this.renderRangeSummary();
    });
  }

  /**
   * `cellSelectionSummary`: Sum · Avg · Min · Max · Count of the selected cells, in the status
   * strip below the rows (it used to float over the last rows and hide their cells).
   */
  private renderRangeSummary(): void {
    if (this.destroyed) return;
    const summary = this.statusStripEl.hidden ? null : this.callbacks.getCellRangeSummary();
    if (!summary || summary.count === 0) {
      if (this.rangeSummaryEl) this.rangeSummaryEl.hidden = true;
      return;
    }
    if (!this.rangeSummaryEl) {
      this.rangeSummaryEl = document.createElement('div');
      this.rangeSummaryEl.className = 'st-range-summary';
      this.statusStripEl.appendChild(this.rangeSummaryEl);
    }
    const el = this.rangeSummaryEl;
    el.replaceChildren();
    const add = (label: string, value: string) => {
      const part = document.createElement('span');
      part.className = 'st-range-summary-item';
      const l = document.createElement('span');
      l.className = 'st-range-summary-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'st-range-summary-value';
      v.textContent = value;
      part.append(l, v);
      el.appendChild(part);
    };
    const f = summary.formatted;
    if (summary.numberCount > 0) {
      add(this.t('selectionSum'), f.sum ?? '');
      add(this.t('selectionAvg'), f.avg ?? '');
      add(this.t('selectionMin'), f.min ?? '');
      add(this.t('selectionMax'), f.max ?? '');
    }
    add(this.t('selectionCount'), String(summary.count));
    el.hidden = false;
  }

  /** Which center columns to render for a horizontal scroll offset (see `ColumnWindow`). */
  private computeColumnWindow(
    cols: ResolvedColDef<TData, unknown>[],
    scrollLeft: number,
  ): ColumnWindow {
    const all: ColumnWindow = { start: 0, end: cols.length, padLeft: 0, active: false };
    const cfg = this.callbacks.getVirtualizationConfig();
    if (!cfg.enabled || !cfg.columns || this.columnWindowSuspended > 0 || this.cardMode) return all;
    if (cols.length < MIN_COLUMNS_TO_WINDOW || this.callbacks.hasAutoHeightColumns()) return all;
    // A spanning cell may start left of the window: render every column
    if (this.callbacks.hasColSpanColumns()) return all;
    const viewport = this.bodyCenterEl.clientWidth;
    if (viewport <= 0) return all;

    const buffer = Math.max(COLUMN_OVERSCAN_PX, viewport / 2);
    const from = scrollLeft - buffer;
    const to = scrollLeft + viewport + buffer;
    let start = -1;
    let end = cols.length;
    let x = 0;
    for (let i = 0; i < cols.length; i++) {
      const w = cols[i]!.width;
      if (start === -1 && x + w > from) start = i;
      if (x >= to) {
        end = i;
        break;
      }
      x += w;
    }
    if (start === -1) start = Math.max(0, cols.length - 1);
    end = Math.max(end, start + 1);

    // Keep the cell being edited and the focused cell rendered
    for (const colId of this.columnsToKeepRendered()) {
      const idx = cols.findIndex((c) => c.colId === colId);
      if (idx === -1) continue;
      start = Math.min(start, idx);
      end = Math.max(end, idx + 1);
    }

    let padLeft = 0;
    for (let i = 0; i < start; i++) padLeft += cols[i]!.width;
    return { start, end, padLeft, active: start > 0 || end < cols.length };
  }

  private columnsToKeepRendered(): string[] {
    const ids: string[] = [];
    if (this.editingCell) ids.push(this.editingCell.colId);
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.bodyViewportEl.contains(active)) {
      const colId = active.closest<HTMLElement>('[data-st-col-id]')?.dataset.stColId;
      if (colId) ids.push(colId);
    }
    return ids;
  }

  /** Re-windows the rendered rows' center cells after a horizontal scroll or width change. */
  private updateColumnWindow(scrollLeft = this.bodyCenterEl.scrollLeft): void {
    if (this.rowPool.size === 0) return;
    const zones = this.callbacks.getColumnsByZone();
    const next = this.computeColumnWindow(zones.center, scrollLeft);
    const cur = this.colWindow;
    if (next.start === cur.start && next.end === cur.end && next.padLeft === cur.padLeft) return;
    this.colWindow = next;
    for (const entry of this.rowPool.values()) {
      this.syncCenterCells(entry, zones.center, zones.left.length);
    }
    this.syncCellRange();
    this.syncActiveCell(document.activeElement);
    if (this.findState) this.syncFindHighlights();
  }

  /** Makes a pooled row render the cells of the current column window. */
  private syncCenterCells(
    entry: PooledRowEntry<TData>,
    centerCols: ResolvedColDef<TData, unknown>[],
    centerOffset: number,
  ): void {
    const rowEl = entry.centerEl;
    if (!rowEl) return;
    const { start, end, padLeft } = this.colWindow;
    const pad = padLeft > 0 ? `${padLeft}px` : '';
    if (rowEl.style.paddingInlineStart !== pad) rowEl.style.paddingInlineStart = pad;
    if (entry.centerColStart === start && entry.centerColEnd === end) return;

    const desired = centerCols.slice(start, end);
    const desiredIds = new Set(desired.map((c) => c.colId));
    for (const col of centerCols) {
      if (desiredIds.has(col.colId)) continue;
      const cell = entry.cellElsByColId.get(col.colId);
      if (!cell) continue;
      const key = `${entry.rowId}\u0001${col.colId}`;
      const handle = this.mountedHandleMap.get(key);
      if (handle) {
        this.safeDestroy(handle, 'cell', key);
        this.mountedHandleMap.delete(key);
      }
      const keyIdx = entry.cellHandleKeys.indexOf(key);
      if (keyIdx !== -1) entry.cellHandleKeys.splice(keyIdx, 1);
      entry.cellElsByColId.delete(col.colId);
      // Removed up front: the cells that stay are then already in order and are never
      // moved below (moving the focused cell's node would blur it)
      cell.remove();
    }
    const cells = desired.map((col, i) => {
      const existing = entry.cellElsByColId.get(col.colId);
      if (existing) return existing;
      const cell = this.createBodyCell(entry, col, centerOffset + start + i);
      entry.cellElsByColId.set(col.colId, cell);
      const key = `${entry.rowId}\u0001${col.colId}`;
      if (this.mountedHandleMap.has(key) && !entry.cellHandleKeys.includes(key)) {
        entry.cellHandleKeys.push(key);
      }
      return cell;
    });
    this.reconcileZoneChildren(rowEl, cells);
    // When the left zone's row is the one exposed as the row, it owns the center cells:
    // give the new cells ids and drop the removed ones from its aria-owns
    if (entry.linkedRows[0] !== rowEl) this.linkZoneRowsForAria(entry.linkedRows);
    entry.centerColStart = start;
    entry.centerColEnd = end;
    if (desiredIds.has(this.callbacks.getTreeColumnId() ?? '')) this.syncTreeRowState(entry);
  }

  private isColumnRendered(colId: string): boolean {
    const zones = this.callbacks.getColumnsByZone();
    const idx = zones.center.findIndex((c) => c.colId === colId);
    return idx === -1 || (idx >= this.colWindow.start && idx < this.colWindow.end);
  }

  /** Runs `fn` with every center column rendered (used to measure columns). */
  withAllColumnsRendered<T>(fn: () => T): T {
    this.columnWindowSuspended++;
    try {
      if (this.columnWindowSuspended === 1) this.updateColumnWindow();
      return fn();
    } finally {
      this.columnWindowSuspended--;
      if (this.columnWindowSuspended === 0) this.updateColumnWindow();
    }
  }

  /**
   * Scrolls the unpinned columns so the column at the flat displayed `colIndex` is fully in
   * the center zone, clear of the pinned zones on both sides (a column wider than the zone
   * shows its start), and renders it if the column window had left it out. The header,
   * floating filter and group rows follow. No-op for a pinned column, in card layout and
   * before the grid has a layout.
   */
  private scrollColumnIntoView(colIndex: number): void {
    if (this.cardMode) return;
    const zones = this.callbacks.getColumnsByZone();
    const ci = colIndex - zones.left.length;
    if (ci < 0 || ci >= zones.center.length) return;
    const view = this.bodyCenterEl.clientWidth;
    if (view <= 0) return;
    let x = 0;
    for (let i = 0; i < ci; i++) x += zones.center[i]!.width;
    const w = zones.center[ci]!.width;
    const current = this.bodyCenterEl.scrollLeft;
    let next = current;
    if (x < current || w >= view) next = x;
    else if (x + w > current + view) next = x + w - view;
    if (Math.abs(next - current) < 0.5) return;
    this.setScrollPosition({ left: next });
    // A programmatic scroll: its scroll event is not the user taking over
    this.lastSyncedBodyScrollLeft = this.bodyCenterEl.scrollLeft;
  }

  /**
   * Scrolls a virtualized body so the displayed row at `rowIndex` is rendered, and renders
   * it synchronously. No-op when the row is already rendered.
   */
  private ensureRowRendered(rowIndex: number): void {
    const range = this.renderedVirtualRange;
    if (!range.virtualized || (rowIndex >= range.start && rowIndex < range.end)) return;
    const viewportHeight = this.getBodyViewportHeight();
    const rowTop = this.heightIndex.getRowOffset(rowIndex);
    const rowSlotHeight = this.heightIndex.getRowHeight(rowIndex) || this.rowHeightPx;
    const current = this.getBodyScrollTop();
    const nextTop =
      rowTop < current ? rowTop : Math.max(0, rowTop + rowSlotHeight - viewportHeight);
    if (this.pageScroll) {
      this.scrollPageBy(nextTop - current);
    } else {
      this.setBodyScrollTop(nextTop);
    }
    this.renderBodyAt(nextTop, 'scroll');
  }

  /** `cellSelection`, except in cards (blocks of cells don't map onto cards). */
  private isCellSelectionOn(): boolean {
    return this.callbacks.isCellSelectionEnabled() && !this.cardMode;
  }

  /** Scrolls the body back to the first row (not the page in page-scroll mode). */
  resetBodyScroll(): void {
    this.setBodyScrollTop(0);
  }

  /** Renders the body for an explicit scroll offset (the DOM may not report it yet). */
  private renderBodyAt(scrollTop: number, mode: RenderBodyMode = 'scroll'): void {
    this.pendingScrollTop = scrollTop;
    try {
      this.renderBody(undefined, mode);
    } finally {
      this.pendingScrollTop = null;
    }
  }

  private populateBodyCellContent(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
    existingHandle?: MountedComponentHandle,
  ): void {
    this.fillBodyCell(cell, node, col, handleKey, existingHandle);
    if (this.findState) this.applyFindToCell(cell, node.id, col.colId);
    // New content replaced the fill handle
    if (cell === this.fillHandleCell && this.fillHandleEl) cell.appendChild(this.fillHandleEl);
  }

  private fillBodyCell(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
    existingHandle?: MountedComponentHandle,
  ): void {
    const api = this.callbacks.getApi();
    const rawValue = getRawCellValue(node, col, api);
    const isTreeCell =
      this.callbacks.isTreeDataEnabled() && col.colId === this.callbacks.getTreeColumnId();
    // A row grouping group row shows its group key in the hierarchy cell. The column's own
    // formatter (say, a currency) is not called with the key of another column.
    const groupKeyCell = isTreeCell && node.isGroupRow && this.callbacks.isRowGroupingActive();
    const formattedValue = groupKeyCell
      ? this.callbacks.getGroupKeyLabel(node)
      : getFormattedCellValue(node, col, rawValue, api);

    // Re-populated cells (live patches, finished edits) must drop classes from the old value
    const previousClasses = this.appliedCellClasses.get(cell);
    if (previousClasses) cell.classList.remove(...previousClasses);
    if (col.cellClass) {
      const resolvedClasses =
        typeof col.cellClass === 'function'
          ? col.cellClass({
              value: rawValue,
              formattedValue,
              data: node.data,
              node,
              colDef: col,
              api,
            })
          : col.cellClass;
      const list = (
        Array.isArray(resolvedClasses) ? resolvedClasses : (resolvedClasses ?? '').split(' ')
      )
        .map((cls) => cls.trim())
        .filter(Boolean);
      cell.classList.add(...list);
      this.appliedCellClasses.set(cell, list);
    } else if (previousClasses) {
      this.appliedCellClasses.delete(cell);
    }

    // ColDef.cellTone: the value's color (a dot marker with cellToneStyle 'dot')
    const tone =
      typeof col.cellTone === 'function'
        ? col.cellTone({
            value: rawValue,
            formattedValue,
            data: node.data,
            node,
            colDef: col,
            api,
          })
        : col.cellTone;
    if (tone) {
      cell.dataset.stTone = tone;
      if (col.cellToneStyle === 'dot') cell.dataset.stToneStyle = 'dot';
      else delete cell.dataset.stToneStyle;
    } else if (cell.dataset.stTone !== undefined) {
      delete cell.dataset.stTone;
      delete cell.dataset.stToneStyle;
    }

    cell.classList.toggle('st-tree-cell', isTreeCell);

    // cardLayout: which cell is the title, which are left out, and a real label per field
    if (this.cardMode) {
      const role = this.cardRole(col);
      cell.classList.toggle('st-card-title', role === 'title');
      cell.classList.toggle('st-card-image', role === 'image');
      cell.classList.toggle('st-card-actions', role === 'actions');
      cell.classList.toggle('st-card-two-line', role !== 'system' && this.isTwoLineCardCell(col));
      cell.classList.toggle('st-card-hidden', role === 'hidden');
      if (role === 'field' && !cell.querySelector(':scope > .st-card-label')) {
        const label = document.createElement('span');
        label.className = 'st-card-label';
        label.textContent = col.headerName;
        cell.prepend(label);
      }
    }

    // ColDef.rowDrag: a grip that drags the row to another place (Alt+Arrow keys too)
    if (col.rowDrag && !node.isGroupRow && !cell.querySelector(':scope > .st-row-drag-handle')) {
      cell.prepend(this.createRowDragHandle(node.id));
    }

    const displayText =
      isTreeCell && node.isGroupRow && !formattedValue ? (node.treeGroupKey ?? '') : formattedValue;

    // ColDef.tooltip: the cell's own hover text, set (or cleared) on every render
    if (col.tooltip) {
      const text =
        typeof col.tooltip === 'function'
          ? col.tooltip({
              value: rawValue,
              formattedValue: displayText,
              data: node.data,
              node,
              colDef: col,
              api,
            })
          : displayText;
      if (text) cell.title = text;
      else cell.removeAttribute('title');
      cell.dataset.stTooltip = '';
    } else if (cell.dataset.stTooltip !== undefined) {
      cell.removeAttribute('title');
      delete cell.dataset.stTooltip;
    }

    let contentTarget: HTMLElement = cell;
    if (isTreeCell) {
      if (existingHandle?.update) {
        const existingContent = cell.querySelector<HTMLElement>(
          ':scope > .st-tree-cell-wrap > .st-tree-content',
        );
        if (existingContent) contentTarget = existingContent;
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'st-tree-cell-wrap';
        const level = node.treeLevel ?? 0;
        const indentPx = this.callbacks.getTreeIndentPx();
        wrap.style.setProperty('--st-tree-level', String(level));
        wrap.style.setProperty('--st-tree-indent', `${indentPx}px`);
        if (level > 0) wrap.classList.add('st-tree-has-guides');

        if (node.hasChildren) {
          const label = this.treeToggleName(node);
          wrap.appendChild(this.createTreeToggleButton(node.id, Boolean(node.expanded), label));
        } else {
          const spacer = document.createElement('span');
          spacer.className = 'st-tree-leaf-spacer';
          spacer.setAttribute('aria-hidden', 'true');
          wrap.appendChild(spacer);
        }

        const contentEl = document.createElement('div');
        contentEl.className = 'st-tree-content';
        wrap.appendChild(contentEl);

        if (node.hasChildren && this.callbacks.getTreeShowChildCount()) {
          const countEl = document.createElement('span');
          countEl.className = 'st-tree-count';
          countEl.setAttribute('aria-hidden', 'true');
          countEl.textContent = String(node.descendantCount ?? node.childCount ?? 0);
          wrap.appendChild(countEl);
        }

        cell.appendChild(wrap);
        contentTarget = contentEl;
      }
    }

    const subtitle = groupKeyCell ? undefined : getCellSubtitle(node, col, rawValue, api);
    const params: CellRendererParams<TData, unknown> = {
      value: rawValue,
      formattedValue: displayText,
      data: node.data,
      node,
      colDef: col,
      api,
      eGridCell: contentTarget,
      subtitle,
    };

    if (existingHandle?.update) {
      existingHandle.update(params);
      return;
    }

    const mountAdapter = this.callbacks.getMountAdapter();
    if (mountAdapter?.canMount(col.cellRenderer, col.colId)) {
      const handle = mountAdapter.mount(contentTarget, col.cellRenderer, params);
      this.mountedHandleMap.set(handleKey, handle);
      return;
    }

    if (typeof col.cellRenderer === 'function') {
      const result = (col.cellRenderer as (p: CellRendererParams<TData, unknown>) => unknown)(
        params,
      );
      if (result instanceof HTMLElement) {
        contentTarget.appendChild(result);
      } else if (typeof result === 'string') {
        const span = document.createElement('span');
        span.className = 'st-cell-value';
        span.textContent = result;
        contentTarget.appendChild(span);
      }
      return;
    }

    if (col.editable && this.isCheckboxCell(node, col)) {
      contentTarget.appendChild(this.createCellCheckbox(node, col, rawValue));
      return;
    }

    // getRowHref: the link column's text is a real link (new tab, copy link, screen readers)
    const href =
      displayText && col.colId === this.callbacks.getRowLinkColumnId()
        ? this.callbacks.getRowHref(node)
        : undefined;
    const span = document.createElement(href ? 'a' : 'span');
    span.className = href ? 'st-cell-value st-row-link' : 'st-cell-value';
    if (href) {
      (span as HTMLAnchorElement).href = href;
      // Focus stays on the cell (roving tab stop); Enter on the cell follows the link
      span.tabIndex = -1;
    }
    span.textContent = displayText;
    contentTarget.appendChild(span);

    if (subtitle) {
      const sub = document.createElement('span');
      sub.className = 'st-cell-subtitle';
      sub.textContent = subtitle;
      const wrap = document.createElement('span');
      wrap.className =
        col.cellSubtitlePosition === 'below' ? 'st-cell-text st-cell-text-stacked' : 'st-cell-text';
      span.replaceWith(wrap);
      wrap.append(span, sub);
      // Full text on hover, as either part may be cut off
      wrap.title = displayText ? `${displayText} · ${subtitle}` : subtitle;
    }
  }

  /** The always-visible checkbox of an editable checkbox cell. */
  private createCellCheckbox(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    rawValue: unknown,
  ): HTMLInputElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'st-checkbox st-cell-checkbox';
    // Focus stays on the cell (roving tab stop); the cell handles Space, Enter and F2
    box.tabIndex = -1;
    box.checked = isCheckedValue(rawValue);
    const params = this.callbacks.resolveCellEditor(node, col).params;
    box.setAttribute('aria-label', params.ariaLabel ?? col.headerName);
    const rowId = node.id;
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      // The commit re-renders the cell with the new state; never toggle natively, and keep
      // the click away from row selection, row expansion and row click handlers
      e.preventDefault();
      e.stopPropagation();
      this.toggleCheckboxCell(rowId, col.colId);
    });
    return box;
  }

  renderPagination(): void {
    const state = this.callbacks.getPaginationState();
    if (!state.enabled) {
      this.paginationEl.hidden = true;
      return;
    }

    this.paginationEl.hidden = false;
    const pageSizes = this.callbacks.getPageSizeSelector();
    const sizes =
      pageSizes && pageSizes.length > 0
        ? pageSizes.includes(state.pageSize)
          ? pageSizes
          : [...pageSizes, state.pageSize].sort((a, b) => a - b)
        : [];
    const sizesKey = sizes.join(',');

    // Build pagination bar once and update text/disabled states in-place so focus is never
    // stolen; build it again when the page-size selector comes or goes
    // (`paginationPageSizeSelector` changed at runtime)
    if (!this.paginationBuilt || sizes.length > 0 !== (this.paginationSelectEl !== null)) {
      this.paginationEl.replaceChildren();

      const leftGroup = document.createElement('div');
      leftGroup.className = 'st-pagination-group';

      const rangeSpan = document.createElement('span');
      leftGroup.appendChild(rangeSpan);

      let selectEl: HTMLSelectElement | null = null;
      if (sizes.length > 0) {
        const label = document.createElement('label');
        label.style.display = 'inline-flex';
        label.style.alignItems = 'center';
        label.style.gap = '6px';
        label.textContent = this.t('pageSize');

        selectEl = document.createElement('select');
        selectEl.className = 'st-page-size-select';
        selectEl.setAttribute('aria-label', this.t('rowsPerPage'));
        selectEl.addEventListener('change', () => {
          this.callbacks.onSetPageSize(Number(selectEl!.value));
        });
        label.appendChild(selectEl);
        leftGroup.appendChild(label);
      }

      const rightGroup = document.createElement('div');
      rightGroup.className = 'st-pagination-group';

      const makeBtn = (text: string, ariaLabel: string, onClick: () => void) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-page-btn';
        btn.textContent = text;
        btn.setAttribute('aria-label', ariaLabel);
        btn.addEventListener('click', onClick);
        return btn;
      };

      const first = makeBtn('«', this.t('firstPage'), () => this.callbacks.onGoToPage(0));
      const prev = makeBtn('‹', this.t('previousPage'), () =>
        this.callbacks.onGoToPage(this.callbacks.getPaginationState().currentPage - 1),
      );
      const pageText = document.createElement('span');
      const next = makeBtn('›', this.t('nextPage'), () =>
        this.callbacks.onGoToPage(this.callbacks.getPaginationState().currentPage + 1),
      );
      const last = makeBtn('»', this.t('lastPage'), () => {
        const st = this.callbacks.getPaginationState();
        this.callbacks.onGoToPage(Math.max(0, st.totalPages - 1));
      });

      rightGroup.append(first, prev, pageText, next, last);
      this.paginationEl.append(leftGroup, rightGroup);

      this.paginationRangeEl = rangeSpan;
      this.paginationPageTextEl = pageText;
      this.paginationSelectEl = selectEl;
      this.paginationBtns = { first, prev, next, last };
      this.paginationBuilt = true;
      this.paginationSizesKey = '';
    }

    if (this.paginationRangeEl) {
      this.paginationRangeEl.textContent =
        state.totalRows === 0
          ? this.t('rowCount', { count: 0 })
          : this.t('pageRange', {
              start: state.startRow.toLocaleString(),
              end: state.endRow.toLocaleString(),
              total: state.totalRows.toLocaleString(),
            });
    }

    if (this.paginationSelectEl && sizesKey !== this.paginationSizesKey) {
      this.paginationSizesKey = sizesKey;
      this.paginationSelectEl.replaceChildren();
      for (const size of sizes) {
        const opt = document.createElement('option');
        opt.value = String(size);
        opt.textContent = String(size);
        this.paginationSelectEl.appendChild(opt);
      }
    }
    if (this.paginationSelectEl && document.activeElement !== this.paginationSelectEl) {
      this.paginationSelectEl.value = String(state.pageSize);
    }

    const isFirst = state.currentPage <= 0;
    const isLast = state.totalPages === 0 || state.currentPage >= state.totalPages - 1;

    if (this.paginationPageTextEl) {
      this.paginationPageTextEl.textContent =
        state.totalPages === 0
          ? this.t('pageOf', { page: 0, total: 0 })
          : this.t('pageOf', { page: state.currentPage + 1, total: state.totalPages });
    }

    if (this.paginationBtns) {
      this.paginationBtns.first.disabled = isFirst;
      this.paginationBtns.prev.disabled = isFirst;
      this.paginationBtns.next.disabled = isLast;
      this.paginationBtns.last.disabled = isLast;
    }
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
    for (const entry of this.rowPool.values()) this.applyRowSpans(entry);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.headerCenterInnerEl.style.width = `${centerWidth}px`;
    this.floatingCenterInnerEl.style.width = `${centerWidth}px`;
    this.bodyCenterInnerEl.style.width = `${centerWidth}px`;

    for (const inner of this.pinnedTopRootEl.querySelectorAll<HTMLElement>(
      '.st-zone-center-inner',
    )) {
      inner.style.width = `${centerWidth}px`;
    }
    for (const inner of this.pinnedBottomRootEl.querySelectorAll<HTMLElement>(
      '.st-zone-center-inner',
    )) {
      inner.style.width = `${centerWidth}px`;
    }

    this.renderHeaderGroups();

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
        this.measuredRowHeights.clear();
      }
      this.syncAutoRowHeightsAndDetails();
    }
    this.updateHorizontalScrollbar();
    this.syncHorizontalScroll();
  }

  /**
   * The width (px) a column needs to show its widest rendered cell in full, header included,
   * or 0 when nothing could be measured (no layout). Each cell is measured at its intrinsic
   * width: it is given `width: max-content` for the measurement, so the result does not depend
   * on the column's current width. It can be smaller than that width, and measuring again gives
   * the same result. Header cells add their filter and menu buttons once. Hidden, the buttons
   * float over the label; shown (hover, focus, an active filter, touch), they join the header's
   * flex row. The measure takes them out of flow in every state and adds their width without the
   * fade padding only the hidden state has, plus the inset, so the result does not depend on
   * where the pointer is or whether a filter is active. A narrow header measures with its
   * filter button shown, as at any width it may get: on a touch screen the button folds away
   * below HEADER_NARROW_PX, and a width that only fits without it would bring it back.
   */
  measureColumnContentWidth(colId: string): number {
    if (this.colWindow.active && !this.isColumnRendered(colId)) {
      return this.withAllColumnsRendered(() => this.measureColumnContentWidth(colId));
    }
    const cells: HTMLElement[] = [];
    for (const cell of this.ownedCells()) {
      if (cell.dataset.stColId !== colId) continue;
      // A spanning cell's text has the room of several columns; covered cells show nothing
      if (cell.classList.contains('st-cell-spanning')) continue;
      if (cell.classList.contains('st-cell-span-covered')) continue;
      // An open editor has its own size, not the value's
      if (cell.classList.contains('st-cell-editing')) continue;
      cells.push(cell);
    }
    // Write all, read all, restore all: one layout for the whole column
    const sizing = {
      width: 'max-content',
      'min-width': '0',
      'max-width': 'none',
      'flex-grow': '0',
      'flex-shrink': '0',
      'flex-basis': 'auto',
    };
    const props = Object.keys(sizing) as (keyof typeof sizing)[];
    const saved = cells.map((cell) => ({
      cell,
      inline: props.map((prop) => ({
        prop,
        value: cell.style.getPropertyValue(prop),
        priority: cell.style.getPropertyPriority(prop),
      })),
      // Header buttons are taken out of flow for the measure, whatever state the CSS gives them
      actions: cell.querySelector<HTMLElement>(':scope > .st-header-actions'),
      narrow: cell.classList.contains('st-header-narrow'),
    }));
    const savedActions = saved.flatMap(({ actions }) =>
      actions
        ? [
            {
              actions,
              value: actions.style.getPropertyValue('position'),
              priority: actions.style.getPropertyPriority('position'),
            },
          ]
        : [],
    );
    let max = 0;
    try {
      for (const { cell, actions, narrow } of saved) {
        for (const prop of props) cell.style.setProperty(prop, sizing[prop], 'important');
        actions?.style.setProperty('position', 'absolute', 'important');
        if (narrow) cell.classList.remove('st-header-narrow');
      }
      for (const { cell, actions } of saved) {
        let width = cell.getBoundingClientRect().width;
        if (width <= 0) continue;
        if (actions) {
          // Only the hidden state pads the buttons' start, for its fade over the label
          const fade = Number.parseFloat(getComputedStyle(actions).paddingInlineStart) || 0;
          const actionsWidth = actions.getBoundingClientRect().width - fade;
          if (actionsWidth > 0) width += actionsWidth + HEADER_ACTIONS_INSET_PX;
        }
        // A pixel to spare against rounding, so the text does not get an ellipsis
        const needed = Math.ceil(width) + 1;
        if (needed > max) max = needed;
      }
    } finally {
      for (const { cell, inline, narrow } of saved) {
        if (narrow) cell.classList.add('st-header-narrow');
        for (const { prop, value, priority } of inline) {
          if (value) cell.style.setProperty(prop, value, priority);
          else cell.style.removeProperty(prop);
        }
      }
      for (const { actions, value, priority } of savedActions) {
        if (value) actions.style.setProperty('position', value, priority);
        else actions.style.removeProperty('position');
      }
    }
    return max;
  }

  /** Sizes the bottom scrollbar to the center zone and shows it only when it overflows. */
  private updateHorizontalScrollbar(): void {
    const maxScroll = Math.max(0, this.bodyCenterEl.scrollWidth - this.bodyCenterEl.clientWidth);
    this.cachedMaxScrollLeft = maxScroll;
    const overflow = maxScroll > 1;
    this.hScrollEl.hidden = !overflow;
    if (!overflow) return;
    const leftW = this.bodyLeftEl.offsetWidth;
    const rightW = this.bodyRightEl.offsetWidth;
    this.hScrollLeftSpacerEl.style.width = `${leftW}px`;
    this.hScrollRightSpacerEl.style.width = `${rightW}px`;
    this.hScrollLeftSpacerEl.classList.toggle('st-hscroll-spacer-active', leftW > 0);
    this.hScrollRightSpacerEl.classList.toggle('st-hscroll-spacer-active', rightW > 0);
    this.hScrollInnerEl.style.width = `${this.bodyCenterInnerEl.scrollWidth}px`;
    const left = this.bodyCenterEl.scrollLeft;
    this.lastSyncedBarScrollLeft = left;
    if (Math.abs(this.hScrollViewportEl.scrollLeft - left) >= 1) {
      this.hScrollViewportEl.scrollLeft = left;
    }
  }

  private syncHorizontalScroll(
    scrollLeft = this.bodyCenterEl.scrollLeft,
    source: 'body' | 'bar' | 'layout' = 'layout',
  ): void {
    if (source !== 'bar' && !this.hScrollEl.hidden) {
      this.lastSyncedBarScrollLeft = scrollLeft;
      if (Math.abs(this.hScrollViewportEl.scrollLeft - scrollLeft) >= 1) {
        this.hScrollViewportEl.scrollLeft = scrollLeft;
      }
    }
    this.setZoneScrollLeft(this.headerCenterEl, scrollLeft);
    this.setZoneScrollLeft(this.floatingCenterEl, scrollLeft);
    this.updateColumnWindow(scrollLeft);

    for (const el of this.cachedSyncCenterEls) {
      this.setZoneScrollLeft(el, scrollLeft);
    }

    const maxScroll = this.cachedMaxScrollLeft;
    const nextLeft = scrollLeft > 1;
    const nextRight = maxScroll - scrollLeft > 1;
    if (nextLeft !== this.scrolledLeftState) {
      this.scrolledLeftState = nextLeft;
      this.rootEl.classList.toggle('st-scrolled-left', nextLeft);
    }
    if (nextRight !== this.scrolledRightState) {
      this.scrolledRightState = nextRight;
      this.rootEl.classList.toggle('st-scrolled-right', nextRight);
    }
  }

  /** Scrolls a center zone outside the body, remembering the offset so its echo is ignored. */
  private setZoneScrollLeft(zone: HTMLElement, left: number): void {
    this.zoneSyncedScrollLeft.set(zone, left);
    zone.scrollLeft = left;
  }

  /**
   * A center zone outside the body scrolled by itself: the browser showed a focused header
   * button or filter input in it (Tab, a click). The body follows that zone and every other
   * zone follows the body, so labels stay over their columns.
   */
  private handleZoneScroll(e: Event): void {
    const zone = e.target;
    if (
      !(zone instanceof HTMLElement) ||
      (zone !== this.headerCenterEl &&
        zone !== this.floatingCenterEl &&
        !this.cachedSyncCenterEls.includes(zone))
    ) {
      return;
    }
    // The user is scrolling the body or the scrollbar: the zones only echo that
    if (this.hScrollLeader !== null) return;
    const left = zone.scrollLeft;
    if (Math.abs(left - this.bodyCenterEl.scrollLeft) < 0.5) return;
    // The echo of the grid's own sync, which a zone narrower than the body stops short of
    const synced = this.zoneSyncedScrollLeft.get(zone);
    if (synced !== undefined) {
      const expected =
        zone.clientWidth > 0
          ? Math.min(synced, Math.max(0, zone.scrollWidth - zone.clientWidth))
          : synced;
      if (Math.abs(left - expected) < 0.5) return;
    }
    this.setScrollPosition({ left });
    this.lastSyncedBodyScrollLeft = this.bodyCenterEl.scrollLeft;
  }

  private rowsPerViewport(): number {
    const height = this.getBodyViewportHeight();
    return Math.max(1, Math.floor(height / this.rowHeightPx));
  }

  /**
   * Keyboard access to the buttons of an actions cell. The buttons are not tab stops (the grid
   * uses a roving tabindex), so Enter or F2 on the cell moves focus to its first enabled button,
   * Left/Right move between buttons and Escape returns to the cell. Returns true if handled.
   */
  private handleActionCellKeys(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    if (!target || event.ctrlKey || event.metaKey || event.altKey) return false;
    const enabledButtons = (scope: Element) => [
      ...scope.querySelectorAll<HTMLButtonElement>(
        '.st-actions-cell .st-action-btn:not(:disabled)',
      ),
    ];

    if (target.classList.contains('st-action-btn')) {
      const cell = target.closest<HTMLElement>('.st-cell');
      if (!cell) return false;
      if (event.key === 'Escape') {
        cell.focus();
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        const buttons = enabledButtons(cell);
        const next =
          buttons[
            buttons.indexOf(target as HTMLButtonElement) + (event.key === 'ArrowRight' ? 1 : -1)
          ];
        if (next) {
          next.focus();
          event.preventDefault();
          return true;
        }
      }
      return false;
    }

    if ((event.key === 'Enter' || event.key === 'F2') && target.classList.contains('st-cell')) {
      const first = enabledButtons(target)[0];
      if (first) {
        first.focus();
        event.preventDefault();
        return true;
      }
    }
    return false;
  }

  /**
   * Keys on a header cell, the header row's tab stop (its buttons are not tab stops): Enter
   * or Space sorts the column (with Shift: adds it to the sort), as the sort button did when
   * it had focus; Space or Enter on the selection column toggles select-all; Alt+ArrowDown
   * opens the column menu, which has the sort, filter and other column actions;
   * Alt+ArrowLeft/Right narrows or widens the column (see resizeColumnByKey). Space never
   * scrolls the page from a header cell. Enter and Space on a focused button or checkbox
   * (after a click put focus there) are left to it. Returns true if handled.
   */
  private handleHeaderCellKeys(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('.st-header-cell');
    if (!target || !cell || !this.headerRootEl.contains(cell)) return false;
    const colId = cell.dataset.stColId;
    if (colId === undefined) return false;

    if (
      event.key === 'ArrowDown' &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      // Never a move into the body, also on a column without a menu
      event.preventDefault();
      const menuBtn = cell.querySelector<HTMLElement>(HEADER_CONTROL_SELECTORS.menu);
      const col = this.callbacks.getDisplayedColumnsFlat().find((c) => c.colId === colId);
      if (menuBtn && col) {
        // Anchored to the menu button; focus comes back to where the keys were pressed
        this.openColumnMenuPopover(col, menuBtn, target === cell ? 'cell' : undefined);
      }
      return true;
    }

    if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      target === cell
    ) {
      // Never a move to the next cell nor the browser's Back, also on a fixed-width column
      event.preventDefault();
      this.resizeColumnByKey(colId, event.key === 'ArrowRight' ? 1 : -1, event.shiftKey);
      return true;
    }

    if (target !== cell || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key !== 'Enter' && event.key !== ' ') return false;
    if (cell.querySelector(HEADER_CONTROL_SELECTORS.checkbox)) {
      if (event.shiftKey) return false;
      event.preventDefault();
      this.callbacks.onToggleHeaderCheckbox();
      return true;
    }
    if (cell.querySelector(HEADER_CONTROL_SELECTORS.sort)) {
      event.preventDefault();
      // The header is built again; focus comes back to this cell (renderHeader)
      this.callbacks.onToggleSort(colId, event.shiftKey);
      return true;
    }
    if (event.key === ' ') {
      // Nothing to do on this column; the page stays where it is
      event.preventDefault();
      return true;
    }
    return false;
  }

  /**
   * Alt+ArrowLeft/Right on a header cell, the keyboard alternative to dragging the resize
   * handle: makes a resizable column `KEYBOARD_RESIZE_STEP_PX` narrower or wider (the large
   * step with Shift), within its minWidth and maxWidth, and tells screen readers the width.
   */
  private resizeColumnByKey(colId: string, direction: 1 | -1, large: boolean): void {
    const find = () => this.callbacks.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    const col = find();
    if (!col?.resizable) return;
    const step = large ? KEYBOARD_RESIZE_LARGE_STEP_PX : KEYBOARD_RESIZE_STEP_PX;
    const width = Math.min(col.maxWidth, Math.max(col.minWidth, col.width + direction * step));
    if (width !== col.width) this.callbacks.onResizeColumn(colId, width, true);
    // Also at a limit, so the key is never silent
    this.announce(
      this.t('columnResizedTo', { column: col.headerName, width: find()?.width ?? width }),
    );
  }

  /**
   * Enter or Space on a master row's detail-toggle cell opens or closes its detail panel
   * (the toggle button is not a tab stop). Returns true if handled.
   */
  private handleDetailToggleKeys(event: KeyboardEvent): boolean {
    if (event.key !== 'Enter' && event.key !== ' ') return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    const cell = event.target instanceof HTMLElement ? event.target : null;
    if (!cell?.classList.contains('st-cell') || !cell.querySelector('.st-detail-toggle-btn')) {
      return false;
    }
    const rowId = cell.closest<HTMLElement>('.st-row')?.dataset.stRowId;
    if (rowId === undefined) return false;
    event.preventDefault();
    this.callbacks.onToggleRowExpanded(rowId);
    return true;
  }

  private isInLink(event: Event): boolean {
    return event.target instanceof Element && event.target.closest('a[href]') !== null;
  }

  private isInControl(event: Event): boolean {
    return (
      event.target instanceof Element &&
      event.target.closest('button, input, select, textarea, .st-cell-editing') !== null
    );
  }

  /**
   * Enter on a cell that shows the row link follows it (Ctrl/Cmd+Enter: in a new tab), unless
   * the cell is editable, where Enter edits.
   */
  private handleRowLinkKeys(event: KeyboardEvent): boolean {
    if (event.key !== 'Enter' || event.altKey || event.shiftKey) return false;
    const cell = event.target instanceof HTMLElement ? event.target : null;
    if (!cell?.classList.contains('st-cell') || cell.classList.contains('st-cell-editable')) {
      return false;
    }
    const link = cell.querySelector<HTMLAnchorElement>('a.st-row-link');
    if (!link) return false;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      const rowId = cell.closest<HTMLElement>('.st-row')?.dataset.stRowId;
      const node = rowId ? this.rowPool.get(rowId)?.node : undefined;
      if (node) this.callbacks.onOpenRowInNewTab(node);
    } else {
      // A click, so onCellClicked / onRowClicked can take over (single-page apps)
      link.click();
    }
    return true;
  }

  private handleGridKeyDown(event: KeyboardEvent): void {
    // Keys in a detail panel are the app's own; a grid nested there handles its own keys
    if (!(event.target instanceof Element) || !this.ownsCell(event.target)) return;
    // Shift+F10 opens the context menu (the context menu key sends a `contextmenu` event)
    if (
      event.key === 'F10' &&
      event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.st-cell[data-st-row-index]')) {
        const opened = this.openContextMenuForTarget(target, event, null);
        this.contextMenuKeyHandled = { at: Date.now(), opened };
        if (opened) {
          event.preventDefault();
          return;
        }
      }
    }
    if (this.handleHeaderCellKeys(event)) return;
    if (this.handleGalleryKeys(event)) return;
    if (this.handleRowDragKeys(event)) return;
    if (this.handleRowLinkKeys(event)) return;
    if (this.handleActionCellKeys(event)) return;
    if (this.handleCheckboxCellKeys(event)) return;
    if (this.handleDetailToggleKeys(event)) return;
    const pagination = this.callbacks.getPaginationState();
    this.keyboardNav.handleKeyDown(event, {
      getRowCount: () => this.callbacks.getDisplayedRows().length,
      getColCount: () => this.callbacks.getDisplayedColumnsFlat().length,
      focusCell: (pos) => this.focusGridCell(pos),
      onActivateRowSelection: (rowIndex, shiftKey) => {
        const node = this.callbacks.getDisplayedRows()[rowIndex];
        if (node) {
          this.callbacks.onToggleRowSelection(node, shiftKey);
        }
      },
      onPageNext: (rowIndex, colIndex) => {
        if (pagination.enabled) {
          if (pagination.currentPage < pagination.totalPages - 1) {
            this.callbacks.onGoToPage(pagination.currentPage + 1);
          }
          return;
        }
        // Without pagination, PageDown moves focus one viewport down
        const last = this.callbacks.getDisplayedRows().length - 1;
        const next = Math.min(last, Math.max(0, rowIndex) + this.rowsPerViewport());
        if (next >= 0) this.focusGridCell({ rowIndex: next, colIndex });
      },
      onPagePrev: (rowIndex, colIndex) => {
        if (pagination.enabled) {
          if (pagination.currentPage > 0) {
            this.callbacks.onGoToPage(pagination.currentPage - 1);
          }
          return;
        }
        if (rowIndex < 0) return;
        const next = Math.max(0, rowIndex - this.rowsPerViewport());
        this.focusGridCell({ rowIndex: next, colIndex });
      },
      onStartEditing: (rowIndex, colIndex) => {
        const node = this.callbacks.getDisplayedRows()[rowIndex];
        const col = this.callbacks.getDisplayedColumnsFlat()[colIndex];
        if (node && col) {
          this.startEditingCell(node.id, col.colId);
        }
      },
      onCopy: (rowIndex, colIndex) => this.callbacks.onCopy(rowIndex, colIndex),
      onExtendSelection: (from, to) => {
        if (!this.isCellSelectionOn()) return false;
        const anchor = this.callbacks.getCellRangeBounds()?.anchor ?? from;
        this.callbacks.onSetCellRange(anchor, to);
        return true;
      },
      onMoveSelection: (to) => {
        if (!this.isCellSelectionOn()) return;
        if (to.rowIndex >= 0) this.callbacks.onSetCellRange(to, to);
        else this.callbacks.onClearCellRange();
      },
      onClearSelection: () => {
        const b = this.callbacks.getCellRangeBounds();
        if (!b || (b.top === b.bottom && b.left === b.right)) return false;
        return this.callbacks.onClearCellRange();
      },
      onUndo: () => this.callbacks.onUndo(),
      onRedo: () => this.callbacks.onRedo(),
      onTreeArrowRight: (rowIndex, colIndex) => {
        if (!this.callbacks.isTreeDataEnabled()) return false;
        const col = this.callbacks.getDisplayedColumnsFlat()[colIndex];
        if (!col || col.colId !== this.callbacks.getTreeColumnId()) return false;
        const node = this.callbacks.getDisplayedRows()[rowIndex];
        if (node?.hasChildren && !node.expanded) {
          this.callbacks.onSetTreeNodeExpanded(node.id, true);
          this.focusGridCell({ rowIndex, colIndex });
          return true;
        }
        return false;
      },
      onTreeArrowLeft: (rowIndex, colIndex) => {
        if (!this.callbacks.isTreeDataEnabled()) return false;
        const col = this.callbacks.getDisplayedColumnsFlat()[colIndex];
        if (!col || col.colId !== this.callbacks.getTreeColumnId()) return false;
        const rows = this.callbacks.getDisplayedRows();
        const node = rows[rowIndex];
        if (!node) return false;
        if (node.hasChildren && node.expanded) {
          this.callbacks.onSetTreeNodeExpanded(node.id, false);
          this.focusGridCell({ rowIndex, colIndex });
          return true;
        }
        if (node.parentId) {
          const parentIdx = rows.findIndex((r) => r.id === node.parentId);
          if (parentIdx >= 0) {
            this.keyboardNav.setPosition({ rowIndex: parentIdx, colIndex });
            this.focusGridCell({ rowIndex: parentIdx, colIndex });
            return true;
          }
        }
        return false;
      },
    });
  }

  private focusGridCell(pos: GridFocusPosition, preventScroll = false): void {
    const from = this.bodyCellPosition(document.activeElement);
    const query = () => this.ownCellAt(pos.rowIndex, pos.colIndex);
    let target = query();
    if (!target && pos.rowIndex >= 0) {
      // Target row is outside the virtual window (e.g. Ctrl+End): render it first
      this.ensureRowRendered(pos.rowIndex);
      target = query();
    }
    if (!target && pos.rowIndex >= 0) {
      // Target column is outside the rendered column window (e.g. End)
      this.scrollColumnIntoView(pos.colIndex);
      target = query();
    }
    // colSpan: a covered cell's place belongs to the cell spanning over it; moving right
    // from that cell jumps past the span
    if (target && pos.rowIndex >= 0 && target.classList.contains('st-cell-span-covered')) {
      const owner = Number(target.dataset.stSpanOwner);
      const rowIndex = pos.rowIndex;
      const cellAt = (c: number) => this.ownCellAt(rowIndex, c);
      let next = owner;
      // Spanned-over cells are skipped only when moving right within the row
      if (from && from.rowIndex === rowIndex && pos.colIndex > from.colIndex) {
        const count = this.callbacks.getDisplayedColumnsFlat().length;
        let c = pos.colIndex + 1;
        while (c < count && cellAt(c)?.classList.contains('st-cell-span-covered')) c++;
        next = c < count ? c : owner;
      }
      pos = { rowIndex, colIndex: next };
      target = cellAt(next);
    }
    // Cards: fields left out of the card are skipped (in the direction of travel); past the
    // last shown field, focus stays where it is
    if (
      target &&
      this.cardMode &&
      pos.rowIndex >= 0 &&
      target.classList.contains('st-card-hidden')
    ) {
      const dir = pos.colIndex >= this.lastFocusedColIndex ? 1 : -1;
      const count = this.callbacks.getDisplayedColumnsFlat().length;
      let found: HTMLElement | null = null;
      for (let c = pos.colIndex + dir; c >= 0 && c < count; c += dir) {
        const el = this.ownCellAt(pos.rowIndex, c);
        if (el && !el.classList.contains('st-card-hidden')) {
          found = el;
          pos = { rowIndex: pos.rowIndex, colIndex: c };
          break;
        }
      }
      if (!found) {
        pos = { rowIndex: pos.rowIndex, colIndex: this.lastFocusedColIndex };
        found = this.ownCellAt(pos.rowIndex, pos.colIndex);
      }
      target = found;
      this.keyboardNav.setPosition(pos);
    }
    // Only move the tab stop once there is a target, so the grid always keeps one
    if (!target) return;
    if (!preventScroll) {
      // The whole column, clear of the pinned zones, with header and body moving together
      this.scrollColumnIntoView(pos.colIndex);
      if (!target.isConnected) target = this.ownCellAt(pos.rowIndex, pos.colIndex);
      if (!target) return;
    }
    // A stretched body can't take the browser's own focus scroll: a scroll px there is more
    // than a px of rows, so the row would move past where the browser put it
    let stretchedReveal = false;
    if (this.bodyStretch && pos.rowIndex >= 0 && !preventScroll) {
      this.revealRowLine(pos.rowIndex);
      if (!target.isConnected) target = this.ownCellAt(pos.rowIndex, pos.colIndex);
      if (!target) return;
      stretchedReveal = true;
    }
    if (pos.rowIndex >= 0) this.lastFocusedColIndex = pos.colIndex;
    this.setOwnTabStop(target);
    // The cell itself, also in the header (its buttons are not tab stops). Header cells never
    // scroll natively: that would scroll the header's center zone alone. Body cells keep the
    // native scroll, which reveals the row vertically (and on the page)
    target.focus({ preventScroll: pos.rowIndex < 0 || preventScroll || stretchedReveal });
  }

  /**
   * Makes `target` the tab stop of its part of the grid: the header row and the body each
   * keep one (roving tabindex), so Tab goes header, body, then on out of the grid. A nested
   * grid (or detail panel content) keeps its own.
   */
  private setOwnTabStop(target: HTMLElement): void {
    const inHeader = this.headerRootEl.contains(target);
    for (const prev of this.surfaceEl.querySelectorAll<HTMLElement>('[tabindex="0"]')) {
      if (prev === target || !this.ownsCell(prev)) continue;
      if (this.headerRootEl.contains(prev) === inHeader) prev.tabIndex = -1;
    }
    target.tabIndex = 0;
    if (inHeader && target.dataset.stColId !== undefined) {
      this.headerTabStopColId = target.dataset.stColId;
    }
  }

  /**
   * The cell that gets focus (a click, or a control in it) becomes the tab stop of its part,
   * so Tab back into the header or the body returns to where focus was.
   */
  private followFocusWithTabStop(focused: EventTarget | null): void {
    if (!(focused instanceof Element)) return;
    const cell = focused.closest<HTMLElement>('[data-st-row-index][data-st-col-index]');
    if (cell && cell.tabIndex !== 0 && this.ownsCell(cell)) this.setOwnTabStop(cell);
  }

  /** Whether one of this grid's body (not header) elements is the body's tab stop. */
  private hasBodyTabStop(): boolean {
    for (const el of this.surfaceEl.querySelectorAll<HTMLElement>('[tabindex="0"]')) {
      if (this.ownsCell(el) && !this.headerRootEl.contains(el)) return true;
    }
    return false;
  }

  /* ================= Popovers (Filter & Column Menu) ================= */

  /** Whether the shared popover is showing (light dismiss closes it without closePopover). */
  private isPopoverOpen(): boolean {
    if (!supportsNativePopover()) return this.popoverEl.dataset.stPopoverOpen === 'true';
    try {
      return this.popoverEl.matches(':popover-open');
    } catch {
      return false;
    }
  }

  /**
   * Gives the button of the open popover aria-expanded="true" (null: none). Its header buttons
   * stay shown through it (`.st-header-actions:has([aria-expanded="true"])`) while focus and
   * the pointer are in the popover, outside the header cell. Only buttons that declare
   * aria-haspopup get it, not the floating filter's select.
   */
  private markPopoverTrigger(trigger: HTMLElement | null): void {
    const next = trigger?.hasAttribute('aria-haspopup') ? trigger : null;
    if (this.expandedTrigger && this.expandedTrigger !== next) {
      this.expandedTrigger.removeAttribute('aria-expanded');
    }
    this.expandedTrigger = next;
    next?.setAttribute('aria-expanded', 'true');
  }

  /**
   * Shows `content` in the shared popover, next to `trigger`. With `a11y` the popover gets a
   * role (`menu` for the column menu, `dialog` for the filter and the column chooser) and an
   * accessible name; without it any earlier role is dropped. The caller moves focus into the
   * popover; Escape closes it and returns focus to the trigger (see closePopover), or with
   * `returnTo` to that control of the trigger's header cell ('cell': the cell itself, for a
   * popover opened with keys on the cell).
   */
  private openPopover(
    trigger: HTMLElement,
    content: HTMLElement,
    a11y?: { role: 'menu' | 'dialog'; label: string },
    returnTo?: HeaderControlRole,
  ): void {
    this.popoverEl.replaceChildren();
    this.popoverEl.appendChild(content);
    if (a11y) {
      this.popoverEl.setAttribute('role', a11y.role);
      this.popoverEl.setAttribute('aria-label', a11y.label);
    } else {
      this.popoverEl.removeAttribute('role');
      this.popoverEl.removeAttribute('aria-label');
    }
    this.activePopoverTrigger = trigger;
    this.markPopoverTrigger(trigger);
    const origin = this.headerRootEl.contains(trigger) ? this.headerControlOf(trigger) : null;
    this.popoverHeaderOrigin =
      origin && (origin.role === 'filter' || origin.role === 'menu')
        ? { colId: origin.colId, role: origin.role, returnTo: returnTo ?? origin.role }
        : null;

    if (supportsNativePopover()) {
      this.popoverEl.classList.remove('st-anchored');
      if (supportsAnchorPositioning()) {
        // Only the current trigger may carry the anchor name; with duplicates the browser
        // anchors to the last one in tree order, i.e. possibly a previous trigger.
        if (this.anchoredTrigger && this.anchoredTrigger !== trigger) {
          this.anchoredTrigger.style.removeProperty('anchor-name');
        }
        trigger.style.setProperty('anchor-name', this.anchorName);
        this.anchoredTrigger = trigger;
        this.popoverEl.style.setProperty('position-anchor', this.anchorName);
        this.popoverEl.classList.add('st-anchored');
        this.popoverEl.style.removeProperty('top');
        this.popoverEl.style.removeProperty('left');
      }
      try {
        (this.popoverEl as unknown as { showPopover: () => void }).showPopover();
      } catch {
        // Already open or unsupported environment
      }
      if (!supportsAnchorPositioning()) {
        this.positionPopoverFallback(trigger);
      }
    } else {
      this.popoverEl.dataset.stPopoverOpen = 'true';
      this.positionPopoverFallback(trigger);
    }
  }

  private positionPopoverFallback(trigger: HTMLElement): void {
    const rect = trigger.getBoundingClientRect();
    const popRect = this.popoverEl.getBoundingClientRect();
    const width = popRect.width || 240;
    const height = popRect.height || 180;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    let top = rect.bottom + 4;
    if (top + height > vh - 8 && rect.top - height - 4 > 8) {
      top = rect.top - height - 4;
    }

    let left = rect.left;
    if (left + width > vw - 8) {
      left = Math.max(8, rect.right - width);
    }

    this.popoverEl.style.position = 'fixed';
    this.popoverEl.style.margin = '0';
    this.popoverEl.style.inset = 'auto';
    this.popoverEl.style.top = `${Math.max(8, top)}px`;
    this.popoverEl.style.left = `${Math.max(8, left)}px`;
  }

  /**
   * Hides the shared popover. With `returnFocus` (Escape, Tab out of the column menu) focus
   * goes back to the button that opened it: for a header button, the current button for the
   * same column and role, since a header rebuild while the popover was open replaces it.
   */
  private closePopover(returnFocus = false): void {
    const trigger = this.activePopoverTrigger;
    const origin = this.popoverHeaderOrigin;
    if (supportsNativePopover()) {
      try {
        (this.popoverEl as unknown as { hidePopover: () => void }).hidePopover();
      } catch {
        // Ignore if already closed
      }
    } else {
      this.popoverEl.dataset.stPopoverOpen = 'false';
    }
    this.activePopoverTrigger = null;
    this.markPopoverTrigger(null);
    this.popoverHeaderOrigin = null;
    if (!returnFocus) return;
    if (origin && this.restoreHeaderFocus(origin.colId, origin.returnTo)) return;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- Group bar

  /**
   * The group bar (`rowGroupPanelShow`, `pivotPanelShow`): the row group columns, and in pivot
   * mode the pivot columns and the values, as chips to add and remove. Built again only when
   * what it shows changes, so focus and the popover survive data updates.
   */
  private renderGroupBar(): void {
    const bar = this.cardMode ? null : this.callbacks.getGroupBar();
    if (!bar) {
      if (!this.groupBarEl.hidden || this.groupBarKey) {
        this.groupBarEl.hidden = true;
        this.groupBarEl.replaceChildren();
        this.groupBarKey = '';
      }
      return;
    }
    const cols = this.callbacks
      .getAllColumns()
      .filter((c) => !isUtilityColumn(c) && c.pivotRole === undefined);
    const byId = new Map(cols.map((c) => [c.colId, c] as const));
    const pick = (ids: string[]) =>
      ids.map((id) => byId.get(id)).filter((c): c is ResolvedColDef<TData, unknown> => !!c);
    const pivotMode = bar.pivot && this.callbacks.isPivotMode();
    const rows = pick(this.callbacks.getRowGroupColumnIds());
    const pivots = pivotMode ? pick(this.callbacks.getPivotColumnIds()) : [];
    const values = pivotMode ? cols.filter((c) => c.aggFunc) : [];
    const key = JSON.stringify([
      bar,
      pivotMode,
      rows.map((c) => c.colId),
      pivots.map((c) => c.colId),
      values.map((c) => [c.colId, typeof c.aggFunc === 'function' ? 'fn' : c.aggFunc]),
      cols.map((c) => [c.colId, c.headerName, c.enableRowGroup, c.enablePivot, c.enableValue]),
      this.t('groupBarRows'),
    ]);
    if (key === this.groupBarKey && !this.groupBarEl.hidden) return;
    this.groupBarKey = key;

    const active = document.activeElement as HTMLElement | null;
    const focusKey = this.groupBarEl.contains(active) ? active?.dataset.stFocus : undefined;

    const el = this.groupBarEl;
    el.replaceChildren();
    el.hidden = false;
    el.setAttribute('aria-label', this.t('groupBarLabel'));

    if (bar.pivot) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'st-group-bar-switch';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(pivotMode));
      sw.dataset.stFocus = 'pivot';
      sw.textContent = this.t('groupBarPivot');
      sw.addEventListener('click', () => {
        this.callbacks.onSetPivotMode(!this.callbacks.isPivotMode());
        this.focusGroupBar('pivot');
      });
      el.appendChild(sw);
    }

    const used = new Set([...rows, ...pivots].map((c) => c.colId));
    const rowIds = rows.map((c) => c.colId);
    const pivotIds = pivots.map((c) => c.colId);

    this.appendGroupBarZone({
      zone: 'rows',
      label: this.t('groupBarRows'),
      empty: this.t('groupBarNoRows'),
      addLabel: this.t('groupBarAddRows'),
      chips: rows.map((c) => ({ col: c, text: c.headerName })),
      ordered: true,
      candidates: cols.filter((c) => c.enableRowGroup && !used.has(c.colId)),
      onAdd: (c) => this.callbacks.onSetRowGroupColumns([...rowIds, c.colId]),
      onRemove: (c) => this.callbacks.onSetRowGroupColumns(rowIds.filter((id) => id !== c.colId)),
    });
    if (pivotMode) {
      this.appendGroupBarZone({
        zone: 'columns',
        label: this.t('groupBarColumns'),
        empty: this.t('groupBarNoColumns'),
        addLabel: this.t('groupBarAddColumns'),
        chips: pivots.map((c) => ({ col: c, text: c.headerName })),
        ordered: true,
        candidates: cols.filter((c) => c.enablePivot && !used.has(c.colId)),
        onAdd: (c) => this.callbacks.onSetPivotColumns([...pivotIds, c.colId]),
        onRemove: (c) => this.callbacks.onSetPivotColumns(pivotIds.filter((id) => id !== c.colId)),
      });
      this.appendGroupBarZone({
        zone: 'values',
        label: this.t('groupBarValues'),
        empty: this.t('groupBarNoValues'),
        addLabel: this.t('groupBarAddValues'),
        chips: values.map((c) => ({ col: c, text: this.valueChipText(c), agg: true })),
        ordered: false,
        candidates: cols.filter((c) => c.enableValue && !c.aggFunc && !used.has(c.colId)),
        onAdd: (c) => this.callbacks.onSetColumnAggFunc(c.colId, this.defaultAggFuncOf(c)),
        onRemove: (c) => this.callbacks.onSetColumnAggFunc(c.colId, null),
      });
    }

    if (focusKey) this.focusGroupBar(focusKey);
  }

  private static readonly AGG_KEYS = {
    sum: 'pivotAggSum',
    avg: 'pivotAggAvg',
    min: 'pivotAggMin',
    max: 'pivotAggMax',
    count: 'pivotAggCount',
  } as const;

  private aggFuncsOf(col: ResolvedColDef<TData, unknown>): BuiltInAggFunc[] {
    const all = Object.keys(DomRenderer.AGG_KEYS) as BuiltInAggFunc[];
    const allowed = col.allowedAggFuncs?.filter((f) => all.includes(f));
    return allowed && allowed.length > 0 ? allowed : all;
  }

  private defaultAggFuncOf(col: ResolvedColDef<TData, unknown>): BuiltInAggFunc {
    const allowed = this.aggFuncsOf(col);
    const wanted = col.defaultAggFunc ?? 'sum';
    return allowed.includes(wanted) ? wanted : allowed[0]!;
  }

  /** "Sum of Revenue", or the header alone for a custom aggFunc. */
  private valueChipText(col: ResolvedColDef<TData, unknown>): string {
    if (typeof col.aggFunc !== 'string') return col.headerName;
    const agg = this.t(DomRenderer.AGG_KEYS[col.aggFunc]);
    return this.t('pivotValueHeader', { agg, column: col.headerName });
  }

  private appendGroupBarZone(zone: {
    zone: 'rows' | 'columns' | 'values';
    label: string;
    empty: string;
    addLabel: string;
    chips: { col: ResolvedColDef<TData, unknown>; text: string; agg?: boolean }[];
    /** Outermost first: the chips are joined by a › */
    ordered: boolean;
    candidates: ResolvedColDef<TData, unknown>[];
    onAdd: (col: ResolvedColDef<TData, unknown>) => void;
    onRemove: (col: ResolvedColDef<TData, unknown>) => void;
  }): void {
    const wrap = document.createElement('div');
    wrap.className = 'st-group-bar-zone';
    wrap.dataset.zone = zone.zone;
    wrap.setAttribute('role', 'group');
    const label = document.createElement('span');
    label.className = 'st-group-bar-label';
    label.id = `${this.anchorName.slice(2)}-gb-${zone.zone}`;
    label.textContent = zone.label;
    wrap.setAttribute('aria-labelledby', label.id);
    wrap.appendChild(label);

    if (zone.chips.length === 0) {
      const none = document.createElement('span');
      none.className = 'st-group-bar-empty';
      none.textContent = zone.empty;
      wrap.appendChild(none);
    }
    zone.chips.forEach(({ col, text, agg }, i) => {
      if (zone.ordered && i > 0) {
        const sep = document.createElement('span');
        sep.className = 'st-group-bar-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '›';
        wrap.appendChild(sep);
      }
      const chip = document.createElement('span');
      chip.className = 'st-group-chip';
      chip.dataset.stColId = col.colId;
      if (agg) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-group-chip-label st-group-chip-agg';
        btn.textContent = text;
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-label', this.t('groupBarChangeAgg', { value: text }));
        btn.dataset.stFocus = `agg:${col.colId}`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openAggFuncPopover(btn, col);
        });
        chip.appendChild(btn);
      } else {
        const span = document.createElement('span');
        span.className = 'st-group-chip-label';
        span.textContent = text;
        chip.appendChild(span);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'st-group-chip-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', this.t('groupBarRemove', { column: text }));
      remove.dataset.stFocus = `remove:${zone.zone}:${col.colId}`;
      remove.addEventListener('click', () => {
        zone.onRemove(col);
        this.focusGroupBar(`add:${zone.zone}`);
      });
      chip.appendChild(remove);
      wrap.appendChild(chip);
    });

    if (zone.candidates.length > 0) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'st-group-bar-add';
      add.textContent = '+';
      add.title = zone.addLabel;
      add.setAttribute('aria-label', zone.addLabel);
      add.setAttribute('aria-haspopup', 'true');
      add.dataset.stFocus = `add:${zone.zone}`;
      add.addEventListener('click', (e) => {
        e.stopPropagation();
        const list = document.createElement('div');
        list.className = 'st-menu-list';
        const title = document.createElement('div');
        title.className = 'st-popover-title';
        title.textContent = zone.addLabel;
        list.appendChild(title);
        for (const col of zone.candidates) {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'st-menu-item';
          item.textContent = col.headerName;
          item.addEventListener('click', () => {
            this.closePopover();
            zone.onAdd(col);
            this.focusGroupBar(`add:${zone.zone}`);
          });
          list.appendChild(item);
        }
        this.openPopover(add, list);
        list.querySelector<HTMLElement>('.st-menu-item')?.focus();
      });
      wrap.appendChild(add);
    }
    this.groupBarEl.appendChild(wrap);
  }

  private openAggFuncPopover(trigger: HTMLElement, col: ResolvedColDef<TData, unknown>): void {
    const list = document.createElement('div');
    list.className = 'st-menu-list';
    // A menu holds only items: the visual title stays out of the accessibility tree
    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.setAttribute('aria-hidden', 'true');
    title.textContent = col.headerName;
    list.appendChild(title);
    for (const fn of this.aggFuncsOf(col)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'st-menu-item';
      item.textContent = this.t(DomRenderer.AGG_KEYS[fn]);
      // One choice of several: arrow keys move between them (wireMenuKeys)
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(col.aggFunc === fn));
      item.tabIndex = -1;
      item.addEventListener('click', () => {
        this.closePopover();
        this.callbacks.onSetColumnAggFunc(col.colId, fn);
        this.focusGroupBar(`agg:${col.colId}`);
      });
      list.appendChild(item);
    }
    wireMenuKeys(list, () => this.closePopover(true));
    this.openPopover(trigger, list, {
      role: 'menu',
      label: trigger.getAttribute('aria-label') ?? col.headerName,
    });
    // The current choice, else the first (a selector list would match in document order)
    (
      list.querySelector<HTMLElement>('[aria-checked="true"]') ??
      list.querySelector<HTMLElement>('.st-menu-item')
    )?.focus();
  }

  /**
   * After a change rebuilt the bar: focus the control with this key, else the zone's + (or
   * the first control), so a keyboard user carries on in the bar.
   */
  private focusGroupBar(key: string): void {
    this.renderGroupBar();
    const el = this.groupBarEl;
    if (el.hidden) return;
    const zone = key.split(':')[1];
    const target =
      el.querySelector<HTMLElement>(`[data-st-focus="${escapeAttr(key)}"]`) ??
      el.querySelector<HTMLElement>(`[data-st-focus="add:${escapeAttr(zone ?? '')}"]`) ??
      el.querySelector<HTMLElement>(`[data-st-focus="pivot"]`) ??
      el.querySelector<HTMLElement>('button');
    target?.focus();
  }

  private openColumnChooserPopover(trigger: HTMLElement): void {
    const wrap = document.createElement('div');
    wrap.className = 'st-popover-stack';

    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.textContent = this.t('columns');
    wrap.appendChild(title);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'st-btn st-btn-primary';
    resetBtn.textContent = this.t('resetLayout');
    resetBtn.addEventListener('click', () => {
      this.callbacks.onResetState();
      this.closePopover(true);
    });

    const actions = document.createElement('div');
    actions.className = 'st-popover-actions';

    // Pivot mode shows only the generated columns, whatever the source columns' hide state:
    // a checkbox here would change nothing on screen, yet hide the column after pivot mode
    if (this.callbacks.isPivotMode()) {
      const note = document.createElement('p');
      note.className = 'st-popover-note';
      note.textContent = this.t('columnChooserPivotNote');
      // Focus on the note: screen readers read it, and a second Enter on the toolbar button
      // does not land on Reset layout
      note.tabIndex = -1;
      actions.append(resetBtn);
      wrap.append(note, actions);
      this.openPopover(trigger, wrap, { role: 'dialog', label: this.t('columns') });
      this.focusPopover(note);
      return;
    }

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'st-popover-input';
    searchInput.placeholder = this.t('findColumn');

    const listEl = document.createElement('div');
    listEl.className = 'st-set-list';

    const renderList = (query: string) => {
      listEl.replaceChildren();
      const q = query.trim().toLowerCase();
      const dataCols = this.callbacks
        .getAllColumns()
        .filter((c) => !isUtilityColumn(c) && !c.pivotRole);
      for (const col of dataCols) {
        if (q && !col.headerName.toLowerCase().includes(q)) continue;
        const lbl = document.createElement('label');
        lbl.className = 'st-set-option';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        // A column hidden by row grouping cannot be shown from here; ungroup it instead
        const groupHidden = this.callbacks.isColumnGroupHidden(col.colId);
        cb.checked = !col.hide && !groupHidden;
        cb.disabled = groupHidden;
        if (groupHidden) lbl.title = this.t('groupHiddenHint');
        cb.addEventListener('change', () => {
          this.callbacks.onSetColumnVisible(col.colId, cb.checked);
        });
        const txt = document.createElement('span');
        txt.textContent = col.headerName;
        lbl.append(cb, txt);
        listEl.appendChild(lbl);
      }
    };

    searchInput.addEventListener('input', () => renderList(searchInput.value));
    renderList('');

    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.className = 'st-btn';
    showAllBtn.textContent = this.t('showAllColumns');
    showAllBtn.addEventListener('click', () => {
      for (const col of this.callbacks.getAllColumns()) {
        if (!isUtilityColumn(col) && col.hide) {
          this.callbacks.onSetColumnVisible(col.colId, true);
        }
      }
      renderList(searchInput.value);
    });

    actions.append(showAllBtn, resetBtn);
    wrap.append(searchInput, listEl, actions);

    this.openPopover(trigger, wrap, { role: 'dialog', label: this.t('columns') });
    this.focusPopover(searchInput);
  }

  /**
   * The column menu, anchored to `trigger` (the column's menu button). With `returnTo: 'cell'`
   * (opened with Alt+ArrowDown on the header cell) focus returns to the cell when it closes,
   * also from the filter its Filter… item opens.
   */
  private openColumnMenuPopover(
    col: ResolvedColDef<TData, unknown>,
    trigger: HTMLElement,
    returnTo?: HeaderControlRole,
  ): void {
    const wrap = document.createElement('div');
    wrap.className = 'st-menu-list';

    // The menu is named "Column actions for <column>"; a menu holds only items, groups and
    // separators, so the visual titles stay out of the accessibility tree
    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.setAttribute('aria-hidden', 'true');
    title.textContent = col.headerName;
    wrap.appendChild(title);

    const insights = this.callbacks.getColumnInsights(col.colId);
    if (insights && insights.rowCount > 0) {
      wrap.appendChild(this.createColumnInsights(insights));
    }

    /**
     * `pressed` makes it a menuitemradio, `disabledReason` disables it (shown as a note unless
     * empty). With `opensPopover` the item hands the shared popover over to the one it opens.
     */
    const addItem = (
      label: string,
      onClick: () => void,
      pressed?: boolean,
      disabledReason?: string,
      opensPopover = false,
    ) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-menu-item';
      const text = document.createElement('span');
      text.className = 'st-menu-item-label';
      text.textContent = label;
      btn.appendChild(text);
      // Arrow keys move between the items (wireMenuKeys); Tab leaves the menu
      btn.tabIndex = -1;
      if (pressed !== undefined) {
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', pressed ? 'true' : 'false');
      } else {
        btn.setAttribute('role', 'menuitem');
      }
      // A reason shows as a second line in the item (a tooltip never shows on touch, nor on
      // a disabled button in most browsers) and is part of its name; an empty one only disables
      if (disabledReason !== undefined) {
        btn.disabled = true;
        if (disabledReason) {
          const note = document.createElement('span');
          note.className = 'st-menu-item-note';
          note.textContent = disabledReason;
          btn.appendChild(note);
        }
      }
      btn.addEventListener('click', () => {
        if (opensPopover) {
          this.closePopover();
          onClick();
          return;
        }
        onClick();
        // Focus goes back to the menu button; most items render the header again, which
        // replaces it, so to the new one: a keyboard user carries on where they were
        this.closePopover(true);
      });
      wrap.appendChild(btn);
    };

    const addDivider = () => {
      const div = document.createElement('div');
      div.className = 'st-menu-divider';
      div.setAttribute('role', 'separator');
      wrap.appendChild(div);
    };

    // Sorting and filtering, as the header's own buttons do: the menu is a complete fallback
    // (on desktop those buttons show on hover), and the one way to drop a single column from
    // a multi-sort without cycling it
    if (col.sortable) {
      const sortModel = this.callbacks.getSortModel();
      const current = sortModel.find((s) => s.colId === col.colId);
      const announceSort = (sort: SortDirection | null) =>
        this.announce(
          sort
            ? this.t('sortedBy', {
                column: col.headerName,
                direction: this.t(sort === 'asc' ? 'sortAscending' : 'sortDescending'),
                count: this.callbacks.getFilteredRowCount(),
              })
            : this.t('sortCleared', { column: col.headerName }),
        );
      // A sorted column changes direction in place (a multi-sort keeps its order); an
      // unsorted one becomes the only sort, as a click on its header does
      const sortBy = (sort: SortDirection) => {
        if (current?.sort === sort) return;
        this.callbacks.onSetSortModel(
          current
            ? sortModel.map((s) => (s.colId === col.colId ? { ...s, sort } : s))
            : [{ colId: col.colId, sort }],
        );
        announceSort(sort);
      };
      addItem(this.t('menuSortAscending'), () => sortBy('asc'), current?.sort === 'asc');
      addItem(this.t('menuSortDescending'), () => sortBy('desc'), current?.sort === 'desc');
      addItem(
        this.t('menuClearSort'),
        () => {
          this.callbacks.onSetSortModel(sortModel.filter((s) => s.colId !== col.colId));
          announceSort(null);
        },
        undefined,
        current ? undefined : '',
      );
    }
    if (resolveColumnFilterType(col)) {
      // The filter opens from the column's funnel when it shows, so Escape, Apply and Clear
      // return focus there, as when it opens from the funnel itself
      const openFilter = () => {
        const funnel = this.headerCellFor(col.colId)?.querySelector<HTMLElement>(
          HEADER_CONTROL_SELECTORS.filter,
        );
        // A narrow header on a touch screen folds the funnel away: the menu button stands in
        const shown = funnel && getComputedStyle(funnel).display !== 'none';
        this.openFilterPopover(col, shown ? funnel : trigger, returnTo);
      };
      addItem(this.t('menuFilter'), openFilter, undefined, undefined, true);
      if (this.callbacks.getFilterModel()[col.colId]) {
        addItem(this.t('menuClearFilter'), () =>
          this.callbacks.onColumnFilterChange(col.colId, null),
        );
      }
    }
    // The header's expand/collapse-all chevron is not a tab stop: its keyboard way in
    if (
      this.callbacks.getTreeExpandAllControl()?.header &&
      col.colId === this.callbacks.getTreeColumnId()
    ) {
      const { expandable, allExpanded } = this.callbacks.getTreeExpandAllState();
      if (expandable) {
        addItem(this.t(allExpanded ? 'collapseAll' : 'expandAll'), () => {
          if (allExpanded) this.callbacks.onCollapseAllTreeNodes();
          else this.callbacks.onExpandAllTreeNodes();
        });
      }
    }
    if (wrap.querySelector('.st-menu-item')) addDivider();

    // Moving from the keyboard: one place left or right, within the column's own zone
    if (col.movable && !isUtilityColumn(col)) {
      const flat = this.callbacks.getDisplayedColumnsFlat();
      const idx = flat.findIndex((c) => c.colId === col.colId);
      const current = flat.map((c) => c.colId);
      const changes = (toIndex: number) => {
        const preview = this.callbacks.previewColumnMove(col.colId, toIndex, undefined);
        return preview?.order.some((id, i) => id !== current[i]) ?? false;
      };
      const move = (toIndex: number) => {
        this.callbacks.onMoveColumn(col.colId, toIndex, undefined);
        const order = this.callbacks.getDisplayedColumnsFlat();
        this.announce(
          this.t('columnMovedTo', {
            column: col.headerName,
            position: order.findIndex((c) => c.colId === col.colId) + 1,
            count: order.length,
          }),
        );
      };
      const canLeft = idx > 0 && changes(idx - 1);
      const canRight = idx >= 0 && changes(idx + 1);
      addItem(this.t('moveColumnLeft'), () => move(idx - 1), undefined, canLeft ? undefined : '');
      addItem(this.t('moveColumnRight'), () => move(idx + 1), undefined, canRight ? undefined : '');
      addDivider();
    }

    // Generated pivot columns come and go with the pivot: they cannot be pinned or hidden
    const generated = col.pivotRole !== undefined;
    if (!generated) {
      // Pinning has no visible effect while the grid is too narrow to show pinned zones
      const pinBlocked = this.callbacks.isPinningCollapsed() ? this.t('pinTooNarrow') : undefined;
      addItem(
        this.t('pinLeft'),
        () => this.callbacks.onPinColumn(col.colId, 'left'),
        col.pinned === 'left',
        pinBlocked,
      );
      addItem(
        this.t('pinRight'),
        () => this.callbacks.onPinColumn(col.colId, 'right'),
        col.pinned === 'right',
        pinBlocked,
      );
      addItem(
        this.t('noPin'),
        () => this.callbacks.onPinColumn(col.colId, null),
        col.pinned === null,
        pinBlocked,
      );

      addDivider();
    }

    addItem(this.t('autoSizeColumn'), () => this.callbacks.onAutoSizeColumn(col.colId));
    addItem(this.t('fitAllColumns'), () => this.callbacks.onSizeColumnsToFit());

    if (!generated) {
      addDivider();
      addItem(this.t('hideColumn'), () => this.callbacks.onSetColumnVisible(col.colId, false));
    }

    // While the group bar shows, it changes the other columns: a menu keeps to its own column
    const groupBar = this.groupBarEl.hidden ? null : this.callbacks.getGroupBar();

    // Row grouping: "Group by" this column, and "Ungroup" for every grouped column that allows
    // it (grouped columns are usually hidden, so their own menus are out of reach)
    if (this.callbacks.canRowGroup()) {
      const groupIds = this.callbacks.getRowGroupColumnIds();
      const allCols = this.callbacks.getAllColumns();
      const ungroupable = groupIds
        .map((id) => allCols.find((c) => c.colId === id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c?.enableRowGroup))
        .filter((c) => !groupBar?.rows || c.colId === col.colId);
      const canGroupThis = col.enableRowGroup && !isUtilityColumn(col) && !col.rowGroup;
      if (canGroupThis || ungroupable.length > 0) {
        addDivider();
        if (canGroupThis) {
          addItem(this.t('groupBy', { column: col.headerName }), () =>
            this.callbacks.onSetRowGroupColumns([...groupIds, col.colId]),
          );
        }
        for (const grouped of ungroupable) {
          addItem(this.t('ungroup', { column: grouped.headerName }), () =>
            this.callbacks.onSetRowGroupColumns(groupIds.filter((id) => id !== grouped.colId)),
          );
        }
      }
    }

    // Pivoting: "Pivot by" this column (which turns pivot mode on). While pivoted the source
    // columns are hidden, so every menu lists "Pivot by" each column that can still be added,
    // "Stop pivoting by" every pivot column and "Leave pivot mode"
    if (this.callbacks.canRowGroup()) {
      const pivotMode = this.callbacks.isPivotMode();
      const pivotIds = this.callbacks.getPivotColumnIds();
      const allCols = this.callbacks.getAllColumns();
      const canPivot = (c: ResolvedColDef<TData, unknown>) =>
        Boolean(c.enablePivot) &&
        c.pivotRole === undefined &&
        !isUtilityColumn(c) &&
        !(pivotMode && pivotIds.includes(c.colId));
      const barPivot = Boolean(groupBar?.pivot);
      const addable =
        pivotMode && !barPivot ? allCols.filter(canPivot) : canPivot(col) ? [col] : [];
      const pivoted =
        pivotMode && !barPivot
          ? pivotIds
              .map((id) => allCols.find((c) => c.colId === id))
              .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c))
          : [];
      const offerLeave = pivotMode && !barPivot;
      if (addable.length > 0 || offerLeave) {
        addDivider();
        for (const target of addable) {
          addItem(this.t('pivotBy', { column: target.headerName }), () => {
            this.callbacks.onSetPivotColumns([
              ...pivotIds.filter((id) => id !== target.colId),
              target.colId,
            ]);
            this.callbacks.onSetPivotMode(true);
          });
        }
        for (const pivotCol of pivoted) {
          addItem(this.t('stopPivotBy', { column: pivotCol.headerName }), () =>
            this.callbacks.onSetPivotColumns(pivotIds.filter((id) => id !== pivotCol.colId)),
          );
        }
        if (offerLeave) {
          addItem(this.t('leavePivotMode'), () => this.callbacks.onSetPivotMode(false));
        }
      }
    }

    // Pivot mode shows only generated columns: showing a source column would change nothing
    // on screen, yet show it after pivot mode
    const hiddenCols = this.callbacks.isPivotMode()
      ? []
      : this.callbacks.getAllColumns().filter((c) => c.hide && !isUtilityColumn(c) && !c.pivotRole);
    if (hiddenCols.length > 0) {
      addDivider();
      const showTitle = document.createElement('div');
      showTitle.className = 'st-popover-title';
      showTitle.setAttribute('aria-hidden', 'true');
      showTitle.style.marginTop = '4px';
      showTitle.textContent = this.t('showHiddenColumns');
      wrap.appendChild(showTitle);
      for (const hidden of hiddenCols) {
        addItem(this.t('showColumn', { column: hidden.headerName }), () =>
          this.callbacks.onSetColumnVisible(hidden.colId, true),
        );
      }
    }

    wireMenuKeys(wrap, () => this.closePopover(true));
    this.openPopover(
      trigger,
      wrap,
      { role: 'menu', label: this.t('columnActions', { column: columnAccessibleName(col) }) },
      returnTo,
    );
    this.focusPopover(enabledMenuItems(wrap)[0]);
  }

  /** Moves focus into the open popover: to `target`, else its first control, else itself. */
  private focusPopover(target: HTMLElement | null | undefined): void {
    const el =
      target ??
      this.popoverEl.querySelector<HTMLElement>(
        'input:not([hidden]):not(:disabled), select:not(:disabled), button:not(:disabled)',
      );
    if (el) {
      el.focus({ preventScroll: true });
    } else {
      this.popoverEl.tabIndex = -1;
      this.popoverEl.focus({ preventScroll: true });
    }
  }

  /** The column summary at the top of the column menu (`columnMenuInsights`). */
  private createColumnInsights(insights: ColumnInsights): HTMLElement {
    const box = document.createElement('div');
    box.className = 'st-column-insights';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', this.t('insightsLabel'));
    const line = (parts: string[]) => {
      const p = document.createElement('div');
      p.className = 'st-column-insights-line';
      p.textContent = parts.join(' · ');
      box.appendChild(p);
    };
    const counts = [
      this.t('insightsValues', { count: insights.rowCount - insights.emptyCount }),
      this.t('insightsDistinct', { count: insights.distinctCount }),
    ];
    if (insights.emptyCount > 0) {
      counts.push(this.t('insightsEmpty', { count: insights.emptyCount }));
    }
    line(counts);
    if (insights.min !== undefined && insights.max !== undefined) {
      const range = [`${this.t('insightsMin')} ${insights.min}`];
      if (insights.avg !== undefined) range.push(`${this.t('insightsAvg')} ${insights.avg}`);
      range.push(`${this.t('insightsMax')} ${insights.max}`);
      line(range);
    }
    if (insights.filtered) {
      const note = document.createElement('div');
      note.className = 'st-column-insights-note';
      note.textContent = this.t('insightsFiltered');
      box.appendChild(note);
    }
    return box;
  }

  /**
   * One condition of a text, number or date filter: an operator and its value(s). `read`
   * gives the condition, or `null` while it is incomplete.
   */
  private createFilterConditionRow(
    filterType: 'text' | 'number' | 'date',
    columnName: string,
    initial: TextFilterCondition | NumberFilterCondition | DateFilterCondition | undefined,
    isSecond: boolean,
  ): {
    el: HTMLElement;
    read: () => TextFilterCondition | NumberFilterCondition | DateFilterCondition | null;
  } {
    const el = document.createElement('div');
    el.className = 'st-filter-condition';
    el.setAttribute('role', 'group');
    el.setAttribute(
      'aria-label',
      isSecond ? this.t('filterSecondCondition') : this.t('filterTitle', { column: columnName }),
    );
    const operators: Array<[string, string]> =
      filterType === 'text'
        ? [
            ['contains', this.t('filterContains')],
            ['notContains', this.t('filterNotContains')],
            ['equals', this.t('filterEquals')],
            ['notEqual', this.t('filterTextNotEqual')],
            ['startsWith', this.t('filterStartsWith')],
            ['endsWith', this.t('filterEndsWith')],
            ['blank', this.t('filterBlank')],
            ['notBlank', this.t('filterNotBlank')],
          ]
        : filterType === 'number'
          ? [
              ['equals', this.t('filterEquals')],
              ['notEqual', this.t('filterNotEqual')],
              ['lessThan', this.t('filterLessThan')],
              ['lessThanOrEqual', this.t('filterLessThanOrEqual')],
              ['greaterThan', this.t('filterGreaterThan')],
              ['greaterThanOrEqual', this.t('filterGreaterThanOrEqual')],
              ['inRange', this.t('filterInRange')],
              ['blank', this.t('filterBlank')],
              ['notBlank', this.t('filterNotBlank')],
            ]
          : [
              ['equals', this.t('filterEquals')],
              ['before', this.t('filterBefore')],
              ['after', this.t('filterAfter')],
              ['inRange', this.t('filterInRange')],
              ['blank', this.t('filterBlank')],
              ['notBlank', this.t('filterNotBlank')],
            ];
    const select = document.createElement('select');
    select.className = 'st-popover-select';
    for (const [op, lbl] of operators) {
      const opt = document.createElement('option');
      opt.value = op;
      opt.textContent = lbl;
      select.appendChild(opt);
    }
    select.value = initial?.operator ?? operators[0]![0];

    const makeInput = (placeholder: string, value: string) => {
      const input = document.createElement('input');
      input.className = 'st-popover-input';
      input.type = filterType === 'text' ? 'text' : filterType;
      if (filterType === 'number') input.step = 'any';
      if (placeholder) input.placeholder = placeholder;
      if (value) input.value = value;
      return input;
    };
    const [value1, value2] = conditionInputValues(filterType, initial);
    const input1 = makeInput(
      filterType === 'text'
        ? this.t('filterValuePlaceholder')
        : filterType === 'number'
          ? this.t('filterFromPlaceholder')
          : '',
      value1,
    );
    const input2 =
      filterType === 'text'
        ? null
        : makeInput(filterType === 'number' ? this.t('filterToPlaceholder') : '', value2);

    const sync = () => {
      const blank = select.value === 'blank' || select.value === 'notBlank';
      input1.hidden = blank;
      if (input2) input2.hidden = select.value !== 'inRange';
    };
    select.addEventListener('change', sync);
    sync();
    el.append(select, input1, ...(input2 ? [input2] : []));

    const read = () =>
      readFilterCondition(filterType, select.value, input1.value, input2?.value ?? '');
    return { el, read };
  }

  private openFilterPopover(
    col: ResolvedColDef<TData, unknown>,
    trigger: HTMLElement,
    returnTo?: HeaderControlRole,
  ): void {
    const filterType = resolveColumnFilterType(col);
    if (!filterType) return;

    const current = this.callbacks.getFilterModel()[col.colId];
    const form = document.createElement('form');
    form.className = 'st-popover-stack';

    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.textContent = this.t('filterTitle', { column: col.headerName });
    form.appendChild(title);

    let buildModel: () => ColumnFilterModel | null = () => null;

    if (filterType !== 'set') {
      // Two condition rows of the same kind, joined by AND / OR; the second shows once the
      // first is complete (or when the filter already has one)
      const prior =
        current && current.filterType === filterType
          ? (current as TextFilterModel | NumberFilterModel | DateFilterModel)
          : undefined;
      const first = this.createFilterConditionRow(filterType, col.headerName, prior, false);
      const second = this.createFilterConditionRow(
        filterType,
        col.headerName,
        prior?.condition2,
        true,
      );

      const joinGroup = document.createElement('div');
      joinGroup.className = 'st-filter-join';
      joinGroup.setAttribute('role', 'radiogroup');
      joinGroup.setAttribute('aria-label', this.t('filterJoinLabel'));
      const joinName = `st-filter-join-${col.colId}-${Math.random().toString(36).slice(2, 8)}`;
      const joinRadios = (['and', 'or'] as const).map((join) => {
        const label = document.createElement('label');
        label.className = 'st-filter-join-option';
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = joinName;
        radio.value = join;
        radio.checked = (prior?.join === 'or' ? 'or' : 'and') === join;
        const text = document.createElement('span');
        text.textContent = this.t(join === 'or' ? 'filterOr' : 'filterAnd');
        label.append(radio, text);
        joinGroup.appendChild(label);
        return radio;
      });

      const syncSecond = () => {
        const show = first.read() !== null || second.read() !== null;
        joinGroup.hidden = !show;
        second.el.hidden = !show;
      };
      first.el.addEventListener('input', syncSecond);
      first.el.addEventListener('change', syncSecond);
      syncSecond();

      form.append(first.el, joinGroup, second.el);
      buildModel = () => {
        const a = first.read();
        const b = second.el.hidden ? null : second.read();
        if (!a && !b) return null;
        if (!a || !b) return { ...(a ?? b)!, filterType } as ColumnFilterModel;
        const join = joinRadios[1]!.checked ? 'or' : 'and';
        return { ...a, filterType, join, condition2: b } as ColumnFilterModel;
      };
    } else if (filterType === 'set') {
      const distinct = this.callbacks.getDistinctValues(col.colId);
      const distinctSet = new Set(distinct);
      // Values that no longer occur in the data cannot be shown or toggled; ignore them
      const selectedSet = new Set<string>(
        current?.filterType === 'set' ? current.values.filter((v) => distinctSet.has(v)) : distinct,
      );
      const allSelected = () => distinct.every((v) => selectedSet.has(v));

      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'st-popover-input';
      searchInput.placeholder = this.t('searchValues');

      // Select all works on the values matching the search (all of them, also those past
      // the list cap); its checked and mixed state is computed over those values too
      const selectAllLabel = document.createElement('label');
      selectAllLabel.className = 'st-set-option';
      const selectAllCb = document.createElement('input');
      selectAllCb.type = 'checkbox';
      const selectAllText = document.createElement('span');
      selectAllText.textContent = this.t('selectAll');
      selectAllLabel.append(selectAllCb, selectAllText);

      const listEl = document.createElement('div');
      listEl.className = 'st-set-list';
      // The list shows SET_FILTER_LIST_CAP values at most; this says how many more match
      const moreNote = document.createElement('div');
      moreNote.className = 'st-popover-note st-set-more';
      moreNote.hidden = true;

      let matching: readonly string[] = distinct;
      let matchingQuery = '';
      const syncSelectAll = () => {
        let selected = 0;
        for (const v of matching) if (selectedSet.has(v)) selected++;
        selectAllCb.disabled = matching.length === 0;
        selectAllCb.checked = matching.length > 0 && selected === matching.length;
        selectAllCb.indeterminate = selected > 0 && selected < matching.length;
      };
      const matchesFor = (query: string) => {
        const q = query.trim().toLowerCase();
        if (q !== matchingQuery) {
          // By the text the value shows (a translated boolean or blank label), not its key
          matching = q
            ? distinct.filter((v) => this.setValueLabel(col, v).toLowerCase().includes(q))
            : distinct;
          matchingQuery = q;
        }
        return matching;
      };

      const renderOptions = (query: string) => {
        listEl.replaceChildren();
        const matches = matchesFor(query);
        const shown = Math.min(matches.length, SET_FILTER_LIST_CAP);
        for (let i = 0; i < shown; i++) {
          const val = matches[i]!;
          const lbl = document.createElement('label');
          lbl.className = 'st-set-option';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = selectedSet.has(val);
          cb.addEventListener('change', () => {
            if (cb.checked) selectedSet.add(val);
            else selectedSet.delete(val);
            syncSelectAll();
          });
          const txt = document.createElement('span');
          txt.textContent = this.setValueLabel(col, val);
          lbl.append(cb, txt);
          listEl.appendChild(lbl);
        }
        const hiddenCount = matches.length - shown;
        moreNote.hidden = hiddenCount === 0;
        moreNote.textContent =
          hiddenCount > 0
            ? this.t('setFilterRefineSearch', { count: hiddenCount.toLocaleString() })
            : '';
        syncSelectAll();
      };

      // Typing rebuilds the list once it pauses, not on every keystroke
      let searchTimer: ReturnType<typeof setTimeout> | null = null;
      const cancelSearch = () => {
        if (searchTimer !== null) clearTimeout(searchTimer);
        searchTimer = null;
      };

      selectAllCb.addEventListener('change', () => {
        // The search as typed, also when its list has not caught up yet
        cancelSearch();
        const matches = matchesFor(searchInput.value);
        for (const v of matches) {
          if (selectAllCb.checked) selectedSet.add(v);
          else selectedSet.delete(v);
        }
        renderOptions(searchInput.value);
      });

      searchInput.addEventListener('input', () => {
        cancelSearch();
        searchTimer = setTimeout(() => {
          searchTimer = null;
          // The popover was closed (Clear, Escape) or the grid destroyed meanwhile
          if (!listEl.isConnected) return;
          renderOptions(searchInput.value);
        }, SET_FILTER_SEARCH_DEBOUNCE_MS);
      });
      form.addEventListener('submit', cancelSearch);
      renderOptions('');

      form.append(searchInput, selectAllLabel, listEl, moreNote);
      buildModel = () => {
        if (allSelected()) return null;
        return { filterType: 'set', values: distinct.filter((v) => selectedSet.has(v)) };
      };
    }

    const actions = document.createElement('div');
    actions.className = 'st-popover-actions';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'st-btn';
    clearBtn.textContent = this.t('clearFilter');
    // Apply and Clear render the header again, which replaces the filter button: focus goes
    // to the new one (after the popover closed), so a keyboard user keeps their place. Opened
    // from the floating set select (its More… option), focus goes back to that select.
    const fromFloating = trigger.classList.contains('st-floating-select');
    const restoreFocus = () => {
      const floating = fromFloating ? this.floatingControls.get(col.colId) : undefined;
      if (floating?.isConnected) floating.focus({ preventScroll: true });
      else this.restoreHeaderFocus(col.colId, returnTo ?? 'filter');
    };
    clearBtn.addEventListener('click', () => {
      this.callbacks.onColumnFilterChange(col.colId, null);
      this.closePopover();
      restoreFocus();
    });

    const applyBtn = document.createElement('button');
    applyBtn.type = 'submit';
    applyBtn.className = 'st-btn st-btn-primary';
    applyBtn.textContent = this.t('applyFilter');

    actions.append(clearBtn, applyBtn);
    form.appendChild(actions);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.callbacks.onColumnFilterChange(col.colId, buildModel());
      this.closePopover();
      restoreFocus();
    });

    this.openPopover(trigger, form, { role: 'dialog', label: title.textContent ?? '' }, returnTo);
    // The first condition's value box (a set filter's search), so typing filters at once;
    // its operator while the value box is hidden (blank, not blank)
    const firstBox = form.querySelector<HTMLElement>('.st-filter-condition') ?? form;
    this.focusPopover(
      [...firstBox.querySelectorAll<HTMLInputElement>('input.st-popover-input')].find(
        (input) => !input.closest('[hidden]'),
      ) ?? firstBox.querySelector<HTMLSelectElement>('select'),
    );
  }

  /**
   * Destroys a mounted user or framework component (cell renderer, editor, detail). A
   * destroy() that throws is logged with the row and column it belonged to, and teardown
   * carries on: one broken component must not keep the others mounted.
   *
   * @param key A cell's handle key (`rowId` U+0001 `colId`), or the row id of a detail.
   */
  private safeDestroy(
    handle: { destroy(): void },
    kind: 'cell' | 'editor' | 'detail',
    key?: string,
  ): void {
    try {
      handle.destroy();
    } catch (err) {
      const [rowId, colId] = key?.split('\u0001') ?? [];
      console.error(
        `[stramien] A ${kind} component threw an error while being destroyed`,
        colId === undefined ? { rowId } : { rowId, colId },
        err,
      );
    }
  }

  private destroyMountedComponents(): void {
    for (const [key, handle] of this.mountedHandleMap) this.safeDestroy(handle, 'cell', key);
    this.mountedHandleMap.clear();

    // Details through their rows first, so a failing destroy is logged with its row id
    for (const entry of this.rowPool.values()) {
      if (!entry.detailHandle) continue;
      this.safeDestroy(entry.detailHandle, 'detail', entry.rowId);
      this.mountedDetailHandles.delete(entry.detailHandle);
      entry.detailHandle = null;
    }
    for (const handle of this.mountedDetailHandles) this.safeDestroy(handle, 'detail');
    this.mountedDetailHandles.clear();

    // Kept for the panels of the next render
    this.detailResizeObserver?.disconnect();
    for (const el of this.renderedDetailEls) {
      el.remove();
    }
    this.renderedDetailEls = [];
    this.rowPool.clear();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearFindRanges();
    this.endFillDrag();
    if (this.findDebounceTimer) clearTimeout(this.findDebounceTimer);
    // Drop an open editor without committing: removing it would fire blur → commit
    this.editingCell?.suspend();
    if (this.scrollRafId !== null) cancelAnimationFrame(this.scrollRafId);
    if (this.nearEndRafId !== null) cancelAnimationFrame(this.nearEndRafId);
    if (this.rangeSummaryRafId !== null) cancelAnimationFrame(this.rangeSummaryRafId);
    if (this.hScrollLeaderTimer !== null) clearTimeout(this.hScrollLeaderTimer);
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    if (this.exportStatusTimer) clearTimeout(this.exportStatusTimer);
    for (const timer of this.floatingDebounceTimers.values()) clearTimeout(timer);
    this.floatingDebounceTimers.clear();
    // Gestures in progress stop their frame loops and timers and fire no callback
    for (const cancelGesture of [...this.activeGestures]) cancelGesture();
    this.activeGestures.clear();
    this.closeContextMenu(false);
    // Every window and document listener, those of gestures and the context menu included
    this.lifetime.abort();
    this.syncFilterDrawerModal(false);
    this.filterPanel?.destroy();
    this.resizeObserver?.disconnect();
    this.removePageScrollListeners();
    this.destroyMountedComponents();
    this.detailResizeObserver = null;
    this.pageLayout = null;
    this.host.replaceChildren();
  }
}
