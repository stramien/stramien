import type { CursorDatasource, GridApi, ServerSideDatasource } from '../api/types.js';
import { copyPlain } from '../core/copy-plain.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { type ServerSideHost, ServerSideLoader } from '../core/server-side-loader.js';
import type { ServerSidePort } from '../core/server-side-port.js';

/**
 * The server-side row model as an opt-in module (`serverSideModule`, option
 * `serverSideDatasource`): the datasource's first page or block after a sort, filter, search,
 * page or option change, the rows loaded on scroll after it (offset blocks without pagination,
 * cursor pages), the abort signal and sequence number that drop responses for an older query,
 * and the api methods `setServerSideDatasource` and `refreshServerSide`. This file is the only
 * one that imports the server-side loader, so a grid created without the module leaves it out
 * of the bundle: `rowModelType: 'serverSide'` then loads no rows and shows the error overlay.
 *
 * The core runs the rows through its port (GridCore.serverSide): it loads them again after a
 * sort, filter, search, page or option change, loads more when the last visible row nears the
 * end (see RowsNearEnd, which keeps `rowsNearEnd` for client-side rows), ends the requests in
 * flight on a datasource or row model change and on destroy, and answers `hasMoreRows`. The
 * server-side row model itself (RowModel's `'serverSide'` mode), the loading states and the
 * load-more row stay in the core.
 */

/** The `GridApi` methods {@link serverSideApi} builds: the server-side datasource. */
export const SERVER_SIDE_API_KEYS = [
  'setServerSideDatasource',
  'refreshServerSide',
] as const satisfies readonly (keyof GridApi)[];

export type ServerSideApiKey = (typeof SERVER_SIDE_API_KEYS)[number];

/** What the server-side API reads, writes and calls on the grid core. */
export type ServerSideApiHost<TData> = Pick<
  CoreModuleHost<TData>,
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

/**
 * The api methods of the server-side rows, which the module's core half contributes. They run
 * the rows through the grid's port (GridCore.serverSide), which this module gives.
 */
export function serverSideApi<TData>(
  host: ServerSideApiHost<TData>,
): Pick<GridApi<TData>, ServerSideApiKey> {
  return {
    setServerSideDatasource: (
      datasource: ServerSideDatasource<TData> | CursorDatasource<TData> | null,
    ) => {
      const { serverSide } = host;
      if (!serverSide) return;
      // Rows of the previous datasource must not land after this one took over
      serverSide.invalidateServerRequests();
      serverSide.datasource = datasource;
      host.options.serverSideDatasource = datasource;
      host.errorMessage = null;
      host.resetPage();
      if (datasource) {
        host.rowModel.setMode('serverSide');
        host.rowModel.configurePagination(
          Boolean(host.options.pagination) && !serverSide.isCursorSource(),
          host.currentPageSize(),
        );
        host.selectionController.setRetainMissing(true);
        host.options.rowModelType = 'serverSide';
        const columnsChanged = host.hierarchy.syncRowGroupEnv();
        host.hierarchy.syncRowGroupState();
        if (columnsChanged) host.renderer.renderAll();
        void serverSide.fetchServerSideRows();
      }
    },

    refreshServerSide: () => {
      if (host.rowModel.getMode() === 'serverSide' && host.serverSide?.datasource) {
        void host.serverSide.fetchServerSideRows();
      }
    },
  };
}

/** What the server-side loader reads, writes and calls on the grid core. */
export type ServerSideCoreHost<TData> = Pick<
  CoreModuleHost<TData>,
  | 'options'
  | 'sortModel'
  | 'filterModel'
  | 'quickFilterText'
  | 'rowModel'
  | 'selectionController'
  | 'undoRedoStack'
  | 'renderer'
  | 'loading'
  | 'errorMessage'
  | 'destroyed'
  | 'rowsNearEnd'
  | 'syncSelectionAndExpansion'
  | 'syncInferredColumns'
  | 'syncRowNumberWidth'
  | 'emitModelUpdated'
  | 't'
>;

/** The server-side loader's view of the grid core. */
export function serverSideHost<TData>(host: ServerSideCoreHost<TData>): ServerSideHost<TData> {
  return {
    options: () => host.options,
    getRequestModels: () => ({
      sortModel: copyPlain(host.sortModel),
      filterModel: copyPlain(host.filterModel),
      quickFilterText: host.quickFilterText,
    }),
    rows: {
      getMode: () => host.rowModel.getMode(),
      getPaginationState: () => host.rowModel.getPaginationState(),
      loadedCount: () => host.rowModel.getAllNodes().length,
      setServerPage: (rows, totalRows, distinctValues) =>
        host.rowModel.setServerPageData(
          rows,
          totalRows,
          host.options.getRowId,
          host.selectionController.getSelectedIds(),
          distinctValues,
        ),
      appendServerRows: (rows, distinctValues, totalRows) =>
        host.rowModel.appendServerRows(
          rows,
          host.options.getRowId,
          host.selectionController.getSelectedIds(),
          distinctValues,
          totalRows,
        ),
    },
    clearUndo: () => host.undoRedoStack.clear(),
    getView: () => host.renderer,
    isLoading: () => host.loading,
    setLoading: (loading, error) => {
      host.loading = loading;
      if (error !== undefined) host.errorMessage = error;
    },
    afterRowsChanged: () => {
      host.syncSelectionAndExpansion();
      const columnsChanged = host.syncInferredColumns();
      const rowNumbersWidened = host.syncRowNumberWidth();
      return columnsChanged || rowNumbersWidened;
    },
    emitModelUpdated: () => host.emitModelUpdated(),
    resetRowsNearEnd: () => host.rowsNearEnd.resetRowsNearEnd(),
    isDestroyed: () => host.destroyed,
    t: host.t,
  };
}

/**
 * What the module's core half gives: the api methods and the port the core runs the rows
 * through (the api methods run them through it too). Written once for every row type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface ServerSideCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, ServerSideApiKey>;
  serverSide: ServerSidePort;
}

/**
 * The server-side row model: pass it to `createGridCore` to get `rowModelType: 'serverSide'`
 * with `serverSideDatasource` (offset and cursor datasources), `setServerSideDatasource` and
 * `refreshServerSide`. `createGrid` always has it.
 */
export const serverSideModule: AnyRowGridModule<ServerSideCore> = {
  id: 'serverSide',
  optionKeys: ['serverSideDatasource'],
  core: (host) => {
    const loader = new ServerSideLoader<unknown>(serverSideHost(host));
    loader.datasource = host.options.serverSideDatasource ?? null;
    return {
      api: serverSideApi(host),
      serverSide: loader,
    };
  },
};
