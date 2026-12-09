import type { AggFunc, GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/** The `GridApi` methods {@link groupingApi} builds: row group columns, pivot and aggregation. */
export const GROUPING_API_KEYS = [
  'setRowGroupColumns',
  'getRowGroupColumns',
  'setPivotMode',
  'isPivotMode',
  'setPivotColumns',
  'getPivotColumns',
  'setColumnAggFunc',
  'getValueColumns',
  'getPivotResultColumns',
] as const satisfies readonly (keyof GridApi)[];

export type GroupingApiKey = (typeof GROUPING_API_KEYS)[number];

/** What the grouping and pivot API reads, writes and calls on the grid core. */
export type GroupingApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'columnController'
  | 'rowModel'
  | 'renderer'
  | 'hierarchy'
  | 'pivot'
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

    setPivotMode: (pivotMode: boolean) => {
      if (Boolean(host.options.pivotMode) === pivotMode) return;
      host.options.pivotMode = pivotMode;
      host.hierarchy.syncRowGroupEnv();
      host.recomputeAndRender();
      host.pivot.emitPivotChanged();
      host.emitStateChanged();
    },

    isPivotMode: () => Boolean(host.options.pivotMode),

    setPivotColumns: (colIds: string[]) => {
      if (!host.columnController.setPivotColumns(colIds)) return;
      if (host.columnController.isPivotActive()) host.recomputeAndRender();
      host.pivot.emitPivotChanged();
      host.emitStateChanged();
    },

    getPivotColumns: () => host.columnController.getPivotColumnIds(),

    setColumnAggFunc: (colId: string, aggFunc: AggFunc<TData> | null) => {
      if (!host.columnController.setColumnAggFunc(colId, aggFunc)) return;
      if (host.rowModel.getMode() === 'serverSide') host.renderer.renderAll();
      else host.recomputeAndRender();
      host.emitStateChanged();
    },

    getValueColumns: () => host.columnController.getValueColumnIds(),

    getPivotResultColumns: () =>
      host.columnController.isPivotActive()
        ? [...host.columnController.getPivotGeneratedColumns()]
        : [],
  };
}
