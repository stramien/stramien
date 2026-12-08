import type { CsvExportParams, GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import {
  getFormattedCellValue,
  getRawCellValue,
  isPlainNumberText,
} from '../pipeline/filter-engine.js';

function escapeCsvField(value: string, separator: string): string {
  const needsQuotes =
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r') ||
    value.includes(separator);
  if (!needsQuotes) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/**
 * Characters that never appear in `Intl.NumberFormat` output after the leading sign but are
 * needed to build a spreadsheet formula, expression, function call or DDE payload
 * (`-1+A1`, `-1+cmd|' /C calc'!A0`).
 */
const FORMULA_SYNTAX = /[=+\-(|!@"\t\r\n]/;

/** `true` for a finite number or a string that parses as one (`-1250`, `' 3.5 '`). */
function isNumericRaw(raw: unknown): boolean {
  if (typeof raw === 'number') return Number.isFinite(raw);
  if (typeof raw === 'bigint') return true;
  return typeof raw === 'string' && isPlainNumberText(raw);
}

/**
 * Neutralises values a spreadsheet would evaluate as a formula by prefixing `'`.
 *
 * Left unchanged:
 * - plain numbers, including negative or explicitly signed ones (`-5`, `+1.5`);
 * - text starting with `+`/`-` that a column's `valueFormatter` produced from a numeric raw
 *   value (`-$1,250`, `-5%`, `+3.2%`), as long as the rest of the text contains none of
 *   `= + - ( | ! @ "` or tab/CR/LF. The raw value cannot carry a formula, and the formatter is developer code, so
 *   the signed text is trusted; the character check still catches a formatter that splices
 *   other row data into its output. Text starting with `=`, `@`, tab or CR is always
 *   neutralised, whatever the raw value.
 */
export function neutraliseFormula(value: string, raw?: unknown): string {
  if (!FORMULA_TRIGGER.test(value)) return value;
  if (isPlainNumberText(value)) return value;
  if (
    (value[0] === '-' || value[0] === '+') &&
    isNumericRaw(raw) &&
    !FORMULA_SYNTAX.test(value.slice(1))
  ) {
    return value;
  }
  return `'${value}`;
}

/** One or more `'` followed by a formula trigger (`'=x`, `''-5`). */
const GUARDED_FORMULA = /^'+[=+\-@\t\r]/;

/**
 * {@link neutraliseFormula} for the clipboard: text that already starts with one or more `'`
 * followed by a formula trigger (`'=x`, `'-5`) gets one more `'` (`''=x`), so
 * {@link stripFormulaGuard} on paste removes only the apostrophe copy added and the text
 * pastes back unchanged.
 */
export function neutraliseClipboardText(value: string, raw?: unknown): string {
  return GUARDED_FORMULA.test(value) ? `'${value}` : neutraliseFormula(value, raw);
}

/**
 * Undoes {@link neutraliseClipboardText} on pasted text: drops one leading `'` when the text
 * is one or more `'` followed by a formula trigger (`=`, `+`, `-`, `@`, tab or CR), so
 * `'=x` becomes `=x` and `''=x` becomes `'=x`. Other text, such as `'abc`, is left as it is.
 */
export function stripFormulaGuard(text: string): string {
  return GUARDED_FORMULA.test(text) ? text.slice(1) : text;
}

/**
 * One tab-separated field, as spreadsheets write it: text containing a tab or line break, or
 * starting with `"`, goes in double quotes with inner quotes doubled, so it reads back as one
 * cell (`parseClipboardTable` and spreadsheets unquote it). Other text is written as it is.
 */
export function toTsvField(value: string): string {
  if (!/[\t\r\n]/.test(value) && value[0] !== '"') return value;
  return `"${value.replace(/"/g, '""')}"`;
}

/**
 * The columns an export writes, in display order. `suppressCsvExport` columns (such as
 * `actionsColumn()`) are left out even when listed in `columnIds`, like the selection and
 * detail columns; hidden columns only when listed or with `includeHiddenColumns`.
 */
export function selectExportColumns<TData>(
  allColumns: ResolvedColDef<TData, unknown>[],
  params: { columnIds?: string[]; includeHiddenColumns?: boolean },
): ResolvedColDef<TData, unknown>[] {
  let cols = allColumns.filter((c) => !isUtilityColumn(c) && !c.suppressCsvExport);
  if (params.columnIds && params.columnIds.length > 0) {
    const idSet = new Set(params.columnIds);
    cols = cols.filter((c) => idSet.has(c.colId));
  } else if (!params.includeHiddenColumns) {
    cols = cols.filter((c) => !c.hide);
  }
  return cols;
}

export function buildCsvString<TData>(
  rows: RowNode<TData>[],
  allColumns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  params: CsvExportParams = {},
): string {
  const separator = params.columnSeparator ?? ',';
  const sanitize = params.sanitizeFormulas ?? true;
  const toField = (value: string, raw?: unknown) =>
    escapeCsvField(sanitize ? neutraliseFormula(value, raw) : value, separator);
  const targetRows = params.onlySelected ? rows.filter((r) => r.selected) : rows;
  const cols = selectExportColumns(allColumns, params);

  const lines: string[] = [];

  if (!params.skipHeader) {
    lines.push(cols.map((c) => toField(c.headerName)).join(separator));
  }

  for (const node of targetRows) {
    const line = cols
      .map((col) => {
        const raw = getRawCellValue(node, col, api);
        // Columns without a valueFormatter export the raw number, not the display text
        const formatted = getFormattedCellValue(node, col, raw, api, { implicitFormat: false });
        return toField(formatted, raw);
      })
      .join(separator);
    lines.push(line);
  }

  return lines.join('\r\n');
}

/**
 * Rows as tab-separated text, the way the grid copies them: the visible data columns, one
 * line per row. A cell containing a tab or line break (or starting with `"`) is quoted, see
 * {@link toTsvField}. `sanitizeFormulas` (default `true`) prefixes formula-like text with `'`
 * by the same rule as `CsvExportParams.sanitizeFormulas`, and text that already starts with
 * one or more `'` before one of those characters with one more `'`, as copying does.
 */
export function buildTsvString<TData>(
  rows: RowNode<TData>[],
  visibleColumns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  params: { sanitizeFormulas?: boolean } = {},
): string {
  const sanitize = params.sanitizeFormulas ?? true;
  const cols = visibleColumns.filter((c) => !isUtilityColumn(c) && !c.hide);
  return rows
    .map((node) =>
      cols
        .map((col) => {
          const raw = getRawCellValue(node, col, api);
          const text = getFormattedCellValue(node, col, raw, api, { implicitFormat: false });
          return toTsvField(sanitize ? neutraliseClipboardText(text, raw) : text);
        })
        .join('\t'),
    )
    .join('\n');
}

/** Escapes text for HTML element content and attribute values. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * A block of cells as an HTML table, for pasting into documents, email and chat apps, which
 * keep it as a table. Text is escaped; line breaks become `<br>`; number columns are right
 * aligned. `header` adds a header row.
 */
export function buildHtmlTable(
  header: string[] | null,
  body: string[][],
  rightAligned: boolean[] = [],
): string {
  const cell = (tag: 'td' | 'th', text: string, i: number) => {
    const style = rightAligned[i] ? ' style="text-align:right"' : '';
    // The mso style keeps a line break inside the cell when pasted into Excel
    const br = '<br style="mso-data-placement:same-cell">';
    return `<${tag}${style}>${escapeHtml(text).replace(/\r?\n/g, br)}</${tag}>`;
  };
  const rows: string[] = [];
  if (header) rows.push(`<tr>${header.map((h, i) => cell('th', h, i)).join('')}</tr>`);
  for (const r of body) rows.push(`<tr>${r.map((t, i) => cell('td', t, i)).join('')}</tr>`);
  return `<table>${rows.join('')}</table>`;
}

export function downloadCsvFile(csv: string, fileName = 'export.csv'): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, fileName.endsWith('.csv') ? fileName : `${fileName}.csv`);
}

/** Saves a file through a temporary download link. */
export function downloadBlob(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
