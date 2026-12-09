import type {
  FilterModel,
  GridApi,
  PaginationState,
  ResolvedColDef,
  RowDataTransaction,
  RowModelType,
  RowNode,
  SortModelItem,
} from '../api/types.js';
import {
  BLANK_SET_KEY,
  filterRowNodes,
  getCellSetKey,
  getRawCellValue,
  QuickFilterCache,
} from './filter-engine.js';
import { sortRowNodes } from './sort-engine.js';
import {
  type BuiltTree,
  buildTreeResult,
  clearTreeMetadata,
  flattenBuiltTree,
  type TreeBuildConfig,
} from './tree-model.js';

/** Cache key suffix of a column's distinct values without the blank values of tree parents. */
const TREE_DISTINCT_SUFFIX = '\u0001tree';

/**
 * A transaction resolved against the current rows (see `RowModel.planTransaction`): the
 * nodes it removes and updates, and the rows it adds with their ids.
 */
export interface RowTransactionPlan<TData> {
  remove: RowNode<TData>[];
  /** In transaction order; a row updated twice is listed twice (the last data wins). */
  update: Array<{ node: RowNode<TData>; data: TData }>;
  /** The new rows; `id` is null without `getRowId` (a new default id is made). */
  add: Array<{ id: string | null; data: TData }>;
  addIndex?: number;
}

export class RowModel<TData = Record<string, unknown>> {
  private mode: RowModelType = 'clientSide';
  private allNodes: RowNode<TData>[] = [];
  private nodeById = new Map<string, RowNode<TData>>();
  private treeNodeById = new Map<string, RowNode<TData>>();
  private filteredNodes: RowNode<TData>[] = [];
  private realFilteredNodes: RowNode<TData>[] = [];
  private sortedNodes: RowNode<TData>[] = [];
  private displayedNodes: RowNode<TData>[] = [];
  private treeExpandableIds: string[] = [];
  private treeExpandedIds: string[] = [];
  private treeOrderedNodes: RowNode<TData>[] = [];
  /**
   * The tree the last recompute built (tree data / row grouping), for `reflattenTree`. Dropped
   * whenever the rows change, so it never describes other data.
   */
  private builtTree: BuiltTree<TData> | null = null;

  private serverTotalRows = 0;
  private serverDistinctValues: Record<string, string[]> = {};

  private currentPage = 0;
  private pageSize = 25;
  private paginationEnabled = false;
  /** `searchSyntax`: column-scoped terms in the global search. */
  private searchSyntax = true;
  /** `locale`: how numbers typed in the global search read. */
  private locale: string | undefined = undefined;
  private externalFilter: ((node: RowNode<TData>) => boolean) | null = null;
  /** Each row's quick-filter text, kept between filter runs (see `QuickFilterCache`). */
  readonly quickFilterCache = new QuickFilterCache<TData>();

  /**
   * Default row ids (no getRowId) are tied to the row object, so they survive removals and
   * re-orderings. The first load still yields "0".."n-1", matching the row positions.
   */
  private autoIds = new WeakMap<object, string>();
  /**
   * Distinct values per column (set filters, select editors), with the column definition they
   * were read with. They stay while the rows only sort, filter or expand; new data, a column
   * definition swapped in under the same id and `invalidateDistinctValues` drop them.
   */
  private distinctCache = new Map<
    string,
    { colDef: ResolvedColDef<TData, unknown>; values: readonly string[] }
  >();
  private nextAutoId = 0;
  /** Whether the duplicate `getRowId` warning was logged (once per grid). */
  private duplicateIdWarned = false;
  /** Whether two rows of the current data share an id (transactions then rebuild all rows). */
  private hasDuplicateIds = false;
  /**
   * Whether every row in allNodes has its own id, as client-side data loaded by setRowData
   * (and kept by patchRows and moveRow). Server rows can repeat an id, and stay in allNodes
   * when the grid switches to client-side without new row data (see findNodesInOrder).
   */
  private clientIdsUnique = true;

  setMode(mode: RowModelType): void {
    this.mode = mode;
    this.builtTree = null;
  }

  getMode(): RowModelType {
    return this.mode;
  }

  /**
   * Lets go of every row node and the values cached from them, so a destroyed grid does not
   * keep the data set alive. The mode and the pagination settings stay.
   */
  clear(): void {
    this.allNodes = [];
    this.nodeById = new Map();
    this.hasDuplicateIds = false;
    this.clientIdsUnique = true;
    this.treeNodeById = new Map();
    this.filteredNodes = [];
    this.realFilteredNodes = [];
    this.sortedNodes = [];
    this.displayedNodes = [];
    this.treeExpandableIds = [];
    this.treeExpandedIds = [];
    this.treeOrderedNodes = [];
    this.builtTree = null;
    this.serverTotalRows = 0;
    this.serverDistinctValues = {};
    this.externalFilter = null;
    this.autoIds = new WeakMap();
    this.distinctCache = new Map();
  }

  setRowData(
    rowData: TData[],
    getRowId?: (params: { data: TData; index: number }) => string,
    selectedIds?: ReadonlySet<string>,
  ): void {
    const nextNodes: RowNode<TData>[] = [];
    const nextMap = new Map<string, RowNode<TData>>();
    const prevNodes = this.allNodes;
    const prevObjects = getRowId ? null : new Set<unknown>(prevNodes.map((n) => n.data));
    const nextObjects = getRowId ? null : new Set<unknown>(rowData);
    let duplicates = false;

    rowData.forEach((data, index) => {
      const id = getRowId
        ? String(getRowId({ data, index }))
        : this.autoRowId(data, index, prevNodes, prevObjects!, nextObjects!, nextMap);
      const node: RowNode<TData> = {
        id,
        data,
        sourceIndex: index,
        rowIndex: index,
        selected: selectedIds ? selectedIds.has(id) : false,
      };
      nextNodes.push(node);
      if (getRowId) {
        if (nextMap.has(id)) duplicates = true;
        this.noteDuplicateId(nextMap, id, index);
      }
      nextMap.set(id, node);
    });

    this.allNodes = nextNodes;
    this.nodeById = nextMap;
    this.hasDuplicateIds = duplicates;
    this.clientIdsUnique = !duplicates;
    this.builtTree = null;
    this.distinctCache.clear();
  }

  /**
   * Resolves a client-side transaction against the current rows without changing them, so the
   * caller can read the old values of the rows it updates first. Rows are found by `getRowId`,
   * or without it by object identity; rows the grid does not have are skipped.
   *
   * Returns null when the rows cannot be patched in place with the same result as rebuilding
   * them with `setRowData`: rows sharing an id, an added id that exists or repeats, rows that
   * are not objects without `getRowId`, or a remove and an add in one transaction without
   * `getRowId` (new rows can then take over the ids of removed ones).
   */
  planTransaction(
    tx: RowDataTransaction<TData>,
    getRowId?: (params: { data: TData; index: number }) => string,
  ): RowTransactionPlan<TData> | null {
    if (this.hasDuplicateIds) return null;
    const removeData = tx.remove ?? [];
    const updateData = tx.update ?? [];
    const addData = tx.add ?? [];
    if (!getRowId) {
      if (removeData.length > 0 && addData.length > 0) return null;
      const isObject = (d: TData) => typeof d === 'object' && d !== null;
      if (!removeData.every(isObject) || !updateData.every(isObject) || !addData.every(isObject)) {
        return null;
      }
    }
    const find = (data: TData, index: number): RowNode<TData> | undefined => {
      if (getRowId) return this.nodeById.get(String(getRowId({ data, index })));
      const id = this.autoIds.get(data as object);
      const node = id !== undefined ? this.nodeById.get(id) : undefined;
      return node && node.data === data ? node : undefined;
    };

    const removed = new Set<RowNode<TData>>();
    removeData.forEach((data, i) => {
      const node = find(data, i);
      if (node) removed.add(node);
    });
    const update: RowTransactionPlan<TData>['update'] = [];
    updateData.forEach((data, i) => {
      const node = find(data, i);
      if (node && !removed.has(node)) update.push({ node, data });
    });
    const add: RowTransactionPlan<TData>['add'] = [];
    const addedIds = new Set<string>();
    for (let i = 0; i < addData.length; i++) {
      const data = addData[i]!;
      if (!getRowId) {
        add.push({ id: null, data });
        continue;
      }
      const id = String(getRowId({ data, index: i }));
      const existing = this.nodeById.get(id);
      if (addedIds.has(id) || (existing && !removed.has(existing))) return null;
      addedIds.add(id);
      add.push({ id, data });
    }
    return { remove: [...removed], update, add, addIndex: tx.addIndex };
  }

  /**
   * Applies a plan from `planTransaction` in place: unchanged rows keep their nodes, updated
   * rows keep their node with the new data, removed rows leave, and new nodes go in at
   * `addIndex` (the end by default). Returns the new nodes. Call `recompute` afterwards.
   */
  patchRows(plan: RowTransactionPlan<TData>, selectedIds?: ReadonlySet<string>): RowNode<TData>[] {
    let nodes = this.allNodes;
    if (plan.remove.length > 0) {
      const gone = new Set(plan.remove);
      nodes = nodes.filter((n) => !gone.has(n));
      for (const node of plan.remove) {
        if (this.nodeById.get(node.id) === node) this.nodeById.delete(node.id);
      }
    }
    for (const { node, data } of plan.update) node.data = data;
    // The node stays, and an update can pass the same object changed in place: search it afresh
    this.quickFilterCache.invalidate(plan.update.map((u) => u.node));
    const added = plan.add.map(({ id, data }) => {
      const nodeId = id ?? this.newAutoId(data);
      const node: RowNode<TData> = {
        id: nodeId,
        data,
        sourceIndex: 0,
        rowIndex: 0,
        selected: selectedIds ? selectedIds.has(nodeId) : false,
      };
      this.nodeById.set(nodeId, node);
      return node;
    });
    if (added.length > 0) {
      const at =
        plan.addIndex !== undefined
          ? Math.max(0, Math.min(nodes.length, plan.addIndex))
          : nodes.length;
      // No spread into call arguments: large batches would overflow the stack
      nodes = [...nodes.slice(0, at), ...added, ...nodes.slice(at)];
    }
    if (nodes !== this.allNodes) {
      nodes.forEach((n, i) => {
        n.sourceIndex = i;
      });
      for (const node of added) node.rowIndex = node.sourceIndex;
      this.allNodes = nodes;
    }
    // Updated rows can move to other groups
    this.builtTree = null;
    this.distinctCache.clear();
    return added;
  }

  /** A default id no row has had (see `autoRowId`), remembered for the row object. */
  private newAutoId(data: TData): string {
    let id = String(this.nextAutoId++);
    while (this.nodeById.has(id)) id = String(this.nextAutoId++);
    if (typeof data === 'object' && data !== null) this.autoIds.set(data as object, id);
    return id;
  }

  /**
   * Warns (once per grid) when `getRowId` gives a row the id of an earlier row. Lookups by
   * id (getRowNode, transactions, selection) then reach only one of them.
   */
  private noteDuplicateId(seen: Map<string, RowNode<TData>>, id: string, index: number): void {
    if (this.duplicateIdWarned) return;
    const first = seen.get(id);
    if (!first) return;
    this.duplicateIdWarned = true;
    console.warn(
      `Stramien: getRowId returned the duplicate id "${id}" for rows ${first.sourceIndex} and ${index}. Row ids must be unique: getRowNode, transactions and selection reach only one of these rows.`,
    );
  }

  /**
   * Default id for a row: an object keeps the id it was first given while it stays in the
   * data (so removals and re-orderings do not move selection onto other rows). A new
   * object that takes the place of an object that left the data inherits that position's
   * id, so replacing rows with updated copies (immutable data) keeps ids stable too.
   */
  private autoRowId(
    data: TData,
    index: number,
    prevNodes: RowNode<TData>[],
    prevObjects: Set<unknown>,
    nextObjects: Set<unknown>,
    used: Map<string, unknown>,
  ): string {
    const isObject = typeof data === 'object' && data !== null;
    const existing = isObject ? this.autoIds.get(data) : undefined;
    // The same object listed twice still needs two distinct ids
    if (existing !== undefined && !used.has(existing) && prevObjects.has(data)) {
      return existing;
    }
    const prev = prevNodes[index];
    let id: string;
    if (prev && !nextObjects.has(prev.data) && !used.has(prev.id)) {
      id = prev.id;
    } else {
      id = String(this.nextAutoId++);
      // Never hand out an id that an earlier load used for a different row
      while (used.has(id)) id = String(this.nextAutoId++);
    }
    if (isObject) this.autoIds.set(data as object, id);
    return id;
  }

  setServerPageData(
    rows: TData[],
    totalRows: number,
    getRowId?: (params: { data: TData; index: number }) => string,
    selectedIds?: ReadonlySet<string>,
    distinctValues?: Record<string, string[]>,
  ): void {
    this.serverTotalRows = Math.max(0, totalRows);
    if (distinctValues) {
      this.serverDistinctValues = { ...this.serverDistinctValues, ...distinctValues };
    }
    const offset = this.paginationEnabled ? this.currentPage * this.pageSize : 0;
    const nextNodes: RowNode<TData>[] = [];
    const nextMap = new Map<string, RowNode<TData>>();

    rows.forEach((data, index) => {
      const globalIdx = offset + index;
      const id = getRowId ? String(getRowId({ data, index: globalIdx })) : String(globalIdx);
      const node: RowNode<TData> = {
        id,
        data,
        sourceIndex: globalIdx,
        rowIndex: index,
        selected: selectedIds ? selectedIds.has(id) : false,
      };
      nextNodes.push(node);
      if (getRowId) this.noteDuplicateId(nextMap, id, globalIdx);
      nextMap.set(id, node);
    });

    this.allNodes = nextNodes;
    this.nodeById = nextMap;
    this.clientIdsUnique = false;
    this.treeNodeById.clear();
    this.treeExpandableIds = [];
    this.treeExpandedIds = [];
    this.treeOrderedNodes = [];
    this.builtTree = null;
    this.distinctCache.clear();
    this.filteredNodes = nextNodes;
    this.realFilteredNodes = nextNodes;
    this.sortedNodes = nextNodes;
    this.displayedNodes = nextNodes;
  }

  /** `rowDragManaged`: moves a row to another place in the data order. */
  moveRow(rowId: string, toIndex: number): boolean {
    const from = this.allNodes.findIndex((n) => n.id === rowId);
    if (from < 0) return false;
    const to = Math.max(0, Math.min(this.allNodes.length - 1, toIndex));
    if (from === to) return false;
    const next = [...this.allNodes];
    const [node] = next.splice(from, 1);
    next.splice(to, 0, node!);
    next.forEach((n, i) => {
      n.sourceIndex = i;
    });
    this.allNodes = next;
    this.builtTree = null;
    return true;
  }

  setSearchSyntax(enabled: boolean): void {
    this.searchSyntax = enabled;
  }

  /** The grid's `locale` for the next recompute. */
  setLocale(locale: string | undefined): void {
    this.locale = locale;
  }

  /** The app's own filter for the next recompute, or `null` when none is present. */
  setExternalFilter(filter: ((node: RowNode<TData>) => boolean) | null): void {
    this.externalFilter = filter;
  }

  /**
   * Adds the next page of a cursor datasource, or the next block of an offset datasource
   * without pagination, after the rows loaded so far. Without `getRowId`, ids continue from
   * the loaded row count. `totalRows` is the count the server reports; the total is never less
   * than the rows loaded (leave it out to count only those).
   */
  appendServerRows(
    rows: TData[],
    getRowId?: (params: { data: TData; index: number }) => string,
    selectedIds?: ReadonlySet<string>,
    distinctValues?: Record<string, string[]>,
    totalRows = 0,
  ): void {
    if (distinctValues) {
      this.serverDistinctValues = { ...this.serverDistinctValues, ...distinctValues };
    }
    const offset = this.allNodes.length;
    const next = [...this.allNodes];
    rows.forEach((data, index) => {
      const globalIdx = offset + index;
      const id = getRowId ? String(getRowId({ data, index: globalIdx })) : String(globalIdx);
      // A row the server sends again (it moved past the cursor) is not listed twice
      if (this.nodeById.has(id)) return;
      const node: RowNode<TData> = {
        id,
        data,
        sourceIndex: globalIdx,
        rowIndex: next.length,
        selected: selectedIds ? selectedIds.has(id) : false,
      };
      next.push(node);
      this.nodeById.set(id, node);
    });
    this.allNodes = next;
    this.clientIdsUnique = false;
    this.builtTree = null;
    this.serverTotalRows = Math.max(next.length, totalRows);
    this.distinctCache.clear();
    this.filteredNodes = next;
    this.realFilteredNodes = next;
    this.sortedNodes = next;
    this.displayedNodes = next;
  }

  configurePagination(enabled: boolean, pageSize: number): void {
    this.paginationEnabled = enabled;
    this.pageSize = Math.max(1, pageSize);
  }

  setCurrentPage(pageIndex: number): boolean {
    const totalPages = this.getTotalPages();
    const maxPage = totalPages > 0 ? totalPages - 1 : Math.max(0, pageIndex);
    const clamped = Math.max(0, Math.min(maxPage, pageIndex));
    if (clamped === this.currentPage) return false;
    this.currentPage = clamped;
    if (this.mode === 'clientSide') {
      this.sliceDisplayedRows();
    }
    return true;
  }

  setPageSize(pageSize: number): boolean {
    const next = Math.max(1, Math.floor(pageSize));
    if (next === this.pageSize) return false;
    this.pageSize = next;
    this.currentPage = 0;
    if (this.mode === 'clientSide') {
      this.sliceDisplayedRows();
    }
    return true;
  }

  resetPage(): void {
    this.currentPage = 0;
  }

  recompute(
    columns: ResolvedColDef<TData, unknown>[],
    filterModel: FilterModel,
    quickFilterText: string,
    sortModel: SortModelItem[],
    api: GridApi<TData>,
    treeConfig?: TreeBuildConfig<TData> | null,
  ): void {
    // Tree data leaves out the blank values of parents, which the tree built here decides (a
    // filter can prune a parent's children): those lists are read again. Other columns keep
    // theirs, as sorting, filtering and expanding change no cell values.
    for (const key of this.distinctCache.keys()) {
      if (key.endsWith(TREE_DISTINCT_SUFFIX)) this.distinctCache.delete(key);
    }
    this.builtTree = null;
    if (this.mode === 'serverSide') {
      this.displayedNodes.forEach((node, idx) => {
        node.rowIndex = idx;
      });
      return;
    }
    if (treeConfig) {
      const res = buildTreeResult(
        this.allNodes,
        columns,
        filterModel,
        quickFilterText,
        sortModel,
        api,
        treeConfig,
        this.searchSyntax,
        this.externalFilter,
        this.locale,
        this.quickFilterCache,
      );
      this.filteredNodes = res.flattenedNodes;
      this.realFilteredNodes = res.realFilteredNodes;
      this.sortedNodes = res.flattenedNodes;
      this.treeNodeById = res.nodeById;
      this.treeExpandableIds = res.expandableIds;
      this.treeExpandedIds = res.expandedIds;
      this.treeOrderedNodes = res.orderedNodes;
      this.builtTree = res.tree;
    } else {
      if (this.treeNodeById.size > 0) {
        clearTreeMetadata(this.allNodes);
        this.treeNodeById.clear();
        this.treeExpandableIds = [];
        this.treeExpandedIds = [];
        this.treeOrderedNodes = [];
      }
      this.filteredNodes = filterRowNodes(
        this.allNodes,
        columns,
        filterModel,
        quickFilterText,
        api,
        this.searchSyntax,
        this.externalFilter,
        this.locale,
        this.quickFilterCache,
      );
      this.realFilteredNodes = this.filteredNodes;
      this.sortedNodes = sortRowNodes(this.filteredNodes, sortModel, columns, api);
    }
    this.sliceDisplayedRows();
  }

  /**
   * Tree data / row grouping: flattens the tree the last `recompute` built again for new
   * expansion state. Nothing is filtered, grouped, aggregated or sorted; the tree's nodes and
   * their order stay. Returns false, changing nothing, when there is no such tree, it was
   * built with a different filter state (`hasFilter`) or for another tree column: call
   * `recompute` then.
   */
  reflattenTree(config: TreeBuildConfig<TData>, hasFilter: boolean): boolean {
    const tree = this.builtTree;
    if (
      this.mode !== 'clientSide' ||
      !tree ||
      tree.hasFilter !== hasFilter ||
      tree.treeColId !== config.treeColDef?.colId
    ) {
      return false;
    }
    const res = flattenBuiltTree(tree, config);
    this.filteredNodes = res.flattenedNodes;
    this.sortedNodes = res.flattenedNodes;
    this.treeExpandedIds = res.expandedIds;
    this.sliceDisplayedRows();
    return true;
  }

  private sliceDisplayedRows(): void {
    if (!this.paginationEnabled) {
      this.displayedNodes = this.sortedNodes;
      this.currentPage = 0;
    } else {
      const totalPages = this.getTotalPages();
      if (this.currentPage >= totalPages) {
        this.currentPage = Math.max(0, totalPages - 1);
      }
      const start = this.currentPage * this.pageSize;
      const end = start + this.pageSize;
      this.displayedNodes = this.sortedNodes.slice(start, end);
    }

    this.displayedNodes.forEach((node, idx) => {
      node.rowIndex = idx;
    });
  }

  private getTotalRowCountInternal(): number {
    return this.mode === 'serverSide' ? this.serverTotalRows : this.sortedNodes.length;
  }

  private getTotalPages(): number {
    const total = this.getTotalRowCountInternal();
    if (!this.paginationEnabled) return total > 0 ? 1 : 0;
    return Math.ceil(total / this.pageSize);
  }

  getAllNodes(): RowNode<TData>[] {
    return this.allNodes;
  }

  getFilteredNodes(): RowNode<TData>[] {
    return this.filteredNodes;
  }

  getRealFilteredNodes(): RowNode<TData>[] {
    return this.realFilteredNodes;
  }

  getFilteredCount(): number {
    return this.mode === 'serverSide' ? this.serverTotalRows : this.realFilteredNodes.length;
  }

  getVisibleRowCount(): number {
    return this.mode === 'serverSide' ? this.serverTotalRows : this.sortedNodes.length;
  }

  getTotalCount(): number {
    return this.mode === 'serverSide' ? this.serverTotalRows : this.allNodes.length;
  }

  getSortedNodes(): RowNode<TData>[] {
    return this.sortedNodes;
  }

  getDisplayedNodes(): RowNode<TData>[] {
    return this.displayedNodes;
  }

  getNodeById(id: string): RowNode<TData> | undefined {
    return this.nodeById.get(id) ?? this.treeNodeById.get(id);
  }

  /**
   * The rows with the given ids, in data order, found by id instead of a scan of every row:
   * what `getAllNodes().filter((n) => ids.has(n.id))` returns. Null when that is not certain,
   * or a scan is cheaper: server-side rows (also left from before a switch to client-side),
   * rows sharing an id, an id that is not a row of the data, or many ids.
   */
  findNodesInOrder(ids: ReadonlySet<string>): RowNode<TData>[] | null {
    if (this.mode !== 'clientSide' || !this.clientIdsUnique) return null;
    const all = this.allNodes;
    // Sorting many rows costs more than the scan
    if (ids.size * 8 > all.length) return null;
    const out: RowNode<TData>[] = [];
    for (const id of ids) {
      const node = this.nodeById.get(id);
      // Client-side, sourceIndex is the row's place in allNodes; anything else: scan
      if (!node || all[node.sourceIndex] !== node) return null;
      out.push(node);
    }
    return out.sort((a, b) => a.sourceIndex - b.sourceIndex);
  }

  /**
   * Finds the row of the data with an id without a scan of every row: what a search of
   * `getAllNodes()` by id finds. Null when that is not certain: server-side rows (also left
   * from before a switch to client-side) or rows sharing an id (see findNodesInOrder).
   */
  dataNodeLookup(): ((id: string) => RowNode<TData> | undefined) | null {
    if (this.mode !== 'clientSide' || !this.clientIdsUnique) return null;
    return (id) => this.nodeById.get(id);
  }

  getExpandableTreeNodeIds(): string[] {
    return [...this.treeExpandableIds];
  }

  getExpandedTreeNodeIds(): string[] {
    return [...this.treeExpandedIds];
  }

  /** Tree data / row grouping: every node of the filtered tree in display order, collapsed ones included. */
  getTreeOrderedNodes(): RowNode<TData>[] {
    return this.treeOrderedNodes;
  }

  getPaginationState(): PaginationState {
    const totalRows = this.getTotalRowCountInternal();
    const totalPages = this.getTotalPages();
    const startRow =
      totalRows === 0 ? 0 : this.paginationEnabled ? this.currentPage * this.pageSize + 1 : 1;
    const endRow =
      totalRows === 0
        ? 0
        : this.paginationEnabled
          ? Math.min(totalRows, (this.currentPage + 1) * this.pageSize)
          : Math.min(totalRows, this.displayedNodes.length);

    return {
      enabled: this.paginationEnabled,
      currentPage: this.currentPage,
      pageSize: this.pageSize,
      totalRows,
      totalPages,
      startRow,
      endRow,
    };
  }

  /**
   * Distinct set filter keys of a column. With `skipBlankParents` (tree data), empty values
   * of rows that have children are left out: parents stay visible while a descendant
   * matches, so a blank choice for them filters nothing.
   */
  getDistinctValues(
    colDef: ResolvedColDef<TData, unknown>,
    api: GridApi<TData>,
    skipBlankParents = false,
  ): readonly string[] {
    if (this.mode === 'serverSide' && this.serverDistinctValues[colDef.colId]) {
      return this.serverDistinctValues[colDef.colId]!;
    }
    const cacheKey = skipBlankParents ? `${colDef.colId}${TREE_DISTINCT_SUFFIX}` : colDef.colId;
    const cached = this.distinctCache.get(cacheKey);
    if (cached && cached.colDef === colDef) return cached.values;
    const values = new Set<string>();
    for (const node of this.allNodes) {
      const raw = getRawCellValue(node, colDef, api);
      const key = getCellSetKey(node, colDef, raw, api);
      if (skipBlankParents && key === BLANK_SET_KEY && node.hasChildren) continue;
      values.add(key);
    }
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const sorted = [...values].sort((a, b) => collator.compare(a, b));
    this.distinctCache.set(cacheKey, { colDef, values: sorted });
    return sorted;
  }

  /**
   * Drops the cached distinct values of `colIds`, or of every column: for cells changed in
   * place, or getters and formatters that read something else than the row.
   */
  invalidateDistinctValues(colIds?: Iterable<string>): void {
    if (!colIds) {
      this.distinctCache.clear();
      return;
    }
    for (const colId of colIds) {
      this.distinctCache.delete(colId);
      this.distinctCache.delete(`${colId}${TREE_DISTINCT_SUFFIX}`);
    }
  }
}
