import type { GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * API methods that only read: they keep answering after `destroy()` (from the released, empty
 * data), without a warning. Every other method becomes a no-op. Keep in step with
 * {@link isReadMethod}.
 */
type ReadMethodName =
  | `get${string}`
  | `is${string}`
  | `has${string}`
  | `can${string}`
  | 'doesRowPassExternalFilter'
  | 'findGetTotalMatches'
  | 'findGetActiveMatch';

function isReadMethod(name: string): boolean {
  return (
    /^(get|is|has|can)[A-Z]/.test(name) ||
    name === 'doesRowPassExternalFilter' ||
    name === 'findGetTotalMatches' ||
    name === 'findGetActiveMatch'
  );
}

/**
 * What each API method that is not a read and returns something gives after `destroy()`.
 * Typed so that a new method with a result does not compile without its empty value.
 */
type ClosedApiResults<TData> = {
  [K in keyof GridApi<TData> as K extends ReadMethodName | 'destroy'
    ? never
    : ReturnType<GridApi<TData>[K]> extends void
      ? never
      : K]: () => ReturnType<GridApi<TData>[K]>;
};

/** What the guard reads on the grid core: whether `destroy()` has finished. */
export type GuardApiHost<TData> = Pick<GridCoreInternals<TData>, 'apiClosed'>;

/**
 * Wraps every API method that is not a read so that, once `destroy()` has finished, it does
 * nothing and returns its empty value (see {@link ClosedApiResults}). The first such call logs
 * one warning per grid. Reads keep answering from the released state.
 */
export function guardApi<TData>(host: GuardApiHost<TData>, api: GridApi<TData>): GridApi<TData> {
  /** Set once a call on the closed api was warned about: one warning per grid. */
  let apiClosedWarned = false;
  const closedResults: ClosedApiResults<TData> = {
    applyTransaction: () => ({ add: [], update: [], remove: [] }),
    ensureRowVisible: () => false,
    ensureIndexVisible: () => false,
    undoCellEditing: () => false,
    redoCellEditing: () => false,
    exportDataAsExcel: () => Promise.resolve(),
    registerPlugin: () => () => {},
    on: () => () => {},
  };
  const results = closedResults as Partial<Record<string, () => unknown>>;
  const guarded: Record<string, unknown> = {};
  for (const [name, method] of Object.entries(api) as [string, (...args: unknown[]) => unknown][]) {
    if (name === 'destroy' || isReadMethod(name)) {
      guarded[name] = method;
      continue;
    }
    guarded[name] = (...args: unknown[]) => {
      if (!host.apiClosed) return method(...args);
      if (!apiClosedWarned) {
        apiClosedWarned = true;
        console.warn(
          `[stramien] api.${name}() was called after the grid was destroyed. API calls on a destroyed grid do nothing.`,
        );
      }
      return results[name]?.();
    };
  }
  return guarded as unknown as GridApi<TData>;
}
