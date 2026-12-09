import { afterEach, describe, expect, it } from 'vitest';
import { createGrid } from '../src/index.js';

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

describe('ARIA structure', () => {
  it('exposes one row per data row with page-aware indices', () => {
    const el = host();
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `n${i}`, price: i }));
    const api = createGrid(el, {
      columnDefs: [
        { field: 'id', pinned: 'left' },
        { field: 'name' },
        { field: 'price', pinned: 'right' },
      ],
      rowData: rows,
      pagination: true,
      paginationPageSize: 10,
      pinnedTopRowData: [{ id: -1, name: 'top', price: 0 }],
    });
    api.goToPage(2);
    const surface = el.querySelector('[role="grid"]') as HTMLElement;
    // header (1) + pinned top (1) + 30 data rows
    expect(surface.getAttribute('aria-rowcount')).toBe('32');
    const bodyRows = el.querySelectorAll('.st-body-viewport [role="row"]');
    expect(bodyRows.length).toBe(10);
    // first row of page 3 is data row 21 → after header and pinned row: 23
    expect(bodyRows[0]!.getAttribute('aria-rowindex')).toBe('23');
    const owned = bodyRows[0]!.getAttribute('aria-owns')!.split(' ');
    expect(owned).toHaveLength(2);
    for (const id of owned)
      expect(document.getElementById(id)?.getAttribute('role')).toBe('gridcell');
    expect(
      el.querySelector('.st-pinned-top-root [role="row"]')?.getAttribute('aria-rowindex'),
    ).toBe('2');
    api.destroy();
  });
});
