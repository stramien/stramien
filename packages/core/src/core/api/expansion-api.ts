import type { GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link expansionApi} builds: tree node expansion (the master-detail
 * rows' own methods are the master-detail module's, features/master-detail.ts).
 */
export const EXPANSION_API_KEYS = [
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
  | 'hasActiveFilter'
  | 'recomputeExpansion'
  | 'emit'
>;

export function expansionApi<TData>(
  host: ExpansionApiHost<TData>,
): Pick<GridApi<TData>, ExpansionApiKey> {
  return {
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
