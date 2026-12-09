import type { GridApi } from '../api/types.js';
import { spanCoverage } from '../columns/col-span.js';
import { FindController, type FindHost, type FindViewPort } from '../core/find-controller.js';
import type { FindPort } from '../core/find-port.js';
import type {
  AfterRecomputeStage,
  AnyRowGridModule,
  CoreFeature,
  CoreModuleHost,
} from '../core/grid-module.js';
import { FindView } from '../renderer/find-view.js';

/**
 * Find as an opt-in module (`findModule`, options `find`, `findSearchValue` and
 * `onFindChanged`): the matches of the find text over every searched row and column, the
 * active match, the per-row counts a transaction reuses, the toolbar find box (text, match
 * count, previous and next, Ctrl/Cmd+F), the match highlights in the rendered cells, and the
 * api methods `findNext`, `findPrevious`, `findGoTo`, `findClearActive`, `findGetTotalMatches`
 * and `findGetActiveMatch`. This file is the only one that imports find's controller and view,
 * so a grid created without the module leaves them out of the bundle: it finds nothing and
 * shows no find box.
 *
 * The core runs find through its port (GridCore.find: the find text from the options, the
 * cached counts that `refreshCells`, ticking columns and options make stale) and through the
 * afterRecompute pipeline stage, which counts the matches again after each recompute.
 */

/** The `GridApi` methods {@link findApi} builds: stepping through and reading find matches. */
export const FIND_API_KEYS = [
  'findNext',
  'findPrevious',
  'findGoTo',
  'findClearActive',
  'findGetTotalMatches',
  'findGetActiveMatch',
] as const satisfies readonly (keyof GridApi)[];

export type FindApiKey = (typeof FIND_API_KEYS)[number];

/** What the find API calls on find. */
export interface FindApiHost<TData> {
  readonly find: Pick<
    FindController<TData>,
    'step' | 'goTo' | 'clearActive' | 'getTotal' | 'buildMatch'
  >;
}

/** The api methods of find, which the module's core half contributes. */
export function findApi<TData>(host: FindApiHost<TData>): Pick<GridApi<TData>, FindApiKey> {
  return {
    findNext: () => host.find.step(1),
    findPrevious: () => host.find.step(-1),
    findGoTo: (matchNumber: number) => {
      if (Number.isFinite(matchNumber)) host.find.goTo(Math.floor(matchNumber) - 1);
    },
    findClearActive: () => host.find.clearActive(),
    findGetTotalMatches: () => host.find.getTotal(),
    findGetActiveMatch: () => host.find.buildMatch(),
  };
}

/** What find reads and calls on the grid core. */
export type FindCoreHost<TData> = Pick<
  CoreModuleHost<TData>,
  'api' | 'rowModel' | 'hierarchy' | 'columnController' | 'emit'
>;

/**
 * Find's view of the grid core. `getView` gives the find view once the module's renderer half
 * has set it up.
 */
export function findHost<TData>(
  host: FindCoreHost<TData>,
  getView: () => FindViewPort | undefined,
): FindHost<TData> {
  return {
    getApi: () => host.api,
    getView,
    getRows: () => {
      if (host.rowModel.getMode() !== 'clientSide') return host.rowModel.getDisplayedNodes();
      return host.hierarchy.isHierarchyActive()
        ? host.rowModel.getTreeOrderedNodes()
        : host.rowModel.getSortedNodes();
    },
    getNodeById: (id) => host.rowModel.getNodeById(id),
    isClientSideHierarchy: () =>
      host.rowModel.getMode() === 'clientSide' && host.hierarchy.isHierarchyActive(),
    getDisplayedColumns: () => host.columnController.getDisplayedColumnsFlat(),
    getGroupLabelColumnId: () =>
      host.hierarchy.isHierarchyActive() && host.hierarchy.isRowGroupingActive()
        ? host.hierarchy.resolveTreeColumnId()
        : null,
    groupRowLabel: (node) => host.hierarchy.groupRowLabel(node),
    // Which cells a column span covers (see spanCoverage in col-span)
    spanCoverage: () => spanCoverage(host.columnController, () => host.api),
    expandAncestors: (rowIds) => {
      for (const id of rowIds) host.api.setTreeNodeExpanded(id, true);
    },
    emitFindChanged: (payload) => host.emit('findChanged', payload),
  };
}

/** Find's afterRecompute stage: the matches are counted again after each recompute. */
export function findRecomputeStage(
  find: Pick<FindController<unknown>, 'markAllDirty' | 'refresh' | 'markDirty' | 'settleDirty'>,
): AfterRecomputeStage {
  return {
    run: (mode) => {
      // Columns or formats may have changed: every cell is counted again
      if (mode === 'full') find.markAllDirty();
      find.refresh('data');
    },
    markDirty: (ids) => find.markDirty(ids),
    settleDirty: () => find.settleDirty(),
  };
}

/**
 * What the module's core half gives: the api methods, the port and the stage the core runs,
 * and what its renderer half reads. Written once for every row type, like the module (see
 * AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface FindCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, FindApiKey>;
  find: FindPort;
  controller: FindController<unknown>;
  /** `find`, resolved: the toolbar find box's options, or null for no box. */
  findBarConfig(): { placeholder?: string } | null;
  /** The view find shows its matches on and scrolls with (the renderer half's). */
  setView(view: FindViewPort): void;
}

/**
 * Find: pass it to `createGridCore` to get `find` (the toolbar find box), `findSearchValue`,
 * `onFindChanged` and the find api methods. `createGrid` always has it.
 */
export const findModule: AnyRowGridModule<FindCore> = {
  id: 'find',
  optionKeys: ['find', 'findSearchValue', 'onFindChanged'],
  core: (host) => {
    let view: FindViewPort | undefined;
    const controller = new FindController<unknown>(findHost(host, () => view));
    return {
      api: findApi({ find: controller }),
      find: controller,
      pipeline: { afterRecompute: findRecomputeStage(controller) },
      controller,
      findBarConfig: () => {
        const cfg = host.options.find;
        return cfg ? (typeof cfg === 'object' ? cfg : {}) : null;
      },
      setView: (findView) => {
        view = findView;
      },
      // Lets go of the matches and the rows they were counted over
      destroy: () => controller.destroy(),
    };
  },
  renderer: (host, core) => {
    const { controller } = core;
    const view = new FindView<unknown>(host, {
      getFindSearchValue: () => controller.getQuery(),
      onFindInput: (text) => controller.setQuery(text),
      onFindNext: () => controller.step(1),
      onFindPrevious: () => controller.step(-1),
      rowPool: host.rowPool,
      scrollColumnIntoView: (colId) => host.scrollColumnIntoView(colId),
      findBodyCell: (rowId, colId) => host.findBodyCell(rowId, colId),
    });
    core.setView(view);
    return {
      findBox: {
        config: () => core.findBarConfig(),
        createBox: () => view.createFindBox(),
        sync: (config) => view.syncFindBox(config),
      },
      // Counts again when the rows or columns changed without a recompute
      beforeRender: () => controller.syncIfStale(),
      // The match highlights a rendered cell gets
      decorateCell: (cell, rowId, colId) => {
        if (view.state) view.applyFindToCell(cell, rowId, colId);
      },
      // The match highlights, drawn again after a render and after the column window changed
      afterRender: () => {
        if (view.state) view.syncFindHighlights();
      },
      // Removes this grid's ranges from the shared highlights and stops the input debounce
      destroy: () => view.destroy(),
    };
  },
};
