/*
 * The client-side row pipeline: filters, groups, aggregates, sorts and pages the rows again,
 * then brings selection, the cell range, the row number column and the modules'
 * afterRecompute stages (find) up to date and renders. One ordered list of stages serves both
 * entry points on the core: `recomputeAndRender` (mode 'full') and `recomputeDataOnly` (mode
 * 'data'). The mode flags on the stages keep the two paths' differences; each is marked where
 * it applies.
 */
import type { CellChangePatch, RenderBodyMode } from '../renderer/dom-renderer.js';
import type { PatchedRows } from '../selection/selection-controller.js';
import type { GridCoreInternals } from './grid-core-internals.js';

/** What the pipeline reads, writes and calls on the grid core. */
export type PipelineHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'destroyed'
  | 'api'
  | 'columnController'
  | 'rowModel'
  | 'filterModel'
  | 'quickFilterText'
  | 'sortModel'
  | 'pendingPage'
  | 'externalFilterOn'
  | 'hierarchy'
  | 'pivot'
  | 'cellRange'
  | 'afterRecomputeStages'
  | 'renderer'
  | 'syncInferredColumns'
  | 'hasPendingPageToApply'
  | 'applyExternalFilter'
  | 'getExternalFilter'
  | 'hasActiveFilter'
  | 'isPivotActive'
  | 'syncRefreshTimers'
  | 'syncSelectionAndExpansion'
  | 'syncRowNumberWidth'
  | 'emitSelectionChanged'
  | 'emitModelUpdated'
>;

/** One run of the pipeline. */
export interface PipelineRun<TData = unknown> {
  /**
   * 'full': everything renders again (sort, filter, columns, state, options). 'data': the
   * rows changed (edits, transactions, paste, fill) and the rendered cells are patched.
   */
  mode: 'full' | 'data';
  /**
   * Full mode (sort and filter changes, a managed row drag, applyState without column
   * changes): rows that stay displayed keep their DOM and mounted cell renderers and are
   * only re-indexed, unless the columns change on the way. Group rows are rebuilt, so their
   * changed aggregates are patched.
   */
  keepRows?: boolean;
  /** Data mode: the changed cells to patch; changed group aggregates are added to it. */
  cellChanges?: Map<string, CellChangePatch>;
  /** Data mode: how the body renders the patch. */
  bodyMode?: RenderBodyMode;
  /**
   * Data mode, a transaction that patched the rows in place: the rows it removed and added.
   * Selection is brought up to date for those rows, not over every row.
   */
  patchedRows?: PatchedRows<TData>;
}

export function runPipeline<TData>(host: PipelineHost<TData>, run: PipelineRun<TData>): void {
  if (host.destroyed) return;
  const full = run.mode === 'full';
  let columnsChanged = false;
  if (full) {
    columnsChanged = host.syncInferredColumns();
  } else if (host.syncInferredColumns() || host.hasPendingPageToApply()) {
    // Data: new inferred columns, or the first rows for a restored page: everything re-renders
    runPipeline(host, { mode: 'full' });
    return;
  }
  host.hierarchy.syncRowGroupState();
  // Data: group aggregates before the change, to patch those that change with it
  let aggBefore = !full && run.cellChanges ? host.hierarchy.snapshotTreeAggregates() : null;
  // The first rows of a grouped grid size its automatic group column
  const groupWidthChanged = host.hierarchy.syncAutoGroupWidth();
  // Data: a resized automatic group column changes the columns and header, as new pivot keys do
  if (!full) host.pivot.columnsChanged = groupWidthChanged;
  host.applyExternalFilter();
  // Full: pivot rows and columns follow the filtered rows: those render from scratch
  let reuse =
    full && run.keepRows === true && !columnsChanged && !groupWidthChanged && !host.isPivotActive();
  if (reuse) aggBefore = host.hierarchy.snapshotTreeAggregates();
  host.rowModel.recompute(
    host.columnController.getAllColumns(),
    host.filterModel,
    host.quickFilterText,
    host.sortModel,
    host.api,
    host.hierarchy.buildTreeConfig(),
  );
  if (full) {
    if (host.hasPendingPageToApply()) {
      host.rowModel.setCurrentPage(host.pendingPage!);
      host.pendingPage = undefined;
    }
    host.syncRefreshTimers();
  }
  const selectionPruned = host.syncSelectionAndExpansion(full ? undefined : run.patchedRows);
  const finish = (): void => {
    if (selectionPruned) host.emitSelectionChanged();
    host.emitModelUpdated();
  };
  // Data: the columns and header change, so everything renders again
  let renderEverything = false;
  if (full) {
    // Sorting, filtering or new columns move the cells: drop the selected block
    if (host.cellRange?.hasRange()) host.cellRange.set(null, undefined, false);
  } else if (host.pivot.columnsChanged) {
    // New pivot keys (data or filter changed them), or a resized automatic group column:
    // the columns and header change
    host.pivot.columnsChanged = false;
    if (host.cellRange?.hasRange()) host.cellRange.set(null, undefined, false);
    renderEverything = true;
  }
  // Data: a patch of the rendered cells carries the changed group aggregates too
  if (!full && !renderEverything && run.cellChanges && aggBefore) {
    host.hierarchy.addTreeAggregateChanges(run.cellChanges, aggBefore);
  }
  // A digit more or less resizes the row number column: every row renders again
  if (full && host.syncRowNumberWidth()) reuse = false;
  // The modules' stages (find counts its matches again; see AfterRecomputeStage)
  for (const stage of host.afterRecomputeStages) stage.run(run.mode);
  if (full) {
    let cellChanges: Map<string, CellChangePatch> | undefined;
    if (reuse && aggBefore) {
      cellChanges = new Map();
      host.hierarchy.addTreeAggregateChanges(cellChanges, aggBefore);
    }
    host.renderer.renderAll(reuse ? 'data' : 'full', cellChanges);
    finish();
    return;
  }
  // A digit more widens the row number column, so everything moves (sized before rendering)
  if (host.syncRowNumberWidth() || renderEverything) {
    host.renderer.renderAll();
    finish();
    return;
  }
  host.renderer.renderDataUpdate(run.cellChanges, run.bodyMode);
  finish();
}

/**
 * Tree data / row grouping, after the expansion state changed: flattens the tree the last
 * recompute built again, so expanding or collapsing a group does not filter, group,
 * aggregate or sort the rows again. Falls back to the data pipeline when there is no such
 * tree, it was built with another filter state (an external filter switched on or off
 * without `onFilterChanged`) or another tree column (a column moved or hidden), or a
 * restored page still waits for its rows.
 */
export function reflattenExpansion<TData>(host: PipelineHost<TData>): void {
  if (host.destroyed) return;
  const config = host.hierarchy.buildTreeConfig();
  if (
    !config ||
    host.hasPendingPageToApply() ||
    (host.getExternalFilter() !== null) !== host.externalFilterOn ||
    !host.rowModel.reflattenTree(config, host.hasActiveFilter())
  ) {
    runPipeline(host, { mode: 'data', bodyMode: 'expand' });
    return;
  }
  // The rows, columns and every node of the tree are unchanged, so find's matches are too
  if (host.syncRowNumberWidth()) {
    // A digit more: the column widens, so everything moves
    host.renderer.renderAll();
  } else {
    host.renderer.renderDataUpdate(undefined, 'expand');
  }
  host.emitModelUpdated();
}
