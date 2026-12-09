import { booleanColumn, createGrid } from '@stramien/core';
import { afterEach, expect, it } from 'vitest';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';

interface Row {
  id: string;
  ok: boolean;
  v: number;
}

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts.length = 0;
});

it('labels a boolean category in the grid language and filters by its fixed key', () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: [
      { id: '1', ok: true, v: 1 },
      { id: '2', ok: false, v: 2 },
      { id: '3', ok: true, v: 3 },
    ],
    getRowId: ({ data }) => data.id,
    columnDefs: [
      { field: 'ok', ...booleanColumn<Row>() },
      { field: 'v', dataType: 'number' },
    ],
    localeText: { booleanTrue: 'Ja', booleanFalse: 'Nee' },
  });
  const model = extractChartModel(
    { api, scope: 'all', category: 'ok', values: ['v'] },
    DEFAULT_CHART_LOCALE_TEXT,
  );
  expect([...model.categories].sort()).toEqual(['Ja', 'Nee']);
  expect(model.categoryFilterKeys?.get('Ja')).toEqual(['Yes']);
  expect(model.categoryFilterKeys?.get('Nee')).toEqual(['No']);
  // The key the chart filters by is the one the set filter matches
  api.setColumnFilter('ok', { filterType: 'set', values: model.categoryFilterKeys!.get('Ja')! });
  expect(api.getDisplayedRows().map((r) => r.id)).toEqual(['1', '3']);
});
