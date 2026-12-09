import type { GridApi } from '../api/types.js';
import { columnFilterValues } from '../core/column-facets.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { resolveCellEditor } from '../editing/cell-editors.js';
import { CellEditorController, type CellEditorDeps } from '../renderer/cell-editor.js';

/**
 * The cell editors as an opt-in module (`cellEditingModule`): the editor a cell opens on a
 * double click, a click (`singleClickEdit`), Enter or F2 (the built-in text, number, date,
 * select and large text editors, custom and framework editors), commit and cancel, Tab to the
 * next editable cell, suspending an edit while its cell is re-rendered, and the api methods
 * `startEditingCell` and `stopEditing`. This file is the only one that imports the cell
 * editor, so a grid created without the module leaves it out of the bundle: editable cells
 * show their value and open no editor.
 *
 * Editing itself stays in the core, because paste, the fill handle and the checkbox cells write
 * through it: the cell value pipeline (EditController: `editable`, the value
 * parser, setter and validator, `onCellValueChanged`), the undo stack with its api methods,
 * and the checkbox cells, which toggle in place without an editor (CheckboxCells). The options
 * `editable`, `cellEditor`, `cellEditorParams`, `cellEditors` and `singleClickEdit` are read
 * by those too, so they are no option of this module and never warn.
 */

/** The `GridApi` methods {@link cellEditingApi} builds. */
export const CELL_EDITING_API_KEYS = [
  'startEditingCell',
  'stopEditing',
] as const satisfies readonly (keyof GridApi)[];

export type CellEditingApiKey = (typeof CELL_EDITING_API_KEYS)[number];

/** What the editing api calls: the grid's cell editor, once its renderer half set it up. */
export interface CellEditingApiHost {
  editor(): Pick<CellEditorController<unknown>, 'startEditingCell' | 'stopEditing'> | undefined;
}

/** The api methods of the cell editors, which the module's core half contributes. */
export function cellEditingApi<TData>(
  host: CellEditingApiHost,
): Pick<GridApi<TData>, CellEditingApiKey> {
  return {
    startEditingCell: ({ rowId, colId }) => {
      host.editor()?.startEditingCell(rowId, colId);
    },

    stopEditing: (cancel = false) => {
      host.editor()?.stopEditing(cancel);
    },
  };
}

/**
 * What the cell editor reads and changes of the grid: whether a cell is editable, its editor,
 * the commit through the edit pipeline, the displayed rows and columns, the framework mount
 * adapter and the values a select editor offers.
 */
export type CellEditingGridPort<TData> = Pick<
  CellEditorDeps<TData>,
  | 'isCellEditable'
  | 'resolveCellEditor'
  | 'onCommitCellEdit'
  | 'getApi'
  | 'getDisplayedColumnsFlat'
  | 'getDisplayedRows'
  | 'getMountAdapter'
  | 'getDistinctValues'
>;

/** What the cell editor reads and calls on the grid core. */
export type CellEditingGridHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'api' | 'edit' | 'columnController' | 'rowModel'
>;

/** The cell editor's view of the grid core, which the module's core half gives. */
export function cellEditingGridPort<TData>(
  host: CellEditingGridHost<TData>,
): CellEditingGridPort<TData> {
  return {
    isCellEditable: (node, colDef) => host.edit.isCellEditable(node, colDef),
    resolveCellEditor: (node, colDef) =>
      resolveCellEditor(node, colDef, {
        api: host.api,
        registry: host.options.cellEditors,
        mountAdapter: host.options.componentMountAdapter,
      }),
    onCommitCellEdit: (rowId, colId, value, textEditorType) =>
      host.edit.handleCommitCellEdit(rowId, colId, value, textEditorType),
    getApi: () => host.api,
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
    getMountAdapter: () => host.options.componentMountAdapter,
    getDistinctValues: (colId) => columnFilterValues(host, colId),
  };
}

/**
 * What the module's core half gives: the api methods and what its renderer half reads. Written
 * once for every row type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface CellEditingCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, CellEditingApiKey>;
  grid: CellEditingGridPort<unknown>;
  /** The cell editor the api methods call (the renderer half's). */
  setEditor(editor: CellEditorController<unknown>): void;
}

/**
 * The cell editors: pass it to `createGridCore` so editable cells open an editor (double
 * click, `singleClickEdit`, Enter, F2) and `api.startEditingCell` / `api.stopEditing` work.
 * `createGrid` always has it.
 */
export const cellEditingModule: AnyRowGridModule<CellEditingCore> = {
  id: 'cellEditing',
  core: (host) => {
    let editor: CellEditorController<unknown> | undefined;
    return {
      api: cellEditingApi({ editor: () => editor }),
      grid: cellEditingGridPort(host),
      setEditor: (cellEditor) => {
        editor = cellEditor;
      },
    };
  },
  renderer: (host, core) => {
    const editor = new CellEditorController<unknown>(host, {
      ...core.grid,
      findBodyCell: (rowId, colId) => host.findBodyCell(rowId, colId),
      populateBodyCellContent: (cell, node, col, handleKey) =>
        host.populateBodyCellContent(cell, node, col, handleKey),
      ensureRowRendered: (rowIndex) => host.ensureRowRendered(rowIndex),
      isCellCovered: (node, flatIndex) => host.isCellCovered(node, flatIndex),
      focusGridCell: (pos) => host.focusGridCell(pos, false),
      bodyViewportEl: host.bodyViewportEl,
      bodyCenterEl: host.bodyCenterEl,
      mountedHandleMap: host.mountedHandles,
      checkbox: host.checkboxCells,
    });
    core.setEditor(editor);
    // No destroy: DomRenderer suspends the edit in progress where it is destroyed (see
    // RendererFeature.cellEditor)
    return { cellEditor: editor };
  },
};
