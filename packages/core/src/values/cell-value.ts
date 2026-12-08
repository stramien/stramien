import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';

/**
 * The single place that reads and writes cell values by column. A column's value comes from
 * its `valueGetter`, or else from its `field`, where a dotted field (`'address.city'`) walks
 * into nested objects. `pipeline/filter-engine.ts` re-exports the getters, so existing imports
 * keep working.
 */

/** The raw value of a cell: the column's `valueGetter` result, or the (dotted) field's value. */
export function getRawCellValue<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  api: GridApi<TData>,
): unknown {
  if (colDef.valueGetter) {
    return colDef.valueGetter({ data: node.data, node, colDef, api });
  }
  if (!colDef.field) return undefined;
  const field = colDef.field;
  if (!field.includes('.')) {
    return (node.data as Record<string, unknown>)?.[field];
  }
  let current: unknown = node.data;
  for (const part of field.split('.')) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Writes `value` at a (dotted) field of `target`, creating missing intermediate objects, so
 * `setFieldValue(row, 'address.city', 'Utrecht')` mirrors what {@link getRawCellValue} reads.
 */
export function setFieldValue(
  target: Record<string, unknown>,
  field: string,
  value: unknown,
): void {
  if (!field.includes('.')) {
    target[field] = value;
    return;
  }
  const parts = field.split('.');
  let current: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    if (typeof current[key] !== 'object' || current[key] === null) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]!] = value;
}

/**
 * Formats a Date as `YYYY-MM-DD` using its local calendar day. Dates built with
 * `new Date(y, m, d)` represent local midnight, so formatting them in UTC would shift
 * them to the previous day for anyone east of Greenwich.
 */
export function formatLocalDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * The text a cell shows: the column's `valueFormatter` result, or else `''` for null and
 * undefined, `YYYY-MM-DD` for a Date and `String(value)` for anything else.
 */
export function getFormattedCellValue<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  rawValue: unknown,
  api: GridApi<TData>,
): string {
  if (colDef.valueFormatter) {
    return colDef.valueFormatter({
      value: rawValue,
      data: node.data,
      node,
      colDef,
      api,
    });
  }
  if (rawValue === null || rawValue === undefined) return '';
  if (rawValue instanceof Date) return formatLocalDate(rawValue);
  return String(rawValue);
}

/**
 * `true` for text that is a finite number as written (`'-1250'`, `' 3.5 '`, `'1e3'`).
 * Empty and whitespace-only text is not a number, although `Number(' ')` is 0.
 */
export function isPlainNumberText(value: string): boolean {
  return value.trim() !== '' && Number.isFinite(Number(value));
}
