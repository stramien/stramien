/**
 * The group bar of a narrow grid, in a real browser (`pnpm test:browser`). On a narrow grid
 * (`.st-narrow`) the bar is one row that scrolls sideways (C146). It is emptied and built again
 * when what it shows changes; the renderer puts its scroll position back, so a layout read
 * while it is empty cannot reset it to the start. Chromium alone keeps the position here
 * too, so this guards the outcome rather than the restore.
 */
/// <reference types="@vitest/browser/providers/playwright" />
import '../../src/styles/st-grid.css';
import { describe, expect, it } from 'vitest';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  region: string;
  country: string;
  city: string;
  product: string;
  channel: string;
  sales: number;
}

const rowData: Row[] = Array.from({ length: 8 }, (_, i) => ({
  id: i,
  region: `Region ${i % 2}`,
  country: `Country ${i % 3}`,
  city: `City ${i % 4}`,
  product: `Product ${i % 2}`,
  channel: `Channel ${i % 3}`,
  sales: i * 10,
}));

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe('narrow grid: the group bar keeps its scroll position', () => {
  it('a change of the grouping does not scroll the bar back to the start', async () => {
    const host = document.createElement('div');
    host.style.width = '360px';
    host.style.height = '300px';
    const { api, el } = mountGrid<Row>(
      {
        rowData,
        columnDefs: [
          {
            field: 'region',
            headerName: 'Region of the sale',
            rowGroup: true,
            enableRowGroup: true,
          },
          {
            field: 'country',
            headerName: 'Country of the sale',
            rowGroup: true,
            enableRowGroup: true,
          },
          { field: 'city', headerName: 'City of the sale', rowGroup: true, enableRowGroup: true },
          { field: 'product', enableRowGroup: true },
          { field: 'channel', enableRowGroup: true },
          { field: 'sales', aggFunc: 'sum' },
        ],
        rowGroupPanelShow: 'always',
      },
      host,
    );
    // The narrow class follows a ResizeObserver
    const root = el.querySelector<HTMLElement>('.st-grid')!;
    await expect.poll(() => root.classList.contains('st-narrow')).toBe(true);
    const bar = el.querySelector<HTMLElement>('.st-group-bar')!;
    expect(bar.hidden).toBe(false);
    expect(bar.scrollWidth).toBeGreaterThan(bar.clientWidth + 60);

    bar.scrollLeft = 50;
    // The bar snaps (proximity): read where it settled
    await nextFrame();
    const before = bar.scrollLeft;
    expect(before).toBeGreaterThan(0);

    api.setRowGroupColumns(['region', 'country', 'city', 'product']);
    expect(bar.textContent).toContain('Product');
    expect(bar.scrollLeft).toBe(before);
    await nextFrame();
    expect(bar.scrollLeft).toBe(before);
  });
});
