import type { CellRangeParams, GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link editingApi} builds: cell editing, undo and redo of edits, and
 * the cell range.
 */
export const EDITING_API_KEYS = [
  'startEditingCell',
  'stopEditing',
  'undoCellEditing',
  'redoCellEditing',
  'getCellRange',
  'getCellRangeSummary',
  'setCellRange',
  'canUndo',
  'canRedo',
] as const satisfies readonly (keyof GridApi)[];

export type EditingApiKey = (typeof EDITING_API_KEYS)[number];

/** What the editing, undo and cell range API reads and calls on the grid core. */
export type EditingApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  'renderer' | 'undoRedoStack' | 'edit' | 'cellRange' | 'columnController' | 'rowModel'
>;

export function editingApi<TData>(
  host: EditingApiHost<TData>,
): Pick<GridApi<TData>, EditingApiKey> {
  return {
    startEditingCell: ({ rowId, colId }) => {
      host.renderer.startEditingCell(rowId, colId);
    },

    stopEditing: (cancel = false) => {
      host.renderer.stopEditing(cancel);
    },

    undoCellEditing: () => {
      const step = host.undoRedoStack.popUndo();
      if (!step) return false;
      return host.edit.applyEditStep(step, 'undo');
    },

    redoCellEditing: () => {
      const step = host.undoRedoStack.popRedo();
      if (!step) return false;
      return host.edit.applyEditStep(step, 'redo');
    },

    getCellRange: () => host.cellRange.getRange(),
    getCellRangeSummary: () => host.cellRange.computeSummary(),

    setCellRange: (range: CellRangeParams | null) => {
      if (!range) {
        host.cellRange.set(null);
        return;
      }
      const flat = host.columnController.getDisplayedColumnsFlat();
      const startCol = flat.findIndex((c) => c.colId === range.startColId);
      const endCol = flat.findIndex((c) => c.colId === range.endColId);
      const rowCount = host.rowModel.getDisplayedNodes().length;
      if (startCol === -1 || endCol === -1 || rowCount === 0) return;
      const clampRow = (r: number) => Math.max(0, Math.min(rowCount - 1, r));
      host.cellRange.set(
        { rowIndex: clampRow(range.startRowIndex), colIndex: startCol },
        { rowIndex: clampRow(range.endRowIndex), colIndex: endCol },
      );
    },

    canUndo: () => host.undoRedoStack.canUndo(),
    canRedo: () => host.undoRedoStack.canRedo(),
  };
}
