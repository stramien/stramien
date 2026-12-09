import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { CellRange } from '../api/types.js';

/** The selected block as inclusive display indices, with its fixed corner. */
export interface CellRangeBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
  anchor: GridFocusPosition;
}

/**
 * The selected block of body cells (`cellSelection`) as the grid core reads and clears it: copy
 * and paste, the context menu, paging, a recompute and `updateOptions`. The cell selection
 * module (features/cell-selection.ts) gives it; a grid without that module has none
 * (`GridCore.cellRange` is null), and then holds no block.
 */
export interface CellRangePort {
  /** Whether a block is held, whatever `cellSelection` is now. */
  hasRange(): boolean;
  /**
   * Drops the block without drawing or an event (`cellSelection` switched off: the grid
   * fires the event itself once the options are applied). Returns whether there was one.
   */
  drop(): boolean;
  /** The selected block as inclusive display indices, or `null`. */
  getBounds(): CellRangeBounds | null;
  /** The selected block as `api.getCellRange` reports it, or `null`. */
  getRange(): CellRange | null;
  /**
   * Sets the selected block (`focus` defaults to `anchor`) or clears it with `null`.
   * Returns whether there was a block before.
   */
  set(anchor: GridFocusPosition | null, focus?: GridFocusPosition, render?: boolean): boolean;
  /** `cellSelection` with `cellSelectionSummary` on: the renderer reserves the status strip. */
  isSummaryEnabled(): boolean;
}
