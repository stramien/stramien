import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';
import { createChart } from '../src/chart.js';

/** The stylesheet without its comments, which may name light-dark() or tokens. */
const read = (p: string) =>
  readFileSync(resolve(process.cwd(), p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** As the build joins them into dist/styles.css: the tokens, then the components. */
const chartsCss = bundleCss(
  resolve(process.cwd(), 'packages/charts/src/styles/st-charts.css'),
).replace(/\/\*[\s\S]*?\*\//g, '');
const gridCss = bundleCss(resolve(process.cwd(), 'packages/core/src/styles/st-grid.css')).replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);

const SERIES_TOKENS = [
  ...Array.from({ length: 8 }, (_, i) => `--st-chart-${i + 1}`),
  '--st-chart-other',
];
/** The grid tokens a chart outside a grid defines itself. */
const STANDALONE_TOKENS = [
  '--st-bg',
  '--st-surface',
  '--st-surface-elevated',
  '--st-border-color',
  '--st-border-strong',
  '--st-text-primary',
  '--st-text-secondary',
  '--st-accent',
  '--st-accent-subtle',
  '--st-shadow-color',
];

/** Removes every block that starts with `prefix`, braces included. */
function stripBlocks(css: string, prefix: string): string {
  let out = css;
  for (let at = out.indexOf(prefix); at !== -1; at = out.indexOf(prefix)) {
    let depth = 0;
    let end = out.indexOf('{', at);
    for (; end < out.length; end++) {
      if (out[end] === '{') depth++;
      else if (out[end] === '}' && --depth === 0) break;
    }
    out = out.slice(0, at) + out.slice(end + 1);
  }
  return out;
}

/** The text inside the first block that starts with `prefix`. */
function blockBody(css: string, prefix: string): string {
  const at = css.indexOf(prefix);
  expect(at, `no block starting with ${prefix}`).toBeGreaterThan(-1);
  const open = css.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`unclosed block ${prefix}`);
}

/** Every declaration of `token` in `css`, as raw values. */
function declarations(css: string, token: string): string[] {
  const re = new RegExp(`${token.replace(/-/g, '\\-')}\\s*:\\s*([^;]+);`, 'g');
  return [...css.matchAll(re)].map((m) => m[1]!.trim());
}

describe('chart CSS without light-dark()', () => {
  const withoutSupports = stripBlocks(chartsCss, '@supports (color: light-dark(');

  it('keeps every light-dark() inside @supports (color: light-dark(white, black))', () => {
    expect(chartsCss).toContain('@supports (color: light-dark(white, black))');
    expect(withoutSupports).not.toContain('light-dark(');
  });

  it('gives every series and standalone token a plain value outside @supports', () => {
    for (const token of [...SERIES_TOKENS, ...STANDALONE_TOKENS]) {
      expect(declarations(withoutSupports, token), token).not.toHaveLength(0);
    }
  });

  it('switches the same tokens to dark values under prefers-color-scheme: dark', () => {
    const media = blockBody(withoutSupports, '@media (prefers-color-scheme: dark)');
    for (const token of [...SERIES_TOKENS, ...STANDALONE_TOKENS]) {
      const values = declarations(media, token);
      expect(values, token).not.toHaveLength(0);
      for (const v of values) expect(v, token).toMatch(/-dark\)$/);
    }
  });

  it('keeps the @media fallback below the light-dark() rules in specificity', () => {
    // A theme that sets `color-scheme: only light` on .st-chart under an OS in dark mode must
    // get light series colours from light-dark(), not dark ones from the fallback
    const media = '@media (prefers-color-scheme: dark)';
    const supports = '@supports (color: light-dark(';
    /** The selector of the first rule inside the block that starts with `prefix`. */
    const firstSelector = (prefix: string) => {
      const open = chartsCss.indexOf('{', chartsCss.indexOf(prefix));
      return chartsCss.slice(open + 1, chartsCss.indexOf('{', open + 1)).trim();
    };
    expect(chartsCss.indexOf(supports)).toBeGreaterThan(chartsCss.indexOf(media));
    // Both wholly inside :where(), so equal (zero) specificity and the later rule wins
    expect(firstSelector(media)).toMatch(/^:where\(.*\)$/s);
    expect(firstSelector(supports)).toMatch(/^:where\(.*\)$/s);
  });

  it('lets light-dark() decide the series colours of an explicit theme where it can', () => {
    // The plain-value theme rules are for old browsers: after light-dark() they would beat it
    // and ignore a color-scheme a custom theme forces on the chart
    const supportsAt = chartsCss.indexOf('@supports (color: light-dark(');
    for (const theme of ['light', 'dark']) {
      const at = chartsCss.indexOf(`:where(.st-chart[data-st-theme="${theme}"]) {`);
      expect(at, theme).toBeGreaterThan(-1);
      expect(at, theme).toBeLessThan(supportsAt);
    }
  });

  it('gives the reference line tones the grid status colour, with light and dark fallbacks', () => {
    const media = blockBody(withoutSupports, '@media (prefers-color-scheme: dark)');
    const supports = blockBody(chartsCss, '@supports (color: light-dark(');
    for (const tone of ['info', 'success', 'warning', 'danger']) {
      const token = `--st-chart-ref-${tone}`;
      const status = `var(--st-${tone},`;
      // Light outside @supports, dark under the @media fallback and the dark theme
      const light = declarations(
        blockBody(withoutSupports, ':where(.st-chart, .st-chart-panel)'),
        token,
      );
      expect(light, token).toEqual([`${status} var(${token}-light))`]);
      expect(declarations(media, token), token).toEqual([`${status} var(${token}-dark))`]);
      for (const theme of ['light', 'dark']) {
        const rule = blockBody(chartsCss, `:where(.st-chart[data-st-theme="${theme}"]) {`);
        expect(declarations(rule, token), `${token} ${theme}`).toEqual([
          `${status} var(${token}-${theme}))`,
        ]);
      }
      const modern = declarations(supports, token)[0]?.replace(/\s+/g, ' ');
      expect(modern, token).toContain(`light-dark(var(${token}-light), var(${token}-dark))`);
    }
  });

  it('does not tie series 1 to the theme accent', () => {
    for (const v of declarations(chartsCss, '--st-chart-1')) {
      expect(v).not.toContain('--st-accent');
    }
  });
});

describe('standalone chart tokens mirror st-grid.css', () => {
  const gridRoot = blockBody(gridCss, '.st-grid {');
  const standalone = blockBody(chartsCss, ':where(.st-chart):not(.st-grid *) {');
  const pairs = [...gridRoot.matchAll(/(--st-[\w-]+-(?:light|dark))\s*:\s*([^;]+);/g)].map(
    (m) => [m[1]!, m[2]!.trim()] as const,
  );
  const chartPairs = [...standalone.matchAll(/(--st-[\w-]+-(?:light|dark))\s*:\s*([^;]+);/g)];

  it('declares the -light/-dark pairs of every standalone token', () => {
    for (const token of STANDALONE_TOKENS) {
      // The grid derives each token from its pair: find the pair names it uses
      const derived = declarations(gridRoot, token)[0];
      expect(derived, token).toMatch(/^var\(--st-[\w-]+-light\)$/);
      const lightName = derived!.slice(4, -1);
      const darkName = lightName.replace(/-light$/, '-dark');
      expect(declarations(standalone, lightName), lightName).toHaveLength(1);
      expect(declarations(standalone, darkName), darkName).toHaveLength(1);
    }
  });

  it('uses the same values as the grid', () => {
    expect(chartPairs.length).toBeGreaterThan(0);
    const grid = new Map(pairs);
    for (const m of chartPairs) {
      const name = m[1]!;
      expect(grid.has(name), `${name} is not a grid token`).toBe(true);
      expect(m[2]!.trim(), name).toBe(grid.get(name));
    }
  });
});

describe('chart CSS cleanup', () => {
  it('has no [hidden] rules beyond the global one', () => {
    const hiddenRules = chartsCss.match(/[\w-]\[hidden\]/g) ?? [];
    expect(hiddenRules).toEqual([]);
  });
});

describe('touch-sized chart panel selects', () => {
  it('gives the panel selects 16px text and a 40px height on a coarse pointer', () => {
    // Under 16px, iOS Safari zooms the page when the select gets focus
    const media = blockBody(chartsCss, '@media (pointer: coarse)');
    const rule = blockBody(media, '.st-chart-panel-select');
    expect(declarations(rule, 'font-size')).toEqual(['16px']);
    expect(declarations(rule, 'min-height')).toEqual(['40px']);
  });
});

describe('reset-guard.css reaches every HTML element of a rendered chart', () => {
  const guardCss = read('packages/core/src/styles/reset-guard.css');
  /** The guard's selectors for elements (not pseudo-elements), split at top-level commas. */
  const guardSelector = (() => {
    const list = guardCss.slice(0, guardCss.indexOf('{'));
    const out: string[] = [];
    let depth = 0;
    let cur = '';
    for (const ch of list) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
    return out.filter((s) => !s.includes('::')).join(',');
  })();

  const hosts: HTMLElement[] = [];
  afterEach(() => {
    for (const h of hosts) h.remove();
    hosts.length = 0;
  });

  const rows = [
    { region: 'EMEA', revenue: 420, profit: 140 },
    { region: 'Americas', revenue: 310, profit: 95 },
  ];

  /** HTML elements in the chart that an unlayered reset (Tailwind 3's preflight) would still reach. */
  function unguarded(host: HTMLElement): string[] {
    // The table's rows and cells are left out: the table sits in the clipped, guarded
    // .st-chart-data box, so what a reset does to them is never seen
    return [...host.querySelectorAll('.st-chart, .st-chart *')]
      .filter((el) => el instanceof HTMLElement && !el.matches(guardSelector))
      .filter((el) => !el.closest('.st-chart-data-table') || el.matches('.st-chart-data-table'))
      .map((el) => `${el.tagName.toLowerCase()}.${el.className || '(no class)'}`);
  }

  it.each(['column', 'line', 'pie'] as const)(
    '%s chart: legend, tooltip and data table',
    (type) => {
      const host = document.createElement('div');
      host.className = 'user-page';
      document.body.appendChild(host);
      hosts.push(host);
      const chart = createChart(host, {
        data: rows,
        type,
        title: 'Sales',
        category: 'region',
        values: type === 'pie' ? ['revenue'] : ['revenue', 'profit'],
      });
      // The tooltip is built on focus
      host.querySelector<SVGElement>('[role="graphics-symbol"]')!.focus();
      expect(host.querySelector<HTMLElement>('.st-chart-tooltip')!.hidden).toBe(false);
      expect(host.querySelector('.st-chart-legend-item')).not.toBeNull();
      expect(host.querySelector('.st-chart-data table')).not.toBeNull();

      expect(unguarded(host)).toEqual([]);
      chart.destroy();
    },
  );

  it('styles the tooltip value by class, not by tag', () => {
    // Tailwind 3's preflight sets strong { font-weight: bolder }: the value's st- class lets
    // reset-guard.css undo it, and the weight is set on that class
    expect(chartsCss).not.toMatch(/\.st-chart-tooltip-row strong\b/);
    expect(declarations(blockBody(chartsCss, '.st-chart-tooltip-value'), 'font-weight')).toEqual([
      '600',
    ]);
  });
});
