import type { CursorDatasource, ServerSideDatasource } from '../api/types.js';

/**
 * A datasource of server-side rows. Of any row type: the port is part of CoreFeature, which
 * modules written once for every row type give (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
export type AnyServerSideDatasource = ServerSideDatasource<any> | CursorDatasource<any>;

/**
 * Server-side rows (`rowModelType: 'serverSide'`, `serverSideDatasource`) as the grid core
 * calls them: the datasource in use, its first page or block after a sort, filter, search,
 * page or option change, the rows loaded on scroll after it, and ending the requests in
 * flight. The server-side module (features/server-side.ts) gives it; without that module
 * GridCore.serverSide is null and the server-side row model loads no rows.
 */
export interface ServerSidePort {
  /** The datasource in use (`serverSideDatasource`), or null. */
  datasource: AnyServerSideDatasource | null;
  /** Whether the rows come from a cursor datasource (`getRowsAfter`). */
  isCursorSource(): boolean;
  /**
   * Whether more rows follow on scroll: a cursor datasource's next page or an offset
   * datasource's next block. Null when the rows do not load on scroll.
   */
  scrollHasMore(): boolean | null;
  /** Whether scrolling near the end loads more rows from the server. */
  loadsMoreOnScroll(): boolean;
  /** Loads the next cursor page or offset block, when one follows and none is loading. */
  loadMoreRows(): void;
  /**
   * Ends the server requests in flight: aborts their signals and makes any late response
   * stale, and clears their loading state.
   */
  invalidateServerRequests(): void;
  /**
   * Loads the rows of the datasource from the start: the current page with pagination, else
   * the first block (or cursor page) of the rows loaded on scroll.
   */
  fetchServerSideRows(): Promise<void>;
}
