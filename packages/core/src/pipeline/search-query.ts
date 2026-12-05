import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';

/**
 * The global search's query syntax (`searchSyntax`): free words, plus terms scoped to a
 * column by its id, field or header name:
 *
 * - `status:active` the column contains "active" (for number columns: equals)
 * - `status="on hold"` (or `=`) the column is exactly that, ignoring case
 * - `battery<20`, `battery>=50`, `hired>2024-01-01`, `amount!=0` compare numbers and dates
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
      });
    }
  }
  return { words, terms };
}

function toComparable(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'string') {
    // Dates: `2024`-`01` means the 1st; a day without a time is local midnight
    const day = /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const d = new Date(`${day}T00:00:00`);
      return Number.isNaN(d.getTime()) ? null : d.getTime();
    }
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(day)) {
      const ms = Date.parse(day);
      return Number.isNaN(ms) ? null : ms;
    }
    const n = Number(value.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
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
        const a = toComparable(raw);
        const b = toComparable(term.value);
        if (a !== null && b !== null) return a === b;
      }
      return texts.some((t) => t.includes(term.value));
    }
    case '=':
      return texts.some((t) => t === term.value);
    case '!=':
      return !texts.some((t) => t === term.value);
    default: {
      const a = toComparable(
        raw instanceof Date || typeof raw === 'number' ? raw : (raw ?? formatted),
      );
      const b = toComparable(term.value);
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
