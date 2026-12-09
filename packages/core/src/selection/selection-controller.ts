import type { RowNode, RowSelectionConfig } from '../api/types.js';

export type HeaderCheckboxState = 'checked' | 'unchecked' | 'indeterminate';

/** The rows a transaction removed and added while it patched the rows in place. */
export interface PatchedRows<TData> {
  removed: readonly RowNode<TData>[];
  added: readonly RowNode<TData>[];
}

/** The full selection config of a `rowSelection` option; null for no selection (`false`). */
export function normalizeSelectionConfig<TData>(
  input?: 'single' | 'multiple' | RowSelectionConfig<TData> | false,
): RowSelectionConfig<TData> | null {
  if (!input) return null;
  if (typeof input === 'string') {
    return {
      mode: input,
      checkboxes: input === 'multiple',
      headerCheckbox: input === 'multiple',
      selectAll: 'filtered',
      enableClickSelection: true,
    };
  }
  return {
    mode: input.mode,
    checkboxes: input.checkboxes ?? input.mode === 'multiple',
    headerCheckbox: input.headerCheckbox ?? input.mode === 'multiple',
    selectAll: input.selectAll ?? 'filtered',
    enableClickSelection: input.enableClickSelection ?? true,
    isRowSelectable: input.isRowSelectable,
  };
}

export class SelectionController<TData = Record<string, unknown>> {
  private config: RowSelectionConfig<TData> | null = null;
  private selectedIds = new Set<string>();
  private lastAnchorId: string | null = null;
  /** The node of `lastAnchorId` when it became the anchor: its `rowIndex` (see selectRangeTo). */
  private lastAnchorNode: RowNode<TData> | null = null;
  /**
   * When true (server-side row model), selected ids that are not part of the currently
   * loaded rows are kept, together with the last node seen for them, instead of being pruned.
   */
  private retainMissing = false;
  private readonly retainedNodes = new Map<string, RowNode<TData>>();
  /**
   * The nodes whose `selected` flag is set, by id, so a change rewrites only the rows it
   * affects (filled by `syncNodes`, kept up to date by the targeted updates).
   */
  private readonly flaggedNodes = new Map<string, RowNode<TData>>();
  /**
   * The header checkbox counts of the select-all scope: the ids of its selectable rows and
   * how many of them are selected, for the scope rows identified by `key`. Each selection
   * change keeps `selected` up to date, so a click does not count the scope again; null until
   * the next read after the scope's rows may have changed (see getHeaderCheckboxState).
   */
  private scope: { key: unknown; ids: Set<string>; selected: number } | null = null;
  /**
   * The ids selected or deselected since the last `syncNodes`: apart from rows a transaction
   * removed or added, the only rows a full sync could change (see syncPatchedNodes). An id
   * selected through a row that is not a row of the data, such as a tree filler row in the
   * select-all scope, is dropped by the next sync.
   */
  private readonly touchedIds = new Set<string>();

  setConfig(config: RowSelectionConfig<TData> | null): void {
    this.config = config;
    // Another mode, select-all scope or isRowSelectable
    this.invalidateScope();
    if (!config) {
      this.clearSelected();
      this.retainedNodes.clear();
      this.setAnchor(null);
      this.unflagDeselected();
    } else if (config.mode === 'single' && this.selectedIds.size > 1) {
      const first = this.selectedIds.values().next().value;
      this.clearSelected();
      if (first !== undefined) this.addSelected(first);
      this.pruneRetained();
      this.unflagDeselected();
    }
  }

  /** Keep selection of rows that are not loaded (server-side pages) instead of pruning it. */
  setRetainMissing(retain: boolean): void {
    this.retainMissing = retain;
    if (!retain) this.retainedNodes.clear();
  }

  /** Adds an id that is not selected yet, counting it for the header checkbox. */
  private addSelected(id: string): void {
    this.selectedIds.add(id);
    this.touchedIds.add(id);
    if (this.scope?.ids.has(id)) this.scope.selected++;
  }

  /** Removes a selected id, uncounting it for the header checkbox; false if it was not selected. */
  private removeSelected(id: string): boolean {
    if (!this.selectedIds.delete(id)) return false;
    this.touchedIds.add(id);
    if (this.scope?.ids.has(id)) this.scope.selected--;
    return true;
  }

  private clearSelected(): void {
    for (const id of this.selectedIds) this.touchedIds.add(id);
    this.selectedIds.clear();
    if (this.scope) this.scope.selected = 0;
  }

  private setAnchor(node: RowNode<TData> | null): void {
    this.lastAnchorId = node ? node.id : null;
    this.lastAnchorNode = node;
  }

  /**
   * Forgets the header checkbox counts, so the next getHeaderCheckboxState counts the scope
   * again: for a change the scope key does not show, such as rows changed in place that
   * `isRowSelectable` reads.
   */
  invalidateScope(): void {
    this.scope = null;
  }

  private pruneRetained(): void {
    for (const id of [...this.retainedNodes.keys()]) {
      if (!this.selectedIds.has(id)) this.retainedNodes.delete(id);
    }
  }

  getConfig(): RowSelectionConfig<TData> | null {
    return this.config;
  }

  getSelectedIds(): ReadonlySet<string> {
    return this.selectedIds;
  }

  isSelectable(node: RowNode<TData>): boolean {
    if (!this.config) return false;
    return this.config.isRowSelectable ? this.config.isRowSelectable(node) : true;
  }

  /**
   * Writes `selected` onto the given nodes and drops selected ids that no longer exist
   * (unless missing rows are retained). Returns true when selected ids were dropped.
   */
  syncNodes(allNodes: RowNode<TData>[]): boolean {
    // A recompute: the scope's rows, and what isRowSelectable reads, may have changed
    this.invalidateScope();
    const validIds = new Set<string>();
    this.flaggedNodes.clear();
    for (const node of allNodes) {
      validIds.add(node.id);
      node.selected = this.selectedIds.has(node.id);
      if (node.selected) {
        this.flaggedNodes.set(node.id, node);
        if (this.retainMissing) this.retainedNodes.set(node.id, node);
      }
    }
    if (this.retainMissing) {
      this.pruneRetained();
      this.touchedIds.clear();
      return false;
    }
    let pruned = false;
    for (const id of [...this.selectedIds]) {
      if (!validIds.has(id)) {
        this.removeSelected(id);
        pruned = true;
      }
    }
    this.touchedIds.clear();
    return pruned;
  }

  /**
   * After a transaction patched the rows in place (see RowModel.patchRows): what `syncNodes`
   * over `allNodes` does, for the only rows where it can differ: the rows the transaction
   * removed or added and the ids whose selection changed since the last sync. Rows that stay
   * keep their node and its flag. `dataNode` finds the row of the data with an id; null, or
   * missing rows retained (server-side), syncs every row instead. Returns true when selected
   * ids were dropped.
   */
  syncPatchedNodes(
    allNodes: RowNode<TData>[],
    patched: PatchedRows<TData>,
    dataNode: ((id: string) => RowNode<TData> | undefined) | null,
  ): boolean {
    if (!dataNode || this.retainMissing) return this.syncNodes(allNodes);
    // Rows changed in place: what isRowSelectable reads may have changed
    this.invalidateScope();
    const ids = new Set(this.touchedIds);
    for (const node of patched.removed) ids.add(node.id);
    for (const node of patched.added) ids.add(node.id);
    let pruned = false;
    for (const id of ids) {
      const node = dataNode(id);
      if (!node) {
        // Not a row of the data (any more). A removed node keeps its flag, as with syncNodes
        this.flaggedNodes.delete(id);
        if (this.removeSelected(id)) pruned = true;
        continue;
      }
      // A removed id added again flags the new node
      node.selected = this.selectedIds.has(id);
      if (node.selected) this.flaggedNodes.set(id, node);
      else this.flaggedNodes.delete(id);
    }
    this.touchedIds.clear();
    return pruned;
  }

  /** Sets one node's flag (and remembers it), without touching the other rows. */
  private flag(node: RowNode<TData>, selected: boolean): void {
    node.selected = selected;
    if (selected) {
      this.flaggedNodes.set(node.id, node);
      if (this.retainMissing) this.retainedNodes.set(node.id, node);
    } else {
      // Also the node flagged for this id, should the caller hold another copy of the row
      const flagged = this.flaggedNodes.get(node.id);
      if (flagged) flagged.selected = false;
      this.flaggedNodes.delete(node.id);
    }
  }

  /** Clears the flags of nodes whose ids are no longer selected. */
  private unflagDeselected(): void {
    for (const [id, node] of this.flaggedNodes) {
      if (this.selectedIds.has(id)) continue;
      node.selected = false;
      this.flaggedNodes.delete(id);
    }
  }

  /**
   * Selects, deselects (`selected`) or toggles one row. Only that row's flag is rewritten
   * (in single mode also the previous row's), not every node in `allNodes`; pass all nodes
   * anyway, for rows the controller cannot resolve.
   */
  selectRow(node: RowNode<TData>, allNodes: RowNode<TData>[], selected?: boolean): boolean {
    if (!this.config || !this.isSelectable(node)) return false;

    const target = selected !== undefined ? selected : !this.selectedIds.has(node.id);
    const already = this.selectedIds.has(node.id);
    if (already === target) return false;

    let fullSync = false;
    if (this.config.mode === 'single') {
      for (const id of this.selectedIds) {
        const prev = this.flaggedNodes.get(id);
        if (prev) this.flag(prev, false);
        // A selected row the controller has no node for: fall back to rewriting them all
        else if (!this.retainMissing) fullSync = true;
      }
      this.clearSelected();
      if (target) {
        this.addSelected(node.id);
      }
    } else {
      if (target) {
        this.addSelected(node.id);
      } else {
        this.removeSelected(node.id);
      }
    }

    this.setAnchor(node);
    this.pruneRetained();
    this.flag(node, target);
    if (fullSync) this.syncNodes(allNodes);
    return true;
  }

  /**
   * Shift-click: selects the rows from the anchor (the row last selected or deselected with
   * selectRow) to `targetNode`, in `displayedNodes` order. Group rows in `displayedNodes` are
   * skipped. Both ends are found by their `rowIndex`, so a click does not scan every row.
   */
  selectRangeTo(
    targetNode: RowNode<TData>,
    displayedNodes: RowNode<TData>[],
    allNodes: RowNode<TData>[],
  ): boolean {
    if (this.config?.mode !== 'multiple') {
      return this.selectRow(targetNode, allNodes);
    }
    if (!this.lastAnchorId) {
      return this.selectRow(targetNode, allNodes, true);
    }

    const anchorIdx = displayedIndexOf(this.lastAnchorId, this.lastAnchorNode, displayedNodes);
    const targetIdx = displayedIndexOf(targetNode.id, targetNode, displayedNodes);
    if (anchorIdx === -1 || targetIdx === -1) {
      return this.selectRow(targetNode, allNodes, true);
    }

    const lo = Math.min(anchorIdx, targetIdx);
    const hi = Math.max(anchorIdx, targetIdx);
    let changed = false;

    for (let i = lo; i <= hi; i++) {
      const node = displayedNodes[i]!;
      if (node.isGroupRow) continue;
      if (this.isSelectable(node) && !this.selectedIds.has(node.id)) {
        this.addSelected(node.id);
        this.flag(node, true);
        changed = true;
      }
    }
    return changed;
  }

  /** Adds the selectable `targetNodes` to the selection; only their flags are rewritten. */
  selectAll(targetNodes: RowNode<TData>[], _allNodes: RowNode<TData>[]): boolean {
    if (this.config?.mode !== 'multiple') return false;
    let changed = false;
    for (const node of targetNodes) {
      if (this.isSelectable(node) && !this.selectedIds.has(node.id)) {
        this.addSelected(node.id);
        this.flag(node, true);
        changed = true;
      }
    }
    return changed;
  }

  /** Removes `targetNodes` from the selection; only their flags are rewritten. */
  deselectNodes(targetNodes: RowNode<TData>[], _allNodes: RowNode<TData>[]): boolean {
    if (!this.config) return false;
    let changed = false;
    for (const node of targetNodes) {
      if (this.removeSelected(node.id)) {
        changed = true;
        this.flag(node, false);
      }
    }
    if (changed) this.pruneRetained();
    return changed;
  }

  /**
   * Replaces the selection with the given rows (only the first one in single mode), leaving
   * out rows that cannot be selected. Returns true when the selection changed.
   */
  setSelection(nodes: RowNode<TData>[], allNodes: RowNode<TData>[]): boolean {
    if (!this.config) return false;
    const next = new Set<string>();
    for (const node of nodes) {
      if (!this.isSelectable(node)) continue;
      next.add(node.id);
      if (this.config.mode === 'single') break;
    }
    let same = next.size === this.selectedIds.size;
    if (same) {
      for (const id of next) {
        if (!this.selectedIds.has(id)) {
          same = false;
          break;
        }
      }
    }
    if (same) return false;
    this.clearSelected();
    for (const id of next) this.addSelected(id);
    this.setAnchor(null);
    this.pruneRetained();
    this.syncNodes(allNodes);
    return true;
  }

  deselectAll(allNodes: RowNode<TData>[]): boolean {
    if (this.selectedIds.size === 0) return false;
    this.clearSelected();
    this.retainedNodes.clear();
    this.setAnchor(null);
    this.syncNodes(allNodes);
    return true;
  }

  /**
   * The header checkbox state of the select-all scope. `scopeNodes` gives the scope's rows (a
   * function, so they are listed only when needed) and `scopeKey` identifies them: the row
   * model's array they come from, which is replaced whenever its rows change; an array passed
   * as `scopeNodes` is its own key. The scope is counted once per key: after that the counts
   * the selection changes keep are read, until `syncNodes` (a recompute), a new config or
   * `invalidateScope`.
   */
  getHeaderCheckboxState(
    scopeNodes: readonly RowNode<TData>[] | (() => readonly RowNode<TData>[]),
    scopeKey?: object,
  ): HeaderCheckboxState {
    const key = scopeKey ?? scopeNodes;
    let scope = this.scope;
    if (!scope || scope.key !== key) {
      const nodes = typeof scopeNodes === 'function' ? scopeNodes() : scopeNodes;
      const ids = new Set<string>();
      for (const node of nodes) {
        if (this.isSelectable(node)) ids.add(node.id);
      }
      let selected = 0;
      for (const id of ids) {
        if (this.selectedIds.has(id)) selected++;
      }
      scope = { key, ids, selected };
      this.scope = scope;
    }
    if (scope.ids.size === 0 || scope.selected === 0) return 'unchecked';
    if (scope.selected === scope.ids.size) return 'checked';
    return 'indeterminate';
  }

  /**
   * The selected rows among `allNodes`, in row order. `findInOrder` may list them without a
   * scan (see RowModel.findNodesInOrder), or return null to scan.
   */
  getSelectedNodes(
    allNodes: RowNode<TData>[],
    findInOrder?: (ids: ReadonlySet<string>) => RowNode<TData>[] | null,
  ): RowNode<TData>[] {
    if (!this.retainMissing) {
      return findInOrder?.(this.selectedIds) ?? allNodes.filter((n) => this.selectedIds.has(n.id));
    }
    // Server-side: include selected rows from other pages, in the order they were selected
    const loaded = new Map(allNodes.map((n) => [n.id, n]));
    const out: RowNode<TData>[] = [];
    for (const id of this.selectedIds) {
      const node = loaded.get(id) ?? this.retainedNodes.get(id);
      if (node) out.push(node);
    }
    return out;
  }
}

/**
 * Where row `id` is among `displayedNodes`, group rows left out: its node's `rowIndex` when
 * the row is there, else found by a scan (-1 when it is not displayed).
 */
function displayedIndexOf<TData>(
  id: string | null,
  node: RowNode<TData> | null,
  displayedNodes: readonly RowNode<TData>[],
): number {
  if (id === null) return -1;
  const hint = node?.rowIndex;
  if (hint !== undefined && hint >= 0) {
    const at = displayedNodes[hint];
    if (at && at.id === id && !at.isGroupRow) return hint;
  }
  return displayedNodes.findIndex((n) => n.id === id && !n.isGroupRow);
}
