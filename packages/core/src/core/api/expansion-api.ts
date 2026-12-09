import type { GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link expansionApi} builds: master/detail row expansion and tree
 * node expansion.
 */
export const EXPANSION_API_KEYS = [
  'setRowExpanded',
  'toggleRowExpanded',
  'expandAllRows',
  'collapseAllRows',
  'getExpandedRowIds',
  'setTreeNodeExpanded',
  'toggleTreeNodeExpanded',
  'expandAllTreeNodes',
  'collapseAllTreeNodes',
  'getExpandedTreeNodeIds',
] as const satisfies readonly (keyof GridApi)[];

export type ExpansionApiKey = (typeof EXPANSION_API_KEYS)[number];

/** What the expansion API reads, writes and calls on the grid core. */
export type ExpansionApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'api'
  | 't'
  | 'rowModel'
  | 'renderer'
  | 'hierarchy'
  | 'expandedRowIds'
  | 'isMasterRow'
  | 'hasActiveFilter'
  | 'recomputeExpansion'
  | 'emit'
>;

export function expansionApi<TData>(
  host: ExpansionApiHost<TData>,
): Pick<GridApi<TData>, ExpansionApiKey> {
  return {
    setRowExpanded: (rowId: string, expanded: boolean) => {
      const node = host.rowModel.getNodeById(rowId);
      if (!node) return;
      const already = host.expandedRowIds.has(rowId);
      if (already === expanded) return;
      if (expanded) {
        if (!host.isMasterRow(node)) return;
        host.expandedRowIds.add(rowId);
      } else {
        host.expandedRowIds.delete(rowId);
      }
      host.renderer.renderBody(undefined, 'expand');
      const payload = { api: host.api, node, data: node.data, expanded };
      host.emit('rowDetailToggled', payload);
    },

    toggleRowExpanded: (rowId: string) => {
      host.api.setRowExpanded(rowId, !host.expandedRowIds.has(rowId));
    },

    expandAllRows: () => {
      let changed = false;
      for (const node of host.rowModel.getDisplayedNodes()) {
        if (!host.isMasterRow(node)) continue;
        if (!host.expandedRowIds.has(node.id)) {
          host.expandedRowIds.add(node.id);
          changed = true;
        }
      }
      if (changed) host.renderer.renderBody(undefined, 'expand');
    },

    collapseAllRows: () => {
      if (host.expandedRowIds.size === 0) return;
      host.expandedRowIds.clear();
      host.renderer.renderBody(undefined, 'expand');
    },

    getExpandedRowIds: () => [...host.expandedRowIds],

    setTreeNodeExpanded: (rowId: string, expanded: boolean) => {
      if (!host.hierarchy.isHierarchyActive()) return;
      const node = host.rowModel.getNodeById(rowId);
      if (!node?.hasChildren) return;
      if (Boolean(node.expanded) === expanded) return;
      host.hierarchy.setNodeExpanded(rowId, expanded, host.hasActiveFilter());
      host.recomputeExpansion();
      const updated = host.rowModel.getNodeById(rowId) ?? node;
      const label = host.hierarchy.groupRowLabel(updated) || updated.id;
      host.renderer.announce(host.t(expanded ? 'nodeExpanded' : 'nodeCollapsed', { label }));
      const payload = { api: host.api, node: updated, data: updated.data, expanded };
      host.emit('treeNodeToggled', payload);
      host.hierarchy.emitTreeExpansionChanged('node', expanded, updated);
    },

    toggleTreeNodeExpanded: (rowId: string) => {
      if (!host.hierarchy.isHierarchyActive()) return;
      const node = host.rowModel.getNodeById(rowId);
      if (!node?.hasChildren) return;
      host.api.setTreeNodeExpanded(rowId, !node.expanded);
    },

    expandAllTreeNodes: () => {
      if (!host.hierarchy.isHierarchyActive()) return;
      host.hierarchy.expandAll();
      host.recomputeExpansion();
      host.renderer.announce(host.t('expandedAll'));
      host.hierarchy.emitTreeExpansionChanged('expandAll', true);
    },

    collapseAllTreeNodes: () => {
      if (!host.hierarchy.isHierarchyActive()) return;
      host.hierarchy.collapseAll(host.hasActiveFilter());
      host.recomputeExpansion();
      host.renderer.announce(host.t('collapsedAll'));
      host.hierarchy.emitTreeExpansionChanged('collapseAll', false);
    },

    getExpandedTreeNodeIds: () => host.rowModel.getExpandedTreeNodeIds(),
  };
}
