import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * jsdom cannot paint, so these tests read st-grid.css itself: they resolve each token in the
 * light and the dark theme, composite tints over the row they sit on, and compute the WCAG
 * contrast ratio of every text-on-fill pair the grid ships (C109, C113, C117, U12).
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = bundleCss(resolve(here, '../src/styles/st-grid.css'));
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule {
  selectors: string[];
  body: string;
  /** Preludes of the enclosing at-rules (`@layer`, `@media`, `@supports`, `@keyframes`). */
  ancestors: string[];
}

/** Flattens the stylesheet into its leaf rules, keeping the at-rules around each one. */
function parseRules(source: string): Rule[] {
  const rules: Rule[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      const prelude = source.slice(start, i).trim();
      const close = matchingBrace(source, i);
      const inner = source.slice(i + 1, close);
      if (prelude.startsWith('@') || inner.includes('{')) {
        stack.push(prelude);
        start = i + 1;
        continue;
      }
      rules.push({
        selectors: prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
        body: inner,
        ancestors: [...stack],
      });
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
const isPlain = (r: Rule) => r.ancestors.every((a) => a.startsWith('@layer'));

/** The declarations of `selector` outside @media/@supports, later rules winning. */
function ruleDecls(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!isPlain(r) || !r.selectors.includes(selector)) continue;
    for (const [k, v] of declarations(r.body)) out.set(k, v);
  }
  if (out.size === 0) throw new Error(`no rule for ${selector}`);
  return out;
}

function prop(selector: string, name: string): string {
  const v = ruleDecls(selector).get(name);
  if (v === undefined) throw new Error(`${selector} has no ${name}`);
  return v;
}

/* ---- tokens per theme ---- */

const baseTokens = ruleDecls('.st-grid');
const themeTokens = (mode: 'light' | 'dark') => {
  const map = new Map(baseTokens);
  for (const [k, v] of ruleDecls(`.st-grid[data-st-theme="${mode}"]`)) map.set(k, v);
  return map;
};
const tokens = { light: themeTokens('light'), dark: themeTokens('dark') };
type Mode = keyof typeof tokens;

/* ---- colour maths ---- */

type RGBA = [number, number, number, number];

function splitArgs(s: string): string[] {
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

/** Replaces every var() with its value in `mode`, using the fallback when the token is unset. */
function resolveVars(value: string, mode: Mode, depth = 0): string {
  if (depth > 20) throw new Error(`var() loop in ${value}`);
  const at = value.indexOf('var(');
  if (at < 0) return value;
  let d = 0;
  let end = at + 4;
  for (let i = at + 3; i < value.length; i++) {
    if (value[i] === '(') d++;
    if (value[i] === ')') d--;
    if (d === 0) {
      end = i;
      break;
    }
  }
  const [name = '', ...fallback] = splitArgs(value.slice(at + 4, end));
  const tokenValue = tokens[mode].get(name) ?? (fallback.length ? fallback.join(', ') : undefined);
  if (tokenValue === undefined) throw new Error(`unset token ${name} (${mode})`);
  const replaced =
    value.slice(0, at) + resolveVars(tokenValue, mode, depth + 1) + value.slice(end + 1);
  return resolveVars(replaced, mode, depth + 1);
}

function parseColor(value: string): RGBA {
  const v = value.trim();
  if (v === 'transparent') return [0, 0, 0, 0];
  if (v === 'white') return [255, 255, 255, 1];
  if (v === 'black') return [0, 0, 0, 1];
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (m) {
    const digits = m[1]!;
    const hex = digits.length === 3 ? [...digits].map((c) => c + c).join('') : digits;
    return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(1) as RGBA;
  }
  m = /^rgba?\((.*)\)$/i.exec(v);
  if (m) {
    const [r, g, b, a = '1'] = splitArgs(m[1]!);
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  m = /^color-mix\(in srgb,(.*)\)$/i.exec(v);
  if (m) {
    const [first = '', second = ''] = splitArgs(m[1]!);
    const pa = /^(.*?)\s+([\d.]+)%$/.exec(first);
    const pb = /^(.*?)\s+([\d.]+)%$/.exec(second);
    const colorA = parseColor(pa ? pa[1]! : first);
    const colorB = parseColor(pb ? pb[1]! : second);
    const wa = pa ? Number(pa[2]) / 100 : pb ? 1 - Number(pb[2]) / 100 : 0.5;
    // Premultiplied mix, as color-mix() does with transparent.
    const alpha = colorA[3] * wa + colorB[3] * (1 - wa);
    if (alpha === 0) return [0, 0, 0, 0];
    const ch = (i: number) =>
      (colorA[i]! * colorA[3] * wa + colorB[i]! * colorB[3] * (1 - wa)) / alpha;
    return [ch(0), ch(1), ch(2), alpha];
  }
  throw new Error(`cannot parse colour ${value}`);
}

const color = (value: string, mode: Mode) => parseColor(resolveVars(value, mode));
const token = (name: string, mode: Mode) => color(`var(${name})`, mode);

function over(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3];
  return [0, 1, 2].map((i) => fg[i]! * a + bg[i]! * (1 - a)).concat(1) as RGBA;
}

function luminance([r, g, b]: RGBA): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: RGBA, b: RGBA): number {
  const hi = Math.max(luminance(a), luminance(b));
  const lo = Math.min(luminance(a), luminance(b));
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

const modes: Mode[] = ['light', 'dark'];
const rows = [
  '--st-row-odd',
  '--st-row-even',
  '--st-row-hover',
  '--st-row-selected',
  '--st-row-selected-hover',
];

/** Text of `selector` on its own fill (composited over `under`), optionally darkened by `brightness`. */
function pairOnFill(selector: string, mode: Mode, under: RGBA, brightness = 1) {
  const decls = ruleDecls(selector);
  const fillValue = decls.get('background-color') ?? decls.get('background');
  if (!fillValue) throw new Error(`${selector} has no fill`);
  const fill = over(color(fillValue, mode), under);
  const dimmed = fill.map((c, i) => (i < 3 ? c * brightness : c)) as RGBA;
  const textValue = decls.get('color');
  if (!textValue) throw new Error(`${selector} has no color`);
  return contrast(over(color(textValue, mode), dimmed), dimmed);
}

describe('text on solid fills reaches 4.5:1 (C109, C117)', () => {
  const solid = [
    '.st-btn-primary',
    '.st-action-btn[data-tone="primary"][data-variant="solid"]',
    '.st-action-btn[data-tone="danger"][data-variant="solid"]',
    '.st-action-btn[data-tone="primary"][data-variant="solid"]:hover:not(:disabled)',
    '.st-action-btn[data-tone="danger"][data-variant="solid"]:hover:not(:disabled)',
    '.st-cell-editor-error',
  ];
  for (const mode of modes) {
    for (const selector of solid) {
      it(`${selector} (${mode})`, () => {
        // Hover rules inherit the base rule's text colour when they don't set one.
        expect(pairOnFill(selector, mode, token('--st-bg', mode))).toBeGreaterThanOrEqual(4.5);
      });
    }

    it(`.st-btn-primary:hover with filter: brightness(0.95) (${mode})`, () => {
      expect(prop('.st-btn-primary:hover', 'filter')).toBe('brightness(0.95)');
      expect(
        pairOnFill('.st-btn-primary', mode, token('--st-bg', mode), 0.95),
      ).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('takes the on-colour from tokens, not a literal white', () => {
    expect(prop('.st-btn-primary', 'color')).toBe('var(--st-on-accent)');
    expect(prop('.st-action-btn[data-tone="primary"][data-variant="solid"]', 'color')).toBe(
      'var(--st-on-accent)',
    );
    expect(prop('.st-action-btn[data-tone="danger"][data-variant="solid"]', 'color')).toBe(
      'var(--st-on-danger)',
    );
    expect(prop('.st-cell-editor-error', 'background-color')).toBe('var(--st-danger)');
    expect(prop('.st-cell-editor-error', 'color')).toBe('var(--st-on-danger)');
  });
});

describe('semantic badges reach 4.5:1 on every row state (C113)', () => {
  const tones = ['success', 'info', 'warning', 'danger', 'purple'];
  for (const mode of modes) {
    for (const tone of tones) {
      it(`${tone} badge (${mode})`, () => {
        const selector = `.st-badge[data-tone="${tone}"]`;
        const ratios = Object.fromEntries(
          rows.map((row) => [row, pairOnFill(selector, mode, token(row, mode))]),
        );
        for (const [row, ratio] of Object.entries(ratios)) {
          expect({ row, ratio: ratio >= 4.5 ? 'ok' : ratio }).toEqual({ row, ratio: 'ok' });
        }
      });
    }
  }
});

describe('find highlights (C117)', () => {
  for (const mode of modes) {
    it(`active and passive matches reach 4.5:1 (${mode})`, () => {
      expect(
        pairOnFill('::highlight(st-find-active)', mode, token('--st-bg', mode)),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        pairOnFill('::highlight(st-find)', mode, token('--st-bg', mode)),
      ).toBeGreaterThanOrEqual(4.5);
    });

    it(`the active-match ring reaches 3:1 against every row state (${mode})`, () => {
      const shadow = prop('.st-cell.st-find-active', 'box-shadow');
      const ring = /^inset 0 0 0 2px (.+)$/.exec(shadow);
      expect(ring).not.toBeNull();
      // The ring follows --st-find-active, so a theme that sets it recolours both
      expect(ring?.[1]).toContain('var(--st-find-active, #ea580c)');
      const ringColor = color(ring?.[1] ?? '', mode);
      for (const row of rows) {
        const ratio = contrast(ringColor, token(row, mode));
        expect({ row, ratio: ratio >= 3 ? 'ok' : ratio }).toEqual({ row, ratio: 'ok' });
      }
    });
  }
});

describe('accent text on the accent tint (C113)', () => {
  // The multi-sort bubble, the floating filter summary chip and pressed or expanded toolbar
  // buttons: accent text on --st-accent-subtle, over the surfaces those controls sit on.
  const pills = [
    '.st-sort-order',
    '.st-floating-summary',
    '.st-plugin-toolbar-btn[aria-pressed="true"]',
    '.st-layout-toggle .st-layout-btn[aria-pressed="true"]',
    '.st-filter-panel-btn[aria-expanded="true"]',
  ];
  const surfaces = ['--st-bg', '--st-surface', '--st-surface-elevated', '--st-row-hover'];

  it('takes the text from --st-accent-text, derived from --st-accent', () => {
    for (const selector of pills) {
      expect({ selector, text: prop(selector, 'color') }).toEqual({
        selector,
        text: 'var(--st-accent-text)',
      });
      expect(prop(selector, 'background-color')).toBe('var(--st-accent-subtle)');
    }
    expect(baseTokens.get('--st-accent-text')).toContain('var(--st-accent)');
  });

  for (const mode of modes) {
    for (const selector of pills) {
      it(`${selector} reaches 4.5:1 (${mode})`, () => {
        for (const surface of surfaces) {
          const ratio = pairOnFill(selector, mode, token(surface, mode));
          expect({ surface, ratio: ratio >= 4.5 ? 'ok' : ratio }).toEqual({
            surface,
            ratio: 'ok',
          });
        }
      });
    }
  }
});

describe('secondary text on every row state (C113)', () => {
  for (const mode of modes) {
    it(`--st-text-secondary reaches 4.5:1 (${mode})`, () => {
      for (const row of rows) {
        const ratio = contrast(token('--st-text-secondary', mode), token(row, mode));
        expect({ row, ratio: ratio >= 4.5 ? 'ok' : ratio }).toEqual({ row, ratio: 'ok' });
      }
    });
  }
});

describe('tokenised state colours (C117)', () => {
  it('flash keyframes follow --st-success and --st-danger', () => {
    const keyframe = (name: string) => {
      const at = css.indexOf(`@keyframes ${name}`);
      expect(at).toBeGreaterThan(-1);
      return css.slice(at, matchingBrace(css, css.indexOf('{', at)));
    };
    expect(keyframe('st-flash-up')).toContain('var(--st-success)');
    expect(keyframe('st-flash-down')).toContain('var(--st-danger)');
  });

  for (const mode of modes) {
    it(`rating stars use --st-rating-color at 3:1 or more (${mode})`, () => {
      expect(prop('.st-rating-stars::after', 'color')).toBe('var(--st-rating-color)');
      for (const row of rows) {
        expect(contrast(token('--st-rating-color', mode), token(row, mode))).toBeGreaterThanOrEqual(
          3,
        );
      }
    });
  }
});

describe('raised controls in dark mode (U12)', () => {
  const controls = [
    '.st-toolbar-btn',
    '.st-clear-filters-btn',
    '.st-group-chip',
    '.st-page-btn',
    '.st-btn',
  ];

  it('buttons and chips fill with --st-control-bg; inputs stay on --st-bg', () => {
    for (const selector of controls) {
      expect({ selector, fill: prop(selector, 'background-color') }).toEqual({
        selector,
        fill: 'var(--st-control-bg)',
      });
    }
    for (const selector of ['.st-find-input', '.st-search-input']) {
      expect(prop(selector, 'background-color')).toBe('var(--st-bg)');
    }
  });

  it('derives --st-control-bg from the resolved elevated surface, so themes follow it', () => {
    expect(baseTokens.get('--st-control-bg')).toBe('var(--st-surface-elevated)');
  });

  for (const mode of modes) {
    it(`controls sit above the toolbar surface, not below it (${mode})`, () => {
      const control = token('--st-control-bg', mode);
      const surface = token('--st-surface', mode);
      if (mode === 'dark') expect(luminance(control)).toBeGreaterThan(luminance(surface));
      else expect(luminance(control)).toBeGreaterThanOrEqual(luminance(surface));
      expect(pairOnFill('.st-toolbar-btn', mode, surface)).toBeGreaterThanOrEqual(4.5);
    });

    it(`the dashed add-group button border reaches 3:1 on the group bar (${mode})`, () => {
      const border = prop('.st-group-bar-add', 'border');
      const value = border.replace(/^1px dashed /, '');
      const surface = token('--st-surface', mode);
      expect(contrast(over(color(value, mode), surface), surface)).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('every light/dark pair resolves in each theme block', () => {
  // Pairs whose resolved token has a different name.
  const aliases: Record<string, string> = {
    '--st-border': '--st-border-color',
    '--st-shadow': '--st-shadow-color',
  };
  const pairs = [...baseTokens.keys()]
    .filter((k) => k.endsWith('-light') && baseTokens.has(k.replace(/-light$/, '-dark')))
    .map((k) => k.replace(/-light$/, ''))
    .map((k) => aliases[k] ?? k);

  const blockFor = (match: (r: Rule) => boolean) =>
    rules
      .filter(match)
      .map((r) => r.body)
      .join(';');
  const blocks = {
    base: blockFor((r) => isPlain(r) && r.selectors.includes('.st-grid')),
    fallback: blockFor((r) => r.ancestors.some((a) => /@supports\s+not/.test(a))),
    lightDark: blockFor(
      (r) =>
        r.ancestors.some((a) => /@supports\s*\(\s*color/.test(a)) &&
        r.selectors.includes('.st-grid'),
    ),
    light: blockFor((r) => r.selectors.includes('.st-grid[data-st-theme="light"]')),
    dark: blockFor((r) => r.selectors.includes('.st-grid[data-st-theme="dark"]')),
  };

  it('includes the new on-colour and rating tokens', () => {
    expect(pairs).toEqual(
      expect.arrayContaining(['--st-on-accent', '--st-on-danger', '--st-rating-color']),
    );
  });

  for (const [name, body] of Object.entries(blocks)) {
    it(`${name} block sets every resolved token`, () => {
      const decls = declarations(body);
      const missing = pairs.filter((p) => !decls.has(p));
      expect(missing).toEqual([]);
    });
  }
});
