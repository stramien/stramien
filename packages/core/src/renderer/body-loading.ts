import type { ResolvedColDef } from '../api/types.js';
import type { ColumnZones } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { RendererContext } from './renderer-context.js';

/**
 * What the body's loading states need from the grid. DomRenderer creates and places the
 * elements in its shell, and BodyView shows and hides the overlay and the progress bar; these
 * only fill them.
 */
export interface BodyLoadingDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getDisplayedRows'
    | 'getErrorMessage'
    | 'getNoRowsMessage'
    | 'getNoMatchingRowsMessage'
    | 'onRetryLoadMore'
    | 'onRetryServerSide'
    | 'onClearAllFilters'
  > {
  surfaceEl: HTMLElement;
  bodyViewportEl: HTMLElement;
  /** The message over an empty body (`.st-overlay`). */
  overlayEl: HTMLElement;
  /** The progress bar at the top of the grid (`.st-loading-bar`). */
  loadingBarEl: HTMLElement;
  /** Holds the body rows (inside the horizontal scroller). */
  bodyCenterInnerEl: HTMLElement;
  rowHeightPx: () => number;
  isCardMode: () => boolean;
  /** Cards per line of the gallery layout. */
  galleryCols: () => number;
  /** Renders the body again (the rows, or the overlay of an empty body). */
  renderBody: () => void;
}

/**
 * The body while it has no rows to show, or while more load: the skeleton rows, the
 * "Loading…", error and no-rows overlays, the progress bar and the failed-next-page bar of a
 * cursor datasource. BodyView decides which state the body is in; this builds it.
 */
export class BodyLoadingStates<TData> {
  /** Placeholder rows shown while loading (`loadingSkeleton`). */
  private skeletonEls: HTMLElement[] = [];
  /** Cursor datasource: the "could not load more" bar. */
  private loadMoreErrorEl: HTMLDivElement | null = null;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: BodyLoadingDeps<TData>,
  ) {}

  /**
   * Shows the overlay with `nodes`. It is a row with one cell, so that inside the grid (role
   * grid) its text and buttons sit where ARIA allows them.
   */
  private showOverlay(...nodes: Node[]): void {
    const { overlayEl } = this.deps;
    overlayEl.hidden = false;
    overlayEl.setAttribute('role', 'row');
    const cell = document.createElement('div');
    cell.className = 'st-overlay-cell';
    cell.setAttribute('role', 'gridcell');
    cell.append(...nodes);
    overlayEl.replaceChildren(cell);
  }

  /** The error overlay, with a button that retries the server-side load. */
  showError(errorMessage: string): void {
    const msg = document.createElement('span');
    msg.textContent = errorMessage;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'st-btn st-btn-primary';
    retryBtn.textContent = this.ctx.t('retry');
    retryBtn.addEventListener('click', () => this.deps.onRetryServerSide());
    this.showOverlay(msg, retryBtn);
  }

  /** The skeleton rows instead of an overlay (`loadingSkeleton`). */
  showSkeleton(zones: ColumnZones<TData>): void {
    this.deps.overlayEl.hidden = true;
    this.renderSkeletonRows(zones);
  }

  /** The "Loading…" overlay. */
  showLoadingText(): void {
    const msg = document.createElement('span');
    msg.textContent = this.ctx.t('loading');
    this.showOverlay(msg);
  }

  /**
   * The no-rows overlay. With rows that the filters hide (`totalRows` > 0), it says so and
   * offers to clear the filters.
   */
  showNoRows(totalRows: number): void {
    const msg = document.createElement('span');
    msg.textContent =
      totalRows > 0 ? this.deps.getNoMatchingRowsMessage() : this.deps.getNoRowsMessage();
    if (totalRows === 0) {
      this.showOverlay(msg);
      return;
    }
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'st-btn';
    clearBtn.textContent = this.ctx.t('clearFilters');
    clearBtn.addEventListener('click', () => this.deps.onClearAllFilters());
    this.showOverlay(msg, clearBtn);
  }

  /**
   * `loadingSkeleton`: grey placeholder rows, shaped like the columns (pinned ones too), while the
   * first rows load. Hidden from screen readers, which get the "Loading…" text instead.
   * `append` adds a few at the end of the rows instead (the next page of a cursor datasource).
   */
  private renderSkeletonRows(zones: ColumnZones<TData>, append = false): void {
    this.removeSkeletonRows();
    const { deps } = this;
    const rowHeightPx = deps.rowHeightPx();
    const cardMode = deps.isCardMode();
    const viewportH = deps.bodyViewportEl.clientHeight || 0;
    const count = append
      ? 3
      : cardMode
        ? deps.galleryCols() * 2
        : Math.min(14, Math.max(5, Math.ceil(viewportH / Math.max(1, rowHeightPx))));
    // The same segments as a body row (see BodyView.createPooledRow)
    const pinned = zones.left.length > 0 || zones.right.length > 0;
    const parts: Array<[ResolvedColDef<TData, unknown>[], string | null]> = pinned
      ? [
          [zones.left, 'st-row-pinned-left'],
          [zones.center, 'st-row-center'],
          [zones.right, 'st-row-pinned-right'],
        ]
      : [[zones.center, null]];
    for (let r = 0; r < count; r++) {
      const row = document.createElement('div');
      row.className = 'st-row st-skeleton-row';
      row.setAttribute('aria-hidden', 'true');
      // Cards take their height from the card CSS
      if (!cardMode) row.style.height = `${rowHeightPx}px`;
      for (const [cols, segmentClass] of parts) {
        if (cols.length === 0) continue;
        let container: HTMLElement = row;
        if (segmentClass) {
          container = document.createElement('div');
          container.className = segmentClass;
          row.appendChild(container);
        }
        cols.forEach((col, i) => {
          const cell = document.createElement('div');
          cell.className = 'st-cell';
          cell.style.width = `${col.width}px`;
          if (!isUtilityColumn(col)) {
            const bar = document.createElement('span');
            bar.className = 'st-skeleton-bar';
            // Varied widths look like text rather than a pattern
            bar.style.width = `${40 + ((r * 7 + i * 13) % 45)}%`;
            cell.appendChild(bar);
          }
          container.appendChild(cell);
        });
      }
      deps.bodyCenterInnerEl.appendChild(row);
      this.skeletonEls.push(row);
    }
    if (!append) {
      // A row with one cell, as in the overlay: the rowgroup may hold only rows
      const sr = document.createElement('div');
      sr.className = 'st-sr-only';
      sr.setAttribute('role', 'row');
      const cell = document.createElement('div');
      cell.setAttribute('role', 'gridcell');
      cell.textContent = this.ctx.t('loading');
      sr.appendChild(cell);
      deps.bodyCenterInnerEl.appendChild(sr);
      this.skeletonEls.push(sr);
    }
    deps.surfaceEl.setAttribute('aria-busy', 'true');
  }

  removeSkeletonRows(): void {
    if (this.skeletonEls.length === 0) return;
    for (const el of this.skeletonEls) el.remove();
    this.skeletonEls = [];
    this.deps.surfaceEl.removeAttribute('aria-busy');
  }

  /** Cursor datasource: the progress bar while the next page loads. */
  setLoadingMore(loading: boolean): void {
    this.deps.loadingBarEl.hidden = !loading;
  }

  /**
   * Cursor datasource: a failed next page. The loaded rows stay; a bar at the bottom of the
   * body says what went wrong and offers to try again. `null` removes it.
   */
  setLoadMoreError(message: string | null): void {
    if (!message) {
      this.loadMoreErrorEl?.remove();
      this.loadMoreErrorEl = null;
      return;
    }
    if (!this.loadMoreErrorEl) {
      this.loadMoreErrorEl = document.createElement('div');
      this.loadMoreErrorEl.className = 'st-load-more-error';
      this.loadMoreErrorEl.setAttribute('role', 'alert');
      this.deps.surfaceEl.appendChild(this.loadMoreErrorEl);
    }
    const el = this.loadMoreErrorEl;
    el.replaceChildren();
    const msg = document.createElement('span');
    msg.textContent = message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'st-btn st-btn-primary';
    retry.textContent = this.ctx.t('retry');
    retry.addEventListener('click', () => {
      this.setLoadMoreError(null);
      this.deps.onRetryLoadMore();
    });
    el.append(msg, retry);
    const offset = Math.max(
      0,
      this.deps.surfaceEl.getBoundingClientRect().bottom -
        this.deps.bodyViewportEl.getBoundingClientRect().bottom,
    );
    el.style.bottom = `${Math.round(offset) + 10}px`;
  }

  setLoadingState(loading: boolean): void {
    const rows = this.deps.getDisplayedRows();
    if (rows.length > 0 && !this.deps.getErrorMessage()) {
      this.deps.loadingBarEl.hidden = !loading;
    } else {
      this.deps.renderBody();
    }
  }
}
