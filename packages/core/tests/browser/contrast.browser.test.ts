/**
 * Contrast of the colours Chromium actually computes, in the light and dark themes and in the
 * auto theme under an emulated OS dark mode (`pnpm test:browser`). css-contrast.test.ts resolves
 * the tokens by reading st-grid.css; here light-dark(), color-mix() and the cascade are
 * resolved by the browser, and translucent fills are composited over what is under them.
 * Text needs 4.5:1 (WCAG 1.4.3), rings and other non-text marks 3:1 (WCAG 1.4.11). Also checks
 * that a grid forced to the light theme stays light under OS dark (css-01).
 */
/// <reference types="@vitest/browser/providers/playwright" />
import '../../src/styles/st-grid.css';
import { cdp, userEvent } from '@vitest/browser/context';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GridThemeMode } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

type RGBA = [number, number, number, number];

const canvas = document.createElement('canvas');
canvas.width = 1;
canvas.height = 1;
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

/** Any CSS colour Chromium computes (rgb(), color(srgb …), oklch(), …) as 0-255 RGBA. */
function rgba(css: string): RGBA {
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

function over(top: RGBA, under: RGBA): RGBA {
  const a = top[3];
  return [
    top[0] * a + under[0] * (1 - a),
    top[1] * a + under[1] * (1 - a),
    top[2] * a + under[2] * (1 - a),
    1,
  ];
}

/** The opaque colour behind `el`: its own and its ancestors' backgrounds, composited. */
function backdrop(el: Element): RGBA {
  const layers: RGBA[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = rgba(getComputedStyle(node).backgroundColor);
    if (bg[3] > 0) layers.push(bg);
    if (bg[3] >= 1) break;
  }
  let result: RGBA = [255, 255, 255, 1];
  for (const layer of layers.reverse()) result = over(layer, result);
  return result;
}

function luminance([r, g, b]: RGBA): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a: RGBA, b: RGBA): number {
  const hi = Math.max(luminance(a), luminance(b));
  const lo = Math.min(luminance(a), luminance(b));
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/** Contrast of `el`'s text colour against what is behind it. */
function textContrast(el: Element): number {
  const bg = backdrop(el);
  return ratio(over(rgba(getComputedStyle(el).color), bg), bg);
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

interface Row {
  id: number;
  name: string;
  amount: number;
}

const rowData: Row[] = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  name: `Name ${i}`,
  amount: i * 3,
}));

function mount(theme: GridThemeMode) {
  const host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '400px';
  const mounted = mountGrid<Row>(
    {
      rowData,
      theme,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'name', filter: 'text' },
        { field: 'amount', filter: 'number', dataType: 'number' },
      ],
      rowSelection: { mode: 'multiple', checkboxes: true },
    },
    host,
  );
  return { ...mounted, root: q(mounted.el, '.st-grid') };
}

/** A probe element with grid classes, on a strip painted with `--token`, inside the grid. */
function probe(
  root: HTMLElement,
  html: { tag: string; className: string; tone?: string },
  token: string,
) {
  const strip = document.createElement('div');
  strip.style.backgroundColor = `var(${token})`;
  const el = document.createElement(html.tag);
  el.className = html.className;
  if (html.tone) el.dataset.tone = html.tone;
  el.textContent = 'Sample';
  strip.appendChild(el);
  root.appendChild(strip);
  return el;
}

const ROW_TOKENS = [
  '--st-row-odd',
  '--st-row-even',
  '--st-row-hover',
  '--st-row-selected',
  '--st-row-selected-hover',
];

const session = cdp();

async function osDark(dark: boolean) {
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
  });
}

const cases: Array<{ label: string; theme: GridThemeMode; dark: boolean; expectDark: boolean }> = [
  { label: 'light theme', theme: 'light', dark: false, expectDark: false },
  { label: 'dark theme', theme: 'dark', dark: false, expectDark: true },
  { label: 'auto theme under OS dark', theme: 'auto', dark: true, expectDark: true },
  { label: 'light theme forced under OS dark', theme: 'light', dark: true, expectDark: false },
];

describe.each(cases)('contrast in the $label', ({ theme, dark, expectDark }) => {
  beforeAll(async () => {
    await osDark(dark);
  });

  afterAll(async () => {
    await osDark(false);
  });

  it('paints the expected scheme (a forced light grid stays light under OS dark)', async () => {
    const { el, root } = mount(theme);
    expect(matchMedia('(prefers-color-scheme: dark)').matches).toBe(dark);
    const bg = luminance(backdrop(root));
    if (expectDark) expect(bg).toBeLessThan(0.1);
    else expect(bg).toBeGreaterThan(0.8);
    // Popovers and selected rows follow the grid, not the OS (css-01)
    const header = q(el, '.st-header-cell[data-st-col-id="name"]');
    await userEvent.hover(header);
    await userEvent.click(q(header, '.st-filter-btn'));
    const popover = q(el, '.st-popover');
    await expect.poll(() => popover.matches(':popover-open')).toBe(true);
    const pop = luminance(backdrop(popover));
    if (expectDark) expect(pop).toBeLessThan(0.1);
    else expect(pop).toBeGreaterThan(0.8);
  });

  it('gives cell, header, selected-row and secondary text 4.5:1', async () => {
    const { api, el, root } = mount(theme);
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    for (const index of ['0', '1']) {
      const cell = q(
        el,
        `.st-body-center .st-row[data-st-row-index="${index}"] .st-cell[data-st-col-id="name"]`,
      );
      expect(textContrast(cell), `row ${index} cell`).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      textContrast(q(el, '.st-header-cell[data-st-col-id="name"] .st-header-label')),
    ).toBeGreaterThanOrEqual(4.5);
    api.selectAll();
    const selectedCell = '.st-body-center .st-row-selected .st-cell[data-st-col-id="name"]';
    await expect.poll(() => el.querySelector(selectedCell)).not.toBeNull();
    expect(textContrast(q(el, selectedCell)), 'selected row').toBeGreaterThanOrEqual(4.5);
    for (const token of ROW_TOKENS) {
      const secondary = probe(root, { tag: 'span', className: '' }, token);
      secondary.style.color = 'var(--st-text-secondary)';
      expect(textContrast(secondary), `secondary on ${token}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives the filter Apply button 4.5:1 and badges and accent pills 4.5:1 on every row state', async () => {
    const { el, root } = mount(theme);
    const header = q(el, '.st-header-cell[data-st-col-id="name"]');
    await userEvent.hover(header);
    await userEvent.click(q(header, '.st-filter-btn'));
    const popover = q(el, '.st-popover');
    await expect.poll(() => popover.matches(':popover-open')).toBe(true);
    const apply = q(popover, '.st-btn-primary');
    expect(textContrast(apply), 'Apply').toBeGreaterThanOrEqual(4.5);

    for (const token of ROW_TOKENS) {
      for (const tone of ['success', 'info', 'warning', 'danger', 'purple']) {
        const badge = probe(root, { tag: 'span', className: 'st-badge', tone }, token);
        expect(textContrast(badge), `${tone} badge on ${token}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const token of ['--st-bg', '--st-surface', '--st-row-hover']) {
      const pill = probe(root, { tag: 'span', className: 'st-sort-order' }, token);
      expect(textContrast(pill), `sort order pill on ${token}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives the active-cell ring and the keyboard focus ring 3:1 against the row', async () => {
    const { el } = mount(theme);
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    const cell = q(
      el,
      '.st-body-center .st-row[data-st-row-index="1"] .st-cell[data-st-col-id="name"]',
    );
    await userEvent.click(cell);
    const ring = rgba(getComputedStyle(cell).outlineColor);
    expect(ring[3]).toBeGreaterThan(0);
    expect(ratio(ring, backdrop(cell)), 'active ring').toBeGreaterThanOrEqual(3);
    await userEvent.keyboard('{ArrowDown}');
    const focused = document.activeElement as HTMLElement;
    expect(focused.matches(':focus-visible')).toBe(true);
    const focusRing = rgba(getComputedStyle(focused).outlineColor);
    expect(ratio(focusRing, backdrop(focused)), 'focus ring').toBeGreaterThanOrEqual(3);
  });
});
