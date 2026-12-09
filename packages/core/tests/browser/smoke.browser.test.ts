/**
 * Real-browser smoke tests (`pnpm test:browser`, headless Chromium).
 *
 * These cover what jsdom cannot: real layout, virtualized scrolling, pinned-zone positioning,
 * pointer-driven column resize and popover placement. Each test mounts the grid in a host with an
 * explicit size, because a grid without height lays out no rows.
 */
import '../../src/styles/st-grid.css';
import { page, userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import type { ColDef, GridThemeMode } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  name: string;
  city: string;
  amount: number;
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
}

const CITIES = ['Amsterdam', 'Berlin', 'Paris', 'Madrid', 'Utrecht'];

function makeRows(count: number): Row[] {
  const rows: Row[] = new Array(count);
  for (let i = 0; i < count; i++) {
    rows[i] = {
      id: i,
      name: `Name ${i}`,
      city: CITIES[i % CITIES.length]!,
      amount: (i * 37) % 1000,
      c1: `a${i}`,
      c2: `b${i}`,
      c3: `c${i}`,
      c4: `d${i}`,
      c5: `e${i}`,
      c6: `f${i}`,
    };
  }
  return rows;
}

const columnDefs: ColDef<Row>[] = [
  { field: 'id', width: 90 },
  { field: 'name', width: 160, filter: 'text' },
  { field: 'city', width: 160 },
  { field: 'amount', width: 120 },
  { field: 'c1', width: 160 },
  { field: 'c2', width: 160 },
  { field: 'c3', width: 160 },
  { field: 'c4', width: 160 },
  { field: 'c5', width: 160 },
  { field: 'c6', width: 160 },
];

function makeHost(width = 800, height = 400): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  return host;
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

/** The first rendered body cell of a column, in whichever zone it lives. */
function firstCell(root: ParentNode, colId: string): HTMLElement {
  return q(root, `.st-body-viewport .st-row .st-cell[data-st-col-id="${colId}"]`);
}

describe('real-browser smoke', () => {
  it('virtualizes a 50k-row grid while scrolling', async () => {
    const rowData = makeRows(50_000);
    const { el } = mountGrid<Row>({ rowData, columnDefs }, makeHost());
    const viewport = q(el, '.st-body-viewport');

    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    // The scroll height comes from real layout: 50k rows of a non-zero height
    expect(viewport.scrollHeight).toBeGreaterThan(viewport.clientHeight * 100);

    viewport.scrollTop = viewport.scrollHeight / 2;
    viewport.dispatchEvent(new Event('scroll'));

    const viewportRect = viewport.getBoundingClientRect();
    await expect
      .poll(() => {
        const indexes = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')].map((r) =>
          Number(r.dataset.stRowIndex),
        );
        return Math.min(...indexes);
      })
      .toBeGreaterThan(20_000);

    const rows = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')];
    // Only a window of rows is in the DOM, not 50k
    expect(rows.length).toBeLessThan(200);
    // At least one rendered row is actually on screen inside the viewport
    const visible = rows.filter((r) => {
      const rect = r.getBoundingClientRect();
      return rect.height > 0 && rect.bottom > viewportRect.top && rect.top < viewportRect.bottom;
    });
    const first = visible[0];
    if (!first) throw new Error('No rendered row is inside the viewport');
    expect(first.textContent).toContain(`Name ${first.dataset.stRowIndex}`);
  });

  it('keeps a pinned column in place while the center scrolls horizontally', async () => {
    const { api, el } = mountGrid<Row>({ rowData: makeRows(200), columnDefs }, makeHost());
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);

    api.setColumnPinned('name', 'left');
    await expect
      .poll(() => el.querySelector('.st-row-pinned-left .st-cell[data-st-col-id="name"]'))
      .not.toBeNull();

    const pinned = firstCell(el, 'name');
    const center = firstCell(el, 'city');
    const pinnedLeft = pinned.getBoundingClientRect().left;
    const centerLeft = center.getBoundingClientRect().left;
    // The center starts to the right of the pinned zone, without overlap
    expect(centerLeft).toBeGreaterThanOrEqual(pinned.getBoundingClientRect().right - 1);

    // A small scroll keeps the city column partly on screen, so column virtualization keeps it
    const scroller = q(el, '.st-body-center');
    scroller.scrollLeft = 100;
    scroller.dispatchEvent(new Event('scroll'));

    await expect
      .poll(() => firstCell(el, 'city').getBoundingClientRect().left)
      .toBeLessThan(centerLeft - 50);
    expect(firstCell(el, 'name').getBoundingClientRect().left).toBeCloseTo(pinnedLeft, 0);
  });

  it('resizes a column by dragging its header resize handle', async () => {
    const { api, el } = mountGrid<Row>(
      { rowData: makeRows(50), columnDefs, defaultColDef: { resizable: true } },
      makeHost(),
    );
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);

    const header = q(el, '.st-header-cell[data-st-col-id="name"]');
    const handle = q(header, '.st-resize-handle');
    const before = header.getBoundingClientRect().width;
    const target = q(el, '.st-header-cell[data-st-col-id="amount"]');

    const handleRect = handle.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const expectedDelta =
      targetRect.left + targetRect.width / 2 - (handleRect.left + handleRect.width / 2);

    // A real Playwright pointer drag: down on the handle, move, up over another header
    await userEvent.dragAndDrop(handle, target);

    await expect
      .poll(() => q(el, '.st-header-cell[data-st-col-id="name"]').getBoundingClientRect().width)
      .toBeGreaterThan(before + 50);
    const after = q(el, '.st-header-cell[data-st-col-id="name"]').getBoundingClientRect().width;
    expect(Math.abs(after - (before + expectedDelta))).toBeLessThan(8);
    // The body cells follow the header width
    expect(firstCell(el, 'name').getBoundingClientRect().width).toBeCloseTo(after, 0);
    expect(api.getColumns().find((c) => c.colId === 'name')?.width).toBeCloseTo(after, 0);
  });

  it('opens the filter popover next to its header button', async () => {
    const { el } = mountGrid<Row>({ rowData: makeRows(50), columnDefs }, makeHost());
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);

    // Header actions take pointer events only while the header cell is hovered
    const header = q(el, '.st-header-cell[data-st-col-id="name"]');
    await userEvent.hover(header);
    const button = q(header, '.st-filter-btn');
    await userEvent.click(button);

    const popover = q(el, '.st-popover');
    await expect.poll(() => popover.matches(':popover-open')).toBe(true);
    await expect.element(popover).toBeVisible();
    // The text filter's value input
    const input = popover.querySelector<HTMLInputElement>('input.st-popover-input');
    expect(input).not.toBeNull();
    expect(input?.placeholder).toBe('Filter value…');

    const rect = popover.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);
    // Inside the window and opened below the button
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(window.innerWidth);
    expect(rect.top).toBeGreaterThanOrEqual(buttonRect.bottom - 1);
    expect(rect.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  const themes: GridThemeMode[] = ['light', 'dark'];

  for (const theme of themes) {
    it(`renders the ${theme} theme`, async () => {
      const { el } = mountGrid<Row>({ rowData: makeRows(30), columnDefs, theme }, makeHost());
      await expect
        .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
        .toBeGreaterThan(0);

      const root = q(el, '.st-grid');
      expect(root.dataset.stTheme).toBe(theme);
      const bg = getComputedStyle(root).backgroundColor;
      expect(bg).not.toBe('rgba(0, 0, 0, 0)');

      // Saved under .vitest-browser/screenshots (gitignored) for a human to look at; pixel
      // baselines would differ between macOS and Linux CI, so nothing is compared here
      const path = await page.screenshot({ element: el });
      expect(path).toContain('.vitest-browser');
    });
  }

  it('gives light and dark themes different colors', () => {
    const light = q(
      mountGrid<Row>({ rowData: [], columnDefs, theme: 'light' }, makeHost()).el,
      '.st-grid',
    );
    const dark = q(
      mountGrid<Row>({ rowData: [], columnDefs, theme: 'dark' }, makeHost()).el,
      '.st-grid',
    );
    expect(getComputedStyle(light).backgroundColor).not.toBe(
      getComputedStyle(dark).backgroundColor,
    );
    expect(getComputedStyle(light).color).not.toBe(getComputedStyle(dark).color);
  });
});
