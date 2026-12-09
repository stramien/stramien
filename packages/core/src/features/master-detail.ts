import type { GridApi, RowNode } from '../api/types.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { type MasterDetailGridPort, MasterDetailView } from '../renderer/master-detail-view.js';

/**
 * Master-detail as an opt-in module (`masterDetailModule`, options `masterDetail`,
 * `isRowMaster`, `detailRowHeight`, `detailCellRenderer`, `expandOnRowClick` and
 * `onRowDetailToggled`): the detail column's toggle button, the detail panel under an
 * expanded master row with its spacers, measured height and resize observer, Enter and Space
 * on the toggle cell, and the api methods `setRowExpanded`, `toggleRowExpanded`,
 * `expandAllRows`, `collapseAllRows` and `getExpandedRowIds`. This file is the only one that
 * imports the master-detail view, so a grid created without the module leaves it out of the
 * bundle: `masterDetail` is ignored, so there is no detail column and no row expands.
 *
 * The expanded rows stay a set in the core (GridCore.expandedRowIds), which forgets the rows
 * that left the data after each recompute; the row heights read the panels' heights through
 * their DetailHeightContributor, which the view is.
 */

/** The `GridApi` methods {@link masterDetailApi} builds. */
export const MASTER_DETAIL_API_KEYS = [
  'setRowExpanded',
  'toggleRowExpanded',
  'expandAllRows',
  'collapseAllRows',
  'getExpandedRowIds',
] as const satisfies readonly (keyof GridApi)[];

export type MasterDetailApiKey = (typeof MASTER_DETAIL_API_KEYS)[number];

/** What master-detail reads, writes and calls on the grid core. */
export type MasterDetailHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'api' | 'rowModel' | 'columnController' | 'expandedRowIds' | 'renderer' | 'emit'
>;

/**
 * Whether a row can show a detail panel. Group rows built for row grouping / tree data
 * have no data row to show details of.
 */
function isMasterRow<TData>(host: Pick<MasterDetailHost<TData>, 'options'>, node: RowNode<TData>) {
  if (node.isGroupRow) return false;
  return host.options.isRowMaster ? host.options.isRowMaster(node.data, node) : true;
}

/** The api methods of master-detail rows, which the module's core half contributes. */
export function masterDetailApi<TData>(
  host: MasterDetailHost<TData>,
): Pick<GridApi<TData>, MasterDetailApiKey> {
  return {
    setRowExpanded: (rowId: string, expanded: boolean) => {
      const node = host.rowModel.getNodeById(rowId);
      if (!node) return;
      const already = host.expandedRowIds.has(rowId);
      if (already === expanded) return;
      if (expanded) {
        if (!isMasterRow(host, node)) return;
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
        if (!isMasterRow(host, node)) continue;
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
  };
}

/** The master-detail view's view of the grid core. */
export function masterDetailGridPort<TData>(
  host: MasterDetailHost<TData>,
): MasterDetailGridPort<TData> {
  return {
    getDetailRowHeight: () => host.options.detailRowHeight,
    getDetailCellRenderer: () => host.options.detailCellRenderer,
    isRowMaster: (node) => isMasterRow(host, node),
    isRowExpanded: (rowId) => host.expandedRowIds.has(rowId),
    hasExpandedRows: () => host.expandedRowIds.size > 0,
    isExpandOnRowClick: () => Boolean(host.options.masterDetail && host.options.expandOnRowClick),
    onToggleRowExpanded: (rowId) => host.api.toggleRowExpanded(rowId),
    getMountAdapter: () => host.options.componentMountAdapter,
    getAllColumns: () => host.columnController.getAllColumns(),
    getApi: () => host.api,
  };
}

/**
 * What the module's core half gives: the api methods and what its renderer half reads. Written
 * once for every row type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface MasterDetailCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, MasterDetailApiKey>;
  grid: MasterDetailGridPort<unknown>;
}

/**
 * Master-detail: pass it to `createGridCore` to get `masterDetail` with its detail panels,
 * `isRowMaster`, `detailRowHeight`, `detailCellRenderer`, `expandOnRowClick` and the row
 * expansion api methods. `createGrid` always has it.
 */
export const masterDetailModule: AnyRowGridModule<MasterDetailCore> = {
  id: 'masterDetail',
  optionKeys: [
    'masterDetail',
    'isRowMaster',
    'detailRowHeight',
    'detailCellRenderer',
    'expandOnRowClick',
    'onRowDetailToggled',
  ],
  core: (host) => ({ api: masterDetailApi(host), grid: masterDetailGridPort(host) }),
  renderer: (host, core) => {
    const view = new MasterDetailView<unknown>(host, {
      ...core.grid,
      bodyViewportEl: host.bodyViewportEl,
      rowPool: host.rowPool,
      heights: { syncMeasuredHeightsToIndex: () => host.syncMeasuredHeightsToIndex() },
    });
    return {
      rowDetail: view,
      keyHandlers: [{ id: 'detail-toggle', handle: (event) => view.handleDetailToggleKeys(event) }],
    };
  },
};
