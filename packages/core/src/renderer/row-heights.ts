import type { RowNode } from '../api/types.js';
import { ALL_ROWS_CHANGED } from './cell-changes.js';
import type { CellChangePatch, RendererCallbacks } from './dom-renderer.js';
import type { RendererContext } from './renderer-context.js';
import { type ScrollStretch, stretchWindow, VirtualHeightIndex } from './virtual-height-index.js';

/** A rendered body row, as the row heights read (and mark) it. */
export interface MeasuredRow<TData> {
  readonly rowId: string;
  readonly node: RowNode<TData>;
  readonly rowIdx: number;
  /** The row's elements, one per column zone. */
  readonly linkedRows: readonly HTMLElement[];
  /** Whether the row's detail panel is open (mounted). */
  readonly expanded: boolean;
  /** Whether the row's auto height must be measured again (new, or a cell changed). */
  heightDirty: boolean;
}

/**
 * The part of the open detail panels the row heights see: a row's slot is its own line plus
 * its open detail panel. Implemented by the master-detail view; without one, rows have no
 * detail height.
 */
export interface DetailHeightContributor {
  /**
   * Height the detail panel adds to a row's slot in the height index estimate: its measured
   * (else estimated) height while the row is expanded, else 0.
   */
  expandedDetailHeight(rowId: string): number;
  /** Height of a row's detail panel: measured, else estimated. */
  detailHeight(rowId: string): number;
  /** How many detail panel heights are remembered. */
  readonly measuredCount: number;
  /** Forgets the detail heights of rows not in `ids`. */
  forgetRowsExcept(ids: ReadonlySet<string>): void;
  /** Measures the rendered detail panels, sizes their spacers and moves them to their rows. */
  positionPanels(): void;
  /** Moves the rendered detail panels to their rows' spacers (the padding above changed). */
  syncOffsets(): void;
}

/** The body's scroll position and virtual window, as the row heights read and set them. */
export interface RowHeightsViewport {
  /** Offset of the body's visible top from its first row, in row px. */
  getBodyScrollTop(): number;
  /** Height of the part of the page (or scroll container) the body can be seen through. */
  getBodyViewportHeight(): number;
  /** Scrolls the body so its top shows `contentTop` px of rows (see DomRenderer). */
  setBodyScrollTop(contentTop: number, scrollTop?: number): void;
  /** The stretch for a body laid out now (see DomRenderer.currentStretch). */
  currentStretch(virtualized: boolean): ScrollStretch | null;
  /** Whether the rendered body is stretched. */
  isStretched(): boolean;
  /** Sets how the rendered body maps scroll px onto row px. */
  setStretch(stretch: ScrollStretch | null): void;
  setZoneVirtualPadding(padTop: number, padBottom: number): void;
  /** Content height without `maxHeight`: the page (or a scrolling ancestor) scrolls the rows. */
  isPageScroll(): boolean;
  /** Whether a scroll position is waiting to be applied by the next render. */
  hasPendingScrollTop(): boolean;
}

/** What the row heights need from the grid. */
export interface RowHeightsDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    'getRowHeight' | 'getRowHeightPx' | 'hasAutoHeightColumns' | 'getColumnsByZone'
  > {
  /** Whether cards (or the gallery) are shown: they have a fixed height. */
  isCardMode(): boolean;
  /** Height of a card (see CardLayout.rowHeightPx). */
  cardRowHeightPx(): number;
  /** The rendered body rows, by row id. */
  rowPool: ReadonlyMap<string, MeasuredRow<TData>>;
  /** Row ids of the rendered body rows, in display order. */
  renderedRowIds(): readonly string[];
  /** The rendered range of displayed rows. */
  renderedVirtualRange(): { start: number; end: number; virtualized: boolean };
  viewport: RowHeightsViewport;
  /** The open detail panels' heights; absent without master-detail. */
  detail(): DetailHeightContributor | undefined;
}

/**
 * The heights of the body rows: the row height the scroll math uses, `getRowHeight`, the
 * measured auto heights (`autoHeight` columns), and the height index (one slot per displayed
 * row: its line plus its open detail panel) that virtual scrolling reads.
 */
export class RowHeights<TData> {
  /**
   * One slot height per displayed row (see VirtualHeightIndex). Read by the scroll math; only
   * RowHeights writes it.
   */
  readonly index = new VirtualHeightIndex();
  private readonly measuredRowHeights = new Map<string, number>();
  /** Column widths `measuredRowHeights` were measured at (see `columnWidthKey`). */
  private measuredColumnWidthKey = '';
  private lastMeasuredRowHeightPx = 40;
  private currentRowHeightPx = 40;
  private rowHeightProbeEl: HTMLDivElement | null = null;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: RowHeightsDeps<TData>,
  ) {}

  /** The row height virtualization uses, as last resolved (see `resolveRowHeightPx`). */
  get rowHeightPx(): number {
    return this.currentRowHeightPx;
  }

  /** Resolves the row height again (the layout switched between table and cards). */
  refreshRowHeightPx(): void {
    this.currentRowHeightPx = this.resolveRowHeightPx();
  }

  /**
   * Before a body render: resolves the row height, and forgets the measured row heights when
   * it changed (density, the token) or the columns did (`columnsChanged`).
   */
  resolveForRender(columnsChanged: boolean): void {
    // Resolve row height and invalidate cached row measurements if density/token/columns changed
    this.currentRowHeightPx = this.resolveRowHeightPx();
    if (this.currentRowHeightPx !== this.lastMeasuredRowHeightPx) {
      this.measuredRowHeights.clear();
      this.lastMeasuredRowHeightPx = this.currentRowHeightPx;
    }
    if (columnsChanged) {
      this.measuredRowHeights.clear();
    }
  }

  /** Forgets every measured auto row height (column widths changed). */
  forgetMeasuredRowHeights(): void {
    this.measuredRowHeights.clear();
  }

  /** Height of a row's open detail panel: measured, else estimated (0 without master-detail). */
  detailHeight(rowId: string): number {
    return this.deps.detail()?.detailHeight(rowId) ?? 0;
  }

  /** Forgets the measured auto heights of the rows whose data changed. */
  invalidateMeasuredHeightsForChanges(cellChanges: Map<string, CellChangePatch>): void {
    // Every changed row has a row-level entry (`<rowId>\u0001`); walk the smaller collection
    if (this.measuredRowHeights.size === 0) return;
    if (cellChanges.has(ALL_ROWS_CHANGED)) {
      this.measuredRowHeights.clear();
      return;
    }
    for (const rowId of [...this.measuredRowHeights.keys()]) {
      if (cellChanges.has(`${rowId}\u0001`)) this.measuredRowHeights.delete(rowId);
    }
  }

  /**
   * Row height used for virtualization. Reads the effective `--st-row-height` so a theme
   * that overrides the token in CSS keeps the scroll math in step with the rendered rows;
   * falls back to the option/density value when the token cannot be read.
   */
  resolveRowHeightPx(): number {
    if (this.deps.isCardMode()) return this.deps.cardRowHeightPx();
    const rootEl = this.ctx.rootEl;
    // Let layout resolve the token (rem, em, calc(), ...) to pixels
    if (!this.rowHeightProbeEl) {
      this.rowHeightProbeEl = document.createElement('div');
      this.rowHeightProbeEl.className = 'st-row-height-probe';
      this.rowHeightProbeEl.setAttribute('aria-hidden', 'true');
      rootEl.appendChild(this.rowHeightProbeEl);
    }
    const measured = this.rowHeightProbeEl.getBoundingClientRect().height;
    if (measured > 0) return measured;
    // No layout (e.g. not attached yet): accept a plain px token, else the configured value
    if (typeof getComputedStyle === 'function') {
      const token = getComputedStyle(rootEl).getPropertyValue('--st-row-height').trim();
      const px = /^(\d+(?:\.\d+)?)px$/.exec(token);
      if (px && Number(px[1]) > 0) return Number(px[1]);
    }
    return Math.max(1, this.deps.getRowHeightPx());
  }

  /** Height of a body row without auto height: `getRowHeight`, else `rowHeight`. */
  private baseRowHeight(node: RowNode<TData>): number {
    if (this.deps.isCardMode()) return this.currentRowHeightPx;
    return this.deps.getRowHeight(node) ?? this.currentRowHeightPx;
  }

  /**
   * Gives the row's elements its `getRowHeight` (the CSS row height follows the variable).
   * Returns whether that changed the element's height.
   */
  applyRowHeight(rowEl: HTMLElement, node: RowNode<TData>): boolean {
    const h = this.deps.isCardMode() ? undefined : this.deps.getRowHeight(node);
    const next = h !== undefined ? `${h}px` : '';
    if (rowEl.style.getPropertyValue('--st-row-height') === next) return false;
    if (next) rowEl.style.setProperty('--st-row-height', next);
    else rowEl.style.removeProperty('--st-row-height');
    return true;
  }

  private getEstimatedRowSlotHeight(node: RowNode<TData>, hasAutoHeight: boolean): number {
    const rowId = node.id;
    const base = this.baseRowHeight(node);
    const rowH = hasAutoHeight ? Math.max(base, this.measuredRowHeights.get(rowId) ?? base) : base;
    const detailH = this.deps.detail()?.expandedDetailHeight(rowId) ?? 0;
    return rowH + detailH;
  }

  /** Empties the height index (no rows: an overlay or skeleton rows show instead). */
  clearIndex(): void {
    this.index.build(0, () => this.currentRowHeightPx);
  }

  rebuildHeightIndex(rows: RowNode<TData>[]): void {
    const detail = this.deps.detail();
    // Forget measurements of rows that left the data (streaming data with new ids, replaced
    // data sets), so the caches stay bounded by the number of rows
    if (this.measuredRowHeights.size > rows.length || (detail?.measuredCount ?? 0) > rows.length) {
      const ids = new Set(rows.map((r) => r.id));
      for (const id of this.measuredRowHeights.keys()) {
        if (!ids.has(id)) this.measuredRowHeights.delete(id);
      }
      detail?.forgetRowsExcept(ids);
    }
    const hasAutoHeight = this.deps.hasAutoHeightColumns() && !this.deps.isCardMode();
    this.index.build(rows.length, (i) => this.getEstimatedRowSlotHeight(rows[i]!, hasAutoHeight));
  }

  syncAutoRowHeightsAndDetails(anchorScrollTop = this.deps.viewport.getBodyScrollTop()): void {
    // Cards have a fixed height
    const hasAutoHeight = this.deps.hasAutoHeightColumns() && !this.deps.isCardMode();
    const minHeight = this.currentRowHeightPx;
    const renderedRowIds = this.deps.renderedRowIds();

    if (hasAutoHeight) {
      // Wrapped text is as tall as its column is narrow: other widths, other heights
      const widthKey = this.columnWidthKey();
      if (widthKey !== this.measuredColumnWidthKey) {
        this.measuredRowHeights.clear();
        this.measuredColumnWidthKey = widthKey;
      }
    }

    if (hasAutoHeight && renderedRowIds.length > 0) {
      // Batched clear -> read -> write across the rows to measure (avoids per-row layout
      // thrash). A pooled row whose content and height inputs did not change since it was
      // measured keeps its measurement and its written height.
      const activeEntries: MeasuredRow<TData>[] = [];
      for (const rowId of renderedRowIds) {
        const entry = this.deps.rowPool.get(rowId);
        if (!entry || entry.linkedRows.length === 0) continue;
        if (!entry.heightDirty && this.measuredRowHeights.has(rowId)) continue;
        entry.heightDirty = false;
        activeEntries.push(entry);
        for (const rowEl of entry.linkedRows) {
          rowEl.style.height = '';
        }
      }
      // null: the row is not laid out (a hidden grid, e.g. in an inactive tab or a closed
      // dialog), so there is nothing to measure yet
      const measuredHeights: Array<number | null> = [];
      for (const entry of activeEntries) {
        let maxH = this.deps.getRowHeight(entry.node) ?? minHeight;
        let laidOut = false;
        for (const rowEl of entry.linkedRows) {
          const h = Math.ceil(Math.max(rowEl.offsetHeight, rowEl.scrollHeight));
          if (h > 0) laidOut = true;
          if (h > maxH) maxH = h;
        }
        measuredHeights.push(laidOut ? maxH : null);
      }
      for (let i = 0; i < activeEntries.length; i++) {
        const entry = activeEntries[i]!;
        const maxH = measuredHeights[i];
        if (maxH === null || maxH === undefined) {
          // Measure it on a render after the grid is shown, not at the row height minimum
          entry.heightDirty = true;
          continue;
        }
        this.measuredRowHeights.set(entry.rowId, maxH);
        if (entry.linkedRows.length > 1) {
          for (const rowEl of entry.linkedRows) {
            rowEl.style.height = `${maxH}px`;
          }
        }
      }
    }

    // The panels are observed from MasterDetailView.mount to MasterDetailView.teardown
    this.deps.detail()?.positionPanels();

    this.syncMeasuredHeightsToIndex(anchorScrollTop);
  }

  /** The displayed columns' widths, one key. */
  private columnWidthKey(): string {
    const zones = this.deps.getColumnsByZone();
    let key = '';
    for (const col of [...zones.left, ...zones.center, ...zones.right]) {
      key += `${col.colId}:${col.width},`;
    }
    return key;
  }

  /**
   * Feeds freshly measured row and detail heights back into the Fenwick tree, updates
   * virtual padding, and compensates `scrollTop` if rows strictly above the viewport top
   * changed size (preventing visible rows from jumping).
   */
  syncMeasuredHeightsToIndex(anchorScrollTop = this.deps.viewport.getBodyScrollTop()): void {
    const renderedVirtualRange = this.deps.renderedVirtualRange();
    if (!renderedVirtualRange.virtualized) return;
    const viewport = this.deps.viewport;
    const detail = this.deps.detail();
    const heightIndex = this.index;
    const hasAutoHeight = this.deps.hasAutoHeightColumns();
    let scrollAnchorDelta = 0;
    let anyChanged = false;
    // A viewport scrolled to the end should stay at the end when the measured rows turn out
    // taller or shorter than estimated (e.g. after jumping to the bottom with wrapped text)
    const viewportHeight = viewport.getBodyViewportHeight();
    const wasAtBottom =
      anchorScrollTop > 0 &&
      renderedVirtualRange.end >= heightIndex.getCount() &&
      anchorScrollTop >= heightIndex.getTotalHeight() - viewportHeight - 1;

    for (const rowId of this.deps.renderedRowIds()) {
      const entry = this.deps.rowPool.get(rowId);
      if (!entry) continue;
      const base = this.baseRowHeight(entry.node);
      const measuredRowH = hasAutoHeight
        ? Math.max(base, this.measuredRowHeights.get(rowId) ?? base)
        : base;
      const measuredDetailH = entry.expanded ? (detail?.detailHeight(rowId) ?? 0) : 0;
      const slotH = measuredRowH + measuredDetailH;
      const rowOffset = heightIndex.getRowOffset(entry.rowIdx);
      const delta = heightIndex.updateHeight(entry.rowIdx, slotH);
      if (delta !== 0) {
        anyChanged = true;
        if (rowOffset < anchorScrollTop + scrollAnchorDelta) {
          scrollAnchorDelta += delta;
        }
      }
    }

    if (!anyChanged) return;

    let nextTop: number | null = null;
    if (viewport.isPageScroll()) {
      // The page scrolls: the browser's own scroll anchoring keeps the visible rows in place
    } else if (wasAtBottom && !viewport.hasPendingScrollTop()) {
      nextTop = Math.max(0, heightIndex.getTotalHeight() - viewportHeight);
    } else if (scrollAnchorDelta !== 0 && anchorScrollTop > 0 && !viewport.hasPendingScrollTop()) {
      nextTop = Math.max(0, anchorScrollTop + scrollAnchorDelta);
    }

    const { start, end } = renderedVirtualRange;
    // A stretched body maps differently now that it is taller or shorter: lay the same rows
    // out again for the same row offset
    const wasStretched = viewport.isStretched();
    const stretch = viewport.currentStretch(true);
    const total = heightIndex.getTotalHeight();
    const contentTop = Math.min(
      Math.max(0, nextTop ?? anchorScrollTop),
      Math.max(0, total - viewportHeight),
    );
    const win = stretchWindow(
      heightIndex,
      {
        start,
        end,
        padTop: heightIndex.getRowOffset(start),
        padBottom: Math.max(0, total - heightIndex.getRowOffset(end)),
        clampedScrollTop: contentTop,
      },
      stretch,
      false,
    );
    viewport.setStretch(stretch);
    viewport.setZoneVirtualPadding(win.padTop, win.padBottom);
    // The padding is laid out for `win.scrollTop`: a stretched body goes there either way
    if (stretch || wasStretched) viewport.setBodyScrollTop(contentTop, win.scrollTop);
    else if (nextTop !== null) viewport.setBodyScrollTop(nextTop);

    // Reposition detail panels after padTop changes so their `top` matches spacer.offsetTop
    detail?.syncOffsets();
  }
}
