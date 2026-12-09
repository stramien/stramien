import type { GridApi, RowDataTransaction, RowDataTransactionResult } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/** The `GridApi` methods {@link rowsApi} builds: row data, transactions and row reads. */
export const ROWS_API_KEYS = [
  'setRowData',
  'applyTransactionAsync',
  'flushAsyncTransactions',
  'applyTransaction',
  'getRowNode',
  'getDisplayedRows',
  'getFilteredRows',
  'getAllRows',
  'getFilteredRowCount',
  'getTotalRowCount',
  'hasMoreRows',
] as const satisfies readonly (keyof GridApi)[];

export type RowsApiKey = (typeof ROWS_API_KEYS)[number];

/** What the rows API reads and calls on the grid core. */
export type RowsApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'rowModel'
  | 'selectionController'
  | 'edit'
  | 'renderer'
  | 'transactions'
  | 'serverSide'
  | 'rowsNearEnd'
  | 'recomputeDataOnly'
>;

export function rowsApi<TData>(host: RowsApiHost<TData>): Pick<GridApi<TData>, RowsApiKey> {
  return {
    setRowData: (rowData: TData[]) => {
      // The new data replaces what queued transactions would change
      host.transactions.clear();
      host.rowsNearEnd.resetRowsNearEnd();
      host.renderer.scheduleVisibleEndCheck();
      const prevSnapshot = host.transactions.snapshotCells();
      host.options.rowData = rowData;
      host.rowModel.setRowData(
        rowData,
        host.options.getRowId,
        host.selectionController.getSelectedIds(),
      );
      // Undo steps for rows that left or got newer values would write stale values
      host.edit.pruneEditHistory();
      const changes = host.transactions.cellChanges(prevSnapshot);
      host.recomputeDataOnly(changes);
    },

    applyTransactionAsync: (
      tx: RowDataTransaction<TData>,
      callback?: (result: RowDataTransactionResult<TData>) => void,
    ) => {
      host.transactions.enqueue(tx, callback);
    },

    flushAsyncTransactions: () => host.transactions.flush(),

    applyTransaction: (tx: RowDataTransaction<TData>): RowDataTransactionResult<TData> =>
      host.transactions.apply(tx),

    getRowNode: (id: string) => host.rowModel.getNodeById(id),
    getDisplayedRows: () => [...host.rowModel.getDisplayedNodes()],
    getFilteredRows: () => [...host.rowModel.getRealFilteredNodes()],
    getAllRows: () => [...host.rowModel.getAllNodes()],
    getFilteredRowCount: () => host.rowModel.getFilteredCount(),
    getTotalRowCount: () => host.rowModel.getTotalCount(),
    hasMoreRows: () => {
      // Without the server-side module the server-side row model has no rows to come
      if (host.rowModel.getMode() !== 'serverSide' || !host.serverSide) return false;
      const scrollHasMore = host.serverSide.scrollHasMore();
      if (scrollHasMore !== null) return scrollHasMore;
      return host.rowModel.getFilteredCount() > host.rowModel.getRealFilteredNodes().length;
    },
  };
}
