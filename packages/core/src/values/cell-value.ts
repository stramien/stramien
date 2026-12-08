import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';

/**
 * The single place that reads and writes cell values by column. A column's value comes from
 * its `valueGetter`, or else from its `field`, where a dotted field (`'address.city'`) walks
 * into nested objects. `pipeline/filter-engine.ts` re-exports the getters, so existing imports
 * keep working.
 */

/**
 * Path segments that are never read or written: walking them reaches or replaces an object's
 * prototype, so a field such as `'__proto__.isAdmin'` from untrusted data could write to
 * `Object.prototype` (prototype pollution).
 */
function isUnsafeSegment(segment: string): boolean {
  return segment === '__proto__' || segment === 'constructor' || segment === 'prototype';
}

const warnedFields = new Set<string>();

/**
 * The raw value of a cell: the column's `valueGetter` result, or the (dotted) field's value.
 * A field with a `__proto__`, `constructor` or `prototype` segment reads as `undefined`.
 *
 * A synthesized group row (`node.isGroupRow`) only has partial data, so its value comes from
 * {@link RowNode.aggData} (the column's aggregate) or {@link RowNode.groupData} (a grouped
 * column's value, the tree column's key), and else from its field. A `valueGetter` is never
 * called for a group row: such a column without an aggregate reads as `undefined`.
 */
export function getRawCellValue<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  api: GridApi<TData>,
): unknown {
  if (node.isGroupRow) {
    const { aggData, groupData } = node;
    if (aggData && Object.hasOwn(aggData, colDef.colId)) return aggData[colDef.colId];
    if (groupData && Object.hasOwn(groupData, colDef.colId)) return groupData[colDef.colId];
    if (colDef.valueGetter) return undefined;
  } else if (colDef.valueGetter) {
    return colDef.valueGetter({ data: node.data, node, colDef, api });
  }
  if (!colDef.field) return undefined;
  const field = colDef.field;
  if (!field.includes('.')) {
    if (isUnsafeSegment(field)) return undefined;
    return (node.data as Record<string, unknown>)?.[field];
  }
  let current: unknown = node.data;
  for (const part of field.split('.')) {
    if (current == null || typeof current !== 'object' || isUnsafeSegment(part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Writes `value` at a (dotted) field of `target`, so `setFieldValue(row, 'address.city',
 * 'Utrecht')` mirrors what {@link getRawCellValue} reads, creating missing intermediate levels
 * as plain objects.
 *
 * A field with a `__proto__`, `constructor` or `prototype` segment is not written (a console
 * warning names it once): such paths could otherwise write to `Object.prototype`.
 *
 * @returns `false` when the field was refused, `true` when the value was written.
 */
export function setFieldValue(
  target: Record<string, unknown>,
  field: string,
  value: unknown,
): boolean {
  const parts = field.split('.');
  if (parts.some(isUnsafeSegment)) {
    if (!warnedFields.has(field)) {
      warnedFields.add(field);
      console.warn(
        `[stramien] Field "${field}" was not written: __proto__, constructor and prototype are not allowed in field paths.`,
      );
    }
    return false;
  }
  let current: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    // Every string-keyed member of Object.prototype other than the refused segments is a
    // function, so this replaces it with an own object instead of walking into it
    if (typeof current[key] !== 'object' || current[key] === null) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]!] = value;
  return true;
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
