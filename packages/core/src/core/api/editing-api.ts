import type { GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link editingApi} builds: undo and redo of edits. Starting and
 * stopping an edit are the cell editing module's (features/cell-editing.ts), the cell range
 * methods the cell selection module's (features/cell-selection.ts).
 */
export const EDITING_API_KEYS = [
  'undoCellEditing',
  'redoCellEditing',
  'canUndo',
  'canRedo',
] as const satisfies readonly (keyof GridApi)[];

export type EditingApiKey = (typeof EDITING_API_KEYS)[number];

/** What the undo API reads and calls on the grid core. */
export type EditingApiHost<TData> = Pick<GridCoreInternals<TData>, 'undoRedoStack' | 'edit'>;

export function editingApi<TData>(
  host: EditingApiHost<TData>,
): Pick<GridApi<TData>, EditingApiKey> {
  return {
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
