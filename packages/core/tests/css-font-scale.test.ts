import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * jsdom does not compute custom properties or lay out text, so these tests read st-grid.css
 * itself (C119). Badges, bar values, action buttons and the other in-cell renderers used to be
 * pinned at 11-14px, and the toolbar, popovers, menus, filter panel and pager at 12-13px, so a
 * density preset or a theme setting --st-font-size only scaled the plain cell text. In-cell
 * renderers now size in em (relative to the cell) and the chrome sizes from --st-ui-font-size,
 * which follows --st-font-size and so the density presets. Comparing compact and comfortable
 * screenshots is done in a browser.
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
const isTouch = (r: Rule) => r.ancestors.includes('@media (pointer: coarse)');

/** True when the selector's last compound targets `cls` itself (not a descendant or pseudo-element). */
function targets(selector: string, cls: string): boolean {
  const last = selector.split(/[\s>+~]+/).pop() ?? '';
  if (last.includes('::')) return false;
  return new RegExp(`${cls.replace('.', '\\.')}(?![\\w-])`).test(last);
}

/** Every font-size declared for `cls` outside the coarse-pointer 16px input rules. */
function fontSizes(cls: string): { selector: string; value: string }[] {
  const out: { selector: string; value: string }[] = [];
  for (const r of rules) {
    if (isTouch(r)) continue;
    const value = declarations(r.body).get('font-size');
    if (value === undefined) continue;
    for (const sel of r.selectors) if (targets(sel, cls)) out.push({ selector: sel, value });
  }
  return out;
}

/** A px size that no token moves: `12px`, but not `calc(var(--st-ui-font-size) - 1px)`. */
const hasPx = (value: string) => /\d(\.\d+)?px/.test(value) && !value.includes('var(--st-');

describe('in-cell renderers scale with the cell text (C119)', () => {
  const inCell = [
    '.st-badge',
    '.st-bar-value',
    '.st-rating-stars',
    '.st-rating-count',
    '.st-bool-text',
    '.st-sparkline-value',
    '.st-action-btn',
    '.st-tree-count',
    '.st-relative-time',
    '.st-card-label',
  ];

  it.each(inCell)('%s has no fixed px font-size, at any density', (cls) => {
    for (const { selector, value } of fontSizes(cls)) {
      expect(hasPx(value), `${selector} { font-size: ${value} }`).toBe(false);
    }
  });

  it.each([
    '.st-badge',
    '.st-bar-value',
    '.st-rating-count',
    '.st-bool-text',
    '.st-sparkline-value',
    '.st-action-btn',
    '.st-tree-count',
  ])('%s sizes in em, so it follows --st-font-size and density', (cls) => {
    const sizes = fontSizes(cls);
    expect(sizes.length).toBeGreaterThan(0);
    for (const { value } of sizes) expect(value).toMatch(/^\d?\.?\d+em$/);
  });

  it('card titles follow --st-font-size', () => {
    for (const cls of ['.st-card-title']) {
      const sizes = fontSizes(cls);
      expect(sizes.length).toBeGreaterThan(0);
      for (const { value } of sizes) expect(value).toContain('var(--st-font-size)');
    }
  });
});

describe('--st-ui-font-size drives the grid chrome (C119)', () => {
  it('is defined on .st-grid in the theme layer and follows --st-font-size', () => {
    const tokenRule = rules.find(
      (r) =>
        r.selectors.includes('.st-grid') &&
        r.ancestors.length === 1 &&
        r.ancestors[0] === '@layer stramien.theme' &&
        declarations(r.body).has('--st-ui-font-size'),
    );
    expect(tokenRule).toBeDefined();
    expect(declarations(tokenRule!.body).get('--st-ui-font-size')).toContain('var(--st-font-size)');
  });

  it('every density preset sets --st-font-size, which --st-ui-font-size follows', () => {
    for (const density of ['compact', 'comfortable']) {
      const preset = rules.find((r) =>
        r.selectors.includes(`.st-grid[data-st-density="${density}"]`),
      );
      expect(preset, density).toBeDefined();
      expect(declarations(preset!.body).has('--st-font-size')).toBe(true);
      // A preset that pinned --st-ui-font-size to px would cut it loose from a themed font size
      const ui = declarations(preset!.body).get('--st-ui-font-size');
      if (ui !== undefined) expect(ui).toContain('var(--st-font-size)');
    }
  });

  const chrome = [
    '.st-group-bar',
    '.st-search-input',
    '.st-find-input',
    '.st-find-count',
    '.st-toolbar-meta',
    '.st-toolbar-btn',
    '.st-clear-filters-btn',
    '.st-floating-input',
    '.st-floating-select',
    '.st-floating-summary',
    '.st-detail-default-label',
    '.st-detail-default-value',
    '.st-cell-editor-error',
    '.st-popover',
    '.st-popover-title',
    '.st-popover-input',
    '.st-popover-select',
    '.st-btn',
    '.st-menu-item',
    '.st-menu-shortcut',
    '.st-load-more-error',
    '.st-filter-panel',
    '.st-filter-panel-title',
    '.st-filter-panel-clear',
    '.st-filter-more',
    '.st-filter-section-title',
    '.st-filter-value-count',
    '.st-filter-custom',
    '.st-card-sortbar',
    '.st-row-drag-ghost',
    '.st-column-drag-ghost',
    '.st-range-summary',
    '.st-column-insights',
    '.st-column-insights-note',
    '.st-set-option',
    '.st-pagination',
    '.st-page-size-select',
    '.st-page-btn',
    '.st-group-bar-label',
  ];

  it.each(chrome)('%s sizes from --st-ui-font-size, at any density', (cls) => {
    const sizes = fontSizes(cls);
    expect(sizes.length, `${cls} has a font-size`).toBeGreaterThan(0);
    for (const { selector, value } of sizes) {
      expect(value, `${selector} { font-size: ${value} }`).toContain('var(--st-ui-font-size)');
    }
  });

  it('select options in the chrome size from --st-ui-font-size', () => {
    const rule = rules.find((r) => r.selectors.includes('.st-popover-select option'));
    expect(declarations(rule!.body).get('font-size')).toContain('var(--st-ui-font-size)');
  });
});

describe('only glyphs keep a fixed px font-size (C119)', () => {
  /** Icon glyphs drawn in fixed-size buttons; their boxes do not scale either. */
  const glyphs = [
    '.st-group-chip-remove',
    '.st-group-bar-add',
    '.st-search-clear',
    '.st-find-btn',
    '.st-sort-indicator',
    '.st-sort-order',
    '.st-floating-summary-clear',
    '.st-filter-panel-close',
    '::picker-icon',
  ];

  it('no other rule outside the coarse-pointer inputs uses a px font-size', () => {
    const offenders: string[] = [];
    for (const r of rules) {
      if (isTouch(r)) continue;
      const value = declarations(r.body).get('font-size');
      if (value === undefined || !hasPx(value)) continue;
      for (const sel of r.selectors) {
        if (!glyphs.some((g) => sel.includes(g))) offenders.push(`${sel} { font-size: ${value} }`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('the default density keeps its sizes (C119)', () => {
  const tokens = (selector: string) =>
    declarations(rules.find((r) => r.selectors.includes(selector))!.body);
  const pxOf = (v: string) => Number.parseFloat(v);

  /** Resolve a font-size against a cell text size `cell`, as the browser would inside a cell. */
  function resolve(value: string, cell: number): number {
    const uiExpr = tokens('.st-grid').get('--st-ui-font-size')!;
    const ui = resolveCalc(uiExpr, { '--st-font-size': cell });
    return resolveCalc(value, { '--st-font-size': cell, '--st-ui-font-size': ui }, cell);
  }

  function resolveCalc(value: string, vars: Record<string, number>, em = Number.NaN): number {
    const em_ = value.match(/^([\d.]+)em$/);
    if (em_) return Number(em_[1]) * em;
    const px_ = value.match(/^([\d.]+)px$/);
    if (px_) return Number(px_[1]);
    const v = value.match(/^var\((--[\w-]+)\)$/);
    if (v) return vars[v[1]!]!;
    const c = value.match(/^calc\(var\((--[\w-]+)\) ([+-]) ([\d.]+)px\)$/);
    if (!c) throw new Error(`cannot resolve ${value}`);
    const base = vars[c[1]!]!;
    return c[2] === '+' ? base + Number(c[3]) : base - Number(c[3]);
  }

  /** The px sizes these rules had before C119, at the default 13.5px cell text. */
  const before: [string, number][] = [
    ['.st-group-bar', 12.5],
    ['.st-search-input', 13],
    ['.st-find-input', 13],
    ['.st-find-count', 12],
    ['.st-toolbar-meta', 12.5],
    ['.st-toolbar-btn', 12.5],
    ['.st-floating-input', 12],
    ['.st-floating-summary', 12],
    ['.st-detail-default-label', 11],
    ['.st-detail-default-value', 13],
    ['.st-cell-editor-error', 11.5],
    ['.st-popover', 13],
    ['.st-popover-title', 12],
    ['.st-popover-input', 12.5],
    ['.st-btn', 12.5],
    ['.st-menu-item', 13],
    ['.st-menu-shortcut', 12],
    ['.st-load-more-error', 12.5],
    ['.st-filter-panel', 13],
    ['.st-filter-panel-title', 13],
    ['.st-filter-panel-clear', 12.5],
    ['.st-filter-section-title', 11.5],
    ['.st-filter-value-count', 12],
    ['.st-filter-custom', 12.5],
    ['.st-card-sortbar', 13],
    [
      '.st-grid.st-card-layout > :where(.st-main) > :where(.st-grid-surface) > .st-body-viewport > :where(:not(.st-detail-row)) .st-cell.st-card-title',
      15,
    ],
    ['.st-card-label', 12],
    [
      '.st-grid.st-card-layout.st-card-gallery > :where(.st-main) > :where(.st-grid-surface) > .st-body-viewport > :where(:not(.st-detail-row)) .st-cell.st-card-title',
      14.5,
    ],
    ['.st-row-drag-ghost', 13],
    ['.st-range-summary', 12],
    ['.st-column-insights', 12],
    ['.st-column-insights-note', 11],
    ['.st-set-option', 12.5],
    ['.st-pagination', 12.5],
    ['.st-page-size-select', 12.5],
    ['.st-page-btn', 13],
    ['.st-grid.st-narrow > :where(.st-group-bar) .st-group-bar-label', 11],
    ['.st-popover-select option', 12.5],
    ['.st-bar-value', 12],
    ['.st-rating-stars', 14],
    ['.st-rating-count', 12],
    ['.st-badge', 12],
    ['.st-bool-text', 12.5],
    ['.st-sparkline-value', 12],
    ['.st-action-btn', 12],
    ['.st-tree-count', 11],
  ];

  const cell = pxOf(tokens('.st-grid').get('--st-font-size')!);

  it('the default cell text is 13.5px', () => {
    expect(cell).toBe(13.5);
  });

  it.each(before)('%s still resolves to %spx', (selector, px) => {
    const rule = rules.find((r) => !isTouch(r) && r.selectors.includes(selector));
    expect(rule, selector).toBeDefined();
    const value = declarations(rule!.body).get('font-size')!;
    expect(Math.abs(resolve(value, cell) - px), `${selector} { font-size: ${value} }`).toBeLessThan(
      0.1,
    );
  });

  it('the chrome text grows from compact to default to comfortable', () => {
    const compact = pxOf(tokens('.st-grid[data-st-density="compact"]').get('--st-font-size')!);
    const comfortable = pxOf(
      tokens('.st-grid[data-st-density="comfortable"]').get('--st-font-size')!,
    );
    const ui = (c: number) => resolve('var(--st-ui-font-size)', c);
    expect(ui(compact)).toBeLessThan(ui(cell));
    expect(ui(cell)).toBeLessThan(ui(comfortable));
    expect(ui(cell)).toBe(13);
  });

  it('a themed 16px cell text grows badges and menus with it', () => {
    expect(resolve(tokens('.st-badge').get('font-size')!, 16)).toBeGreaterThan(14);
    expect(resolve(tokens('.st-menu-item').get('font-size')!, 16)).toBe(15.5);
  });
});
