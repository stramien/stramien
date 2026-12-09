import type { GridOptions, RowModelType } from '../api/types.js';
import type { ServerSidePort } from './server-side-port.js';

/** What the near-end check reads and calls on the grid core. */
export interface RowsNearEndHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  getMode(): RowModelType;
  /** The server-side rows (the server-side module gives them), or null without them. */
  serverSide(): Pick<ServerSidePort, 'loadsMoreOnScroll' | 'loadMoreRows'> | null;
  emitRowsNearEnd(lastVisibleRowIndex: number, rowCount: number): void;
  isDestroyed(): boolean;
}

/**
 * The last visible row as the grid core takes it: near the end it loads more server rows (the
 * server-side module's rows loaded on scroll), or fires `rowsNearEnd` for client-side rows,
 * once per row count.
 */
export class RowsNearEnd<TData> {
  /** Row count `onRowsNearEnd` last fired for (-1: not fired since the data was set). */
  private rowsNearEndFiredCount = -1;

  constructor(private readonly host: RowsNearEndHost<TData>) {}

  /** Lets `rowsNearEnd` fire again for the current row count (new data was set). */
  resetRowsNearEnd(): void {
    this.rowsNearEndFiredCount = -1;
  }

  /**
   * The last visible row changed: loads more server rows near the end, or fires `rowsNearEnd`
   * for client-side rows (once per row count).
   */
  handleVisibleRowsEnd(lastVisibleRowIndex: number, rowCount: number): void {
    if (this.host.isDestroyed()) return;
    const options = this.host.options();
    const threshold = Math.max(0, Math.floor(options.rowsNearEndThreshold ?? 10));
    const serverSide = this.host.serverSide();
    if (serverSide?.loadsMoreOnScroll()) {
      if (lastVisibleRowIndex >= rowCount - 1 - threshold) serverSide.loadMoreRows();
      return;
    }
    if (options.pagination || this.host.getMode() !== 'clientSide') return;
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
