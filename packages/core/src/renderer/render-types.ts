/** Types and constants the renderer shares with the grid (st-grid imports them via dom-renderer). */

export type RenderBodyMode = 'full' | 'scroll' | 'expand' | 'data';

export type CellFlashDirection = 'up' | 'down' | 'change';

export interface CellChangePatch {
  flash?: CellFlashDirection;
}

/**
 * Key of a change map entry meaning "too many changes to list": every rendered row is treated
 * as changed and all its cells are rendered again (without flashing). Cell keys are
 * `<rowId>\u0001<colId>` and row keys `<rowId>\u0001`, so this key never collides with one.
 */
export const ALL_ROWS_CHANGED = '\u0002all';

/**
 * Row grouping and pivot columns as the column menu and the group bar read and change them.
 * Both are modules (features/column-menu.ts, features/group-bar.ts), whose core halves give
 * these; the renderer's own views do not use them.
 */
export interface RowGroupingControls {
  /** Configured group columns, outermost first. */
  getRowGroupColumnIds: () => string[];
  onSetRowGroupColumns: (colIds: string[]) => void;
  getPivotColumnIds: () => string[];
  onSetPivotColumns: (colIds: string[]) => void;
  onSetPivotMode: (pivotMode: boolean) => void;
}
