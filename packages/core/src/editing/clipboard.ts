import { formatLocalDate } from '../values/cell-value.js';
import { parseLocalDate, parseLocaleNumber } from '../values/value-semantics.js';

/**
 * Parses clipboard text as a table: rows separated by line breaks, cells by tabs. Cells in
 * double quotes may contain tabs, line breaks and doubled quotes (`""`), as spreadsheets
 * write them. A trailing line break does not add an empty row.
 */
export function parseClipboardTable(text: string): string[][] {
  if (!text) return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let atCellStart = true;
  while (i < text.length) {
    const ch = text[i]!;
    if (atCellStart && ch === '"') {
      // Quoted cell: read up to the closing quote
      let j = i + 1;
      let value = '';
      let closed = false;
      while (j < text.length) {
        if (text[j] === '"') {
          if (text[j + 1] === '"') {
            value += '"';
            j += 2;
            continue;
          }
          closed = true;
          j++;
          break;
        }
        value += text[j];
        j++;
      }
      const next = text[j];
      if (closed && (next === undefined || next === '\t' || next === '\n' || next === '\r')) {
        cell = value;
        i = j;
        atCellStart = false;
        continue;
      }
      // Not a well-formed quoted cell: take the quote literally
    }
    if (ch === '\t') {
      row.push(cell);
      cell = '';
      atCellStart = true;
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atCellStart = true;
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += ch;
    atCellStart = false;
    i++;
  }
  if (!atCellStart || cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Clipboard text compared with the text the grid copied: line breaks as `\n` and without a
 * trailing one, since the system clipboard may turn `\n` into `\r\n` (Windows) or add one.
 */
export function clipboardTextKey(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
}

/**
 * Reads a pasted number, also as copied from formatted cells: currency symbols, spaces,
 * thousands separators, `%`, and accounting negatives such as `(1,250)`. Separators are
 * read in `locale` (the grid's `locale`; `undefined` means the runtime default) by
 * `parseLocaleNumber`: in `en-US` `1,250` is 1250 and `3,5` is 3.5, in `de-DE` `1.250` is
 * 1250 (but `1234.567` is 1234.567). Returns `null` when the text is not a number. The grid
 * reads its own copies of numbers in columns without a `valueFormatter` with `Number()`
 * instead, so that `1.234` copied in `de-DE` pastes back as 1.234.
 */
export function parsePastedNumber(text: string, locale?: string): number | null {
  let s = text.trim();
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[\s\u00a0\u202f]/g, '').replace(/[^\d.,\-+eE]/g, '');
  if (!/\d/.test(s)) return null;
  const num = parseLocaleNumber(s, locale);
  if (num === null) return null;
  return negative ? -Math.abs(num) : num;
}

/**
 * `n` times 10 to the power `digits`, by moving the decimal point in its text, so that
 * `12.3` shifted by -2 is exactly `0.123` (`12.3 / 100` is `0.12300000000000001`).
 */
export function shiftDecimal(n: number, digits: number): number {
  const [mantissa, exponent = '0'] = String(n).split('e');
  return Number(`${mantissa}e${Number(exponent) + digits}`);
}

/**
 * How a number preset reads pasted text: the text as copied from its own cells, and the
 * grid's `locale`. Returns `null` when the text is not a number for this column.
 */
export type PasteNumberParser = (text: string, gridLocale: string | undefined) => number | null;

/**
 * Paste parsers of the built-in number presets, keyed by their `valueFormatter` so they
 * survive `...spread` and drop out when an app replaces the formatter. Unlike a
 * `valueParser`, they apply to pasted text only, not to text typed into the editor.
 */
const pasteNumberParsers = new WeakMap<object, PasteNumberParser>();

/** Gives a preset's `valueFormatter` the paste parser that reads its output back. */
export function markPasteNumberParser<F extends object>(formatter: F, parse: PasteNumberParser): F {
  pasteNumberParsers.set(formatter, parse);
  return formatter;
}

/** The paste parser a formatter was given by {@link markPasteNumberParser}, if any. */
export function getPasteNumberParser(formatter: unknown): PasteNumberParser | undefined {
  return typeof formatter === 'function' ? pasteNumberParsers.get(formatter) : undefined;
}

/** Text compared as shown: case, spacing (any kind of space) and direction marks ignored. */
export function normalizeShownText(text: string): string {
  return text
    .replace(/[\u200e\u200f\u061c]/g, '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .replace(/\u2212/g, '-')
    .trim()
    .toLowerCase();
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i;

/** The kind of value a date cell holds: a Date, a timestamp, or text. */
type DateShape = 'date' | 'number' | 'iso' | 'iso-time' | 'text';

function dateShapeOf(value: unknown): DateShape | null {
  if (value instanceof Date) return 'date';
  if (typeof value === 'number') return 'number';
  if (typeof value !== 'string' || value.trim() === '') return null;
  const text = value.trim();
  if (ISO_DATE.test(text)) return 'iso';
  if (ISO_DATE_TIME.test(text)) return 'iso-time';
  return 'text';
}

/** A Date as a value of the given kind (`'text'` cells are handled by the caller). */
function shapeDate(date: Date, shape: Exclude<DateShape, 'text'>): unknown {
  if (shape === 'date') return date;
  if (shape === 'number') return date.getTime();
  const midnight =
    date.getHours() === 0 &&
    date.getMinutes() === 0 &&
    date.getSeconds() === 0 &&
    date.getMilliseconds() === 0;
  return shape === 'iso' && midnight ? formatLocalDate(date) : date.toISOString();
}

/** Letters, digits and the rest of a date text, so `Jan 5, 2024` and `Feb 16, 2024` match. */
function textPattern(text: string): string {
  return normalizeShownText(text)
    .replace(/\p{L}+/gu, 'a')
    .replace(/\d+/g, '0');
}

/**
 * Dates a formatted text may stand for: day, month and year in each order the numbers allow
 * (`03/02/2024` is 3 February or 2 March), and what `Date.parse` reads. The caller keeps only
 * a date the column formats as the same text, as `Date.parse` alone accepts nearly anything.
 */
function dateCandidates(text: string): Date[] {
  const out: Date[] = [];
  const add = (y: number, m: number, d: number) => {
    const years = y < 100 ? [2000 + y, 1900 + y] : [y];
    for (const year of years) {
      const iso = `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const date = parseLocalDate(iso);
      if (date) out.push(date);
    }
  };
  const groups = text.match(/\d+/g) ?? [];
  if (groups.length === 3 && !/\p{L}/u.test(text)) {
    const [a, b, c] = groups.map(Number) as [number, number, number];
    if (groups[0]!.length === 4) add(a, b, c);
    else {
      add(c, b, a);
      add(c, a, b);
    }
  }
  const parsed = Date.parse(text);
  if (!Number.isNaN(parsed)) out.push(new Date(parsed));
  return out;
}

/**
 * Reads text pasted into a date column, keeping the kind of value the cell holds: a Date
 * stays a Date, a timestamp a number and text stays text (an empty cell gets text). Accepts:
 *
 * - `YYYY-MM-DD` (days that do not exist, such as `2024-02-31`, are not dates) and ISO
 *   date-times such as `2024-03-10T23:30:00Z`;
 * - the text the column shows for a date, checked with `format` (the cell's formatted text
 *   for a value): `31/12/2024` in a column that formats dates `en-GB`;
 * - in a cell holding a timestamp, a whole number;
 * - in a cell holding other date text (`Jan 5, 2024`), text of the same pattern that
 *   `Date.parse` reads.
 *
 * Empty text clears the cell (`null`). Anything else is `{ ok: false }`, so the paste skips
 * the cell.
 */
export function parsePastedDate(
  text: string,
  oldValue: unknown,
  format: (value: unknown) => string | null,
): { ok: true; value: unknown } | { ok: false } {
  const trimmed = text.trim();
  if (trimmed === '') return { ok: true, value: null };
  const shape = dateShapeOf(oldValue);
  // The cell's own text pasted back is no change
  const shown = normalizeShownText(trimmed);
  if (
    shape !== null &&
    format(oldValue) !== null &&
    normalizeShownText(format(oldValue)!) === shown
  ) {
    return { ok: true, value: oldValue };
  }
  if (ISO_DATE.test(trimmed)) {
    const date = parseLocalDate(trimmed);
    if (!date) return { ok: false };
    if (shape === 'date' || shape === 'number') return { ok: true, value: shapeDate(date, shape) };
    return { ok: true, value: trimmed };
  }
  const isoTime = ISO_DATE_TIME.exec(trimmed);
  if (isoTime) {
    const ms = Date.parse(trimmed.replace(' ', 'T'));
    if (!parseLocalDate(isoTime[1]!) || Number.isNaN(ms)) return { ok: false };
    if (shape === 'date' || shape === 'number') {
      return { ok: true, value: shapeDate(new Date(ms), shape) };
    }
    return { ok: true, value: trimmed };
  }
  if (shape === 'number' && /^-?\d+$/.test(trimmed)) return { ok: true, value: Number(trimmed) };
  const candidates = dateCandidates(trimmed);
  if (shape === 'text') {
    const ok = candidates.length > 0 && textPattern(trimmed) === textPattern(String(oldValue));
    return ok ? { ok: true, value: trimmed } : { ok: false };
  }
  // An empty cell takes text, or a Date when only a Date formats as the pasted text
  const shapes: Array<Exclude<DateShape, 'text'>> = shape === null ? ['iso', 'date'] : [shape];
  for (const candidate of candidates) {
    for (const s of shapes) {
      const value = shapeDate(candidate, s);
      const formatted = format(value);
      if (formatted !== null && normalizeShownText(formatted) === shown) return { ok: true, value };
    }
  }
  return { ok: false };
}
