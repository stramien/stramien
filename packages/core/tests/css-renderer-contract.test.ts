import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * The renderer emits these classes and roles; st-grid.css styles them (css-13). jsdom does not
 * lay out or paint, so these tests read the stylesheet itself, and the renderer sources to keep
 * the class names in step. How they look (light, dark, forced colors) is checked in a browser.
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = bundleCss(resolve(here, '../src/styles/st-grid.css'));
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
/** Every .ts file under `dir` (recursively, sorted); none when `dir` does not exist. */
function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = resolve(dir, name);
      return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith('.ts') ? [path] : [];
    });
}
const rendererSource = [
  ...sourceFiles(resolve(here, '../src/renderer')),
  ...sourceFiles(resolve(here, '../src/features')),
]
  .map((file) => readFileSync(file, 'utf8'))
  .join('\n');

interface Rule {
  prelude: string;
  /** Top-level selectors (commas inside `:is()`/`:has()` do not split). */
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
      rules.push({
        prelude,
        selectors: splitTopLevel(prelude),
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

/** Declarations in order; a property declared twice (a fallback) keeps the last value. */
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
const isPrint = (r: Rule) => r.ancestors.some((a) => /^@media print\b/.test(a));
/** Attribute quotes and spacing vary; compare selectors in one form. */
const norm = (s: string) => s.replace(/'/g, '"').replace(/\s+/g, ' ').trim();

/** Merged declarations of the rules that list `selector`, later rules winning. */
function decls(selector: string, pick: (r: Rule) => boolean = isPlain): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!pick(r) || !r.selectors.some((s) => norm(s) === norm(selector))) continue;
    for (const [k, v] of declarations(r.body)) out.set(k, v);
  }
  if (out.size === 0) throw new Error(`no rule for ${selector}`);
  return out;
}

/** Rules with a selector that names `cls` (not a longer class such as `cls-item`). */
function rulesNaming(cls: string): Rule[] {
  const re = new RegExp(`\\${cls}(?![\\w-])`);
  return rules.filter((r) => r.selectors.some((s) => re.test(s)));
}

describe('renderer class contract (css-13)', () => {
  it.each([
    'st-status-strip',
    'st-range-summary',
    'st-range-summary-item',
    'st-range-summary-label',
    'st-range-summary-value',
    'st-filter-scrim',
    'st-filter-panel-footer',
    'st-filter-panel-show',
    'st-cell-active',
    'st-cell-context-target',
    'st-large-editor-footer',
    'st-large-editor-hint',
    'st-large-editor-counter',
    'st-cell-content',
    'st-menu-item-label',
    'st-menu-item-note',
    'menuitemradio',
  ])('the renderer still emits %s, and st-grid.css styles it', (name) => {
    expect(rendererSource).toContain(name);
    expect(css).toContain(name);
  });
});

describe('active cell and context-menu target (renderer-07)', () => {
  it('marks the active cell with a thin inset accent ring that forced colors still paints', () => {
    // Not on an editing cell, whose editor has its own (danger when invalid) border
    expect(() => decls('.st-cell.st-cell-active')).toThrow();
    const d = decls('.st-cell.st-cell-active:where(:not(.st-cell-editing))');
    expect(d.get('outline')).toMatch(
      /^var\(--st-active-cell-ring, 1px solid var\(--st-accent\)\)$/,
    );
    expect(d.get('outline-offset')).toBe('-1px');
    // A box-shadow would collide with the find-active ring and vanish in forced colors
    expect(d.has('box-shadow')).toBe(false);
  });

  it('keeps the thicker keyboard ring on the active cell under :focus-visible', () => {
    const d = decls('.st-cell.st-cell-active:focus-visible');
    expect(d.get('outline')).toBe('var(--st-focus-ring)');
    expect(d.get('outline-offset')).toBe('-2px');
  });

  it('shows the anchor of a range on the plain background', () => {
    expect(decls('.st-cell.st-cell-range.st-cell-active').get('background-color')).toBe(
      'var(--st-bg)',
    );
  });

  it('outlines and tints the cell a context menu was opened on', () => {
    const d = decls('.st-cell.st-cell-context-target');
    expect(d.get('outline')).toBe('var(--st-focus-ring)');
    expect(d.get('outline-offset')).toBe('-2px');
    expect(d.get('background-color')).toContain('var(--st-accent-subtle)');
  });

  it('leaves the active and context-target marks out of print', () => {
    for (const sel of [
      '.st-grid .st-cell.st-cell-active',
      '.st-grid .st-cell.st-cell-context-target',
    ]) {
      expect(decls(sel, isPrint).get('outline'), sel).toBe('none');
    }
  });
});

describe('menus (renderer-09)', () => {
  const checkedRule = (role: string) =>
    rules.find(
      (r) =>
        isPlain(r) &&
        r.selectors.some((s) => {
          const n = norm(s);
          return (
            n.includes(`[role="${role}"]`) &&
            n.includes('[aria-checked="true"]') &&
            /::(after|before)$/.test(n)
          );
        }),
    );

  it.each(['menuitemradio', 'menuitemcheckbox'])(
    'draws a check glyph on a checked %s, as text that forced colors keeps and readers skip',
    (role) => {
      const r = checkedRule(role);
      expect(r, role).toBeDefined();
      const body = r?.body ?? '';
      // A text glyph, not a background or mask (painted away in forced colors, no data URLs)
      expect(body).toMatch(/content:\s*"\\2713"\s*\/\s*""/);
      expect(declarations(body).has('background')).toBe(false);
      expect(declarations(body).has('mask')).toBe(false);
    },
  );

  it('stacks the note under the label as secondary text, without dimming it further', () => {
    // Only items with a note wrap: a context-menu shortcut stays on the label's line
    expect(decls('.st-menu-item').has('flex-wrap')).toBe(false);
    expect(decls('.st-menu-item:has(> .st-menu-item-note)').get('flex-wrap')).toBe('wrap');
    const note = decls('.st-menu-item-note');
    expect(note.get('flex-basis')).toBe('100%');
    expect(note.get('color')).toBe('var(--st-text-secondary)');
    expect(note.get('font-size')).toContain('var(--st-ui-font-size)');
    expect(note.has('opacity')).toBe(false);
  });

  it('keeps the note of a disabled item at full strength and dims only the label and glyph', () => {
    expect(decls('.st-menu-item:disabled:has(> .st-menu-item-note)').get('opacity')).toBe('1');
    const dim = decls('.st-menu-item:disabled:has(> .st-menu-item-note) > .st-menu-item-label');
    expect(dim.get('opacity')).toBe('0.6');
    expect(decls('.st-menu-item:disabled').get('opacity')).toBe('0.6');
  });

  it('gives a focused menu list (tabIndex -1) the shared focus ring', () => {
    expect(decls('.st-menu-list:focus-visible').get('outline')).toBe('var(--st-focus-ring)');
  });
});

describe('large text editor footer (renderer-16)', () => {
  it('lays the hint and the counter out on one row in secondary text', () => {
    const footer = decls('.st-large-editor-footer');
    expect(footer.get('display')).toBe('flex');
    expect(footer.get('color')).toBe('var(--st-text-secondary)');
    expect(footer.get('font-size')).toContain('var(--st-ui-font-size)');
    expect(decls('.st-large-editor-hint').get('min-inline-size')).toBe('0');
    const counter = decls('.st-large-editor-counter');
    expect(counter.get('margin-inline-start')).toBe('auto');
    expect(counter.get('font-variant-numeric')).toBe('tabular-nums');
    expect(counter.get('white-space')).toBe('nowrap');
  });

  it('keeps the edited cell text on one clipped line, like .st-cell-value', () => {
    // The editing cell has overflow: visible (for inline inputs), so unstyled text that wraps
    // spills over the rows above and below the cell while the panel is open
    const shown = decls('.st-cell-editing > .st-cell-content');
    expect(shown.get('display')).toBe('block');
    expect(shown.get('min-inline-size')).toBe('0');
    expect(shown.get('white-space')).toBe('nowrap');
    expect(shown.get('overflow')).toBe('hidden');
    expect(shown.get('text-overflow')).toBe('ellipsis');
    // A wrapText column wraps it like the value, still clipped to the cell
    const wrapped = decls('.st-cell.st-cell-wrap.st-cell-editing > .st-cell-content');
    expect(wrapped.get('white-space')).toBe('pre-line');
    expect(wrapped.get('max-block-size')).toBe('100%');
    expect(wrapped.has('overflow')).toBe(false);
  });
});

describe('filter drawer scrim and footer (renderer-19)', () => {
  it('covers the grid with a tinted scrim below the drawer and above the sticky parts', () => {
    const scrim = decls('.st-filter-scrim');
    expect(scrim.get('position')).toBe('absolute');
    expect(scrim.get('inset')).toBe('0');
    expect(scrim.get('background-color')).toMatch(/^var\(--st-scrim-color, /);
    const drawerZ = Number(decls('.st-filter-panel.st-filter-panel-drawer').get('z-index'));
    const scrimZ = Number(scrim.get('z-index'));
    expect(drawerZ).toBe(20);
    expect(scrimZ).toBeLessThan(drawerZ);
    // The sticky header and the load-more error sit at 7
    expect(scrimZ).toBeGreaterThan(7);
  });

  it('fixes the drawer and scrim to the viewport in a page-scrolling grid', () => {
    // The grid is as tall as all its rows there (the browser test checks the geometry)
    const drawer = decls('.st-grid[data-st-page-scroll] > .st-filter-panel.st-filter-panel-drawer');
    expect(drawer.get('position')).toBe('fixed');
    expect(drawer.get('inset-block')).toBe('var(--st-sticky-top, 0px) 0');
    const scrim = decls('.st-grid[data-st-page-scroll] > .st-filter-scrim');
    expect(scrim.get('position')).toBe('fixed');
    expect(scrim.get('inset')).toBe('var(--st-sticky-top, 0px) 0 0');
  });

  it('keeps the footer at the bottom of the drawer on an opaque surface', () => {
    const footer = decls('.st-filter-panel-footer');
    expect(footer.get('position')).toBe('sticky');
    expect(footer.get('inset-block-end')).toBe('0');
    expect(footer.get('flex')).toBe('0 0 auto');
    expect(footer.get('background-color')).toBe('var(--st-surface)');
    expect(decls('.st-filter-panel-footer[hidden]').get('display')).toBe('none');
  });

  it('makes Show rows the primary action', () => {
    const show = decls('.st-filter-panel-show');
    expect(show.get('background-color')).toBe('var(--st-accent)');
    expect(show.get('color')).toBe('var(--st-on-accent)');
  });
});

describe('status strip replaces the floating range-summary pill (renderer-26)', () => {
  it('reserves one summary line, so the body does not jump when the summary appears', () => {
    const strip = decls('.st-status-strip');
    expect(strip.get('flex-shrink')).toBe('0');
    expect(strip.get('min-block-size')).toMatch(/1lh/);
    expect(strip.get('font-size')).toBe(decls('.st-range-summary').get('font-size'));
    expect(strip.get('border-block-start')).toMatch(/^1px solid /);
  });

  it('removes the pill rules from .st-range-summary', () => {
    const offenders: string[] = [];
    for (const r of rulesNaming('.st-range-summary')) {
      for (const [prop, value] of declarations(r.body)) {
        if (
          /^(position|inset(-.*)?|top|right|bottom|left|z-index|box-shadow|pointer-events)$/.test(
            prop,
          ) ||
          (prop === 'border-radius' && value === '999px')
        ) {
          offenders.push(`${r.prelude} { ${prop}: ${value} }`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the summary item, label and value rules', () => {
    expect(decls('.st-range-summary-item').get('white-space')).toBe('nowrap');
    expect(decls('.st-range-summary-label').get('color')).toBe('var(--st-text-secondary)');
    expect(decls('.st-range-summary-value').get('font-weight')).toBe('600');
  });

  it('lets [hidden] hide the strip and the summary', () => {
    // The structural rule: !important in the base layer beats any unlayered app display rule
    expect(decls('.st-grid [hidden]').get('display')).toBe('none !important');
    for (const cls of ['.st-status-strip', '.st-range-summary']) {
      expect(decls(`${cls}[hidden]`).get('display'), cls).toBe('none');
      for (const r of rulesNaming(cls)) {
        const display = declarations(r.body).get('display');
        if (display === undefined || display === 'none') continue;
        expect(display, r.prelude).not.toContain('!important');
        // One class: the [hidden] rule (a class and an attribute) outranks it
        for (const s of r.selectors) {
          const parts = s.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? [];
          expect(parts.length, s).toBe(1);
        }
      }
    }
  });

  it('leaves the strip and the scrim out of print', () => {
    for (const cls of ['.st-status-strip', '.st-filter-scrim']) {
      expect(decls(`.st-grid ${cls}`, isPrint).get('display'), cls).toBe('none');
    }
  });
});
