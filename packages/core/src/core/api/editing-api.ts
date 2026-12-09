import type { GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link editingApi} builds: cell editing, and undo and redo of edits.
 * The cell range methods are the cell selection module's (features/cell-selection.ts).
 */
export const EDITING_API_KEYS = [
  'startEditingCell',
  'stopEditing',
  'undoCellEditing',
  'redoCellEditing',
  'canUndo',
  'canRedo',
] as const satisfies readonly (keyof GridApi)[];

export type EditingApiKey = (typeof EDITING_API_KEYS)[number];

/** What the editing and undo API reads and calls on the grid core. */
export type EditingApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  'renderer' | 'undoRedoStack' | 'edit'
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

    canUndo: () => host.undoRedoStack.canUndo(),
    canRedo: () => host.undoRedoStack.canRedo(),
  };
}
