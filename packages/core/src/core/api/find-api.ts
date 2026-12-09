import type { GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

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

/** What the find API calls on the grid core. */
export type FindApiHost<TData> = Pick<GridCoreInternals<TData>, 'find'>;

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
