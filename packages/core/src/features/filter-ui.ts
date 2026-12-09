import type { ColumnFilterModel, FilterModel, ResolvedColDef } from '../api/types.js';
import type { ColumnZones } from '../columns/column-controller.js';
import {
  columnFilterValues,
  computeFacetValues,
  type FacetRows,
  type FacetValue,
  type FilterPanelColumn,
  filterPanelColumns,
} from '../core/column-facets.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { FilterPanelHost } from '../renderer/filter-panel-host.js';
import { FilterPopover } from '../renderer/filter-popover.js';
import { FloatingFilterRow } from '../renderer/floating-filter-row.js';
import { FILTER_ICON, svgIcon } from '../renderer/svg-icon.js';

/**
 * The filter controls as three opt-in modules:
 *
 * - `filterPopoverModule`: the filter button of a filterable column's header cell and the
 *   column filter it opens (two conditions for text, number and date filters, a searchable
 *   checkbox list for set filters), which the column menu's Filter… item and the floating set
 *   filter's More… option open too;
 * - `floatingFiltersModule` (`ColDef.floatingFilter`): the row of filter inputs under the
 *   header;
 * - `filterPanelModule` (option `filterPanel`): the filter panel as a sidebar or a drawer, and
 *   the toolbar's Filters button.
 *
 * This file is the only one that imports their views, so a grid created without a module leaves
 * its view out of the bundle. Filtering itself stays in the core: `api.setFilterModel`,
 * `api.setColumnFilter`, the quick filter and the external filter work without any of them,
 * and a column's `filter` still says how it filters. Without the filter popover, header cells
 * have no filter button, the column menu no Filter… item and the floating set filter no
 * More… option. Without the floating filters, `floatingFilter` warns once per column and no
 * row shows; without the filter panel, `filterPanel` warns once and is ignored.
 */

/** What every filter control reads and calls on the grid core. */
export interface FilterGridPort<TData> {
  getFilterModel(): FilterModel;
  /** Sets or clears a column's filter; its events have the `'ui'` source. */
  onColumnFilterChange(colId: string, model: ColumnFilterModel | null): void;
  /** The values a column's set filter offers (see columnFilterValues). */
  getDistinctValues(colId: string): readonly string[];
  /** The grid's `locale`, for numbers in the floating number filter and filter summaries. */
  getLocale(): string | undefined;
  getDisplayedColumnsFlat(): ResolvedColDef<TData, unknown>[];
  getColumnsByZone(): ColumnZones<TData>;
  getAllColumns(): ResolvedColDef<TData, unknown>[];
}

/** What the filter controls' port reads and calls on the grid core. */
export type FilterGridHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'api' | 'columnController' | 'rowModel' | 'filterModel' | 'withSource'
>;

/** The filter controls' view of the grid core. Read `api` when a control runs, not during setup. */
export function filterGridPort<TData>(host: FilterGridHost<TData>): FilterGridPort<TData> {
  return {
    getFilterModel: () => host.filterModel,
    onColumnFilterChange: (colId, model) =>
      host.withSource('ui', () => host.api.setColumnFilter(colId, model)),
    getDistinctValues: (colId) => columnFilterValues(host, colId),
    getLocale: () => host.options.locale,
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getColumnsByZone: () => host.columnController.getDisplayedColumnsByZone(),
    getAllColumns: () => host.columnController.getAllColumns(),
  };
}

/** What the filter panel reads and calls on the grid core, besides what every control does. */
export interface FilterPanelGridPort<TData> extends FilterGridPort<TData> {
  /** `filterPanel`, resolved; null when off. */
  getFilterPanelConfig(): { position: 'left' | 'right'; open: boolean } | null;
  /** `filterPanel`: the columns with a section, and the kind of control each gets. */
  getFilterPanelColumns(): FilterPanelColumn<TData>[];
  /** `filterPanel` checkboxes with their counts (see computeFacetValues in column-facets). */
  getFacetValues(colIds: string[]): Record<string, FacetValue[]>;
  /** Clears every column filter; its events have the `'ui'` source. */
  onClearAllFilters(): void;
  /** The rows that pass the filters and the search, for the drawer's "Show N rows". */
  getFilteredRowCount(): number;
}

/** What the filter panel's port reads and calls on the grid core. */
export type FilterPanelGridHost<TData> = FilterGridHost<TData> &
  Pick<CoreModuleHost<TData>, 'quickFilterText' | 'getExternalFilter' | 'renderer'>;

/** The filter panel's view of the grid core. */
export function filterPanelGridPort<TData>(
  host: FilterPanelGridHost<TData>,
): FilterPanelGridPort<TData> {
  return {
    ...filterGridPort(host),
    getFilterPanelConfig: () => {
      const f = host.options.filterPanel;
      if (!f) return null;
      const cfg = typeof f === 'object' ? f : {};
      return { position: cfg.position ?? 'left', open: cfg.open ?? true };
    },
    getFilterPanelColumns: () =>
      filterPanelColumns(host.options.filterPanel, host.columnController.getAllColumns()),
    getFacetValues: (colIds) => {
      const rows: FacetRows<TData> =
        host.rowModel.getMode() !== 'clientSide'
          ? {
              clientSide: false,
              distinctValues: host.renderer
                ? (col) => host.rowModel.getDistinctValues(col, host.api, false)
                : null,
            }
          : {
              clientSide: true,
              nodes: host.rowModel.getAllNodes(),
              externalFilter: host.getExternalFilter(),
            };
      return computeFacetValues(
        colIds,
        host.columnController.getAllColumns(),
        rows,
        host.filterModel,
        {
          text: host.quickFilterText,
          searchSyntax: host.options.searchSyntax !== false,
          locale: host.options.locale,
          cache: host.rowModel.quickFilterCache,
        },
        host.api,
      );
    },
    onClearAllFilters: () => host.withSource('ui', () => host.api.clearAllFilters()),
    getFilteredRowCount: () => host.rowModel.getFilteredCount(),
  };
}

/**
 * What a filter module's core half gives: the port its renderer half reads. Written once for
 * every row type, like the modules (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface FilterCore extends CoreFeature<any> {
  grid: FilterGridPort<unknown>;
}

/** What the filter panel module's core half gives (see FilterCore). */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface FilterPanelCore extends CoreFeature<any> {
  grid: FilterPanelGridPort<unknown>;
}

/**
 * The column filter: pass it to `createGridCore` to get the filter button of each filterable
 * column's header cell and the filter it opens (also from the column menu and the floating set
 * filter). `createGrid` always has it.
 */
export const filterPopoverModule: AnyRowGridModule<FilterCore> = {
  id: 'filterPopover',
  core: (host) => ({ grid: filterGridPort(host) }),
  renderer: (host, core) => {
    const popover = new FilterPopover<unknown>(host, {
      ...core.grid,
      popoverHost: host.popoverHost,
      restoreHeaderFocus: (colId, role) => host.restoreHeaderFocus(colId, role),
      floatingControlFor: (colId) => host.headerRowControlFor(colId),
    });
    return {
      filterButton: {
        createButton: (col, accessibleName, active) => {
          const filterBtn = document.createElement('button');
          filterBtn.type = 'button';
          filterBtn.className = 'st-header-icon-btn st-filter-btn';
          filterBtn.tabIndex = -1;
          filterBtn.setAttribute('aria-label', host.t('filterColumn', { column: accessibleName }));
          filterBtn.setAttribute('aria-haspopup', 'dialog');
          filterBtn.replaceChildren(svgIcon(FILTER_ICON));
          if (active) {
            filterBtn.classList.add('st-active');
          }
          filterBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            popover.open(col, filterBtn);
          });
          return filterBtn;
        },
        open: (col, trigger, returnTo) => popover.open(col, trigger, returnTo),
      },
    };
  },
};

/**
 * The floating filters: pass it to `createGridCore` to get the row of filter inputs under the
 * header for the columns with `floatingFilter`. `createGrid` always has it.
 */
export const floatingFiltersModule: AnyRowGridModule<FilterCore> = {
  id: 'floatingFilters',
  core: (host) => ({ grid: filterGridPort(host) }),
  renderer: (host, core) => {
    // Floating Filter Row (3 zones)
    const rootEl = document.createElement('div');
    rootEl.className = 'st-floating-root';
    rootEl.hidden = true;
    // A grid row of its own (after the header row), so its controls sit in gridcells
    rootEl.setAttribute('role', 'row');
    const leftEl = document.createElement('div');
    leftEl.className = 'st-zone-left';
    const centerEl = document.createElement('div');
    centerEl.className = 'st-zone-center';
    const centerInnerEl = document.createElement('div');
    centerInnerEl.className = 'st-zone-center-inner';
    centerEl.appendChild(centerInnerEl);
    const rightEl = document.createElement('div');
    rightEl.className = 'st-zone-right';
    rootEl.append(leftEl, centerEl, rightEl);

    const row = new FloatingFilterRow<unknown>(host, {
      ...core.grid,
      rootEl,
      leftEl,
      centerInnerEl,
      rightEl,
      getHeaderGroupRowCount: () => host.headerGroupRowCount(),
      updateAriaRowCount: () => host.updateAriaRowCount(),
      openFilterPopover: (col, trigger) => host.openFilterPopover(col, trigger),
      hasFilterPopover: () => host.hasFilterPopover(),
      translate: (key, params) => host.t(key, params),
    });
    return {
      headerRow: {
        el: rootEl,
        centerEl,
        get rowCount() {
          return row.rowCount;
        },
        render: () => row.render(),
        syncColumnWidths: (zones, centerWidth) => {
          centerInnerEl.style.width = `${centerWidth}px`;
          // Sync floating filter cell widths too
          const syncFloatingZone = (cols: ResolvedColDef<unknown, unknown>[], el: HTMLElement) => {
            Array.from(el.children).forEach((child, idx) => {
              const col = cols[idx];
              if (col && child instanceof HTMLElement) {
                child.style.width = `${col.width}px`;
              }
            });
          };
          syncFloatingZone(zones.left, leftEl);
          syncFloatingZone(zones.center, centerInnerEl);
          syncFloatingZone(zones.right, rightEl);
        },
        controlFor: (colId) => row.controlFor(colId),
      },
      // Stops the pending input debounces; the grid removes the row with its shell
      destroy: () => row.destroy(),
    };
  },
};

/**
 * The filter panel: pass it to `createGridCore` to get the `filterPanel` sidebar (a drawer on a
 * narrow grid) and the toolbar's Filters button. `createGrid` always has it.
 */
export const filterPanelModule: AnyRowGridModule<FilterPanelCore> = {
  id: 'filterPanel',
  optionKeys: ['filterPanel'],
  core: (host) => ({ grid: filterPanelGridPort(host) }),
  renderer: (host, core) => {
    const panelHost = new FilterPanelHost<unknown>(host, {
      ...core.grid,
      onViewportResize: (width) => host.onViewportResize(width),
      mainEl: host.mainEl,
      surfaceEl: host.surfaceEl,
      liveRegionEl: host.liveRegionEl,
      renderAll: () => host.renderAll(),
    });
    return {
      mainArea: {
        sync: () => panelHost.syncFilterPanel(),
        relabel: () => panelHost.relabel(),
      },
      filterPanelToggle: {
        isEnabled: () => core.grid.getFilterPanelConfig() !== null,
        createButton: () => panelHost.createToggleButton(),
        sync: (show) => panelHost.syncFilterPanelButton(show),
      },
      // Closes the drawer's modal state and removes the panel
      destroy: () => panelHost.destroy(),
    };
  },
};
