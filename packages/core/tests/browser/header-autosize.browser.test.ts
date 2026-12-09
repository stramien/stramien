/**
 * Autosizing a column whose header is wider than its values, in a real browser (`pnpm
 * test:browser`). The header's filter and menu buttons float over the label while hidden and join
 * the header's flex row while shown (hover, focus, an active filter, touch). The measured width
 * must count them once in every state, so it does not depend on where the pointer is.
 */
import '../../src/styles/st-grid.css';
import { userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import type { GridApi } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  city: string;
}

const rowData: Row[] = [
  { id: 1, city: 'ab1' },
  { id: 2, city: 'ab2' },
  { id: 3, city: 'ab3' },
];

function makeHost(): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '300px';
  return host;
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

const width = (api: GridApi<Row>) => api.getColumns().find((c) => c.colId === 'city')?.width;

describe('autosize counts the header buttons once', () => {
  it('gives the same width with the pointer away, on a handle double-click and with an active filter', async () => {
    const { api, el } = mountGrid<Row>(
      {
        rowData,
        columnDefs: [
          { field: 'id', width: 80 },
          // A header far wider than the values, so the header decides the width
          { field: 'city', headerName: 'Destination city', width: 300, filter: 'text' },
        ],
        defaultColDef: { resizable: true },
      },
      makeHost(),
    );
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);
    const header = () => q(el, '.st-header-cell[data-st-col-id="city"]');
    // A body cell of the other column, to park the pointer away from the city header
    const parking = () => q(el, '.st-body-viewport .st-cell[data-st-col-id="id"]');

    // Pointer away from the header: the buttons are hidden and out of flow
    await userEvent.hover(parking());
    expect(getComputedStyle(q(header(), '.st-header-actions')).position).toBe('absolute');
    api.autoSizeColumn('city');
    const away = width(api);
    expect(away).toBeGreaterThan(0);
    expect(away).toBeLessThan(300);

    // The usual path: hover the resize handle (buttons in flow) and double-click it
    api.setColumnWidth('city', 300);
    const handle = q(header(), '.st-resize-handle');
    await userEvent.hover(handle);
    expect(getComputedStyle(q(header(), '.st-header-actions')).position).toBe('static');
    await userEvent.dblClick(handle);
    await expect.poll(() => width(api)).toBeLessThan(300);
    expect(width(api)).toBe(away);

    // At that width, with the buttons shown in flow, the label is not cut off
    await userEvent.hover(header());
    expect(getComputedStyle(q(header(), '.st-header-actions')).position).toBe('static');
    const label = q(header(), '.st-header-label');
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);

    // An active filter that keeps every row shows the buttons in flow without hover
    await userEvent.hover(parking());
    api.setFilterModel({ city: { filterType: 'text', operator: 'contains', value: 'ab' } });
    api.setColumnWidth('city', 300);
    await expect
      .poll(() => getComputedStyle(q(header(), '.st-header-actions')).position)
      .toBe('static');
    api.autoSizeColumn('city');
    expect(width(api)).toBe(away);
  });
});
