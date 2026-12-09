import { spanCoverage } from '../columns/col-span.js';
import { FillController } from '../core/fill-controller.js';
import type { AnyRowGridModule, CoreFeature } from '../core/grid-module.js';
import { fillSeries } from '../editing/fill-series.js';
import { type CellBounds, FillHandleView } from '../renderer/fill-handle-view.js';

/**
 * The fill handle as an opt-in module (`fillHandleModule`, on top of `cellSelectionModule`):
 * with `cellSelection.handle` `{ mode: 'fill' }`, the square on the selected block's corner
 * that, dragged, fills the cells it grows the block over (or clears those it shrinks it from),
 * written through the core's cell value pipeline as one undo step. This file is the only one
 * that imports the handle, the fill and the series it continues, so a grid created without the
 * module leaves them out of the bundle. Without it, `cellSelection.handle` shows no handle.
 */

/**
 * What the module's core half gives its renderer half. Written once for every row type, like
 * the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface FillHandleCore extends CoreFeature<any> {
  /** Whether `cellSelection` is set. */
  isCellSelectionEnabled(): boolean;
  /** The fill handle's directions (`cellSelection.handle`), or null without one. */
  direction(): 'x' | 'y' | 'xy' | null;
  /** The selected block, or null (none, or no cell selection module). */
  bounds(): CellBounds | null;
  /** The fill handle was dropped: fill (or clear) from `source` to `target`. */
  apply(source: CellBounds, target: CellBounds, alt: boolean): void;
}

/**
 * The fill handle: pass it to `createGridCore` with `cellSelectionModule` (it requires it) to get
 * the handle of `cellSelection.handle`. `createGrid` always has it.
 */
export const fillHandleModule: AnyRowGridModule<FillHandleCore> = {
  id: 'fillHandle',
  requires: ['cellSelection'],
  core: (host) => {
    const fill = new FillController({
      options: () => host.options,
      getApi: () => host.api,
      getView: () => host.renderer,
      t: host.t,
      getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
      getDisplayedColumns: () => host.columnController.getDisplayedColumnsFlat(),
      // The cell selection module's block (set once every core half is set up)
      range: {
        set: (anchor, focus, render) => host.cellRange?.set(anchor, focus, render) ?? false,
      },
      spanCoverage: () => spanCoverage(host.columnController, () => host.api),
      edits: host.edit,
      fillSeries,
    });
    return {
      isCellSelectionEnabled: () => Boolean(host.options.cellSelection),
      direction: () => {
        const cfg = fill.handleConfig();
        return cfg ? (cfg.direction ?? 'xy') : null;
      },
      bounds: () => host.cellRange?.getBounds() ?? null,
      apply: (source, target, alt) => fill.apply(source, target, alt),
    };
  },
  renderer: (host, core) => {
    const view = new FillHandleView<unknown>(host, {
      getFillHandleDirection: () => core.direction(),
      onFillRange: (source, target, alt) => core.apply(source, target, alt),
      getCellRangeBounds: () => core.bounds(),
      bodyViewportEl: host.bodyViewportEl,
      rowPool: host.rowPool,
      // As CellRangeView.isCellSelectionOn: blocks of cells don't map onto cards
      isCellSelectionOn: () => core.isCellSelectionEnabled() && !host.isCardMode(),
      bodyCellPosition: (target) => host.bodyCellPosition(target),
      suppressNextRowClick: () => host.suppressNextRowClick(),
    });
    return {
      // Puts the fill handle on the selection, after the cell selection module draws it
      syncCellRange: () => view.sync(core.bounds()),
      decorateCell: (cell) => view.reattach(cell),
      // Ends a fill drag in progress without filling
      destroy: () => view.endDrag(),
    };
  },
};
