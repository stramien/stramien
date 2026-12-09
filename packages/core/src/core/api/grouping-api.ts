import type { AggFunc, GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link groupingApi} builds: row group columns and aggregation. The
 * pivot methods come from the pivot module (features/pivot.ts).
 */
export const GROUPING_API_KEYS = [
  'setRowGroupColumns',
  'getRowGroupColumns',
  'setColumnAggFunc',
  'getValueColumns',
] as const satisfies readonly (keyof GridApi)[];

export type GroupingApiKey = (typeof GROUPING_API_KEYS)[number];

/** What the grouping API reads, writes and calls on the grid core. */
export type GroupingApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'columnController'
  | 'rowModel'
  | 'renderer'
  | 'hierarchy'
  | 'recomputeAndRender'
  | 'emitStateChanged'
>;

export function groupingApi<TData>(
  host: GroupingApiHost<TData>,
): Pick<GridApi<TData>, GroupingApiKey> {
  return {
    setRowGroupColumns: (colIds: string[]) => {
      if (!host.columnController.setRowGroupColumns(colIds)) return;
      if (host.rowModel.getMode() === 'serverSide') {
        host.hierarchy.syncRowGroupState();
        host.renderer.renderAll();
      } else {
        host.recomputeAndRender();
      }
      host.emitStateChanged();
    },

    getRowGroupColumns: () => host.columnController.getRowGroupColumnIds(),

    setColumnAggFunc: (colId: string, aggFunc: AggFunc<TData> | null) => {
      if (!host.columnController.setColumnAggFunc(colId, aggFunc)) return;
      if (host.rowModel.getMode() === 'serverSide') host.renderer.renderAll();
      else host.recomputeAndRender();
      host.emitStateChanged();
    },

    getValueColumns: () => host.columnController.getValueColumnIds(),
  };
}
