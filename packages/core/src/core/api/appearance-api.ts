import type { GridApi, GridDensity, GridThemeMode, RefreshCellsParams } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link appearanceApi} builds: pinned rows, theme, density, the
 * loading state, locale reads, the root element and refreshing cells.
 */
export const APPEARANCE_API_KEYS = [
  'setPinnedTopRowData',
  'setPinnedBottomRowData',
  'setTheme',
  'getTheme',
  'setDensity',
  'setLoading',
  'getRootElement',
  'getLocaleText',
  'getLocale',
  'refreshCells',
] as const satisfies readonly (keyof GridApi)[];

export type AppearanceApiKey = (typeof APPEARANCE_API_KEYS)[number];

/** What the appearance API reads, writes and calls on the grid core. */
export type AppearanceApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'pinnedTopRows'
  | 'pinnedBottomRows'
  | 'theme'
  | 'density'
  | 'loading'
  | 'destroyed'
  | 'rowModel'
  | 'renderer'
  | 'find'
  | 'selectionController'
  | 'applyAppearance'
  | 'emitThemeChanged'
>;

export function appearanceApi<TData>(
  host: AppearanceApiHost<TData>,
): Pick<GridApi<TData>, AppearanceApiKey> {
  return {
    setPinnedTopRowData: (rows: TData[]) => {
      host.pinnedTopRows = [...rows];
      host.options.pinnedTopRowData = host.pinnedTopRows;
      host.renderer.renderPinnedRows();
    },

    setPinnedBottomRowData: (rows: TData[]) => {
      host.pinnedBottomRows = [...rows];
      host.options.pinnedBottomRowData = host.pinnedBottomRows;
      host.renderer.renderPinnedRows();
    },

    setTheme: (theme: GridThemeMode) => {
      const prev = host.theme;
      host.theme = theme;
      host.options.theme = theme;
      host.applyAppearance();
      if (prev !== theme) host.emitThemeChanged(theme);
    },

    getTheme: () => host.theme,

    setDensity: (density: GridDensity) => {
      if (density === host.density) return;
      host.density = density;
      host.options.density = density;
      host.applyAppearance();
      host.renderer.renderBody();
    },

    setLoading: (loading: boolean) => {
      host.loading = loading;
      host.options.loading = loading;
      host.renderer.setLoadingState(loading);
    },

    getRootElement: () => host.renderer.getRootElement(),

    getLocaleText: () => host.options.localeText,

    getLocale: () => host.options.locale,

    refreshCells: (params?: RefreshCellsParams) => {
      if (host.destroyed) return;
      // The app changed rows (or what its getters read) in place: search them afresh
      host.rowModel.quickFilterCache.clear();
      host.rowModel.invalidateDistinctValues();
      // The cells read something the grid does not see: cached find counts are stale
      host.find?.invalidateCache();
      // What isRowSelectable reads may have changed: the header checkbox counts again
      host.selectionController.invalidateScope();
      host.renderer.refreshCells(
        params?.rowIds ? new Set(params.rowIds.map(String)) : undefined,
        params?.columns ? new Set(params.columns) : undefined,
      );
    },
  };
}
