import type { GridApi, RowNode } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/** The `GridApi` methods {@link selectionApi} builds: selecting rows and reading the selection. */
export const SELECTION_API_KEYS = [
  'selectRow',
  'selectAll',
  'deselectAll',
  'setSelectedRows',
  'getSelectedNodes',
  'getSelectedRows',
] as const satisfies readonly (keyof GridApi)[];

export type SelectionApiKey = (typeof SELECTION_API_KEYS)[number];

/** What the row selection API reads and calls on the grid core. */
export type SelectionApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  'rowModel' | 'selectionController' | 'renderer' | 'emitSelectionChanged'
>;

export function selectionApi<TData>(
  host: SelectionApiHost<TData>,
): Pick<GridApi<TData>, SelectionApiKey> {
  return {
    selectRow: (rowId: string, selected?: boolean) => {
      const node = host.rowModel.getNodeById(rowId);
      // Group and tree filler rows are not selectable rows of the data
      if (!node || node.isGroupRow) return;
      if (host.selectionController.selectRow(node, host.rowModel.getAllNodes(), selected)) {
        host.renderer.updateSelectionVisuals();
        host.emitSelectionChanged();
      }
    },

    selectAll: (scope?: 'all' | 'filtered' | 'currentPage') => {
      const resolvedScope = scope ?? host.selectionController.getConfig()?.selectAll ?? 'filtered';
      const targets =
        resolvedScope === 'all'
          ? host.rowModel.getAllNodes()
          : resolvedScope === 'currentPage'
            ? host.rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow)
            : host.rowModel.getRealFilteredNodes();

      if (host.selectionController.selectAll(targets, host.rowModel.getAllNodes())) {
        host.renderer.updateSelectionVisuals();
        host.emitSelectionChanged();
      }
    },

    deselectAll: () => {
      if (host.selectionController.deselectAll(host.rowModel.getAllNodes())) {
        host.renderer.updateSelectionVisuals();
        host.emitSelectionChanged();
      }
    },

    setSelectedRows: (rowIds: string[]) => {
      const nodes: RowNode<TData>[] = [];
      for (const id of rowIds) {
        const node = host.rowModel.getNodeById(id);
        if (node) nodes.push(node);
      }
      if (host.selectionController.setSelection(nodes, host.rowModel.getAllNodes())) {
        host.renderer.updateSelectionVisuals();
        host.emitSelectionChanged();
      }
    },

    getSelectedNodes: () => host.selectionController.getSelectedNodes(host.rowModel.getAllNodes()),
    getSelectedRows: () =>
      host.selectionController.getSelectedNodes(host.rowModel.getAllNodes()).map((n) => n.data),
  };
}
