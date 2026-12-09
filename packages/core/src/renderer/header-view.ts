import type { FilterModel, ResolvedColDef, SortModelItem } from '../api/types.js';
import type { HeaderGroupRowZones } from '../columns/column-controller.js';
import { columnAccessibleName } from '../columns/column-controller.js';
import { resolveColumnFilterType } from '../pipeline/filter-engine.js';
import type { ColumnDragController } from './column-drag.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { escapeAttr, srOnlyText } from './dom-utils.js';
import { HEADER_CONTROL_SELECTORS, type HeaderControlRole } from './header-controls.js';
import type { PopoverHost } from './popover-host.js';
import type { RendererContext } from './renderer-context.js';

/**
 * The column menu button of a header cell and the menu it opens, which a module gives (the
 * column menu module, features/column-menu.ts). Without one, header cells have no menu button.
 */
export interface HeaderMenuSlot<TData> {
  /**
   * Creates the menu button (`.st-menu-btn`, not a tab stop) of `col`'s header cell, named
   * after `accessibleName`; a click opens the column's menu.
   */
  createButton(col: ResolvedColDef<TData, unknown>, accessibleName: string): HTMLButtonElement;
  /**
   * Opens `col`'s menu anchored to `trigger` (its menu button). With `returnTo: 'cell'`
   * (Alt+ArrowDown on the header cell) focus returns to the cell when it closes.
   */
  openColumnMenu(
    trigger: HTMLElement,
    col: ResolvedColDef<TData, unknown>,
    returnTo?: HeaderControlRole,
  ): void;
}

/**
 * The filter button of a header cell and the column filter it opens, which a module gives (the
 * filter popover module, features/filter-ui.ts). Without one, header cells have no filter
 * button; the columns still filter through the api.
 */
export interface HeaderFilterSlot<TData> {
  /**
   * Creates the filter button (`.st-filter-btn`, not a tab stop) of a filterable `col`'s header
   * cell, named after `accessibleName` and marked while the column's filter is `active`; a
   * click opens the column's filter.
   */
  createButton(
    col: ResolvedColDef<TData, unknown>,
    accessibleName: string,
    active: boolean,
  ): HTMLButtonElement;
  /**
   * Opens the filter of `col` from `trigger`; with `returnTo` focus goes back there when it
   * closes (see FilterPopover.open).
   */
  open(
    col: ResolvedColDef<TData, unknown>,
    trigger: HTMLElement,
    returnTo?: HeaderControlRole,
  ): void;
}

/** A resize handle gesture becomes a resize once the pointer has moved this far (px). */
const RESIZE_DRAG_THRESHOLD_PX = 2;
/** Alt+ArrowLeft/Right on a header cell resizes its column by this much (px)... */
const KEYBOARD_RESIZE_STEP_PX = 10;
/** ...and by this much with Shift. */
const KEYBOARD_RESIZE_LARGE_STEP_PX = 50;
/**
 * Space between the header buttons and the header cell's end edge (`.st-header-actions`): the
 * hidden state's inset and the shown state's end margin.
 */
const HEADER_ACTIONS_INSET_PX = 4;
/**
 * Header cells narrower than this get `.st-header-narrow`: on touch screens, where the filter
 * and menu buttons always show at 28px each, the filter button folds into the column menu
 * (its Filter… item) there, so the label keeps room (st-grid.css).
 */
const HEADER_NARROW_PX = 120;

/** Sets a header cell's width, and whether it counts as narrow (HEADER_NARROW_PX). */
export function setHeaderCellWidth(cell: HTMLElement, width: number): void {
  cell.style.width = `${width}px`;
  cell.classList.toggle('st-header-narrow', width < HEADER_NARROW_PX);
}

/** A displayed column's header cell, kept across renderHeader calls (see renderHeader). */
interface HeaderCellEntry<TData> {
  cell: HTMLDivElement;
  /** The column as last rendered. */
  col: ResolvedColDef<TData, unknown>;
  /** Whether a pointer drag from the cell moves the column (`ColDef.movable`, as last rendered). */
  movable: boolean;
}

/** What the header needs from the grid. */
export interface HeaderViewDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getColumnsByZone'
    | 'getHeaderGroupRows'
    | 'getDisplayedColumnsFlat'
    | 'getSortModel'
    | 'getFilterModel'
    | 'getSelectionConfig'
    | 'getHeaderCheckboxState'
    | 'onToggleHeaderCheckbox'
    | 'getTreeExpandAllControl'
    | 'getTreeColumnId'
    | 'onToggleSort'
    | 'onAutoSizeColumn'
    | 'onResizeColumn'
  > {
  /** The grid surface (role="grid"); carries `aria-colcount`. */
  surfaceEl: HTMLElement;
  /** The header group rows, rebuilt by renderHeaderGroups. */
  headerGroupsRootEl: HTMLElement;
  /** The header row and its three zones; the cells are filled again by renderHeader. */
  headerRootEl: HTMLElement;
  headerLeftEl: HTMLElement;
  headerCenterInnerEl: HTMLElement;
  headerRightEl: HTMLElement;
  /** The shared popover: a header popover moves to the new button after a rebuild. */
  popoverHost: Pick<PopoverHost, 'headerOrigin' | 'activeTrigger' | 'isOpen' | 'close' | 'moveTo'>;
  /** The column menu, opened from a header cell's menu button (or Alt+ArrowDown), if any. */
  columnMenu: HeaderMenuSlot<TData> | null;
  /** The filter button and the filter of a column it opens, if any. */
  filterButton: HeaderFilterSlot<TData> | null;
  /** `ColDef.movable`: the header drag that moves a column. */
  columnDrag: Pick<ColumnDragController<TData>, 'startColumnDrag' | 'draggingColId'>;
  /** The expand/collapse-all chevron of the tree column's header (TreeRowDecorator). */
  createExpandAllButton(): HTMLButtonElement;
  /**
   * Makes an element the tab stop of its part of the grid (see
   * KeyboardController.setOwnTabStop).
   */
  setOwnTabStop(target: HTMLElement): void;
  /** The header group rows were rebuilt: their center zones join the horizontal scroll sync. */
  refreshCachedSyncCenterEls(): void;
  /** Every cell this grid renders, header and body (measureColumnContentWidth). */
  ownedCells(): Iterable<HTMLElement>;
  /** Whether the column window has left this center column out of the body. */
  isColumnOutsideWindow(colId: string): boolean;
  /** Runs `fn` with every center column rendered. */
  withAllColumnsRendered<T>(fn: () => T): T;
  /**
   * Scrolls the column at a flat displayed index fully into view, header and body together
   * (ColumnWindowController.scrollColumnIntoView).
   */
  scrollColumnIntoView(colIndex: number): void;
}

/**
 * The header: the header cells (sort, filter and menu buttons, the selection column's
 * select-all, the resize handle), the header group rows, the header row's tab stop and
 * focus across rebuilds, the keys on a header cell (sort, column menu, resize) and the
 * measure of a column's content width.
 */
export class HeaderView<TData> {
  /**
   * Row count used for aria-rowindex / aria-rowcount: the header group rows above the
   * header row.
   */
  private headerGroupRowCount = 0;
  /** The column whose header cell is the header row's tab stop (the body keeps its own). */
  private headerTabStopColId: string | null = null;
  /** Set from a Tab keydown until the focus move it causes is done (see the constructor). */
  private tabbing = false;
  /** The header cell of each displayed column, by column id (see renderHeader). */
  private headerCells = new Map<string, HeaderCellEntry<TData>>();

  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      't' | 'announce' | 'signal' | 'trackGesture' | 'isDestroyed' | 'setNavPosition' | 'ownQuery'
    >,
    private readonly deps: HeaderViewDeps<TData>,
  ) {
    // Tab onto a header cell: the whole column comes into view, clear of the pinned zones, as
    // for the arrow keys (KeyboardController.focusGridCell). The browser's own focus scroll
    // shows only part of a column next to a pinned zone. Only for Tab: a press on a header
    // must not scroll it from under the pointer (a sort, a column drag), and focus a script
    // moves keeps its own scroll.
    const { signal } = ctx;
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Tab') return;
        // Tab moves focus as the key's default action, before the next task
        this.tabbing = true;
        setTimeout(() => {
          this.tabbing = false;
        });
      },
      { capture: true, signal },
    );
    deps.headerRootEl.addEventListener(
      'focusin',
      (e) => {
        const cell = e.target;
        if (!this.tabbing || !(cell instanceof HTMLElement)) return;
        if (!cell.classList.contains('st-header-cell') || !deps.headerRootEl.contains(cell)) return;
        const colIndex = Number(cell.dataset.stColIndex);
        if (Number.isFinite(colIndex)) deps.scrollColumnIntoView(colIndex);
      },
      { signal },
    );
  }

  /** How many header group rows are above the header row (for aria-rowindex / rowcount). */
  get groupRowCount(): number {
    return this.headerGroupRowCount;
  }

  /**
   * A header cell of `colId` became the header row's tab stop (see
   * KeyboardController.setOwnTabStop).
   */
  noteTabStop(colId: string): void {
    this.headerTabStopColId = colId;
  }

  renderHeaderGroups(): void {
    const groupRows = this.deps.getHeaderGroupRows();
    this.headerGroupRowCount = groupRows.length;
    this.deps.headerRootEl.setAttribute('aria-rowindex', String(groupRows.length + 1));
    if (groupRows.length === 0) {
      this.deps.headerGroupsRootEl.hidden = true;
      this.deps.headerGroupsRootEl.replaceChildren();
      this.deps.refreshCachedSyncCenterEls();
      return;
    }

    this.deps.headerGroupsRootEl.hidden = false;
    this.deps.headerGroupsRootEl.replaceChildren();
    const zones = this.deps.getColumnsByZone();
    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    const flatIndexById = new Map<string, number>();
    for (const col of [...zones.left, ...zones.center, ...zones.right]) {
      flatIndexById.set(col.colId, flatIndexById.size);
    }

    groupRows.forEach((rowZones, level) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'st-header-group-row';
      rowEl.setAttribute('role', 'row');
      rowEl.setAttribute('aria-rowindex', String(level + 1));

      const leftEl = document.createElement('div');
      leftEl.className = 'st-zone-left';
      const centerEl = document.createElement('div');
      centerEl.className = 'st-zone-center';
      const centerInnerEl = document.createElement('div');
      centerInnerEl.className = 'st-zone-center-inner';
      centerInnerEl.style.width = `${centerWidth}px`;
      centerEl.appendChild(centerInnerEl);
      const rightEl = document.createElement('div');
      rightEl.className = 'st-zone-right';

      // Every span, spacers included, is a columnheader with the aria-colindex of its first
      // column (counted left, centre, right like renderHeader), so assistive tech maps each
      // group to the columns it covers
      const fillSpans = (spans: HeaderGroupRowZones['left'], container: HTMLElement) => {
        for (const span of spans) {
          const cell = document.createElement('div');
          cell.className = 'st-header-group-cell';
          cell.setAttribute('role', 'columnheader');
          const firstColId = span.colIds[0];
          const flatIndex = firstColId === undefined ? undefined : flatIndexById.get(firstColId);
          if (flatIndex !== undefined) cell.setAttribute('aria-colindex', String(flatIndex + 1));
          cell.setAttribute('aria-colspan', String(span.colIds.length));
          if (!span.groupId) {
            cell.classList.add('st-header-group-empty');
          } else {
            const label = document.createElement('span');
            label.className = 'st-header-group-label';
            label.textContent = span.headerName;
            cell.appendChild(label);
          }
          if (span.headerClass) {
            const list = Array.isArray(span.headerClass)
              ? span.headerClass
              : span.headerClass.split(' ');
            for (const cls of list) {
              if (cls.trim()) cell.classList.add(cls.trim());
            }
          }
          cell.style.width = `${span.width}px`;
          container.appendChild(cell);
        }
      };

      fillSpans(rowZones.left, leftEl);
      fillSpans(rowZones.center, centerInnerEl);
      fillSpans(rowZones.right, rightEl);

      rowEl.append(leftEl, centerEl, rightEl);
      this.deps.headerGroupsRootEl.appendChild(rowEl);
    });
    this.deps.refreshCachedSyncCenterEls();
  }

  renderHeader(): void {
    const zones = this.deps.getColumnsByZone();
    const flatCols = this.deps.getDisplayedColumnsFlat();
    const sortModel = this.deps.getSortModel();
    const filterModel = this.deps.getFilterModel();

    this.deps.surfaceEl.setAttribute('aria-colcount', String(flatCols.length));

    // Each column keeps its header cell, as the body keeps its rows: a focused cell keeps focus
    // and the row keeps its tab stop. The controls in the cell are built again, which destroys
    // a focused button (a sort from the keyboard, app code changing the sort or filters), and
    // a cell that moves (a column moved or pinned) loses focus: focus goes to the same control
    // afterwards
    const active = document.activeElement;
    const focusedControl =
      active && this.deps.headerRootEl.contains(active) ? this.headerControlOf(active) : null;

    const cells = new Map<string, HeaderCellEntry<TData>>();
    let flatIdx = 0;
    const renderZone = (cols: ResolvedColDef<TData, unknown>[], container: HTMLElement) => {
      const colIds = new Set(cols.map((col) => col.colId));
      let at = container.firstElementChild;
      // The cells of columns no longer displayed in this zone go (here, so the cells after them
      // stay where they are, and after the last column)
      const dropStale = () => {
        while (at && !(at instanceof HTMLElement && colIds.has(at.dataset.stColId ?? ''))) {
          const next: Element | null = at.nextElementSibling;
          at.remove();
          at = next;
        }
      };
      for (const col of cols) {
        const entry = this.headerCells.get(col.colId) ?? this.createHeaderCell(col);
        entry.col = col;
        cells.set(col.colId, entry);
        this.fillHeaderCell(entry, flatIdx, sortModel, filterModel);
        dropStale();
        // Only a cell out of place moves: a move takes focus from it
        if (entry.cell === at) at = at.nextElementSibling;
        else container.insertBefore(entry.cell, at);
        flatIdx++;
      }
      while (at) {
        const next: Element | null = at.nextElementSibling;
        at.remove();
        at = next;
      }
    };

    renderZone(zones.left, this.deps.headerLeftEl);
    renderZone(zones.center, this.deps.headerCenterInnerEl);
    renderZone(zones.right, this.deps.headerRightEl);
    this.headerCells = cells;

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.deps.headerCenterInnerEl.style.width = `${centerWidth}px`;

    // The header row keeps one tab stop: on the same column, else (that column is gone) on
    // the first header cell
    const stop =
      (this.headerTabStopColId !== null ? this.headerCellFor(this.headerTabStopColId) : null) ??
      this.ctx.ownQuery<HTMLElement>(this.deps.headerRootEl, '.st-header-cell');
    if (stop) this.deps.setOwnTabStop(stop);

    if (focusedControl) this.restoreHeaderFocus(focusedControl.colId, focusedControl.role);
    this.reanchorHeaderPopover();
  }

  /** The column and role of a header control; 'cell' for the header cell or anything else in it. */
  headerControlOf(el: Element): { colId: string; role: HeaderControlRole } | null {
    const cell = el.closest<HTMLElement>('.st-header-cell');
    const colId = cell?.dataset.stColId;
    if (!cell || colId === undefined) return null;
    for (const [role, selector] of Object.entries(HEADER_CONTROL_SELECTORS)) {
      const control = el.closest(selector);
      if (control && cell.contains(control)) return { colId, role: role as HeaderControlRole };
    }
    return { colId, role: 'cell' };
  }

  /**
   * This grid's header cell for a column, if the column is displayed (never the header cell
   * of a grid nested in this one, which may have the same column ids).
   */
  headerCellFor(colId: string): HTMLElement | null {
    return this.ctx.ownQuery<HTMLElement>(
      this.deps.headerRootEl,
      `.st-header-cell[data-st-col-id="${escapeAttr(colId)}"]`,
    );
  }

  /**
   * Focuses a control (sort, filter or column menu button, ...) of a column's header cell,
   * for when the header was built again under the control that had focus (sort, filter
   * Apply/Clear, column menu items, app code). When that control is gone, focus goes where
   * arrow keys would put it: the header cell. The cell becomes the header row's tab stop and
   * keyboard navigation carries on from it.
   * Returns false when the column is no longer displayed.
   */
  restoreHeaderFocus(colId: string, role: HeaderControlRole): boolean {
    const cell = this.headerCellFor(colId);
    if (!cell) return false;
    const control =
      role === 'cell' ? null : cell.querySelector<HTMLElement>(HEADER_CONTROL_SELECTORS[role]);
    // A control the CSS hides (the funnel of a narrow header on a touch screen) cannot take focus
    const target = control && getComputedStyle(control).display !== 'none' ? control : cell;
    this.ctx.setNavPosition({ rowIndex: -1, colIndex: Number(cell.dataset.stColIndex) });
    this.deps.setOwnTabStop(cell);
    target.focus({ preventScroll: true });
    return true;
  }

  /**
   * After a header rebuild, a popover opened from a header button would lose its anchor (and
   * jump to the viewport's corner): it moves to the new button for the same column and role,
   * or closes when that column is gone.
   */
  private reanchorHeaderPopover(): void {
    const origin = this.deps.popoverHost.headerOrigin;
    const trigger = this.deps.popoverHost.activeTrigger;
    if (!origin || !trigger || trigger.isConnected || !this.deps.popoverHost.isOpen()) return;
    const next = this.headerCellFor(origin.colId)?.querySelector<HTMLElement>(
      HEADER_CONTROL_SELECTORS[origin.role],
    );
    if (!next) {
      this.deps.popoverHost.close();
      return;
    }
    this.deps.popoverHost.moveTo(next);
  }

  /**
   * A new header cell for a column, with what stays the same while the column is displayed;
   * fillHeaderCell gives it the rest.
   */
  private createHeaderCell(col: ResolvedColDef<TData, unknown>): HeaderCellEntry<TData> {
    const cell = document.createElement('div');
    cell.setAttribute('role', 'columnheader');
    cell.dataset.stColId = col.colId;
    cell.dataset.stRowIndex = '-1';
    cell.tabIndex = -1;
    const entry: HeaderCellEntry<TData> = { cell, col, movable: false };
    // Column reordering: a pointer drag from the header (see ColumnDragController)
    cell.addEventListener('pointerdown', (e) => {
      if (entry.movable) this.deps.columnDrag.startColumnDrag(entry.col.colId, e);
    });
    return entry;
  }

  /**
   * Fills a column's header cell for this render: the cell's own state is set from scratch and
   * its content (buttons, label, resize handle) is built again.
   */
  private fillHeaderCell(
    entry: HeaderCellEntry<TData>,
    flatIndex: number,
    sortModel: SortModelItem[],
    filterModel: FilterModel,
  ): void {
    const { cell, col } = entry;
    // What an earlier render of the column left on the kept cell (its tab stop stays)
    cell.className = 'st-header-cell';
    cell.removeAttribute('aria-label');
    cell.removeAttribute('aria-sort');
    cell.style.removeProperty('justify-content');
    cell.replaceChildren();
    entry.movable = false;

    cell.setAttribute('aria-colindex', String(flatIndex + 1));
    cell.dataset.stColIndex = String(flatIndex);
    setHeaderCellWidth(cell, col.width);

    if (col.align === 'right') cell.classList.add('st-header-align-right');
    if (col.align === 'center') cell.classList.add('st-header-align-center');
    if (col.headerClass) {
      const classes = Array.isArray(col.headerClass) ? col.headerClass : col.headerClass.split(' ');
      for (const cls of classes) {
        if (cls.trim()) cell.classList.add(cls.trim());
      }
    }

    // Selection header checkbox
    if (col.isSelectionColumn) {
      const selCfg = this.deps.getSelectionConfig();
      if (selCfg?.mode === 'multiple' && selCfg.headerCheckbox) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'st-checkbox';
        cb.setAttribute('aria-label', this.ctx.t('selectAllRows'));
        // Space or Enter on the header cell toggles it (see handleHeaderCellKeys)
        cb.tabIndex = -1;
        const state = this.deps.getHeaderCheckboxState();
        cb.checked = state === 'checked';
        cb.indeterminate = state === 'indeterminate';
        cb.addEventListener('change', () => this.deps.onToggleHeaderCheckbox());
        cell.style.justifyContent = 'center';
        cell.appendChild(cb);
      }
      return;
    }

    // Utility columns show no header text; screen readers (and axe) need some in the cell
    if (col.isRowNumberColumn || col.isDetailColumn) {
      if (col.isRowNumberColumn) cell.classList.add('st-header-row-number');
      const key = col.isRowNumberColumn ? 'rowNumberHeader' : 'detailColumnHeader';
      cell.appendChild(srOnlyText(this.ctx.t(key)));
      return;
    }

    // The header's name is the column name alone: without this it is built from all of its
    // content, filter and menu button labels included ("Name Filter Name Column actions…"),
    // which screen readers read on every move into the column. The buttons keep their labels.
    // A header left empty is still named (from the field or id), except a row-drag grip's
    const accessibleName = columnAccessibleName(col);
    if (col.headerName || !col.noHeaderMenu) cell.setAttribute('aria-label', accessibleName);

    // Set aria-sort ONLY when sorted (never aria-sort="none")
    const sortIndex = sortModel.findIndex((s) => s.colId === col.colId);
    const sortEntry = sortIndex >= 0 ? sortModel[sortIndex] : undefined;
    if (sortEntry) {
      cell.setAttribute('aria-sort', sortEntry.sort === 'asc' ? 'ascending' : 'descending');
    }

    const content = document.createElement('div');
    content.className = 'st-header-content';

    if (this.deps.getTreeExpandAllControl()?.header && col.colId === this.deps.getTreeColumnId()) {
      cell.classList.add('st-header-has-expand-all');
      const expandAllBtn = this.deps.createExpandAllButton();
      content.appendChild(expandAllBtn);
    }

    if (col.sortable) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-header-sort-btn';
      // Header buttons are not tab stops: the header cell is (one roving stop for the row).
      // Enter on the cell sorts, Alt+ArrowDown opens the column menu (handleHeaderCellKeys)
      btn.tabIndex = -1;

      const label = document.createElement('span');
      label.className = 'st-header-label';
      label.textContent = col.headerName;

      const sortIcon = document.createElement('span');
      sortIcon.className = 'st-sort-indicator';
      sortIcon.setAttribute('aria-hidden', 'true');

      btn.append(label, sortIcon);

      if (sortEntry && sortModel.length > 1) {
        const badge = document.createElement('span');
        badge.className = 'st-sort-order';
        badge.setAttribute('aria-hidden', 'true');
        badge.textContent = String(sortIndex + 1);
        btn.appendChild(badge);
      }

      btn.addEventListener('click', (e) => {
        this.deps.onToggleSort(col.colId, e.shiftKey);
      });

      content.appendChild(btn);
    } else {
      const label = document.createElement('span');
      label.className = 'st-header-label st-header-static';
      label.textContent = col.headerName;
      content.appendChild(label);
    }

    cell.appendChild(content);

    // Filter + Column Menu buttons
    const actions = document.createElement('div');
    actions.className = 'st-header-actions';

    // The filter popover module's button
    const filterButton = this.deps.filterButton;
    if (filterButton && resolveColumnFilterType(col)) {
      actions.appendChild(
        filterButton.createButton(col, accessibleName, Boolean(filterModel[col.colId])),
      );
    }

    // The column menu module's button. A row-drag grip column has nothing to name in a
    // column menu
    const columnMenu = this.deps.columnMenu;
    if (columnMenu && !col.noHeaderMenu) {
      actions.appendChild(columnMenu.createButton(col, accessibleName));
    }

    cell.appendChild(actions);

    // Column reordering: a pointer drag from the header (the cell's pointerdown, see
    // createHeaderCell)
    if (col.movable) {
      cell.classList.add('st-header-movable');
      entry.movable = true;
      // The header renders again during a drag (auto-scroll, data): keep the source marked
      if (this.deps.columnDrag.draggingColId === col.colId) cell.classList.add('st-dragging');
    }

    // Column Resize Handle
    if (col.resizable) {
      const handle = document.createElement('div');
      handle.className = 'st-resize-handle';
      handle.setAttribute('aria-hidden', 'true');
      handle.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        this.deps.onAutoSizeColumn(col.colId);
      });
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startWidth = col.width;
        let lastX = startX;
        let frame: number | null = null;
        // A click on the handle (or a click that jitters a pixel) is not a resize: until the
        // pointer has moved a few pixels nothing is sent, so a flex column keeps flexing
        let resizing = false;
        const hasMoved = () => {
          if (!resizing && Math.abs(lastX - startX) >= RESIZE_DRAG_THRESHOLD_PX) resizing = true;
          return resizing;
        };
        handle.classList.add('st-resizing');
        // Capture keeps move/up events coming even if the pointer leaves the window
        try {
          handle.setPointerCapture?.(e.pointerId);
        } catch {
          // Not supported for this pointer (e.g. synthetic events)
        }

        const onMove = (moveEvent: PointerEvent) => {
          lastX = moveEvent.clientX;
          if (!hasMoved()) return;
          // At most one layout update per frame, however fast the pointer moves
          if (frame !== null) return;
          frame = requestAnimationFrame(() => {
            frame = null;
            this.deps.onResizeColumn(col.colId, startWidth + (lastX - startX), false);
          });
        };
        /** Ends the gesture without a callback; destroy() calls it for a resize in progress. */
        const cancelGesture = () => {
          untrackGesture();
          handle.classList.remove('st-resizing');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finish);
          window.removeEventListener('pointercancel', finish);
          handle.removeEventListener('lostpointercapture', finish);
          if (frame !== null) {
            cancelAnimationFrame(frame);
            frame = null;
          }
        };
        const finish = (endEvent: PointerEvent) => {
          cancelGesture();
          if (this.ctx.isDestroyed()) return;
          if (endEvent.type === 'pointerup') lastX = endEvent.clientX;
          // Once live updates went out the gesture always finishes, even back at the start
          if (!hasMoved()) return;
          this.deps.onResizeColumn(col.colId, startWidth + (lastX - startX), true);
        };

        const signal = this.ctx.signal;
        window.addEventListener('pointermove', onMove, { signal });
        window.addEventListener('pointerup', finish, { signal });
        window.addEventListener('pointercancel', finish, { signal });
        handle.addEventListener('lostpointercapture', finish, { signal });
        const untrackGesture = this.ctx.trackGesture(cancelGesture);
      });
      cell.appendChild(handle);
    }
  }

  updateHeaderCheckboxState(): void {
    const cb = this.deps.headerRootEl.querySelector<HTMLInputElement>('.st-checkbox');
    if (!cb) return;
    const state = this.deps.getHeaderCheckboxState();
    cb.checked = state === 'checked';
    cb.indeterminate = state === 'indeterminate';
  }

  /**
   * Keys on a header cell, the header row's tab stop (its buttons are not tab stops): Enter
   * or Space sorts the column (with Shift: adds it to the sort), as the sort button did when
   * it had focus; Space or Enter on the selection column toggles select-all; Alt+ArrowDown
   * opens the column menu, which has the sort, filter and other column actions;
   * Alt+ArrowLeft/Right narrows or widens the column (see resizeColumnByKey). Space never
   * scrolls the page from a header cell. Enter and Space on a focused button or checkbox
   * (after a click put focus there) are left to it. Returns true if handled.
   */
  handleHeaderCellKeys(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('.st-header-cell');
    if (!target || !cell || !this.deps.headerRootEl.contains(cell)) return false;
    const colId = cell.dataset.stColId;
    if (colId === undefined) return false;

    if (
      event.key === 'ArrowDown' &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey
    ) {
      // Never a move into the body, also on a column without a menu
      event.preventDefault();
      const menuBtn = cell.querySelector<HTMLElement>(HEADER_CONTROL_SELECTORS.menu);
      const col = this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
      const columnMenu = this.deps.columnMenu;
      if (menuBtn && col && columnMenu) {
        // Anchored to the menu button; focus comes back to where the keys were pressed
        columnMenu.openColumnMenu(menuBtn, col, target === cell ? 'cell' : undefined);
      }
      return true;
    }

    if (
      (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      target === cell
    ) {
      // Never a move to the next cell nor the browser's Back, also on a fixed-width column
      event.preventDefault();
      this.resizeColumnByKey(colId, event.key === 'ArrowRight' ? 1 : -1, event.shiftKey);
      return true;
    }

    if (target !== cell || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key !== 'Enter' && event.key !== ' ') return false;
    if (cell.querySelector(HEADER_CONTROL_SELECTORS.checkbox)) {
      if (event.shiftKey) return false;
      event.preventDefault();
      this.deps.onToggleHeaderCheckbox();
      return true;
    }
    if (cell.querySelector(HEADER_CONTROL_SELECTORS.sort)) {
      event.preventDefault();
      // The header renders again; this cell keeps focus (renderHeader)
      this.deps.onToggleSort(colId, event.shiftKey);
      return true;
    }
    if (event.key === ' ') {
      // Nothing to do on this column; the page stays where it is
      event.preventDefault();
      return true;
    }
    return false;
  }

  /**
   * Alt+ArrowLeft/Right on a header cell, the keyboard alternative to dragging the resize
   * handle: makes a resizable column `KEYBOARD_RESIZE_STEP_PX` narrower or wider (the large
   * step with Shift), within its minWidth and maxWidth, and tells screen readers the width.
   */
  private resizeColumnByKey(colId: string, direction: 1 | -1, large: boolean): void {
    const find = () => this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    const col = find();
    if (!col?.resizable) return;
    const step = large ? KEYBOARD_RESIZE_LARGE_STEP_PX : KEYBOARD_RESIZE_STEP_PX;
    const width = Math.min(col.maxWidth, Math.max(col.minWidth, col.width + direction * step));
    if (width !== col.width) this.deps.onResizeColumn(colId, width, true);
    // Also at a limit, so the key is never silent
    this.ctx.announce(
      this.ctx.t('columnResizedTo', { column: col.headerName, width: find()?.width ?? width }),
    );
  }

  /**
   * The width (px) a column needs to show its widest rendered cell in full, header included,
   * or 0 when nothing could be measured (no layout). Each cell is measured at its intrinsic
   * width: it is given `width: max-content` for the measurement, so the result does not depend
   * on the column's current width. It can be smaller than that width, and measuring again gives
   * the same result. Header cells add their filter and menu buttons once. Hidden, the buttons
   * float over the label; shown (hover, focus, an active filter, touch), they join the header's
   * flex row. The measure takes them out of flow in every state and adds their width without the
   * fade padding only the hidden state has, plus the inset, so the result does not depend on
   * where the pointer is or whether a filter is active. A narrow header measures with its
   * filter button shown, as at any width it may get: on a touch screen the button folds away
   * below HEADER_NARROW_PX, and a width that only fits without it would bring it back.
   */
  measureColumnContentWidth(colId: string): number {
    if (this.deps.isColumnOutsideWindow(colId)) {
      return this.deps.withAllColumnsRendered(() => this.measureColumnContentWidth(colId));
    }
    const cells: HTMLElement[] = [];
    for (const cell of this.deps.ownedCells()) {
      if (cell.dataset.stColId !== colId) continue;
      // A spanning cell's text has the room of several columns; covered cells show nothing
      if (cell.classList.contains('st-cell-spanning')) continue;
      if (cell.classList.contains('st-cell-span-covered')) continue;
      // An open editor has its own size, not the value's
      if (cell.classList.contains('st-cell-editing')) continue;
      cells.push(cell);
    }
    // Write all, read all, restore all: one layout for the whole column
    const sizing = {
      width: 'max-content',
      'min-width': '0',
      'max-width': 'none',
      'flex-grow': '0',
      'flex-shrink': '0',
      'flex-basis': 'auto',
    };
    const props = Object.keys(sizing) as (keyof typeof sizing)[];
    const saved = cells.map((cell) => ({
      cell,
      inline: props.map((prop) => ({
        prop,
        value: cell.style.getPropertyValue(prop),
        priority: cell.style.getPropertyPriority(prop),
      })),
      // Header buttons are taken out of flow for the measure, whatever state the CSS gives them
      actions: cell.querySelector<HTMLElement>(':scope > .st-header-actions'),
      narrow: cell.classList.contains('st-header-narrow'),
    }));
    const savedActions = saved.flatMap(({ actions }) =>
      actions
        ? [
            {
              actions,
              value: actions.style.getPropertyValue('position'),
              priority: actions.style.getPropertyPriority('position'),
            },
          ]
        : [],
    );
    let max = 0;
    try {
      for (const { cell, actions, narrow } of saved) {
        for (const prop of props) cell.style.setProperty(prop, sizing[prop], 'important');
        actions?.style.setProperty('position', 'absolute', 'important');
        if (narrow) cell.classList.remove('st-header-narrow');
      }
      for (const { cell, actions } of saved) {
        let width = cell.getBoundingClientRect().width;
        if (width <= 0) continue;
        if (actions) {
          // Only the hidden state pads the buttons' start, for its fade over the label
          const fade = Number.parseFloat(getComputedStyle(actions).paddingInlineStart) || 0;
          const actionsWidth = actions.getBoundingClientRect().width - fade;
          if (actionsWidth > 0) width += actionsWidth + HEADER_ACTIONS_INSET_PX;
        }
        // A pixel to spare against rounding, so the text does not get an ellipsis
        const needed = Math.ceil(width) + 1;
        if (needed > max) max = needed;
      }
    } finally {
      for (const { cell, inline, narrow } of saved) {
        if (narrow) cell.classList.add('st-header-narrow');
        for (const { prop, value, priority } of inline) {
          if (value) cell.style.setProperty(prop, value, priority);
          else cell.style.removeProperty(prop);
        }
      }
      for (const { actions, value, priority } of savedActions) {
        if (value) actions.style.setProperty('position', value, priority);
        else actions.style.removeProperty('position');
      }
    }
    return max;
  }
}
