import type { FilterModel, GridApi, ResolvedColDef, RowNode, SortModelItem } from '../api/types.js';
import { filterRowNodes, getRawCellValue } from './filter-engine.js';
import { sortRowNodes } from './sort-engine.js';

export interface TreeBuildConfig<TData> {
  /** Path segments of a row: the app's `getDataPath` for tree data, group keys + id for grouping. */
  getPath: (node: RowNode<TData>) => string[];
  treeColDef?: ResolvedColDef<TData, unknown>;
  /**
   * Fills extra fields of a synthesized group row's data (row grouping: the grouped columns'
   * values). Runs before the tree column's key and the aggregates are written.
   */
  fillGroupData?: (
    data: Record<string, unknown>,
    level: number,
    realDescendants: RowNode<TData>[],
  ) => void;
  groupDefaultExpanded: number;
  /**
   * Pivot mode: the data rows stay out of the displayed and ordered rows, so the deepest
   * group rows are the leaves.
   */
  hideLeafRows?: boolean;
  /**
   * Called with the filtered data rows before the group rows are aggregated; returns the
   * columns to aggregate and sort by (pivot mode generates columns from those rows).
   */
  resolveColumns?: (realFilteredNodes: RowNode<TData>[]) => ResolvedColDef<TData, unknown>[];
  expandAllMode: 'all' | 'none' | null;
  expandedOverrides: ReadonlyMap<string, boolean>;
  filterCollapsedIds: ReadonlySet<string>;
}

export interface TreeBuildResult<TData> {
  /** Visible flattened rows in display order (respecting expanded/collapsed branches). */
  flattenedNodes: RowNode<TData>[];
  /** All real (non-synthesized) rows that matched the active filters (or all real rows when unfiltered). */
  realFilteredNodes: RowNode<TData>[];
  /** Lookup map of all tree nodes (real + synthesized filler group nodes) by ID. */
  nodeById: Map<string, RowNode<TData>>;
  /** IDs of every tree node in the filtered tree that has children. */
  expandableIds: string[];
  /** IDs of currently expanded tree nodes in the filtered tree. */
  expandedIds: string[];
  /** Every node of the filtered tree in hierarchical display order, collapsed branches included. */
  orderedNodes: RowNode<TData>[];
  /**
   * The built tree, to flatten again with `flattenBuiltTree` when only the expansion changes
   * (no filtering, grouping, aggregating or sorting runs then).
   */
  tree: BuiltTree<TData>;
}

/** The expansion inputs of a tree flatten; all other inputs belong to the built tree. */
export type TreeExpansionConfig<TData> = Pick<
  TreeBuildConfig<TData>,
  'groupDefaultExpanded' | 'expandAllMode' | 'expandedOverrides' | 'filterCollapsedIds'
>;

/**
 * A filtered, aggregated and sorted tree from `buildTreeResult`. Only `flattenBuiltTree` reads
 * it; it holds the nodes of the data it was built from, so it is stale once that data changes.
 */
export interface BuiltTree<TData> {
  /** The kept roots, siblings sorted, with their kept children. */
  readonly roots: readonly InternalTreeEntry<TData>[];
  /** Whether a filter was active when the tree was built. */
  readonly hasFilter: boolean;
  /** Pivot mode: data rows are not walked. */
  readonly hideLeafRows: boolean;
  /** The tree column's id at build time: filler group rows hold their key in its field. */
  readonly treeColId: string | undefined;
}

/** The outputs of a flatten that depend on the expansion. */
export interface TreeFlattenResult<TData> {
  /** Visible flattened rows in display order (respecting expanded/collapsed branches). */
  flattenedNodes: RowNode<TData>[];
  /** IDs of currently expanded tree nodes in the filtered tree. */
  expandedIds: string[];
}

/** @internal A node of the tree being built. */
export interface InternalTreeEntry<TData> {
  key: string;
  pathKey: string;
  path: string[];
  level: number;
  parent: InternalTreeEntry<TData> | null;
  node: RowNode<TData> | null;
  children: InternalTreeEntry<TData>[];
  childrenByKey: Map<string, InternalTreeEntry<TData>>;
  matchedSelf: boolean;
  hasMatchingDescendant: boolean;
  descendantCount: number;
}

/** Shared by built entries once their lookup map is no longer needed. */
const NO_CHILDREN_BY_KEY = new Map<string, never>();

function makePathKey(path: string[]): string {
  let key = '';
  for (let i = 0; i < path.length; i++) {
    const seg = path[i] ?? '';
    if (i > 0) key += '|';
    key += `${seg.length}:${seg}`;
  }
  return key;
}

function setNestedField(target: Record<string, unknown>, field: string, value: unknown): void {
  if (!field.includes('.')) {
    target[field] = value;
    return;
  }
  const parts = field.split('.');
  let current: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]!;
    if (typeof current[part] !== 'object' || current[part] === null) {
      current[part] = {};
    }
    current = current[part] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]!] = value;
}

function toAggregatableNumbers(values: unknown[]): number[] {
  const out: number[] = [];
  for (const v of values) {
    if (typeof v === 'number') {
      if (Number.isFinite(v)) out.push(v);
    } else if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) out.push(n);
    }
  }
  return out;
}

export function computeGroupAggregation<TData>(
  col: ResolvedColDef<TData, unknown>,
  descendants: RowNode<TData>[],
  api: GridApi<TData>,
): unknown {
  if (!col.aggFunc) return undefined;
  const values = descendants.map((n) => getRawCellValue(n, col, api));
  if (typeof col.aggFunc === 'function') {
    return col.aggFunc({ values, nodes: descendants, colDef: col, api });
  }
  const nums = toAggregatableNumbers(values);
  switch (col.aggFunc) {
    case 'count':
      return values.filter((v) => v !== null && v !== undefined && v !== '').length;
    case 'sum':
      return nums.reduce((acc, n) => acc + n, 0);
    case 'avg':
      return nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    case 'min':
      return nums.length > 0 ? nums.reduce((a, b) => Math.min(a, b)) : null;
    case 'max':
      return nums.length > 0 ? nums.reduce((a, b) => Math.max(a, b)) : null;
  }
}

export function clearTreeMetadata<TData>(nodes: RowNode<TData>[]): void {
  for (const node of nodes) {
    node.treeLevel = undefined;
    node.parentId = undefined;
    node.treePath = undefined;
    node.hasChildren = undefined;
    node.childCount = undefined;
    node.descendantCount = undefined;
    node.expanded = undefined;
    node.isGroupRow = undefined;
    node.treeGroupKey = undefined;
  }
}

/**
 * Builds a hierarchical tree from flat `RowNode`s using `getDataPath`, applies filtering
 * (retaining ancestors of matching descendants), computes aggregations for synthesized group rows,
 * sorts siblings within each level, and flattens expanded branches into display order.
 */
export function buildTreeResult<TData>(
  allNodes: RowNode<TData>[],
  columns: ResolvedColDef<TData, unknown>[],
  filterModel: FilterModel,
  quickFilterText: string,
  sortModel: SortModelItem[],
  api: GridApi<TData>,
  config: TreeBuildConfig<TData>,
  searchSyntax = true,
  externalFilter: ((node: RowNode<TData>) => boolean) | null = null,
): TreeBuildResult<TData> {
  const hasFilter =
    Object.keys(filterModel).length > 0 ||
    quickFilterText.trim().length > 0 ||
    externalFilter !== null;
  const realFilteredNodes = hasFilter
    ? filterRowNodes(
        allNodes,
        columns,
        filterModel,
        quickFilterText,
        api,
        searchSyntax,
        externalFilter,
      )
    : allNodes;
  const matchedIds = hasFilter ? new Set(realFilteredNodes.map((n) => n.id)) : null;
  if (config.resolveColumns) columns = config.resolveColumns(realFilteredNodes);

  const roots: InternalTreeEntry<TData>[] = [];
  const rootByKey = new Map<string, InternalTreeEntry<TData>>();

  const ensureEntry = (
    parent: InternalTreeEntry<TData> | null,
    segment: string,
    path: string[],
    level: number,
  ): InternalTreeEntry<TData> => {
    const map = parent ? parent.childrenByKey : rootByKey;
    const existing = map.get(segment);
    if (existing) return existing;
    const entry: InternalTreeEntry<TData> = {
      key: segment,
      pathKey: makePathKey(path),
      path,
      level,
      parent,
      node: null,
      children: [],
      childrenByKey: new Map(),
      matchedSelf: false,
      hasMatchingDescendant: false,
      descendantCount: 0,
    };
    map.set(segment, entry);
    if (parent) {
      parent.children.push(entry);
    } else {
      roots.push(entry);
    }
    return entry;
  };

  for (const node of allNodes) {
    const rawPath = config.getPath(node);
    const segments =
      Array.isArray(rawPath) && rawPath.length > 0
        ? rawPath.map((s) => String(s))
        : [String(node.id)];

    let parent: InternalTreeEntry<TData> | null = null;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const subPath = segments.slice(0, i + 1);
      if (i === segments.length - 1) {
        const map = parent ? parent.childrenByKey : rootByKey;
        const existing = map.get(seg);
        if (existing && existing.node === null) {
          existing.node = node;
        } else if (!existing) {
          const entry = ensureEntry(parent, seg, subPath, i);
          entry.node = node;
        } else {
          // Duplicate path: attach as a sibling entry so no row is ever silently dropped
          const dupEntry: InternalTreeEntry<TData> = {
            key: seg,
            pathKey: `${makePathKey(subPath)}#${node.id}`,
            path: subPath,
            level: i,
            parent,
            node,
            children: [],
            childrenByKey: new Map(),
            matchedSelf: false,
            hasMatchingDescendant: false,
            descendantCount: 0,
          };
          if (parent) {
            parent.children.push(dupEntry);
          } else {
            roots.push(dupEntry);
          }
        }
      } else {
        parent = ensureEntry(parent, seg, subPath, i);
      }
    }
  }

  // Prune branches that do not match the active filter and collect real descendants for rollups
  const aggColumns = columns.filter((c) => Boolean(c.aggFunc) && Boolean(c.field));
  const nodeById = new Map<string, RowNode<TData>>();

  const finalizeEntry = (
    entry: InternalTreeEntry<TData>,
  ): { keep: boolean; realDescendants: RowNode<TData>[] } => {
    const keptChildren: InternalTreeEntry<TData>[] = [];
    const realDescendants: RowNode<TData>[] = [];
    // Only the build looks children up by key; the tree is kept for re-flattens
    entry.childrenByKey = NO_CHILDREN_BY_KEY;

    for (const child of entry.children) {
      const childRes = finalizeEntry(child);
      if (childRes.keep) {
        keptChildren.push(child);
        if (child.node && !child.node.isGroupRow) {
          realDescendants.push(child.node);
        }
        for (const desc of childRes.realDescendants) {
          realDescendants.push(desc);
        }
      }
    }

    entry.children = keptChildren;
    entry.descendantCount = realDescendants.length;
    const matchedSelf =
      entry.node !== null && (matchedIds === null || matchedIds.has(entry.node.id));
    entry.matchedSelf = matchedSelf;
    entry.hasMatchingDescendant = keptChildren.length > 0;

    const keep = hasFilter ? matchedSelf || entry.hasMatchingDescendant : true;
    if (!keep) {
      return { keep: false, realDescendants: [] };
    }

    if (entry.node === null) {
      // Synthesize a filler group row for intermediate path segments without a backing row
      const synthData: Record<string, unknown> = {};
      config.fillGroupData?.(synthData, entry.level, realDescendants);
      if (config.treeColDef?.field) {
        setNestedField(synthData, config.treeColDef.field, entry.key);
      }
      for (const col of aggColumns) {
        if (!col.field) continue;
        const aggVal = computeGroupAggregation(col, realDescendants, api);
        if (aggVal !== undefined) {
          setNestedField(synthData, col.field, aggVal);
        }
      }
      entry.node = {
        id: `__st_tree_group__:${entry.pathKey}`,
        data: synthData as TData,
        sourceIndex: -1,
        rowIndex: -1,
        selected: false,
        isGroupRow: true,
      };
    } else {
      entry.node.isGroupRow = false;
    }

    return { keep: true, realDescendants };
  };

  const keptRoots: InternalTreeEntry<TData>[] = [];
  for (const root of roots) {
    const res = finalizeEntry(root);
    if (res.keep) keptRoots.push(root);
  }

  // Sort siblings recursively within each parent while preserving hierarchy
  const sortEntries = (entries: InternalTreeEntry<TData>[]): InternalTreeEntry<TData>[] => {
    if (sortModel.length === 0) return entries;

    let ordered = entries;
    if (entries.length > 1) {
      const entryByNode = new Map<RowNode<TData>, InternalTreeEntry<TData>>();
      const siblingNodes: RowNode<TData>[] = [];
      for (const e of entries) {
        if (e.node) {
          entryByNode.set(e.node, e);
          siblingNodes.push(e.node);
        }
      }
      const sortedNodes = sortRowNodes(siblingNodes, sortModel, columns, api);
      ordered = sortedNodes.map((n) => entryByNode.get(n)!);
    }

    for (const e of ordered) {
      if (e.children.length > 0) {
        e.children = sortEntries(e.children);
      }
    }
    return ordered;
  };

  const orderedRoots = sortEntries(keptRoots);
  const tree: BuiltTree<TData> = {
    roots: orderedRoots,
    hasFilter,
    hideLeafRows: Boolean(config.hideLeafRows),
    treeColId: config.treeColDef?.colId,
  };

  const orderedNodes: RowNode<TData>[] = [];
  const expandableIds: string[] = [];
  const { flattenedNodes, expandedIds } = flattenTree(tree, config, (node, hasChildren) => {
    nodeById.set(node.id, node);
    orderedNodes.push(node);
    if (hasChildren) expandableIds.push(node.id);
  });

  return {
    flattenedNodes,
    realFilteredNodes,
    nodeById,
    expandableIds,
    expandedIds,
    orderedNodes,
    tree,
  };
}

/**
 * Flattens a tree built by `buildTreeResult` again for new expansion state: sets each node's
 * `expanded` and returns the visible rows and the expanded ids. The tree's nodes, their order,
 * aggregates and the other tree fields stay as built.
 */
export function flattenBuiltTree<TData>(
  tree: BuiltTree<TData>,
  expansion: TreeExpansionConfig<TData>,
): TreeFlattenResult<TData> {
  return flattenTree(tree, expansion, null);
}

/**
 * Walks the whole built tree in display order, collapsed branches too (their nodes keep an
 * `expanded` state of their own). On the first flatten after a build, `onNode` gets every node
 * and the tree fields are written; later flattens only write `expanded`.
 */
function flattenTree<TData>(
  tree: BuiltTree<TData>,
  config: TreeExpansionConfig<TData>,
  onNode: ((node: RowNode<TData>, hasChildren: boolean) => void) | null,
): TreeFlattenResult<TData> {
  const { hasFilter, hideLeafRows } = tree;
  const flattenedNodes: RowNode<TData>[] = [];
  const expandedIds: string[] = [];

  const isExpanded = (entry: InternalTreeEntry<TData>, nodeId: string): boolean => {
    if (entry.children.length === 0) return false;
    // While a filter/search is active, auto-expand ancestors leading to matching descendants
    // unless the user explicitly collapsed that branch during the active filter.
    if (hasFilter && entry.hasMatchingDescendant) {
      return !config.filterCollapsedIds.has(nodeId);
    }
    const override = config.expandedOverrides.get(nodeId);
    if (override !== undefined) return override;
    if (config.expandAllMode === 'all') return true;
    if (config.expandAllMode === 'none') return false;
    return config.groupDefaultExpanded === -1 || entry.level < config.groupDefaultExpanded;
  };

  const walk = (
    entries: readonly InternalTreeEntry<TData>[],
    parentId: string | null,
    visible: boolean,
  ) => {
    for (const entry of entries) {
      const node = entry.node!;
      if (hideLeafRows && !node.isGroupRow) continue;
      const children = hideLeafRows
        ? entry.children.filter((c) => c.node?.isGroupRow)
        : entry.children;
      const hasChildren = children.length > 0;
      const expanded = isExpanded(entry, node.id);

      if (onNode) {
        node.treeLevel = entry.level;
        node.parentId = parentId;
        node.treePath = entry.path;
        node.hasChildren = hasChildren;
        node.childCount = children.length;
        node.descendantCount = entry.descendantCount;
        node.treeGroupKey = entry.key;
        onNode(node, hasChildren);
      }
      node.expanded = hasChildren ? expanded : false;
      if (hasChildren && expanded) expandedIds.push(node.id);

      if (visible) {
        flattenedNodes.push(node);
      }

      if (hasChildren) {
        walk(children, node.id, visible && expanded);
      }
    }
  };

  walk(tree.roots, null, true);
  return { flattenedNodes, expandedIds };
}
