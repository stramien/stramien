export interface CellEditRecord {
  rowId: string;
  colId: string;
  oldValue: unknown;
  newValue: unknown;
  /**
   * The value the cell read back after the grid last wrote this record (the edit, an undo or a
   * redo). A `valueSetter` can store something other than the value it was given, so undo and
   * redo compare the cell with this to tell whether it changed since. Left out: `newValue`
   * after the edit, `oldValue` after an undo.
   */
  written?: unknown;
}

/** One undo step: the cells changed together (one edit, or a whole paste). */
export type CellEditStep = CellEditRecord[];

export class UndoRedoStack {
  private undoStack: CellEditStep[] = [];
  private redoStack: CellEditStep[] = [];
  private limit: number;

  constructor(limit = 50) {
    this.limit = Math.max(1, limit);
  }

  setLimit(limit: number): void {
    this.limit = Math.max(1, limit);
    if (this.undoStack.length > this.limit) {
      this.undoStack = this.undoStack.slice(this.undoStack.length - this.limit);
    }
  }

  push(record: CellEditRecord | CellEditStep): void {
    const step = Array.isArray(record) ? record : [record];
    if (step.length === 0) return;
    this.undoStack.push(step);
    if (this.undoStack.length > this.limit) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  popUndo(): CellEditStep | undefined {
    const rec = this.undoStack.pop();
    if (rec) {
      this.redoStack.push(rec);
    }
    return rec;
  }

  popRedo(): CellEditStep | undefined {
    const rec = this.redoStack.pop();
    if (rec) {
      this.undoStack.push(rec);
    }
    return rec;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
