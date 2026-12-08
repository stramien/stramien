import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import type { Translate } from '../i18n/locale-text.js';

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

type NumberFormatFn = (value: number) => string;

const numberFormats = new Map<string, NumberFormatFn>();

/** `Intl.NumberFormat` for `locale`, or for the runtime locale when the tag is not valid. */
function safeNumberFormat(
  locale: string | undefined,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(locale, options);
  } catch {
    return new Intl.NumberFormat(undefined, options);
  }
}

/** Options of {@link getNumberFormat}. */
export interface NumberFormatOptions {
  /** Exactly this many decimals. Default: `undefined`, 0 to 2 decimals. */
  decimals?: number;
  /**
   * Thousands separators: `'min2'` (default) from five digits on (`2024`, `12,345`), `true`
   * always (`2,024`), `false` never.
   */
  grouping?: boolean | 'min2';
}

/**
 * A cached number formatter for `locale` (an invalid tag falls back to the runtime locale).
 * Without `decimals` it shows 0 to 2 decimals. Engines without `useGrouping: 'min2'` get the
 * same result from a non-grouping format below 10000. It never returns a negative zero:
 * `-0.001` shows as `0`.
 */
export function getNumberFormat(
  locale: string | undefined,
  options: NumberFormatOptions = {},
): NumberFormatFn {
  const { decimals, grouping = 'min2' } = options;
  const key = `${locale ?? ''}\u0001${decimals ?? ''}\u0001${grouping}`;
  const cached = numberFormats.get(key);
  if (cached) return cached;
  const digits: Intl.NumberFormatOptions =
    decimals === undefined
      ? { maximumFractionDigits: 2 }
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  let format: NumberFormatFn;
  if (grouping === 'min2') {
    const min2 = safeNumberFormat(locale, { ...digits, useGrouping: 'min2' });
    if (min2.resolvedOptions().useGrouping === 'min2') {
      format = (n) => min2.format(n);
    } else {
      const always = safeNumberFormat(locale, { ...digits, useGrouping: true });
      const never = safeNumberFormat(locale, { ...digits, useGrouping: false });
      format = (n) => (Math.abs(n) >= 10000 ? always : never).format(n);
    }
  } else {
    const fmt = safeNumberFormat(locale, { ...digits, useGrouping: grouping });
    format = (n) => fmt.format(n);
  }
  // A small negative number rounds to "-0" (or "-0.00"): show it without the sign. Compared
  // with the format of -0 itself, as locales such as 'ar-EG' have their own digits
  const negativeZero = format(-0);
  const formatter: NumberFormatFn = (n) => {
    const text = format(n);
    return text === negativeZero ? format(0) : text;
  };
  numberFormats.set(key, formatter);
  return formatter;
}

/** The grid's `locale` option, read defensively so partial `GridApi` objects keep working. */
export function getGridLocale<TData>(api: GridApi<TData> | undefined): string | undefined {
  return typeof api?.getLocale === 'function' ? api.getLocale() : undefined;
}

/** Options of {@link getFormattedCellValue}. */
/**
 * How a built-in `valueFormatter` wants averages: `'exact'` when it fixes its own decimals
 * (`numberColumn`, `percentColumn`, `currencyColumn`), `'rounded'` to two decimals when it
 * shows numbers as typed (inferred id columns). Keyed by the formatter function, so it
 * survives `...spread`. See `averageForFormatter` in aggregate.ts.
 */
const averageInputs = new WeakMap<object, 'exact' | 'rounded'>();

/** Marks a built-in formatter with how it wants averages (see above). Returns the formatter. */
export function markAverageInput<F extends object>(formatter: F, input: 'exact' | 'rounded'): F {
  averageInputs.set(formatter, input);
  return formatter;
}

/** How a formatter was marked by {@link markAverageInput}, if at all. */
export function getAverageInput(formatter: unknown): 'exact' | 'rounded' | undefined {
  return typeof formatter === 'function' ? averageInputs.get(formatter) : undefined;
}

export interface FormatCellValueOptions {
  /**
   * `false` gives `String(value)` where the implicit number format would apply, for text that
   * must stay lossless or stable: CSV export, copy, set-filter keys, group and pivot keys.
   * Columns with a `valueFormatter` are formatted either way. Default: `true`.
   */
  implicitFormat?: boolean;
  /**
   * `true` gives the text of the cell's set-filter, row group and pivot key (implies
   * `implicitFormat: false`). It is the formatted text, except for a built-in formatter whose
   * text follows `localeText`: `booleanColumn()` gives `'Yes'` / `'No'` (or its own
   * `trueLabel` / `falseLabel`) in every language, so saved filters keep working.
   */
  key?: boolean;
}

/**
 * The language-independent key of a built-in formatter whose text follows `localeText`, and
 * the text that key shows. Keyed by the formatter function, so it survives `...spread`; a
 * column with a `valueFormatter` of its own keys on that formatter's text.
 */
export interface SetKeyCodec {
  /** The key text of a cell value (`''` for an empty cell, which keys as `(Blank)`). */
  key: (value: unknown) => string;
  /** The text a key shows in the grid's language; other keys show as they are. */
  label: (key: string, t: Translate) => string;
}

const setKeyCodecs = new WeakMap<object, SetKeyCodec>();

/** Gives a built-in formatter a language-independent key (see above). Returns the formatter. */
export function markSetKeyCodec<F extends object>(formatter: F, codec: SetKeyCodec): F {
  setKeyCodecs.set(formatter, codec);
  return formatter;
}

/** The key codec of a column's `valueFormatter`, if it was marked by {@link markSetKeyCodec}. */
export function getSetKeyCodec(formatter: unknown): SetKeyCodec | undefined {
  return typeof formatter === 'function' ? setKeyCodecs.get(formatter) : undefined;
}

/**
 * The text a cell shows: the column's `valueFormatter` result, or else `''` for null and
 * undefined, `YYYY-MM-DD` for a Date and `String(value)` for anything else, except for this
 * implicit format of finite numbers:
 *
 * - In a `dataType: 'number'` column, numbers show in the grid's `locale` with at most two
 *   decimals and thousands separators from five digits on: `12,345`, `3.14`, `2024`
 *   (`12.345` and `3,14` in `'de-DE'`).
 * - In other columns, a group row's `avg` shows at most two decimals, as it does with the
 *   plain formatter `inferColumnDefs` gives id columns.
 *
 * `{ implicitFormat: false }` skips the implicit format and gives `String(value)`.
 */
export function getFormattedCellValue<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  rawValue: unknown,
  api: GridApi<TData>,
  options?: FormatCellValueOptions,
): string {
  if (options?.key) {
    const codec = getSetKeyCodec(colDef.valueFormatter);
    if (codec) return codec.key(rawValue);
    options = { implicitFormat: false };
  }
  if (colDef.valueFormatter) {
    // A formatter that shows numbers as typed gets a group row's average with two decimals
    const value =
      node.isGroupRow &&
      colDef.aggFunc === 'avg' &&
      typeof rawValue === 'number' &&
      options?.implicitFormat !== false &&
      averageInputs.get(colDef.valueFormatter) === 'rounded'
        ? Math.round(rawValue * 100) / 100 || 0
        : rawValue;
    return colDef.valueFormatter({
      value,
      data: node.data,
      node,
      colDef,
      api,
    });
  }
  if (rawValue === null || rawValue === undefined) return '';
  if (rawValue instanceof Date) return formatLocalDate(rawValue);
  if (
    typeof rawValue === 'number' &&
    Number.isFinite(rawValue) &&
    options?.implicitFormat !== false
  ) {
    if (colDef.dataType === 'number') return getNumberFormat(getGridLocale(api))(rawValue);
    // The aggregate's rounding (aggregate.ts roundAggregate), without a negative zero
    if (node.isGroupRow && colDef.aggFunc === 'avg') {
      return String(Math.round(rawValue * 100) / 100 || 0);
    }
  }
  return String(rawValue);
}

/**
 * `true` for text that is a finite number as written (`'-1250'`, `' 3.5 '`, `'1e3'`).
 * Empty and whitespace-only text is not a number, although `Number(' ')` is 0.
 */
export function isPlainNumberText(value: string): boolean {
  return value.trim() !== '' && Number.isFinite(Number(value));
}
