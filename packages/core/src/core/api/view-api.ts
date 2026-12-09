import type { GridApi, ScrollAlign } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/** The `GridApi` methods {@link viewApi} builds: scrolling rows into view and pagination. */
export const VIEW_API_KEYS = [
  'ensureRowVisible',
  'ensureIndexVisible',
  'getScrollPosition',
  'setScrollPosition',
  'goToPage',
  'goToNextPage',
  'goToPreviousPage',
  'goToFirstPage',
  'goToLastPage',
  'setPageSize',
  'getPaginationState',
] as const satisfies readonly (keyof GridApi)[];

export type ViewApiKey = (typeof VIEW_API_KEYS)[number];

/** What the scroll and pagination API reads, writes and calls on the grid core. */
export type ViewApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'api'
  | 'destroyed'
  | 'pendingPage'
  | 't'
  | 'rowModel'
  | 'renderer'
  | 'cellRange'
  | 'serverSide'
  | 'emitPaginationChanged'
  | 'emitStateChanged'
>;

export function viewApi<TData>(host: ViewApiHost<TData>): Pick<GridApi<TData>, ViewApiKey> {
  return {
    ensureRowVisible: (rowId: string, align?: ScrollAlign) => {
      const node = host.rowModel.getNodeById(String(rowId));
      const index = node ? host.rowModel.getSortedNodes().indexOf(node) : -1;
      return index >= 0 && host.api.ensureIndexVisible(index, align);
    },

    ensureIndexVisible: (index: number, align?: ScrollAlign) => {
      if (host.destroyed || !Number.isInteger(index) || index < 0) return false;
      let pageIndex = index;
      const paging = host.rowModel.getPaginationState();
      // Client-side pages are slices of the sorted rows; server-side, only the loaded page
      if (paging.enabled && host.rowModel.getMode() === 'clientSide') {
        if (index >= host.rowModel.getSortedNodes().length) return false;
        const page = Math.floor(index / paging.pageSize);
        if (page !== paging.currentPage) host.api.goToPage(page);
        pageIndex = index - page * paging.pageSize;
      }
      return host.renderer.scrollRowIntoView(pageIndex, align ?? 'auto');
    },

    getScrollPosition: () => host.renderer.getScrollPosition(),

    setScrollPosition: (position: { top?: number; left?: number }) => {
      if (host.destroyed) return;
      host.renderer.setScrollPosition(position);
    },

    goToPage: (pageIndex: number) => {
      host.pendingPage = undefined;
      if (!host.rowModel.setCurrentPage(pageIndex)) return;
      if (host.cellRange?.hasRange()) host.cellRange.set(null, undefined, false);
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderPagination();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.renderer.updateHeaderCheckboxState();
        host.renderer.renderBody();
        host.renderer.renderPagination();
      }
      const state = host.rowModel.getPaginationState();
      host.renderer.announce(
        host.t('pageOf', { page: state.currentPage + 1, total: state.totalPages }),
      );
      host.emitPaginationChanged();
      host.emitStateChanged();
    },

    goToNextPage: () => {
      const state = host.rowModel.getPaginationState();
      host.api.goToPage(state.currentPage + 1);
    },

    goToPreviousPage: () => {
      const state = host.rowModel.getPaginationState();
      host.api.goToPage(state.currentPage - 1);
    },

    goToFirstPage: () => host.api.goToPage(0),

    goToLastPage: () => {
      const state = host.rowModel.getPaginationState();
      host.api.goToPage(Math.max(0, state.totalPages - 1));
    },

    setPageSize: (pageSize: number) => {
      host.pendingPage = undefined;
      if (!host.rowModel.setPageSize(pageSize)) return;
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderPagination();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.renderer.updateHeaderCheckboxState();
        host.renderer.renderBody();
        host.renderer.renderPagination();
      }
      host.emitPaginationChanged();
      host.emitStateChanged();
    },

    getPaginationState: () => host.rowModel.getPaginationState(),
  };
}
