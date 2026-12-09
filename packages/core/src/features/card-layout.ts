import type { GridApi, GridLayout } from '../api/types.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { CardLayout, type CardLayoutDeps } from '../renderer/card-layout.js';

/**
 * Cards and the gallery as an opt-in module (`cardLayoutModule`, options `cardLayout`,
 * `layout`, `galleryLayout` and `layoutToggle`): rows as cards, one per line (`layout: 'list'`,
 * or `cardLayout` below its breakpoint) or several per line (`layout: 'gallery'`), the "Sort
 * by" bar that stands in for the hidden header, the toolbar's layout toggle, the gallery's
 * arrow and Tab keys, and the api methods `getLayout` and `setLayout`. This file is the only
 * one that imports the layout's view, so a grid created without the module leaves it out of
 * the bundle: its rows are always a table. The layout stays part of the grid state in the core
 * (getState, applyState, resetState), so restored state names it as before.
 */

/** The `GridApi` methods {@link cardLayoutApi} builds. */
export const CARD_LAYOUT_API_KEYS = [
  'getLayout',
  'setLayout',
] as const satisfies readonly (keyof GridApi)[];

export type CardLayoutApiKey = (typeof CARD_LAYOUT_API_KEYS)[number];

/** What the layout api reads, writes and calls on the grid core. */
export type CardLayoutApiHost<TData> = Pick<
  CoreModuleHost<TData>,
  'layout' | 'renderer' | 'emitStateChanged'
>;

/** The api methods of the layout, which the module's core half contributes. */
export function cardLayoutApi<TData>(
  host: CardLayoutApiHost<TData>,
): Pick<GridApi<TData>, CardLayoutApiKey> {
  return {
    getLayout: () => host.layout,
    setLayout: (layout: GridLayout) => {
      if (layout === host.layout) return;
      host.layout = layout;
      host.renderer.renderAll();
      host.emitStateChanged();
    },
  };
}

/**
 * What the layout reads and changes of the grid: CardLayoutDeps but for what the renderer
 * gives, and the layouts the toolbar's toggle offers.
 */
export type CardLayoutGridPort<TData> = Pick<
  CardLayoutDeps<TData>,
  | 'getViewLayout'
  | 'onCardLayoutChange'
  | 'getSortModel'
  | 'onSetSortModel'
  | 'getDisplayedColumnsFlat'
  | 'getDisplayedRows'
  | 'getLayout'
  | 'onSetLayout'
> & {
  /** `layoutToggle`: the layouts offered in the toolbar, or null for no toggle. */
  getLayoutToggle(): GridLayout[] | null;
};

/** What the layout's view port reads and calls on the grid core. */
export type CardLayoutGridHost<TData> = Pick<
  CoreModuleHost<TData>,
  | 'options'
  | 'api'
  | 'layout'
  | 'hierarchy'
  | 'columnController'
  | 'rowModel'
  | 'sortModel'
  | 'withSource'
>;

/** The layout's view of the grid core. A sort chosen in the "Sort by" bar has the `'ui'` source. */
export function cardLayoutGridPort<TData>(
  host: CardLayoutGridHost<TData>,
): CardLayoutGridPort<TData> {
  return {
    getViewLayout: () => {
      const c = host.options.cardLayout;
      const card = typeof c === 'object' ? c : {};
      const g = host.options.galleryLayout ?? {};
      return {
        mode: host.layout,
        breakpoint: c ? Math.max(0, card.breakpoint ?? 600) : null,
        fields: Math.max(0, Math.floor(card.fields ?? 5)),
        galleryFields: Math.max(0, Math.floor(g.fields ?? 3)),
        minCardWidth: Math.max(120, g.minCardWidth ?? 220),
        imageHeight: Math.max(40, g.imageHeight ?? 150),
        hierarchical: Boolean(host.options.treeData) || host.hierarchy.isRowGroupingActive(),
      };
    },
    getLayoutToggle: () => {
      const t = host.options.layoutToggle;
      if (!t) return null;
      return Array.isArray(t) ? t : ['table', 'gallery'];
    },
    getLayout: () => host.layout,
    onSetLayout: (layout) => host.api.setLayout(layout),
    onCardLayoutChange: (on) => {
      host.columnController.setForcePinningCollapsed(on);
    },
    getSortModel: () => host.sortModel,
    onSetSortModel: (model) => host.withSource('ui', () => host.api.setSortModel(model)),
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
  };
}

/**
 * What the module's core half gives: the api methods and what its renderer half reads. Written
 * once for every row type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface CardLayoutCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, CardLayoutApiKey>;
  grid: CardLayoutGridPort<unknown>;
}

/**
 * Cards and the gallery: pass it to `createGridCore` to get `cardLayout`, `layout: 'list'` and
 * `'gallery'`, `galleryLayout`, `layoutToggle` and the layout api methods. `createGrid` always
 * has it.
 */
export const cardLayoutModule: AnyRowGridModule<CardLayoutCore> = {
  id: 'cardLayout',
  optionKeys: ['cardLayout', 'galleryLayout', 'layout', 'layoutToggle'],
  core: (host) => ({ api: cardLayoutApi(host), grid: cardLayoutGridPort(host) }),
  renderer: (host, core) => {
    const view = new CardLayout<unknown>(host, {
      ...core.grid,
      surfaceEl: host.surfaceEl,
      bodyViewportEl: host.bodyViewportEl,
      heightIndex: host.heightIndex,
      getBodyScrollTop: () => host.getBodyScrollTop(),
      onLayoutSwitched: () => host.onLayoutSwitched(),
      focusGridCell: (pos) => host.focusGridCell(pos, false),
    });
    return {
      rowLayout: view,
      layoutToggle: {
        layouts: () => core.grid.getLayoutToggle(),
        createGroup: () => view.createLayoutToggle(),
        render: (layouts) => view.renderLayoutToggle(layouts),
      },
      keyHandlers: [{ id: 'gallery', handle: (event) => view.handleGalleryKeys(event) }],
    };
  },
};
