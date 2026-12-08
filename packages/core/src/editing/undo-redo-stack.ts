import { sameCellValue } from '../pipeline/filter-engine.js';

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

/**
 * Whether a cell still holds the value an undo record expects. Like `sameCellValue`, but arrays
 * and plain objects compare by content: a `valueGetter` that builds `[lat, lng]` on every call,
 * or rows replaced by deep copies, still match the value the grid wrote.
 */
export function sameEditValue(a: unknown, b: unknown, depth = 0): boolean {
  if (sameCellValue(a, b)) return true;
  if (depth > 8 || typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => sameEditValue(v, b[i], depth + 1));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.hasOwn(b, k) && sameEditValue(a[k], b[k], depth + 1));
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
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

  /**
   * Drops the records that can no longer apply, and steps left empty. Each stack is walked from
   * the step that applies next: the first record found for a cell is checked with `isLive`
   * (told which stack it is on). Once one is live, the older records of that cell stay
   * unchecked, as they expect the values from before it (undo checks them in their turn); a
   * record that is not live is dropped and the next one of that cell is checked instead.
   */
  prune(isLive: (record: CellEditRecord, stack: 'undo' | 'redo') => boolean): void {
    const filter = (steps: CellEditStep[], stack: 'undo' | 'redo') => {
      const settled = new Set<string>();
      const kept: CellEditStep[] = [];
      for (let i = steps.length - 1; i >= 0; i--) {
        const step = steps[i]!.filter((rec) => {
          const key = `${rec.rowId}\u0001${rec.colId}`;
          if (settled.has(key)) return true;
          if (!isLive(rec, stack)) return false;
          settled.add(key);
          return true;
        });
        if (step.length) kept.unshift(step);
      }
      return kept;
    };
    this.undoStack = filter(this.undoStack, 'undo');
    this.redoStack = filter(this.redoStack, 'redo');
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
