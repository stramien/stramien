import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/*
 * C115: reset-guard.css only guarded `.st-grid`, so a chart mounted outside a grid (createChart
 * in a page or a master-detail row) lost its frame and legend pills to an unlayered reset such
 * as Tailwind 3's preflight. jsdom has no cascade layers, so these tests check which elements
 * the guard's selectors match and that the new selectors keep the specificity of one class.
 * That the pills and frame survive a real reset is checked in a browser.
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../src/styles/reset-guard.css'), 'utf8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '').trim();

function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const selectors = splitTopLevel(css.slice(0, css.indexOf('{')));
const elementSelector = selectors.filter((s) => !s.includes('::')).join(',');

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function mount(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  hosts.push(host);
  return host;
}

const chartMarkup =
  '<div class="st-chart" role="region">' +
  '<div class="st-chart-head"><h3 class="st-chart-title">T</h3></div>' +
  '<div class="st-chart-stage"><svg class="st-chart-svg"></svg>' +
  '<div class="st-chart-tooltip"><div class="st-chart-tooltip-row"></div></div></div>' +
  '<div class="st-chart-legend"><button type="button" class="st-chart-legend-item is-active">' +
  '<span class="st-chart-legend-swatch"></span><span>A</span></button></div>' +
  '</div>';

describe('reset-guard.css covers charts outside a grid (C115)', () => {
  it('is one unlayered all: revert-layer rule', () => {
    expect(css).toContain('all: revert-layer');
    expect(css).not.toContain('@layer');
  });

  it('guards the root and the st- elements of a standalone chart', () => {
    const host = mount(`<div class="user-page">${chartMarkup}</div>`);
    const guarded = (sel: string) => host.querySelector(sel)!.matches(elementSelector);
    expect(guarded('.st-chart')).toBe(true);
    expect(guarded('.st-chart-legend')).toBe(true);
    expect(guarded('.st-chart-legend-item')).toBe(true);
    expect(guarded('.st-chart-legend-swatch')).toBe(true);
    expect(guarded('.st-chart-tooltip')).toBe(true);
    expect(guarded('.st-chart-title')).toBe(true);
    // The page around the chart keeps the reset
    expect(guarded('.user-page')).toBe(false);
  });

  it('guards a chart mounted in a grid detail row but not the rest of the row', () => {
    const host = mount(
      `<div class="st-grid"><div class="st-detail-row"><p class="mine"></p>${chartMarkup}</div></div>`,
    );
    const guarded = (sel: string) => host.querySelector(sel)!.matches(elementSelector);
    expect(guarded('.st-detail-row .st-chart')).toBe(true);
    expect(guarded('.st-detail-row .st-chart-legend-item')).toBe(true);
    // The rest of the detail row is the app's content and keeps the reset
    expect(guarded('.mine')).toBe(false);
  });

  it('guards a chart panel outside a grid', () => {
    const host = mount(
      '<div class="st-chart-panel"><div class="st-chart-panel-head">' +
        '<button type="button" class="st-chart-panel-btn"></button>' +
        '<select class="st-chart-panel-select"></select></div></div>',
    );
    const guarded = (sel: string) => host.querySelector(sel)!.matches(elementSelector);
    expect(guarded('.st-chart-panel')).toBe(true);
    expect(guarded('.st-chart-panel-btn')).toBe(true);
    expect(guarded('.st-chart-panel-select')).toBe(true);
  });

  it('has chart selectors for the pseudo-elements too', () => {
    for (const pseudo of ['::before', '::after', '::placeholder']) {
      expect(
        selectors.some((s) => s.includes('.st-chart-panel') && s.endsWith(pseudo)),
        pseudo,
      ).toBe(true);
    }
  });

  it('keeps every chart selector at the specificity of one class', () => {
    const chartSelectors = selectors.filter((s) => s.includes('.st-chart'));
    expect(chartSelectors.length).toBeGreaterThan(0);
    for (const s of chartSelectors) {
      const bare = s.replace(/::[a-z-]+$/, '');
      if (bare === '.st-chart' || bare === '.st-chart-panel') continue;
      // The chart roots sit inside :where(), which adds nothing, so only the attribute test of
      // the :is() counts: one class's worth, the same as the grid's rules
      expect(bare, s).toMatch(/^:where\([^)]*\) :is\(\[class\^="st-"\], \[class\*=" st-"\]\)$/);
    }
  });
});
