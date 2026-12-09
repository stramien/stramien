/**
 * The filter drawer as a modal dialog at phone width, in a real browser (`pnpm test:browser`),
 * with real pointer clicks and Tab presses (U3, renderer-19). The drawer opens over a dimmed
 * scrim; a tap on the scrim closes it without reaching what lies under it, Tab stays inside it,
 * Escape closes it, and focus goes back to the Filters button. Checked in a fixed-height grid
 * and in a content-height grid that the page scrolls, where the phone demo lost the scrim once.
 */
import '../../src/styles/st-grid.css';
import { page, userEvent } from '@vitest/browser/context';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  name: string;
  tag: string;
  price: number;
}

const rowData: Row[] = Array.from({ length: 80 }, (_, i) => ({
  id: i + 1,
  name: `Item ${i + 1}`,
  tag: `Tag ${i % 6}`,
  price: (i * 13) % 200,
}));

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function mount(options: Partial<GridOptions<Row>>) {
  const host = document.createElement('div');
  host.style.width = '390px';
  const { api, el } = mountGrid<Row>(
    {
      rowData,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'name', filter: 'text' },
        { field: 'tag', filter: 'set' },
        { field: 'price', filter: 'number', dataType: 'number' },
      ],
      filterPanel: true,
      columnChooser: true,
      ...options,
    },
    host,
  );
  const root = q(el, '.st-grid');
  return { api, el, root, btn: q<HTMLButtonElement>(root, '.st-filter-panel-btn') };
}

async function open(root: HTMLElement, btn: HTMLButtonElement) {
  await expect.poll(() => root.classList.contains('st-filter-drawer-mode')).toBe(true);
  await userEvent.click(btn);
  const panel = q(root, ':scope > .st-filter-panel');
  await expect.poll(() => panel.hidden).toBe(false);
  return { panel, scrim: q(root, ':scope > .st-filter-scrim') };
}

/** The alpha of a computed rgb()/rgba() colour. */
function alpha(color: string): number {
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) return Number.NaN;
  const parts = m[1]!.split(/[ ,/]+/).filter(Boolean);
  return parts.length > 3 ? Number(parts[3]) : 1;
}

const variants: Array<[string, Partial<GridOptions<Row>>, (host: HTMLElement) => void]> = [
  ['a fixed-height grid', {}, (host) => (host.style.height = '600px')],
  ['a content-height grid the page scrolls', { heightMode: 'content' }, () => {}],
];

describe.each(variants)('filter drawer in %s', (_, options, size) => {
  beforeEach(async () => {
    await page.viewport(390, 800);
  });

  afterEach(async () => {
    window.scrollTo(0, 0);
    await page.viewport(1280, 800);
  });

  function setup() {
    const mounted = mount(options);
    size(mounted.el);
    return mounted;
  }

  it('opens as a modal dialog over a dimmed scrim, with focus inside', async () => {
    const { root, btn } = setup();
    const { panel, scrim } = await open(root, btn);
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    // The scrim is painted and covers the strip of grid beside the drawer
    const s = scrim.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    expect(alpha(getComputedStyle(scrim).backgroundColor)).toBeGreaterThan(0.2);
    expect(s.width).toBeGreaterThan(p.width);
    expect(s.height).toBeGreaterThan(0);
    expect(document.elementFromPoint(s.right - 10, p.top + p.height / 2)).toBe(scrim);
    // Focus is on a visible control in the drawer
    const active = document.activeElement as HTMLElement;
    expect(panel.contains(active)).toBe(true);
    expect(active.getBoundingClientRect().height).toBeGreaterThan(0);
  });

  it('closes on a click on the scrim, without a click-through, and refocuses Filters', async () => {
    const { root, btn } = setup();
    const { panel, scrim } = await open(root, btn);
    const chooser = q<HTMLButtonElement>(root, '.st-column-chooser-btn');
    const c = chooser.getBoundingClientRect();
    const s = scrim.getBoundingClientRect();
    // The Columns button lies under the scrim; a real click goes to the scrim right over it
    const cx = c.left + c.width / 2;
    const cy = c.top + c.height / 2;
    expect(document.elementFromPoint(cx, cy)).toBe(scrim);
    const x = cx - s.left;
    const y = cy - s.top;
    await userEvent.click(scrim, { position: { x, y } });
    await expect.poll(() => panel.hidden).toBe(true);
    expect(root.querySelector(':scope > .st-filter-scrim')).toBeNull();
    expect(document.activeElement).toBe(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    // Nothing under the scrim was activated: no column chooser opened
    const popover = root.querySelector<HTMLElement>('.st-popover');
    expect(popover?.matches(':popover-open') ?? false).toBe(false);
    expect(root.querySelector('[inert]')).toBeNull();
  });

  it('keeps Tab and Shift+Tab inside the drawer, and closes on Escape', async () => {
    const { root, btn } = setup();
    const { panel } = await open(root, btn);
    for (let i = 0; i < 12; i++) {
      await userEvent.tab();
      expect(panel.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 12; i++) {
      await userEvent.tab({ shift: true });
      expect(panel.contains(document.activeElement)).toBe(true);
    }
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => panel.hidden).toBe(true);
    expect(document.activeElement).toBe(btn);
  });
});
