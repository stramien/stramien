/**
 * The meaning of cell and input values, shared by the column filters, the floating filters,
 * the global search, paste, sorting and the column presets, so that every surface agrees on
 * what is blank, which calendar day a value falls on, what number a typed text is and whether
 * a value is true.
 */

/**
 * Whether a value counts as empty: `null`, `undefined`, `NaN`, or text that is empty or only
 * whitespace (common in CSV imports).
 */
export function isBlankValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return Number.isNaN(value);
  return String(value).trim() === '';
}

const FALSE_STRINGS = new Set(['', 'false', '0', 'no', 'off']);

/**
 * Truthiness of a boolean cell, used by `booleanColumn` and by sorting `dataType: 'boolean'`
 * columns: the strings `'false'`, `'0'`, `'no'`, `'off'` (trimmed, case-insensitive) and `''`
 * are false, other strings are true; non-strings use `Boolean()`.
 */
export function toBooleanValue(value: unknown): boolean {
  if (typeof value === 'string') return !FALSE_STRINGS.has(value.trim().toLowerCase());
  return Boolean(value);
}

/** A local Date for a year, month (1-12) and day, or null when the day does not exist. */
function localDate(year: number, month: number, day: number): Date | null {
  const date = new Date(2000, month - 1, day);
  date.setFullYear(year);
  // A rollover (2024-02-31 becomes 2 March) is not a valid date
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

/**
 * Parses `YYYY-MM-DD` into a local-midnight Date, or returns null. Days that do not exist,
 * such as `2024-02-31`, are null rather than rolled over into the next month.
 */
export function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  return localDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

/**
 * UTC milliseconds of a year, month (0-11) and day. Unlike `Date.UTC`, years 0-99 stay those
 * years instead of becoming 1900-1999, so `0001-01-01` comes before `1850-06-01`.
 */
function utcDayMs(year: number, month: number, day: number): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date.getTime();
}

/** Local calendar day of a Date, as a comparable day number (UTC ms of that y/m/d). */
function dayOf(d: Date): number | null {
  if (Number.isNaN(d.getTime())) return null;
  return utcDayMs(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Local day and time of a Date as its clock shows them, as UTC ms of that day and time. */
function clockOf(d: Date): number | null {
  const day = dayOf(d);
  if (day === null) return null;
  return (
    day + ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds()
  );
}

/** A date-time with a time zone: `Z` or an offset such as `+05:00` after the time. */
const ZONED_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/**
 * The calendar day a cell or filter value falls on, as the cell shows it, as a comparable
 * day number (UTC milliseconds of that year, month and day), or null for blank and
 * unparseable values.
 *
 * - Date objects and timestamps (numbers) use their local day.
 * - `YYYY-MM-DD` strings keep their literal day in every time zone (null if the day does not
 *   exist).
 * - Date-times with `Z` or an offset (`2024-03-10T23:30:00Z`) use the local day of that
 *   moment, so in Tokyo that example is 11 March.
 * - Date-times without a zone are local times, so their day is the literal date part.
 * - Other text is read with `Date.parse` and uses its local day.
 */
export function toLocalDayMs(value: unknown): number | null {
  return readLocal(value, dayOf);
}

/**
 * The day and time a cell value shows on the local clock, comparable with
 * {@link toLocalDayMs} (which is its midnight). Reads values the same way; a `YYYY-MM-DD`
 * string is midnight of its day.
 */
export function toLocalClockMs(value: unknown): number | null {
  return readLocal(value, clockOf);
}

/** Reads a cell or filter value as toLocalDayMs describes; `of` turns a moment into a number. */
function readLocal(value: unknown, of: (d: Date) => number | null): number | null {
  if (isBlankValue(value)) return null;
  if (value instanceof Date) return of(value);
  if (typeof value === 'number') return of(new Date(value));
  const str = String(value).trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    return localDate(y, m, d) ? utcDayMs(y, m - 1, d) : null;
  }
  if (ZONED_DATE_TIME.test(str)) return of(new Date(Date.parse(str.replace(' ', 'T'))));
  const parsed = Date.parse(str);
  if (Number.isNaN(parsed)) return null;
  return of(new Date(parsed));
}

interface NumberSeparators {
  decimal: string;
  group: string;
}

const separatorCache = new Map<string, NumberSeparators>();

/** The decimal and grouping separators of a locale (`undefined`: the runtime default). */
function numberSeparators(locale: string | undefined): NumberSeparators {
  const key = locale ?? '';
  const cached = separatorCache.get(key);
  if (cached) return cached;
  let parts: Intl.NumberFormatPart[];
  try {
    parts = new Intl.NumberFormat(locale).formatToParts(1234567.5);
  } catch {
    // An invalid language tag reads numbers as the runtime default does
    parts = new Intl.NumberFormat().formatToParts(1234567.5);
  }
  // Typed text uses `.` or `,` as the decimal separator: another symbol (`٫`) counts as `.`
  const decimal = parts.find((p) => p.type === 'decimal')?.value === ',' ? ',' : '.';
  const seps: NumberSeparators = {
    decimal,
    group: parts.find((p) => p.type === 'group')?.value ?? (decimal === ',' ? '.' : ','),
  };
  separatorCache.set(key, seps);
  return seps;
}

/**
 * Reads a number as a person types it in a locale (BCP 47; `undefined` means the runtime
 * default), or returns null when the text is not a number.
 *
 * - With both `.` and `,` in the number, the last one is the decimal separator.
 * - A separator that occurs more than once is grouping (`1,234,567`, `1.234.567`).
 * - A single separator is decimal when it is the locale's decimal separator. Otherwise it is
 *   grouping when it follows 1 to 3 digits (not starting with 0) and exactly three digits
 *   follow it, and decimal when not: in `en-US`, `1,500` is 1500 and `1,5` is 1.5; in
 *   `de-DE`, `1.500` is 1500 and `1,500` is 1.5. After a longer integer part or one of only
 *   zeros it is decimal: `1234.567` is 1234.567 and `0.001` is 0.001 in `de-DE`, `0,500` is
 *   0.5 in `en-US`.
 * - Spaces and the locale's own grouping character (a narrow space in `fr-FR`, `’` in
 *   `de-CH`) are ignored. A sign and an exponent (`1e3`) are allowed.
 */
export function parseLocaleNumber(text: string, locale?: string): number | null {
  const { decimal, group } = numberSeparators(locale);
  let s = text.trim().replace(/[\s  ]/g, '');
  if (group === "'" || group === '’') s = s.replace(/['’]/g, '');
  else if (group !== '.' && group !== ',') s = s.split(group).join('');
  const match = /^([-+]?)([\d.,]+)([eE][-+]?\d+)?$/.exec(s);
  if (!match) return null;
  const sign = match[1]!;
  let mantissa = match[2]!;
  const exponent = match[3] ?? '';
  if (!/\d/.test(mantissa) || /[.,]{2}/.test(mantissa)) return null;
  const commas = (mantissa.match(/,/g) ?? []).length;
  const dots = (mantissa.match(/\./g) ?? []).length;
  if (commas > 0 && dots > 0) {
    const decimalChar = mantissa.lastIndexOf(',') > mantissa.lastIndexOf('.') ? ',' : '.';
    const groupChar = decimalChar === ',' ? '.' : ',';
    // The decimal separator occurs once, after every grouping separator
    if ((decimalChar === ',' ? commas : dots) > 1) return null;
    mantissa = mantissa.split(groupChar).join('').replace(decimalChar, '.');
  } else if (commas + dots > 1) {
    mantissa = mantissa.replace(/[.,]/g, '');
  } else if (commas + dots === 1) {
    const at = mantissa.search(/[.,]/);
    const sep = mantissa[at]!;
    const digitsAfter = mantissa.length - at - 1;
    // A thousands group follows 1 to 3 digits that don't start with 0: after only zeros
    // (`0,500`, `0.001`) or 4+ digits (`1234.567`) the separator is decimal
    const grouping =
      sep !== decimal && /^[1-9]\d{0,2}$/.test(mantissa.slice(0, at)) && digitsAfter === 3;
    mantissa = grouping ? mantissa.replace(sep, '') : mantissa.replace(sep, '.');
  }
  const num = Number(`${sign}${mantissa}${exponent}`);
  return Number.isFinite(num) ? num : null;
}

/**
 * A number as text with the locale's decimal separator and no grouping, so that
 * {@link parseLocaleNumber} reads it back as the same number in that locale.
 */
export function formatLocaleNumber(value: number, locale?: string): string {
  const text = String(value);
  const { decimal } = numberSeparators(locale);
  return decimal === '.' ? text : text.replace('.', decimal);
}
