import type { CursorDatasource, GridApi, ServerSideDatasource } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/** The `GridApi` methods {@link serverSideApi} builds: the server-side datasource. */
export const SERVER_SIDE_API_KEYS = [
  'setServerSideDatasource',
  'refreshServerSide',
] as const satisfies readonly (keyof GridApi)[];

export type ServerSideApiKey = (typeof SERVER_SIDE_API_KEYS)[number];

/** What the server-side API reads, writes and calls on the grid core. */
export type ServerSideApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'errorMessage'
  | 'rowModel'
  | 'selectionController'
  | 'renderer'
  | 'hierarchy'
  | 'serverSide'
  | 'resetPage'
  | 'currentPageSize'
>;

export function serverSideApi<TData>(
  host: ServerSideApiHost<TData>,
): Pick<GridApi<TData>, ServerSideApiKey> {
  return {
    setServerSideDatasource: (
      datasource: ServerSideDatasource<TData> | CursorDatasource<TData> | null,
    ) => {
      // Rows of the previous datasource must not land after this one took over
      host.serverSide.invalidateServerRequests();
      host.serverSide.datasource = datasource;
      host.options.serverSideDatasource = datasource;
      host.errorMessage = null;
      host.resetPage();
      if (datasource) {
        host.rowModel.setMode('serverSide');
        host.rowModel.configurePagination(
          Boolean(host.options.pagination) && !host.serverSide.isCursorSource(),
          host.currentPageSize(),
        );
        host.selectionController.setRetainMissing(true);
        host.options.rowModelType = 'serverSide';
        const columnsChanged = host.hierarchy.syncRowGroupEnv();
        host.hierarchy.syncRowGroupState();
        if (columnsChanged) host.renderer.renderAll();
        void host.serverSide.fetchServerSideRows();
      }
    },

    refreshServerSide: () => {
      if (host.rowModel.getMode() === 'serverSide' && host.serverSide.datasource) {
        void host.serverSide.fetchServerSideRows();
      }
    },
  };
}
