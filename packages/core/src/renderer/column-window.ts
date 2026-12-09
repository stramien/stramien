import type { MountedComponentHandle, ResolvedColDef } from '../api/types.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { pinnedZoneWidths } from './pinned-zones.js';
import type { RendererContext } from './renderer-context.js';

/**
 * The center columns whose body cells are rendered: `[start, end)`, with the width of the
 * columns before `start` as row padding. Inactive (all columns) when they all fit or the
 * width is unknown.
 */
export interface ColumnWindow {
  start: number;
  end: number;
  padLeft: number;
  active: boolean;
}

/** Fewer center columns than this are always rendered in full. */
const MIN_COLUMNS_TO_WINDOW = 8;
/** Extra width rendered on each side of the visible center columns (px, at least). */
const COLUMN_OVERSCAN_PX = 240;

/** What the column window reads and writes of a rendered body row. */
export interface ColumnWindowRow {
  readonly rowId: string;
  /** What holds the row's centre cells (see PooledRowEntry.centerEl). */
  readonly centerEl: HTMLDivElement;
  readonly cellElsByColId: Map<string, HTMLDivElement>;
  readonly cellHandleKeys: string[];
  /** Center column range whose cells this row renders (see `ColumnWindow`). */
  centerColStart: number;
  centerColEnd: number;
}

/** What the column window needs from the grid. */
export interface ColumnWindowDeps<TData, TRow extends ColumnWindowRow>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getVirtualizationConfig'
    | 'hasAutoHeightColumns'
    | 'hasColSpanColumns'
    | 'getColumnsByZone'
    | 'getTreeColumnId'
  > {
  headerGroupsRootEl: HTMLDivElement;
  headerCenterEl: HTMLDivElement;
  /** The center zone of the modules' header row (the floating filters), if there is one. */
  floatingCenterEl: HTMLElement | null;
  pinnedTopRootEl: HTMLDivElement;
  pinnedBottomRootEl: HTMLDivElement;
  bodyViewportEl: HTMLDivElement;
  /** The rows' horizontal scroller; the pinned cells stick to its sides. */
  bodyCenterEl: HTMLDivElement;
  bodyCenterInnerEl: HTMLDivElement;
  /** The bottom scrollbar of the center columns and its parts. */
  hScrollEl: HTMLDivElement;
  hScrollLeftSpacerEl: HTMLDivElement;
  hScrollViewportEl: HTMLDivElement;
  hScrollInnerEl: HTMLDivElement;
  hScrollRightSpacerEl: HTMLDivElement;
  /** The rendered body rows, by row id. */
  rowPool: ReadonlyMap<string, TRow>;
  /** Framework components mounted in body cells, by handle key (`rowId` U+0001 `colId`). */
  mountedHandleMap: Map<string, MountedComponentHandle>;
  /** Whether the card or gallery layout is on (no columns to window). */
  isCardMode(): boolean;
  /** The cell being edited, if any. */
  currentEdit(): { readonly colId: string } | null;
  /** Scrolls the body (see `api.setScrollPosition`). */
  setScrollPosition(position: { top?: number; left?: number }): void;
  /** Creates the body cell of `col` for a rendered row. */
  createBodyCell(
    entry: TRow,
    col: ResolvedColDef<TData, unknown>,
    flatColIndex: number,
  ): HTMLDivElement;
  /** Puts `desired` in `container` in that order, removing every other child. */
  reconcileZoneChildren(container: HTMLElement, desired: HTMLElement[]): void;
  /** Puts the classes from `getRowClass` / `rowClassRules` on the row's elements. */
  syncUserRowClasses(entry: TRow): void;
  /** Syncs the tree cell's toggle and the row's tree state. */
  syncTreeRowState(entry: TRow): void;
  /**
   * Runs after the window changed and the rows' center cells follow it, in this order: the
   * cell range, the active-cell mark, the modules' after-render hooks (find's highlights).
   */
  afterWindowChange: Array<() => void>;
}

/**
 * Column virtualization of the body's center zone, and the horizontal scroll that drives it:
 * the bottom scrollbar, the body and the center zones of the header, floating filter, group
 * and pinned rows follow each other, whichever of them the user scrolls.
 */
export class ColumnWindowController<TData, TRow extends ColumnWindowRow = ColumnWindowRow> {
  /** Rendered center column range of the body rows. */
  private colWindow: ColumnWindow = { start: 0, end: 0, padLeft: 0, active: false };
  /** While > 0 every center column is rendered (e.g. to measure them all). */
  private columnWindowSuspended = 0;
  private hScrollLeader: 'body' | 'bar' | null = null;
  private hScrollLeaderTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSyncedBarScrollLeft = 0;
  private lastSyncedBodyScrollLeft = 0;
  private cachedSyncCenterEls: HTMLElement[] = [];
  /** The scrollLeft the grid last gave each center zone outside the body (to spot echoes). */
  private zoneSyncedScrollLeft = new WeakMap<HTMLElement, number>();
  private cachedMaxScrollLeft = 0;
  private scrolledLeftState = false;
  private scrolledRightState = false;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: ColumnWindowDeps<TData, TRow>,
  ) {}

  /** Rendered center column range of the body rows. */
  get window(): Readonly<ColumnWindow> {
    return this.colWindow;
  }

  /**
   * Computes the window for a body about to be rendered at `scrollLeft`; its rows are then
   * created (or synced) with it.
   */
  setWindowFor(centerCols: ResolvedColDef<TData, unknown>[], scrollLeft: number): void {
    this.colWindow = this.computeColumnWindow(centerCols, scrollLeft);
  }

  /** Whether the column window leaves out the center column `colId`. */
  isColumnOutsideWindow(colId: string): boolean {
    return this.colWindow.active && !this.isColumnRendered(colId);
  }

  refreshCachedSyncCenterEls(): void {
    this.cachedSyncCenterEls = [
      ...this.deps.headerGroupsRootEl.querySelectorAll<HTMLElement>('.st-zone-center'),
      ...this.deps.pinnedTopRootEl.querySelectorAll<HTMLElement>('.st-zone-center'),
      ...this.deps.pinnedBottomRootEl.querySelectorAll<HTMLElement>('.st-zone-center'),
    ];
  }

  /** Ends the body's or the scrollbar's lead early, so the zones may lead again. */
  releaseHScrollLeader(): void {
    if (this.hScrollLeaderTimer !== null) clearTimeout(this.hScrollLeaderTimer);
    this.hScrollLeaderTimer = null;
    this.hScrollLeader = null;
  }

  claimHScrollLeader(leader: 'body' | 'bar'): void {
    this.hScrollLeader = leader;
    if (this.hScrollLeaderTimer !== null) clearTimeout(this.hScrollLeaderTimer);
    this.hScrollLeaderTimer = setTimeout(() => {
      this.hScrollLeader = null;
      this.hScrollLeaderTimer = null;
    }, 160);
  }

  /** The body's center zone scrolled sideways. */
  handleBodyScroll(): void {
    const left = this.deps.bodyCenterEl.scrollLeft;
    if (this.hScrollLeader === 'bar') return;
    if (this.hScrollLeader === null && Math.abs(left - this.lastSyncedBodyScrollLeft) < 0.5) {
      return;
    }
    // Remember it, so a later programmatic scroll back here (e.g. by focusing a cell) is
    // not mistaken for the echo of a scrollbar sync
    this.lastSyncedBodyScrollLeft = left;
    this.claimHScrollLeader('body');
    this.syncHorizontalScroll(left, 'body');
  }

  /** The bottom scrollbar scrolled. */
  handleBarScroll(): void {
    const left = this.deps.hScrollViewportEl.scrollLeft;
    if (this.hScrollLeader === 'body') return;
    if (this.hScrollLeader === null && Math.abs(left - this.lastSyncedBarScrollLeft) < 0.5) {
      return;
    }
    this.claimHScrollLeader('bar');
    this.lastSyncedBodyScrollLeft = left;
    if (Math.abs(this.deps.bodyCenterEl.scrollLeft - left) >= 0.5) {
      this.deps.bodyCenterEl.scrollLeft = left;
    }
    this.syncHorizontalScroll(left, 'bar');
  }

  /**
   * How wide the scrolling columns' view is: the scroller less the pinned segments that stick
   * to its sides. `scrollLeft` 0 shows the first centre column next to the left segment.
   */
  centerViewWidth(): number {
    const client = this.deps.bodyCenterEl.clientWidth;
    if (client <= 0) return 0;
    const { left, right } = pinnedZoneWidths(this.deps.getColumnsByZone());
    return Math.max(0, client - left - right);
  }

  /** Which center columns to render for a horizontal scroll offset (see `ColumnWindow`). */
  private computeColumnWindow(
    cols: ResolvedColDef<TData, unknown>[],
    scrollLeft: number,
  ): ColumnWindow {
    const all: ColumnWindow = { start: 0, end: cols.length, padLeft: 0, active: false };
    const cfg = this.deps.getVirtualizationConfig();
    if (!cfg.enabled || !cfg.columns || this.columnWindowSuspended > 0 || this.deps.isCardMode())
      return all;
    if (cols.length < MIN_COLUMNS_TO_WINDOW || this.deps.hasAutoHeightColumns()) return all;
    // A spanning cell may start left of the window: render every column
    if (this.deps.hasColSpanColumns()) return all;
    const viewport = this.centerViewWidth();
    if (viewport <= 0) return all;

    const buffer = Math.max(COLUMN_OVERSCAN_PX, viewport / 2);
    const from = scrollLeft - buffer;
    const to = scrollLeft + viewport + buffer;
    let start = -1;
    let end = cols.length;
    let x = 0;
    for (let i = 0; i < cols.length; i++) {
      const w = cols[i]!.width;
      if (start === -1 && x + w > from) start = i;
      if (x >= to) {
        end = i;
        break;
      }
      x += w;
    }
    if (start === -1) start = Math.max(0, cols.length - 1);
    end = Math.max(end, start + 1);

    // Keep the cell being edited and the focused cell rendered
    for (const colId of this.columnsToKeepRendered()) {
      const idx = cols.findIndex((c) => c.colId === colId);
      if (idx === -1) continue;
      start = Math.min(start, idx);
      end = Math.max(end, idx + 1);
    }

    let padLeft = 0;
    for (let i = 0; i < start; i++) padLeft += cols[i]!.width;
    return { start, end, padLeft, active: start > 0 || end < cols.length };
  }

  private columnsToKeepRendered(): string[] {
    const ids: string[] = [];
    const editing = this.deps.currentEdit();
    if (editing) ids.push(editing.colId);
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.deps.bodyViewportEl.contains(active)) {
      const colId = active.closest<HTMLElement>('[data-st-col-id]')?.dataset.stColId;
      if (colId) ids.push(colId);
    }
    return ids;
  }

  /** Re-windows the rendered rows' center cells after a horizontal scroll or width change. */
  private updateColumnWindow(scrollLeft = this.deps.bodyCenterEl.scrollLeft): void {
    if (this.deps.rowPool.size === 0) return;
    const zones = this.deps.getColumnsByZone();
    const next = this.computeColumnWindow(zones.center, scrollLeft);
    const cur = this.colWindow;
    if (next.start === cur.start && next.end === cur.end && next.padLeft === cur.padLeft) return;
    this.colWindow = next;
    for (const entry of this.deps.rowPool.values()) {
      this.syncCenterCells(entry, zones.center, zones.left.length);
    }
    for (const after of this.deps.afterWindowChange) after();
  }

  /** Makes a pooled row render the cells of the current column window. */
  syncCenterCells(
    entry: TRow,
    centerCols: ResolvedColDef<TData, unknown>[],
    centerOffset: number,
  ): void {
    const rowEl = entry.centerEl;
    const { start, end, padLeft } = this.colWindow;
    const pad = padLeft > 0 ? `${padLeft}px` : '';
    if (rowEl.style.paddingInlineStart !== pad) rowEl.style.paddingInlineStart = pad;
    if (entry.centerColStart === start && entry.centerColEnd === end) return;

    const desired = centerCols.slice(start, end);
    const desiredIds = new Set(desired.map((c) => c.colId));
    for (const col of centerCols) {
      if (desiredIds.has(col.colId)) continue;
      const cell = entry.cellElsByColId.get(col.colId);
      if (!cell) continue;
      const key = `${entry.rowId}\u0001${col.colId}`;
      const handle = this.deps.mountedHandleMap.get(key);
      if (handle) {
        this.ctx.safeDestroy(handle, 'cell', key);
        this.deps.mountedHandleMap.delete(key);
      }
      const keyIdx = entry.cellHandleKeys.indexOf(key);
      if (keyIdx !== -1) entry.cellHandleKeys.splice(keyIdx, 1);
      entry.cellElsByColId.delete(col.colId);
      // Removed up front: the cells that stay are then already in order and are never
      // moved below (moving the focused cell's node would blur it)
      cell.remove();
    }
    const cells = desired.map((col, i) => {
      const existing = entry.cellElsByColId.get(col.colId);
      if (existing) return existing;
      // createBodyCell registers a component it mounts with the row
      const cell = this.deps.createBodyCell(entry, col, centerOffset + start + i);
      entry.cellElsByColId.set(col.colId, cell);
      return cell;
    });
    this.deps.reconcileZoneChildren(rowEl, cells);
    entry.centerColStart = start;
    entry.centerColEnd = end;
    if (desiredIds.has(this.deps.getTreeColumnId() ?? '')) {
      this.deps.syncUserRowClasses(entry);
      this.deps.syncTreeRowState(entry);
    }
  }

  private isColumnRendered(colId: string): boolean {
    const zones = this.deps.getColumnsByZone();
    const idx = zones.center.findIndex((c) => c.colId === colId);
    return idx === -1 || (idx >= this.colWindow.start && idx < this.colWindow.end);
  }

  /** Runs `fn` with every center column rendered (used to measure columns). */
  withAllColumnsRendered<T>(fn: () => T): T {
    this.columnWindowSuspended++;
    try {
      if (this.columnWindowSuspended === 1) this.updateColumnWindow();
      return fn();
    } finally {
      this.columnWindowSuspended--;
      if (this.columnWindowSuspended === 0) this.updateColumnWindow();
    }
  }

  /**
   * Scrolls the unpinned columns so the column at the flat displayed `colIndex` is fully in
   * the center zone, clear of the pinned zones on both sides (a column wider than the zone
   * shows its start), and renders it if the column window had left it out. The header,
   * floating filter and group rows follow. No-op for a pinned column, in card layout and
   * before the grid has a layout.
   */
  scrollColumnIntoView(colIndex: number): void {
    if (this.deps.isCardMode()) return;
    const zones = this.deps.getColumnsByZone();
    const ci = colIndex - zones.left.length;
    if (ci < 0 || ci >= zones.center.length) return;
    const view = this.centerViewWidth();
    if (view <= 0) return;
    let x = 0;
    for (let i = 0; i < ci; i++) x += zones.center[i]!.width;
    const w = zones.center[ci]!.width;
    const current = this.deps.bodyCenterEl.scrollLeft;
    let next = current;
    if (x < current || w >= view) next = x;
    else if (x + w > current + view) next = x + w - view;
    if (Math.abs(next - current) < 0.5) return;
    this.deps.setScrollPosition({ left: next });
    // A programmatic scroll: its scroll event is not the user taking over
    this.lastSyncedBodyScrollLeft = this.deps.bodyCenterEl.scrollLeft;
  }

  /** Sizes the bottom scrollbar to the center zone and shows it only when it overflows. */
  updateHorizontalScrollbar(): void {
    const { bodyCenterEl, hScrollEl, hScrollLeftSpacerEl, hScrollRightSpacerEl } = this.deps;
    const maxScroll = Math.max(0, bodyCenterEl.scrollWidth - bodyCenterEl.clientWidth);
    this.cachedMaxScrollLeft = maxScroll;
    const overflow = maxScroll > 1;
    hScrollEl.hidden = !overflow;
    if (!overflow) return;
    // The bar runs under the scrolling columns only, between the pinned zones
    const { left: leftW, right: rightW } = pinnedZoneWidths(this.deps.getColumnsByZone());
    hScrollLeftSpacerEl.style.width = `${leftW}px`;
    hScrollRightSpacerEl.style.width = `${rightW}px`;
    hScrollLeftSpacerEl.classList.toggle('st-hscroll-spacer-active', leftW > 0);
    hScrollRightSpacerEl.classList.toggle('st-hscroll-spacer-active', rightW > 0);
    const centerContent = this.deps.bodyCenterInnerEl.scrollWidth - leftW - rightW;
    this.deps.hScrollInnerEl.style.width = `${centerContent}px`;
    const left = bodyCenterEl.scrollLeft;
    this.lastSyncedBarScrollLeft = left;
    if (Math.abs(this.deps.hScrollViewportEl.scrollLeft - left) >= 1) {
      this.deps.hScrollViewportEl.scrollLeft = left;
    }
  }

  syncHorizontalScroll(
    scrollLeft = this.deps.bodyCenterEl.scrollLeft,
    source: 'body' | 'bar' | 'layout' = 'layout',
  ): void {
    if (source !== 'bar' && !this.deps.hScrollEl.hidden) {
      this.lastSyncedBarScrollLeft = scrollLeft;
      if (Math.abs(this.deps.hScrollViewportEl.scrollLeft - scrollLeft) >= 1) {
        this.deps.hScrollViewportEl.scrollLeft = scrollLeft;
      }
    }
    this.setZoneScrollLeft(this.deps.headerCenterEl, scrollLeft);
    if (this.deps.floatingCenterEl) this.setZoneScrollLeft(this.deps.floatingCenterEl, scrollLeft);
    this.updateColumnWindow(scrollLeft);

    for (const el of this.cachedSyncCenterEls) {
      this.setZoneScrollLeft(el, scrollLeft);
    }

    const maxScroll = this.cachedMaxScrollLeft;
    const nextLeft = scrollLeft > 1;
    const nextRight = maxScroll - scrollLeft > 1;
    if (nextLeft !== this.scrolledLeftState) {
      this.scrolledLeftState = nextLeft;
      this.ctx.rootEl.classList.toggle('st-scrolled-left', nextLeft);
    }
    if (nextRight !== this.scrolledRightState) {
      this.scrolledRightState = nextRight;
      this.ctx.rootEl.classList.toggle('st-scrolled-right', nextRight);
    }
  }

  /** Scrolls a center zone outside the body, remembering the offset so its echo is ignored. */
  private setZoneScrollLeft(zone: HTMLElement, left: number): void {
    this.zoneSyncedScrollLeft.set(zone, left);
    zone.scrollLeft = left;
  }

  /**
   * A center zone outside the body scrolled by itself: the browser showed a focused header
   * button or filter input in it (Tab, a click). The body follows that zone and every other
   * zone follows the body, so labels stay over their columns.
   */
  handleZoneScroll(e: Event): void {
    const zone = e.target;
    if (
      !(zone instanceof HTMLElement) ||
      (zone !== this.deps.headerCenterEl &&
        zone !== this.deps.floatingCenterEl &&
        !this.cachedSyncCenterEls.includes(zone))
    ) {
      return;
    }
    // The user is scrolling the body or the scrollbar: the zones only echo that
    if (this.hScrollLeader !== null) return;
    const left = zone.scrollLeft;
    if (Math.abs(left - this.deps.bodyCenterEl.scrollLeft) < 0.5) return;
    // The echo of the grid's own sync, which a zone narrower than the body stops short of
    const synced = this.zoneSyncedScrollLeft.get(zone);
    if (synced !== undefined) {
      const expected =
        zone.clientWidth > 0
          ? Math.min(synced, Math.max(0, zone.scrollWidth - zone.clientWidth))
          : synced;
      if (Math.abs(left - expected) < 0.5) return;
    }
    this.deps.setScrollPosition({ left });
    this.lastSyncedBodyScrollLeft = this.deps.bodyCenterEl.scrollLeft;
  }

  /** Stops the leader timer (destroy). */
  destroy(): void {
    if (this.hScrollLeaderTimer !== null) clearTimeout(this.hScrollLeaderTimer);
  }
}
