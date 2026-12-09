import type { ExcelExportParams, GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import {
  getFormattedCellValue,
  getRawCellValue,
  isPlainNumberText,
} from '../pipeline/filter-engine.js';
import { selectExportColumns } from './csv-exporter.js';
import { buildXlsx, buildXlsxCompressed, type XlsxCell, type XlsxSheet } from './xlsx-writer.js';

/** Excel's day number for 1970-01-01 (its serials count days from 1900-01-00). */
const EXCEL_EPOCH_OFFSET = 25569;
/** Serial of 1900-03-01: earlier serials hit Excel's made-up 1900-02-29, so they go out as text. */
const FIRST_SAFE_SERIAL = 61;

const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(Z|[+-]\d{2}:?\d{2})?$/;

interface DateParts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function localParts(date: Date): DateParts | null {
  if (Number.isNaN(date.getTime())) return null;
  return {
    y: date.getFullYear(),
    m: date.getMonth() + 1,
    d: date.getDate(),
    h: date.getHours(),
    mi: date.getMinutes(),
    s: date.getSeconds(),
  };
}

/**
 * The calendar day and time a value stands for, as the grid shows it: a Date or timestamp in
 * local time, a `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM` string as written, and a string with a
 * time zone (`…Z`, `…+02:00`) in local time.
 */
function dateParts(value: unknown): DateParts | null {
  if (value instanceof Date) return localParts(value);
  if (typeof value === 'number') return Number.isFinite(value) ? localParts(new Date(value)) : null;
  if (typeof value !== 'string') return null;
  const str = value.trim();
  const iso = ISO_DATE.exec(str);
  if (iso && !iso[7]) {
    const parts = {
      y: Number(iso[1]),
      m: Number(iso[2]),
      d: Number(iso[3]),
      h: Number(iso[4] ?? 0),
      mi: Number(iso[5] ?? 0),
      s: Number(iso[6] ?? 0),
    };
    // Rejects 2024-02-31 and 25:00
    const check = new Date(Date.UTC(parts.y, parts.m - 1, parts.d, parts.h, parts.mi, parts.s));
    if (
      check.getUTCFullYear() !== parts.y ||
      check.getUTCMonth() !== parts.m - 1 ||
      check.getUTCDate() !== parts.d ||
      check.getUTCHours() !== parts.h ||
      check.getUTCMinutes() !== parts.mi
    ) {
      return null;
    }
    return parts;
  }
  if (!/\d/.test(str)) return null;
  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? null : localParts(new Date(parsed));
}

/** An Excel date serial (days, with the time as a fraction), or `null` before 1900-03-01. */
export function toExcelDate(value: unknown): { serial: number; hasTime: boolean } | null {
  const p = dateParts(value);
  if (!p) return null;
  const serial = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) / 86_400_000 + EXCEL_EPOCH_OFFSET;
  if (!Number.isFinite(serial) || serial < FIRST_SAFE_SERIAL) return null;
  return { serial, hasTime: p.h !== 0 || p.mi !== 0 || p.s !== 0 };
}

/**
 * A data cell for Excel. Numbers, dates and booleans keep their type, so they can be summed,
 * sorted and charted; everything else is the text the grid shows.
 *
 * - **Numbers:** a finite number in a `dataType: 'number'` column (a numeric string too), or
 *   in a column without a `valueFormatter` (a formatter that turns codes into labels wins).
 * - **Dates:** in a `dataType: 'date'` column, or any Date object.
 * - **Booleans:** a boolean in a column without a `valueFormatter`.
 */
function dataCell<TData>(
  node: RowNode<TData>,
  col: ResolvedColDef<TData, unknown>,
  api: GridApi<TData>,
): XlsxCell {
  const raw = getRawCellValue(node, col, api);
  if (raw === null || raw === undefined || raw === '') return null;
  const numFmt = col.excelNumberFormat;
  const plain = !col.valueFormatter;

  if (col.dataType === 'date' || raw instanceof Date) {
    const date = toExcelDate(raw);
    if (date) {
      return {
        kind: 'number',
        value: date.serial,
        numFmt: numFmt ?? (date.hasTime ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd'),
      };
    }
  } else if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (col.dataType === 'number' || plain) return { kind: 'number', value: raw, numFmt };
  } else if (col.dataType === 'number' && typeof raw === 'string' && isPlainNumberText(raw)) {
    return { kind: 'number', value: Number(raw), numFmt };
  } else if (typeof raw === 'boolean' && plain) {
    return { kind: 'boolean', value: raw };
  }
  const text = getFormattedCellValue(node, col, raw, api);
  return text === '' ? null : { kind: 'text', value: text };
}

/** Grid widths in pixels as Excel widths in characters (about 7px each at Calibri 11). */
const toChars = (px: number) => Math.min(100, Math.max(4, (px - 5) / 7));

/** Excel's row limit per sheet, header rows included. Export leaves the rows past it out. */
export const EXCEL_MAX_ROWS = 1_048_576;

/** Excel's column limit per sheet. A wider export is refused: no column can be left out quietly. */
export const EXCEL_MAX_COLUMNS = 16_384;

export function buildExcelSheet<TData>(
  rows: RowNode<TData>[],
  allColumns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  params: ExcelExportParams = {},
): XlsxSheet {
  const cols = selectExportColumns(allColumns, params);
  if (cols.length > EXCEL_MAX_COLUMNS) {
    throw new Error(
      `[stramien] Excel export: ${cols.length.toLocaleString('en-US')} columns do not fit in a ` +
        `sheet of ${EXCEL_MAX_COLUMNS.toLocaleString('en-US')} columns. Export fewer columns ` +
        '(columnIds, or leave out hidden ones).',
    );
  }
  const targetRows = params.onlySelected ? rows.filter((r) => r.selected) : rows;
  const sheetRows: XlsxCell[][] = [];
  const merges: NonNullable<XlsxSheet['merges']> = [];
  let headerRows = 0;

  if (!params.skipHeader) {
    // Column groups as rows above the headers, merged across the exported columns they span
    const depth =
      params.columnGroups === false ? 0 : Math.max(0, ...cols.map((c) => c.headerGroupPath.length));
    for (let level = 0; level < depth; level++) {
      const r = sheetRows.length;
      const row: XlsxCell[] = cols.map(() => null);
      let c = 0;
      while (c < cols.length) {
        const group = cols[c]!.headerGroupPath[level];
        let end = c;
        while (
          group &&
          end + 1 < cols.length &&
          cols[end + 1]!.headerGroupPath[level]?.groupId === group.groupId
        ) {
          end++;
        }
        if (group?.headerName) {
          row[c] = { kind: 'text', value: group.headerName, bold: true, center: true };
          if (end > c) merges.push({ r1: r, c1: c, r2: r, c2: end });
        }
        c = end + 1;
      }
      sheetRows.push(row);
    }
    sheetRows.push(cols.map((c) => ({ kind: 'text', value: c.headerName, bold: true })));
    headerRows = sheetRows.length;
  }

  // Excel opens no sheet past its row limit: the rows beyond it are left out, with a warning
  const room = EXCEL_MAX_ROWS - headerRows;
  if (targetRows.length > room) {
    console.warn(
      `[stramien] Excel export: ${targetRows.length.toLocaleString('en-US')} rows do not fit ` +
        `in a sheet of ${EXCEL_MAX_ROWS.toLocaleString('en-US')} rows; only the first ` +
        `${room.toLocaleString('en-US')} are exported.`,
    );
  }
  const count = Math.min(targetRows.length, room);
  for (let i = 0; i < count; i++) {
    const node = targetRows[i]!;
    sheetRows.push(cols.map((col) => dataCell(node, col, api)));
  }

  const lastRow = sheetRows.length - 1;
  return {
    name: params.sheetName ?? 'Sheet1',
    rows: sheetRows,
    colWidths: cols.map((c) => toChars(c.width)),
    merges,
    freezeRows: params.freezeHeader === false ? 0 : headerRows,
    autoFilter:
      headerRows > 0 && cols.length > 0 && params.autoFilter !== false
        ? { r1: headerRows - 1, c1: 0, r2: Math.max(lastRow, headerRows - 1), c2: cols.length - 1 }
        : undefined,
  };
}

export function buildExcelFile<TData>(
  rows: RowNode<TData>[],
  allColumns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  params: ExcelExportParams = {},
): Uint8Array {
  return buildXlsx(buildExcelSheet(rows, allColumns, api, params));
}

/** As `buildExcelFile`, deflated where the browser can: for downloads. */
export function buildExcelFileCompressed<TData>(
  rows: RowNode<TData>[],
  allColumns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  params: ExcelExportParams = {},
): Promise<Uint8Array> {
  return buildXlsxCompressed(buildExcelSheet(rows, allColumns, api, params));
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
