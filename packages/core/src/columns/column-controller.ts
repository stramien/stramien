import {
  type AggFunc,
  type AutoGroupColumnDef,
  type BuiltInAggFunc,
  type ColDef,
  type ColumnDefItem,
  type ColumnStateItem,
  type HeaderGroupMeta,
  isColGroupDef,
  type PinnedDirection,
  type ResolvedColDef,
  type ResponsivePinningConfig,
  type RowSelectionConfig,
} from '../api/types.js';
import { buildGroupColumn } from '../pipeline/pivot.js';
import { isUtilityColumn } from './utility-columns.js';

export const SELECTION_COL_ID = '__st_selection__';
export const DETAIL_COL_ID = '__st_detail__';
export const ROW_NUMBER_COL_ID = '__st_row_number__';
/** The automatic group column of row grouping (`GridOptions.autoGroupColumn`). */
export const AUTO_GROUP_COL_ID = '__st_auto_group__';

const DEFAULT_COL_WIDTH = 160;
const DEFAULT_MIN_WIDTH = 64;
const DEFAULT_MAX_WIDTH = 2000;
const SELECTION_COL_WIDTH = 44;
const DETAIL_COL_WIDTH = 40;

export function humanizeField(field: string): string {
  if (!field) return '';
  return field
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_.-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

/**
 * The column's name for screen readers: its header, else (a header left empty, such as an
 * icon column's) a name from its field, else its id. Visible text keeps `headerName`.
 */
export function columnAccessibleName(col: {
  headerName: string;
  field?: string;
  colId: string;
}): string {
  return col.headerName.trim() || (col.field ? humanizeField(col.field) : '') || col.colId;
}

export interface ColumnZones<TData> {
  left: ResolvedColDef<TData, unknown>[];
  center: ResolvedColDef<TData, unknown>[];
  right: ResolvedColDef<TData, unknown>[];
}

export interface HeaderGroupCellSpan {
  groupId: string | null;
  headerName: string;
  headerClass?: string | string[];
  width: number;
  colIds: string[];
}

export interface HeaderGroupRowZones {
  left: HeaderGroupCellSpan[];
  center: HeaderGroupCellSpan[];
  right: HeaderGroupCellSpan[];
}

/**
 * Whole-pixel widths that add up to `total`, proportional to `weight` within each column's
 * `min` and `max`. Columns that hit a limit are fixed there and the rest of the space is
 * spread over the others again, until none hits one; rounding leftovers go to the columns
 * with the largest remainders. When the limits make `total` impossible, every column ends
 * at the limit it hit.
 */
export function distributeWidths(
  cols: ReadonlyArray<{ weight: number; min: number; max: number }>,
  total: number,
): number[] {
  const out = new Array<number>(cols.length).fill(0);
  let free = cols.map((_, i) => i);
  let space = total;
  for (;;) {
    const weight = free.reduce((sum, i) => sum + Math.max(0, cols[i]!.weight), 0);
    const share = (i: number) =>
      weight > 0 ? (Math.max(0, cols[i]!.weight) / weight) * space : space / free.length;
    const clamped = free.filter((i) => {
      const ideal = share(i);
      return ideal < cols[i]!.min || ideal > cols[i]!.max;
    });
    if (clamped.length === 0) break;
    for (const i of clamped) {
      out[i] = share(i) < cols[i]!.min ? cols[i]!.min : cols[i]!.max;
      space -= out[i]!;
    }
    free = free.filter((i) => !clamped.includes(i));
    if (free.length === 0) return out;
  }
  const exact = free.map((i) => {
    const weight = free.reduce((sum, j) => sum + Math.max(0, cols[j]!.weight), 0);
    return weight > 0 ? (Math.max(0, cols[i]!.weight) / weight) * space : space / free.length;
  });
  // A tiny epsilon keeps an exact fit (a repeated fit) from losing a pixel to float error
  const floors = exact.map((x) => Math.floor(x + 1e-6));
  let leftover = Math.round(space - floors.reduce((a, b) => a + b, 0));
  const byRemainder = exact
    .map((x, k) => ({ k, rest: x - floors[k]! }))
    .sort((a, b) => b.rest - a.rest || a.k - b.k);
  for (const { k } of byRemainder) {
    if (leftover <= 0) break;
    const i = free[k]!;
    if (floors[k]! + 1 > cols[i]!.max) continue;
    floors[k]!++;
    leftover--;
  }
  free.forEach((i, k) => {
    out[i] = floors[k]!;
  });
  return out;
}

export class ColumnController<TData = Record<string, unknown>> {
  private columns: ResolvedColDef<TData, unknown>[] = [];
  private manualWidths = new Set<string>();
  /** `fitColumns`: the columns fill the width, except the ones in `userWidths`. */
  private fitColumns = false;
  /**
   * Columns the user (or `setColumnWidth`) resized: `fitColumns` keeps their width and fits
   * the others around them. Cleared by resetUserState().
   */
  private userWidths = new Set<string>();
  /** Each column's width as defined, before user changes: the weights of `fitColumns`. */
  private baseWidths = new Map<string, number>();
  /**
   * The narrowest `fitColumns` makes each column: its defined width, or its `minWidth` when
   * it has no width of its own. Columns only grow to fill; when they don't fit, the grid scrolls.
   */
  private fitFloors = new Map<string, number>();
  private viewportWidth = 0;
  private responsivePinning: Required<ResponsivePinningConfig> = {
    enabled: true,
    minCenterWidth: 220,
  };
  private pinningCollapsed = false;
  /** `cardLayout`: cards have no pinned zones. */
  private forcePinningCollapsed = false;
  /**
   * Column changes made by the user or through the API (resize, pin, hide, move, applyState).
   * They are re-applied when column definitions are replaced, so passing a new columnDefs
   * array with the same columns does not reset the layout. Cleared by resetUserState().
   */
  private userOverrides = new Map<
    string,
    { width?: number; pinned?: PinnedDirection; hide?: boolean }
  >();
  private userOrder: string[] | null = null;

  /**
   * Row grouping set through the API, the column menu or applyState. Like the overrides above
   * it survives new column definitions, unless those change their own grouping
   * (`declaredRowGroupKey`). Cleared by resetUserState().
   */
  private userRowGroup: string[] | null = null;
  /** Grouping declared by the column definitions (`rowGroup` / `rowGroupIndex`). */
  private declaredRowGroup: string[] = [];
  private declaredRowGroupKey = '';
  /** The configured grouping: `userRowGroup` or else `declaredRowGroup`, existing columns only. */
  private rowGroupIds: string[] = [];
  /** False while grouping cannot apply (tree data, server-side row model). */
  private rowGroupEnabled = true;
  private hideGroupedColumns = true;
  /** Columns hidden because the rows are grouped by them (`groupHideGroupedColumns`). */
  private groupHidden = new Set<string>();
  /** Pivot columns set through the API or menus; `null` uses the definitions. */
  private userPivot: string[] | null = null;
  /** Pivot columns declared by the column definitions (`pivot` / `pivotIndex`). */
  private declaredPivot: string[] = [];
  private declaredPivotKey = '';
  /** The configured pivot columns: `userPivot` or else `declaredPivot`, existing columns only. */
  private pivotIds: string[] = [];
  /**
   * Value columns changed through the API or the group bar: the aggFunc a column uses instead
   * of its definition's, `null` for none. Like the overrides above it survives new definitions,
   * unless those change the column's own aggFunc. Cleared by resetUserState().
   */
  private userAggFunc = new Map<string, AggFunc<TData> | null>();
  /** Each column's aggFunc as its definition gives it (a key: the name, or `fn`). */
  private declaredAggKey = new Map<string, string>();
  private declaredAgg = new Map<string, AggFunc<TData> | undefined>();
  /** Pivot mode in effect: only the generated columns are displayed. */
  private pivotActive = false;
  /** The columns pivot mode generates (group column, totals, result columns), in order. */
  private pivotGenerated: ResolvedColDef<TData, unknown>[] = [];
  /** Explicit colIds already warned about as used by more than one column (once per id). */
  private duplicateColIdsWarned = new Set<string>();
  /** `autoGroupColumn`: off with `false`, otherwise its settings. */
  private autoGroupConfig: AutoGroupColumnDef | null = {};
  /** `treeColumnId`: while it is displayed and not grouped, the automatic column stays away. */
  private treeColumnId: string | undefined;
  private autoGroupKeyLabel: (key: string, level: number) => string = (key) => key;
  /**
   * The automatic group column while rows are configured to group (and it is on). It sits after
   * the utility columns; isDisplayed() shows it only while it is in effect.
   */
  private autoGroupCol: ResolvedColDef<TData, unknown> | null = null;
  /** The width that fits the group keys (setAutoGroupContentWidth), `0` before it is known. */
  private autoGroupContentWidth = 0;
  /**
   * A width for the automatic group column restored from column state before the column
   * exists (state is applied before its grouping); used when the column is created.
   */
  private pendingAutoGroupWidth: number | null = null;

  /**
   * Configures the automatic group column of row grouping: `autoGroupColumn`, `treeColumnId`
   * and the text a group key shows at a level (`(Blank)` and boolean keys translated).
   */
  setAutoGroupConfig(
    config: boolean | AutoGroupColumnDef | undefined,
    treeColumnId: string | undefined,
    keyLabel: (key: string, level: number) => string,
  ): void {
    this.autoGroupConfig =
      config === false ? null : typeof config === 'object' && config !== null ? config : {};
    this.treeColumnId = treeColumnId;
    this.autoGroupKeyLabel = keyLabel;
    this.refreshAutoGroup();
    // A new treeColumnId can show or hide the column without adding or dropping it
    this.relayout();
  }

  /**
   * Whether the automatic group column shows the hierarchy: row grouping applies outside pivot
   * mode, and `treeColumnId` is unset, not displayed or itself grouped.
   */
  isAutoGroupInEffect(): boolean {
    if (!this.autoGroupCol || this.pivotActive) return false;
    const groupIds = this.getActiveRowGroupColumnIds();
    if (groupIds.length === 0) return false;
    const treeId = this.treeColumnId;
    if (!treeId || groupIds.includes(treeId)) return true;
    const tree = this.getColumn(treeId);
    return !tree || this.isSystemColumn(tree) || !this.isDisplayed(tree);
  }

  /**
   * The width that fits the group keys, used unless `autoGroupColumn.width` or the user sets
   * one. Returns true when the column's width changed.
   */
  setAutoGroupContentWidth(width: number): boolean {
    this.autoGroupContentWidth = Math.max(0, Math.round(width));
    const col = this.autoGroupCol;
    if (!col) return false;
    const before = col.width;
    this.applyAutoGroupWidth(col);
    if (col.width === before) return false;
    this.relayout();
    return true;
  }

  private applyAutoGroupWidth(col: ResolvedColDef<TData, unknown>): void {
    const fixed = this.autoGroupConfig?.width;
    if (this.pendingAutoGroupWidth !== null) {
      this.setUserAutoGroupWidth(col, this.pendingAutoGroupWidth);
      return;
    }
    if (this.userWidths.has(col.colId) || this.manualWidths.has(col.colId)) return;
    const width =
      typeof fixed === 'number' && Number.isFinite(fixed) && fixed > 0
        ? fixed
        : this.autoGroupContentWidth || col.width;
    col.width = Math.round(Math.min(col.maxWidth, Math.max(col.minWidth, width)));
    this.baseWidths.set(col.colId, col.width);
  }

  /** Gives the automatic group column a width the user chose, as `setColumnWidth` does. */
  private setUserAutoGroupWidth(col: ResolvedColDef<TData, unknown>, width: number): void {
    this.pendingAutoGroupWidth = null;
    col.width = Math.round(Math.min(col.maxWidth, Math.max(col.minWidth, width)));
    this.manualWidths.add(col.colId);
    this.userWidths.add(col.colId);
  }

  /**
   * Creates, updates or drops the automatic group column: it exists while row grouping applies
   * outside pivot mode (and it is on), right after the utility columns.
   */
  private refreshAutoGroup(): boolean {
    const config = this.autoGroupConfig;
    const groupCols = this.getActiveRowGroupColumnIds()
      .map((id) => this.getColumn(id))
      .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
    const rest = this.columns.filter((c) => c.colId !== AUTO_GROUP_COL_ID);
    if (!config || groupCols.length === 0 || this.pivotActive) {
      if (this.autoGroupCol) {
        this.columns = rest;
        this.autoGroupCol = null;
        this.manualWidths.delete(AUTO_GROUP_COL_ID);
        this.userWidths.delete(AUTO_GROUP_COL_ID);
        return true;
      }
      return false;
    }
    const added = !this.autoGroupCol;
    const headerName = config.headerName ?? groupCols.map((c) => c.headerName).join(' › ');
    const col =
      this.autoGroupCol ??
      buildGroupColumn<TData>(AUTO_GROUP_COL_ID, headerName, (key, level) =>
        this.autoGroupKeyLabel(key, level),
      );
    col.headerName = headerName;
    // Exports write the data rows, where it is blank; the grouped columns carry the keys
    col.suppressCsvExport = true;
    const minWidth = config.minWidth;
    col.minWidth =
      typeof minWidth === 'number' && Number.isFinite(minWidth) && minWidth > 0
        ? Math.round(minWidth)
        : 80;
    col.maxWidth = Math.max(col.minWidth, 1000);
    this.autoGroupCol = col;
    this.applyAutoGroupWidth(col);
    let at = 0;
    while (at < rest.length && isUtilityColumn(rest[at]!)) at++;
    rest.splice(at, 0, col);
    this.columns = rest;
    return added;
  }

  /** Warns (once per id) that two column definitions ask for the same explicit colId. */
  private warnDuplicateColId(colId: string): void {
    if (this.duplicateColIdsWarned.has(colId)) return;
    this.duplicateColIdsWarned.add(colId);
    console.warn(
      `Stramien: more than one column definition uses colId "${colId}". The first keeps it; the others get a suffix (${colId}_1, ...). Give each column a unique colId.`,
    );
  }

  /** Forget user column changes; the next setColumnDefs uses the definitions as written. */
  resetUserState(): void {
    this.userOverrides.clear();
    this.userWidths.clear();
    this.pendingAutoGroupWidth = null;
    this.userOrder = null;
    this.userRowGroup = null;
    this.userPivot = null;
    this.userAggFunc.clear();
  }

  /**
   * Makes a column a value column with this aggFunc, or (`null`) stops it aggregating, until
   * resetUserState() or definitions that change the column's aggFunc. Returns true when the
   * column's aggFunc changed.
   */
  setColumnAggFunc(colId: string, aggFunc: AggFunc<TData> | null): boolean {
    const col = this.getColumn(colId);
    if (!col || this.isSystemColumn(col) || col.pivotRole !== undefined) return false;
    const next = aggFunc ?? undefined;
    if (col.aggFunc === next) return false;
    if (next === this.declaredAgg.get(colId)) this.userAggFunc.delete(colId);
    else this.userAggFunc.set(colId, aggFunc);
    col.aggFunc = next;
    return true;
  }

  /** The columns with an aggFunc, in column order. */
  getValueColumnIds(): string[] {
    return this.columns
      .filter((c) => !this.isSystemColumn(c) && c.pivotRole === undefined && c.aggFunc)
      .map((c) => c.colId);
  }

  /** Re-applies the aggFunc overrides to freshly resolved columns. */
  private applyAggFuncOverrides(resolved: ResolvedColDef<TData, unknown>[]): void {
    const keyOf = (f: AggFunc<TData> | undefined) =>
      f === undefined ? '' : typeof f === 'function' ? 'fn' : f;
    const seen = new Set<string>();
    for (const col of resolved) {
      if (this.isSystemColumn(col)) continue;
      seen.add(col.colId);
      const key = keyOf(col.aggFunc);
      const before = this.declaredAggKey.get(col.colId);
      // The definition changed the column's aggFunc: it wins over an earlier override
      if (before !== undefined && before !== key) this.userAggFunc.delete(col.colId);
      this.declaredAggKey.set(col.colId, key);
      this.declaredAgg.set(col.colId, col.aggFunc);
      if (this.userAggFunc.has(col.colId)) {
        col.aggFunc = this.userAggFunc.get(col.colId) ?? undefined;
      }
    }
    for (const id of [...this.declaredAggKey.keys()]) {
      if (seen.has(id)) continue;
      this.declaredAggKey.delete(id);
      this.declaredAgg.delete(id);
      this.userAggFunc.delete(id);
    }
  }

  /**
   * Whether a column is on screen: not hidden by the user and not hidden by grouping. In pivot
   * mode only the generated pivot columns are.
   */
  private rowNumbers: { width?: number } | null = null;
  private rowNumberDigits = 2;

  /** Turns the row number column on or off, for the next setColumnDefs. */
  setRowNumbers(config: boolean | { width?: number } | undefined): void {
    this.rowNumbers = config ? (typeof config === 'object' ? config : {}) : null;
  }

  /** The digits of the highest row number. Returns true when the column's width changed. */
  setRowNumberDigits(digits: number): boolean {
    const next = Math.max(2, digits);
    if (next === this.rowNumberDigits) return false;
    this.rowNumberDigits = next;
    const col = this.columns.find((c) => c.isRowNumberColumn);
    if (!col || this.rowNumbers?.width) return false;
    const width = this.rowNumberWidth();
    if (width === col.width) return false;
    col.width = width;
    col.minWidth = width;
    col.maxWidth = width;
    return true;
  }

  private rowNumberWidth(): number {
    const fixed = this.rowNumbers?.width;
    if (fixed && fixed > 0) return Math.round(fixed);
    // About 8px a digit at the default font size, plus the cell padding
    return Math.max(44, 26 + this.rowNumberDigits * 8);
  }

  private isDisplayed(col: ResolvedColDef<TData, unknown>): boolean {
    if (col.isRowNumberColumn) return true;
    if (col === this.autoGroupCol) return this.isAutoGroupInEffect();
    if (this.pivotActive) return col.pivotRole !== undefined && !col.hide;
    return !col.hide && !this.groupHidden.has(col.colId) && col.pivotRole === undefined;
  }

  /**
   * Pivots by these columns (outermost first) until resetUserState() or definitions that
   * change their pivot columns. Returns true when they changed.
   */
  setPivotColumns(colIds: string[]): boolean {
    const before = this.pivotIds.join('\u0001');
    this.userPivot = this.validRowGroupIds(colIds);
    this.refreshPivot();
    return this.pivotIds.join('\u0001') !== before;
  }

  /** The configured pivot columns, outermost first, even outside pivot mode. */
  getPivotColumnIds(): string[] {
    return [...this.pivotIds];
  }

  /**
   * Turns pivot mode's column display on or off; off drops the generated columns. Returns true
   * when it changed.
   */
  setPivotActive(active: boolean): boolean {
    if (active === this.pivotActive) return false;
    this.pivotActive = active;
    // Pivot mode has its own group column; the automatic one comes back after it
    this.refreshAutoGroup();
    if (!active) this.setPivotGeneratedColumns([]);
    else this.relayout();
    return true;
  }

  isPivotActive(): boolean {
    return this.pivotActive;
  }

  /**
   * Replaces the generated pivot columns. A column that is generated again keeps the width the
   * user gave it.
   */
  setPivotGeneratedColumns(cols: ResolvedColDef<TData, unknown>[]): void {
    const widths = new Map(
      this.pivotGenerated
        .filter((c) => this.manualWidths.has(c.colId))
        .map((c) => [c.colId, c.width] as const),
    );
    for (const col of cols) {
      const w = widths.get(col.colId);
      if (w !== undefined) col.width = w;
      this.baseWidths.set(col.colId, col.width);
    }
    this.columns = [
      ...this.columns.filter((c) => c.pivotRole === undefined || c === this.autoGroupCol),
      ...cols,
    ];
    this.pivotGenerated = cols;
    this.relayout();
  }

  getPivotGeneratedColumns(): ResolvedColDef<TData, unknown>[] {
    return this.pivotGenerated;
  }

  private relayout(): void {
    if (this.viewportWidth > 0) this.applyFlexWidths(this.viewportWidth);
    this.updatePinningCollapse();
  }

  /** Re-derives the pivot columns and mirrors them on the columns' `pivot` / `pivotIndex`. */
  private refreshPivot(): void {
    this.pivotIds = this.validRowGroupIds(this.userPivot ?? this.declaredPivot);
    for (const col of this.columns) {
      if (this.isSystemColumn(col)) continue;
      const idx = this.pivotIds.indexOf(col.colId);
      col.pivot = idx >= 0;
      col.pivotIndex = idx >= 0 ? idx : undefined;
    }
  }

  /**
   * Sets whether row grouping can apply and whether grouped columns are hidden. Returns true
   * when the displayed columns changed.
   */
  setRowGroupEnv(enabled: boolean, hideGroupedColumns: boolean): boolean {
    this.rowGroupEnabled = enabled;
    this.hideGroupedColumns = hideGroupedColumns;
    return this.refreshRowGroups(true);
  }

  /**
   * Groups by these columns (outermost first) until resetUserState() or definitions that
   * change their grouping. Returns true when the grouping changed.
   */
  setRowGroupColumns(colIds: string[]): boolean {
    const before = this.rowGroupIds.join('\u0001');
    this.userRowGroup = this.validRowGroupIds(colIds);
    this.refreshRowGroups(true);
    return this.rowGroupIds.join('\u0001') !== before;
  }

  /** The configured group columns, outermost first, even while grouping cannot apply. */
  getRowGroupColumnIds(): string[] {
    return [...this.rowGroupIds];
  }

  /** The group columns in effect: none while grouping cannot apply. */
  getActiveRowGroupColumnIds(): string[] {
    return this.rowGroupEnabled ? this.rowGroupIds : [];
  }

  /** True when a column is hidden only because the rows are grouped by it. */
  isGroupHidden(colId: string): boolean {
    return this.groupHidden.has(colId);
  }

  private validRowGroupIds(colIds: readonly string[]): string[] {
    const out: string[] = [];
    for (const id of colIds) {
      const col = this.getColumn(id);
      if (!col || this.isSystemColumn(col) || out.includes(id)) continue;
      out.push(id);
    }
    return out;
  }

  /**
   * Re-derives the configured grouping and the columns it hides, and mirrors it on the
   * resolved columns' `rowGroup` / `rowGroupIndex`. Returns true when the hidden set changed.
   */
  private refreshRowGroups(relayout: boolean): boolean {
    this.rowGroupIds = this.validRowGroupIds(this.userRowGroup ?? this.declaredRowGroup);
    for (const col of this.columns) {
      if (this.isSystemColumn(col)) continue;
      const idx = this.rowGroupIds.indexOf(col.colId);
      col.rowGroup = idx >= 0;
      col.rowGroupIndex = idx >= 0 ? idx : undefined;
    }
    const autoChanged = this.refreshAutoGroup();
    let nextHidden =
      this.rowGroupEnabled && this.hideGroupedColumns ? this.rowGroupIds : ([] as string[]);
    // Never hide every column: when all displayed data columns are grouped, keep them visible
    // (the first one then shows the hierarchy) so a header menu stays in reach
    if (
      nextHidden.length > 0 &&
      !this.columns.some((c) => !this.isSystemColumn(c) && !c.hide && !nextHidden.includes(c.colId))
    ) {
      nextHidden = [];
    }
    const changed =
      nextHidden.length !== this.groupHidden.size ||
      nextHidden.some((id) => !this.groupHidden.has(id));
    if (!changed && !autoChanged) return false;
    this.groupHidden = new Set(nextHidden);
    if (relayout) {
      if (this.viewportWidth > 0) this.applyFlexWidths(this.viewportWidth);
      this.updatePinningCollapse();
    }
    return true;
  }

  private setOverride(
    colId: string,
    patch: { width?: number; pinned?: PinnedDirection; hide?: boolean },
  ): void {
    this.userOverrides.set(colId, { ...this.userOverrides.get(colId), ...patch });
  }

  private recordUserOrder(): void {
    this.userOrder = this.columns.filter((c) => !this.isSystemColumn(c)).map((c) => c.colId);
  }

  private applyUserState(): void {
    for (const col of this.columns) {
      const o = this.userOverrides.get(col.colId);
      if (!o || this.isSystemColumn(col)) continue;
      if (o.pinned !== undefined) col.pinned = o.pinned;
      if (o.hide !== undefined) col.hide = o.hide;
      if (o.width !== undefined) {
        col.width = Math.round(Math.min(col.maxWidth, Math.max(col.minWidth, o.width)));
        this.manualWidths.add(col.colId);
      }
    }
    if (!this.userOrder) return;
    const rank = new Map(this.userOrder.map((id, i) => [id, i]));
    const system = this.columns.filter((c) => this.isSystemColumn(c));
    const data = this.columns.filter((c) => !this.isSystemColumn(c));
    const known = data.filter((c) => rank.has(c.colId));
    known.sort((a, b) => rank.get(a.colId)! - rank.get(b.colId)!);
    // Columns that are new since the order was recorded keep their definition position
    const ordered = [...known];
    data.forEach((col, defIdx) => {
      if (!rank.has(col.colId)) ordered.splice(Math.min(defIdx, ordered.length), 0, col);
    });
    this.columns = [...system, ...ordered];
  }

  setColumnDefs(
    columnDefs: ColumnDefItem<TData>[],
    defaultColDef?: Partial<ColDef<TData, any>>,
    selectionConfig?: RowSelectionConfig<TData> | null,
    masterDetail = false,
    columnTypes?: Record<string, Partial<ColDef<TData, any>>>,
  ): void {
    const usedIds = new Set<string>();
    const resolved: ResolvedColDef<TData, unknown>[] = [];
    const fitFloors = new Map<string, number>();

    if (this.rowNumbers) {
      usedIds.add(ROW_NUMBER_COL_ID);
      const width = this.rowNumberWidth();
      resolved.push({
        colId: ROW_NUMBER_COL_ID,
        headerName: '',
        width,
        minWidth: width,
        maxWidth: width,
        resizable: false,
        movable: false,
        sortable: false,
        pinned: 'left',
        hide: false,
        searchable: false,
        wrapText: false,
        autoHeight: false,
        headerGroupPath: [],
        align: 'right',
        isRowNumberColumn: true,
      });
    }

    if (selectionConfig?.checkboxes) {
      usedIds.add(SELECTION_COL_ID);
      resolved.push({
        colId: SELECTION_COL_ID,
        headerName: '',
        width: SELECTION_COL_WIDTH,
        minWidth: SELECTION_COL_WIDTH,
        maxWidth: SELECTION_COL_WIDTH,
        resizable: false,
        movable: false,
        sortable: false,
        pinned: 'left',
        hide: false,
        searchable: false,
        wrapText: false,
        autoHeight: false,
        headerGroupPath: [],
        align: 'center',
        isSelectionColumn: true,
      });
    }

    if (masterDetail) {
      usedIds.add(DETAIL_COL_ID);
      resolved.push({
        colId: DETAIL_COL_ID,
        headerName: '',
        width: DETAIL_COL_WIDTH,
        minWidth: DETAIL_COL_WIDTH,
        maxWidth: DETAIL_COL_WIDTH,
        resizable: false,
        movable: false,
        sortable: false,
        pinned: 'left',
        hide: false,
        searchable: false,
        wrapText: false,
        autoHeight: false,
        headerGroupPath: [],
        align: 'center',
        isDetailColumn: true,
      });
    }

    let leafIdx = 0;
    let groupCounter = 0;

    // `path` holds only the types currently being expanded (the ancestor chain), so a cycle
    // such as a -> b -> a stops, while a type listed again by a sibling is still applied in
    // its left-to-right position.
    const resolveTypeDefs = (
      typeSpec: string | string[] | undefined,
      path = new Set<string>(),
    ): Partial<ColDef<TData, any>> => {
      if (!typeSpec || !columnTypes) return {};
      const names = Array.isArray(typeSpec) ? typeSpec : [typeSpec];
      let acc: Partial<ColDef<TData, any>> = {};
      for (const name of names) {
        if (path.has(name)) continue;
        if (!Object.hasOwn(columnTypes, name)) continue;
        const preset = columnTypes[name];
        if (!preset) continue;
        path.add(name);
        if (preset.type) {
          acc = { ...acc, ...resolveTypeDefs(preset.type, path) };
        }
        path.delete(name);
        acc = { ...acc, ...preset };
      }
      return acc;
    };

    const leaves: {
      merged: ColDef<TData, any>;
      groupPath: HeaderGroupMeta[];
      /** The column's own `sortable`, not one from `defaultColDef` or a column type */
      ownSortable: boolean | undefined;
    }[] = [];
    const visit = (items: ColumnDefItem<TData>[], groupPath: HeaderGroupMeta[]) => {
      for (const item of items) {
        if (isColGroupDef(item)) {
          const groupMeta: HeaderGroupMeta = {
            groupId: item.groupId ?? `group_${++groupCounter}`,
            headerName: item.headerName,
            headerClass: item.headerClass,
          };
          visit(item.children, [...groupPath, groupMeta]);
          continue;
        }

        const typeDef = resolveTypeDefs(item.type ?? defaultColDef?.type);
        leaves.push({
          merged: { ...defaultColDef, ...typeDef, ...item },
          groupPath,
          ownSortable: item.sortable,
        });
      }
    };
    visit(columnDefs, []);

    // Explicit colIds are reserved first, so a column that asks for an id keeps it; ids
    // derived from a field (or generated) take a suffix around them instead.
    const explicitIds = new Set<string>();
    for (const { merged } of leaves) {
      if (merged.colId != null && !usedIds.has(merged.colId)) explicitIds.add(merged.colId);
    }

    for (const { merged, groupPath, ownSortable } of leaves) {
      // A null colId (from JS or a framework binding) counts as not given
      const explicit = merged.colId ?? undefined;
      const baseId = explicit ?? merged.field ?? `col_${leafIdx}`;
      leafIdx++;
      let colId = baseId;
      if (explicit === undefined || usedIds.has(explicit)) {
        if (explicit !== undefined && explicitIds.has(explicit)) this.warnDuplicateColId(explicit);
        let suffix = 1;
        while (usedIds.has(colId) || explicitIds.has(colId)) {
          colId = `${baseId}_${suffix++}`;
        }
      }
      usedIds.add(colId);

      // An explicit width below the default minimum (a 44px grip) stays, unless minWidth is set
      const minWidth = Math.max(
        36,
        merged.minWidth ??
          (merged.width !== undefined
            ? Math.min(DEFAULT_MIN_WIDTH, merged.width)
            : DEFAULT_MIN_WIDTH),
      );
      const maxWidth = Math.max(minWidth, merged.maxWidth ?? DEFAULT_MAX_WIDTH);
      const rawWidth = merged.width ?? DEFAULT_COL_WIDTH;
      const width = Math.min(maxWidth, Math.max(minWidth, rawWidth));
      // fitColumns only grows a column: never below the width it was given
      fitFloors.set(colId, merged.width !== undefined ? width : minWidth);
      // A row-drag grip that shows no value: no column menu, no sorting unless the column
      // itself asks for it (a sortable defaultColDef would sort it by nothing), and fitColumns
      // and sizeColumnsToFit leave its width alone
      const gripOnly =
        merged.rowDrag === true && merged.field === undefined && merged.valueGetter === undefined;

      resolved.push({
        ...merged,
        colId,
        headerName:
          merged.headerName !== undefined
            ? merged.headerName
            : merged.field
              ? humanizeField(merged.field)
              : colId,
        width,
        minWidth,
        maxWidth,
        resizable: merged.resizable ?? true,
        movable: merged.movable ?? true,
        sortable: gripOnly ? (ownSortable ?? false) : (merged.sortable ?? true),
        pinned: merged.pinned ?? null,
        hide: merged.hide ?? false,
        searchable: merged.searchable ?? true,
        wrapText: merged.wrapText ?? false,
        autoHeight: merged.autoHeight ?? false,
        headerGroupPath: groupPath,
        ...(gripOnly ? { noHeaderMenu: true } : {}),
      });
    }

    // Grouping declared by the definitions, in definition order: columns with a
    // `rowGroupIndex` first (by index), then the other `rowGroup: true` columns.
    const declared = resolved
      .map((col, defIdx) => ({ col, defIdx }))
      .filter(
        ({ col }) =>
          !this.isSystemColumn(col) &&
          (col.rowGroup === true ||
            (col.rowGroup !== false &&
              typeof col.rowGroupIndex === 'number' &&
              Number.isFinite(col.rowGroupIndex))),
      )
      .sort((a, b) => {
        const ai = a.col.rowGroupIndex;
        const bi = b.col.rowGroupIndex;
        const aHas = typeof ai === 'number' && Number.isFinite(ai);
        const bHas = typeof bi === 'number' && Number.isFinite(bi);
        if (aHas && bHas && ai !== bi) return ai - bi;
        if (aHas !== bHas) return aHas ? -1 : 1;
        return a.defIdx - b.defIdx;
      })
      .map(({ col }) => col.colId);
    const declaredKey = declared.join('\u0001');
    if (declaredKey !== this.declaredRowGroupKey) {
      // The definitions changed their grouping: they win over an earlier API/menu grouping
      this.userRowGroup = null;
      this.declaredRowGroupKey = declaredKey;
    }
    this.declaredRowGroup = declared;

    // Pivot columns declared the same way: `pivotIndex` first, then the other `pivot: true`
    const declaredPivot = resolved
      .map((col, defIdx) => ({ col, defIdx }))
      .filter(
        ({ col }) =>
          !this.isSystemColumn(col) &&
          (col.pivot === true ||
            (col.pivot !== false &&
              typeof col.pivotIndex === 'number' &&
              Number.isFinite(col.pivotIndex))),
      )
      .sort((a, b) => {
        const ai = a.col.pivotIndex;
        const bi = b.col.pivotIndex;
        const aHas = typeof ai === 'number' && Number.isFinite(ai);
        const bHas = typeof bi === 'number' && Number.isFinite(bi);
        if (aHas && bHas && ai !== bi) return ai - bi;
        if (aHas !== bHas) return aHas ? -1 : 1;
        return a.defIdx - b.defIdx;
      })
      .map(({ col }) => col.colId);
    const declaredPivotKey = declaredPivot.join('\u0001');
    if (declaredPivotKey !== this.declaredPivotKey) {
      this.userPivot = null;
      this.declaredPivotKey = declaredPivotKey;
    }
    this.declaredPivot = declaredPivot;
    this.applyAggFuncOverrides(resolved);

    this.columns = resolved;
    this.baseWidths = new Map(resolved.map((c) => [c.colId, c.width] as const));
    this.fitFloors = fitFloors;
    this.manualWidths.clear();
    this.applyUserState();
    // The generated pivot columns outlive new definitions until the next pivot build
    for (const col of this.pivotGenerated) this.baseWidths.set(col.colId, col.width);
    if (this.pivotGenerated.length > 0) this.columns = [...this.columns, ...this.pivotGenerated];
    this.refreshPivot();
    this.refreshRowGroups(false);
    if (this.viewportWidth > 0) {
      this.applyFlexWidths(this.viewportWidth);
    }
    this.updatePinningCollapse();
  }

  /**
   * Configures automatic unpinning on narrow viewports. Returns true if the effective
   * collapsed state changed (requiring a zone re-render).
   */
  setResponsivePinning(config?: boolean | ResponsivePinningConfig): boolean {
    if (config === false) {
      this.responsivePinning = { enabled: false, minCenterWidth: 220 };
    } else if (config === true || config === undefined) {
      this.responsivePinning = { enabled: true, minCenterWidth: 220 };
    } else {
      this.responsivePinning = {
        enabled: config.enabled ?? true,
        minCenterWidth: Math.max(0, config.minCenterWidth ?? 220),
      };
    }
    return this.updatePinningCollapse();
  }

  isPinningCollapsed(): boolean {
    return this.pinningCollapsed;
  }

  /**
   * Re-evaluates whether pinned left/right zones should collapse into the center scroll zone
   * to keep at least `minCenterWidth` available. Returns true if the state changed.
   */
  /** Card layout on or off: all columns in one zone while on. Returns true if zones changed. */
  setForcePinningCollapsed(force: boolean): boolean {
    this.forcePinningCollapsed = force;
    return this.updatePinningCollapse();
  }

  updatePinningCollapse(): boolean {
    const next = this.computePinningCollapsed();
    if (next === this.pinningCollapsed) return false;
    this.pinningCollapsed = next;
    return true;
  }

  private computePinningCollapsed(): boolean {
    if (this.forcePinningCollapsed) return true;
    if (!this.responsivePinning.enabled || this.viewportWidth <= 0) return false;
    let pinnedWidth = 0;
    let hasCenter = false;
    for (const col of this.columns) {
      if (!this.isDisplayed(col)) continue;
      if (col.pinned === 'left' || col.pinned === 'right') {
        pinnedWidth += col.width;
      } else {
        hasCenter = true;
      }
    }
    if (pinnedWidth === 0 || !hasCenter) return false;
    return this.viewportWidth - pinnedWidth < this.responsivePinning.minCenterWidth;
  }

  private isSystemColumn(col: ResolvedColDef<TData, unknown>): boolean {
    return Boolean(isUtilityColumn(col) || col.pivotRole);
  }

  getAllColumns(): ResolvedColDef<TData, unknown>[] {
    return this.columns;
  }

  /** All columns (hidden ones included) in on-screen order: left-pinned, center, right-pinned. */
  getAllColumnsInDisplayOrder(): ResolvedColDef<TData, unknown>[] {
    const left = this.columns.filter((c) => c.pinned === 'left');
    const center = this.columns.filter((c) => c.pinned !== 'left' && c.pinned !== 'right');
    const right = this.columns.filter((c) => c.pinned === 'right');
    return [...left, ...center, ...right];
  }

  /** Every column that holds row values: all but the selection and detail columns. */
  getDataColumns(): ResolvedColDef<TData, unknown>[] {
    return this.columns.filter((c) => !isUtilityColumn(c));
  }

  /** Columns on screen: not hidden by the user nor by row grouping. */
  getVisibleColumns(): ResolvedColDef<TData, unknown>[] {
    return this.columns.filter((c) => this.isDisplayed(c));
  }

  hasAutoHeightColumns(): boolean {
    return this.columns.some((c) => this.isDisplayed(c) && c.autoHeight);
  }

  getColumn(colId: string): ResolvedColDef<TData, unknown> | undefined {
    return this.columns.find((c) => c.colId === colId);
  }

  getDisplayedColumnsByZone(): ColumnZones<TData> {
    const left: ResolvedColDef<TData, unknown>[] = [];
    const center: ResolvedColDef<TData, unknown>[] = [];
    const right: ResolvedColDef<TData, unknown>[] = [];

    for (const col of this.columns) {
      if (!this.isDisplayed(col)) continue;
      if (col.pinned === 'left') {
        left.push(col);
      } else if (col.pinned === 'right') {
        right.push(col);
      } else {
        center.push(col);
      }
    }

    if (this.pinningCollapsed) {
      return { left: [], center: [...left, ...center, ...right], right: [] };
    }

    return { left, center, right };
  }

  getDisplayedColumnsFlat(): ResolvedColDef<TData, unknown>[] {
    const { left, center, right } = this.getDisplayedColumnsByZone();
    return [...left, ...center, ...right];
  }

  getHeaderGroupDepth(): number {
    let maxDepth = 0;
    for (const col of this.getVisibleColumns()) {
      if (col.headerGroupPath.length > maxDepth) {
        maxDepth = col.headerGroupPath.length;
      }
    }
    return maxDepth;
  }

  getHeaderGroupRows(): HeaderGroupRowZones[] {
    const depth = this.getHeaderGroupDepth();
    if (depth === 0) return [];

    const zones = this.getDisplayedColumnsByZone();

    const buildZoneLevel = (
      cols: ResolvedColDef<TData, unknown>[],
      level: number,
    ): HeaderGroupCellSpan[] => {
      const spans: HeaderGroupCellSpan[] = [];
      for (const col of cols) {
        const meta = col.headerGroupPath[level];
        const groupId = meta?.groupId ?? null;
        const prev = spans[spans.length - 1];
        if (prev && prev.groupId === groupId && groupId !== null) {
          prev.width += col.width;
          prev.colIds.push(col.colId);
        } else if (prev && prev.groupId === null && groupId === null) {
          prev.width += col.width;
          prev.colIds.push(col.colId);
        } else {
          spans.push({
            groupId,
            headerName: meta?.headerName ?? '',
            headerClass: meta?.headerClass,
            width: col.width,
            colIds: [col.colId],
          });
        }
      }
      return spans;
    };

    const rows: HeaderGroupRowZones[] = [];
    for (let level = 0; level < depth; level++) {
      rows.push({
        left: buildZoneLevel(zones.left, level),
        center: buildZoneLevel(zones.center, level),
        right: buildZoneLevel(zones.right, level),
      });
    }
    return rows;
  }

  setViewportWidth(width: number): { widthsChanged: boolean; zonesChanged: boolean } {
    if (width <= 0 || Math.abs(width - this.viewportWidth) < 1) {
      return { widthsChanged: false, zonesChanged: false };
    }
    this.viewportWidth = width;
    const widthsChanged = this.applyFlexWidths(width);
    const zonesChanged = this.updatePinningCollapse();
    return { widthsChanged, zonesChanged };
  }

  setFitColumns(fit: boolean): void {
    this.fitColumns = fit;
  }

  /**
   * Sizes the columns that follow the width: with `fitColumns` all of them except the ones
   * the user resized and row-drag grips, in proportion to their defined widths and never
   * narrower than defined (see `fitFloors`); otherwise the `flex` columns, in proportion to
   * their `flex`. Both fill `availableWidth` exactly where the min and max widths allow.
   * Returns whether a width changed.
   */
  applyFlexWidths(availableWidth: number): boolean {
    if (availableWidth <= 0) return false;
    const visible = this.getVisibleColumns();
    const sized = this.fitColumns
      ? visible.filter(
          (c) => !this.isSystemColumn(c) && !c.noHeaderMenu && !this.userWidths.has(c.colId),
        )
      : visible.filter((c) => (c.flex ?? 0) > 0 && !this.manualWidths.has(c.colId));
    if (sized.length === 0) return false;

    const fixedWidth = visible
      .filter((c) => !sized.includes(c))
      .reduce((sum, c) => sum + c.width, 0);
    const remaining = Math.max(0, availableWidth - fixedWidth);
    const widths = distributeWidths(
      sized.map((c) => ({
        weight: this.fitColumns ? (this.baseWidths.get(c.colId) ?? c.width) : (c.flex ?? 0),
        min: this.fitColumns
          ? Math.min(c.maxWidth, Math.max(c.minWidth, this.fitFloors.get(c.colId) ?? c.minWidth))
          : c.minWidth,
        max: c.maxWidth,
      })),
      remaining,
    );
    let changed = false;
    sized.forEach((col, i) => {
      if (col.width !== widths[i]) {
        col.width = widths[i]!;
        changed = true;
      }
    });
    return changed;
  }

  setColumnWidth(colId: string, requestedWidth: number): number | null {
    const col = this.getColumn(colId);
    if (!col?.resizable) return null;
    const clamped = Math.round(Math.min(col.maxWidth, Math.max(col.minWidth, requestedWidth)));
    col.width = clamped;
    this.manualWidths.add(colId);
    this.userWidths.add(colId);
    this.setOverride(colId, { width: clamped });
    // The other columns fit around the new width
    if (this.fitColumns && this.viewportWidth > 0) this.applyFlexWidths(this.viewportWidth);
    return clamped;
  }

  setColumnPinned(colId: string, pinned: PinnedDirection): boolean {
    const col = this.getColumn(colId);
    if (!col || this.isSystemColumn(col) || col.pinned === pinned) return false;
    col.pinned = pinned;
    this.setOverride(colId, { pinned });
    if (this.viewportWidth > 0) this.applyFlexWidths(this.viewportWidth);
    this.updatePinningCollapse();
    return true;
  }

  setColumnVisible(colId: string, visible: boolean): boolean {
    const col = this.getColumn(colId);
    if (!col || this.isSystemColumn(col)) return false;
    const nextHide = !visible;
    if (col.hide === nextHide) return false;
    col.hide = nextHide;
    this.setOverride(colId, { hide: nextHide });
    this.refreshRowGroups(false);
    if (this.viewportWidth > 0) {
      this.applyFlexWidths(this.viewportWidth);
    }
    this.updatePinningCollapse();
    return true;
  }

  moveColumn(colId: string, toDisplayedIndex: number, targetPinned?: PinnedDirection): boolean {
    const col = this.getColumn(colId);
    if (!col?.movable || this.isSystemColumn(col)) return false;
    if (!this.placeColumn(col, toDisplayedIndex, targetPinned)) return false;
    if (targetPinned !== undefined) this.setOverride(colId, { pinned: targetPinned });
    this.recordUserOrder();
    this.updatePinningCollapse();
    return true;
  }

  /**
   * Where `moveColumn` would put a column, without moving it: the displayed column ids after
   * the move and the column's pin, or `null` when the column cannot move. A column drag draws
   * its drop line from this, so the line, the no-op check and the move agree.
   */
  previewMove(
    colId: string,
    toDisplayedIndex: number,
    targetPinned?: PinnedDirection,
  ): { order: string[]; pinned: PinnedDirection } | null {
    const col = this.getColumn(colId);
    if (!col?.movable || this.isSystemColumn(col)) return null;
    const savedColumns = [...this.columns];
    const savedPinned = col.pinned;
    try {
      if (!this.placeColumn(col, toDisplayedIndex, targetPinned)) return null;
      return { order: this.getDisplayedColumnsFlat().map((c) => c.colId), pinned: col.pinned };
    } finally {
      this.columns = savedColumns;
      col.pinned = savedPinned;
    }
  }

  /** Moves a column in the list (and sets its pin), without recording anything. */
  private placeColumn(
    col: ResolvedColDef<TData, unknown>,
    toDisplayedIndex: number,
    targetPinned?: PinnedDirection,
  ): boolean {
    const currentIdx = this.columns.indexOf(col);
    if (currentIdx === -1) return false;
    if (targetPinned !== undefined) col.pinned = targetPinned;

    const flatWithout = this.getDisplayedColumnsFlat().filter((c) => c.colId !== col.colId);
    let minIndex = 0;
    while (minIndex < flatWithout.length && this.isSystemColumn(flatWithout[minIndex]!)) {
      minIndex++;
    }
    const clampedIndex = Math.max(minIndex, Math.min(flatWithout.length, toDisplayedIndex));

    // The grid shows the left-pinned columns, then the others, then the right-pinned ones, each
    // group in list order: the column goes to its place within its own group, so that it shows
    // where it was dropped however pinned and unpinned columns are mixed in the list
    const group = col.pinned ?? null;
    const groupCols = flatWithout.filter((c) => (c.pinned ?? null) === group);
    const before = flatWithout
      .slice(0, clampedIndex)
      .filter((c) => (c.pinned ?? null) === group).length;
    this.columns.splice(currentIdx, 1);

    const anchor = groupCols[before];
    if (anchor) {
      this.columns.splice(this.columns.indexOf(anchor), 0, col);
    } else if (groupCols.length > 0) {
      this.columns.splice(this.columns.indexOf(groupCols[groupCols.length - 1]!) + 1, 0, col);
    } else {
      const targetCol = flatWithout[clampedIndex];
      if (targetCol) this.columns.splice(this.columns.indexOf(targetCol), 0, col);
      else this.columns.push(col);
    }
    return true;
  }

  sizeColumnsToFit(availableWidth: number): boolean {
    if (availableWidth <= 0) return false;
    const visible = this.getVisibleColumns();
    // A row-drag grip keeps its width, as with fitColumns
    const resizableCols = visible.filter((c) => !this.isSystemColumn(c) && !c.noHeaderMenu);
    if (resizableCols.length === 0) return false;

    const fixedWidth = visible
      .filter((c) => !resizableCols.includes(c))
      .reduce((sum, c) => sum + c.width, 0);

    const targetSpace = Math.max(0, availableWidth - fixedWidth);
    const currentTotal = resizableCols.reduce((sum, c) => sum + c.width, 0);
    if (currentTotal <= 0) return false;

    const widths = distributeWidths(
      resizableCols.map((c) => ({ weight: c.width, min: c.minWidth, max: c.maxWidth })),
      targetSpace,
    );
    resizableCols.forEach((col, index) => {
      col.width = widths[index]!;
      this.manualWidths.add(col.colId);
      this.setOverride(col.colId, { width: col.width });
    });

    this.updatePinningCollapse();
    return true;
  }

  getColumnState(): ColumnStateItem[] {
    // The automatic group column is saved only with a width the user chose (and only that)
    const group = this.autoGroupCol;
    const groupItem: ColumnStateItem[] =
      group && this.userWidths.has(group.colId)
        ? [{ colId: group.colId, width: group.width, pinned: group.pinned, hide: group.hide }]
        : [];
    const data = this.columns
      .filter((c) => !this.isSystemColumn(c))
      .map((c) => ({
        colId: c.colId,
        // fitColumns sizes the others again; only a width the user chose is state
        ...(this.fitColumns && !this.userWidths.has(c.colId) ? {} : { width: c.width }),
        pinned: c.pinned,
        hide: c.hide,
        // A value changed by the user, when it can be saved: a built-in name or none
        ...(this.userAggFunc.has(c.colId) && typeof this.userAggFunc.get(c.colId) !== 'function'
          ? { aggFunc: this.userAggFunc.get(c.colId) as BuiltInAggFunc | null }
          : {}),
      }));
    return [...groupItem, ...data];
  }

  applyColumnState(state: ColumnStateItem[]): boolean {
    if (!Array.isArray(state) || state.length === 0) return false;
    // A state without the automatic group column's width leaves it as it is
    this.pendingAutoGroupWidth = null;
    const systemCols = this.columns.filter((c) => this.isSystemColumn(c));
    const byId = new Map<string, ResolvedColDef<TData, unknown>>();
    for (const col of this.columns) {
      if (!this.isSystemColumn(col)) byId.set(col.colId, col);
    }

    const ordered: ResolvedColDef<TData, unknown>[] = [...systemCols];
    const seen = new Set<string>();
    for (const item of state) {
      if (item.colId === AUTO_GROUP_COL_ID) {
        // Only its width is state; a column created later by the grouping takes it then
        if (typeof item.width !== 'number' || !Number.isFinite(item.width)) continue;
        if (this.autoGroupCol) this.setUserAutoGroupWidth(this.autoGroupCol, item.width);
        else this.pendingAutoGroupWidth = item.width;
        continue;
      }
      const col = byId.get(item.colId);
      if (!col || seen.has(item.colId)) continue;
      seen.add(item.colId);
      col.pinned = item.pinned ?? null;
      col.hide = Boolean(item.hide);
      this.setOverride(col.colId, { pinned: col.pinned, hide: col.hide });
      if (typeof item.width === 'number' && Number.isFinite(item.width)) {
        col.width = Math.round(Math.min(col.maxWidth, Math.max(col.minWidth, item.width)));
        this.manualWidths.add(col.colId);
        if (this.fitColumns) this.userWidths.add(col.colId);
        this.setOverride(col.colId, { width: col.width });
      }
      // A listed column without aggFunc uses its definition's, so an older state undoes a change
      if (item.aggFunc !== undefined) this.setColumnAggFunc(col.colId, item.aggFunc);
      else if (this.userAggFunc.has(col.colId)) {
        this.setColumnAggFunc(col.colId, this.declaredAgg.get(col.colId) ?? null);
      }
      ordered.push(col);
    }

    for (const col of this.columns) {
      if (!this.isSystemColumn(col) && !seen.has(col.colId)) {
        ordered.push(col);
      }
    }

    this.columns = ordered;
    this.recordUserOrder();
    this.refreshRowGroups(false);
    // Shown, hidden or pinned columns change the room flex and fitted columns share
    this.relayout();
    return true;
  }
}
