import { parseLocaleNumber } from '../values/value-semantics.js';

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
 * Reads a pasted number, also as copied from formatted cells: currency symbols, spaces,
 * thousands separators, `%`, and accounting negatives such as `(1,250)`. Separators are
 * read in `locale` (the grid's `locale`; `undefined` means the runtime default) by
 * `parseLocaleNumber`: in `en-US` `1,250` is 1250 and `3,5` is 3.5, in `de-DE` `1.250` is
 * 1250. Returns `null` when the text is not a number.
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
