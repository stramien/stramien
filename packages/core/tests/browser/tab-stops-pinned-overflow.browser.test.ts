/**
 * Tab goes header, body, then out of the grid, also when the body's tab stop sits in a pinned
 * zone and the centre zone scrolls sideways, in a real browser (`pnpm test:browser`). Chrome
 * makes a scroll container without a focusable descendant a tab stop of its own; the centre
 * zone holds no tab stop then, so it would become an extra, unnamed stop after the body cell,
 * and its arrow keys would scroll it instead of moving the active cell.
 */
import '../../src/styles/st-grid.css';
import { userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import type { ColDef, GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

type Row = Record<string, string>;

const columnDefs: ColDef<Row>[] = Array.from({ length: 15 }, (_, i) => ({
  field: `c${i}`,
  headerName: `Col ${i}`,
  width: 140,
}));

const rowData: Row[] = Array.from({ length: 40 }, (_, r) =>
  Object.fromEntries(columnDefs.map((c, i) => [c.field as string, `r${r}c${i}`])),
);

function describeEl(el: Element | null): string {
  if (!el) return 'none';
  if (el.classList.contains('st-header-cell')) return 'header-cell';
  if (el.classList.contains('st-cell')) return 'body-cell';
  if (el.id) return `#${el.id}`;
  return `${el.tagName.toLowerCase()}.${el.classList[0] ?? ''}`;
}

function setup(options: Partial<GridOptions<Row>>) {
  const before = document.createElement('button');
  before.id = 'before';
  before.textContent = 'before';
  const after = document.createElement('button');
  after.id = 'after';
  after.textContent = 'after';
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '400px';
  document.body.append(before, host, after);
  const { el, api } = mountGrid<Row>({ columnDefs, rowData, ...options }, host);
  return {
    el,
    api,
    before,
    cleanup: () => {
      before.remove();
      after.remove();
    },
  };
}

async function tabStops(start: HTMLElement): Promise<string[]> {
  start.focus();
  const stops: string[] = [];
  for (let i = 0; i < 10; i++) {
    await userEvent.tab();
    const d = describeEl(document.activeElement);
    stops.push(d);
    if (d === '#after') break;
  }
  return stops;
}

describe('tab stops with a pinned-left zone and a sideways-scrolling centre', () => {
  it.each([
    ['the selection column', { rowSelection: 'multiple' } as Partial<GridOptions<Row>>],
    [
      'a pinned data column',
      { columnDefs: columnDefs.map((c, i) => (i === 0 ? { ...c, pinned: 'left' as const } : c)) },
    ],
  ])('header, body cell, then out of the grid, with %s pinned left', async (_, options) => {
    const { el, before, cleanup } = setup(options);
    try {
      await expect
        .poll(() => el.querySelectorAll('.st-row-pinned-left .st-cell').length)
        .toBeGreaterThan(0);
      const center = el.querySelector<HTMLElement>('.st-body-center');
      if (!center) throw new Error('no .st-body-center');
      // The premise: the rows scroll sideways, and the tab stop is a pinned cell, not one of
      // the scrolling cells
      expect(center.scrollWidth).toBeGreaterThan(center.clientWidth);
      expect(center.querySelector('.st-row-center [tabindex="0"]')).toBeNull();
      expect(el.querySelector('.st-row-pinned-left [tabindex="0"]')).not.toBeNull();

      expect(await tabStops(before)).toEqual(['header-cell', 'body-cell', '#after']);

      // And Shift+Tab from after the grid comes back to the body cell, not to the centre zone
      await userEvent.tab({ shift: true });
      expect(describeEl(document.activeElement)).toBe('body-cell');
      expect(document.activeElement?.closest('.st-row-pinned-left')).not.toBeNull();

      // ArrowRight moves the active cell into the centre zone, instead of scrolling it
      await userEvent.keyboard('{ArrowRight}');
      expect(describeEl(document.activeElement)).toBe('body-cell');
      expect(document.activeElement?.closest('.st-row-center')).not.toBeNull();

      // A click in the centre zone focuses the cell, not the scroller
      const cell = center.querySelector<HTMLElement>('.st-cell[data-st-col-index="3"]');
      if (!cell) throw new Error('no centre cell');
      await userEvent.click(cell);
      expect(document.activeElement).toBe(cell);
    } finally {
      cleanup();
    }
  });

  it('a click beside the rows of a narrow centre zone does not focus the scroller', async () => {
    const { el, cleanup } = setup({
      columnDefs: [
        { field: 'c0', pinned: 'left' },
        { field: 'c1', width: 100 },
      ],
      rowData: rowData.slice(0, 3),
    });
    try {
      await expect.poll(() => el.querySelectorAll('.st-row-center .st-cell').length).toBe(3);
      const center = el.querySelector<HTMLElement>('.st-body-center');
      const cell = center?.querySelector<HTMLElement>('.st-row-center .st-cell');
      if (!center || !cell) throw new Error('no centre cell');
      await userEvent.click(cell);
      const c = center.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      // Inside the centre zone, right of its only column
      await userEvent.click(center, {
        position: { x: Math.min(c.width - 5, r.right - c.left + 40), y: r.top - c.top + 5 },
      });
      expect(document.activeElement).not.toBe(center);
      expect(el.contains(document.activeElement)).toBe(false);
    } finally {
      cleanup();
    }
  });
});
