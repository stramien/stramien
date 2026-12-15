/**
 * The filter panel's from–to fields, in a real browser (`pnpm test:browser`): a browser gives a
 * date input a wide intrinsic size, and both fields must still fit the sidebar and the drawer
 * at its narrowest.
 */
import '../../src/styles/st-grid.css';
import { page } from '@vitest/browser/context';
import { afterEach, describe, expect, it } from 'vitest';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  joined: string;
  score: number;
}

const rowData: Row[] = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  joined: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`,
  score: i * 10,
}));

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function mount(width: number) {
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  const { el } = mountGrid<Row>(
    {
      rowData,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'joined', dataType: 'date', filter: 'date' },
        { field: 'score', dataType: 'number', filter: 'number' },
      ],
      filterPanel: { columns: ['joined', 'score'] },
      maxHeight: '600px',
    },
    host,
  );
  return q(el, '.st-grid');
}

/** Both fields of every range lie inside the panel body, which does not scroll sideways. */
function expectRangesFit(panel: HTMLElement) {
  const body = q(panel, '.st-filter-panel-body');
  const box = body.getBoundingClientRect();
  const ranges = [...panel.querySelectorAll<HTMLElement>('.st-filter-range')];
  expect(ranges.length).toBe(2);
  for (const range of ranges) {
    for (const input of range.querySelectorAll('input')) {
      const r = input.getBoundingClientRect();
      // A date field narrower than its text cuts the date off
      expect(r.width).toBeGreaterThan(input.type === 'date' ? 117 : 0);
      expect(r.left).toBeGreaterThanOrEqual(box.left - 0.5);
      expect(r.right).toBeLessThanOrEqual(box.right + 0.5);
    }
  }
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
}

describe('filter panel range fields', () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it('fit the sidebar of a wide grid', async () => {
    const root = mount(1000);
    const panel = q(root, '.st-filter-panel');
    await expect.poll(() => panel.hidden).toBe(false);
    expect(root.classList.contains('st-filter-drawer-mode')).toBe(false);
    expectRangesFit(panel);
  });

  it('keep a date range on one line when it has the room', async () => {
    await page.viewport(800, 700);
    const root = mount(700);
    q<HTMLButtonElement>(root, '.st-filter-panel-btn').click();
    const panel = q(root, ':scope > .st-filter-panel');
    await expect.poll(() => panel.hidden).toBe(false);
    expectRangesFit(panel);
    const [from, to] = q(panel, '.st-filter-range-date').querySelectorAll('input');
    expect(
      Math.abs(from!.getBoundingClientRect().top - to!.getBoundingClientRect().top),
    ).toBeLessThan(1);
    expect(
      q(panel, '.st-filter-range-date > .st-filter-range-dash').getBoundingClientRect().width,
    ).toBeGreaterThan(0);
  });

  it('fit the drawer at its narrowest', async () => {
    await page.viewport(375, 700);
    const root = mount(240);
    await expect.poll(() => root.classList.contains('st-filter-drawer-mode')).toBe(true);
    q<HTMLButtonElement>(root, '.st-filter-panel-btn').click();
    const panel = q(root, ':scope > .st-filter-panel');
    await expect.poll(() => panel.hidden).toBe(false);
    expect(panel.getBoundingClientRect().width).toBeLessThan(240);
    expectRangesFit(panel);
  });
});
