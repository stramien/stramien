/** Types and constants the renderer shares with the grid (st-grid imports them via dom-renderer). */

import type { ResolvedColDef, RowNode } from '../api/types.js';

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

/** The part a body cell plays in a card (see RowLayoutHook.cardRole). */
export type CardCellRole = 'title' | 'field' | 'image' | 'actions' | 'hidden' | 'system';

/**
 * How the rows are laid out when a module shows them as cards (`cardLayout`, `layout`,
 * `galleryLayout`; the card layout module, features/card-layout.ts, gives it). The renderer's
 * views read it through DomRenderer: the body, the row heights, the column window, the
 * keyboard and the group bar. A grid without such a module lays its rows out as a table
 * (TABLE_LAYOUT, whose `isActive()` is false).
 */
export interface RowLayoutHook<TData> {
  /** Whether rows show as cards. */
  isActive(): boolean;
  /** One card per line, a gallery of several, or null for no cards. */
  readonly variant: 'list' | 'gallery' | null;
  /** Cards per line in the gallery. */
  readonly galleryCols: number;
  /**
   * Turns cards on or off for the grid's width (`knownWidth`, else measured). Returns true
   * when it switched (the caller renders everything again).
   */
  sync(knownWidth?: number): boolean;
  /** Row height used for virtualization while cards show. */
  rowHeightPx(): number;
  /**
   * After the cards per line changed: the scroll offset of the line of the card that was
   * first in view, once (null when there is none to restore).
   */
  takeAnchorScrollTop(rowHeightPx: number): number | null;
  /** The part a column's cell plays in a card. */
  cardRole(col: ResolvedColDef<TData, unknown>): CardCellRole;
  /** A column shows two lines in a card when it has a subtitle below its value. */
  isTwoLineCardCell(col: ResolvedColDef<TData, unknown>): boolean;
}

/**
 * What a module puts in the body rows (`ColDef.rowDrag`'s grip; the row drag module,
 * features/row-drag.ts, gives it). The body cells and the body view run it at the places where
 * they built and updated the grip before it was a module. A grid without such a module shows
 * no grip.
 */
export interface RowDecorator<TData> {
  /**
   * Runs while a body cell's content is built or rebuilt, after its card classes and before
   * its value: puts what the module shows in the cell (the grip), unless the cell has it.
   */
  decorateCell(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
  ): void;
  /**
   * Runs once in a render that reuses rendered rows, with the displayed columns: what brings
   * each element of a reused row up to date (the grip's blocked state), or null when there is
   * nothing to update.
   */
  syncReusedRows(
    cols: readonly ResolvedColDef<TData, unknown>[],
  ): ((rowEl: HTMLElement) => void) | null;
}

/** The rows as a table: the layout of a grid without a card layout module. */
// biome-ignore lint/suspicious/noExplicitAny: the same table for grids of any row type
export const TABLE_LAYOUT: RowLayoutHook<any> = {
  isActive: () => false,
  variant: null,
  galleryCols: 1,
  sync: () => false,
  // Read only while cards show
  rowHeightPx: () => 0,
  takeAnchorScrollTop: () => null,
  cardRole: () => 'system',
  isTwoLineCardCell: () => false,
};
