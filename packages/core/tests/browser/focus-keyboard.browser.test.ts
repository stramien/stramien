/**
 * Focus and keyboard behaviour with real key presses and clicks, in a real browser (`pnpm
 * test:browser`). jsdom has no focus-driven scrolling, no :focus-visible and no default actions
 * for keys, so these follow the manual checks of renderer-05, -06, -07, -08 and -11:
 * - focus stays on the header after a keyboard sort, a filter apply or clear, and Escape in the
 *   column menu (C9, C142);
 * - the filter popover and the column menu get their roles and move focus inside on open;
 * - a mouse click marks the active cell with the 1px ring, keyboard focus with the thicker one
 *   (U20, U28);
 * - Tab into an off-screen header cell scrolls the header and the body together (U17, U27),
 *   and brings a header cell partly hidden next to a pinned zone fully into view;
 * - Hide Column in the column menu moves focus to the neighbouring header cell;
 * - the header and the body are one Tab stop each (renderer-11).
 */
import '../../src/styles/st-grid.css';
import { userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import type { ColDef, GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

const active = () => document.activeElement as HTMLElement;

/** Buttons around the grid, to Tab in from and out to. */
function withNeighbours(host: HTMLElement) {
  const before = document.createElement('button');
  before.id = 'before';
  before.textContent = 'before';
  const after = document.createElement('button');
  after.id = 'after';
  after.textContent = 'after';
  document.body.append(before, host, after);
  return {
    before,
    after,
    cleanup: () => {
      before.remove();
      after.remove();
    },
  };
}

interface Row {
  id: number;
  name: string;
  team: string;
  n: number;
}

const rowData: Row[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  name: `Name ${i}`,
  team: ['Core', 'Web', 'Data'][i % 3]!,
  n: (i * 7) % 40,
}));

function mountSimple(options: Partial<GridOptions<Row>> = {}) {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '400px';
  const mounted = mountGrid<Row>(
    {
      rowData,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'name', filter: 'text', width: 180 },
        { field: 'team', filter: 'text', width: 160 },
        { field: 'n', filter: 'number', dataType: 'number', width: 120 },
      ],
      ...options,
    },
    host,
  );
  const header = (colId: string) => q(mounted.el, `.st-header-cell[data-st-col-id="${colId}"]`);
  const cell = (row: number, colId: string) =>
    q(
      mounted.el,
      `.st-body-viewport .st-row[data-st-row-index="${row}"] .st-cell[data-st-col-id="${colId}"]`,
    );
  const popover = () => q(mounted.el, '.st-popover:not(.st-context-menu)');
  return { ...mounted, header, cell, popover };
}

/** The colId of the header cell that holds focus (on the cell or one of its buttons). */
function focusedHeaderCol(): string | undefined {
  return active().closest<HTMLElement>('.st-header-cell')?.dataset.stColId;
}

const isOpen = (el: HTMLElement) => el.matches(':popover-open');

describe('focus stays on the header control', () => {
  it('after Enter and Shift+Enter sort from the keyboard', async () => {
    const { el, header, cell, api } = mountSimple();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    await userEvent.click(cell(0, 'name'));
    await userEvent.keyboard('{ArrowUp}');
    expect(active()).toBe(header('name'));

    await userEvent.keyboard('{Enter}');
    await expect.poll(() => header('name').getAttribute('aria-sort')).toBe('ascending');
    expect(focusedHeaderCol()).toBe('name');
    expect(header('name').contains(active())).toBe(true);

    await userEvent.keyboard('{ArrowRight}');
    expect(active()).toBe(header('team'));
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => header('team').getAttribute('aria-sort')).toBe('ascending');
    expect(focusedHeaderCol()).toBe('team');
    expect(api.getSortModel()).toEqual([{ colId: 'team', sort: 'asc' }]);

    await userEvent.keyboard('{ArrowRight}{Shift>}{Enter}{/Shift}');
    await expect.poll(() => api.getSortModel().length).toBe(2);
    expect(focusedHeaderCol()).toBe('n');
  });

  it('after a filter applied and cleared from the funnel, with focus back on the funnel', async () => {
    const { header, popover, api } = mountSimple();
    const funnel = () => q<HTMLButtonElement>(header('name'), '.st-filter-btn');
    await userEvent.hover(header('name'));
    await userEvent.click(funnel());
    await expect.poll(() => isOpen(popover())).toBe(true);
    // The popover is a named dialog with focus in its first value box
    expect(popover().getAttribute('role')).toBe('dialog');
    expect(popover().getAttribute('aria-label')).toBeTruthy();
    expect(active().matches('input.st-popover-input')).toBe(true);
    expect(popover().contains(active())).toBe(true);

    await userEvent.keyboard('Name 1{Enter}');
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(api.getFilterModel().name).toBeTruthy();
    expect(active()).toBe(funnel());
    expect(funnel().classList.contains('st-active')).toBe(true);

    // Open again with Enter on the funnel, Tab to Clear and press it
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => isOpen(popover())).toBe(true);
    const clear = [...popover().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Clear',
    );
    if (!clear) throw new Error('no Clear button');
    for (let i = 0; i < 10 && active() !== clear; i++) await userEvent.tab();
    expect(active()).toBe(clear);
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(api.getFilterModel().name).toBeUndefined();
    expect(active()).toBe(funnel());
    expect(funnel().classList.contains('st-active')).toBe(false);
  });

  it('after Filter… from the column menu, with focus back on the header cell', async () => {
    const { el, header, cell, popover, api } = mountSimple();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    await userEvent.click(cell(0, 'team'));
    await userEvent.keyboard('{ArrowUp}{Alt>}{ArrowDown}{/Alt}');
    await expect.poll(() => isOpen(popover())).toBe(true);
    const items = [...popover().querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')];
    const filterItem = items.find((b) => b.textContent?.startsWith('Filter'));
    if (!filterItem) throw new Error('no Filter… item');
    for (let i = 0; i < items.length && active() !== filterItem; i++) {
      await userEvent.keyboard('{ArrowDown}');
    }
    expect(active()).toBe(filterItem);
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => popover().getAttribute('role')).toBe('dialog');
    expect(active().matches('input.st-popover-input')).toBe(true);
    await userEvent.keyboard('Web{Enter}');
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(api.getFilterModel().team).toBeTruthy();
    expect(active()).toBe(header('team'));
  });
});

describe('the column menu', () => {
  it('opens with Alt+ArrowDown as a menu on its first enabled item; arrows wrap; Escape returns to the cell', async () => {
    const { el, header, cell, popover } = mountSimple();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    await userEvent.click(cell(0, 'name'));
    await userEvent.keyboard('{ArrowUp}{Alt>}{ArrowDown}{/Alt}');
    await expect.poll(() => isOpen(popover())).toBe(true);
    const menu = popover();
    expect(menu.getAttribute('role')).toBe('menu');
    expect(menu.getAttribute('aria-label')).toBeTruthy();
    const enabled = [...menu.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]')].filter(
      (b) => !b.disabled,
    );
    expect(enabled.length).toBeGreaterThan(2);
    expect(active()).toBe(enabled[0]);
    // The focused item shows a visible focus ring
    expect(getComputedStyle(active()).outlineStyle).not.toBe('none');

    await userEvent.keyboard('{ArrowUp}');
    expect(active()).toBe(enabled[enabled.length - 1]);
    await userEvent.keyboard('{ArrowDown}');
    expect(active()).toBe(enabled[0]);
    await userEvent.keyboard('{End}');
    expect(active()).toBe(enabled[enabled.length - 1]);
    await userEvent.keyboard('{Home}');
    expect(active()).toBe(enabled[0]);

    await userEvent.keyboard('{Escape}');
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(active()).toBe(header('name'));
  });

  it('returns focus to the menu button when a click opened it (Escape and Tab)', async () => {
    const { header, popover } = mountSimple();
    const menuBtn = () => q<HTMLButtonElement>(header('team'), '.st-menu-btn');
    await userEvent.hover(header('team'));
    await userEvent.click(menuBtn());
    await expect.poll(() => isOpen(popover())).toBe(true);
    expect(popover().contains(active())).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(active()).toBe(menuBtn());

    await userEvent.keyboard('{Enter}');
    await expect.poll(() => isOpen(popover())).toBe(true);
    await userEvent.tab();
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(active()).toBe(menuBtn());
  });

  it('moves focus to the neighbouring header cell after Hide Column', async () => {
    const { el, header, cell, popover, api } = mountSimple();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    await userEvent.click(cell(0, 'team'));
    await userEvent.keyboard('{ArrowUp}{Alt>}{ArrowDown}{/Alt}');
    await expect.poll(() => isOpen(popover())).toBe(true);
    for (let i = 0; i < 20 && active().textContent !== 'Hide Column'; i++) {
      await userEvent.keyboard('{ArrowDown}');
    }
    expect(active().textContent).toBe('Hide Column');
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => isOpen(popover())).toBe(false);
    expect(api.getColumns().find((c) => c.colId === 'team')?.hide).toBe(true);
    expect(active()).toBe(header('n'));
    // Arrow keys carry on from there
    await userEvent.keyboard('{ArrowLeft}');
    expect(active()).toBe(header('name'));
  });
});

describe('the active cell ring', () => {
  it('marks a clicked cell with the 1px ring, moves it on the next click, and thickens it for keys', async () => {
    const { el, cell } = mountSimple({ contextMenu: true });
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    const a = cell(1, 'name');
    await userEvent.click(a);
    expect(a.classList.contains('st-cell-active')).toBe(true);
    expect(a.matches(':focus-visible')).toBe(false);
    const ring = getComputedStyle(a);
    expect(ring.outlineStyle).toBe('solid');
    expect(ring.outlineWidth).toBe('1px');
    expect(ring.outlineColor).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);

    const b = cell(2, 'team');
    await userEvent.click(b);
    expect(b.classList.contains('st-cell-active')).toBe(true);
    expect(a.classList.contains('st-cell-active')).toBe(false);
    expect(getComputedStyle(a).outlineStyle).toBe('none');

    await userEvent.keyboard('{ArrowRight}');
    const c = cell(2, 'n');
    expect(active()).toBe(c);
    expect(c.classList.contains('st-cell-active')).toBe(true);
    expect(Number.parseFloat(getComputedStyle(c).outlineWidth)).toBeGreaterThanOrEqual(2);

    // The cell a context menu was opened on keeps a highlight; Escape clears it
    await userEvent.click(a, { button: 'right' });
    await expect.poll(() => a.classList.contains('st-cell-context-target')).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => a.classList.contains('st-cell-context-target')).toBe(false);
    expect(a.classList.contains('st-cell-active')).toBe(true);
  });
});

describe('Tab order and header/body scroll sync', () => {
  type Wide = Record<string, string>;
  const wideCols: ColDef<Wide>[] = Array.from({ length: 15 }, (_, i) => ({
    field: `c${i}`,
    headerName: `Col ${i}`,
    width: 140,
    filter: 'text',
  }));
  const wideRows: Wide[] = Array.from({ length: 40 }, (_, r) =>
    Object.fromEntries(wideCols.map((c, i) => [c.field as string, `r${r}c${i}`])),
  );

  function describeEl(el: Element | null): string {
    if (!el) return 'none';
    if (el.classList.contains('st-header-cell')) return 'header-cell';
    if (el.classList.contains('st-cell')) return 'body-cell';
    if (el.id) return `#${el.id}`;
    return `${el.tagName.toLowerCase()}.${el.classList[0] ?? ''}`;
  }

  it('scrolls the header and the body together when Tab lands on an off-screen header cell', async () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '400px';
    const { before, cleanup } = withNeighbours(host);
    try {
      const { el } = mountGrid<Wide>({ columnDefs: wideCols, rowData: wideRows }, host);
      await expect
        .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
        .toBeGreaterThan(0);
      const body = q(el, '.st-body-center');
      const headerZone = q(el, '.st-header-root .st-zone-center');
      body.scrollLeft = 900;
      body.dispatchEvent(new Event('scroll'));
      await expect.poll(() => Math.round(headerZone.scrollLeft)).toBe(Math.round(body.scrollLeft));
      // The premise: the header's tab stop (the first column) is scrolled out of view
      const stop = q(el, '.st-header-cell[data-st-col-id="c0"]');
      expect(stop.tabIndex).toBe(0);
      expect(stop.getBoundingClientRect().right).toBeLessThan(
        headerZone.getBoundingClientRect().left + 1,
      );

      // Right away: within the grid's 160ms window in which zone scrolls count as echoes of
      // the body scroll, as while a trackpad swipe still coasts
      before.focus();
      await userEvent.tab();
      expect(active()).toBe(stop);
      await expect.poll(() => Math.round(body.scrollLeft)).toBe(Math.round(headerZone.scrollLeft));
      const zone = headerZone.getBoundingClientRect();
      const h = stop.getBoundingClientRect();
      expect(h.left).toBeGreaterThanOrEqual(zone.left - 1);
      expect(h.right).toBeLessThanOrEqual(zone.right + 1);
      // Each header label stays over its own column
      const bodyCell = q(el, '.st-body-center .st-row .st-cell[data-st-col-id="c0"]');
      expect(Math.abs(bodyCell.getBoundingClientRect().left - h.left)).toBeLessThan(1);

      // Arrow along the header: the body follows every step
      for (let i = 0; i < 8; i++) {
        await userEvent.keyboard('{ArrowRight}');
        const cur = active().getBoundingClientRect();
        expect(cur.right).toBeLessThanOrEqual(zone.right + 1);
        expect(Math.round(body.scrollLeft)).toBe(Math.round(headerZone.scrollLeft));
      }
    } finally {
      cleanup();
    }
  });

  it('scrolls a header cell partly hidden next to a pinned zone fully into view when Tab lands on it', async () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '400px';
    const { before, cleanup } = withNeighbours(host);
    try {
      const { el } = mountGrid<Wide>(
        {
          columnDefs: wideCols.map((c, i) => (i === 0 ? { ...c, pinned: 'left' } : c)),
          rowData: wideRows,
        },
        host,
      );
      await expect
        .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
        .toBeGreaterThan(0);
      const body = q(el, '.st-body-center');
      const headerZone = q(el, '.st-header-root .st-zone-center');
      // c3, the header row's tab stop, starts 280px into the center zone
      const stop = q(el, '.st-header-cell[data-st-col-id="c3"]');
      stop.focus();
      expect(stop.tabIndex).toBe(0);
      before.focus();
      body.scrollLeft = 340;
      body.dispatchEvent(new Event('scroll'));
      await expect.poll(() => Math.round(headerZone.scrollLeft)).toBe(Math.round(body.scrollLeft));
      // Let the body's scroll leadership lapse, as after a pause
      await new Promise((r) => setTimeout(r, 250));
      // The premise: the tab stop is partly hidden at the pinned zone's edge
      const zoneBefore = headerZone.getBoundingClientRect();
      const r0 = stop.getBoundingClientRect();
      expect(r0.left).toBeLessThan(zoneBefore.left - 10);
      expect(r0.right).toBeGreaterThan(zoneBefore.left + 10);

      await userEvent.tab();
      expect(active()).toBe(stop);
      await expect.poll(() => Math.round(body.scrollLeft)).toBe(Math.round(headerZone.scrollLeft));
      const zone = headerZone.getBoundingClientRect();
      await expect
        .poll(() => stop.getBoundingClientRect().left)
        .toBeGreaterThanOrEqual(zone.left - 1);
      expect(stop.getBoundingClientRect().right).toBeLessThanOrEqual(zone.right + 1);
      const bodyCell = q(el, '.st-body-center .st-row .st-cell[data-st-col-id="c3"]');
      expect(
        Math.abs(bodyCell.getBoundingClientRect().left - stop.getBoundingClientRect().left),
      ).toBeLessThan(1);
    } finally {
      cleanup();
    }
  });

  it('keeps the floating filter row and the body in step when Tab reaches an off-screen filter', async () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '400px';
    const { before, cleanup } = withNeighbours(host);
    try {
      const { el } = mountGrid<Wide>(
        { columnDefs: wideCols, rowData: wideRows, defaultColDef: { floatingFilter: true } },
        host,
      );
      await expect
        .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
        .toBeGreaterThan(0);
      const body = q(el, '.st-body-center');
      const headerZone = q(el, '.st-header-root .st-zone-center');
      const floatingZone = q(el, '.st-floating-root .st-zone-center');
      before.focus();
      await userEvent.tab();
      expect(describeEl(active())).toBe('header-cell');
      // Tab on through the floating filters until one past the visible width has focus
      for (let i = 0; i < 12; i++) {
        await userEvent.tab();
        if (!floatingZone.contains(active())) break;
        const zone = floatingZone.getBoundingClientRect();
        const r = active().getBoundingClientRect();
        expect(r.left).toBeGreaterThanOrEqual(zone.left - 1);
        expect(r.right).toBeLessThanOrEqual(zone.right + 1);
        await expect
          .poll(() => Math.round(body.scrollLeft))
          .toBe(Math.round(floatingZone.scrollLeft));
        expect(Math.round(headerZone.scrollLeft)).toBe(Math.round(floatingZone.scrollLeft));
      }
      // The premise: the walk scrolled sideways
      expect(body.scrollLeft).toBeGreaterThan(100);
    } finally {
      cleanup();
    }
  });

  it('makes the header and the body one Tab stop each, with checkboxes, details, filters and sort', async () => {
    const host = document.createElement('div');
    host.style.width = '900px';
    host.style.height = '400px';
    const { before, cleanup } = withNeighbours(host);
    try {
      const { el } = mountGrid<Row>(
        {
          rowData,
          getRowId: ({ data }) => String(data.id),
          columnDefs: [
            { field: 'name', filter: 'text', sortable: true },
            { field: 'team', filter: 'text' },
            { field: 'n', filter: 'number', dataType: 'number' },
          ],
          rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
          masterDetail: true,
          detailCellRenderer: ({ data, eDetailPanel }) => {
            eDetailPanel.textContent = `Detail ${data.name}`;
          },
        },
        host,
      );
      await expect
        .poll(() => el.querySelectorAll('.st-body-viewport .st-row').length)
        .toBeGreaterThan(0);
      before.focus();
      const stops: string[] = [];
      for (let i = 0; i < 8; i++) {
        await userEvent.tab();
        stops.push(describeEl(active()));
        if (active().id === 'after') break;
      }
      expect(stops).toEqual(['header-cell', 'body-cell', '#after']);
      const back: string[] = [];
      for (let i = 0; i < 8; i++) {
        await userEvent.tab({ shift: true });
        back.push(describeEl(active()));
        if (active().id === 'before') break;
      }
      expect(back).toEqual(['body-cell', 'header-cell', '#before']);
    } finally {
      cleanup();
    }
  });
});
