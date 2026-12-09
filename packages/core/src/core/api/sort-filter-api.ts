import type {
  ColumnFilterModel,
  FilterModel,
  GridApi,
  RowNode,
  SortModelItem,
} from '../../api/types.js';
import { sameEditValue } from '../../editing/undo-redo-stack.js';
import { normalizeFilterModel } from '../../pipeline/filter-engine.js';
import { copyPlain, normalizeFilters } from '../copy-plain.js';
import type { GridCoreInternals } from '../grid-core-internals.js';
import {
  validateColumnFilter,
  validateFilterModel,
  validateSortModel,
} from '../validate-options.js';

/** The `GridApi` methods {@link sortFilterApi} builds: the quick filter, filters and sorting. */
export const SORT_FILTER_API_KEYS = [
  'setQuickFilter',
  'getQuickFilter',
  'setFilterModel',
  'getFilterModel',
  'setColumnFilter',
  'onFilterChanged',
  'doesRowPassExternalFilter',
  'clearAllFilters',
  'setSortModel',
  'getSortModel',
  'toggleColumnSort',
] as const satisfies readonly (keyof GridApi)[];

export type SortFilterApiKey = (typeof SORT_FILTER_API_KEYS)[number];

/** What the sort and filter API reads, writes and calls on the grid core. */
export type SortFilterApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'quickFilterText'
  | 'filterModel'
  | 'sortModel'
  | 't'
  | 'columnController'
  | 'rowModel'
  | 'renderer'
  | 'hierarchy'
  | 'serverSide'
  | 'resetPage'
  | 'recomputeAndRender'
  | 'getExternalFilter'
  | 'validateModelColumnIds'
  | 'emitFilterChanged'
  | 'emitSortChanged'
  | 'emitStateChanged'
>;

export function sortFilterApi<TData>(
  host: SortFilterApiHost<TData>,
): Pick<GridApi<TData>, SortFilterApiKey> {
  return {
    setQuickFilter: (text: string) => {
      if (text === host.quickFilterText) return;
      host.quickFilterText = text;
      host.hierarchy.clearFilterCollapsed();
      host.resetPage();
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderToolbar();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.recomputeAndRender(true);
        const count = host.rowModel.getFilteredCount();
        host.renderer.announce(
          text.trim()
            ? host.t('searchMatched', { query: text.trim(), count })
            : host.t('searchCleared', { count }),
        );
      }
      host.emitFilterChanged();
      host.emitStateChanged();
    },

    getQuickFilter: () => host.quickFilterText,

    setFilterModel: (model: FilterModel) => {
      validateFilterModel(model, 'setFilterModel');
      const next = normalizeFilters(model);
      if (sameEditValue(next, host.filterModel)) return;
      host.filterModel = next;
      host.hierarchy.clearFilterCollapsed();
      host.resetPage();
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderHeader();
        host.renderer.renderFloatingFilters();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.recomputeAndRender(true);
      }
      host.validateModelColumnIds('setFilterModel', undefined, false, true);
      host.emitFilterChanged();
      host.emitStateChanged();
    },

    getFilterModel: () => copyPlain(host.filterModel),

    setColumnFilter: (colId: string, model: ColumnFilterModel | null) => {
      validateColumnFilter(colId, model, 'setColumnFilter');
      const next = { ...host.filterModel };
      if (model === null) {
        delete next[colId];
      } else {
        next[colId] = normalizeFilterModel(copyPlain(model));
      }
      host.filterModel = next;
      host.hierarchy.clearFilterCollapsed();
      host.resetPage();
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderHeader();
        host.renderer.renderFloatingFilters();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.recomputeAndRender(true);
        host.renderer.announce(
          host.t('filterUpdated', { count: host.rowModel.getFilteredCount() }),
        );
      }
      host.emitFilterChanged();
      host.emitStateChanged();
    },

    onFilterChanged: () => {
      if (host.rowModel.getMode() === 'serverSide') return;
      host.hierarchy.clearFilterCollapsed();
      host.resetPage();
      host.recomputeAndRender(true);
      host.renderer.announce(host.t('filterUpdated', { count: host.rowModel.getFilteredCount() }));
      host.emitFilterChanged();
    },

    doesRowPassExternalFilter: (node: RowNode<TData>) => {
      const external = host.getExternalFilter();
      return !external || external(node);
    },

    clearAllFilters: () => {
      const hadFilters =
        Object.keys(host.filterModel).length > 0 || host.quickFilterText.length > 0;
      if (!hadFilters) return;
      host.filterModel = {};
      host.quickFilterText = '';
      host.hierarchy.clearFilterCollapsed();
      host.resetPage();
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderAll();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.recomputeAndRender(true);
        host.renderer.announce(
          host.t('filtersCleared', { count: host.rowModel.getFilteredCount() }),
        );
      }
      host.emitFilterChanged();
      host.emitStateChanged();
    },

    setSortModel: (model: SortModelItem[]) => {
      validateSortModel(model, 'setSortModel');
      if (sameEditValue(model, host.sortModel)) return;
      host.sortModel = copyPlain(model);
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderHeader();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.recomputeAndRender(true);
      }
      host.validateModelColumnIds('setSortModel', undefined, true, false);
      host.emitSortChanged();
      host.emitStateChanged();
    },

    getSortModel: () => copyPlain(host.sortModel),

    toggleColumnSort: (colId: string, multiSort = false) => {
      const col = host.columnController.getColumn(colId);
      if (!col?.sortable) return;

      const existingIdx = host.sortModel.findIndex((s) => s.colId === colId);
      const existing = existingIdx >= 0 ? host.sortModel[existingIdx] : undefined;

      let nextSort: 'asc' | 'desc' | null;
      if (!existing) nextSort = 'asc';
      else if (existing.sort === 'asc') nextSort = 'desc';
      else nextSort = null;

      let nextModel: SortModelItem[];
      if (multiSort) {
        nextModel = [...host.sortModel];
        if (existingIdx >= 0) {
          if (nextSort === null) {
            nextModel.splice(existingIdx, 1);
          } else {
            nextModel[existingIdx] = { colId, sort: nextSort };
          }
        } else if (nextSort !== null) {
          nextModel.push({ colId, sort: nextSort });
        }
      } else {
        nextModel = nextSort ? [{ colId, sort: nextSort }] : [];
      }

      host.sortModel = nextModel;
      if (host.rowModel.getMode() === 'serverSide') {
        host.renderer.renderHeader();
        void host.serverSide?.fetchServerSideRows();
      } else {
        host.recomputeAndRender(true);
        const rowCount = host.rowModel.getFilteredCount();
        host.renderer.announce(
          nextSort
            ? host.t('sortedBy', {
                column: col.headerName,
                direction: host.t(nextSort === 'asc' ? 'sortAscending' : 'sortDescending'),
                count: rowCount,
              })
            : host.t('sortCleared', { column: col.headerName }),
        );
      }
      host.emitSortChanged();
      host.emitStateChanged();
    },
  };
}
