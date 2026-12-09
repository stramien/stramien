import type {
  GridApi,
  GridOptions,
  RowDataTransaction,
  RowDataTransactionResult,
  RowNode,
} from '../api/types.js';
import type { ColumnController } from '../columns/column-controller.js';
import type { RowModel } from '../pipeline/row-model.js';
import type { CellChangePatch } from '../renderer/dom-renderer.js';
import type { PatchedRows } from '../selection/selection-controller.js';
import { type CellSnapshot, computeCellChanges, snapshotCellValues } from './cell-diff.js';

/** What row data transactions need from the grid. */
export interface TransactionHost<TData> {
  /** The row model (read on every call). */
  rows(): Pick<
    RowModel<TData>,
    'getMode' | 'planTransaction' | 'patchRows' | 'getAllNodes' | 'getNodeById' | 'setRowData'
  >;
  /** The column controller (read on every call): the columns a data change is diffed over. */
  columns(): Pick<ColumnController<TData>, 'getAllColumns'>;
  /**
   * The current options; `rowData` is written back to them. A transaction that patches the
   * rows in place sets it to an array built on the first read (see setRowDataOnRead).
   */
  options(): GridOptions<TData>;
  getApi(): GridApi<TData>;
  isDestroyed(): boolean;
  /** The ids of the selected rows, kept on the rows a transaction rebuilds. */
  selectedIds(): ReadonlySet<string>;
  /** Find counts these rows again on the next recompute and keeps the counts of the others. */
  markFindDirty(ids: ReadonlySet<string>): void;
  /** Drops the cached find counts of dirty rows a recompute did not count. */
  settleFindDirty(): void;
  /**
   * Filters, sorts, groups and renders the changed rows again (see the grid's method).
   * `patchedRows`: the rows a transaction patched in place removed and added, so selection is
   * synced for those rows only.
   */
  recomputeDataOnly(changes: Map<string, CellChangePatch>, patchedRows?: PatchedRows<TData>): void;
}

/**
 * Sets `options.rowData` to the data of `nodes` without copying every row now: the array is
 * built on the first read, and that same array is returned by every read after it. Assigning
 * `rowData` replaces it. `nodes` must be the row model's array as the transaction left it:
 * the row model replaces that array instead of changing it, and a row's data changes only in
 * a later transaction, which sets `rowData` again. So a read gives the rows the eager copy
 * gave, and one changed row costs about the same in a large data set as in a small one. A
 * spread of the options (updateOptions) reads it, and the copy holds a plain array.
 */
function setRowDataOnRead<TData>(
  options: GridOptions<TData>,
  nodes: readonly RowNode<TData>[],
): void {
  const settle = (rowData: TData[] | undefined): void => {
    Object.defineProperty(options, 'rowData', {
      value: rowData,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  };
  Object.defineProperty(options, 'rowData', {
    enumerable: true,
    configurable: true,
    get(): TData[] {
      const rowData = nodes.map((n) => n.data);
      settle(rowData);
      return rowData;
    },
    set(rowData: TData[] | undefined) {
      settle(rowData);
    },
  });
}

/**
 * `applyTransaction`, the `applyTransactionAsync` queue and the cell snapshots every data
 * change is diffed against.
 */
export class TransactionQueue<TData> {
  /** `applyTransactionAsync` queue, and the timer that applies it. */
  private asyncQueue: Array<{
    tx: RowDataTransaction<TData>;
    callback?: (result: RowDataTransactionResult<TData>) => void;
  }> = [];
  private asyncTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onAsyncVisibilityChange = () => {
    if (document.visibilityState === 'visible') this.flush();
  };

  constructor(private readonly host: TransactionHost<TData>) {}

  /** The cell values of `nodes` (every row by default), to diff after a data change. */
  snapshotCells(
    nodes: readonly RowNode<TData>[] = this.host.rows().getAllNodes(),
  ): CellSnapshot<TData> {
    return snapshotCellValues(nodes, this.host.columns().getAllColumns(), this.host.getApi());
  }

  /**
   * The cells (and rows) of `nodes` (every row by default) whose values differ from the
   * snapshot (see `computeCellChanges`).
   */
  cellChanges(
    prevSnapshot: CellSnapshot<TData>,
    nodes: readonly RowNode<TData>[] = this.host.rows().getAllNodes(),
  ): Map<string, CellChangePatch> {
    return computeCellChanges(
      prevSnapshot,
      nodes,
      this.host.columns().getAllColumns(),
      this.host.getApi(),
      this.host.options().enableCellChangeFlash,
    );
  }

  /** `applyTransactionAsync`: queues the transaction and starts the timer that applies it. */
  enqueue(
    tx: RowDataTransaction<TData>,
    callback?: (result: RowDataTransactionResult<TData>) => void,
  ): void {
    if (this.host.isDestroyed()) return;
    this.asyncQueue.push({ tx, callback });
    this.scheduleAsyncFlush();
  }

  /**
   * Merges queued transactions into one: per row id, the last change wins (an add then a
   * remove cancel out; a remove or update then an add replaces an existing row and adds a
   * missing one). Null when they cannot merge: without `getRowId`, or with `addIndex`.
   */
  private mergeTransactions(txs: RowDataTransaction<TData>[]): RowDataTransaction<TData> | null {
    const getRowId = this.host.options().getRowId;
    if (!getRowId || txs.some((t) => t.addIndex !== undefined)) return null;
    type Op = { kind: 'add' | 'update' | 'remove'; data: TData };
    const ops = new Map<string, Op>();
    const idOf = (data: TData, index: number) => String(getRowId({ data, index }));
    for (const tx of txs) {
      // The order applyTransaction applies a transaction in
      (tx.remove ?? []).forEach((data, i) => {
        const id = idOf(data, i);
        if (ops.get(id)?.kind === 'add') ops.delete(id);
        else ops.set(id, { kind: 'remove', data });
      });
      (tx.update ?? []).forEach((data, i) => {
        const id = idOf(data, i);
        const prev = ops.get(id)?.kind;
        if (prev === 'remove') return;
        ops.set(id, { kind: prev === 'add' ? 'add' : 'update', data });
      });
      (tx.add ?? []).forEach((data, i) => {
        const id = idOf(data, i);
        const prev = ops.get(id)?.kind;
        // Removed (or updated) and added again: an existing row is replaced in place. A row
        // the grid does not have is added, as applying the transactions one by one would.
        const replaces =
          (prev === 'remove' || prev === 'update') &&
          this.host.rows().getNodeById(id) !== undefined;
        ops.set(id, { kind: replaces ? 'update' : 'add', data });
      });
    }
    const pick = (kind: Op['kind']) =>
      [...ops.values()].filter((op) => op.kind === kind).map((op) => op.data);
    return { add: pick('add'), update: pick('update'), remove: pick('remove') };
  }

  private scheduleAsyncFlush(): void {
    if (this.asyncTimer !== null) return;
    const wait = Math.max(0, this.host.options().asyncTransactionWaitMillis ?? 50);
    this.asyncTimer = setTimeout(() => {
      this.asyncTimer = null;
      if (document.visibilityState === 'hidden') {
        // Hold the queue while nobody sees it; apply it when the page shows again
        document.addEventListener('visibilitychange', this.onAsyncVisibilityChange);
        return;
      }
      this.flush();
    }, wait);
  }

  /** Drops the queued transactions and stops the timer. */
  clear(): void {
    if (this.asyncTimer !== null) clearTimeout(this.asyncTimer);
    this.asyncTimer = null;
    this.asyncQueue = [];
    document.removeEventListener('visibilitychange', this.onAsyncVisibilityChange);
  }

  /** `flushAsyncTransactions`: applies the queued transactions now. */
  flush(): void {
    const queue = this.asyncQueue;
    this.clear();
    if (this.host.isDestroyed() || queue.length === 0) return;
    const api = this.host.getApi();
    const merged = this.mergeTransactions(queue.map((q) => q.tx));
    if (merged) {
      const result = api.applyTransaction(merged);
      for (const q of queue) q.callback?.(result);
      return;
    }
    for (const q of queue) {
      const result = api.applyTransaction(q.tx);
      q.callback?.(result);
    }
  }

  /**
   * `applyTransaction`: patches the row model in place and reads only the rows the
   * transaction names (their cells for change flashes and find matches, the selection of
   * the rows it removes and adds), so one changed row costs about the same in a large data
   * set as in a small one. Filtering, sorting and grouping still run over all rows.
   */
  apply(tx: RowDataTransaction<TData>): RowDataTransactionResult<TData> {
    const rowModel = this.host.rows();
    const plan =
      rowModel.getMode() === 'clientSide'
        ? rowModel.planTransaction(tx, this.host.options().getRowId)
        : null;
    if (!plan) return this.applyTransactionFully(tx);

    const updated = [...new Set(plan.update.map((u) => u.node))];
    const prevSnapshot = this.snapshotCells(updated);
    const added = rowModel.patchRows(plan, this.host.selectedIds());
    setRowDataOnRead(this.host.options(), rowModel.getAllNodes());
    const changes = this.cellChanges(prevSnapshot, updated);

    // Find counts these rows again and keeps the counts of the others
    const dirty = new Set<string>();
    for (const node of plan.remove) dirty.add(node.id);
    for (const node of updated) dirty.add(node.id);
    for (const node of added) dirty.add(node.id);
    this.host.markFindDirty(dirty);
    try {
      this.host.recomputeDataOnly(changes, { removed: plan.remove, added });
    } finally {
      // Not counted (a recompute path without find): these rows' cached counts are stale
      this.host.settleFindDirty();
    }

    return {
      add: added,
      update: updated.sort((a, b) => a.sourceIndex - b.sourceIndex),
      remove: plan.remove,
    };
  }

  /**
   * Applies a transaction by rebuilding every row node and diffing every cell, as
   * `setRowData` does. Used when the rows cannot be patched in place (see
   * `RowModel.planTransaction`).
   */
  private applyTransactionFully(tx: RowDataTransaction<TData>): RowDataTransactionResult<TData> {
    const prevSnapshot = this.snapshotCells();
    const rowModel = this.host.rows();
    const getRowId = this.host.options().getRowId;
    const resolveId = (data: TData, fallbackIdx: number): string | null =>
      getRowId ? String(getRowId({ data, index: fallbackIdx })) : null;

    const currentNodes = rowModel.getAllNodes();
    let nextRows = currentNodes.map((n) => n.data);
    const idToIndex = new Map<string, number>();
    currentNodes.forEach((node, idx) => {
      idToIndex.set(node.id, idx);
    });

    const removedNodes: RowNode<TData>[] = [];
    const updatedIds = new Set<string>();
    // Without getRowId, updated rows are known by their object
    const updatedData = new Set<TData>();
    const addedData = tx.add ?? [];

    // 1. Remove
    if (tx.remove && tx.remove.length > 0) {
      const removeIndices = new Set<number>();
      tx.remove.forEach((item, i) => {
        const id = resolveId(item, i);
        const idx = id !== null ? idToIndex.get(id) : nextRows.indexOf(item);
        if (idx !== undefined && idx >= 0) {
          removeIndices.add(idx);
          removedNodes.push(currentNodes[idx]!);
        }
      });
      if (removeIndices.size > 0) {
        nextRows = nextRows.filter((_, idx) => !removeIndices.has(idx));
      }
    }

    // Rebuild index lookup after removals
    const lookupAfterRemove = new Map<string, number>();
    if (getRowId) {
      nextRows.forEach((row, idx) => {
        lookupAfterRemove.set(String(getRowId({ data: row, index: idx })), idx);
      });
    }

    // 2. Update
    if (tx.update && tx.update.length > 0) {
      tx.update.forEach((item, i) => {
        const id = resolveId(item, i);
        const idx = id !== null ? lookupAfterRemove.get(id) : nextRows.indexOf(item);
        if (idx !== undefined && idx >= 0) {
          nextRows[idx] = item;
          if (id !== null) updatedIds.add(id);
          else updatedData.add(item);
        }
      });
    }

    // 3. Add
    if (addedData.length > 0) {
      const insertIdx =
        tx.addIndex !== undefined
          ? Math.max(0, Math.min(nextRows.length, tx.addIndex))
          : nextRows.length;
      // Avoid spreading large arrays into call arguments (stack overflow on big batches)
      nextRows = [...nextRows.slice(0, insertIdx), ...addedData, ...nextRows.slice(insertIdx)];
    }

    this.host.options().rowData = nextRows;
    rowModel.setRowData(nextRows, this.host.options().getRowId, this.host.selectedIds());

    const changes = this.cellChanges(prevSnapshot);
    this.host.recomputeDataOnly(changes);

    const addedSet = new Set(addedData);
    const allAfter = rowModel.getAllNodes();
    return {
      add: allAfter.filter((n) => addedSet.has(n.data)),
      update: allAfter.filter(
        (n) => updatedIds.has(n.id) || (updatedData.has(n.data) && !addedSet.has(n.data)),
      ),
      remove: removedNodes,
    };
  }
}
