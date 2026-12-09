import type { MountedComponentHandle, ResolvedColDef, RowNode } from '../api/types.js';
import type { ColumnZones } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { type BodyCells, dependsOnRowData } from './body-cells.js';
import type { BodyLoadingStates } from './body-loading.js';
import type { CellEditorController, SuspendedEdit } from './cell-editor.js';
import type { ColumnWindowController } from './column-window.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { escapeAttr, isInControl, isInLink } from './dom-utils.js';
import type { FindView } from './find-view.js';
import type { KeyboardController } from './keyboard-controller.js';
import type { MasterDetailView } from './master-detail-view.js';
import {
  ALL_ROWS_CHANGED,
  type CellChangePatch,
  type CellFlashDirection,
  type RenderBodyMode,
  type RowDecorator,
  type RowLayoutHook,
} from './render-types.js';
import type { RendererContext } from './renderer-context.js';
import type { RowAnimator } from './row-animator.js';
import type { RowHeights } from './row-heights.js';
import type { TreeRowDecorator } from './tree-rows.js';
import type { Viewport } from './viewport.js';

/** Whether a change map marks the data of this row as changed. */
function isRowChanged(cellChanges: Map<string, CellChangePatch>, rowId: string): boolean {
  return cellChanges.has(ALL_ROWS_CHANGED) || cellChanges.has(`${rowId}\u0001`);
}

/** A rendered body row: its zone elements, cells, detail panel and spacers. */
export interface PooledRowEntry<TData> {
  rowId: string;
  node: RowNode<TData>;
  rowIdx: number;
  leftEl: HTMLDivElement | null;
  centerEl: HTMLDivElement | null;
  rightEl: HTMLDivElement | null;
  linkedRows: HTMLElement[];
  cellElsByColId: Map<string, HTMLDivElement>;
  cellHandleKeys: string[];
  expanded: boolean;
  detailEl: HTMLDivElement | null;
  detailHandle: MountedComponentHandle | null;
  leftSpacerEl: HTMLDivElement | null;
  centerSpacerEl: HTMLDivElement | null;
  rightSpacerEl: HTMLDivElement | null;
  /** Center column range whose cells this row renders (see `ColumnWindow`). */
  centerColStart: number;
  centerColEnd: number;
  /** Whether a cell of the row spans columns (`colSpan`), so spans must be undone. */
  hasSpans?: boolean;
  /** Classes from `getRowClass` / `rowClassRules` currently on the row's elements. */
  userRowClasses: string[];
  /** Whether the row's auto height must be measured again (new, or a cell changed). */
  heightDirty: boolean;
}
/**
 * What the body rows need from the grid. DomRenderer creates and places the elements in its
 * shell; the views built after the body view are reached through functions, read while the
 * body renders.
 */
export interface BodyViewDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getDisplayedRows'
    | 'getDisplayedColumnsFlat'
    | 'getColumnsByZone'
    | 'getTotalRowCount'
    | 'getLoading'
    | 'getErrorMessage'
    | 'getPaginationState'
    | 'isLoadingSkeleton'
    | 'hasAutoHeightColumns'
    | 'hasRowHeightCallback'
    | 'getRowClasses'
    | 'getSelectionConfig'
    | 'getRowHref'
    | 'onRowClick'
    | 'onOpenRowInNewTab'
    | 'beforeRender'
  > {
  bodyViewportEl: HTMLDivElement;
  bodyLeftEl: HTMLDivElement;
  /** The center zone's horizontal scroller. */
  bodyCenterEl: HTMLDivElement;
  bodyCenterInnerEl: HTMLDivElement;
  bodyRightEl: HTMLDivElement;
  /** The message over an empty body (`.st-overlay`). */
  overlayEl: HTMLDivElement;
  /** The progress bar at the top of the grid (`.st-loading-bar`). */
  loadingBarEl: HTMLDivElement;
  /** Vertical scrolling and the virtual row window. */
  viewport(): Pick<
    Viewport<TData>,
    | 'pendingScrollTop'
    | 'renderedRange'
    | 'getBodyScrollTop'
    | 'getBodyViewportHeight'
    | 'setBodyScrollTop'
    | 'computeVirtualWindow'
    | 'setStretch'
    | 'setRenderedRange'
    | 'resetWindow'
    | 'scheduleVisibleEndCheck'
    | 'isPageScroll'
    | 'scrollPageBy'
    | 'renderBodyAt'
  >;
  /** Column virtualization of the center zone. */
  columnWindow(): Pick<
    ColumnWindowController<TData, PooledRowEntry<TData>>,
    'window' | 'setWindowFor' | 'syncCenterCells'
  >;
  /** The row height, measured auto heights and the height index. */
  heights(): Pick<
    RowHeights<TData>,
    | 'rowHeightPx'
    | 'index'
    | 'resolveForRender'
    | 'resolveRowHeightPx'
    | 'rebuildHeightIndex'
    | 'clearIndex'
    | 'applyRowHeight'
    | 'syncAutoRowHeightsAndDetails'
  >;
  /** Building and patching the cells of a row. */
  cells(): Pick<
    BodyCells<TData>,
    | 'mountedHandleMap'
    | 'createBodyCell'
    | 'patchSingleCellElement'
    | 'trackMountedHandle'
    | 'syncRowNumberCell'
    | 'applyRowSpans'
    | 'destroyMountedComponents'
    | 'nextAriaCellId'
  >;
  /** The skeleton rows and the overlays of an empty body. */
  loading(): Pick<
    BodyLoadingStates<TData>,
    'removeSkeletonRows' | 'showError' | 'showSkeleton' | 'showLoadingText' | 'showNoRows'
  >;
  /** `masterDetail`: the detail panels under expanded master rows. */
  detail(): Pick<
    MasterDetailView<TData>,
    'shouldBeExpanded' | 'beginRender' | 'trackRendered' | 'syncReusedRow' | 'teardown' | 'mount'
  >;
  /**
   * The modules' row decorators, which bring reused rows up to date (`ColDef.rowDrag`'s
   * grips, blocked while sorted or filtered). See RendererFeature.rowDecorator.
   */
  rowDecorators: readonly Pick<RowDecorator<TData>, 'syncReusedRows'>[];
  /** `animateRows`: slides moved rows to their new place after a render. */
  animator(): Pick<RowAnimator, 'captureRowPositions' | 'animateRowMoves'>;
  /** The edit in progress, suspended while its row is not rendered. */
  editor(): Pick<
    CellEditorController<TData>,
    'current' | 'isEditing' | 'suspend' | 'resumeSuspendedEdit'
  >;
  /** `cardLayout` / `layout`: the gallery's scroll anchor. */
  card(): Pick<RowLayoutHook<TData>, 'takeAnchorScrollTop'>;
  /** Tree rows: their classes, aria and toggle state. */
  treeRows(): Pick<TreeRowDecorator<TData>, 'syncRowState' | 'syncRowAriaAndClasses'>;
  /** The body's tab stop and the active-cell mark. */
  keyboard(): Pick<
    KeyboardController<TData>,
    'setOwnTabStop' | 'hasBodyTabStop' | 'ownCellAt' | 'syncActiveCell'
  >;
  /** `find`: the match highlights, drawn again after a render. */
  findView(): Pick<FindView<TData>, 'state' | 'syncFindHighlights'> | null;
  /** Draws the selected cell block on the rendered body cells. */
  syncCellRange(): void;
  /** Writes the grid's aria-rowcount. */
  updateAriaRowCount(): void;
  /** Rows above the pinned top rows: header group rows, the header row, floating filters. */
  headerAriaRowCount(): number;
  /** Number of pinned top rows (they come before the body rows in aria-rowindex). */
  pinnedTopRowCount(): number;
  renderPinnedRows(): void;
}

/**
 * The body rows: the pool of rendered rows and its reconciliation on every render, the data
 * patches that render changed cells in place, row classes, and the rows' selection visuals.
 * DomRenderer decides when the body renders; this renders it.
 */
export class BodyView<TData> {
  /**
   * The rendered body rows, by row id. The other views read it (and BodyCells clears it with
   * the cells' components); only the body view adds and evicts rows.
   */
  readonly rowPool = new Map<string, PooledRowEntry<TData>>();
  private linkedBodyRows: HTMLElement[][] = [];
  private renderedRowIds: string[] = [];
  private renderedZoneColSig = '';

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: BodyViewDeps<TData>,
  ) {}

  /** Ids of the rendered rows, in display order. */
  get renderedIds(): readonly string[] {
    return this.renderedRowIds;
  }

  /** The next render rebuilds every row: the layout switched (table, cards, gallery). */
  forgetColumnSignature(): void {
    this.renderedZoneColSig = '';
  }

  private get viewport() {
    return this.deps.viewport();
  }

  private get columnWindow() {
    return this.deps.columnWindow();
  }

  private get rowHeights() {
    return this.deps.heights();
  }

  private get bodyCells() {
    return this.deps.cells();
  }

  private get bodyLoading() {
    return this.deps.loading();
  }

  private get masterDetail() {
    return this.deps.detail();
  }

  private get rowAnimator() {
    return this.deps.animator();
  }

  private get cellEditor() {
    return this.deps.editor();
  }

  private get card() {
    return this.deps.card();
  }

  private get treeRows() {
    return this.deps.treeRows();
  }

  private get keyboard() {
    return this.deps.keyboard();
  }

  private get findView() {
    return this.deps.findView();
  }

  /**
   * aria-selected marks a row as selectable, so it is only written with a row selection
   * mode; without one, screen readers would announce "not selected" on every row.
   */
  private syncRowAriaSelected(rowEl: HTMLElement, selected: boolean): void {
    if (this.deps.getSelectionConfig()) {
      rowEl.setAttribute('aria-selected', selected ? 'true' : 'false');
    } else {
      rowEl.removeAttribute('aria-selected');
    }
  }

  /**
   * The cells of one rendered row to patch: cells listed in `cellChanges`, plus, when the row
   * has a row-level entry (its data changed), the cells that can read other fields of the row.
   * Looks up keys per rendered row, so the cost does not grow with the number of changed rows.
   * With `ALL_ROWS_CHANGED` every data cell of the row is patched.
   */
  private collectRowPatches(
    rowId: string,
    cols: Iterable<ResolvedColDef<TData, unknown>>,
    cellChanges: Map<string, CellChangePatch>,
  ): Array<{ col: ResolvedColDef<TData, unknown>; patch: CellChangePatch }> | undefined {
    const allChanged = cellChanges.has(ALL_ROWS_CHANGED);
    const rowChanged = allChanged || cellChanges.has(`${rowId}\u0001`);
    let out: Array<{ col: ResolvedColDef<TData, unknown>; patch: CellChangePatch }> | undefined;
    for (const col of cols) {
      const refresh = allChanged ? !isUtilityColumn(col) : rowChanged && dependsOnRowData(col);
      const patch = cellChanges.get(`${rowId}\u0001${col.colId}`) ?? (refresh ? {} : undefined);
      if (!patch) continue;
      out ??= [];
      out.push({ col, patch });
    }
    return out;
  }

  /**
   * Patches the cells of a pooled row that `cellChanges` touches among `cols` (see
   * `collectRowPatches`). Only rendered cells are patched: a column without a cell in the row
   * (outside the column window) renders fresh when it scrolls in. Returns whether any of
   * `cols` had a patch, rendered or not.
   */
  private patchPooledRow(
    entry: PooledRowEntry<TData>,
    cols: Iterable<ResolvedColDef<TData, unknown>>,
    cellChanges: Map<string, CellChangePatch>,
  ): boolean {
    const patches = this.collectRowPatches(entry.rowId, cols, cellChanges);
    if (!patches) return false;
    for (const { col, patch } of patches) {
      const cellEl = entry.cellElsByColId.get(col.colId);
      if (cellEl) this.patchPooledCell(entry, col, cellEl, patch.flash);
    }
    return true;
  }

  /**
   * Renders one cell of a pooled row again from the row's current data, unless it is the
   * cell being edited. A framework component mounted for it is registered with the row, so
   * evicting the row destroys it. Returns whether the cell was patched.
   */
  private patchPooledCell(
    entry: PooledRowEntry<TData>,
    col: ResolvedColDef<TData, unknown>,
    cellEl: HTMLDivElement,
    flash?: CellFlashDirection,
  ): boolean {
    // Do not clobber a cell actively being edited by the user
    if (this.cellEditor.isEditing(entry.rowId, col.colId)) {
      return false;
    }
    const handleKey = `${entry.rowId}\u0001${col.colId}`;
    this.bodyCells.patchSingleCellElement(cellEl, entry.node, col, handleKey, flash);
    entry.heightDirty = true;
    this.bodyCells.trackMountedHandle(entry, handleKey);
    return true;
  }

  getZoneColumnSignature(): string {
    const zones = this.deps.getColumnsByZone();
    const ids = (cols: ResolvedColDef<TData, unknown>[]) => cols.map((c) => c.colId).join(',');
    return `${ids(zones.left)}|${ids(zones.center)}|${ids(zones.right)}`;
  }

  tryPatchBodyInPlace(cellChanges: Map<string, CellChangePatch>): boolean {
    if (this.deps.getLoading() || this.deps.getErrorMessage() || !this.deps.overlayEl.hidden) {
      return false;
    }
    const rows = this.deps.getDisplayedRows();
    if (rows.length === 0) return false;

    const nextColSig = this.getZoneColumnSignature();
    if (nextColSig !== this.renderedZoneColSig) return false;

    if (this.deps.hasRowHeightCallback()) {
      // New data can mean new `getRowHeight`s: rows outside the window that changed height
      // change the padding around it, which only renderBody sets
      const firstOffset = () =>
        this.rowHeights.index.getRowOffset(this.viewport.renderedRange.start);
      const before = [this.rowHeights.index.getTotalHeight(), firstOffset()];
      this.rowHeights.rebuildHeightIndex(rows);
      if (this.rowHeights.index.getTotalHeight() !== before[0] || firstOffset() !== before[1]) {
        return false;
      }
    }

    const win = this.viewport.computeVirtualWindow(rows, this.viewport.getBodyScrollTop(), true);
    const visibleSlice = win.virtualized ? rows.slice(win.start, win.end) : rows;
    if (visibleSlice.length !== this.renderedRowIds.length) return false;
    for (let i = 0; i < visibleSlice.length; i++) {
      if (visibleSlice[i]!.id !== this.renderedRowIds[i]) return false;
    }
    const entries: PooledRowEntry<TData>[] = [];
    for (const node of visibleSlice) {
      // renderBody pools every row it renders: a row without an entry is left to it
      const entry = this.rowPool.get(node.id);
      if (!entry) return false;
      // A changed row with an open detail panel needs that panel rendered again: leave it to
      // renderBody, which reconciles detail panels
      if (entry.expanded && isRowChanged(cellChanges, node.id)) return false;
      entries.push(entry);
    }

    entries.forEach((entry, idx) => {
      const node = visibleSlice[idx]!;
      // Keep pooled node references & row selection visuals in sync
      entry.node = node;
      entry.rowIdx = win.start + idx;
      this.bodyCells.syncRowNumberCell(entry);
      this.bodyCells.applyRowSpans(entry);
      // New data can mean new row classes, also from fields that have no column
      this.syncUserRowClasses(entry);
      for (const rowEl of entry.linkedRows) {
        if (this.rowHeights.applyRowHeight(rowEl, node)) entry.heightDirty = true;
        rowEl.classList.toggle('st-row-selected', node.selected);
        if (rowEl.getAttribute('role') === 'row') {
          this.syncRowAriaSelected(rowEl, node.selected);
        }
        const cb = rowEl.querySelector<HTMLInputElement>('.st-checkbox');
        if (cb && cb.checked !== node.selected) {
          cb.checked = node.selected;
        }
      }
    });

    if (cellChanges.size === 0) {
      return true;
    }

    const colById = new Map<string, ResolvedColDef<TData, unknown>>();
    for (const col of this.deps.getDisplayedColumnsFlat()) colById.set(col.colId, col);
    for (const entry of entries) {
      // Only the row's rendered cells: with the column window on, most columns of a wide grid
      // have none
      const renderedCols: ResolvedColDef<TData, unknown>[] = [];
      for (const colId of entry.cellElsByColId.keys()) {
        const col = colById.get(colId);
        if (col) renderedCols.push(col);
      }
      this.patchPooledRow(entry, renderedCols, cellChanges);
    }

    return true;
  }

  /**
   * `api.refreshCells`: renders the rendered body cells of these rows and columns (all when
   * left out) again in place from their rows' current data. Cell components with an
   * `update` keep their state; the cell being edited is left alone. A full refresh renders
   * the pinned rows again too. Rows outside the window render fresh when scrolled to.
   */
  refreshCells(rowIds?: ReadonlySet<string>, colIds?: ReadonlySet<string>): void {
    // A theme may have changed the row height token since the last render: lay the rows out
    // again first (keeping their elements)
    if (
      !rowIds &&
      !colIds &&
      this.rowHeights.resolveRowHeightPx() !== this.rowHeights.rowHeightPx
    ) {
      this.renderBody(undefined, 'data');
    }
    const colById = new Map<string, ResolvedColDef<TData, unknown>>();
    for (const col of this.deps.getDisplayedColumnsFlat()) colById.set(col.colId, col);
    let patched = false;
    for (const entry of this.rowPool.values()) {
      if (rowIds && !rowIds.has(entry.rowId)) continue;
      if (!colIds) this.syncUserRowClasses(entry);
      for (const [colId, cellEl] of entry.cellElsByColId) {
        if (colIds && !colIds.has(colId)) continue;
        const col = colById.get(colId);
        if (!col || isUtilityColumn(col)) continue;
        if (this.patchPooledCell(entry, col, cellEl)) patched = true;
      }
    }
    if (!rowIds && !colIds) this.deps.renderPinnedRows();
    if (patched) this.rowHeights.syncAutoRowHeightsAndDetails();
  }

  /**
   * Updates the rows' selection visuals strictly in-place without rebuilding DOM nodes (see
   * DomRenderer.updateSelectionVisuals, which updates the header checkbox first).
   */
  updateSelectionVisuals(): void {
    const rows = this.deps.getDisplayedRows();
    // Only the rendered rows (the pool holds this grid's rows, not those of a grid nested in
    // a detail panel), each read from its displayed node: no lookup of every displayed row
    let byId: Map<string, boolean> | null = null;
    for (const entry of this.rowPool.values()) {
      const node = rows[entry.rowIdx];
      let selected: boolean;
      if (node && node.id === entry.rowId) {
        selected = node.selected;
      } else {
        if (!byId) {
          byId = new Map<string, boolean>();
          for (const row of rows) byId.set(row.id, row.selected);
        }
        selected = byId.get(entry.rowId) ?? false;
      }
      for (const rowEl of entry.linkedRows) {
        rowEl.classList.toggle('st-row-selected', selected);
        if (rowEl.getAttribute('role') === 'row') {
          this.syncRowAriaSelected(rowEl, selected);
        }
        const cb = rowEl.querySelector<HTMLInputElement>('.st-checkbox');
        if (cb && cb.checked !== selected) {
          cb.checked = selected;
        }
      }
    }
  }

  renderBody(cellChanges?: Map<string, CellChangePatch>, mode: RenderBodyMode = 'full'): void {
    this.deps.beforeRender();
    const suspended = this.renderBodyContent(cellChanges, mode);
    if (suspended) this.cellEditor.resumeSuspendedEdit(suspended);
  }

  findBodyCell(rowId: string, colId: string): HTMLDivElement | null {
    // A pooled row holds all its rendered cells: a column it has none for is not rendered
    // (outside the column window), so searching the DOM would only miss
    const entry = this.rowPool.get(rowId);
    if (entry) return entry.cellElsByColId.get(colId) ?? null;
    return this.ctx.ownQuery<HTMLDivElement>(
      this.deps.bodyViewportEl,
      `.st-row[data-st-row-id="${escapeAttr(rowId)}"] .st-cell[data-st-col-id="${escapeAttr(colId)}"]`,
    );
  }

  private evictPooledRow(entry: PooledRowEntry<TData>): void {
    for (const key of entry.cellHandleKeys) {
      const handle = this.bodyCells.mountedHandleMap.get(key);
      if (handle) {
        this.ctx.safeDestroy(handle, 'cell', key);
        this.bodyCells.mountedHandleMap.delete(key);
      }
    }
    this.masterDetail.teardown(entry, false);
    entry.leftEl?.remove();
    entry.centerEl?.remove();
    entry.rightEl?.remove();
    this.rowPool.delete(entry.rowId);
  }

  reconcileZoneChildren(container: HTMLElement, desired: HTMLElement[]): void {
    let cursor: ChildNode | null = container.firstChild;
    for (const el of desired) {
      if (el === cursor) {
        cursor = cursor.nextSibling;
      } else {
        container.insertBefore(el, cursor);
      }
    }
    while (cursor) {
      const next = cursor.nextSibling;
      container.removeChild(cursor);
      cursor = next;
    }
  }

  setZoneVirtualPadding(padTop: number, padBottom: number): void {
    const topStr = padTop > 0 ? `${padTop}px` : '';
    const bottomStr = padBottom > 0 ? `${padBottom}px` : '';
    if (this.deps.bodyLeftEl.style.paddingTop !== topStr)
      this.deps.bodyLeftEl.style.paddingTop = topStr;
    if (this.deps.bodyLeftEl.style.paddingBottom !== bottomStr) {
      this.deps.bodyLeftEl.style.paddingBottom = bottomStr;
    }
    if (this.deps.bodyCenterInnerEl.style.paddingTop !== topStr) {
      this.deps.bodyCenterInnerEl.style.paddingTop = topStr;
    }
    if (this.deps.bodyCenterInnerEl.style.paddingBottom !== bottomStr) {
      this.deps.bodyCenterInnerEl.style.paddingBottom = bottomStr;
    }
    if (this.deps.bodyRightEl.style.paddingTop !== topStr)
      this.deps.bodyRightEl.style.paddingTop = topStr;
    if (this.deps.bodyRightEl.style.paddingBottom !== bottomStr) {
      this.deps.bodyRightEl.style.paddingBottom = bottomStr;
    }
  }

  private renderBodyContent(
    cellChanges?: Map<string, CellChangePatch>,
    mode: RenderBodyMode = 'full',
  ): SuspendedEdit | null {
    this.bodyLoading.removeSkeletonRows();
    const flipFrom = this.rowAnimator.captureRowPositions(mode);
    // Capture scroll & focused body element before re-rendering so live updates stay seamless
    let prevScrollTop = this.viewport.pendingScrollTop ?? this.viewport.getBodyScrollTop();
    // Gallery cards per line changed: the line of the card that was first in view
    const galleryAnchorTop = this.card.takeAnchorScrollTop(this.rowHeights.rowHeightPx);
    if (galleryAnchorTop !== null) prevScrollTop = galleryAnchorTop;
    const prevScrollLeft = this.deps.bodyCenterEl.scrollLeft;
    let focusedCellKey: { rowId: string; colId: string; isCheckbox: boolean } | null = null;
    const activeEl = document.activeElement;
    if (
      activeEl instanceof HTMLElement &&
      this.deps.bodyViewportEl.contains(activeEl) &&
      this.ctx.ownsCell(activeEl)
    ) {
      const cellEl = activeEl.closest<HTMLElement>('[data-st-col-id]');
      const rowEl = activeEl.closest<HTMLElement>('[data-st-row-id]');
      if (cellEl?.dataset.stColId && rowEl?.dataset.stRowId) {
        focusedCellKey = {
          rowId: rowEl.dataset.stRowId,
          colId: cellEl.dataset.stColId,
          isCheckbox: activeEl instanceof HTMLInputElement && activeEl.type === 'checkbox',
        };
      }
    }

    const zones = this.deps.getColumnsByZone();
    const rows = this.deps.getDisplayedRows();
    const totalRows = this.deps.getTotalRowCount();
    const loading = this.deps.getLoading();
    const errorMessage = this.deps.getErrorMessage();
    const nextColSig = this.getZoneColumnSignature();

    this.deps.updateAriaRowCount();
    // aria-rowindex of the first data row on this page: after the header rows (and the
    // floating filter row), the pinned top rows and the rows of earlier pages
    const pagination = this.deps.getPaginationState();
    const pageOffset = pagination.enabled ? pagination.currentPage * pagination.pageSize : 0;
    const firstBodyAriaRow =
      this.deps.headerAriaRowCount() + this.deps.pinnedTopRowCount() + pageOffset + 1;

    // Show non-disruptive top progress bar when reloading while rows are already displayed
    this.deps.loadingBarEl.hidden = !(loading && rows.length > 0);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.deps.bodyCenterInnerEl.style.width = `${centerWidth}px`;

    const clearToOverlay = (): SuspendedEdit | null => {
      const suspended = this.cellEditor.suspend();
      this.bodyCells.destroyMountedComponents();
      this.deps.bodyLeftEl.replaceChildren();
      this.deps.bodyCenterInnerEl.replaceChildren();
      this.deps.bodyRightEl.replaceChildren();
      this.resetZoneVirtualPadding();
      this.linkedBodyRows = [];
      this.renderedRowIds = [];
      this.renderedZoneColSig = '';
      this.viewport.resetWindow();
      this.rowHeights.clearIndex();
      return suspended;
    };

    if (errorMessage) {
      const suspended = clearToOverlay();
      this.bodyLoading.showError(errorMessage);
      return suspended;
    }

    const hasColumns = zones.left.length + zones.center.length + zones.right.length > 0;
    if (loading && rows.length === 0 && hasColumns && this.deps.isLoadingSkeleton()) {
      const suspended = clearToOverlay();
      this.bodyLoading.showSkeleton(zones);
      return suspended;
    }

    if (loading && rows.length === 0) {
      const suspended = clearToOverlay();
      this.bodyLoading.showLoadingText();
      return suspended;
    }

    if (rows.length === 0) {
      const suspended = clearToOverlay();
      this.viewport.scheduleVisibleEndCheck();
      this.bodyLoading.showNoRows(totalRows);
      return suspended;
    }

    this.rowHeights.resolveForRender(nextColSig !== this.renderedZoneColSig);

    // Preserve scroll anchor when expanding/collapsing rows strictly above the current viewport
    let effectiveScrollTop = prevScrollTop;
    let expandAnchor: { index: number; subOffset: number } | null = null;
    if (
      mode === 'expand' &&
      prevScrollTop > 0 &&
      this.viewport.pendingScrollTop === null &&
      this.rowHeights.index.getCount() === rows.length
    ) {
      const anchorIndex = this.rowHeights.index.findRowAtOffset(prevScrollTop);
      expandAnchor = {
        index: anchorIndex,
        subOffset: prevScrollTop - this.rowHeights.index.getRowOffset(anchorIndex),
      };
    }

    const reuseHeightIndex = mode === 'scroll' && this.rowHeights.index.getCount() === rows.length;
    if (!reuseHeightIndex) {
      this.rowHeights.rebuildHeightIndex(rows);
      if (expandAnchor) {
        effectiveScrollTop = Math.max(
          0,
          this.rowHeights.index.getRowOffset(expandAnchor.index) + expandAnchor.subOffset,
        );
      }
    }

    const win = this.viewport.computeVirtualWindow(rows, effectiveScrollTop, true);
    const visibleRows = win.virtualized ? rows.slice(win.start, win.end) : rows;
    const nextVisibleIdSet = new Set(visibleRows.map((r) => r.id));

    const canReusePool =
      mode !== 'full' &&
      this.rowPool.size > 0 &&
      this.deps.overlayEl.hidden &&
      nextColSig === this.renderedZoneColSig;

    let suspended: SuspendedEdit | null = null;
    if (canReusePool) {
      // Only suspend an open editor if its row is leaving the window; staying rows keep
      // their editor DOM node and focus completely untouched.
      const editing = this.cellEditor.current;
      if (editing && !nextVisibleIdSet.has(editing.rowId)) {
        suspended = this.cellEditor.suspend();
      }
      // Evict only rows that left the visible window
      for (const [rowId, entry] of [...this.rowPool.entries()]) {
        if (!nextVisibleIdSet.has(rowId)) {
          this.evictPooledRow(entry);
        }
      }
    } else {
      suspended = this.cellEditor.suspend();
      this.bodyCells.destroyMountedComponents();
      this.deps.bodyLeftEl.replaceChildren();
      this.deps.bodyCenterInnerEl.replaceChildren();
      this.deps.bodyRightEl.replaceChildren();
    }

    this.deps.overlayEl.hidden = true;
    this.viewport.setStretch(win.stretch);
    this.setZoneVirtualPadding(win.padTop, win.padBottom);

    this.viewport.setRenderedRange({
      start: win.start,
      end: win.end,
      virtualized: win.virtualized,
    });
    this.renderedRowIds = visibleRows.map((r) => r.id);
    this.renderedZoneColSig = nextColSig;
    this.viewport.scheduleVisibleEndCheck();

    const leftOffset = 0;
    const centerOffset = zones.left.length;
    const rightOffset = zones.left.length + zones.center.length;
    const hasAutoHeight = this.deps.hasAutoHeightColumns();

    const flatCols = this.deps.getDisplayedColumnsFlat();
    this.columnWindow.setWindowFor(zones.center, prevScrollLeft);
    // What the modules update on reused rows (row drag grips), worked out once per render
    const reusedRowSyncs: ((rowEl: HTMLElement) => void)[] = [];
    if (canReusePool) {
      for (const decorator of this.deps.rowDecorators) {
        const sync = decorator.syncReusedRows(flatCols);
        if (sync) reusedRowSyncs.push(sync);
      }
    }

    const desiredLeft: HTMLElement[] = [];
    const desiredCenter: HTMLElement[] = [];
    const desiredRight: HTMLElement[] = [];
    const newDetailEls: HTMLDivElement[] = [];

    this.linkedBodyRows = [];
    this.masterDetail.beginRender();

    visibleRows.forEach((node, localRowIdx) => {
      const rowIdx = win.start + localRowIdx;
      const shouldBeExpanded = this.masterDetail.shouldBeExpanded(node);

      let entry = canReusePool ? this.rowPool.get(node.id) : undefined;
      if (entry) {
        // Reuse existing pooled row in-place: keep DOM nodes & mounted framework components intact
        entry.node = node;
        entry.rowIdx = rowIdx;
        for (const rowEl of entry.linkedRows) {
          if (rowEl.classList.contains('st-row-auto-height') !== hasAutoHeight) {
            rowEl.classList.toggle('st-row-auto-height', hasAutoHeight);
            entry.heightDirty = true;
          }
          rowEl.classList.toggle('st-row-even', rowIdx % 2 === 1);
          rowEl.classList.toggle('st-row-selected', node.selected);
          rowEl.dataset.stRowIndex = String(rowIdx);
          if (this.rowHeights.applyRowHeight(rowEl, node)) entry.heightDirty = true;
          if (rowEl.getAttribute('role') === 'row') {
            rowEl.setAttribute('aria-rowindex', String(firstBodyAriaRow + rowIdx));
            this.syncRowAriaSelected(rowEl, node.selected);
          }
          const cb = rowEl.querySelector<HTMLInputElement>('.st-checkbox');
          if (cb) {
            if (cb.checked !== node.selected) cb.checked = node.selected;
            cb.setAttribute('aria-label', this.ctx.t('selectRow', { index: rowIdx + 1 }));
          }
          // Sorting and filtering block row dragging (and clearing them unblocks it)
          for (const sync of reusedRowSyncs) sync(rowEl);
          const toggleBtn = rowEl.querySelector<HTMLButtonElement>('.st-detail-toggle-btn');
          if (toggleBtn) {
            toggleBtn.setAttribute('aria-expanded', shouldBeExpanded ? 'true' : 'false');
            toggleBtn.setAttribute(
              'aria-label',
              this.ctx.t(shouldBeExpanded ? 'collapseRowDetails' : 'expandRowDetails'),
            );
          }
        }
        this.columnWindow.syncCenterCells(entry, zones.center, centerOffset);
        for (const cellEl of entry.cellElsByColId.values()) {
          cellEl.dataset.stRowIndex = String(rowIdx);
        }
        this.bodyCells.syncRowNumberCell(entry);
        this.bodyCells.applyRowSpans(entry);
        this.syncUserRowClasses(entry);
        this.treeRows.syncRowState(entry);

        // Patch only specifically changed cells on this reused row
        const rowPatched =
          cellChanges && cellChanges.size > 0
            ? this.patchPooledRow(entry, flatCols, cellChanges)
            : false;

        // Reconcile Master-Detail expansion state on reused row. An open panel of a row
        // whose data changed gets the new data (in place when its component supports it).
        const mounted = this.masterDetail.syncReusedRow(entry, zones, shouldBeExpanded, rowPatched);
        if (mounted) newDetailEls.push(mounted);
      } else {
        // Create new pooled row for entering row
        entry = this.createPooledRow(
          node,
          rowIdx,
          firstBodyAriaRow,
          zones,
          leftOffset,
          centerOffset,
          rightOffset,
          hasAutoHeight,
          cellChanges,
        );
        this.rowPool.set(node.id, entry);
        if (shouldBeExpanded) {
          newDetailEls.push(this.masterDetail.mount(entry, zones));
        }
      }

      this.linkedBodyRows.push(entry.linkedRows);
      if (entry.leftEl) desiredLeft.push(entry.leftEl);
      if (entry.leftSpacerEl) desiredLeft.push(entry.leftSpacerEl);
      if (entry.centerEl) desiredCenter.push(entry.centerEl);
      if (entry.centerSpacerEl) desiredCenter.push(entry.centerSpacerEl);
      if (entry.rightEl) desiredRight.push(entry.rightEl);
      if (entry.rightSpacerEl) desiredRight.push(entry.rightSpacerEl);
      this.masterDetail.trackRendered(entry);
    });

    if (canReusePool) {
      this.reconcileZoneChildren(this.deps.bodyLeftEl, desiredLeft);
      this.reconcileZoneChildren(this.deps.bodyCenterInnerEl, desiredCenter);
      this.reconcileZoneChildren(this.deps.bodyRightEl, desiredRight);
      if (newDetailEls.length > 0) {
        const frag = document.createDocumentFragment();
        for (const detailEl of newDetailEls) frag.appendChild(detailEl);
        this.deps.bodyViewportEl.appendChild(frag);
      }
    } else {
      const appendAll = (container: HTMLElement, els: HTMLElement[]) => {
        if (els.length === 0) return;
        const frag = document.createDocumentFragment();
        for (const el of els) frag.appendChild(el);
        container.appendChild(frag);
      };
      appendAll(this.deps.bodyLeftEl, desiredLeft);
      appendAll(this.deps.bodyCenterInnerEl, desiredCenter);
      appendAll(this.deps.bodyRightEl, desiredRight);
      appendAll(this.deps.bodyViewportEl, newDetailEls);
    }

    const appliedScrollTop = win.virtualized ? win.clampedScrollTop : effectiveScrollTop;
    // With page scrolling the body has no scroll position of its own to restore
    this.viewport.setBodyScrollTop(
      appliedScrollTop,
      win.virtualized ? win.scrollTop : appliedScrollTop,
    );
    this.deps.bodyCenterEl.scrollLeft = prevScrollLeft;

    this.rowHeights.syncAutoRowHeightsAndDetails(appliedScrollTop);

    // Restore previously focused body cell/checkbox when a full rebuild replaced its DOM node
    const stillFocusedInBody =
      document.activeElement instanceof HTMLElement &&
      this.deps.bodyViewportEl.contains(document.activeElement) &&
      this.ctx.ownsCell(document.activeElement);
    let restored = stillFocusedInBody;
    if (!restored && focusedCellKey) {
      const targetCell = this.findBodyCell(focusedCellKey.rowId, focusedCellKey.colId);
      if (targetCell) {
        if (focusedCellKey.isCheckbox) {
          const cb = targetCell.querySelector<HTMLInputElement>('.st-checkbox');
          cb?.focus({ preventScroll: true });
        } else {
          this.keyboard.setOwnTabStop(targetCell);
          targetCell.focus({ preventScroll: true });
        }
        restored = true;
      }
    }
    if (!restored && !this.keyboard.hasBodyTabStop()) {
      const firstCell = this.keyboard.ownCellAt(win.start, 0);
      if (firstCell) this.keyboard.setOwnTabStop(firstCell);
    }
    this.deps.syncCellRange();
    // Rows may have left, been rebuilt or reused: the mark goes where focus is now
    this.keyboard.syncActiveCell(document.activeElement);
    if (this.findView?.state) this.findView.syncFindHighlights();
    if (flipFrom) this.rowAnimator.animateRowMoves(flipFrom);

    return suspended;
  }

  private createPooledRow(
    node: RowNode<TData>,
    rowIdx: number,
    firstBodyAriaRow: number,
    zones: ColumnZones<TData>,
    leftOffset: number,
    centerOffset: number,
    rightOffset: number,
    hasAutoHeight: boolean,
    cellChanges?: Map<string, CellChangePatch>,
  ): PooledRowEntry<TData> {
    const linkedRows: HTMLElement[] = [];
    const cellElsByColId = new Map<string, HTMLDivElement>();
    const cellHandleKeys: string[] = [];

    const entry: PooledRowEntry<TData> = {
      rowId: node.id,
      node,
      rowIdx,
      leftEl: null,
      centerEl: null,
      rightEl: null,
      linkedRows,
      cellElsByColId,
      cellHandleKeys,
      expanded: false,
      detailEl: null,
      detailHandle: null,
      leftSpacerEl: null,
      centerSpacerEl: null,
      rightSpacerEl: null,
      centerColStart: 0,
      centerColEnd: zones.center.length,
      userRowClasses: [],
      heightDirty: true,
    };

    const createZoneRow = (
      zoneCols: ResolvedColDef<TData, unknown>[],
      zoneStartIndex: number,
      isCenter = false,
    ): HTMLDivElement | null => {
      if (zoneCols.length === 0) return null;
      const win = isCenter ? this.columnWindow.window : null;
      const cols = win ? zoneCols.slice(win.start, win.end) : zoneCols;
      const colStartIndex = win ? zoneStartIndex + win.start : zoneStartIndex;
      const rowEl = document.createElement('div');
      rowEl.className = 'st-row';
      if (hasAutoHeight) rowEl.classList.add('st-row-auto-height');
      if (rowIdx % 2 === 1) rowEl.classList.add('st-row-even');
      if (node.selected) rowEl.classList.add('st-row-selected');
      rowEl.setAttribute('role', 'row');
      rowEl.setAttribute('aria-rowindex', String(firstBodyAriaRow + rowIdx));
      this.syncRowAriaSelected(rowEl, node.selected);
      rowEl.dataset.stRowId = node.id;
      // The same displayed-row index as the row's cells carry
      rowEl.dataset.stRowIndex = String(rowIdx);
      this.rowHeights.applyRowHeight(rowEl, node);

      rowEl.addEventListener('mouseenter', () => {
        for (const el of entry.linkedRows) el.classList.add('st-row-hovered');
      });
      rowEl.addEventListener('mouseleave', () => {
        for (const el of entry.linkedRows) el.classList.remove('st-row-hovered');
      });
      rowEl.addEventListener('click', (e) => {
        this.deps.onRowClick(entry.node, e);
      });
      // getRowHref: middle-click anywhere on the row opens it in a new tab, like the link
      rowEl.addEventListener('mousedown', (e) => {
        // No autoscroll cursor on a link row (the link itself never shows one)
        if (e.button === 1 && !isInLink(e) && this.deps.getRowHref(entry.node)) {
          e.preventDefault();
        }
      });
      rowEl.addEventListener('auxclick', (e) => {
        if (e.button !== 1 || isInLink(e) || isInControl(e)) return;
        if (!this.deps.getRowHref(entry.node)) return;
        e.preventDefault();
        this.deps.onOpenRowInNewTab(entry.node);
      });

      cols.forEach((col, localIdx) => {
        const handleKey = `${node.id}\u0001${col.colId}`;
        const patch = cellChanges?.get(handleKey);
        const cellEl = this.bodyCells.createBodyCell(
          entry,
          col,
          colStartIndex + localIdx,
          patch?.flash,
        );
        cellElsByColId.set(col.colId, cellEl);
        rowEl.appendChild(cellEl);
      });
      if (win) {
        entry.centerColStart = win.start;
        entry.centerColEnd = win.end;
        if (win.padLeft > 0) rowEl.style.paddingInlineStart = `${win.padLeft}px`;
      }

      linkedRows.push(rowEl);
      return rowEl;
    };

    entry.leftEl = createZoneRow(zones.left, leftOffset);
    entry.centerEl = createZoneRow(zones.center, centerOffset, true);
    entry.rightEl = createZoneRow(zones.right, rightOffset);
    this.bodyCells.applyRowSpans(entry);
    this.linkZoneRowsForAria(linkedRows);
    this.syncUserRowClasses(entry);
    this.treeRows.syncRowAriaAndClasses(entry);
    return entry;
  }

  /** Puts the classes from `getRowClass` / `rowClassRules` on the row's elements. */
  syncUserRowClasses(entry: PooledRowEntry<TData>): void {
    const next = this.deps.getRowClasses(entry.node, entry.rowIdx);
    const prev = entry.userRowClasses;
    if (next.length === prev.length && next.every((c, i) => c === prev[i])) return;
    for (const rowEl of entry.linkedRows) {
      if (prev.length) rowEl.classList.remove(...prev);
      if (next.length) rowEl.classList.add(...next);
    }
    entry.userRowClasses = next;
  }

  /** Evaluates `getRowClass` / `rowClassRules` again for the rendered rows. */
  refreshRowClasses(): void {
    for (const entry of this.rowPool.values()) this.syncUserRowClasses(entry);
  }

  /**
   * A data row is drawn as up to three elements, one per column zone (left / center /
   * right), because the zones scroll independently. Expose them as a single row: the
   * first element keeps role="row" and owns the other zones' cells via aria-owns (owned
   * elements follow the row's own children, preserving visual column order); the other
   * elements become role="none". Safe to run again when a zone's cells change (the column
   * window in ColumnWindowController.syncCenterCells): cells keep their ids and the list is
   * rebuilt.
   */
  linkZoneRowsForAria(zoneRows: HTMLElement[]): void {
    if (zoneRows.length < 2) return;
    const [primary, ...others] = zoneRows as [HTMLElement, ...HTMLElement[]];
    const ownedIds: string[] = [];
    for (const rowEl of others) {
      rowEl.setAttribute('role', 'none');
      rowEl.removeAttribute('aria-rowindex');
      rowEl.removeAttribute('aria-selected');
      for (const cell of rowEl.children) {
        if (!cell.id) cell.id = this.bodyCells.nextAriaCellId();
        ownedIds.push(cell.id);
      }
    }
    primary.setAttribute('aria-owns', ownedIds.join(' '));
  }

  private resetZoneVirtualPadding(): void {
    this.deps.bodyLeftEl.style.paddingTop = '';
    this.deps.bodyLeftEl.style.paddingBottom = '';
    this.deps.bodyCenterInnerEl.style.paddingTop = '';
    this.deps.bodyCenterInnerEl.style.paddingBottom = '';
    this.deps.bodyRightEl.style.paddingTop = '';
    this.deps.bodyRightEl.style.paddingBottom = '';
  }

  /**
   * Scrolls a virtualized body so the displayed row at `rowIndex` is rendered, and renders
   * it synchronously. No-op when the row is already rendered.
   */
  ensureRowRendered(rowIndex: number): void {
    const viewport = this.viewport;
    const range = viewport.renderedRange;
    if (!range.virtualized || (rowIndex >= range.start && rowIndex < range.end)) return;
    const viewportHeight = viewport.getBodyViewportHeight();
    const rowTop = this.rowHeights.index.getRowOffset(rowIndex);
    const rowSlotHeight =
      this.rowHeights.index.getRowHeight(rowIndex) || this.rowHeights.rowHeightPx;
    const current = viewport.getBodyScrollTop();
    const nextTop =
      rowTop < current ? rowTop : Math.max(0, rowTop + rowSlotHeight - viewportHeight);
    if (viewport.isPageScroll()) {
      viewport.scrollPageBy(nextTop - current);
    } else {
      viewport.setBodyScrollTop(nextTop);
    }
    viewport.renderBodyAt(nextTop, 'scroll');
  }
}
