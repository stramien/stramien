import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findTextRanges } from '../src/core/find.js';
import {
  type ColDef,
  createGrid,
  type GridApi,
  type GridOptions,
  inferColumnDefs,
  numberColumn,
} from '../src/index.js';
import { getNumberFormat } from '../src/values/cell-value.js';

/**
 * data-08 (C143): number columns without a valueFormatter display locale-formatted numbers
 * (grouping from five digits, at most two decimals); export, copy and set-filter keys keep the
 * raw number.
 */

type Row = { id: number; name: string; region: string; units: number; year: number; pi: number };

const rows = (): Row[] => [
  { id: 1, name: 'a', region: 'A', units: 100, year: 2024, pi: 1.23456 },
  { id: 2, name: 'b', region: 'A', units: 200, year: 2024, pi: 1 },
  { id: 3, name: 'c', region: 'A', units: 412, year: 2023, pi: 2 },
  { id: 4, name: 'd', region: 'B', units: 12345, year: 2023, pi: 4 },
];

const hosts: HTMLElement[] = [];
let written: string[] = [];

beforeEach(() => {
  written = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        written.push(text);
        return Promise.resolve();
      },
    },
  });
});

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

const COLS: ColDef<Row>[] = [
  { field: 'name' },
  { field: 'units', dataType: 'number' },
  { field: 'year', dataType: 'number' },
  { field: 'pi', dataType: 'number' },
];

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: COLS,
    locale: 'en-US',
    ...options,
  });
  const rowEl = (rowId: string) =>
    [...el.querySelectorAll<HTMLElement>('.st-body-viewport .st-row[data-st-row-id]')].find(
      (r) => r.dataset.stRowId === rowId,
    );
  const cell = (rowId: string, colId: string) =>
    rowEl(rowId)
      ?.querySelector<HTMLElement>(`.st-cell[data-st-col-id="${colId}"]`)
      ?.textContent?.trim();
  const pinnedCell = (colId: string) =>
    el
      .querySelector<HTMLElement>(`.st-pinned-bottom-root .st-cell[data-st-col-id="${colId}"]`)
      ?.textContent?.trim();
  return { el, api, cell, pinnedCell };
}

const flush = async () => {
  for (let i = 0; i < 50 && written.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('implicit number display format', () => {
  it('groups five-digit numbers in the grid locale and leaves years alone', () => {
    const { cell, api } = setup();
    expect(cell('4', 'units')).toBe('12,345');
    expect(cell('1', 'units')).toBe('100');
    expect(cell('1', 'year')).toBe('2024');
    expect(cell('1', 'pi')).toBe('1.23');
    api.destroy();

    const de = setup({ locale: 'de-DE' });
    expect(de.cell('4', 'units')).toBe('12.345');
    expect(de.cell('1', 'pi')).toBe('1,23');
    expect(de.cell('1', 'year')).toBe('2024');
    de.api.destroy();
  });

  it('formats again when the locale option changes', () => {
    const { cell, api } = setup();
    api.updateOptions({ locale: 'de-DE' });
    expect(cell('4', 'units')).toBe('12.345');
    api.destroy();

    const grouped = setup({
      columnDefs: [
        { field: 'name' },
        { field: 'region', rowGroup: true },
        { field: 'units', dataType: 'number', aggFunc: 'sum' },
      ],
      pinnedBottomSummary: true,
    });
    grouped.api.updateOptions({ locale: 'de-DE' });
    const groupB = grouped.api
      .getDisplayedRows()
      .find((n) => n.isGroupRow && n.treeGroupKey === 'B')!;
    expect(grouped.cell(groupB.id, 'units')).toBe('12.345');
    expect(grouped.pinnedCell('units')).toBe('13.057');
    grouped.api.destroy();
  });

  it('never shows a negative zero', () => {
    const { cell, api } = setup({
      rowData: [{ id: 1, name: 'a', region: 'A', units: -0.001, year: 2024, pi: 0 }],
    });
    expect(cell('1', 'units')).toBe('0');
    api.destroy();
  });

  it('keeps negative numbers in locales with their own digits', () => {
    for (const locale of ['ar-EG', 'fa-IR', 'bn-BD']) {
      const format = getNumberFormat(locale);
      expect(format(-5)).toBe(new Intl.NumberFormat(locale).format(-5));
      expect(format(-0.001)).toBe(format(0));
    }
    expect(getNumberFormat('en-US', { decimals: 2 })(-0.001)).toBe('0.00');
  });

  it('a valueFormatter opts the column out', () => {
    const { cell, api } = setup({
      columnDefs: [{ field: 'units', dataType: 'number', valueFormatter: (p) => `#${p.value}` }],
    });
    expect(cell('4', 'units')).toBe('#12345');
    api.destroy();
  });

  it('leaves columns without dataType number as String()', () => {
    const { cell, api } = setup({ columnDefs: [{ field: 'units' }] });
    expect(cell('4', 'units')).toBe('12345');
    api.destroy();
  });
});

describe('aggregates', () => {
  const grouped = (dataType?: 'number'): ColDef<Row>[] => [
    { field: 'name' },
    { field: 'region', rowGroup: true },
    { field: 'units', aggFunc: 'avg', ...(dataType ? { dataType } : {}) },
  ];

  it('group rows and the total row round averages the same way', () => {
    const { api, cell, pinnedCell } = setup({
      columnDefs: grouped('number'),
      pinnedBottomSummary: true,
      rowData: rows().map((r) => (r.region === 'B' ? { ...r, units: 50001 } : r)),
    });
    const groupA = api.getDisplayedRows().find((n) => n.isGroupRow && n.treeGroupKey === 'A')!;
    expect(cell(groupA.id, 'units')).toBe('237.33');
    // (100 + 200 + 412 + 50001) / 4 = 12678.25
    expect(pinnedCell('units')).toBe('12,678.25');
    api.destroy();
  });

  it('rounds a group-row average to two decimals without dataType number too', () => {
    const { api, cell } = setup({ columnDefs: grouped() });
    const groupA = api.getDisplayedRows().find((n) => n.isGroupRow && n.treeGroupKey === 'A')!;
    expect(cell(groupA.id, 'units')).toBe('237.33');
    api.destroy();
  });

  it('the range summary and insights use the grid locale', () => {
    const { api } = setup({ locale: 'de-DE', cellSelection: true });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 3, startColId: 'units', endColId: 'units' });
    const summary = api.getCellRangeSummary()!;
    // 100 + 200 + 412 + 12345 = 13057
    expect(summary.formatted.sum).toBe('13.057');
    const insights = api.getColumnInsights('units')!;
    expect(insights.max).toBe('12.345');
    // 13057 / 4 = 3264.25
    expect(insights.avg).toBe('3264,25');
    api.destroy();
  });
});

describe('lossless consumers', () => {
  it('CSV export keeps raw, unrounded numbers', () => {
    const { api } = setup();
    const csv = api.getDataAsCsv();
    expect(csv).toContain('12345');
    expect(csv).not.toContain('12,345');
    expect(csv).toContain('1.23456');
  });

  it('copying cells keeps raw, unrounded numbers', async () => {
    const { api, el } = setup({ cellSelection: true, copyHtml: false });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 3, startColId: 'units', endColId: 'pi' });
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="units"]',
    )!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', metaKey: true, ctrlKey: true, bubbles: true }),
    );
    await flush();
    expect(written[0]).toContain('12345\t2023\t4');
    expect(written[0]).toContain('100\t2024\t1.23456');
  });

  it('set-filter keys and values stay unformatted', () => {
    const { api, el } = setup({
      columnDefs: [{ field: 'units', dataType: 'number', filter: 'set', floatingFilter: true }],
    });
    const select = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    expect([...select.options].map((o) => o.value)).toContain('12345');
    api.setColumnFilter('units', { filterType: 'set', values: ['12345'] });
    expect(api.getFilteredRowCount()).toBe(1);
    api.destroy();
  });
});

describe('search', () => {
  it('the quick filter matches both the raw and the displayed number', () => {
    const { api } = setup();
    api.setQuickFilter('12345');
    expect(api.getFilteredRowCount()).toBe(1);
    api.setQuickFilter('12,345');
    expect(api.getFilteredRowCount()).toBe(1);
    api.destroy();
  });

  it('find matches both the raw and the displayed number', () => {
    const { api } = setup({ findSearchValue: '12345' });
    expect(api.findGetTotalMatches()).toBe(1);
    api.updateOptions({ findSearchValue: '12,345' });
    expect(api.findGetTotalMatches()).toBe(1);
    api.destroy();
  });

  it('find highlights digits across group separators', () => {
    expect(findTextRanges('12,345', '12345')).toEqual([[0, 6]]);
    expect(findTextRanges('1.234.567', '234')).toEqual([[2, 5]]);
    expect(findTextRanges('12,345', '12,345')).toEqual([[0, 6]]);
  });
});

describe('inferColumnDefs', () => {
  it('gives id-like fields no implicit format', () => {
    const defs = inferColumnDefs([
      { id: 12345, customerId: 23456, order_id: 34567, paid: 45678, valid: 56789 },
    ]);
    const { cell, api } = setup({ columnDefs: defs as ColDef<Row>[], rowData: [] });
    api.setRowData([
      { id: 12345, customerId: 23456, order_id: 34567, paid: 45678, valid: 56789 } as never,
    ]);
    expect(cell('12345', 'id')).toBe('12345');
    expect(cell('12345', 'customerId')).toBe('23456');
    expect(cell('12345', 'order_id')).toBe('34567');
    expect(cell('12345', 'paid')).toBe('45,678');
    expect(cell('12345', 'valid')).toBe('56,789');
    api.destroy();
  });

  it('rounds the insights average of an id column like any other', () => {
    const data = [{ id: 1 }, { id: 2 }, { id: 4 }];
    const { api } = setup({
      columnDefs: inferColumnDefs(data) as ColDef<Row>[],
      rowData: data as never[],
    });
    expect(api.getColumnInsights('id')!.avg).toBe('2.33');
    api.destroy();
  });
});

describe('numberColumn', () => {
  it('formats with fixed decimals, a locale and grouping', () => {
    const { cell, api } = setup({
      columnDefs: [
        { field: 'units', ...numberColumn<Row>({ decimals: 2 }) },
        { field: 'year', ...numberColumn<Row>({ grouping: true, locale: 'de-DE' }) },
        { field: 'pi', ...numberColumn<Row>({ decimals: 0, grouping: false }) },
      ],
    });
    expect(cell('4', 'units')).toBe('12,345.00');
    expect(cell('1', 'year')).toBe('2.024');
    expect(cell('1', 'pi')).toBe('1');
    api.destroy();
  });

  it('clamps decimals that Intl.NumberFormat would reject', () => {
    const { cell, api } = setup({
      columnDefs: [
        { field: 'pi', ...numberColumn<Row>({ decimals: 2.6 }) },
        { field: 'units', ...numberColumn<Row>({ decimals: -1 }) },
      ],
    });
    expect(cell('1', 'pi')).toBe('1.235');
    expect(cell('4', 'units')).toBe('12,345');
    api.destroy();
  });

  it('follows the grid locale when it has none', () => {
    const { cell, api } = setup({
      locale: 'de-DE',
      columnDefs: [{ field: 'pi', ...numberColumn<Row>() }],
    });
    expect(cell('1', 'pi')).toBe('1,23');
    api.destroy();
  });
});
