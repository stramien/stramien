/**
 * The filter drawer of a page-scrolling grid, in a real browser (`pnpm test:browser`). With
 * `heightMode: 'content'` and no `maxHeight` the grid is as tall as all its rows and the page
 * scrolls them. The drawer and its scrim must stay in the viewport, not grow to the grid's
 * height: otherwise the drawer's footer (Clear all, Show N rows) sits thousands of px below.
 */
import '../../src/styles/st-grid.css';
import { page } from '@vitest/browser/context';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  name: string;
  tag: string;
}

// 200 rows, 60 distinct tags: a long facet list, so the drawer body has something to scroll
const rowData: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  name: `Row ${i + 1}`,
  tag: `Tag ${String(i % 60).padStart(2, '0')}`,
}));

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function mount(options: Partial<GridOptions<Row>> = {}) {
  const host = document.createElement('div');
  host.style.width = '400px';
  const { api, el } = mountGrid<Row>(
    {
      rowData,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'name', filter: 'text' },
        { field: 'tag', filter: 'set' },
      ],
      heightMode: 'content',
      filterPanel: true,
      ...options,
    },
    host,
  );
  const root = q(el, '.st-grid');
  return { api, el, root };
}

async function openDrawer(root: HTMLElement) {
  await expect.poll(() => root.classList.contains('st-filter-drawer-mode')).toBe(true);
  q<HTMLButtonElement>(root, '.st-filter-panel-btn').click();
  const panel = q(root, ':scope > .st-filter-panel');
  await expect.poll(() => panel.hidden).toBe(false);
  return {
    panel,
    footer: q(panel, '.st-filter-panel-footer'),
    body: q(panel, '.st-filter-panel-body'),
    scrim: q(root, ':scope > .st-filter-scrim'),
  };
}

/** The drawer, its footer and the scrim lie within the viewport. */
function expectInView(parts: { panel: HTMLElement; footer: HTMLElement; scrim: HTMLElement }) {
  const vh = window.innerHeight;
  const panel = parts.panel.getBoundingClientRect();
  const footer = parts.footer.getBoundingClientRect();
  const scrim = parts.scrim.getBoundingClientRect();
  expect(panel.top).toBeGreaterThanOrEqual(0);
  expect(panel.bottom).toBeLessThanOrEqual(vh);
  expect(footer.height).toBeGreaterThan(0);
  expect(footer.top).toBeGreaterThanOrEqual(0);
  expect(footer.bottom).toBeLessThanOrEqual(vh);
  expect(scrim.height).toBeLessThanOrEqual(vh);
}

describe('filter drawer in a page-scrolling grid', () => {
  beforeEach(async () => {
    await page.viewport(420, 800);
  });

  afterEach(async () => {
    window.scrollTo(0, 0);
    await page.viewport(1280, 800);
  });

  it('keeps the drawer, its footer and the scrim in the viewport', async () => {
    const { root } = mount();
    expect(root.hasAttribute('data-st-page-scroll')).toBe(true);
    // The grid is far taller than the viewport
    await expect.poll(() => root.getBoundingClientRect().height).toBeGreaterThan(2000);
    const parts = await openDrawer(root);
    expectInView(parts);
    // The full facet list (Show more) scrolls inside the drawer body, above the footer
    q<HTMLButtonElement>(parts.body, '.st-filter-more').click();
    await expect.poll(() => parts.body.scrollHeight).toBeGreaterThan(parts.body.clientHeight);
    expectInView(parts);
    expect(parts.body.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      parts.footer.getBoundingClientRect().top + 1,
    );
  });

  it('stays in view after the page scrolls down the rows', async () => {
    const { root } = mount();
    await expect.poll(() => root.getBoundingClientRect().height).toBeGreaterThan(4000);
    const parts = await openDrawer(root);
    window.scrollTo(0, 3000);
    await expect.poll(() => window.scrollY).toBeGreaterThan(2000);
    expectInView(parts);
    expect(parts.panel.getBoundingClientRect().height).toBeGreaterThan(window.innerHeight / 2);
  });

  it('is not cut to the grid when a filter leaves a few rows', async () => {
    const { api, root } = mount();
    const parts = await openDrawer(root);
    api.setFilterModel({ name: { filterType: 'text', operator: 'equals', value: 'Row 7' } });
    await expect.poll(() => root.getBoundingClientRect().height).toBeLessThan(400);
    expectInView(parts);
    // As tall as the viewport, not as the two-row grid
    expect(parts.panel.getBoundingClientRect().height).toBeGreaterThan(
      root.getBoundingClientRect().height,
    );
  });

  it('opens at the inline-start edge of a narrow grid in a wide page', async () => {
    await page.viewport(1280, 800);
    const { el, root } = mount();
    el.style.marginInlineStart = '300px';
    const parts = await openDrawer(root);
    expectInView(parts);
    const grid = root.getBoundingClientRect();
    const panel = parts.panel.getBoundingClientRect();
    expect(Math.abs(panel.left - grid.left)).toBeLessThan(2);
    expect(panel.right).toBeLessThanOrEqual(grid.right);
  });

  it('stays inside a phone viewport when the grid starts away from its edge', async () => {
    // An app sidebar puts the grid 82px in on a 375px phone
    await page.viewport(375, 700);
    const { el, root } = mount();
    el.style.marginInlineStart = '82px';
    el.style.width = '293px';
    const parts = await openDrawer(root);
    expectInView(parts);
    const panel = parts.panel.getBoundingClientRect();
    expect(Math.abs(panel.left - root.getBoundingClientRect().left)).toBeLessThan(2);
    expect(panel.right).toBeLessThanOrEqual(document.documentElement.clientWidth);
    const close = q(parts.panel, '.st-filter-panel-close').getBoundingClientRect();
    expect(close.right).toBeLessThanOrEqual(document.documentElement.clientWidth);
  });

  it('stays inside the viewport in a right-to-left page', async () => {
    await page.viewport(375, 700);
    const { el, root } = mount();
    el.dir = 'rtl';
    el.style.marginInlineStart = '82px';
    el.style.width = '293px';
    const parts = await openDrawer(root);
    const panel = parts.panel.getBoundingClientRect();
    expect(panel.left).toBeGreaterThanOrEqual(0);
    expect(Math.abs(panel.right - root.getBoundingClientRect().right)).toBeLessThan(2);
  });

  it('stays inside a grid with a maxHeight (no page scrolling)', async () => {
    const { root } = mount({ maxHeight: '500px' });
    expect(root.hasAttribute('data-st-page-scroll')).toBe(false);
    const parts = await openDrawer(root);
    expect(getComputedStyle(parts.panel).position).toBe('absolute');
    expect(getComputedStyle(parts.scrim).position).toBe('absolute');
    const grid = root.getBoundingClientRect();
    const panel = parts.panel.getBoundingClientRect();
    // Inside the grid's border box
    expect(Math.abs(panel.top - grid.top)).toBeLessThan(2);
    expect(Math.abs(panel.bottom - grid.bottom)).toBeLessThan(2);
  });
});
