/*
 * Row grouping, tree data and the automatic group column: whether a hierarchy is in effect,
 * the tree expansion state the tree model builds from, and the config it builds with. The
 * row grouping / tree pipeline itself stays in the row model (which imports the tree model);
 * this controller only owns the state around it.
 *
 * The column controller and the row model are passed whole because grouping state is their
 * own state. Members used:
 * - columnController: getActiveRowGroupColumnIds, getRowGroupColumnIds, isPivotActive,
 *   setRowGroupEnv, setPivotActive, setAutoGroupConfig, setAutoGroupContentWidth,
 *   isAutoGroupInEffect, getColumn, getDisplayedColumnsFlat, getAllColumns.
 * - rowModel: getMode, getAllNodes, getDisplayedNodes, getExpandableTreeNodeIds,
 *   getExpandedTreeNodeIds.
 */
import type {
  GridApi,
  GridOptions,
  ResolvedColDef,
  RowNode,
  TreeExpansionChangedEvent,
  TreeExpansionChangeSource,
} from '../api/types.js';
import { AUTO_GROUP_COL_ID, type ColumnController } from '../columns/column-controller.js';
import { PIVOT_GROUP_COL_ID } from '../columns/group-column.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { Translate } from '../i18n/locale-text.js';
import {
  getCellSetKey,
  getRawCellValue,
  groupKeyLabel,
  sameCellValue,
  setFieldValue,
} from '../pipeline/filter-engine.js';
import type { RowModel } from '../pipeline/row-model.js';
import type { TreeBuildConfig } from '../pipeline/tree-model.js';
import type { CellChangePatch } from '../renderer/dom-renderer.js';
import type { PivotState } from './pivot-state.js';

/** What row grouping and tree data need from the grid. */
export interface HierarchyHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  readonly columnController: ColumnController<TData>;
  readonly rowModel: RowModel<TData>;
  readonly pivot: Pick<PivotState<TData>, 'isPivotActive' | 'resetBuild' | 'resolvePivotColumns'>;
  getApi(): GridApi<TData>;
  t: Translate;
  emitTreeExpansionChanged(payload: TreeExpansionChangedEvent<TData>): void;
  warn(message: string): void;
}

/**
 * Row grouping and tree data: whether they are in effect, the tree expansion state (overrides,
 * expand/collapse all, rows collapsed while filtered), the automatic group column's config and
 * width, and the tree build config.
 */
export class HierarchyController<TData> {
  private readonly treeExpandedOverrides = new Map<string, boolean>();
  private treeExpandAllMode: 'all' | 'none' | null = null;
  private readonly treeFilterCollapsedIds = new Set<string>();
  /** The group columns the tree expansion state belongs to (see syncRowGroupState). */
  private rowGroupKey = '';
  /** Reasons already warned about for ignored row grouping (once per grid). */
  private readonly rowGroupWarnings = new Set<'treeData' | 'serverSide'>();
  /** The grouping and row count the automatic group column was last sized for. */
  private autoGroupSizedFor = '';

  constructor(private readonly host: HierarchyHost<TData>) {}

  isTreeDataActive(): boolean {
    const options = this.host.options();
    return Boolean(
      options.treeData &&
        typeof options.getDataPath === 'function' &&
        this.host.rowModel.getMode() === 'clientSide',
    );
  }

  /**
   * Rows grouped by the grid: group columns set, or pivot mode (which groups without them
   * too), with client-side rows and no tree data.
   */
  isRowGroupingActive(): boolean {
    return (
      this.host.columnController.getActiveRowGroupColumnIds().length > 0 ||
      this.host.columnController.isPivotActive()
    );
  }

  /** Tree data or row grouping: rows form a hierarchy built by the tree model. */
  isHierarchyActive(): boolean {
    return this.isTreeDataActive() || this.isRowGroupingActive();
  }

  // ---------------------------------------------------------------- Expansion state

  /** Forgets every expansion choice (tree data switched, `groupDefaultExpanded` changed). */
  resetExpansion(): void {
    this.treeExpandedOverrides.clear();
    this.treeExpandAllMode = null;
    this.treeFilterCollapsedIds.clear();
  }

  /** The filters changed: rows collapsed while filtered open again by default. */
  clearFilterCollapsed(): void {
    this.treeFilterCollapsedIds.clear();
  }

  /** Records that the user expanded or collapsed a node (`filtered`: a filter is active). */
  setNodeExpanded(rowId: string, expanded: boolean, filtered: boolean): void {
    if (filtered) {
      if (expanded) {
        this.treeFilterCollapsedIds.delete(rowId);
        this.treeExpandedOverrides.set(rowId, true);
      } else {
        this.treeFilterCollapsedIds.add(rowId);
        this.treeExpandedOverrides.set(rowId, false);
      }
    } else {
      this.treeExpandedOverrides.set(rowId, expanded);
    }
  }

  /** Every node expands. */
  expandAll(): void {
    this.treeExpandAllMode = 'all';
    this.treeExpandedOverrides.clear();
    this.treeFilterCollapsedIds.clear();
  }

  /** Every node collapses (`filtered`: a filter is active, which would open them otherwise). */
  collapseAll(filtered: boolean): void {
    this.treeExpandAllMode = 'none';
    this.treeExpandedOverrides.clear();
    this.treeFilterCollapsedIds.clear();
    if (filtered) {
      for (const id of this.host.rowModel.getExpandableTreeNodeIds()) {
        this.treeFilterCollapsedIds.add(id);
      }
    }
  }

  // ---------------------------------------------------------------- Grouping environment

  /**
   * Tells the column controller whether grouping can apply (not with tree data or the
   * server-side row model) and whether grouped columns hide. Returns true when the displayed
   * columns changed.
   */
  syncRowGroupEnv(): boolean {
    const options = this.host.options();
    const groupsChanged = this.host.columnController.setRowGroupEnv(
      !options.treeData && this.host.rowModel.getMode() === 'clientSide',
      options.groupHideGroupedColumns !== false,
    );
    const pivot = this.host.pivot.isPivotActive();
    const pivotChanged = this.host.columnController.setPivotActive(pivot);
    if (pivotChanged) {
      // A new pivot starts from fresh columns and expansion
      this.host.pivot.resetBuild();
      this.treeExpandedOverrides.clear();
      this.treeExpandAllMode = null;
    }
    return groupsChanged || pivotChanged;
  }

  /**
   * Before a recompute: forgets tree expansion state that belonged to other group columns
   * (group row ids only encode the group keys), and warns once when configured grouping is
   * ignored.
   */
  syncRowGroupState(): void {
    const cc = this.host.columnController;
    const key = cc.getActiveRowGroupColumnIds().join('\u0001');
    if (key !== this.rowGroupKey) {
      this.rowGroupKey = key;
      this.treeExpandedOverrides.clear();
      this.treeExpandAllMode = null;
      this.treeFilterCollapsedIds.clear();
    }
    if (cc.getRowGroupColumnIds().length === 0) return;
    const reason = this.host.options().treeData
      ? 'treeData'
      : this.host.rowModel.getMode() === 'serverSide'
        ? 'serverSide'
        : null;
    if (!reason || this.rowGroupWarnings.has(reason)) return;
    this.rowGroupWarnings.add(reason);
    this.host.warn(
      reason === 'treeData'
        ? 'Stramien: row grouping (ColDef.rowGroup) is ignored while treeData is on.'
        : 'Stramien: row grouping (ColDef.rowGroup) needs the client-side row model; it is ignored with rowModelType "serverSide".',
    );
  }

  /** Where the expand/collapse-all control shows, or `null` when it is off or not a tree. */
  resolveTreeExpandAllControl(): { header: boolean; toolbar: boolean } | null {
    const opt = this.host.options().treeExpandAllControl;
    if (!opt || !this.isHierarchyActive()) return null;
    return {
      header: opt === true || opt === 'header' || opt === 'both',
      toolbar: opt === 'toolbar' || opt === 'both',
    };
  }

  /** Whether any tree node can be expanded, and whether all of them are. */
  getTreeExpandAllState(): { expandable: boolean; allExpanded: boolean } {
    const expandable = this.host.rowModel.getExpandableTreeNodeIds().length;
    const expanded = this.host.rowModel.getExpandedTreeNodeIds().length;
    return { expandable: expandable > 0, allExpanded: expandable > 0 && expanded >= expandable };
  }

  emitTreeExpansionChanged(
    source: TreeExpansionChangeSource,
    expanded: boolean,
    node?: RowNode<TData>,
  ): void {
    const payload: TreeExpansionChangedEvent<TData> = {
      api: this.host.getApi(),
      source,
      node,
      expanded,
      expandedIds: this.host.rowModel.getExpandedTreeNodeIds(),
    };
    this.host.emitTreeExpansionChanged(payload);
  }

  // ---------------------------------------------------------------- Automatic group column

  /** Hands `autoGroupColumn` and `treeColumnId` to the column controller. */
  syncAutoGroupConfig(): void {
    const options = this.host.options();
    this.host.columnController.setAutoGroupConfig(
      options.autoGroupColumn,
      options.treeColumnId,
      this.groupKeyText,
    );
  }

  /**
   * The text a row group key at `level` shows: the translated `blankValue` for `(Blank)`, the
   * translated label of a `booleanColumn()` key, and the number of an unformatted number column
   * in the grid's `locale` (keys stay the same in every language and locale, so group ids and
   * their expanded state survive a switch). Tree data paths show as they are, apart from
   * `(Blank)`.
   */
  private readonly groupKeyText = (key: string, level: number): string => {
    let col: ResolvedColDef<TData, unknown> | undefined;
    if (!this.isTreeDataActive()) {
      const id = this.host.columnController.getActiveRowGroupColumnIds()[level];
      col = id === undefined ? undefined : this.host.columnController.getColumn(id);
    }
    return groupKeyLabel(col, key, this.host.t, this.host.options().locale);
  };

  /** The text a group row's key shows (see {@link groupKeyText}); `''` without a key. */
  groupRowLabel(node: RowNode<TData>): string {
    const key = node.treeGroupKey;
    return key === undefined ? '' : this.groupKeyText(key, node.treeLevel ?? 0);
  }

  /**
   * Sizes the automatic group column to its longest key: the text it shows at its level's
   * indent, plus the toggle, the child count and the padding, and at least its header. Only
   * when the grouping or the locale changes (or the first rows arrive), so data updates and
   * filters do not move it.
   * jsdom and SSR cannot measure text, so this estimates about 7.5px a character at the default
   * font size. Returns true when the width changed.
   */
  syncAutoGroupWidth(): boolean {
    const cc = this.host.columnController;
    const options = this.host.options();
    const api = this.host.getApi();
    const col = cc.getColumn(AUTO_GROUP_COL_ID);
    if (!col || this.host.rowModel.getMode() !== 'clientSide') return false;
    const nodes = this.host.rowModel.getAllNodes();
    const groupCols = cc
      .getActiveRowGroupColumnIds()
      .map((id) => cc.getColumn(id))
      .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
    const key = `${groupCols.map((c) => c.colId).join('\u0001')}\u0002${col.headerName}\u0002${nodes.length > 0}\u0002${options.locale ?? ''}`;
    if (key === this.autoGroupSizedFor) return false;
    this.autoGroupSizedFor = key;
    const charPx = 7.5;
    const indent = options.treeIndentPx ?? 22;
    const showCount = options.treeShowChildCount !== false;
    const digits = String(nodes.length).length;
    // Toggle and its gap, cell padding; the count badge when shown
    const chrome = 24 + 24 + (showCount ? 16 + digits * 8 : 0);
    let widest = col.headerName.length * charPx + 48;
    groupCols.forEach((group, level) => {
      let longest = 0;
      for (const node of nodes) {
        const raw = getRawCellValue(node, group, api);
        const len = groupKeyLabel(
          group,
          getCellSetKey(node, group, raw, api),
          this.host.t,
          options.locale,
        ).length;
        if (len > longest) longest = len;
      }
      widest = Math.max(widest, level * indent + longest * charPx + chrome);
    });
    return cc.setAutoGroupContentWidth(Math.min(400, Math.ceil(widest)));
  }

  // ---------------------------------------------------------------- Tree build

  /**
   * The column that shows the hierarchy: in pivot mode its group column; with row grouping the
   * automatic group column while it is in effect (`autoGroupColumn`); otherwise `treeColumnId`
   * when it is displayed, or the first displayed data column (with row grouping, the first one
   * that is not grouped).
   */
  resolveTreeColumnId(): string | null {
    if (!this.isHierarchyActive()) return null;
    const cc = this.host.columnController;
    if (cc.isPivotActive()) return PIVOT_GROUP_COL_ID;
    if (cc.isAutoGroupInEffect()) return AUTO_GROUP_COL_ID;
    const displayed = cc.getDisplayedColumnsFlat().filter((c) => !isUtilityColumn(c));
    const treeColumnId = this.host.options().treeColumnId;
    if (treeColumnId) {
      const explicit = displayed.find((c) => c.colId === treeColumnId);
      if (explicit) return explicit.colId;
    }
    const groupIds = cc.getActiveRowGroupColumnIds();
    const first = displayed.find((c) => !groupIds.includes(c.colId)) ?? displayed[0];
    return first?.colId ?? null;
  }

  buildTreeConfig(): TreeBuildConfig<TData> | null {
    if (!this.isHierarchyActive()) return null;
    const cc = this.host.columnController;
    const options = this.host.options();
    const api = this.host.getApi();
    const treeColId = this.resolveTreeColumnId();
    const treeColDef = treeColId ? cc.getColumn(treeColId) : undefined;
    let getPath: TreeBuildConfig<TData>['getPath'];
    let fillGroupData: TreeBuildConfig<TData>['fillGroupData'];
    let groupSort: TreeBuildConfig<TData>['groupSort'];
    if (this.isTreeDataActive()) {
      const getDataPath = options.getDataPath!;
      getPath = (node) => getDataPath(node.data);
    } else {
      // Row grouping: one path segment per group column (its displayed text, `(Blank)` for
      // empty values, as in set filters) plus the row id. Group row ids derive from the
      // length-prefixed group keys, so they are unique and stay stable across data updates.
      const groupCols = cc
        .getActiveRowGroupColumnIds()
        .map((id) => cc.getColumn(id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
      const pivot = cc.isPivotActive();
      // Pivot mode without group columns: every row in one Total group
      const totalKey = pivot && groupCols.length === 0 ? this.host.t('pivotTotal') : null;
      getPath = (node) => {
        const path: string[] = totalKey === null ? [] : [totalKey];
        for (const col of groupCols) {
          const raw = getRawCellValue(node, col, api);
          path.push(getCellSetKey(node, col, raw, api));
        }
        path.push(node.id);
        return path;
      };
      // Group rows carry their (and their ancestors') grouped values, so sorting by a grouped
      // column orders the groups and a visible grouped column shows its value
      fillGroupData = (data, level, descendants, groupData) => {
        const first = descendants[0];
        if (!first) return;
        for (let i = 0; i <= level && i < groupCols.length; i++) {
          const col = groupCols[i]!;
          const raw = getRawCellValue(first, col, api);
          groupData[col.colId] = raw;
          if (col.field) setFieldValue(data, col.field, raw);
        }
        if (pivot) {
          // The pivot group column's value: this level's key, which it sorts by
          const col = groupCols[level];
          const raw = col ? getRawCellValue(first, col, api) : undefined;
          (data as Record<string, unknown>)[PIVOT_GROUP_COL_ID] = col
            ? getCellSetKey(first, col, raw, api)
            : totalKey;
        }
      };
      // The column that shows the group keys sorts each level by its grouped column
      if (treeColId === PIVOT_GROUP_COL_ID || treeColId === AUTO_GROUP_COL_ID) {
        groupSort = {
          colId: treeColId,
          columnForLevel: (level) => (totalKey === null ? groupCols[level] : undefined),
        };
      }
    }
    const pivotActive = cc.isPivotActive();
    return {
      getPath,
      fillGroupData,
      groupSort,
      treeColDef: pivotActive ? undefined : treeColDef,
      hideLeafRows: pivotActive,
      resolveColumns: pivotActive ? (rows) => this.host.pivot.resolvePivotColumns(rows) : undefined,
      groupDefaultExpanded: options.groupDefaultExpanded ?? 0,
      expandAllMode: this.treeExpandAllMode,
      expandedOverrides: this.treeExpandedOverrides,
      filterCollapsedIds: this.treeFilterCollapsedIds,
    };
  }

  // ---------------------------------------------------------------- Aggregate patches

  /**
   * Tree data / row grouping: aggregated values of the displayed rows with children, by row
   * and column.
   * Group rows are rebuilt with the same ids when their descendants change, so a patch that
   * only follows changed leaves would leave their aggregates stale.
   */
  snapshotTreeAggregates(): Map<string, unknown[]> | null {
    if (!this.isHierarchyActive()) return null;
    const aggCols = this.host.columnController.getAllColumns().filter((c) => c.aggFunc);
    if (aggCols.length === 0) return null;
    const api = this.host.getApi();
    const out = new Map<string, unknown[]>();
    for (const node of this.host.rowModel.getDisplayedNodes()) {
      if (!node.isGroupRow && !node.hasChildren) continue;
      out.set(
        node.id,
        aggCols.map((c) => getRawCellValue(node, c, api)),
      );
    }
    return out;
  }

  /** Marks the aggregate cells (and rows) whose values differ from the snapshot. */
  addTreeAggregateChanges(
    cellChanges: Map<string, CellChangePatch>,
    before: Map<string, unknown[]>,
  ): void {
    const aggCols = this.host.columnController.getAllColumns().filter((c) => c.aggFunc);
    const api = this.host.getApi();
    for (const node of this.host.rowModel.getDisplayedNodes()) {
      if (!node.isGroupRow && !node.hasChildren) continue;
      const prev = before.get(node.id);
      let rowChanged = !prev;
      aggCols.forEach((col, i) => {
        const value = getRawCellValue(node, col, api);
        if (prev && sameCellValue(prev[i], value)) return;
        rowChanged = true;
        const key = `${node.id}\u0001${col.colId}`;
        if (!cellChanges.has(key)) cellChanges.set(key, {});
      });
      if (rowChanged && !cellChanges.has(`${node.id}\u0001`)) {
        cellChanges.set(`${node.id}\u0001`, {});
      }
    }
  }
}
