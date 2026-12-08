import { createGrid, type GridApi } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { extractChartModel, listChartableColumns } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';

interface Sale {
  id: number;
  region: string;
  country: string;
  revenue: number;
}

const rows = (): Sale[] => [
  { id: 1, region: 'EMEA', country: 'NL', revenue: 400 },
  { id: 2, region: 'Americas', country: 'US', revenue: 300 },
  { id: 3, region: 'EMEA', country: 'DE', revenue: 200 },
];

const hosts: HTMLElement[] = [];

function setupGrid(): GridApi<Sale> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<Sale>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    cellSelection: true,
    columnDefs: [
      { field: 'region' },
      { field: 'country' },
      { field: 'revenue', dataType: 'number', aggFunc: 'sum' },
    ],
  });
}

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

describe('charts and the automatic group column (data-24)', () => {
  it('leaves the automatic group column out of the column pickers', () => {
    const api = setupGrid();
    api.setRowGroupColumns(['region']);
    expect(api.getColumns().some((c) => c.colId === '__st_auto_group__')).toBe(true);
    const cols = listChartableColumns(api);
    expect(cols.map((c) => c.colId)).toEqual(['region', 'country', 'revenue']);
    expect(cols.filter((c) => c.label === 'Region')).toHaveLength(1);
  });

  it('plots a cell range that starts at the automatic group column by the grouped column', () => {
    const api = setupGrid();
    api.setRowGroupColumns(['region']);
    api.expandAllRows();
    const displayed = api.getDisplayedRows();
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: displayed.length - 1,
      startColId: '__st_auto_group__',
      endColId: 'revenue',
    });
    const model = extractChartModel(
      { api, scope: 'cellRange', type: 'column' },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.categoryColId).not.toBe('__st_auto_group__');
    expect(model.categories).not.toContain('');
    expect(model.categories.length).toBeGreaterThan(0);
  });
});
