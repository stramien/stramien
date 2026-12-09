/** Types and constants the renderer shares with the grid (st-grid imports them via dom-renderer). */

import type {
  CellEditorType,
  MountedComponentHandle,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import type { ColumnZones } from '../columns/column-controller.js';
import type { ResolvedCellEditor } from '../editing/cell-editors.js';
import type { DetailHeightContributor } from './row-heights.js';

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

/** A rendered body row, as the master-detail view reads it and mounts its panel on it. */
export interface DetailRowEntry<TData> {
  readonly rowId: string;
  readonly node: RowNode<TData>;
  /** Whether the row's detail panel is open (mounted). */
  expanded: boolean;
  detailEl: HTMLDivElement | null;
  detailHandle: MountedComponentHandle | null;
  /** Space under the row in each column zone that has columns, as tall as the panel. */
  leftSpacerEl: HTMLDivElement | null;
  centerSpacerEl: HTMLDivElement | null;
  rightSpacerEl: HTMLDivElement | null;
}

/**
 * The detail panels under expanded master rows (`masterDetail`; the master-detail module,
 * features/master-detail.ts, gives it). The renderer's views run it at the places where they
 * ran the master-detail view before it was a module: the body view, the body cells, the row
 * heights (as their DetailHeightContributor), the viewport, the row animator and DomRenderer.
 * A grid without such a module has no detail panels, no detail column and no expanded rows.
 */
export interface RowDetailHook<TData> extends DetailHeightContributor {
  /** Whether a displayed row shows its detail panel: expanded and a master row. */
  shouldBeExpanded(node: RowNode<TData>): boolean;
  /** A body render starts: no detail panel is rendered until `trackRendered` adds it. */
  beginRender(): void;
  /** The row was rendered: its open detail panel (if any) is one of the rendered panels. */
  trackRendered(entry: DetailRowEntry<TData>): void;
  /**
   * Reconciles the detail panel of a pooled row that stays rendered. Returns a panel that was
   * mounted and still has to be added to the body viewport.
   */
  syncReusedRow(
    entry: DetailRowEntry<TData>,
    zones: ColumnZones<TData>,
    shouldBeExpanded: boolean,
    rowPatched: boolean,
  ): HTMLDivElement | null;
  /** Removes the row's detail panel and spacers (`clearMeasuredHeight`: forgets its height). */
  teardown(entry: DetailRowEntry<TData>, clearMeasuredHeight: boolean): void;
  /** Opens the row's detail panel: returns the panel, to be added to the body viewport. */
  mount(entry: DetailRowEntry<TData>, zones: ColumnZones<TData>): HTMLDivElement;
  /** Fills the detail column's cell of a new row: the toggle button of a master row. */
  fillToggleCell(cell: HTMLDivElement, entry: Pick<DetailRowEntry<TData>, 'rowId' | 'node'>): void;
  /** Brings the toggle button of a reused row element (if it has one) up to date. */
  syncToggle(rowEl: HTMLElement, expanded: boolean): void;
  /** Destroys every detail panel's component and removes the rendered panels. */
  destroyPanels(): void;
  /** Whether any row is expanded (moved rows do not slide then, see RowAnimator). */
  hasExpandedRows(): boolean;
  /** `expandOnRowClick`: a row click opens or closes its detail panel. */
  isExpandOnRowClick(): boolean;
  /** The grid is destroyed (after `destroyPanels`). */
  destroy(): void;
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

/**
 * The editor of a cell: its kind, its type or component and its params (see
 * RendererCallbacks.resolveCellEditor; the checkbox cells and the cell editor read it).
 */
export type CellEditorResolver<TData> = (
  node: RowNode<TData>,
  col: ResolvedColDef<TData, unknown>,
) => ResolvedCellEditor;

/** An edit whose cell was re-rendered away: what it held, so it can open again. */
export interface SuspendedEdit {
  rowId: string;
  colId: string;
  value: unknown;
  /** Set when `value` is editor text that still needs parsing. */
  textEditorType?: CellEditorType;
  /** Whether the value differs from the cell value when editing started. */
  changed: boolean;
  focused: boolean;
}

/** The edit in progress: its cell, and how to end it. */
export interface EditingCell {
  rowId: string;
  colId: string;
  cancel: () => void;
  commit: () => boolean;
  /**
   * Ends the edit without committing or restoring the cell (its DOM is about to be
   * replaced) and returns the in-progress value, or null when nothing should be restored.
   */
  suspend: () => SuspendedEdit | null;
}

/**
 * The cell editor (the cell editing module's CellEditorController) as the renderer's views use
 * it: the edit in progress, which the body suspends while its cell is re-rendered and resumes
 * afterwards, and starting an edit from a click, a double click or Enter / F2. DomRenderer
 * suspends the edit in progress where it is destroyed, after the modules' destroy. Without the
 * module, no cell opens an editor (NO_CELL_EDITOR); checkbox cells still toggle.
 */
export interface CellEditorSlot {
  /** The edit in progress, or null. */
  readonly current: EditingCell | null;
  /** Whether the cell of `rowId` and `colId` is being edited. */
  isEditing(rowId: string, colId: string): boolean;
  /** Suspends the edit in progress (see EditingCell.suspend); null when there is none. */
  suspend(): SuspendedEdit | null;
  /** Opens a suspended edit again after the body re-rendered. */
  resumeSuspendedEdit(edit: SuspendedEdit): void;
  /**
   * A click (`singleClickEdit`) or double click on an editable cell: toggles a checkbox cell
   * (unless the click was on the checkbox itself, which toggles on its own), otherwise starts
   * editing.
   */
  activateEditableCell(rowId: string, colId: string, target?: EventTarget | null): void;
  /** Starts editing a cell (Enter / F2); false when it cannot be edited. */
  startEditingCell(rowId: string, colId: string): boolean;
}

/** No edit is ever in progress: the cell editor of a grid without the cell editing module. */
export const NO_CELL_EDITOR: Pick<
  CellEditorSlot,
  'current' | 'isEditing' | 'suspend' | 'resumeSuspendedEdit'
> = {
  current: null,
  isEditing: () => false,
  suspend: () => null,
  resumeSuspendedEdit: () => {},
};
