import type {
  CellEditorType,
  CellValueChangedEvent,
  GridApi,
  GridOptions,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import {
  type CellEditRecord,
  sameEditValue,
  type UndoRedoStack,
} from '../editing/undo-redo-stack.js';
import {
  getRawCellValue,
  parseLocalDate,
  sameCellValue,
  setFieldValue,
} from '../pipeline/filter-engine.js';
import type { RowModel } from '../pipeline/row-model.js';
import type { CellChangePatch, CellFlashDirection } from '../renderer/dom-renderer.js';

/** A cell value about to be written. */
export interface PendingCellChange<TData> {
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, unknown>;
  oldValue: unknown;
  newValue: unknown;
  /** The undo record this change replays (undo/redo), to note the value written back. */
  record?: CellEditRecord;
  /** Set once applied: the cell value read back after the write. */
  written?: unknown;
}

/** The row model caches an in-place cell write makes stale. */
export type EditRowCachesPort<TData> = Pick<
  RowModel<TData>,
  'quickFilterCache' | 'invalidateDistinctValues'
>;

/** What the cell value pipeline and the undo/redo history need from the grid. */
export interface EditHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  getApi(): GridApi<TData>;
  getRowNode(id: string): RowNode<TData> | undefined;
  getColumn(id: string): ResolvedColDef<TData, unknown> | undefined;
  /** The undo/redo history; the grid constructs it and keeps clearing and limiting it. */
  undoRedoStack: UndoRedoStack;
  rowCaches(): EditRowCachesPort<TData>;
  /** Adds the row-level entry for a row whose data changed (see `markRowChanged` in cell-diff.ts). */
  markRowChanged(changes: Map<string, CellChangePatch>, node: RowNode<TData>): void;
  /** Recomputes the rows after cell values changed in place and patches the changed cells. */
  recomputeDataOnly(changes: Map<string, CellChangePatch>): void;
  emitCellValueChanged(payload: CellValueChangedEvent<TData, unknown>): void;
  /** Converts pasted (or filled) text to the column's value type. */
  parsePastedValue(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    text: string,
    plain?: boolean,
  ): { ok: true; value: unknown } | { ok: false };
}

/**
 * The cell value pipeline: which cells are editable, parsing typed text, validating and
 * writing values (one re-render, one undo step and the `cellValueChanged` events per batch),
 * and replaying undo/redo steps.
 */
export class EditController<TData> {
  constructor(private readonly host: EditHost<TData>) {}

  isCellEditable(node: RowNode<TData>, colDef: ResolvedColDef<TData, unknown>): boolean {
    if (node.isGroupRow) return false;
    if (isUtilityColumn(colDef) || !colDef.editable) return false;
    if (typeof colDef.editable === 'function') {
      return colDef.editable({ data: node.data, node, colDef, api: this.host.getApi() });
    }
    return true;
  }

  /** Parses text typed into a built-in text, number, date or select editor. */
  parseCellValue(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    rawInputValue: string,
    editorType: CellEditorType,
  ): unknown {
    if (colDef.valueParser) {
      return colDef.valueParser({
        oldValue,
        newValue: rawInputValue,
        data: node.data,
        node,
        colDef,
        api: this.host.getApi(),
      });
    }
    if (colDef.dataType === 'number' || editorType === 'number') {
      if (rawInputValue.trim() === '') return null;
      const num = Number(rawInputValue);
      return Number.isNaN(num) ? rawInputValue : num;
    }
    if (colDef.dataType === 'date' || editorType === 'date') {
      if (rawInputValue.trim() === '') return null;
      // Keep Date-typed data as Date objects instead of replacing them with strings
      if (oldValue instanceof Date) return parseLocalDate(rawInputValue) ?? rawInputValue;
      return rawInputValue;
    }
    return rawInputValue;
  }

  /**
   * Commits an edited value. `textEditorType` is set when `value` is text from a built-in
   * editor that still needs parsing; other values (checkbox booleans, typed select options,
   * custom editors) are committed as they are.
   */
  handleCommitCellEdit(
    rowId: string,
    colId: string,
    value: unknown,
    textEditorType?: CellEditorType,
  ): { ok: true } | { ok: false; error: string } {
    const node = this.host.getRowNode(rowId);
    const colDef = this.host.getColumn(colId);
    if (!node || !colDef) return { ok: true };

    const api = this.host.getApi();
    const oldValue = getRawCellValue(node, colDef, api);
    const newValue =
      textEditorType && typeof value === 'string'
        ? this.parseCellValue(node, colDef, oldValue, value, textEditorType)
        : value;

    if (colDef.validator) {
      const error = colDef.validator({
        value: newValue,
        oldValue,
        data: node.data,
        node,
        colDef,
        api,
      });
      if (error) {
        return { ok: false, error };
      }
    }

    if (sameCellValue(oldValue, newValue)) {
      return { ok: true };
    }

    this.applyCellValueChange(node, colDef, oldValue, newValue, 'edit');
    return { ok: true };
  }

  applyCellValueChange(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    newValue: unknown,
    source: CellValueChangedEvent['source'],
  ): boolean {
    return this.applyCellValueChanges([{ node, colDef, oldValue, newValue }], source).length > 0;
  }

  /**
   * Writes several cell values, re-renders once, records them as one undo step (not for
   * `undo`/`redo` themselves) and then fires `cellValueChanged` for each. The undo step comes
   * before the events, so a throwing handler cannot leave the change un-undoable.
   * Returns the changes that were applied (a `valueSetter` can refuse one).
   */
  applyCellValueChanges(
    list: PendingCellChange<TData>[],
    source: CellValueChangedEvent['source'],
  ): PendingCellChange<TData>[] {
    const api = this.host.getApi();
    const applied: PendingCellChange<TData>[] = [];
    const changes = new Map<string, CellChangePatch>();
    for (const change of list) {
      const { node, colDef, oldValue, newValue } = change;
      if (colDef.valueSetter) {
        const ok = colDef.valueSetter({
          oldValue,
          newValue,
          data: node.data,
          node,
          colDef,
          api,
        });
        if (!ok) continue;
      } else if (colDef.field) {
        // A refused field path (one with a __proto__ segment, say) stores nothing
        if (!setFieldValue(node.data as Record<string, unknown>, colDef.field, newValue)) continue;
      } else {
        continue;
      }
      // A valueSetter can store something else than it was given: undo and redo compare the
      // cell with what was really written
      const written = getRawCellValue(node, colDef, api);
      if (change.record) change.record.written = written;
      applied.push({ ...change, written });

      const flashEnabled =
        colDef.enableCellChangeFlash ?? this.host.options().enableCellChangeFlash ?? false;
      let flash: CellFlashDirection | undefined;
      if (flashEnabled) {
        flash = 'change';
        if (typeof oldValue === 'number' && typeof newValue === 'number') {
          flash = newValue > oldValue ? 'up' : 'down';
        }
      }
      changes.set(`${node.id}\u0001${colDef.colId}`, { flash });
      this.host.markRowChanged(changes, node);
    }
    if (applied.length === 0) return applied;

    // The rows changed in place: their search text must be read again (all rows when a
    // valueSetter ran, as it may write anywhere)
    const caches = this.host.rowCaches();
    if (applied.some((c) => c.colDef.valueSetter)) caches.quickFilterCache.clear();
    else caches.quickFilterCache.invalidate(applied.map((c) => c.node));
    // Any column's getter or formatter can read the changed fields: list every column afresh
    caches.invalidateDistinctValues();
    this.host.recomputeDataOnly(changes);

    if (
      source !== 'undo' &&
      source !== 'redo' &&
      (this.host.options().undoRedoCellEditing ?? true)
    ) {
      this.host.undoRedoStack.push(
        applied.map(({ node, colDef, oldValue, newValue, written }) => ({
          rowId: node.id,
          colId: colDef.colId,
          oldValue,
          newValue,
          written,
        })),
      );
    }

    for (const { node, colDef, oldValue, newValue } of applied) {
      const payload: CellValueChangedEvent<TData, unknown> = {
        api: this.host.getApi(),
        node,
        data: node.data,
        colDef,
        colId: colDef.colId,
        oldValue,
        newValue,
        source,
      };
      this.host.emitCellValueChanged(payload);
    }
    return applied;
  }

  /**
   * Undo (old values back) or redo one step of edits. A cell that no longer holds the value
   * the grid last wrote to it (a transaction or the app changed it since) is skipped, so a step
   * never overwrites a newer value. Returns whether any cell changed.
   */
  applyEditStep(step: CellEditRecord[], source: 'undo' | 'redo'): boolean {
    const list: PendingCellChange<TData>[] = [];
    for (const rec of step) {
      const cell = this.liveEditCell(rec, source);
      if (!cell) continue;
      list.push({
        ...cell,
        oldValue: cell.current,
        newValue: source === 'undo' ? rec.oldValue : rec.newValue,
        record: rec,
      });
    }
    return this.applyCellValueChanges(list, source).length > 0;
  }

  /**
   * The cell of an undo record when its row and column still exist and it still holds the
   * value the grid last wrote to it (`stack`: whether the record waits on the undo or the redo
   * stack); otherwise null.
   */
  private liveEditCell(
    rec: CellEditRecord,
    stack: 'undo' | 'redo',
  ): { node: RowNode<TData>; colDef: ResolvedColDef<TData, unknown>; current: unknown } | null {
    const node = this.host.getRowNode(rec.rowId);
    const colDef = this.host.getColumn(rec.colId);
    if (!node || !colDef) return null;
    const current = getRawCellValue(node, colDef, this.host.getApi());
    const expected =
      'written' in rec ? rec.written : stack === 'undo' ? rec.newValue : rec.oldValue;
    return sameEditValue(current, expected) ? { node, colDef, current } : null;
  }

  /**
   * After the rows were replaced: drops the undo records whose row left the data or whose cell
   * no longer holds the value the grid wrote (the new data has a newer one); only the record of
   * a cell that applies next is checked (see `UndoRedoStack.prune`). Records for rows
   * that came back as copies with the same id and value stay, so apps that send copied rows
   * after each change (immutable or controlled data) keep their history.
   */
  pruneEditHistory(): void {
    this.host.undoRedoStack.prune((rec, stack) => this.liveEditCell(rec, stack) !== null);
  }

  /**
   * A paste or fill writing one cell: `'skip'` when the cell can't take it (a group row, a
   * utility column, not editable, unparsable text, refused by the validator), `null` when
   * the value doesn't change. Text is parsed as the column's editor would; a value is used
   * as it is.
   */
  checkedCellChange(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    next: { text: string; plain?: boolean } | { value: unknown },
  ): PendingCellChange<TData> | 'skip' | null {
    if (node.isGroupRow || isUtilityColumn(col) || !this.isCellEditable(node, col)) return 'skip';
    const api = this.host.getApi();
    const oldValue = getRawCellValue(node, col, api);
    let value: unknown;
    if ('text' in next) {
      const parsed = this.host.parsePastedValue(node, col, oldValue, next.text, next.plain);
      if (!parsed.ok) return 'skip';
      value = parsed.value;
    } else {
      value = next.value;
    }
    if (col.validator) {
      const error = col.validator({
        value,
        oldValue,
        data: node.data,
        node,
        colDef: col,
        api,
      });
      if (error) return 'skip';
    }
    if (sameCellValue(oldValue, value)) return null;
    return { node, colDef: col, oldValue, newValue: value };
  }
}
