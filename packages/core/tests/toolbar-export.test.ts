import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { a: number };

let hosts: HTMLElement[] = [];
let downloads: string[] = [];

beforeEach(() => {
  downloads = [];
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [{ field: 'a' }],
    rowData: [{ a: 1 }, { a: 2 }, { a: 3 }],
    getRowId: ({ data }) => String(data.a),
    ...options,
  });
  return { el, api };
}

/** Text the grid's polite live regions currently hold. */
const announced = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('[aria-live="polite"]')]
    .map((n) => n.textContent ?? '')
    .filter(Boolean);

const rightClick = (target: HTMLElement) =>
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

const menuItems = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.st-context-menu .st-menu-item')].map(
    (b) => b.querySelector('.st-menu-label')?.textContent ?? b.textContent,
  );

describe('toolbar row count', () => {
  it('uses the filtered wording when an external filter hides rows', () => {
    const { el, api } = setup({
      globalSearch: true,
      isExternalFilterPresent: () => true,
      doesExternalFilterPass: (n) => n.data!.a > 1,
    });
    expect(api.getFilteredRowCount()).toBe(2);
    expect(el.querySelector('.st-result-count')?.textContent).toBe('Showing 2 of 3 rows');
    // Clear filters stays tied to column filters and search: it leaves the external filter alone
    expect(el.querySelector<HTMLElement>('.st-clear-filters-btn')?.hidden).toBe(true);
  });

  it('keeps the plain count while every row passes', () => {
    const { el } = setup({ globalSearch: true });
    expect(el.querySelector('.st-result-count')?.textContent).toBe('3 rows');
  });

  it('follows the external filter when it is turned on and off', () => {
    let on = false;
    const { el, api } = setup({
      globalSearch: true,
      isExternalFilterPresent: () => on,
      doesExternalFilterPass: (n) => n.data!.a === 3,
    });
    const count = () => el.querySelector('.st-result-count')?.textContent;
    expect(count()).toBe('3 rows');
    on = true;
    api.onFilterChanged();
    expect(count()).toBe('Showing 1 of 3 rows');
    on = false;
    api.onFilterChanged();
    expect(count()).toBe('3 rows');
  });
});

describe('export labels and confirmation', () => {
  it('labels the context menu export as a whole-grid export', () => {
    const { el } = setup({ contextMenu: true, excelExport: true });
    rightClick(el.querySelector<HTMLElement>('.st-cell[data-st-col-id="a"]')!);
    const labels = menuItems(el);
    expect(labels).toContain('Export all rows as CSV');
    expect(labels).toContain('Export all rows to Excel');
  });

  it('labels the context menu export as a selection export with onlySelected', () => {
    const { el, api } = setup({
      contextMenu: true,
      rowSelection: 'multiple',
      csvExport: { onlySelected: true },
      excelExport: { onlySelected: true },
    });
    api.selectRow('2');
    rightClick(el.querySelector<HTMLElement>('.st-cell[data-st-col-id="a"]')!);
    const labels = menuItems(el);
    expect(labels).toContain('Export selected rows as CSV');
    expect(labels).toContain('Export selected rows to Excel');
    expect(labels.join('|')).not.toContain('all rows');
    const item = [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')].find(
      (b) => b.textContent?.includes('CSV'),
    )!;
    item.click();
    expect(announced(el)).toContain('Exported 1 row to export.csv');
  });

  it('labels each export item by its own config', () => {
    const { el } = setup({
      contextMenu: true,
      rowSelection: 'multiple',
      excelExport: { onlySelected: true },
    });
    rightClick(el.querySelector<HTMLElement>('.st-cell[data-st-col-id="a"]')!);
    const labels = menuItems(el);
    expect(labels).toContain('Export all rows as CSV');
    expect(labels).toContain('Export selected rows to Excel');
  });

  it('announces a toolbar CSV export with its row count and shows a short status', () => {
    vi.useFakeTimers();
    const { el } = setup({
      globalSearch: true,
      csvExport: { fileName: 'sales.csv' },
      isExternalFilterPresent: () => true,
      doesExternalFilterPass: (n) => n.data!.a > 1,
    });
    el.querySelector<HTMLButtonElement>('.st-export-csv-btn')!.click();
    expect(downloads).toEqual(['sales.csv']);
    expect(announced(el)).toContain('Exported 2 rows to sales.csv');
    const status = el.querySelector<HTMLElement>('.st-export-status')!;
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe('Exported 2 rows to sales.csv');
    vi.advanceTimersByTime(10_000);
    expect(status.hidden).toBe(true);
  });

  it('marks the Excel button busy while the workbook builds, then announces it', async () => {
    const { el } = setup({ globalSearch: true, excelExport: { fileName: 'people' } });
    const btn = el.querySelector<HTMLButtonElement>('.st-export-excel-btn')!;
    btn.click();
    expect(btn.getAttribute('aria-busy')).toBe('true');
    await vi.waitFor(() => expect(downloads).toEqual(['people.xlsx']));
    await vi.waitFor(() => expect(btn.hasAttribute('aria-busy')).toBe(false));
    expect(announced(el)).toContain('Exported 3 rows to people.xlsx');
  });

  it('leaves the Excel button usable when building the workbook throws', async () => {
    let fail = false;
    const { el } = setup({
      globalSearch: true,
      excelExport: { fileName: 'people' },
      columnDefs: [
        {
          field: 'a',
          valueGetter: ({ data }) => {
            if (fail) throw new Error('getter failed');
            return data!.a;
          },
        },
      ],
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const btn = el.querySelector<HTMLButtonElement>('.st-export-excel-btn')!;
    try {
      fail = true;
      btn.click();
      // The failure is logged once (as exportDataAsExcel logs it), not left unhandled
      await vi.waitFor(() => expect(btn.hasAttribute('aria-busy')).toBe(false));
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0]).toContainEqual(
        expect.objectContaining({ message: 'getter failed' }),
      );
      await new Promise((r) => setTimeout(r, 10));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
    expect(downloads).toEqual([]);
    // Screen readers hear that it failed, and the toolbar shows it
    expect(announced(el)).toContain('Export failed');
    expect(announced(el).some((t) => t.includes('Exported'))).toBe(false);
    expect(el.querySelector<HTMLElement>('.st-export-status')?.textContent).toBe('Export failed');
    fail = false;
    btn.click();
    await vi.waitFor(() => expect(downloads).toEqual(['people.xlsx']));
    expect(announced(el)).toContain('Exported 3 rows to people.xlsx');
  });

  it('announces a failed context menu Excel export', async () => {
    let fail = false;
    const { el } = setup({
      contextMenu: true,
      excelExport: true,
      columnDefs: [
        {
          field: 'a',
          valueGetter: ({ data }) => {
            if (fail) throw new Error('getter failed');
            return data!.a;
          },
        },
      ],
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    rightClick(el.querySelector<HTMLElement>('.st-cell[data-st-col-id="a"]')!);
    const item = [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')].find(
      (b) => b.textContent?.includes('Excel'),
    )!;
    fail = true;
    item.click();
    await vi.waitFor(() => expect(announced(el)).toContain('Export failed'));
    expect(error).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual([]);
  });

  it('announces a context menu export too', () => {
    const { el } = setup({ contextMenu: true });
    rightClick(el.querySelector<HTMLElement>('.st-cell[data-st-col-id="a"]')!);
    const item = [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')].find(
      (b) => b.textContent?.includes('CSV'),
    )!;
    item.click();
    expect(downloads).toEqual(['export.csv']);
    expect(announced(el)).toContain('Exported 3 rows to export.csv');
  });

  it('counts only the selected rows with onlySelected, singular for one', () => {
    const { el, api } = setup({
      globalSearch: true,
      rowSelection: 'multiple',
      csvExport: { onlySelected: true },
    });
    api.selectRow('2');
    el.querySelector<HTMLButtonElement>('.st-export-csv-btn')!.click();
    expect(announced(el)).toContain('Exported 1 row to export.csv');
  });
});
