import { afterEach, describe, expect, it } from 'vitest';
import { colDef, createGrid, currencyColumn } from '../src/index.js';

interface Sale {
  id: number;
  region: string;
  revenue: number;
}

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

describe('colDef helper', () => {
  it('adds the field to the definition and keeps the rest', () => {
    const col = colDef<Sale>();
    const formatter = (p: { value: number }) => p.value.toFixed(1);
    expect(col('id')).toEqual({ field: 'id' });
    const revenue = col('revenue', { headerName: 'Revenue', valueFormatter: formatter });
    expect(revenue).toEqual({ field: 'revenue', headerName: 'Revenue', valueFormatter: formatter });
  });

  it('builds columns the grid renders', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const col = colDef<Sale>();
    const api = createGrid<Sale>(el, {
      rowData: [{ id: 1, region: 'north', revenue: 12.5 }],
      columnDefs: [
        col('region', { valueFormatter: (p) => p.value.toUpperCase() }),
        col('revenue', { ...currencyColumn<Sale>({ currency: 'EUR', locale: 'en-US' }) }),
      ],
    });
    const cells = [...el.querySelectorAll('[role="row"] [role="gridcell"]')].map(
      (c) => c.textContent,
    );
    expect(cells).toContain('NORTH');
    expect(cells[1]).toMatch(/^€12\.5/);
    api.destroy();
  });

  it('a grid without rowData starts empty', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Sale>(el, { columnDefs: [{ field: 'id' }] });
    expect(api.getDisplayedRows()).toHaveLength(0);
    api.destroy();
  });
});
