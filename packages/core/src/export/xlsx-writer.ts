/**
 * A minimal, dependency-free writer for Office Open XML spreadsheets (.xlsx): one worksheet,
 * text, number and boolean cells, number formats, bold or centered cells, merged cells, column
 * widths, frozen header rows and an autofilter. Text goes in as inline strings, which
 * spreadsheet apps never run as formulas. `buildXlsx` stores the parts uncompressed, so it
 * runs synchronously; `buildXlsxCompressed` deflates them with the browser's
 * `CompressionStream`, which makes files about ten times smaller.
 */

export type XlsxCell = null | {
  kind: 'text' | 'number' | 'boolean';
  value: string | number | boolean;
  /** An Excel number format code, such as `#,##0.00` or `yyyy-mm-dd`. */
  numFmt?: string;
  bold?: boolean;
  center?: boolean;
};

export interface XlsxSheet {
  name: string;
  rows: XlsxCell[][];
  /** Column widths in characters. */
  colWidths?: number[];
  /** Zero-based, inclusive cell ranges to merge. */
  merges?: { r1: number; c1: number; r2: number; c2: number }[];
  /** Rows to keep in view at the top while scrolling. */
  freezeRows?: number;
  /** Zero-based, inclusive range for the filter buttons: its first row holds them. */
  autoFilter?: { r1: number; c1: number; r2: number; c2: number };
}

/** The most characters Excel keeps in one cell. */
const MAX_CELL_CHARS = 32767;

// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters XML cannot hold
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Cell text as XML: characters XML cannot hold are dropped, text past Excel's limit is cut,
 * and `_x0041_`-style sequences are escaped, because Excel would read them as character codes.
 */
function cellText(text: string): string {
  let clean = text.replace(INVALID_XML, '').replace(LONE_SURROGATE, '');
  if (clean.length > MAX_CELL_CHARS) {
    clean = clean.slice(0, MAX_CELL_CHARS).replace(LONE_SURROGATE, '');
  }
  return escapeXml(clean.replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_'));
}

/** `0` → `A`, `25` → `Z`, `26` → `AA`. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const ref = (row: number, col: number) => `${columnLetter(col)}${row + 1}`;
const rangeRef = (r: { r1: number; c1: number; r2: number; c2: number }) =>
  `${ref(r.r1, r.c1)}:${ref(r.r2, r.c2)}`;
const absRangeRef = (r: { r1: number; c1: number; r2: number; c2: number }) =>
  `$${columnLetter(r.c1)}$${r.r1 + 1}:$${columnLetter(r.c2)}$${r.r2 + 1}`;

/** A sheet name Excel accepts: 1 to 31 characters, none of `[]:*?/\`, no outer apostrophes. */
export function safeSheetName(name: string | undefined): string {
  const cleaned = (name ?? '')
    .replace(INVALID_XML, '')
    .replace(/[[\]:*?/\\]/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .slice(0, 31)
    .trim();
  return cleaned || 'Sheet1';
}

class StyleTable {
  private readonly formats = new Map<string, number>();
  private readonly xfs = new Map<string, number>();
  private readonly xfList: { numFmtId: number; bold: boolean; center: boolean }[] = [
    { numFmtId: 0, bold: false, center: false },
  ];

  constructor() {
    this.xfs.set('0|0|0', 0);
  }

  index(cell: Exclude<XlsxCell, null>): number {
    let numFmtId = 0;
    if (cell.numFmt && cell.numFmt !== 'General') {
      numFmtId = this.formats.get(cell.numFmt) ?? 0;
      if (numFmtId === 0) {
        // Ids below 164 are Excel's built-in formats
        numFmtId = 164 + this.formats.size;
        this.formats.set(cell.numFmt, numFmtId);
      }
    }
    const bold = Boolean(cell.bold);
    const center = Boolean(cell.center);
    const key = `${numFmtId}|${bold ? 1 : 0}|${center ? 1 : 0}`;
    let i = this.xfs.get(key);
    if (i === undefined) {
      i = this.xfList.length;
      this.xfList.push({ numFmtId, bold, center });
      this.xfs.set(key, i);
    }
    return i;
  }

  toXml(): string {
    const numFmts =
      this.formats.size > 0
        ? `<numFmts count="${this.formats.size}">${[...this.formats]
            .map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`)
            .join('')}</numFmts>`
        : '';
    const xfs = this.xfList
      .map((xf) => {
        const attrs = `numFmtId="${xf.numFmtId}" fontId="${xf.bold ? 1 : 0}" fillId="0" borderId="0" xfId="0"${
          xf.numFmtId ? ' applyNumberFormat="1"' : ''
        }${xf.bold ? ' applyFont="1"' : ''}`;
        return xf.center
          ? `<xf ${attrs} applyAlignment="1"><alignment horizontal="center"/></xf>`
          : `<xf ${attrs}/>`;
      })
      .join('');
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      numFmts +
      '<fonts count="2">' +
      '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
      '</fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfList.length}">${xfs}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    );
  }
}

function numberText(n: number): string {
  // XML Schema doubles: `1e+21` is valid, NaN and Infinity never reach here
  return String(n);
}

function worksheetXml(sheet: XlsxSheet, styles: StyleTable): string {
  // A loop, not Math.max(...): spreading one argument per row overflows above ~120k rows
  let width = Math.max(1, sheet.colWidths?.length ?? 0);
  for (const row of sheet.rows) if (row.length > width) width = row.length;
  const height = Math.max(1, sheet.rows.length);
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ',
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    `<dimension ref="${rangeRef({ r1: 0, c1: 0, r2: height - 1, c2: width - 1 })}"/>`,
  ];
  // Child order is fixed by the schema: sheetViews, cols, sheetData, autoFilter, mergeCells
  const freeze = sheet.freezeRows ?? 0;
  if (freeze > 0) {
    parts.push(
      '<sheetViews><sheetView workbookViewId="0">',
      `<pane ySplit="${freeze}" topLeftCell="${ref(freeze, 0)}" activePane="bottomLeft" state="frozen"/>`,
      '<selection pane="bottomLeft"/>',
      '</sheetView></sheetViews>',
    );
  } else {
    parts.push('<sheetViews><sheetView workbookViewId="0"/></sheetViews>');
  }
  if (sheet.colWidths && sheet.colWidths.length > 0) {
    parts.push('<cols>');
    sheet.colWidths.forEach((w, i) => {
      const chars = Math.round(Math.min(255, Math.max(1, w)) * 100) / 100;
      parts.push(`<col min="${i + 1}" max="${i + 1}" width="${chars}" customWidth="1"/>`);
    });
    parts.push('</cols>');
  }
  parts.push('<sheetData>');
  sheet.rows.forEach((row, r) => {
    parts.push(`<row r="${r + 1}">`);
    row.forEach((cell, c) => {
      if (!cell) return;
      const s = styles.index(cell);
      const sAttr = s ? ` s="${s}"` : '';
      const at = ref(r, c);
      if (cell.kind === 'number' && typeof cell.value === 'number' && Number.isFinite(cell.value)) {
        parts.push(`<c r="${at}"${sAttr}><v>${numberText(cell.value)}</v></c>`);
      } else if (cell.kind === 'boolean') {
        parts.push(`<c r="${at}"${sAttr} t="b"><v>${cell.value ? 1 : 0}</v></c>`);
      } else {
        const text = String(cell.value);
        if (text === '' && !s) return;
        parts.push(
          `<c r="${at}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${cellText(text)}</t></is></c>`,
        );
      }
    });
    parts.push('</row>');
  });
  parts.push('</sheetData>');
  if (sheet.autoFilter) parts.push(`<autoFilter ref="${rangeRef(sheet.autoFilter)}"/>`);
  if (sheet.merges && sheet.merges.length > 0) {
    parts.push(`<mergeCells count="${sheet.merges.length}">`);
    for (const m of sheet.merges) parts.push(`<mergeCell ref="${rangeRef(m)}"/>`);
    parts.push('</mergeCells>');
  }
  parts.push(
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>',
  );
  parts.push('</worksheet>');
  return parts.join('');
}

function workbookXml(sheet: XlsxSheet, name: string): string {
  const quoted = `'${name.replace(/'/g, "''")}'`;
  const filter = sheet.autoFilter
    ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${escapeXml(
        `${quoted}!${absRangeRef(sheet.autoFilter)}`,
      )}</definedName></definedNames>`
    : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView/></bookViews>' +
    `<sheets><sheet name="${escapeXml(name)}" sheetId="1" r:id="rId1"/></sheets>` +
    filter +
    '</workbook>'
  );
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '</Types>';

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

const WORKBOOK_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '</Relationships>';

let crcTable: Uint32Array | null = null;

export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** The data deflated (ZIP method 8); stored as is without it. */
  deflated?: Uint8Array;
}

/** A ZIP archive of the files, stored or deflated. */
export function zipFiles(files: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  // 1980-01-01 00:00, the earliest DOS date
  const dosTime = 0;
  const dosDate = (0 << 9) | (1 << 5) | 1;
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;
    const body = file.deflated ?? file.data;
    const method = file.deflated ? 8 : 0;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, body);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + body.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + end.length);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function xlsxParts(sheet: XlsxSheet): ZipEntry[] {
  const encoder = new TextEncoder();
  const name = safeSheetName(sheet.name);
  const styles = new StyleTable();
  // The worksheet first: it registers the styles its cells use
  const worksheet = worksheetXml(sheet, styles);
  return [
    { name: '[Content_Types].xml', data: encoder.encode(CONTENT_TYPES) },
    { name: '_rels/.rels', data: encoder.encode(ROOT_RELS) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml(sheet, name)) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(WORKBOOK_RELS) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(worksheet) },
    { name: 'xl/styles.xml', data: encoder.encode(styles.toXml()) },
  ];
}

/** The bytes of an .xlsx file holding `sheet`, stored uncompressed. */
export function buildXlsx(sheet: XlsxSheet): Uint8Array {
  return zipFiles(xlsxParts(sheet));
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array | undefined> {
  if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') return undefined;
  try {
    const stream = new Blob([data as BlobPart])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    // An older browser without deflate-raw: the part is stored
    return undefined;
  }
}

/** The bytes of an .xlsx file holding `sheet`, deflated where the browser can. */
export async function buildXlsxCompressed(sheet: XlsxSheet): Promise<Uint8Array> {
  const parts = xlsxParts(sheet);
  for (const part of parts) part.deflated = await deflateRaw(part.data);
  return zipFiles(parts);
}
