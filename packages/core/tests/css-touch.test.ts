import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * jsdom has no coarse pointer and does not lay out, so these tests read st-grid.css itself
 * (C114, U2, U6): on touch screens the grid's inputs must use 16px text (iOS Safari zooms the
 * page on focus below that) and its controls must be big enough to tap. Measuring the targets
 * and the absence of zoom on an emulated iPhone is done separately.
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
const isCoarse = (r: Rule) => r.ancestors.some((a) => /pointer\s*:\s*coarse/.test(a));

/** Merged declarations of the coarse-pointer rules that list `selector`, later rules winning. */
function coarse(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!isCoarse(r) || !r.selectors.includes(selector)) continue;
    for (const [k, v] of declarations(r.body)) out.set(k, v);
  }
  return out;
}

/** What a coarse pointer sees: the plain rules for `selector`, then its coarse-pointer rules. */
function onTouch(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!r.selectors.includes(selector)) continue;
    if (!isCoarse(r) && !r.ancestors.every((a) => a.startsWith('@layer'))) continue;
    for (const [k, v] of declarations(r.body)) out.set(k, v);
  }
  return out;
}

/**
 * The smallest pixel size a length guarantees: `16px` is 16, and `max(16px, var(--x))` is at
 * least 16. Anything else (missing, a bare var) guarantees nothing.
 */
function atLeastPx(value: string | undefined): number {
  if (!value) return 0;
  const px = value.match(/^(-?[\d.]+)px$/);
  if (px) return Number(px[1]);
  const max = value.match(/^max\((.*)\)$/);
  if (max) return Math.max(...splitTopLevel(max[1]).map(atLeastPx));
  return 0;
}

describe('touch screens: no iOS zoom on focus (U2)', () => {
  it.each([
    '.st-search-input',
    '.st-find-input',
    '.st-floating-input',
    '.st-floating-select',
    '.st-popover-input',
    '.st-popover-select',
    '.st-page-size-select',
    '.st-grid[data-st-density="compact"] .st-page-size-select',
    '.st-cell-editor-input',
    '.st-cell-editor-select',
    '.st-cell-editor-textarea',
  ])('%s uses at least 16px text under a coarse pointer', (selector) => {
    expect(atLeastPx(coarse(selector).get('font-size'))).toBeGreaterThanOrEqual(16);
  });

  it('the cell editors keep a larger density font', () => {
    expect(coarse('.st-cell-editor-input').get('font-size')).toMatch(/var\(--st-font-size\)/);
  });
});

describe('touch screens: controls at least 40px tall (U6)', () => {
  it.each([
    '.st-search-input',
    '.st-find-input',
    '.st-find-btn',
    '.st-page-btn',
    '.st-page-size-select',
    '.st-filter-panel-close',
    '.st-popover-input',
    '.st-popover-select',
    '.st-floating-input',
    '.st-floating-select',
    '.st-btn',
  ])('%s', (selector) => {
    // min-height wins over the desktop `height`, whatever its specificity (compact density)
    expect(atLeastPx(coarse(selector).get('min-height'))).toBeGreaterThanOrEqual(40);
  });

  it('square buttons are as wide as they are tall', () => {
    for (const selector of [
      '.st-find-btn',
      '.st-page-btn',
      // compact density sets its own, more specific min-width
      '.st-grid[data-st-density="compact"] .st-page-btn',
      '.st-filter-panel-close',
    ]) {
      expect(atLeastPx(coarse(selector).get('min-width')), selector).toBeGreaterThanOrEqual(40);
    }
  });

  it('the floating filter row grows to fit its 40px inputs', () => {
    const cell = atLeastPx(coarse('.st-floating-cell').get('min-height'));
    expect(cell).toBeGreaterThanOrEqual(48);
    expect(atLeastPx(coarse('.st-floating-root').get('min-height'))).toBeGreaterThanOrEqual(cell);
  });

  it('the find buttons read as buttons: a visible border and fill', () => {
    const d = coarse('.st-find-btn');
    expect(d.get('border') ?? 'none').not.toMatch(/^(none|0)/);
    expect(d.get('background-color') ?? 'transparent').not.toBe('transparent');
  });
});

describe('touch screens: small icons get 24px or larger hit areas (C114)', () => {
  it('header filter and menu buttons are at least 28px with room between them', () => {
    const d = coarse('.st-header-icon-btn');
    expect(atLeastPx(d.get('min-width'))).toBeGreaterThanOrEqual(28);
    expect(atLeastPx(d.get('min-height'))).toBeGreaterThanOrEqual(28);
    expect(atLeastPx(coarse('.st-header-actions').get('gap'))).toBeGreaterThanOrEqual(2);
  });

  it.each(['.st-checkbox::after', '.st-fill-handle::before'])(
    '%s is an invisible hit area of at least 24x24',
    (pseudo) => {
      const d = onTouch(pseudo);
      expect(d.get('content')).toBe('""');
      expect(d.get('position')).toBe('absolute');
      expect(atLeastPx(d.get('width'))).toBeGreaterThanOrEqual(24);
      expect(atLeastPx(d.get('height'))).toBeGreaterThanOrEqual(24);
    },
  );

  it('the fill handle hit area grows inward, since the cell clips its overflow', () => {
    const d = onTouch('.st-fill-handle::before');
    expect(d.get('inset')).toBe('auto -1px -1px auto');
    expect(d.has('transform')).toBe(false);
  });

  it('the checkbox is the containing block of its hit area', () => {
    // The fill handle is already absolutely positioned; the checkbox needs to be positioned
    expect(coarse('.st-checkbox').get('position')).toBe('relative');
  });
});
