import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { RowDragController, type RowDragDeps } from '../renderer/row-drag.js';

/**
 * Row dragging as an opt-in module (`rowDragModule`, `ColDef.rowDrag` and the options
 * `rowDragManaged` and `onRowDragEnd`): the grip in a `rowDrag` column's cells, the pointer
 * drag with its ghost and drop line, Alt+Arrow Up/Down on a row with a grip, the grip's
 * disabled state while sorting, filtering or grouping block managed dragging, and the move of
 * the row itself. This file is the only one that imports the row drag view, so a grid created
 * without the module leaves it out of the bundle: a `rowDrag` column shows no grip. The slide
 * of moved rows (`animateRows`, RowAnimator) stays in the core.
 */

/**
 * What row dragging reads and changes of the grid: why rows cannot be dragged now, the drop,
 * and what the drag ghost and the keys read.
 */
export type RowDragGridPort<TData> = Pick<
  RowDragDeps<TData>,
  | 'getRowDragBlockedReason'
  | 'onRowDragEnd'
  | 'getDisplayedRows'
  | 'getDisplayedColumnsFlat'
  | 'getApi'
>;

/** What row dragging reads and calls on the grid core. */
export type RowDragGridHost<TData> = Pick<
  CoreModuleHost<TData>,
  | 'options'
  | 'api'
  | 't'
  | 'rowModel'
  | 'columnController'
  | 'hierarchy'
  | 'sortModel'
  | 'hasActiveFilter'
  | 'externalFilterOn'
  | 'recomputeAndRender'
  | 'renderer'
  | 'emit'
>;

/** Row dragging's view of the grid core, which the module's core half gives. */
export function rowDragGridPort<TData>(host: RowDragGridHost<TData>): RowDragGridPort<TData> {
  /**
   * `rowDragManaged`: rows can only be moved where the order on screen is their own order.
   * Without it the app decides, so dragging is always on.
   */
  const rowDragBlockedReason = (): string | null => {
    if (!host.options.rowDragManaged) return null;
    const blocked =
      host.rowModel.getMode() !== 'clientSide' ||
      host.sortModel.length > 0 ||
      // The external filter counts while it is on, and while the rows it hid are still hidden
      host.hasActiveFilter() ||
      host.externalFilterOn ||
      Boolean(host.options.pagination) ||
      Boolean(host.options.treeData) ||
      host.hierarchy.isRowGroupingActive();
    return blocked ? host.t('rowDragBlocked') : null;
  };

  const handleRowDragEnd = (rowId: string, fromIndex: number, toIndex: number): void => {
    const node = host.rowModel.getNodeById(rowId);
    if (!node || fromIndex === toIndex) return;
    if (host.options.rowDragManaged) {
      if (rowDragBlockedReason()) return;
      // The rows and columns stay: every row keeps its DOM and is only re-indexed
      if (host.rowModel.moveRow(rowId, toIndex)) host.recomputeAndRender(true);
    }
    host.renderer.announce(
      host.t('rowMoved', {
        position: toIndex + 1,
        count: host.rowModel.getDisplayedNodes().length,
      }),
    );
    const payload = { api: host.api, node, data: node.data, fromIndex, toIndex };
    host.emit('rowDragEnd', payload);
  };

  return {
    getRowDragBlockedReason: () => rowDragBlockedReason(),
    onRowDragEnd: (rowId, fromIndex, toIndex) => handleRowDragEnd(rowId, fromIndex, toIndex),
    getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getApi: () => host.api,
  };
}

/**
 * What the module's core half gives: what its renderer half reads. Written once for every row
 * type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface RowDragCore extends CoreFeature<any> {
  grid: RowDragGridPort<unknown>;
}

/**
 * Row dragging: pass it to `createGridCore` to get the grips of `ColDef.rowDrag`,
 * `rowDragManaged` and `onRowDragEnd`. `createGrid` always has it.
 */
export const rowDragModule: AnyRowGridModule<RowDragCore> = {
  id: 'rowDrag',
  optionKeys: ['rowDragManaged', 'onRowDragEnd'],
  core: (host) => ({ grid: rowDragGridPort(host) }),
  renderer: (host, core) => {
    const view = new RowDragController<unknown>(host, {
      ...core.grid,
      bodyViewportEl: host.bodyViewportEl,
      rowPool: host.rowPool,
      isPageScroll: () => host.isPageScroll(),
      findBodyCell: (rowId, colId) => host.findBodyCell(rowId, colId),
      setOwnTabStop: (target) => host.setOwnTabStop(target),
      suppressNextRowClick: () => host.suppressNextRowClick(),
    });
    return {
      keyHandlers: [{ id: 'row-drag', handle: (event) => view.handleRowDragKeys(event) }],
      rowDecorator: view,
    };
  },
};
