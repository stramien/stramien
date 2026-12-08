/**
 * Narrow headers on a touch screen, in a real browser (`pnpm test:browser`). Without hover the
 * filter and menu buttons always show, in the header's flex row (C139, U5), at 28px each
 * (coarse pointer). In a narrow column they would leave the label no room at all: an 82px ID
 * column showed only its buttons. There the filter button folds into the column menu (which
 * has Filter…), so the label keeps a readable width.
 */
/// <reference types="@vitest/browser/providers/playwright" />
import '../../src/styles/st-grid.css';
import { cdp } from '@vitest/browser/context';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ColDef } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  level: string;
  projects: number;
  certified: boolean;
  battery: number;
  rep: string;
}

const rowData: Row[] = Array.from({ length: 5 }, (_, i) => ({
  id: i + 1,
  level: `L${i}`,
  projects: i * 3,
  certified: i % 2 === 0,
  battery: 50 + i,
  rep: `Rep ${i}`,
}));

// The narrow columns of the phone demo (Employees and Devices tabs), with their widths there
const columnDefs: ColDef<Row>[] = [
  { field: 'id', headerName: 'ID', width: 82, filter: 'number' },
  { field: 'level', headerName: 'Level', width: 92, filter: 'text' },
  { field: 'projects', headerName: 'Projects', width: 96, filter: 'number', align: 'right' },
  { field: 'certified', headerName: 'Certified', width: 90, filter: 'text' },
  { field: 'battery', headerName: 'Battery', width: 110, filter: 'number', align: 'right' },
  { field: 'rep', headerName: 'Sales rep', width: 100, filter: 'text' },
];

function makeHost(): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = '380px';
  host.style.height = '300px';
  return host;
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

/** Whether the label shows its whole text, or at least its first two characters. */
function labelReadable(header: HTMLElement): boolean {
  const label = q(header, '.st-header-label');
  const text = label.textContent ?? '';
  const needed = Math.min(text.length, 2) * (label.scrollWidth / Math.max(1, text.length));
  return label.scrollWidth <= label.clientWidth || label.clientWidth >= needed;
}

const session = cdp();

beforeAll(async () => {
  // A phone: touch input, so no hover and a coarse pointer
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
});

afterAll(async () => {
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
});

function setup(defs: ColDef<Row>[] = columnDefs) {
  const mounted = mountGrid<Row>({ rowData, columnDefs: defs }, makeHost());
  const header = (colId: string) => q(mounted.el, `.st-header-cell[data-st-col-id="${colId}"]`);
  return { ...mounted, header };
}

async function headersReady(el: HTMLElement): Promise<void> {
  await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);
}

describe('narrow headers on a touch screen', () => {
  it('emulates a touch screen', () => {
    expect(matchMedia('(hover: none)').matches).toBe(true);
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
  });

  it('every label keeps at least two characters, sorted, multi-sorted or not', async () => {
    const { api, el, header } = setup();
    await headersReady(el);
    for (const col of columnDefs) {
      const h = header(col.field!);
      // The buttons show and sit in the flow, as they always do on touch
      expect(getComputedStyle(q(h, '.st-header-actions')).position).toBe('static');
      expect(labelReadable(h), `${col.headerName} unsorted`).toBe(true);
    }
    for (const col of columnDefs) {
      api.setSortModel([{ colId: col.field!, sort: 'asc' }]);
      await expect.poll(() => header(col.field!).getAttribute('aria-sort')).toBe('ascending');
      expect(labelReadable(header(col.field!)), `${col.headerName} sorted`).toBe(true);
    }
    // A multi-sort: narrow headers leave out the order badge rather than the label
    api.setSortModel(columnDefs.map((c) => ({ colId: c.field!, sort: 'desc' as const })));
    await expect.poll(() => header('id').getAttribute('aria-sort')).toBe('descending');
    for (const col of columnDefs) {
      const h = header(col.field!);
      expect(labelReadable(h), `${col.headerName} multi-sorted`).toBe(true);
      // Nothing in the label side runs under the buttons
      const content = q(h, '.st-header-sort-btn').getBoundingClientRect();
      const actions = q(h, '.st-header-actions').getBoundingClientRect();
      expect(content.right, col.headerName).toBeLessThanOrEqual(actions.left + 0.5);
      for (const part of h.querySelectorAll('.st-sort-indicator, .st-sort-order')) {
        const box = part.getBoundingClientRect();
        if (box.width > 0)
          expect(box.right, col.headerName).toBeLessThanOrEqual(actions.left + 0.5);
      }
    }
  });

  it('the menu button stays, and its Filter… item opens the filter under the header', async () => {
    const { el, header } = setup();
    await headersReady(el);
    const menuBtn = q(header('id'), '.st-menu-btn');
    expect(menuBtn.getBoundingClientRect().width).toBeGreaterThanOrEqual(28);
    menuBtn.click();
    const filterItem = () =>
      [...document.querySelectorAll<HTMLElement>('.st-popover [role="menuitem"]')].find((item) =>
        item.textContent?.startsWith('Filter'),
      );
    await expect.poll(filterItem).toBeTruthy();
    filterItem()!.click();
    const dialog = () => document.querySelector<HTMLElement>('.st-popover[role="dialog"]');
    await expect.poll(() => dialog()?.getBoundingClientRect().height ?? 0).toBeGreaterThan(0);
    // Hung from a button that is laid out (the menu button), not from the viewport's corner
    expect(document.querySelector('[aria-expanded="true"]')).toBe(menuBtn);
    const below = menuBtn.getBoundingClientRect().bottom;
    expect(dialog()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(below - 1);
  });

  it('a wide column keeps its filter button', async () => {
    const { api, el, header } = setup();
    await headersReady(el);
    api.setColumnWidth('id', 200);
    await expect
      .poll(() => q(header('id'), '.st-filter-btn').getBoundingClientRect().width)
      .toBeGreaterThanOrEqual(28);
    api.setColumnWidth('id', 82);
    await expect.poll(() => q(header('id'), '.st-filter-btn').getClientRects().length).toBe(0);
  });

  it('a narrow filtered column shows the filter as active on its menu button', async () => {
    const { api, el, header } = setup();
    await headersReady(el);
    const before = getComputedStyle(q(header('id'), '.st-menu-btn')).color;
    api.setFilterModel({ id: { filterType: 'number', operator: 'greaterThan', value: 0 } });
    await expect
      .poll(() => getComputedStyle(q(header('id'), '.st-menu-btn')).color)
      .not.toBe(before);
    expect(labelReadable(header('id'))).toBe(true);
  });

  it('autosize gives a width that fits the label with the buttons it then shows', async () => {
    // A label that needs the column above the narrow width, and one that does not
    const { api, el, header } = setup(
      columnDefs.map((c) => (c.field === 'level' ? { ...c, headerName: 'Experience level' } : c)),
    );
    await headersReady(el);
    const width = (colId: string) => api.getColumns().find((c) => c.colId === colId)?.width;
    for (const colId of ['level', 'id']) {
      api.autoSizeColumn(colId);
      const first = width(colId);
      const label = q(header(colId), '.st-header-label');
      await expect
        .poll(() => label.isConnected && label.scrollWidth <= label.clientWidth)
        .toBe(true);
      // Measuring again, in the state the first measure left, gives the same width
      api.autoSizeColumn(colId);
      expect(width(colId)).toBe(first);
    }
  });
});
