import type { RowNode, RowSelectionConfig } from '../api/types.js';

export type HeaderCheckboxState = 'checked' | 'unchecked' | 'indeterminate';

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

  setConfig(config: RowSelectionConfig<TData> | null): void {
    this.config = config;
    if (!config) {
      this.selectedIds.clear();
      this.retainedNodes.clear();
      this.lastAnchorId = null;
      this.unflagDeselected();
    } else if (config.mode === 'single' && this.selectedIds.size > 1) {
      const first = this.selectedIds.values().next().value;
      this.selectedIds.clear();
      if (first !== undefined) this.selectedIds.add(first);
      this.pruneRetained();
      this.unflagDeselected();
    }
  }

  /** Keep selection of rows that are not loaded (server-side pages) instead of pruning it. */
  setRetainMissing(retain: boolean): void {
    this.retainMissing = retain;
    if (!retain) this.retainedNodes.clear();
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
      return false;
    }
    let pruned = false;
    for (const id of [...this.selectedIds]) {
      if (!validIds.has(id)) {
        this.selectedIds.delete(id);
        pruned = true;
      }
    }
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
      this.selectedIds.clear();
      if (target) {
        this.selectedIds.add(node.id);
      }
    } else {
      if (target) {
        this.selectedIds.add(node.id);
      } else {
        this.selectedIds.delete(node.id);
      }
    }

    this.lastAnchorId = node.id;
    this.pruneRetained();
    this.flag(node, target);
    if (fullSync) this.syncNodes(allNodes);
    return true;
  }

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

    const anchorIdx = displayedNodes.findIndex((n) => n.id === this.lastAnchorId);
    const targetIdx = displayedNodes.findIndex((n) => n.id === targetNode.id);
    if (anchorIdx === -1 || targetIdx === -1) {
      return this.selectRow(targetNode, allNodes, true);
    }

    const lo = Math.min(anchorIdx, targetIdx);
    const hi = Math.max(anchorIdx, targetIdx);
    let changed = false;

    for (let i = lo; i <= hi; i++) {
      const node = displayedNodes[i]!;
      if (this.isSelectable(node) && !this.selectedIds.has(node.id)) {
        this.selectedIds.add(node.id);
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
        this.selectedIds.add(node.id);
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
      if (this.selectedIds.delete(node.id)) {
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
    this.selectedIds.clear();
    for (const id of next) this.selectedIds.add(id);
    this.lastAnchorId = null;
    this.pruneRetained();
    this.syncNodes(allNodes);
    return true;
  }

  deselectAll(allNodes: RowNode<TData>[]): boolean {
    if (this.selectedIds.size === 0) return false;
    this.selectedIds.clear();
    this.retainedNodes.clear();
    this.lastAnchorId = null;
    this.syncNodes(allNodes);
    return true;
  }

  getHeaderCheckboxState(scopeNodes: RowNode<TData>[]): HeaderCheckboxState {
    const selectable = scopeNodes.filter((n) => this.isSelectable(n));
    if (selectable.length === 0) return 'unchecked';
    let selectedCount = 0;
    for (const node of selectable) {
      if (this.selectedIds.has(node.id)) selectedCount++;
    }
    if (selectedCount === 0) return 'unchecked';
    if (selectedCount === selectable.length) return 'checked';
    return 'indeterminate';
  }

  getSelectedNodes(allNodes: RowNode<TData>[]): RowNode<TData>[] {
    if (!this.retainMissing) return allNodes.filter((n) => this.selectedIds.has(n.id));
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
