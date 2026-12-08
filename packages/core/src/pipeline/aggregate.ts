import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { getRawCellValue, isPlainNumberText } from '../values/cell-value.js';

/**
 * The one set of aggregation rules behind group rows, pivot cells, the pinned summary row,
 * the selected-cells summary and column insights, so they always agree on the same cells.
 *
 * - A cell is **numeric** when it holds a finite number, or text that is a finite number as
 *   written (`'12'`, `' 3.5 '`), whatever the column's `dataType`. `NaN`, `Infinity`, blank
 *   and whitespace-only text, booleans, dates and other objects are not numeric.
 * - `sum`, `avg`, `min` and `max` use the numeric cells only; nothing is coerced to 0.
 * - `count` counts every cell that is not `null`, `undefined` or `''`.
 */

/**
 * Whether a cell value takes part in numeric aggregation (see the module rules above).
 * `col` is the cell's column, so a column-specific rule can be added in one place.
 */
export function isNumericCell<TData>(raw: unknown, _col?: ResolvedColDef<TData, unknown>): boolean {
  if (typeof raw === 'number') return Number.isFinite(raw);
  return typeof raw === 'string' && isPlainNumberText(raw);
}

/** The numeric cells among `values` as numbers, in order. Other values are skipped. */
export function toAggregatableNumbers<TData>(
  values: unknown[],
  col?: ResolvedColDef<TData, unknown>,
): number[] {
  const out: number[] = [];
  for (const v of values) if (isNumericCell(v, col)) out.push(Number(v));
  return out;
}

/** Whether a cell counts for the `count` aggregate: anything but `null`, `undefined` or `''`. */
export function isCountedCell(raw: unknown): boolean {
  return raw !== null && raw !== undefined && raw !== '';
}

/**
 * The column's `aggFunc` over the cells of `nodes`. Built-in functions follow the module
 * rules: `sum` of nothing is 0, `avg` of nothing is 0 (so formatters never receive null),
 * `min` and `max` of nothing are `null`. A function `aggFunc` gets the raw values and the
 * nodes. Returns `undefined` when the column has no `aggFunc`.
 */
export function aggregate<TData>(
  col: ResolvedColDef<TData, unknown>,
  nodes: RowNode<TData>[],
  api: GridApi<TData>,
): unknown {
  if (!col.aggFunc) return undefined;
  const values = nodes.map((n) => getRawCellValue(n, col, api));
  if (typeof col.aggFunc === 'function') {
    return col.aggFunc({ values, nodes, colDef: col, api });
  }
  if (col.aggFunc === 'count') return values.filter(isCountedCell).length;
  const nums = toAggregatableNumbers(values, col);
  switch (col.aggFunc) {
    case 'sum':
      return nums.reduce((acc, n) => acc + n, 0);
    case 'avg':
      return nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    case 'min':
      return nums.length > 0 ? nums.reduce((a, b) => Math.min(a, b)) : null;
    case 'max':
      return nums.length > 0 ? nums.reduce((a, b) => Math.max(a, b)) : null;
  }
}

/** An aggregate rounded to at most two decimals for display (133.33 rather than 133.333…). */
export function roundAggregate(value: number): number {
  return Math.round(value * 100) / 100;
}
