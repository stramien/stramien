import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { parseLocalDate, parseLocaleNumber, toLocalDayMs } from '../values/value-semantics.js';

/**
 * The global search's query syntax (`searchSyntax`): free words, plus terms scoped to a
 * column by its id, field or header name:
 *
 * - `status:active` the column contains "active" (for number columns: equals)
 * - `status="on hold"` (or `=`) the column is exactly that, ignoring case
 * - `battery<20`, `battery>=50`, `hired>2024-01-01`, `amount!=0` compare numbers and dates.
 *   Numbers read in the grid's `locale` (`price>1,000` in English, `price>1.000` in German).
 *   A date without a time (`2024-01-31`, `2024-01` for the 1st) compares calendar days, so a
 *   cell at 14:00 on the 31st is `<=2024-01-31`; a date with a time compares the moment.
 * - `city:"new york"` quotes keep spaces in a value; `"exact phrase"` as a free term
 * - `-status:done` (a scoped term only) excludes matching rows
 *
 * A word whose prefix is not a column (`10:30`, `https://…`) stays a free word.
 */
export type SearchOperator = ':' | '=' | '!=' | '>' | '<' | '>=' | '<=';

export interface ScopedSearchTerm<TData> {
  col: ResolvedColDef<TData, unknown>;
  op: SearchOperator;
  /** Normalized (lower case, no accents) value. */
  value: string;
  negate: boolean;
  /** BCP 47 locale the value's number is read in (`undefined`: the runtime default). */
  locale?: string;
}

export interface ParsedSearchQuery<TData> {
  /** Normalized free words and phrases, each matched against the whole row. */
  words: string[];
  terms: ScopedSearchTerm<TData>[];
}

export function normalizeForSearch(input: string): string {
  return input.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** `Unit Price`, `unit_price` and `unitPrice` all match a column called "Unit price". */
function columnKey(text: string): string {
  return normalizeForSearch(text).replace(/[\s_\-.]+/g, '');
}

const TOKEN = /(-?)([^\s:<>=!"]+)(:|>=|<=|!=|>|<|=)("([^"]*)"?|\S*)|"([^"]*)"?|(\S+)/g;

export function parseSearchQuery<TData>(
  query: string,
  columns: ResolvedColDef<TData, unknown>[],
  syntax = true,
  /** The grid's `locale`, for numbers in scoped terms. */
  locale?: string,
): ParsedSearchQuery<TData> {
  const trimmed = query.trim();
  if (!trimmed) return { words: [], terms: [] };
  if (!syntax) {
    return { words: normalizeForSearch(trimmed).split(/\s+/).filter(Boolean), terms: [] };
  }
  const byKey = new Map<string, ResolvedColDef<TData, unknown>>();
  for (const col of columns) {
    if (isUtilityColumn(col)) continue;
    for (const name of [col.colId, col.field, col.headerName]) {
      if (!name) continue;
      const key = columnKey(name);
      if (key && !byKey.has(key)) byKey.set(key, col);
    }
  }
  const words: string[] = [];
  const terms: ScopedSearchTerm<TData>[] = [];
  const addWords = (text: string) => {
    for (const w of normalizeForSearch(text).split(/\s+/)) if (w) words.push(w);
  };
  for (const m of trimmed.matchAll(TOKEN)) {
    const [whole, minus, key, op, rawValue, quoted, phrase, word] = m;
    if (word !== undefined) {
      addWords(word);
    } else if (phrase !== undefined) {
      const p = normalizeForSearch(phrase).trim();
      if (p) words.push(p);
    } else if (key !== undefined && op !== undefined) {
      const col = byKey.get(columnKey(key));
      const value = quoted ?? rawValue ?? '';
      if (!col || value === '') {
        // Not a column (a time, a URL) or no value yet: search for the text as typed
        addWords(whole);
        continue;
      }
      terms.push({
        col,
        op: op as SearchOperator,
        value: normalizeForSearch(value),
        negate: minus === '-',
        locale,
      });
    }
  }
  return { words, terms };
}

/** `2024-01` as `2024-01-01`; other text unchanged. */
function monthToDay(value: string): string {
  return /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value;
}

/**
 * A value as a number to compare: numbers, Date moments, `YYYY-MM-DD` (local midnight; a
 * month means its 1st) and `YYYY-MM-DD HH:MM` date-times, and number text read in `locale`.
 */
function toComparable(value: unknown, locale: string | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'string') {
    const day = monthToDay(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return parseLocalDate(day)?.getTime() ?? null;
    // Search values are lower case: `2024-01-31t13:00` is read as `2024-01-31T13:00`
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/i.test(value)) {
      const ms = Date.parse(value.toUpperCase());
      return Number.isNaN(ms) ? null : ms;
    }
    return parseLocaleNumber(value, locale);
  }
  return null;
}

/**
 * The calendar day of a date operand without a time (`2024-01-31`, or `2024-01` for the
 * 1st), as a day number of {@link toLocalDayMs}; `null` for a day that does not exist and
 * `undefined` when the operand is not such a date.
 */
function operandDay(value: string): number | null | undefined {
  const day = monthToDay(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  return toLocalDayMs(day);
}

/** Whether a row matches one scoped term (before `negate`). */
export function matchesSearchTerm<TData>(
  term: ScopedSearchTerm<TData>,
  raw: unknown,
  formatted: string,
): boolean {
  const texts = [normalizeForSearch(formatted)];
  if (raw !== null && raw !== undefined && typeof raw !== 'object') {
    const r = normalizeForSearch(String(raw));
    if (r !== texts[0]) texts.push(r);
  }
  switch (term.op) {
    case ':': {
      if (term.col.dataType === 'number' || typeof raw === 'number') {
        const a = toComparable(raw, term.locale);
        const b = toComparable(term.value, term.locale);
        if (a !== null && b !== null) return a === b;
      }
      return texts.some((t) => t.includes(term.value));
    }
    case '=':
      return texts.some((t) => t === term.value);
    case '!=':
      return !texts.some((t) => t === term.value);
    default: {
      const cell = raw instanceof Date || typeof raw === 'number' ? raw : (raw ?? formatted);
      // A date without a time compares calendar days, as the date filter does
      const day = operandDay(term.value);
      const a =
        day === undefined
          ? toComparable(cell, term.locale)
          : toLocalDayMs(typeof cell === 'string' ? monthToDay(cell) : cell);
      const b = day === undefined ? toComparable(term.value, term.locale) : day;
      if (a === null || b === null) return false;
      if (term.op === '>') return a > b;
      if (term.op === '<') return a < b;
      if (term.op === '>=') return a >= b;
      return a <= b;
    }
  }
}

/** Whether a row passes all scoped terms of a query. */
export function matchesSearchTerms<TData>(
  node: RowNode<TData>,
  terms: ScopedSearchTerm<TData>[],
  api: GridApi<TData>,
  getRaw: (
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    api: GridApi<TData>,
  ) => unknown,
  getFormatted: (
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    raw: unknown,
    api: GridApi<TData>,
  ) => string,
): boolean {
  for (const term of terms) {
    const raw = getRaw(node, term.col, api);
    const hit = matchesSearchTerm(term, raw, getFormatted(node, term.col, raw, api));
    if (hit === term.negate) return false;
  }
  return true;
}
