import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillSeries } from '../src/editing/fill-series.js';
import { buildExcelSheet, EXCEL_MAX_ROWS } from '../src/export/xlsx-exporter.js';
import { buildXlsx, buildXlsxCompressed } from '../src/export/xlsx-writer.js';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

// Spreading one argument per row (`Math.max(...rows.map(...))`) overflows the engine's
// argument limit at about 125k rows (C45, C69)

type Row = { id: string; a: string };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function grid(options: Partial<GridOptions<Row>> = {}, rowData?: Row[]) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const rows = rowData ?? [
    { id: 'r0', a: 'x' },
    { id: 'r1', a: 'y' },
  ];
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: rows,
    columnDefs: [{ field: 'a', editable: true }],
    getRowId: ({ data }) => data.id,
    cellSelection: true,
    ...options,
  });
  return { el, api, rows };
}

describe('large pastes (C45)', () => {
  it('a 130k-line paste does not throw and fills the rows that exist', () => {
    const { el, rows } = grid();
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-row-index="0"][data-st-col-index="0"]',
    )!;
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    const text = Array.from({ length: 130_000 }, (_, i) => `v${i}`).join('\n');
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    expect(() => cell.dispatchEvent(ev)).not.toThrow();
    expect(rows[0]!.a).toBe('v0');
    expect(rows[1]!.a).toBe('v1');
    const live = el.querySelector('.st-sr-only[role="status"]')!.textContent;
    expect(live).toBe('Pasted 2 cells');
  });

  it('a 130k-line paste into a 130k-row grid fills every row', () => {
    const n = 130_000;
    const rowData = Array.from({ length: n }, (_, i) => ({ id: `r${i}`, a: '' }));
    const { el, rows } = grid({}, rowData);
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-row-index="0"][data-st-col-index="0"]',
    )!;
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    const text = Array.from({ length: n }, (_, i) => `v${i}`).join('\n');
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    expect(() => cell.dispatchEvent(ev)).not.toThrow();
    expect(rows[0]!.a).toBe('v0');
    expect(rows[n - 1]!.a).toBe(`v${n - 1}`);
  }, 60_000);
});

describe('fill series over a large source', () => {
  it('a 200k-value numeric source continues without a RangeError', () => {
    const source = Array.from({ length: 200_000 }, (_, i) => i * 0.5);
    expect(fillSeries(source, 2)).toEqual([100_000, 100_000.5]);
  });
});

describe('large Excel export (C69)', () => {
  const sheetOf = (n: number) => ({
    name: 'S',
    rows: Array.from({ length: n }, (_, i) => [{ kind: 'number' as const, value: i }]),
  });

  it('the writer builds a 200k-row sheet without a RangeError', async () => {
    const bytes = buildXlsx(sheetOf(200_000));
    expect(bytes.length).toBeGreaterThan(1_000_000);
    await expect(buildXlsxCompressed(sheetOf(200_000))).resolves.toBeInstanceOf(Uint8Array);
  });

  it('a 150k-row grid exports through the API', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const rowData = Array.from({ length: 150_000 }, (_, i) => ({ id: `r${i}`, a: `v${i}` }));
    const { api } = grid({}, rowData);
    expect(api.getDataAsExcel().size).toBeGreaterThan(1_000_000);
    await expect(api.exportDataAsExcel()).resolves.toBeUndefined();
  }, 60_000);

  it('truncates above Excel’s row limit with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = grid();
    const node = api.getRowNode('r0')!;
    // The same node many times over: cheap rows past the limit
    const rows = new Array(EXCEL_MAX_ROWS + 10).fill(node);
    const sheet = buildExcelSheet(rows, api.getColumns(), api);
    expect(EXCEL_MAX_ROWS).toBe(1_048_576);
    // The header row counts towards the limit
    expect(sheet.rows.length).toBe(EXCEL_MAX_ROWS);
    expect(sheet.autoFilter?.r2).toBe(EXCEL_MAX_ROWS - 1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/1,048,576|1048576/);
  });

  it('a sheet within the limit is not truncated and does not warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = grid();
    const nodes = [api.getRowNode('r0')!, api.getRowNode('r1')!];
    const sheet = buildExcelSheet(nodes, api.getColumns(), api);
    expect(sheet.rows.length).toBe(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('exportDataAsExcel rejects and logs when the writer fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { api } = grid();
    const boom = new Error('boom');
    vi.spyOn(TextEncoder.prototype, 'encode').mockImplementation(() => {
      throw boom;
    });
    const result = api.exportDataAsExcel();
    expect(result).toBeInstanceOf(Promise);
    await expect(result).rejects.toBe(boom);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]).toContain(boom);
  });

  it('exportDataAsExcel resolves after the download', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const { api } = grid();
    await expect(api.exportDataAsExcel({ fileName: 'out' })).resolves.toBeUndefined();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('the toolbar button logs a failed export without an unhandled rejection', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { el } = grid({ excelExport: true });
      vi.spyOn(TextEncoder.prototype, 'encode').mockImplementation(() => {
        throw new Error('boom');
      });
      el.querySelector<HTMLButtonElement>('.st-export-excel-btn')!.click();
      await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
      await new Promise((r) => setTimeout(r, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
