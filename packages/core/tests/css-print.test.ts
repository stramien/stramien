import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * jsdom does not print or lay out, so these tests read st-grid.css itself (C121, C122).
 * Printing leaves out the interactive chrome, lets the rendered rows flow onto the page instead
 * of clipping them to the scroll box, and uses the light palette so dark-theme text does not
 * end up light on white paper. The print preview itself is checked in a real browser.
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../src/styles/st-grid.css'), 'utf8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule {
  selectors: string[];
  body: string;
  /** Preludes of the enclosing at-rules. */
  ancestors: string[];
}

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

function matchingBrace(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error('unbalanced braces in st-grid.css');
}

function parseRules(source: string): Rule[] {
  const rules: Rule[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      const prelude = source.slice(start, i).trim().replace(/\s+/g, ' ');
      const close = matchingBrace(source, i);
      const inner = source.slice(i + 1, close);
      if (prelude.startsWith('@') || inner.includes('{')) {
        stack.push(prelude);
        start = i + 1;
        continue;
      }
      rules.push({ selectors: splitTopLevel(prelude), body: inner, ancestors: [...stack] });
      i = close;
      start = i + 1;
    } else if (ch === '}') {
      stack.pop();
      start = i + 1;
    } else if (ch === ';' && stack.length === 0) {
      start = i + 1;
    }
  }
  return rules;
}

function declarations(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of body.split(/;(?![^(]*\))/)) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    out.set(
      part.slice(0, colon).trim(),
      part
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, ' '),
    );
  }
  return out;
}

const rules = parseRules(css);
const isPrint = (r: Rule) => r.ancestors.some((a) => /^@media print\b/.test(a));
const printRules = rules.filter(isPrint);

/** The value a print rule gives `prop` on `selector`, or undefined. */
function printValue(selector: string, prop: string): string | undefined {
  let value: string | undefined;
  for (const r of printRules) {
    if (!r.selectors.includes(selector)) continue;
    const v = declarations(r.body).get(prop);
    if (v !== undefined) value = v;
  }
  return value;
}

describe('print styles (C121)', () => {
  it('has a print block', () => {
    expect(printRules.length).toBeGreaterThan(0);
  });

  it.each([
    '.st-toolbar',
    '.st-pagination',
    '.st-hscroll',
    '.st-header-actions',
    '.st-resize-handle',
    '.st-loading-bar',
    '.st-status-strip',
    '.st-filter-scrim',
  ])('hides %s, with more weight than the screen rules that show it', (cls) => {
    expect(printValue(`.st-grid ${cls}`, 'display')).toBe('none');
    // The screen rules that set display on these use at most two classes
    // (`.st-grid.st-card-layout .st-hscroll`); the print rule comes after them in the same layer.
    const hide = printRules.find((r) => r.selectors.includes(`.st-grid ${cls}`));
    expect(hide?.ancestors[0]).toBe('@layer stramien.base');
    const printAt = css.lastIndexOf('@media print');
    const names = (s: string) => new RegExp(`\\${cls}(?![\\w-])`).test(s);
    const shows = rules.filter((r) => {
      const display = declarations(r.body).get('display');
      return !isPrint(r) && r.selectors.some(names) && display !== undefined && display !== 'none';
    });
    for (const r of shows) {
      for (const s of r.selectors.filter(names)) {
        const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
        expect(classes, s).toBeLessThanOrEqual(2);
      }
      expect(css.indexOf(r.body)).toBeLessThan(printAt);
    }
  });

  it('hides the open filter drawer, which is fixed to the viewport in a page-scrolling grid', () => {
    // A fixed element repeats on every printed page, over the rows
    expect(printValue('.st-grid .st-filter-panel-drawer', 'display')).toBe('none');
  });

  it('lets the grid and the body grow to their rows instead of clipping them', () => {
    for (const sel of ['.st-grid', '.st-grid[data-st-page-scroll]']) {
      expect(printValue(sel, 'overflow'), sel).toBe('visible');
      expect(printValue(sel, 'height'), sel).toBe('auto');
    }
    expect(printValue('.st-grid .st-body-viewport', 'overflow')).toBe('visible');
    expect(printValue('.st-grid .st-body-viewport', 'flex')).toBe('none');
  });

  it('lifts the inline maxHeight cap of heightMode content (set inline, so !important)', () => {
    // dom-renderer sets rootEl.style.maxHeight for heightMode: 'content' with maxHeight; left in
    // place, the printed grid stays e.g. 70vh tall while its rows run past its bottom border.
    for (const sel of ['.st-grid', '.st-grid[data-st-page-scroll]']) {
      expect(printValue(sel, 'max-height'), sel).toBe('none !important');
    }
  });

  it('drops the virtual padding above and below the rendered rows (set inline, so !important)', () => {
    for (const sel of ['.st-body-left', '.st-body-center-inner', '.st-body-right']) {
      expect(printValue(sel, 'padding-block'), sel).toBe('0 !important');
    }
  });

  it('prints with the light palette, also for theme: dark and an app theme outside the layers', () => {
    // Every resolved colour token the forced light theme sets
    const light = rules.find(
      (r) => r.selectors.includes('.st-grid[data-st-theme="light"]') && !isPrint(r),
    );
    expect(light).toBeDefined();
    const tokens = [...declarations(light?.body ?? '').entries()].filter(([k]) =>
      k.startsWith('--st-'),
    );
    expect(tokens.length).toBeGreaterThan(20);
    for (const [token, value] of tokens) {
      // Layered !important outranks unlayered app values and [data-st-theme="dark"]; the value
      // still comes from the -light token, so a theme can style its print through those.
      expect(printValue('.st-grid[data-st-theme]', token), token).toBe(`${value} !important`);
      expect(printValue('.st-grid', token), token).toBe(`${value} !important`);
    }
    expect(printValue('.st-grid[data-st-theme]', 'color-scheme')).toBe('only light');
  });
});

describe('logical properties (C122)', () => {
  /*
   * Kept physical on purpose:
   * - `align: 'right'` columns (`.st-header-align-right`, `.st-cell-align-right`) are right
   *   aligned by name;
   * - the select chevron sits at `background-position: right …`, which has no logical form
   *   that browsers support, so the padding that makes room for it stays on the right.
   */
  const allowed: { selector: string; prop: string }[] = [
    { selector: '.st-header-align-right .st-header-sort-btn', prop: 'text-align' },
    { selector: '.st-header-align-right .st-header-static', prop: 'text-align' },
    { selector: '.st-cell-align-right', prop: 'text-align' },
    { selector: '.st-floating-select', prop: 'padding-right' },
    { selector: '.st-popover-select', prop: 'padding-right' },
    { selector: '.st-page-size-select', prop: 'padding-right' },
    { selector: '.st-cell-editor-select', prop: 'padding-right' },
    { selector: '.st-page-size-select', prop: 'padding' },
  ];
  const isAllowed = (selectors: string[], prop: string) =>
    selectors.every((s) => allowed.some((a) => a.selector === s && a.prop === prop));

  it('uses no physical inline margins, paddings or text-align outside the allow-list', () => {
    const offenders: string[] = [];
    for (const r of rules) {
      for (const [prop, value] of declarations(r.body)) {
        const physical =
          /^(margin|padding)-(left|right)$/.test(prop) ||
          (prop === 'text-align' && /^(left|right)\b/.test(value));
        if (physical && !isAllowed(r.selectors, prop)) {
          offenders.push(`${r.selectors.join(', ')} { ${prop}: ${value} }`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('uses no four-value margin or padding with different left and right sides', () => {
    const offenders: string[] = [];
    for (const r of rules) {
      for (const [prop, value] of declarations(r.body)) {
        if (prop !== 'margin' && prop !== 'padding') continue;
        const parts = value.split(' ');
        if (parts.length === 4 && parts[1] !== parts[3] && !isAllowed(r.selectors, prop)) {
          offenders.push(`${r.selectors.join(', ')} { ${prop}: ${value} }`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it.each([
    ['.st-search-icon', 'inset-inline-start'],
    ['.st-search-clear', 'inset-inline-end'],
    ['.st-header-actions', 'inset-inline-end'],
    ['.st-cell-editor-error', 'inset-inline-start'],
  ])('%s is placed with %s', (selector, prop) => {
    const r = rules.find((x) => x.selectors.includes(selector) && declarations(x.body).has(prop));
    expect(r).toBeDefined();
    expect(declarations(r?.body ?? '').has('left')).toBe(false);
    expect(declarations(r?.body ?? '').has('right')).toBe(false);
  });

  it.each(['.st-header-group-cell', '.st-header-cell', '.st-floating-cell', '.st-cell'])(
    '%s separates columns with border-inline-end',
    (selector) => {
      const r = rules.find((x) => x.selectors.length === 1 && x.selectors[0] === selector);
      expect(declarations(r?.body ?? '').get('border-inline-end')).toMatch(/^1px solid /);
      expect(declarations(r?.body ?? '').has('border-right')).toBe(false);
    },
  );
});
