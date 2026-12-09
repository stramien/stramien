import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { ResolvedColDef, RowNode } from '../api/types.js';
import { isCheckedValue } from '../editing/cell-editors.js';
import { getRawCellValue } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { CellEditorSlot } from './render-types.js';
import type { RendererContext } from './renderer-context.js';

/** Editable boolean cells, which toggle in place instead of opening an editor. */
export interface CheckboxCellPort<TData> {
  /** Whether the cell is an editable cell whose editor is the built-in checkbox. */
  isCheckboxCell(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>): boolean;
  /** Toggles the checkbox cell through the edit pipeline; returns whether it was saved. */
  toggleCheckboxCell(rowId: string, colId: string): boolean;
}

/** What the checkbox cells need from the grid. */
export interface CheckboxCellsDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'isCellEditable'
    | 'resolveCellEditor'
    | 'onCommitCellEdit'
    | 'getApi'
    | 'getDisplayedColumnsFlat'
    | 'getDisplayedRows'
  > {
  /** The rendered body cell of `rowId` and `colId`, or null when it is not rendered. */
  findBodyCell(rowId: string, colId: string): HTMLDivElement | null;
  /** Moves focus to the body cell at `pos`. */
  focusGridCell(pos: GridFocusPosition): void;
  /** The edit in progress (see CellEditorSlot.current), or null. */
  currentEdit(): { commit(): boolean } | null;
}

/**
 * Editable boolean cells whose editor is the built-in checkbox: an always-visible checkbox
 * that toggles in place (click, Space, Enter, F2) through the normal edit pipeline instead of
 * opening an editor.
 */
export class CheckboxCells<TData>
  implements CheckboxCellPort<TData>, Pick<CellEditorSlot, 'activateEditableCell'>
{
  private readonly t: RendererContext<TData>['t'];
  private readonly announce: RendererContext<TData>['announce'];
  private readonly setNavPosition: RendererContext<TData>['setNavPosition'];

  constructor(
    ctx: Pick<RendererContext<TData>, 't' | 'announce' | 'setNavPosition'>,
    private readonly deps: CheckboxCellsDeps<TData>,
  ) {
    this.t = ctx.t;
    this.announce = ctx.announce;
    this.setNavPosition = ctx.setNavPosition;
  }

  /** Whether the cell is an editable cell whose editor is the built-in checkbox. */
  isCheckboxCell(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>): boolean {
    if (!this.deps.isCellEditable(node, col)) return false;
    const editor = this.deps.resolveCellEditor(node, col);
    return editor.kind === 'builtin' && editor.type === 'checkbox';
  }

  /**
   * A click (`singleClickEdit`) or double click on an editable cell in a grid without the cell
   * editing module (whose CellEditorController.activateEditableCell does this and opens the
   * editor of any other cell): toggles a checkbox cell, unless the click was on the checkbox
   * itself, which toggles on its own. Other cells open no editor.
   */
  activateEditableCell(rowId: string, colId: string, target?: EventTarget | null): void {
    const api = this.deps.getApi();
    const node = api.getRowNode(rowId);
    const col = this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col || !this.isCheckboxCell(node, col)) return;
    if (target instanceof HTMLElement && target.closest('.st-cell-checkbox')) return;
    this.toggleCheckboxCell(rowId, colId);
  }

  /**
   * Toggles a checkbox cell through the normal edit pipeline (validator, valueSetter,
   * onCellValueChanged, undo/redo) and keeps focus on the cell.
   */
  toggleCheckboxCell(rowId: string, colId: string): boolean {
    const editing = this.deps.currentEdit();
    if (editing && !editing.commit()) return false;
    const api = this.deps.getApi();
    const node = api.getRowNode(rowId);
    const col = this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col || !this.isCheckboxCell(node, col)) return false;
    const next = !isCheckedValue(getRawCellValue(node, col, api));
    const res = this.deps.onCommitCellEdit(rowId, colId, next);
    if (!res.ok) this.announce(this.t('editNotSaved', { error: res.error ?? '' }));
    const cell = this.deps.findBodyCell(rowId, colId);
    if (cell) {
      this.deps.focusGridCell({
        rowIndex: Number(cell.dataset.stRowIndex),
        colIndex: Number(cell.dataset.stColIndex),
      });
      this.setNavPosition({
        rowIndex: Number(cell.dataset.stRowIndex),
        colIndex: Number(cell.dataset.stColIndex),
      });
    }
    return res.ok;
  }

  /** Space, Enter and F2 on a checkbox cell toggle it. Returns true when handled. */
  handleKeys(event: KeyboardEvent): boolean {
    if (event.key !== ' ' && event.key !== 'Enter' && event.key !== 'F2') return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    if (!cell || cell.classList.contains('st-cell-editing')) return false;
    if (target !== cell && !target?.classList.contains('st-cell-checkbox')) return false;
    const rowIndex = Number(cell.dataset.stRowIndex);
    if (rowIndex < 0) return false;
    const node = this.deps.getDisplayedRows()[rowIndex];
    const col = this.deps.getDisplayedColumnsFlat()[Number(cell.dataset.stColIndex)];
    if (!node || !col || !this.isCheckboxCell(node, col)) return false;
    event.preventDefault();
    event.stopPropagation();
    this.toggleCheckboxCell(node.id, col.colId);
    return true;
  }

  /** The always-visible checkbox of an editable checkbox cell. */
  createCheckbox(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    rawValue: unknown,
  ): HTMLInputElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'st-checkbox st-cell-checkbox';
    // Focus stays on the cell (roving tab stop); the cell handles Space, Enter and F2
    box.tabIndex = -1;
    box.checked = isCheckedValue(rawValue);
    const params = this.deps.resolveCellEditor(node, col).params;
    box.setAttribute('aria-label', params.ariaLabel ?? col.headerName);
    const rowId = node.id;
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      // The commit re-renders the cell with the new state; never toggle natively, and keep
      // the click away from row selection, row expansion and row click handlers
      e.preventDefault();
      e.stopPropagation();
      this.toggleCheckboxCell(rowId, col.colId);
    });
    return box;
  }
}
