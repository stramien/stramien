import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridOptions } from '../src/index.js';

// C147: the range summary used to float over the lowest data rows. It now sits in a
// reserved status strip below the body, so it never covers a cell.

type Row = { id: number; q1: number; q2: number };

const rows = (): Row[] => [
  { id: 1, q1: 100, q2: 10 },
  { id: 2, q1: 250, q2: 20 },
  { id: 3, q1: 50, q2: 30 },
];

const frame = () => new Promise((r) => setTimeout(r, 40));

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    cellSelection: true,
    columnDefs: [
      { field: 'q1', dataType: 'number' },
      { field: 'q2', dataType: 'number' },
    ],
    ...options,
  });
  const strip = () => el.querySelector<HTMLElement>('.st-status-strip');
  const bar = () => el.querySelector<HTMLElement>('.st-range-summary');
  return { el, api, strip, bar };
}

const selectBlock = (api: ReturnType<typeof setup>['api']) =>
  api.setCellRange({ startRowIndex: 0, endRowIndex: 2, startColId: 'q1', endColId: 'q2' });

describe('range summary placement (C147)', () => {
  it('renders the summary inside the status strip, outside the grid surface and body', async () => {
    const { api, strip, bar } = setup();
    selectBlock(api);
    await frame();
    expect(bar()).not.toBeNull();
    expect(bar()!.hidden).toBe(false);
    expect(bar()!.parentElement).toBe(strip());
    expect(bar()!.closest('.st-body-viewport')).toBeNull();
    // Not part of the grid's rows (role=grid owns only rows and rowgroups)
    expect(bar()!.closest('.st-grid-surface')).toBeNull();
    // No inline offset that floats it over the rows
    expect(bar()!.style.bottom).toBe('');
  });

  it('sits below the rows, before the pagination footer', async () => {
    const { el, api, strip } = setup({ pagination: true, paginationPageSize: 2 });
    selectBlock(api);
    await frame();
    const root = el.querySelector('.st-grid')!;
    const main = root.querySelector(':scope > .st-main')!;
    const pagination = root.querySelector(':scope > .st-pagination')!;
    expect(strip()!.parentElement).toBe(root);
    // main (surface) -> strip -> pagination
    expect(main.compareDocumentPosition(strip()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      strip()!.compareDocumentPosition(pagination) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps the strip shown while cell selection is on, even without a summary', async () => {
    const { api, strip, bar } = setup();
    await frame();
    // Reserved before the first selection, so the body does not jump when one appears
    expect(strip()).not.toBeNull();
    expect(strip()!.hidden).toBe(false);
    selectBlock(api);
    await frame();
    expect(bar()!.hidden).toBe(false);
    api.setCellRange(null);
    await frame();
    expect(strip()!.hidden).toBe(false);
    expect(bar()!.hidden).toBe(true);
  });

  it('hides the strip without cell selection or with the summary turned off', async () => {
    const off = setup({ cellSelection: false });
    await frame();
    expect(off.strip()?.hidden ?? true).toBe(true);

    const noSummary = setup({ cellSelectionSummary: false });
    selectBlock(noSummary.api);
    await frame();
    expect(noSummary.strip()?.hidden ?? true).toBe(true);
    expect(noSummary.bar()).toBeNull();
  });

  it('follows cellSelection turned on and off at runtime', async () => {
    const { api, strip } = setup({ cellSelection: false });
    await frame();
    expect(strip()?.hidden ?? true).toBe(true);
    api.updateOptions({ cellSelection: true });
    await frame();
    expect(strip()!.hidden).toBe(false);
    api.updateOptions({ cellSelection: false });
    await frame();
    expect(strip()!.hidden).toBe(true);
  });
});
