import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * Header cell layout (C139, U5, U24, U32). jsdom does not lay out, so these tests read
 * st-grid.css and resolve the cascade for the header's parts by hand:
 * - the label only takes the width of its text, so the sort indicator follows it in every
 *   alignment (before the text in right-aligned headers);
 * - whenever the filter and menu buttons show (hover, focus, an active filter, always on touch
 *   screens) they sit in the header's flex row instead of over the label, so the label
 *   ellipsizes before the icons and the indicator stays visible;
 * - the ▲/▼ glyph is at least 12px.
 * Measuring the result in a real browser is done separately.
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

type Device = 'mouse' | 'touch';

/** Whether a rule's at-rules hold on a mouse (fine pointer, hover) or touch screen. */
function holdsOn(device: Device, r: Rule): boolean {
  return r.ancestors.every((a) => {
    if (a.startsWith('@layer')) return true;
    if (/^@media \((pointer: coarse|hover: none)\)$/.test(a)) return device === 'touch';
    if (/^@media \((pointer: fine|hover: hover)\)$/.test(a)) return device === 'mouse';
    return false;
  });
}

function layerRank(r: Rule): number {
  const layer = r.ancestors.find((a) => a.startsWith('@layer'));
  if (!layer) return 2;
  return layer.includes('stramien.theme') ? 1 : 0;
}

/** Specificity as [ids, classes, types]; `:has(x)` and `:not(x)` count as `x`. */
function specificity(selector: string): [number, number, number] {
  const s = selector.replace(/:(has|not|is)\(([^)]*)\)/g, ' $2 ').replace(/\[[^\]]*\]/g, ' .attr ');
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length + (s.match(/(^|[^:]):(?!:)[\w-]+/g) ?? []).length;
  const types =
    (s.match(/::[\w-]+/g) ?? []).length + (s.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return [ids, classes, types];
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/**
 * What the cascade gives an element on the device, per property. `selectors` are the selectors
 * that match the element, as written in st-grid.css.
 */
function computed(device: Device, ...selectors: string[]): Map<string, string> {
  type Rank = [number, number, number, number, number, number];
  const won = new Map<string, { rank: Rank; value: string }>();
  rules.forEach((r, order) => {
    if (!holdsOn(device, r)) return;
    const matched = r.selectors.filter((sel) => selectors.includes(sel));
    if (matched.length === 0) return;
    const spec = matched
      .map(specificity)
      .sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0];
    for (const [prop, rawValue] of declarations(r.body)) {
      const important = /!important$/.test(rawValue);
      const value = rawValue.replace(/\s*!important$/, '');
      const layer = important ? 2 - layerRank(r) : layerRank(r);
      const rank: Rank = [important ? 1 : 0, layer, ...spec!, order];
      const prev = won.get(prop);
      if (!prev || compare(rank, prev.rank) >= 0) won.set(prop, { rank, value });
    }
  });
  return new Map([...won].map(([prop, { value }]) => [prop, value]));
}

/** Lays the actions out in the header's flex row: not absolute, not shifted, not shrinking. */
function expectInFlow(actions: Map<string, string>): void {
  expect(actions.get('position')).toBe('static');
  // `top`/`right` go inert once static, `transform` does not
  expect(actions.get('transform') ?? 'none').toBe('none');
  expect(actions.get('flex')).toBe('none');
  // No gradient over the label's end any more
  expect(actions.get('background') ?? 'none').toBe('none');
  expect(actions.get('opacity')).toBe('1');
  expect(actions.get('pointer-events')).toBe('auto');
}

describe('header: the sort indicator follows the label (U24, U32)', () => {
  it('the label is only as wide as its text and still shrinks to an ellipsis', () => {
    const label = computed('mouse', '.st-header-label');
    expect(label.get('flex')).toBe('0 1 auto');
    expect(label.get('min-inline-size')).toBe('0');
    expect(label.get('text-overflow')).toBe('ellipsis');
  });

  it('a non-sortable label still fills the header, so its alignment applies', () => {
    expect(computed('mouse', '.st-header-label', '.st-header-static').get('width')).toBe('100%');
  });

  it('right-aligned headers put the indicator and multi-sort badge before the text', () => {
    for (const part of ['.st-sort-indicator', '.st-sort-order']) {
      expect(computed('mouse', part, `.st-header-align-right ${part}`).get('order')).toBe('-1');
    }
    // Other alignments keep the DOM order: label, indicator, badge
    expect(computed('mouse', '.st-sort-indicator').get('order') ?? '0').toBe('0');
  });

  it.each(['ascending', 'descending'])('the %s glyph is at least 12px', (dir) => {
    const glyph = computed(
      'mouse',
      '.st-sort-indicator::before',
      `.st-header-cell[aria-sort="${dir}"] .st-sort-indicator::before`,
    );
    const px = Number(glyph.get('font-size')?.match(/^([\d.]+)px$/)?.[1] ?? 0);
    expect(px).toBeGreaterThanOrEqual(12);
  });
});

describe('header: filter and menu buttons take their own room when shown (C139, U5)', () => {
  it('hidden on a mouse device, they stay out of the flow', () => {
    const actions = computed('mouse', '.st-header-actions');
    expect(actions.get('position')).toBe('absolute');
    expect(actions.get('opacity')).toBe('0');
  });

  it('on hover', () => {
    expectInFlow(
      computed('mouse', '.st-header-actions', '.st-header-cell:hover .st-header-actions'),
    );
  });

  it('while the header has focus', () => {
    expectInFlow(
      computed('mouse', '.st-header-actions', '.st-header-cell:focus-within .st-header-actions'),
    );
  });

  it('while the column is filtered', () => {
    expectInFlow(computed('mouse', '.st-header-actions', '.st-header-actions:has(.st-active)'));
  });

  it('while one of them has its popover open (focus and pointer in the popover)', () => {
    expectInFlow(
      computed('mouse', '.st-header-actions', '.st-header-actions:has([aria-expanded="true"])'),
    );
  });

  it('always on touch screens', () => {
    expectInFlow(computed('touch', '.st-header-actions'));
  });

  it('in flow they keep a gap to the cell edge, clear of the resize handle', () => {
    const actions = computed('touch', '.st-header-actions');
    expect(actions.get('margin-inline-end')).toMatch(/^[1-9]\d*px$/);
  });

  it('a narrow header on a touch screen folds the filter button into the column menu', () => {
    const fold =
      '.st-header-narrow > .st-header-actions:has(> .st-menu-btn) > .st-filter-btn:not([aria-expanded="true"])';
    expect(computed('touch', '.st-header-icon-btn', fold).get('display')).toBe('none');
    // Not with a mouse, where the buttons only show on hover
    expect(computed('mouse', '.st-header-icon-btn', fold).get('display')).toBe('inline-flex');
  });

  it('the label side yields its width to them', () => {
    const content = computed('mouse', '.st-header-content');
    expect(content.get('flex')).toBe('1 1 auto');
    expect(content.get('min-inline-size')).toBe('0');
  });
});
