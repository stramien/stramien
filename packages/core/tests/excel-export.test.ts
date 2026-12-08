import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildExcelSheet, EXCEL_MAX_COLUMNS, toExcelDate } from '../src/export/xlsx-exporter.js';
import { buildXlsx, crc32, safeSheetName } from '../src/export/xlsx-writer.js';
import {
  type ColDef,
  type ColGroupDef,
  createGrid,
  currencyColumn,
  type GridApi,
  type GridOptions,
  percentColumn,
} from '../src/index.js';

/** Reads a stored (uncompressed) ZIP through its central directory, checking every CRC. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, string>();
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    files.set(name, decoder.decode(data));
    at += 46 + nameLen;
  }
  return files;
}

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

/** The cells of a sheet by reference: type, style index and value or text. */
function cells(sheetXml: string) {
  const doc = parse(sheetXml);
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  const out = new Map<string, { t: string | null; s: string | null; v: string }>();
  for (const c of [...doc.getElementsByTagName('c')]) {
    const t = c.getAttribute('t');
    const v =
      t === 'inlineStr'
        ? (c.getElementsByTagName('t')[0]?.textContent ?? '')
        : (c.getElementsByTagName('v')[0]?.textContent ?? '');
    out.set(c.getAttribute('r')!, { t, s: c.getAttribute('s'), v });
  }
  return out;
}

/** The number format code of a cell's style. */
function formatOf(files: Map<string, string>, style: string | null): string {
  if (!style) return 'General';
  const doc = parse(files.get('xl/styles.xml')!);
  const xf = doc.getElementsByTagName('cellXfs')[0]!.getElementsByTagName('xf')[Number(style)]!;
  const id = xf.getAttribute('numFmtId');
  const fmt = [...doc.getElementsByTagName('numFmt')].find(
    (n) => n.getAttribute('numFmtId') === id,
  );
  return fmt?.getAttribute('formatCode') ?? 'General';
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });
}

type Row = {
  id: number;
  name: string;
  zip: string;
  price: number;
  share: number;
  joined: string;
  seen: Date;
  active: boolean;
  status: number;
};

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

function grid(options: Partial<GridOptions<Row>> = {}): GridApi<Row> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const columnDefs: (ColDef<Row> | ColGroupDef<Row>)[] = [
    { field: 'id', width: 80 },
    {
      headerName: 'Person',
      children: [
        { field: 'name', width: 160 },
        { field: 'zip', width: 90 },
      ],
    },
    { field: 'price', ...currencyColumn({ currency: 'EUR', locale: 'en-US' }) },
    { field: 'share', ...percentColumn() },
    { field: 'joined', dataType: 'date' },
    { field: 'seen' },
    { field: 'active' },
    {
      field: 'status',
      valueFormatter: ({ value }) => (value === 1 ? 'Open' : 'Closed'),
    },
  ];
  return createGrid<Row>(el, {
    rowData: [
      {
        id: 1,
        name: '=HYPERLINK("x")',
        zip: '01234',
        price: 1250.5,
        share: 85,
        joined: '2024-03-05',
        seen: new Date(2024, 2, 5, 14, 30),
        active: true,
        status: 1,
      },
      {
        id: 2,
        name: 'Tab\there & <b>_x0041_',
        zip: '9',
        price: -3,
        share: 12.5,
        joined: '',
        seen: new Date(2024, 0, 1),
        active: false,
        status: 2,
      },
    ],
    getRowId: ({ data }) => String(data.id),
    columnDefs,
    ...options,
  });
}

async function exported(api: GridApi<Row>, params?: Parameters<GridApi<Row>['getDataAsExcel']>[0]) {
  const blob = api.getDataAsExcel(params);
  expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const files = unzip(await blobBytes(blob));
  return { files, cells: cells(files.get('xl/worksheets/sheet1.xml')!) };
}

describe('Excel export', () => {
  it('writes a complete workbook package', async () => {
    const { files } = await exported(grid());
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/worksheets/sheet1.xml',
      'xl/styles.xml',
    ]);
    for (const xml of files.values()) {
      expect(parse(xml).getElementsByTagName('parsererror')).toHaveLength(0);
    }
  });

  it('puts column groups in a merged row above the headers, then freezes and filters', async () => {
    const { files, cells: c } = await exported(grid());
    expect(c.get('B1')?.v).toBe('Person');
    expect(c.get('A1')).toBeUndefined();
    expect(c.get('A2')?.v).toBe('Id');
    expect(c.get('C2')?.v).toBe('Zip');
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<mergeCell ref="B1:C1"/>');
    expect(sheet).toContain('<pane ySplit="2" topLeftCell="A3"');
    expect(sheet).toContain('<autoFilter ref="A2:I4"/>');
    // The schema's order: sheetViews, cols, sheetData, autoFilter, mergeCells
    const order = ['<sheetViews', '<cols', '<sheetData', '<autoFilter', '<mergeCells'].map((tag) =>
      sheet.indexOf(tag),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(files.get('xl/workbook.xml')).toContain("'Sheet1'!$A$2:$I$4</definedName>");
  });

  it('keeps numbers, dates and booleans typed, and text as text', async () => {
    const { files, cells: c } = await exported(grid());
    // id: a plain number
    expect(c.get('A3')).toMatchObject({ t: null, v: '1' });
    // A formula-like name stays text, unchanged: inline strings are never evaluated
    expect(c.get('B3')).toMatchObject({ t: 'inlineStr', v: '=HYPERLINK("x")' });
    // A leading zero survives in a text column
    expect(c.get('C3')).toMatchObject({ t: 'inlineStr', v: '01234' });
    // Currency: the number, with the preset's format
    expect(c.get('D3')?.v).toBe('1250.5');
    expect(formatOf(files, c.get('D3')!.s)).toBe('"€"#,##0.00');
    // Percent on a 0–100 scale: the value as is, with a literal %
    expect(c.get('E3')?.v).toBe('85');
    expect(formatOf(files, c.get('E3')!.s)).toBe('0.0"%"');
    // 2024-03-05 is Excel day 45356, whatever the time zone
    expect(c.get('F3')?.v).toBe('45356');
    expect(formatOf(files, c.get('F3')!.s)).toBe('yyyy-mm-dd');
    expect(c.get('F4')).toBeUndefined();
    // A Date with a time: local day plus the time as a fraction
    expect(Number(c.get('G3')?.v)).toBeCloseTo(45356 + 14.5 / 24, 6);
    expect(formatOf(files, c.get('G3')!.s)).toBe('yyyy-mm-dd hh:mm');
    expect(c.get('H3')).toMatchObject({ t: 'b', v: '1' });
    expect(c.get('H4')).toMatchObject({ t: 'b', v: '0' });
    // A formatter that turns codes into labels wins over the number
    expect(c.get('I3')).toMatchObject({ t: 'inlineStr', v: 'Open' });
  });

  it('escapes text that XML or Excel would read differently', async () => {
    const { files, cells: c } = await exported(grid());
    expect(c.get('B4')?.v).toBe('Tab\there & <b>_x005F_x0041_');
    expect(files.get('xl/worksheets/sheet1.xml')).toContain('&amp; &lt;b&gt;');
  });

  it('follows the export options', async () => {
    const api = grid({ rowSelection: 'multiple' });
    api.selectRow('2', true);
    const selected = await exported(api, { onlySelected: true, skipHeader: true });
    expect(selected.cells.get('A1')?.v).toBe('2');
    expect(selected.cells.get('A2')).toBeUndefined();

    const { files, cells: c } = await exported(api, {
      columnIds: ['id', 'zip'],
      skipHeader: true,
      sheetName: 'Q1: [draft]',
    });
    expect(c.get('A1')?.v).toBe('1');
    expect(c.get('B1')?.v).toBe('01234');
    expect(c.get('C1')).toBeUndefined();
    const sheet = files.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).not.toContain('<autoFilter');
    expect(sheet).not.toContain('<pane');
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Q1   draft"');

    const flat = await exported(api, { columnGroups: false, autoFilter: false });
    expect(flat.cells.get('A1')?.v).toBe('Id');
    expect(flat.files.get('xl/worksheets/sheet1.xml')).not.toContain('<mergeCells');
  });

  it('adds a toolbar button and a context menu item with excelExport', async () => {
    const download = vi.fn();
    const createUrl = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      download(this.download);
    });
    const api = grid({ excelExport: { fileName: 'people' } });
    const el = hosts[0]!;
    const btn = el.querySelector<HTMLButtonElement>('.st-export-excel-btn')!;
    expect(btn.hidden).toBe(false);
    expect(btn.textContent).toBe('Export Excel');
    btn.click();
    await vi.waitFor(() => expect(download).toHaveBeenCalledWith('people.xlsx'));
    expect(createUrl).toHaveBeenCalledTimes(1);

    const cell = el.querySelector<HTMLElement>('.st-cell[data-st-col-id="id"]')!;
    api.updateOptions({ contextMenu: true });
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const labels = [...el.querySelectorAll('.st-context-menu [role="menuitem"]')].map(
      (b) => b.textContent,
    );
    expect(labels).toContain('Export all rows to Excel');
  });

  it('refuses a sheet wider than Excel’s 16,384 columns', () => {
    const api = grid();
    const col = api.getColumns().find((c) => c.colId === 'id')!;
    const node = api.getRowNode('1')!;
    // The same column many times over: a cheap wide sheet
    const wide = new Array(EXCEL_MAX_COLUMNS).fill(col);
    expect(EXCEL_MAX_COLUMNS).toBe(16_384);
    expect(buildExcelSheet([node], wide, api).rows[0]).toHaveLength(EXCEL_MAX_COLUMNS);
    expect(() => buildExcelSheet([node], [...wide, col], api)).toThrow(/16,384 columns/);
  });

  it('checks the column limit on the exported columns, not all of them', async () => {
    const extra: ColDef<Row>[] = Array.from({ length: EXCEL_MAX_COLUMNS }, (_, i) => ({
      colId: `x${i}`,
      field: 'id',
      hide: true,
    }));
    const api = grid({ columnDefs: [{ field: 'id' }, ...extra] });
    // Hidden columns are left out, so the sheet fits
    expect(api.getDataAsExcel().size).toBeGreaterThan(0);
    expect(() => api.getDataAsExcel({ includeHiddenColumns: true })).toThrow(/16,384 columns/);
    // The download path logs the error and rejects, as for any failed build
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(api.exportDataAsExcel({ includeHiddenColumns: true })).rejects.toThrow(
      /16,384 columns/,
    );
    expect(error).toHaveBeenCalledTimes(1);
    expect(click).not.toHaveBeenCalled();
  });
});

describe('xlsx writer', () => {
  it('computes Excel day numbers from calendar parts', () => {
    expect(toExcelDate('1900-03-01')?.serial).toBe(61);
    expect(toExcelDate('1900-02-28')).toBeNull();
    expect(toExcelDate('2024-02-31')).toBeNull();
    expect(toExcelDate('not a date')).toBeNull();
    expect(toExcelDate('2024-03-05T06:00')).toEqual({ serial: 45356.25, hasTime: true });
    expect(toExcelDate(new Date(2024, 2, 5))).toEqual({ serial: 45356, hasTime: false });
  });

  it('makes sheet names Excel accepts', () => {
    expect(safeSheetName('')).toBe('Sheet1');
    expect(safeSheetName("'Sales'")).toBe('Sales');
    expect(safeSheetName('a'.repeat(40))).toHaveLength(31);
  });

  it('drops characters XML cannot hold and cuts text at 32,767 characters', () => {
    const bytes = buildXlsx({
      name: 'S',
      rows: [
        [{ kind: 'text', value: `a\u0001b\uD800c` }],
        [{ kind: 'text', value: 'x'.repeat(40000) }],
      ],
    });
    const c = cells(unzip(bytes).get('xl/worksheets/sheet1.xml')!);
    expect(c.get('A1')?.v).toBe('abc');
    expect(c.get('A2')?.v).toHaveLength(32767);
  });
});
