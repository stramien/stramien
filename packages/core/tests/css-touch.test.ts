import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * jsdom has no coarse pointer and does not lay out, so these tests read st-grid.css itself
 * (C114, U2, U6): on touch screens the grid's inputs must use 16px text (iOS Safari zooms the
 * page on focus below that) and its controls must be big enough to tap. Measuring the targets
 * and the absence of zoom on an emulated iPhone is done separately.
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = bundleCss(resolve(here, '../src/styles/st-grid.css'));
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

/** At-rules that hold on a touch screen: layers, a coarse pointer, no hover. */
const holdsOnTouch = (r: Rule) =>
  r.ancestors.every(
    (a) => a.startsWith('@layer') || /^@media \((pointer: coarse|hover: none)\)$/.test(a),
  );

/** Layer order of `@layer stramien.base, stramien.theme`; unlayered styles come last. */
function layerRank(r: Rule): number {
  const layer = r.ancestors.find((a) => a.startsWith('@layer'));
  if (!layer) return 2;
  return layer.includes('stramien.theme') ? 1 : 0;
}

/** Specificity of a plain compound/descendant selector, as [ids, classes, types]. */
function specificity(selector: string): [number, number, number] {
  // :where() adds nothing
  const plain = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
  if (plain.includes('(')) throw new Error(`specificity() does not handle ${selector}`);
  const s = plain.replace(/\[[^\]]*\]/g, ' .attr ');
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length + (s.match(/(^|[^:]):(?!:)[\w-]+/g) ?? []).length;
  const types =
    (s.match(/::[\w-]+/g) ?? []).length + (s.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return [ids, classes, types];
}

/**
 * What the cascade gives an element on a touch screen (coarse pointer, no hover), per property.
 * `selectors` are the selectors that match the element, written as they appear in st-grid.css;
 * every rule that lists one of them competes by importance, layer, specificity, then source
 * order, the way the browser decides.
 */
function touch(...selectors: string[]): Map<string, string> {
  type Rank = [number, number, number, number, number, number];
  const won = new Map<string, { rank: Rank; value: string }>();
  rules.forEach((r, order) => {
    if (!holdsOnTouch(r)) return;
    const matched = r.selectors.filter((sel) => selectors.includes(sel));
    if (matched.length === 0) return;
    const spec = matched
      .map(specificity)
      .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0];
    for (const [prop, raw] of declarations(r.body)) {
      const important = /!important$/.test(raw);
      const value = raw.replace(/\s*!important$/, '');
      // Important declarations reverse the layer order
      const layer = important ? 2 - layerRank(r) : layerRank(r);
      const rank: Rank = [important ? 1 : 0, layer, ...spec!, order];
      const prev = won.get(prop);
      if (!prev || compare(rank, prev.rank) >= 0) won.set(prop, { rank, value });
    }
  });
  return new Map([...won].map(([prop, { value }]) => [prop, value]));
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/** A compact rule for a pager control, written as in st-grid.css */
const compact = (selector: string) =>
  `.st-grid[data-st-density="compact"] > :where(.st-pagination) ${selector}`;

/**
 * The smallest pixel size a length guarantees: `16px` is 16, and `max(16px, var(--x))` is at
 * least 16. Anything else (missing, a bare var) guarantees nothing.
 */
function atLeastPx(value: string | undefined): number {
  if (!value) return 0;
  const px = value.match(/^(-?[\d.]+)px$/);
  if (px) return Number(px[1]);
  const max = value.match(/^max\((.*)\)$/);
  if (max) return Math.max(...splitTopLevel(max[1]!).map(atLeastPx));
  return 0;
}

const inputs = [
  '.st-search-input',
  '.st-find-input',
  '.st-floating-input',
  '.st-floating-select',
  '.st-popover-input',
  '.st-popover-select',
  '.st-page-size-select',
  '.st-cell-editor-input',
  '.st-cell-editor-select',
  '.st-cell-editor-textarea',
];

describe('touch screens: no iOS zoom on focus (U2)', () => {
  it.each(inputs)('%s uses at least 16px text', (selector) => {
    expect(atLeastPx(touch(selector).get('font-size'))).toBeGreaterThanOrEqual(16);
  });

  it('the compact page size select too, over the compact 12px', () => {
    const select = touch('.st-page-size-select', compact('.st-page-size-select'));
    expect(atLeastPx(select.get('font-size'))).toBeGreaterThanOrEqual(16);
  });

  it('the cell editors keep a larger density font', () => {
    expect(touch('.st-cell-editor-input').get('font-size')).toMatch(/var\(--st-font-size\)/);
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
    expect(atLeastPx(touch(selector).get('min-height'))).toBeGreaterThanOrEqual(40);
  });

  it.each(['.st-page-btn', '.st-page-size-select'])('compact %s', (selector) => {
    // min-height wins over the compact `height: 24px`
    const d = touch(selector, compact(selector));
    expect(atLeastPx(d.get('min-height'))).toBeGreaterThanOrEqual(40);
  });

  it.each(['.st-find-btn', '.st-page-btn', '.st-filter-panel-close'])(
    '%s is as wide as it is tall',
    (selector) => {
      expect(atLeastPx(touch(selector).get('min-width'))).toBeGreaterThanOrEqual(40);
    },
  );

  it('the compact pager buttons too, over the compact min-width: 24px', () => {
    const d = touch('.st-page-btn', compact('.st-page-btn'));
    expect(atLeastPx(d.get('min-width'))).toBeGreaterThanOrEqual(40);
  });

  it('the floating filter row grows to fit its 40px inputs', () => {
    const cell = atLeastPx(touch('.st-floating-cell').get('min-height'));
    expect(cell).toBeGreaterThanOrEqual(48);
    expect(atLeastPx(touch('.st-floating-root').get('min-height'))).toBeGreaterThanOrEqual(cell);
  });

  it('the find buttons read as buttons: a visible border and fill', () => {
    const d = touch('.st-find-btn');
    expect(d.get('border') ?? 'none').not.toMatch(/^(none|0)/);
    expect(d.get('background-color') ?? 'transparent').not.toBe('transparent');
  });
});

describe('touch screens: small icons get 24px or larger hit areas (C114)', () => {
  it('header filter and menu buttons are at least 28px with room between them', () => {
    const d = touch('.st-header-icon-btn');
    expect(atLeastPx(d.get('min-width'))).toBeGreaterThanOrEqual(28);
    expect(atLeastPx(d.get('min-height'))).toBeGreaterThanOrEqual(28);
    expect(atLeastPx(touch('.st-header-actions').get('gap'))).toBeGreaterThanOrEqual(2);
  });

  it.each(['.st-checkbox::after', '.st-fill-handle::before'])(
    '%s is an invisible hit area of at least 24x24',
    (pseudo) => {
      const d = touch(pseudo);
      expect(d.get('content')).toBe('""');
      expect(d.get('position')).toBe('absolute');
      expect(atLeastPx(d.get('width'))).toBeGreaterThanOrEqual(24);
      expect(atLeastPx(d.get('height'))).toBeGreaterThanOrEqual(24);
    },
  );

  it('the fill handle hit area grows inward, since the cell clips its overflow', () => {
    const d = touch('.st-fill-handle::before');
    expect(d.get('inset')).toBe('auto -1px -1px auto');
    expect(d.has('transform')).toBe(false);
  });

  it('the checkbox is the containing block of its hit area', () => {
    // The fill handle is already absolutely positioned; the checkbox needs to be positioned
    expect(touch('.st-checkbox').get('position')).toBe('relative');
  });

  it('the aggregation button of a pivot value chip is at least 24px tall', () => {
    expect(atLeastPx(touch('.st-group-chip-agg').get('min-height'))).toBeGreaterThanOrEqual(24);
    // and fits inside the chip
    expect(atLeastPx(touch('.st-group-chip-agg').get('min-height'))).toBeLessThan(
      atLeastPx(touch('.st-group-chip').get('height')),
    );
  });

  it('the column resize handle is at least 24px wide, centred on the column edge', () => {
    const d = touch('.st-resize-handle');
    const width = atLeastPx(d.get('width'));
    expect(width).toBeGreaterThanOrEqual(24);
    expect(atLeastPx(d.get('right'))).toBe(-width / 2);
    // The 2px line it draws stays on the edge
    const line = touch('.st-resize-handle::after');
    expect(atLeastPx(line.get('left')) + atLeastPx(line.get('width')) / 2).toBe(width / 2);
  });

  it('header filter and menu buttons sit above the wider resize handle', () => {
    const handle = Number(touch('.st-resize-handle').get('z-index'));
    const button = touch('.st-header-icon-btn');
    expect(button.get('position')).toBe('relative');
    expect(Number(button.get('z-index'))).toBeGreaterThan(handle);
  });
});

describe('the cascade model these tests rely on', () => {
  it('ranks by specificity, then source order', () => {
    expect(specificity(compact('.st-page-btn'))).toEqual([0, 3, 0]);
    expect(specificity('.st-checkbox::after')).toEqual([0, 1, 1]);
    // Without a coarse pointer the compact rule wins over the plain one
    const desktop = rules.filter((r) => r.ancestors.every((a) => a.startsWith('@layer')));
    const last = desktop.findLast((r) => r.selectors.includes(compact('.st-page-btn')));
    expect(declarations(last?.body ?? '').get('min-width')).toBe('24px');
  });
});
