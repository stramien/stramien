/**
 * What the grid core calls of find (`find`, `findSearchValue`), which the find module
 * (features/find.ts) gives: see CoreFeature.find and GridCore.find. Without the module the core
 * holds null and finds nothing. The recount after a recompute is the module's afterRecompute
 * pipeline stage, not part of this port. It does not name the row type, so a module written
 * for every row type fits a grid of any row type (see AnyRowGridModule).
 */
export interface FindPort {
  /** The find text changed (`findSearchValue`): finds the matches again, the first is active. */
  setQuery(text: string): void;
  /**
   * The cells' text changed without a recompute (`refreshCells`, a ticking column, an option
   * that changes how cells read): the next recount counts every row again.
   */
  invalidateCache(): void;
  /**
   * The rows (row nodes) the matches were last counted over: null before the first count and
   * after destroy.
   */
  readonly countedRows: readonly unknown[] | null;
}
