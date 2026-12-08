import { normalizeForSearch } from '../pipeline/search-query.js';

/**
 * Where `query` occurs in `text`, ignoring case and accents as the search does: `[start, end)`
 * offsets in the original text (not in its normalised form, whose length can differ), without
 * overlaps, in order.
 */
export function findTextRanges(text: string, query: string): Array<[number, number]> {
  const q = normalizeForSearch(query.trim());
  if (!q || !text) return [];
  let norm = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const ch of text) {
    const n = normalizeForSearch(ch);
    // A combining mark (normalised away) belongs to the character before it
    if (n.length === 0 && ends.length > 0) {
      for (let k = ends.length - 1; k >= 0 && ends[k] === offset; k--) ends[k] = offset + ch.length;
    }
    for (let k = 0; k < n.length; k++) {
      starts.push(offset);
      ends.push(offset + ch.length);
    }
    norm += n;
    offset += ch.length;
  }
  const out: Array<[number, number]> = [];
  let from = 0;
  for (;;) {
    const at = norm.indexOf(q, from);
    if (at === -1) break;
    out.push([starts[at]!, ends[at + q.length - 1]!]);
    from = at + q.length;
  }
  return out.length === 0 && /^\d+$/.test(q) ? digitRanges(text, q) : out;
}

/** Thousands separators of `Intl.NumberFormat` across locales (`,` `.` `'` `’` and spaces). */
const GROUP_SEPARATOR = /[,.'’   ]/;

/**
 * Where an all-digit query occurs in `text` when separators between two digits are ignored,
 * so `12345` highlights the shown `12,345` (find counts such a cell by its raw number).
 */
function digitRanges(text: string, q: string): Array<[number, number]> {
  let kept = '';
  const offsets: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const between = /\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '');
    if (between && GROUP_SEPARATOR.test(ch)) continue;
    kept += ch;
    offsets.push(i);
  }
  const out: Array<[number, number]> = [];
  let from = 0;
  for (;;) {
    const at = kept.indexOf(q, from);
    if (at === -1) return out;
    out.push([offsets[at]!, offsets[at + q.length - 1]! + 1]);
    from = at + q.length;
  }
}

/** How often an already normalised query occurs in `text` (the fast path of a full scan). */
export function countMatches(text: string, normalizedQuery: string): number {
  if (!text || !normalizedQuery) return 0;
  const norm = normalizeForSearch(text);
  let count = 0;
  let from = 0;
  for (;;) {
    const at = norm.indexOf(normalizedQuery, from);
    if (at === -1) return count;
    count++;
    from = at + normalizedQuery.length;
  }
}

/** One cell with matches, in display order. */
export interface FindCell {
  rowId: string;
  colId: string;
  count: number;
}

/** The active match: a cell and which of its matches (0-based). */
export interface FindActive {
  rowId: string;
  colId: string;
  occurrence: number;
}

/** The cell and occurrence of the match at a global position (0-based), or null. */
export function findMatchAt(cells: readonly FindCell[], index: number): FindActive | null {
  if (index < 0) return null;
  let left = index;
  for (const cell of cells) {
    if (left < cell.count) return { rowId: cell.rowId, colId: cell.colId, occurrence: left };
    left -= cell.count;
  }
  return null;
}

/** The global position (0-based) of a match, or -1 when that match no longer exists. */
export function findIndexOf(cells: readonly FindCell[], active: FindActive): number {
  let index = 0;
  for (const cell of cells) {
    if (cell.rowId === active.rowId && cell.colId === active.colId) {
      return active.occurrence < cell.count ? index + active.occurrence : -1;
    }
    index += cell.count;
  }
  return -1;
}
