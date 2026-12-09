import type { GridApi, GridEventMap, GridOptions, GridPlugin } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';
import { applyOptionsUpdate, type UpdateOptionsHost } from '../update-options.js';

/**
 * The `GridApi` methods {@link lifecycleApi} builds: updating options, plugins, event
 * listeners and destroying the grid.
 */
export const LIFECYCLE_API_KEYS = [
  'updateOptions',
  'registerPlugin',
  'on',
  'destroy',
] as const satisfies readonly (keyof GridApi)[];

export type LifecycleApiKey = (typeof LIFECYCLE_API_KEYS)[number];

/**
 * What the lifecycle API reads, writes and calls on the grid core, with what updateOptions
 * needs. `destroy` releases the core's collaborators in a fixed order.
 */
export type LifecycleApiHost<TData> = UpdateOptionsHost<TData> &
  Pick<
    GridCoreInternals<TData>,
    | 'options'
    | 'destroyed'
    | 'readyPayload'
    | 'apiClosed'
    | 'pinnedTopRows'
    | 'pinnedBottomRows'
    | 'rowModel'
    | 'renderer'
    | 'plugins'
    | 'transactions'
    | 'serverSide'
    | 'eventBus'
    | 'find'
    | 'pivot'
    | 'undoRedoStack'
    | 'stopRefreshTimers'
    | 'modules'
  >;

export function lifecycleApi<TData>(
  host: LifecycleApiHost<TData>,
): Pick<GridApi<TData>, LifecycleApiKey> {
  return {
    updateOptions: (partial: Partial<GridOptions<TData>>) => applyOptionsUpdate(host, partial),

    registerPlugin: (plugin: GridPlugin<TData>) => host.plugins.registerPluginInternal(plugin),

    on: (event, listener) => {
      // gridReady fires once, inside createGrid: a listener added after that gets it on
      // the next microtask (unless it is removed or the grid destroyed before then)
      const ready = host.readyPayload;
      if (event === 'gridReady' && ready) {
        let active = true;
        queueMicrotask(() => {
          if (!active || host.destroyed) return;
          try {
            (listener as (payload: GridEventMap<TData>['gridReady']) => void)(ready);
          } catch (err) {
            console.error('[stramien] gridReady listener failed.', err);
          }
        });
        return () => {
          active = false;
        };
      }
      const off = host.eventBus.on(event, listener);
      if (event === 'rowsNearEnd') host.renderer.scheduleVisibleEndCheck();
      return off;
    },

    destroy: () => {
      if (host.destroyed) return;
      host.destroyed = true;
      host.plugins.destroyAll();
      host.stopRefreshTimers();
      host.transactions.clear();
      host.serverSide.invalidateServerRequests();
      host.eventBus.clear();
      host.renderer.destroy();
      // An api reference the app keeps must not hold the data set
      host.options.rowData = [];
      host.rowModel.clear();
      host.pinnedTopRows = [];
      host.pinnedBottomRows = [];
      host.options.pinnedTopRowData = undefined;
      host.options.pinnedBottomRowData = undefined;
      host.modules.destroyCore();
      host.find.destroy();
      host.pivot.destroy();
      host.undoRedoStack.clear();
      host.apiClosed = true;
    },
  };
}
