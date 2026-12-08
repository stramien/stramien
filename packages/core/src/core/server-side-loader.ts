import type {
  CursorDatasource,
  FilterModel,
  GridOptions,
  PaginationState,
  RowModelType,
  ServerSideDatasource,
  SortModelItem,
} from '../api/types.js';
import type { Translate } from '../i18n/locale-text.js';
import type { DomRenderer } from '../renderer/dom-renderer.js';

/** What the server-side loader shows on screen: the loading states and the rows. */
export type ServerSideView = Pick<
  DomRenderer<unknown>,
  | 'setLoadingState'
  | 'setLoadingMore'
  | 'setLoadMoreError'
  | 'renderBody'
  | 'renderAll'
  | 'renderDataUpdate'
  | 'resetBodyScroll'
  | 'scheduleVisibleEndCheck'
>;

/** The row model as the server-side loader reads and fills it. */
export interface ServerSideRows<TData> {
  getMode(): RowModelType;
  getPaginationState(): PaginationState;
  /** The rows loaded so far. */
  loadedCount(): number;
  /**
   * Replaces the rows with a page from the server (the grid adds `getRowId` and the selected
   * ids).
   */
  setServerPage(
    rows: TData[],
    totalRows: number,
    distinctValues: Record<string, string[]> | undefined,
  ): void;
  /**
   * Adds rows after the ones loaded so far (the grid adds `getRowId` and the selected ids).
   * `totalRows` left out counts only the rows loaded.
   */
  appendServerRows(
    rows: TData[],
    distinctValues: Record<string, string[]> | undefined,
    totalRows?: number,
  ): void;
}

/** What the server-side loader needs from the grid. */
export interface ServerSideHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  /** Copies of the sort, filter and search a request is made for. */
  getRequestModels(): {
    sortModel: SortModelItem[];
    filterModel: FilterModel;
    quickFilterText: string;
  };
  rows: ServerSideRows<TData>;
  /** Drops the undo history: its steps belong to rows that were replaced. */
  clearUndo(): void;
  /** The renderer (read on every call: the loader is built before it). */
  getView(): ServerSideView;
  isLoading(): boolean;
  /** Sets the loading state; `error` left out keeps the error message. */
  setLoading(loading: boolean, error?: string | null): void;
  /**
   * After rows were taken in: syncs the selection and expansion, the inferred columns and the
   * row number width. Returns whether the columns moved, so everything must render.
   */
  afterRowsChanged(): boolean;
  emitModelUpdated(): void;
  emitRowsNearEnd(lastVisibleRowIndex: number, rowCount: number): void;
  isDestroyed(): boolean;
  t: Translate;
}

/**
 * Server-side rows: the datasource, its first page or block, the rows loaded on scroll after
 * it (cursor pages, or offset blocks without pagination), and the abort signal and sequence
 * number that drop responses for an older query. Also tracks when `rowsNearEnd` last fired
 * for client-side rows.
 */
export class ServerSideLoader<TData> {
  private serverDatasource: ServerSideDatasource<TData> | CursorDatasource<TData> | null = null;
  /** Cursor datasource: where the next page starts, and its loading state. */
  private cursorNext: string | null = null;
  private cursorHasMore = false;
  /**
   * The request for more rows on scroll in flight: a next cursor page, or a next block of an
   * offset datasource without pagination.
   */
  private loadingMore = false;
  private loadMoreController: AbortController | null = null;
  /** Offset datasource without pagination: the `startRow` of the next block, and whether one follows. */
  private offsetNextRow = 0;
  private offsetHasMore = false;
  private activeAbortController: AbortController | null = null;
  private serverRequestSeq = 0;
  /** Row count `onRowsNearEnd` last fired for (-1: not fired since the data was set). */
  private rowsNearEndFiredCount = -1;

  constructor(private readonly host: ServerSideHost<TData>) {}

  /** The datasource in use (`serverSideDatasource`), or null. */
  get datasource(): ServerSideDatasource<TData> | CursorDatasource<TData> | null {
    return this.serverDatasource;
  }

  set datasource(value: ServerSideDatasource<TData> | CursorDatasource<TData> | null) {
    this.serverDatasource = value;
  }

  /** Lets `rowsNearEnd` fire again for the current row count (new data was set). */
  resetRowsNearEnd(): void {
    this.rowsNearEndFiredCount = -1;
  }

  /**
   * Whether more rows follow on scroll: a cursor datasource's next page or an offset
   * datasource's next block. Null when the rows do not load on scroll.
   */
  scrollHasMore(): boolean | null {
    if (this.isCursorSource()) return this.cursorHasMore;
    if (this.isOffsetScrollSource()) return this.offsetHasMore;
    return null;
  }

  /** Whether the rows come from a cursor datasource (`getRowsAfter`). */
  isCursorSource(): boolean {
    return (
      this.host.rows.getMode() === 'serverSide' &&
      this.serverDatasource !== null &&
      'getRowsAfter' in this.serverDatasource
    );
  }

  /** Whether the rows come from an offset datasource (`getRows`) without pagination. */
  isOffsetScrollSource(): boolean {
    return (
      this.host.rows.getMode() === 'serverSide' &&
      this.serverDatasource !== null &&
      !('getRowsAfter' in this.serverDatasource) &&
      !this.host.rows.getPaginationState().enabled
    );
  }

  /** Whether scrolling near the end loads more rows from the server. */
  loadsMoreOnScroll(): boolean {
    return this.isCursorSource() || this.isOffsetScrollSource();
  }

  /** Loads the next cursor page or offset block, when one follows and none is loading. */
  loadMoreRows(): void {
    if (this.isCursorSource()) void this.fetchCursorPage(false);
    else if (this.isOffsetScrollSource()) void this.fetchOffsetBlock();
  }

  /**
   * Offset datasource without pagination: what a block from `startRow`, asked with `requested`
   * rows, says about the rows after it. A block shorter than asked (or empty) ends the list,
   * as does reaching `totalRows`. At the end, the total is the rows loaded, so the grid never
   * counts rows it cannot reach.
   */
  private offsetBlockEnd(
    startRow: number,
    requested: number,
    received: number,
    totalRows: number,
  ): { nextRow: number; hasMore: boolean; total: number } {
    // The next block starts where this one ended on the server, not at the loaded row count:
    // rows dropped as already loaded (same id) must not make the grid ask the same block again
    const nextRow = startRow + received;
    const hasMore = received > 0 && received >= requested && nextRow < totalRows;
    // A total of 0 makes the row model count the rows it holds
    return { nextRow, hasMore, total: hasMore ? totalRows : 0 };
  }

  /** The rows an offset datasource without pagination is asked for at once. */
  private offsetBlockSize(): number {
    return Math.max(50, this.host.rows.getPaginationState().pageSize);
  }

  /**
   * Offset datasource without pagination: loads the block after the rows loaded so far
   * (`startRow` is where the previous block ended). A failed block keeps the loaded rows and
   * offers to try again; a block for an older query is dropped.
   */
  private async fetchOffsetBlock(): Promise<void> {
    const ds = this.serverDatasource as ServerSideDatasource<TData> | null;
    if (this.host.isDestroyed() || !ds || !this.isOffsetScrollSource()) return;
    if (this.loadingMore || !this.offsetHasMore || this.host.isLoading()) return;

    const view = this.host.getView();
    const controller = new AbortController();
    this.loadMoreController = controller;
    const seq = this.serverRequestSeq;
    const pageSize = this.offsetBlockSize();
    const startRow = this.offsetNextRow;

    this.loadingMore = true;
    view.setLoadMoreError(null);
    view.setLoadingMore(true);

    const stale = () =>
      this.host.isDestroyed() || seq !== this.serverRequestSeq || controller.signal.aborted;
    // Guarded like the first block: rendering and events come after, so an error in an app's
    // event handler is not shown as a load error with Retry.
    try {
      const models = this.host.getRequestModels();
      const res = await ds.getRows({
        startRow,
        endRow: startRow + pageSize,
        page: Math.floor(startRow / pageSize),
        pageSize,
        sortModel: models.sortModel,
        filterModel: models.filterModel,
        quickFilterText: models.quickFilterText,
        signal: controller.signal,
      });
      if (stale()) return;
      const end = this.offsetBlockEnd(startRow, pageSize, res.rows.length, res.totalRows);
      this.host.rows.appendServerRows(res.rows, res.distinctValues, end.total);
      // Taken in only once the rows are, so a bad response retries the same block
      this.offsetNextRow = end.nextRow;
      this.offsetHasMore = end.hasMore;
    } catch (err) {
      if (stale()) return;
      this.loadingMore = false;
      view.setLoadingMore(false);
      view.setLoadMoreError(err instanceof Error ? err.message : this.host.t('loadError'));
      return;
    }
    this.loadMoreController = null;
    this.loadingMore = false;
    view.setLoadingMore(false);
    this.renderServerRows();
    // A block shorter than the viewport: check again whether the end is still in view
    view.scheduleVisibleEndCheck();
    this.host.emitModelUpdated();
  }

  /**
   * Cursor datasource: loads the first page (`reset`, after a sort, filter or search change)
   * or the next one. A failed first page shows the error overlay; a failed later page keeps
   * the loaded rows and offers to try again. Responses for an older query are dropped.
   */
  private async fetchCursorPage(reset: boolean): Promise<void> {
    const ds = this.serverDatasource as CursorDatasource<TData> | null;
    if (this.host.isDestroyed() || !ds || !this.isCursorSource()) return;
    if (!reset && (this.loadingMore || !this.cursorHasMore || this.host.isLoading())) return;

    const view = this.host.getView();
    if (reset) {
      this.activeAbortController?.abort();
      this.loadMoreController?.abort();
      this.loadMoreController = null;
      this.loadingMore = false;
    }
    const controller = new AbortController();
    if (reset) this.activeAbortController = controller;
    else this.loadMoreController = controller;
    const seq = reset ? ++this.serverRequestSeq : this.serverRequestSeq;
    const cursor = reset ? null : this.cursorNext;

    if (reset) {
      this.host.setLoading(true, null);
      view.setLoadMoreError(null);
      view.setLoadingState(true);
    } else {
      this.loadingMore = true;
      view.setLoadMoreError(null);
      view.setLoadingMore(true);
    }

    const stale = () =>
      this.host.isDestroyed() || seq !== this.serverRequestSeq || controller.signal.aborted;
    // The request and taking in its rows are guarded: a failed request or a bad response is a
    // load error. Rendering and events come after, so that an error in an app's event handler
    // is not shown as a load error with Retry.
    let res: Awaited<ReturnType<CursorDatasource<TData>['getRowsAfter']>>;
    try {
      const models = this.host.getRequestModels();
      res = await ds.getRowsAfter({
        cursor,
        pageSize: Math.max(1, this.host.options().paginationPageSize ?? 50),
        sortModel: models.sortModel,
        filterModel: models.filterModel,
        quickFilterText: models.quickFilterText,
        signal: controller.signal,
      });
      if (stale()) return;
      if (reset) {
        this.host.rows.setServerPage(res.rows, res.rows.length, res.distinctValues);
        // A new first page: undo steps for the old rows would write stale values. Cleared only
        // once the rows are taken in, so a bad response keeps the history of the rows shown.
        this.host.clearUndo();
      } else {
        this.host.rows.appendServerRows(res.rows, res.distinctValues);
      }
    } catch (err) {
      if (stale()) return;
      const message = err instanceof Error ? err.message : this.host.t('loadError');
      if (reset) {
        this.host.setLoading(false, message);
        view.renderBody();
      } else {
        this.loadingMore = false;
        view.setLoadingMore(false);
        view.setLoadMoreError(message);
      }
      return;
    }
    this.cursorNext = res.nextCursor ?? null;
    this.cursorHasMore = res.hasMore ?? (res.nextCursor !== null && res.nextCursor !== undefined);
    // An empty page ends the list, even if the server says there is more (no endless loop)
    if (res.rows.length === 0) this.cursorHasMore = false;
    if (reset) {
      this.host.setLoading(false);
      // New results start at the top, not where the previous ones were scrolled to
      view.resetBodyScroll();
    } else {
      this.loadingMore = false;
      view.setLoadingMore(false);
    }
    this.renderServerRows();
    // A page shorter than the viewport: check again whether the end is still in view
    this.rowsNearEndFiredCount = -1;
    view.scheduleVisibleEndCheck();
    this.host.emitModelUpdated();
  }

  /**
   * Ends the server requests in flight: aborts their signals and makes any late response
   * stale, so rows from a datasource or row model that is no longer in use never land. The
   * loading state of those requests (the overlay, the loading bar) is cleared with them.
   */
  invalidateServerRequests(): void {
    this.activeAbortController?.abort();
    this.activeAbortController = null;
    this.loadMoreController?.abort();
    this.loadMoreController = null;
    this.serverRequestSeq++;
    if (this.host.isDestroyed()) return;
    const view = this.host.getView();
    if (this.loadingMore) {
      this.loadingMore = false;
      view.setLoadingMore(false);
    }
    // A Retry for a next page of the old datasource has nothing left to retry
    view.setLoadMoreError(null);
    // The loading option of the app stays; only the loading of the requests ends
    const loading = Boolean(this.host.options().loading);
    if (this.host.isLoading() !== loading) {
      this.host.setLoading(loading);
      view.setLoadingState(loading);
    }
  }

  /**
   * Loads the rows of the datasource from the start: the current page with pagination, else
   * the first block (or cursor page) of the rows loaded on scroll.
   */
  async fetchServerSideRows(): Promise<void> {
    if (
      this.host.isDestroyed() ||
      this.host.rows.getMode() !== 'serverSide' ||
      !this.serverDatasource
    ) {
      return;
    }
    if ('getRowsAfter' in this.serverDatasource) {
      await this.fetchCursorPage(true);
      return;
    }

    const view = this.host.getView();
    this.activeAbortController?.abort();
    // A next block for the old query has nothing to add to the new rows
    this.loadMoreController?.abort();
    this.loadMoreController = null;
    if (this.loadingMore) {
      this.loadingMore = false;
      view.setLoadingMore(false);
    }
    view.setLoadMoreError(null);
    this.offsetHasMore = false;
    const controller = new AbortController();
    this.activeAbortController = controller;
    const seq = ++this.serverRequestSeq;

    const pagination = this.host.rows.getPaginationState();
    const pageSize = pagination.enabled ? pagination.pageSize : this.offsetBlockSize();
    const startRow = pagination.enabled ? pagination.currentPage * pageSize : 0;
    const endRow = startRow + pageSize;
    // Rows loaded on scroll past the first block: their scroll position means nothing for the
    // new first block. A list that fits in one block keeps its place (a refresh, say).
    const loadedOnScroll = !pagination.enabled && this.host.rows.loadedCount() > pageSize;

    this.host.setLoading(true, null);
    view.setLoadingState(true);

    const stale = () =>
      this.host.isDestroyed() || seq !== this.serverRequestSeq || controller.signal.aborted;
    // The request and taking in its rows are guarded: a failed request or a bad response is a
    // load error. Rendering and events come after, so that an error in an app's event handler
    // is not shown as a load error with Retry.
    try {
      const models = this.host.getRequestModels();
      const res = await (this.serverDatasource as ServerSideDatasource<TData>).getRows({
        startRow,
        endRow,
        // Without pagination this is block 0; currentPage may be left over from paging
        page: pagination.enabled ? pagination.currentPage : 0,
        pageSize,
        sortModel: models.sortModel,
        filterModel: models.filterModel,
        quickFilterText: models.quickFilterText,
        signal: controller.signal,
      });
      if (stale()) return;
      // Without pagination this is the first block of rows loaded on scroll
      const end = pagination.enabled
        ? null
        : this.offsetBlockEnd(0, pageSize, res.rows.length, res.totalRows);
      this.host.rows.setServerPage(
        res.rows,
        end ? Math.max(end.total, res.rows.length) : res.totalRows,
        res.distinctValues,
      );
      if (end) {
        this.offsetNextRow = end.nextRow;
        this.offsetHasMore = end.hasMore;
      }
      // Fresh rows from the server: undo steps for the old ones would write stale values.
      // Cleared only once the rows are taken in, so a bad response keeps the history.
      this.host.clearUndo();
    } catch (err) {
      if (stale()) return;
      this.host.setLoading(false, err instanceof Error ? err.message : this.host.t('loadError'));
      view.renderBody();
      return;
    }

    this.host.setLoading(false, null);
    // New rows start at the top, not where blocks loaded on scroll were scrolled to
    if (loadedOnScroll) view.resetBodyScroll();
    this.renderServerRows();
    // A first block shorter than the viewport: check whether the end is already in view
    view.scheduleVisibleEndCheck();
    this.host.emitModelUpdated();
  }

  /**
   * Renders rows taken in from the server, after the grid synced the selection, expansion and
   * columns to them. New inferred columns, or a row number column that widens with the row
   * count, move every column, so those render everything.
   */
  private renderServerRows(): void {
    const view = this.host.getView();
    if (this.host.afterRowsChanged()) view.renderAll();
    else view.renderDataUpdate();
  }

  /**
   * The last visible row changed: loads more server rows near the end, or fires `rowsNearEnd`
   * for client-side rows (once per row count).
   */
  handleVisibleRowsEnd(lastVisibleRowIndex: number, rowCount: number): void {
    if (this.host.isDestroyed()) return;
    const options = this.host.options();
    const threshold = Math.max(0, Math.floor(options.rowsNearEndThreshold ?? 10));
    if (this.loadsMoreOnScroll()) {
      if (lastVisibleRowIndex >= rowCount - 1 - threshold) this.loadMoreRows();
      return;
    }
    if (options.pagination || this.host.rows.getMode() !== 'clientSide') return;
    if (lastVisibleRowIndex < rowCount - 1 - threshold) {
      // Scrolled away from the end: coming back fires again (say, after a failed load)
      this.rowsNearEndFiredCount = -1;
      return;
    }
    if (rowCount === this.rowsNearEndFiredCount) return;
    this.rowsNearEndFiredCount = rowCount;
    this.host.emitRowsNearEnd(lastVisibleRowIndex, rowCount);
  }
}
