import { describe, expect, it } from 'vitest';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Row = { id: number; city: string; amount: number | null; signedUp: string };

const rows = (): Row[] => [
  { id: 1, city: 'Amsterdam', amount: 120, signedUp: '2024-03-01' },
  { id: 2, city: 'Berlin', amount: 80, signedUp: '2023-11-15' },
  { id: 3, city: 'Amsterdam', amount: null, signedUp: '2025-01-20' },
  { id: 4, city: '', amount: 40, signedUp: '2024-07-04' },
];

function setup(options: Partial<GridOptions<Row>> = {}) {
  const { el, api } = mountGrid<Row>({
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'city', filter: 'text' },
      {
        field: 'amount',
        dataType: 'number',
        valueFormatter: ({ value }) => (value == null ? '' : `€${value}`),
      },
      { field: 'signedUp', dataType: 'date' },
    ],
    ...options,
  });
  const openMenu = (colId: string) => {
    el.querySelector<HTMLButtonElement>(
      `.st-header-cell[data-st-col-id="${colId}"] .st-menu-btn`,
    )!.click();
    return el.querySelector<HTMLElement>('.st-popover .st-column-insights');
  };
  return { el, api, openMenu };
}

describe('column insights', () => {
  it('counts values, distinct values and empty cells', () => {
    const { api } = setup();
    expect(api.getColumnInsights('city')).toEqual({
      rowCount: 4,
      emptyCount: 1,
      distinctCount: 2,
      filtered: false,
    });
  });

  it('gives min, average and max for numbers, formatted like the column', () => {
    const { api } = setup();
    expect(api.getColumnInsights('amount')).toMatchObject({
      emptyCount: 1,
      min: '€40',
      avg: '€80',
      max: '€120',
    });
  });

  it('gives the date range without an average', () => {
    const insights = setup().api.getColumnInsights('signedUp')!;
    expect(insights.min).toBe('2023-11-15');
    expect(insights.max).toBe('2025-01-20');
    expect(insights.avg).toBeUndefined();
  });

  it('counts only the rows that pass the filters, and says so', () => {
    const { api } = setup();
    api.setColumnFilter('city', { filterType: 'text', operator: 'equals', value: 'Amsterdam' });
    expect(api.getColumnInsights('amount')).toMatchObject({
      rowCount: 2,
      emptyCount: 1,
      min: '€120',
      max: '€120',
      filtered: true,
    });
  });

  it('shows at the top of the column menu, unless turned off', () => {
    const { openMenu } = setup();
    const box = openMenu('amount')!;
    expect(box.getAttribute('aria-label')).toBe('Column summary');
    expect([...box.children].map((c) => c.textContent)).toEqual([
      '3 values · 3 distinct · 1 empty',
      'Min €40 · Avg €80 · Max €120',
    ]);
    expect(setup({ columnMenuInsights: false }).openMenu('amount')).toBeNull();
  });

  it('is not available for server-side rows', () => {
    const { api } = setup({
      rowModelType: 'serverSide',
      serverSideDatasource: { getRows: async () => ({ rows: rows(), totalRows: 4 }) },
    });
    expect(api.getColumnInsights('city')).toBeNull();
  });
});
