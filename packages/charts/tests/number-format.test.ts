import { createGrid, type GridApi } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';

/**
 * data-08 (C143): number columns without a valueFormatter display `12,345`, while their
 * set-filter keys stay `12345`. A chart bar labelled `12,345` must filter by the raw key.
 */

type Row = { id: number; code: number; total: number };

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function mountHost(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

describe('chart categories from a number column', () => {
  it('label bars with the display format and filter the grid by the raw key', () => {
    const api: GridApi<Row> = createGrid<Row>(mountHost(), {
      locale: 'en-US',
      rowData: [
        { id: 1, code: 12345, total: 5 },
        { id: 2, code: 67890, total: 7 },
        { id: 3, code: 12345, total: 2 },
      ],
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'code', dataType: 'number' },
        { field: 'total', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'code',
      values: ['total'],
    });
    const bar = [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')].find((r) =>
      r.getAttribute('aria-label')?.startsWith('12,345,'),
    );
    expect(bar).toBeDefined();
    bar!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().code).toEqual({ filterType: 'set', values: ['12345'] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1', '3']);
    chart.destroy();
    api.destroy();
  });
});
