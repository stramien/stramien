import type { GridApi, GridLayout, GridState, PartialGridState } from '../../api/types.js';
import { sameEditValue } from '../../editing/undo-redo-stack.js';
import { normalizeStateWithWarning } from '../../state/normalize-state.js';
import { copyPlain, normalizeFilters } from '../copy-plain.js';
import type { GridCoreInternals } from '../grid-core-internals.js';
import { warnMissingState } from '../missing-features.js';

/**
 * The `GridApi` methods {@link stateApi} builds: saving, restoring and resetting the grid
 * state, and the layout.
 */
export const STATE_API_KEYS = [
  'getLayout',
  'setLayout',
  'getState',
  'applyState',
  'resetState',
] as const satisfies readonly (keyof GridApi)[];

export type StateApiKey = (typeof STATE_API_KEYS)[number];

/** What the state and layout API reads, writes and calls on the grid core. */
export type StateApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'layout'
  | 'sortModel'
  | 'filterModel'
  | 'quickFilterText'
  | 'pendingPage'
  | 'stateWarnings'
  | 'columnController'
  | 'rowModel'
  | 'selectionController'
  | 'renderer'
  | 'hierarchy'
  | 'pivot'
  | 'serverSide'
  | 'missingModule'
  | 'resetPage'
  | 'resolveColumnDefs'
  | 'recomputeAndRender'
  | 'validateModelColumnIds'
  | 'withSource'
  | 'emitSortChanged'
  | 'emitFilterChanged'
  | 'emitStateChanged'
>;

/**
 * What the rendered cells take from the columns and the layout: their order, widths, pinning,
 * visibility and aggregation, the row group and pivot columns, and the layout. applyState
 * keeps the rendered rows only while this stays the same.
 */
function renderedColumnsKey<TData>(host: StateApiHost<TData>): string {
  return JSON.stringify([
    host.layout,
    Boolean(host.options.pivotMode),
    host.columnController.getRowGroupColumnIds(),
    host.columnController.getPivotColumnIds(),
    host.columnController
      .getAllColumns()
      .map((c) => [
        c.colId,
        c.width,
        c.pinned,
        c.hide,
        typeof c.aggFunc === 'function' ? 'fn' : (c.aggFunc ?? null),
      ]),
  ]);
}

export function stateApi<TData>(host: StateApiHost<TData>): Pick<GridApi<TData>, StateApiKey> {
  return {
    getLayout: () => host.layout,
    setLayout: (layout: GridLayout) => {
      if (layout === host.layout) return;
      host.layout = layout;
      host.renderer.renderAll();
      host.emitStateChanged();
    },

    getState: (): GridState => {
      const pag = host.rowModel.getPaginationState();
      return {
        columns: host.columnController.getColumnState(),
        rowGroupColumns: host.columnController.getRowGroupColumnIds(),
        pivot: {
          mode: Boolean(host.options.pivotMode),
          columns: host.columnController.getPivotColumnIds(),
        },
        ...(host.options.layoutToggle ? { layout: host.layout } : {}),
        sortModel: copyPlain(host.sortModel),
        filterModel: copyPlain(host.filterModel),
        quickFilterText: host.quickFilterText,
        // A restored page still waiting for rows is the page the grid will show
        pagination: pag.enabled
          ? { currentPage: host.pendingPage ?? pag.currentPage, pageSize: pag.pageSize }
          : undefined,
      };
    },

    applyState: (restored: PartialGridState) => {
      // Restored state often comes from JSON.parse: drop what is invalid instead of throwing
      const state = normalizeStateWithWarning(restored, host.stateWarnings);
      const columnsBefore = renderedColumnsKey(host);
      if (state.layout) host.layout = state.layout;
      if (state.columns) {
        host.columnController.applyColumnState(state.columns);
      }
      if (Array.isArray(state.rowGroupColumns)) {
        host.columnController.setRowGroupColumns(state.rowGroupColumns);
      }
      // Before the sort: a sort can name generated pivot columns
      let pivotChanged = false;
      const pivotModule = host.missingModule('pivotMode');
      if (state.pivot && pivotModule) {
        // Without the pivot module the pivot state is dropped; pivot columns alone change nothing
        if (state.pivot.mode)
          warnMissingState('applyState', 'pivot', pivotModule, host.stateWarnings);
      } else if (state.pivot) {
        const columnsBefore = host.columnController.getPivotColumnIds().join('\u0001');
        const modeBefore = Boolean(host.options.pivotMode);
        host.options.pivotMode = Boolean(state.pivot.mode);
        if (Array.isArray(state.pivot.columns)) {
          host.columnController.setPivotColumns(state.pivot.columns);
        }
        host.hierarchy.syncRowGroupEnv();
        pivotChanged =
          modeBefore !== host.options.pivotMode ||
          columnsBefore !== host.columnController.getPivotColumnIds().join('\u0001');
      }
      let sortChanged = false;
      let filterChanged = false;
      if (state.sortModel !== undefined && !sameEditValue(state.sortModel, host.sortModel)) {
        host.sortModel = copyPlain(state.sortModel);
        sortChanged = true;
      }
      if (state.filterModel !== undefined) {
        const filterModel = normalizeFilters(state.filterModel);
        if (!sameEditValue(filterModel, host.filterModel)) {
          host.filterModel = filterModel;
          filterChanged = true;
        }
      }
      if (state.quickFilterText !== undefined && state.quickFilterText !== host.quickFilterText) {
        host.quickFilterText = state.quickFilterText;
        filterChanged = true;
      }
      if (state.pagination) {
        host.pendingPage = undefined;
        if (state.pagination.pageSize) {
          host.rowModel.setPageSize(state.pagination.pageSize);
        }
        if (state.pagination.currentPage !== undefined) {
          // Client-side rows: paged once the restored filters and sort are applied below
          if (host.rowModel.getMode() === 'clientSide') {
            host.pendingPage = state.pagination.currentPage;
          } else {
            host.rowModel.setCurrentPage(state.pagination.currentPage);
          }
        }
      }
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderAll();
        void host.serverSide.fetchServerSideRows();
      } else {
        // Only the sort, filters or page changed: rows that stay displayed keep their DOM
        host.recomputeAndRender(!pivotChanged && renderedColumnsKey(host) === columnsBefore);
      }
      host.validateModelColumnIds(
        'applyState',
        state.columns,
        state.sortModel !== undefined,
        state.filterModel !== undefined,
      );
      if (pivotChanged) host.pivot.emitPivotChanged();
      host.withSource('state', () => {
        if (sortChanged) host.emitSortChanged();
        if (filterChanged) host.emitFilterChanged();
      });
      host.emitStateChanged();
    },

    resetState: () => {
      host.layout = host.options.layout ?? 'table';
      host.columnController.resetUserState();
      host.columnController.setRowNumbers(host.options.rowNumbers);
      host.columnController.setColumnDefs(
        host.resolveColumnDefs(),
        host.options.defaultColDef,
        host.selectionController.getConfig(),
        Boolean(host.options.masterDetail),
        host.options.columnTypes,
      );
      const w = host.renderer.getColumnFitWidth();
      if (w > 0) host.columnController.setViewportWidth(w);
      host.sortModel = [];
      host.filterModel = {};
      host.quickFilterText = '';
      host.hierarchy.clearFilterCollapsed();
      host.resetPage();
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderAll();
        void host.serverSide.fetchServerSideRows();
      } else {
        host.recomputeAndRender();
      }
      host.emitStateChanged();
    },
  };
}
