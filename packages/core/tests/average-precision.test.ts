import { afterEach, describe, expect, it } from 'vitest';
import {
  type ColDef,
  createGrid,
  currencyColumn,
  type GridOptions,
  inferColumnDefs,
  numberColumn,
  percentColumn,
} from '../src/index.js';

/**
 * data-08 (C143) review: an average reaches a formatter with its own decimals unrounded, so
 * `numberColumn({ decimals: 4 })` shows `0.0012`, not `0.0000`. Formatters that show numbers as
 * typed (inferred id columns) get it rounded to two decimals, like columns without a formatter.
 */

type Row = { id: number; small: number; share: number; price: number };

const rows = (): Row[] => [
  { id: 1, small: 0.0011, share: 0.123, price: 1.0011 },
  { id: 2, small: 0.0012, share: 0.124, price: 1.0012 },
  { id: 3, small: 0.0013, share: 0.13, price: 1.0013 },
];

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    locale: 'en-US',
    cellSelection: true,
    columnDefs: [
      { field: 'id' },
      { field: 'small', ...numberColumn<Row>({ decimals: 4 }) },
      { field: 'share', ...percentColumn<Row>({ scale: 'unit' }) },
      { field: 'price', ...currencyColumn<Row>({ maximumFractionDigits: 4 }) },
    ],
    ...options,
  });
}

const selectColumn = (api: ReturnType<typeof setup>, colId: string) =>
  api.setCellRange({ startRowIndex: 0, endRowIndex: 2, startColId: colId, endColId: colId });

describe('averages in formatters with their own decimals', () => {
  it('column insights pass the exact average to preset formatters', () => {
    const api = setup();
    expect(api.getColumnInsights('small')!.avg).toBe('0.0012');
    // (12.3 + 12.4 + 13) / 3 = 12.5666…%
    expect(api.getColumnInsights('share')!.avg).toBe('12.6%');
    expect(api.getColumnInsights('price')!.avg).toBe('$1.0012');
    api.destroy();
  });

  it('column insights pass the exact average to a custom formatter', () => {
    const api = setup({
      columnDefs: [{ field: 'small', valueFormatter: ({ value }) => Number(value).toFixed(4) }],
    });
    expect(api.getColumnInsights('small')!.avg).toBe('0.0012');
    api.destroy();
  });

  it('the selected-cells summary passes the exact average to preset formatters', () => {
    const api = setup();
    selectColumn(api, 'small');
    expect(api.getCellRangeSummary()!.formatted.avg).toBe('0.0012');
    selectColumn(api, 'share');
    expect(api.getCellRangeSummary()!.formatted.avg).toBe('12.6%');
    selectColumn(api, 'price');
    expect(api.getCellRangeSummary()!.formatted.avg).toBe('$1.0012');
    api.destroy();
  });

  it('the summary row passes the exact average to preset formatters', () => {
    const api = setup({
      pinnedBottomSummary: true,
      columnDefs: [{ field: 'small', ...numberColumn<Row>({ decimals: 4 }), aggFunc: 'avg' }],
    });
    const pinned = document.querySelector<HTMLElement>(
      '.st-pinned-bottom-root .st-cell[data-st-col-id="small"]',
    );
    expect(pinned?.textContent?.trim()).toBe('0.0012');
    api.destroy();
  });
});

describe('averages of inferred id columns', () => {
  const ids = [{ id: 1 }, { id: 2 }, { id: 4 }];

  it('round to two decimals in column insights', () => {
    const api = setup({
      columnDefs: inferColumnDefs(ids) as ColDef<Row>[],
      rowData: ids as never[],
    });
    expect(api.getColumnInsights('id')!.avg).toBe('2.33');
    api.destroy();
  });

  it('round to two decimals in the selected-cells summary and the summary row', () => {
    const [idCol] = inferColumnDefs(ids) as ColDef<Row>[];
    const api = setup({
      columnDefs: [{ ...idCol!, aggFunc: 'avg' }],
      rowData: ids as never[],
      pinnedBottomSummary: true,
    });
    selectColumn(api, 'id');
    expect(api.getCellRangeSummary()!.formatted.avg).toBe('2.33');
    const pinned = document.querySelector<HTMLElement>(
      '.st-pinned-bottom-root .st-cell[data-st-col-id="id"]',
    );
    expect(pinned?.textContent?.trim()).toBe('2.33');
    api.destroy();
  });

  it('round to two decimals in group rows', () => {
    const [idCol] = inferColumnDefs(ids) as ColDef<Row>[];
    const data = ids.map((r) => ({ ...r, small: 0, share: 0, price: 0 }));
    const api = setup({
      columnDefs: [
        { field: 'g' as never, rowGroup: true },
        { field: 'small' },
        { ...idCol!, aggFunc: 'avg' },
      ],
      rowData: data.map((r) => ({ ...r, g: 'x' })) as never[],
    });
    const group = api.getDisplayedRows().find((n) => n.isGroupRow)!;
    const cell = document.querySelector<HTMLElement>(
      `.st-row[data-st-row-id="${group.id}"] .st-cell[data-st-col-id="id"]`,
    );
    expect(cell?.textContent?.trim()).toBe('2.33');
    api.destroy();
  });
});
