import type {
  GridFocusPosition,
  KeyboardNavCallbacks,
  KeyboardNavigationController,
} from '../a11y/keyboard-nav.js';
import type { RowNode } from '../api/types.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { RendererContext } from './renderer-context.js';

/**
 * One step of the grid's keydown chain. `handle` returns true when it took the key: the
 * chain stops there and the grid's own navigation does not see it.
 */
export interface KeyHandler {
  /** Names the step (tests check the order by it). */
  readonly id: string;
  handle(event: KeyboardEvent): boolean;
}

/**
 * What a cell selection does while the grid's own navigation moves focus: Shift+navigation
 * extends the block, plain navigation collapses it onto the focused cell, Escape clears it
 * (see KeyboardNavCallbacks). The cell selection module gives them, through a key handler that
 * runs the navigation itself (see KeyboardController.navigate).
 */
export type NavSelection = Pick<
  KeyboardNavCallbacks,
  'onExtendSelection' | 'onMoveSelection' | 'onClearSelection'
>;

/** The feature keys that run before the grid's own navigation, each in the view that owns it. */
export interface KeyHandlerSources<TData> {
  /**
   * See ContextMenuView.openFromKey (Shift+F10 on a cell). The grid leaves it out: its context
   * menu module gives the step itself (see contextMenuKeyHandler), so without the module the
   * chain has no context menu step.
   */
  openContextMenuFromKey?(target: HTMLElement, event: KeyboardEvent): boolean;
  /** See HeaderView.handleHeaderCellKeys. */
  handleHeaderCellKeys(event: KeyboardEvent): boolean;
  /** See CardLayout.handleGalleryKeys (optional for buildKeyHandlers, see CoreKeyHandlerSources). */
  handleGalleryKeys(event: KeyboardEvent): boolean;
  /** See RowDragController.handleRowDragKeys (optional for buildKeyHandlers, see CoreKeyHandlerSources). */
  handleRowDragKeys(event: KeyboardEvent): boolean;
  /** The rendered row node of a row id (Ctrl/Cmd+Enter on a row link). */
  rowNode(rowId: string): RowNode<TData> | undefined;
  onOpenRowInNewTab(node: RowNode<TData>): void;
  /** See CheckboxCells.handleKeys. */
  handleCheckboxCellKeys(event: KeyboardEvent): boolean;
  /**
   * See MasterDetailView.handleDetailToggleKeys (optional for buildKeyHandlers, see
   * CoreKeyHandlerSources).
   */
  handleDetailToggleKeys(event: KeyboardEvent): boolean;
}

/**
 * What buildKeyHandlers takes: the sources, of which the gallery's, the row drag's and the
 * detail toggle's may be left out. The grid leaves them out: its card layout module gives the
 * gallery step itself (id `'gallery'`), its row drag module the row drag step (id
 * `'row-drag'`) and its master-detail module the detail toggle step (id `'detail-toggle'`), so
 * without the module the chain has no such step.
 */
export type CoreKeyHandlerSources<TData> = Omit<
  KeyHandlerSources<TData>,
  'handleGalleryKeys' | 'handleRowDragKeys' | 'handleDetailToggleKeys'
> &
  Partial<
    Pick<
      KeyHandlerSources<TData>,
      'handleGalleryKeys' | 'handleRowDragKeys' | 'handleDetailToggleKeys'
    >
  >;

/**
 * The grid's key handlers, in the order they get a key: Shift+F10 (context menu, when
 * `sources` opens it), header cell, gallery and row drag (each when `sources` handles its
 * keys), row link, actions cell, checkbox cell, detail toggle (when `sources` handles its keys).
 * A key none of them takes goes on to the grid's own navigation
 * (KeyboardController.handleGridKeyDown).
 */
export function buildKeyHandlers<TData>(sources: CoreKeyHandlerSources<TData>): KeyHandler[] {
  return [
    ...(sources.openContextMenuFromKey
      ? [contextMenuKeyHandler((target, event) => sources.openContextMenuFromKey!(target, event))]
      : []),
    { id: 'header-cell', handle: (event) => sources.handleHeaderCellKeys(event) },
    ...(sources.handleGalleryKeys
      ? [{ id: 'gallery', handle: (event: KeyboardEvent) => sources.handleGalleryKeys!(event) }]
      : []),
    ...(sources.handleRowDragKeys
      ? [{ id: 'row-drag', handle: (event: KeyboardEvent) => sources.handleRowDragKeys!(event) }]
      : []),
    { id: 'row-link', handle: (event) => handleRowLinkKeys(event, sources) },
    { id: 'action-cell', handle: (event) => handleActionCellKeys(event) },
    { id: 'checkbox-cell', handle: (event) => sources.handleCheckboxCellKeys(event) },
    ...(sources.handleDetailToggleKeys
      ? [
          {
            id: 'detail-toggle',
            handle: (event: KeyboardEvent) => sources.handleDetailToggleKeys!(event),
          },
        ]
      : []),
  ];
}

/**
 * The fixed order of the keydown chain, by handler id: the order buildKeyHandlers gives them
 * in. A handler keeps its place whether the core or a module gives it (see orderKeyHandlers).
 */
export const KEY_HANDLER_ORDER: readonly string[] = [
  'context-menu',
  'header-cell',
  'gallery',
  'row-drag',
  'row-link',
  'action-cell',
  'checkbox-cell',
  'detail-toggle',
];

/**
 * Puts key handlers in the order of KEY_HANDLER_ORDER. Handlers with an id it does not list
 * come after those it does, before the grid's own navigation, in the order they were given;
 * so do handlers with the same id.
 */
export function orderKeyHandlers(handlers: readonly KeyHandler[]): KeyHandler[] {
  const rank = (handler: KeyHandler) => {
    const index = KEY_HANDLER_ORDER.indexOf(handler.id);
    return index === -1 ? KEY_HANDLER_ORDER.length : index;
  };
  // Array.prototype.sort is stable
  return [...handlers].sort((a, b) => rank(a) - rank(b));
}

/**
 * The context menu's step of the keydown chain (id `'context-menu'`, first in
 * KEY_HANDLER_ORDER): Shift+F10 on a body cell runs `open`, and the step takes the key when
 * the grid's menu opened. The context menu key sends a `contextmenu` event instead.
 */
export function contextMenuKeyHandler(
  open: (target: HTMLElement, event: KeyboardEvent) => boolean,
): KeyHandler {
  return { id: 'context-menu', handle: (event) => handleContextMenuKey(event, open) };
}

/** Shift+F10 opens the context menu (the context menu key sends a `contextmenu` event). */
function handleContextMenuKey(
  event: KeyboardEvent,
  open: (target: HTMLElement, event: KeyboardEvent) => boolean,
): boolean {
  if (event.key === 'F10' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.st-cell[data-st-row-index]')) {
      if (open(target, event)) {
        event.preventDefault();
        return true;
      }
    }
  }
  return false;
}

/**
 * Keyboard access to the buttons of an actions cell. The buttons are not tab stops (the grid
 * uses a roving tabindex), so Enter or F2 on the cell moves focus to its first enabled button,
 * Left/Right move between buttons and Escape returns to the cell. Returns true if handled.
 */
function handleActionCellKeys(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target || event.ctrlKey || event.metaKey || event.altKey) return false;
  const enabledButtons = (scope: Element) => [
    ...scope.querySelectorAll<HTMLButtonElement>('.st-actions-cell .st-action-btn:not(:disabled)'),
  ];

  if (target.classList.contains('st-action-btn')) {
    const cell = target.closest<HTMLElement>('.st-cell');
    if (!cell) return false;
    if (event.key === 'Escape') {
      cell.focus();
      event.preventDefault();
      event.stopPropagation();
      return true;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      const buttons = enabledButtons(cell);
      const next =
        buttons[
          buttons.indexOf(target as HTMLButtonElement) + (event.key === 'ArrowRight' ? 1 : -1)
        ];
      if (next) {
        next.focus();
        event.preventDefault();
        return true;
      }
    }
    return false;
  }

  if ((event.key === 'Enter' || event.key === 'F2') && target.classList.contains('st-cell')) {
    const first = enabledButtons(target)[0];
    if (first) {
      first.focus();
      event.preventDefault();
      return true;
    }
  }
  return false;
}

/**
 * Enter on a cell that shows the row link follows it (Ctrl/Cmd+Enter: in a new tab), unless
 * the cell is editable, where Enter edits.
 */
function handleRowLinkKeys<TData>(
  event: KeyboardEvent,
  sources: Pick<KeyHandlerSources<TData>, 'rowNode' | 'onOpenRowInNewTab'>,
): boolean {
  if (event.key !== 'Enter' || event.altKey || event.shiftKey) return false;
  const cell = event.target instanceof HTMLElement ? event.target : null;
  if (!cell?.classList.contains('st-cell') || cell.classList.contains('st-cell-editable')) {
    return false;
  }
  const link = cell.querySelector<HTMLAnchorElement>('a.st-row-link');
  if (!link) return false;
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    const rowId = cell.closest<HTMLElement>('.st-row')?.dataset.stRowId;
    const node = rowId ? sources.rowNode(rowId) : undefined;
    if (node) sources.onOpenRowInNewTab(node);
  } else {
    // A click, so onCellClicked / onRowClicked can take over (single-page apps)
    link.click();
  }
  return true;
}

/** What the keyboard controller needs from the grid. */
export interface KeyboardControllerDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getDisplayedColumnsFlat'
    | 'getDisplayedRows'
    | 'getPaginationState'
    | 'onGoToPage'
    | 'onToggleRowSelection'
    | 'onCopy'
    | 'onUndo'
    | 'onRedo'
    | 'isTreeDataEnabled'
    | 'getTreeColumnId'
    | 'onSetTreeNodeExpanded'
  > {
  /**
   * The feature keys, tried in order before the grid's own navigation: buildKeyHandlers' and
   * those of the modules (see ModuleRegistry.keyHandlers).
   */
  handlers: readonly KeyHandler[];
  /** The keyboard focus position and the arrow / Home / End / Page key model. */
  nav: KeyboardNavigationController;
  /** The grid surface: header and body cells, each part with its own tab stop. */
  surfaceEl: HTMLElement;
  headerRootEl: HTMLElement;
  bodyViewportEl: HTMLElement;
  /** A header cell of `colId` became the header row's tab stop (see HeaderView.noteTabStop). */
  noteHeaderTabStop(colId: string): void;
  /** Renders a row outside the virtual window (e.g. Ctrl+End). */
  ensureRowRendered(rowIndex: number): void;
  /** Scrolls a whole column clear of the pinned zones, header and body together. */
  scrollColumnIntoView(colIndex: number): void;
  /** Scrolls a stretched body so a row is in view. */
  revealRowLine(rowIndex: number): void;
  /** Whether the body is stretched (one scroll px holds several px of rows). */
  isStretched(): boolean;
  isCardMode(): boolean;
  startEditingCell(rowId: string, colId: string): void;
  getBodyViewportHeight(): number;
  rowHeightPx(): number;
}

/**
 * The grid's keyboard model: the keydown chain (feature handlers, then navigation), focus
 * moves between cells, the roving tab stops of the header and the body, and the active-cell
 * mark that follows focus.
 */
export class KeyboardController<TData> {
  /** Column of the last focused body cell (cards skip hidden fields in that direction). */
  private lastFocusedColIndex = 0;
  /**
   * Body cell marked `st-cell-active`: the cell holding focus (typing, paste and Delete act
   * there), whatever the input method, since `:focus-visible` skips pointer focus.
   */
  private activeCellEl: HTMLElement | null = null;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: KeyboardControllerDeps<TData>,
  ) {}

  /** This grid's own cell at a focus position (row -1 is the header), or `null`. */
  ownCellAt(rowIndex: number, colIndex: number): HTMLElement | null {
    return this.ctx.ownQuery(
      this.deps.surfaceEl,
      `[data-st-row-index="${rowIndex}"][data-st-col-index="${colIndex}"]`,
    );
  }

  /**
   * Moves the `st-cell-active` mark to the body cell holding `focused` (the cell itself, or a
   * checkbox or editor inside it), or removes it when focus is elsewhere: in a header, a menu,
   * a nested grid or outside the grid.
   */
  syncActiveCell(focused: EventTarget | null): void {
    let cell: HTMLElement | null = null;
    if (focused instanceof Element && this.bodyCellPosition(focused)) {
      cell = focused.closest<HTMLElement>('.st-cell[data-st-row-index][data-st-col-index]');
    }
    if (cell === this.activeCellEl && (!cell || cell.classList.contains('st-cell-active'))) return;
    if (this.activeCellEl !== cell) this.activeCellEl?.classList.remove('st-cell-active');
    cell?.classList.add('st-cell-active');
    this.activeCellEl = cell;
  }

  /** Body cell position of an event target, or `null` outside this grid's own body cells. */
  bodyCellPosition(target: EventTarget | null): GridFocusPosition | null {
    if (!(target instanceof Element)) return null;
    const el = target.closest<HTMLElement>('.st-cell[data-st-row-index][data-st-col-index]');
    if (!el || !this.deps.bodyViewportEl.contains(el) || !this.ctx.ownsCell(el)) return null;
    const rowIndex = Number(el.dataset.stRowIndex);
    const colIndex = Number(el.dataset.stColIndex);
    return rowIndex >= 0 && Number.isFinite(colIndex) ? { rowIndex, colIndex } : null;
  }

  private rowsPerViewport(): number {
    const height = this.deps.getBodyViewportHeight();
    return Math.max(1, Math.floor(height / this.deps.rowHeightPx()));
  }

  handleGridKeyDown(event: KeyboardEvent): void {
    // Keys in a detail panel are the app's own; a grid nested there handles its own keys
    if (!(event.target instanceof Element) || !this.ctx.ownsCell(event.target)) return;
    for (const handler of this.deps.handlers) {
      if (handler.handle(event)) return;
    }
    this.navigate(event);
  }

  /**
   * The grid's own navigation of a key: arrows, Home/End, Page keys, Enter/F2, Space, Escape,
   * copy and undo. `selection` is what a cell selection does on the way; a key handler that
   * gives it runs the navigation itself and takes the key (see NavSelection).
   */
  navigate(event: KeyboardEvent, selection?: NavSelection): void {
    const deps = this.deps;
    const pagination = deps.getPaginationState();
    deps.nav.handleKeyDown(event, {
      getRowCount: () => deps.getDisplayedRows().length,
      getColCount: () => deps.getDisplayedColumnsFlat().length,
      focusCell: (pos) => this.focusGridCell(pos),
      onActivateRowSelection: (rowIndex, shiftKey) => {
        const node = deps.getDisplayedRows()[rowIndex];
        if (node) {
          deps.onToggleRowSelection(node, shiftKey);
        }
      },
      onPageNext: (rowIndex, colIndex) => {
        if (pagination.enabled) {
          if (pagination.currentPage < pagination.totalPages - 1) {
            deps.onGoToPage(pagination.currentPage + 1);
          }
          return;
        }
        // Without pagination, PageDown moves focus one viewport down
        const last = deps.getDisplayedRows().length - 1;
        const next = Math.min(last, Math.max(0, rowIndex) + this.rowsPerViewport());
        if (next >= 0) this.focusGridCell({ rowIndex: next, colIndex });
      },
      onPagePrev: (rowIndex, colIndex) => {
        if (pagination.enabled) {
          if (pagination.currentPage > 0) {
            deps.onGoToPage(pagination.currentPage - 1);
          }
          return;
        }
        if (rowIndex < 0) return;
        const next = Math.max(0, rowIndex - this.rowsPerViewport());
        this.focusGridCell({ rowIndex: next, colIndex });
      },
      onStartEditing: (rowIndex, colIndex) => {
        const node = deps.getDisplayedRows()[rowIndex];
        const col = deps.getDisplayedColumnsFlat()[colIndex];
        if (node && col) {
          deps.startEditingCell(node.id, col.colId);
        }
      },
      onCopy: (rowIndex, colIndex) => deps.onCopy(rowIndex, colIndex),
      ...selection,
      onUndo: () => deps.onUndo(),
      onRedo: () => deps.onRedo(),
      onTreeArrowRight: (rowIndex, colIndex) => {
        if (!deps.isTreeDataEnabled()) return false;
        const col = deps.getDisplayedColumnsFlat()[colIndex];
        if (!col || col.colId !== deps.getTreeColumnId()) return false;
        const node = deps.getDisplayedRows()[rowIndex];
        if (node?.hasChildren && !node.expanded) {
          deps.onSetTreeNodeExpanded(node.id, true);
          this.focusGridCell({ rowIndex, colIndex });
          return true;
        }
        return false;
      },
      onTreeArrowLeft: (rowIndex, colIndex) => {
        if (!deps.isTreeDataEnabled()) return false;
        const col = deps.getDisplayedColumnsFlat()[colIndex];
        if (!col || col.colId !== deps.getTreeColumnId()) return false;
        const rows = deps.getDisplayedRows();
        const node = rows[rowIndex];
        if (!node) return false;
        if (node.hasChildren && node.expanded) {
          deps.onSetTreeNodeExpanded(node.id, false);
          this.focusGridCell({ rowIndex, colIndex });
          return true;
        }
        if (node.parentId) {
          const parentIdx = rows.findIndex((r) => r.id === node.parentId);
          if (parentIdx >= 0) {
            deps.nav.setPosition({ rowIndex: parentIdx, colIndex });
            this.focusGridCell({ rowIndex: parentIdx, colIndex });
            return true;
          }
        }
        return false;
      },
    });
  }

  focusGridCell(pos: GridFocusPosition, preventScroll = false): void {
    const from = this.bodyCellPosition(document.activeElement);
    const query = () => this.ownCellAt(pos.rowIndex, pos.colIndex);
    let target = query();
    if (!target && pos.rowIndex >= 0) {
      // Target row is outside the virtual window (e.g. Ctrl+End): render it first
      this.deps.ensureRowRendered(pos.rowIndex);
      target = query();
    }
    if (!target && pos.rowIndex >= 0) {
      // Target column is outside the rendered column window (e.g. End)
      this.deps.scrollColumnIntoView(pos.colIndex);
      target = query();
    }
    // colSpan: a covered cell's place belongs to the cell spanning over it; moving right
    // from that cell jumps past the span
    if (target && pos.rowIndex >= 0 && target.classList.contains('st-cell-span-covered')) {
      const owner = Number(target.dataset.stSpanOwner);
      const rowIndex = pos.rowIndex;
      const cellAt = (c: number) => this.ownCellAt(rowIndex, c);
      let next = owner;
      // Spanned-over cells are skipped only when moving right within the row
      if (from && from.rowIndex === rowIndex && pos.colIndex > from.colIndex) {
        const count = this.deps.getDisplayedColumnsFlat().length;
        let c = pos.colIndex + 1;
        while (c < count && cellAt(c)?.classList.contains('st-cell-span-covered')) c++;
        next = c < count ? c : owner;
      }
      pos = { rowIndex, colIndex: next };
      target = cellAt(next);
    }
    // Cards: fields left out of the card are skipped (in the direction of travel); past the
    // last shown field, focus stays where it is
    if (
      target &&
      this.deps.isCardMode() &&
      pos.rowIndex >= 0 &&
      target.classList.contains('st-card-hidden')
    ) {
      const dir = pos.colIndex >= this.lastFocusedColIndex ? 1 : -1;
      const count = this.deps.getDisplayedColumnsFlat().length;
      let found: HTMLElement | null = null;
      for (let c = pos.colIndex + dir; c >= 0 && c < count; c += dir) {
        const el = this.ownCellAt(pos.rowIndex, c);
        if (el && !el.classList.contains('st-card-hidden')) {
          found = el;
          pos = { rowIndex: pos.rowIndex, colIndex: c };
          break;
        }
      }
      if (!found) {
        pos = { rowIndex: pos.rowIndex, colIndex: this.lastFocusedColIndex };
        found = this.ownCellAt(pos.rowIndex, pos.colIndex);
      }
      target = found;
      this.deps.nav.setPosition(pos);
    }
    // Only move the tab stop once there is a target, so the grid always keeps one
    if (!target) return;
    if (!preventScroll) {
      // The whole column, clear of the pinned zones, with header and body moving together
      this.deps.scrollColumnIntoView(pos.colIndex);
      if (!target.isConnected) target = this.ownCellAt(pos.rowIndex, pos.colIndex);
      if (!target) return;
    }
    // A stretched body can't take the browser's own focus scroll: a scroll px there is more
    // than a px of rows, so the row would move past where the browser put it
    let stretchedReveal = false;
    if (this.deps.isStretched() && pos.rowIndex >= 0 && !preventScroll) {
      this.deps.revealRowLine(pos.rowIndex);
      if (!target.isConnected) target = this.ownCellAt(pos.rowIndex, pos.colIndex);
      if (!target) return;
      stretchedReveal = true;
    }
    if (pos.rowIndex >= 0) this.lastFocusedColIndex = pos.colIndex;
    this.setOwnTabStop(target);
    // The cell itself, also in the header (its buttons are not tab stops). Header cells never
    // scroll natively: that would scroll the header's center zone alone. Body cells keep the
    // native scroll, which reveals the row vertically (and on the page)
    target.focus({ preventScroll: pos.rowIndex < 0 || preventScroll || stretchedReveal });
  }

  /**
   * Makes `target` the tab stop of its part of the grid: the header row and the body each
   * keep one (roving tabindex), so Tab goes header, body, then on out of the grid. A nested
   * grid (or detail panel content) keeps its own.
   */
  setOwnTabStop(target: HTMLElement): void {
    const { headerRootEl, surfaceEl } = this.deps;
    const inHeader = headerRootEl.contains(target);
    for (const prev of surfaceEl.querySelectorAll<HTMLElement>('[tabindex="0"]')) {
      if (prev === target || !this.ctx.ownsCell(prev)) continue;
      if (headerRootEl.contains(prev) === inHeader) prev.tabIndex = -1;
    }
    target.tabIndex = 0;
    if (inHeader && target.dataset.stColId !== undefined) {
      this.deps.noteHeaderTabStop(target.dataset.stColId);
    }
  }

  /**
   * The cell that gets focus (a click, or a control in it) becomes the tab stop of its part,
   * so Tab back into the header or the body returns to where focus was.
   */
  followFocusWithTabStop(focused: EventTarget | null): void {
    if (!(focused instanceof Element)) return;
    const cell = focused.closest<HTMLElement>('[data-st-row-index][data-st-col-index]');
    if (cell && cell.tabIndex !== 0 && this.ctx.ownsCell(cell)) this.setOwnTabStop(cell);
  }

  /** Whether one of this grid's body (not header) elements is the body's tab stop. */
  hasBodyTabStop(): boolean {
    for (const el of this.deps.surfaceEl.querySelectorAll<HTMLElement>('[tabindex="0"]')) {
      if (this.ctx.ownsCell(el) && !this.deps.headerRootEl.contains(el)) return true;
    }
    return false;
  }
}
