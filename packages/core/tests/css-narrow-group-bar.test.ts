import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * jsdom does not lay out, so these tests read st-grid.css itself (C146). On a narrow grid
 * (.st-narrow, 600px or less) the group/pivot bar used to wrap every zone onto its own line,
 * about 190px of chrome on a phone before the first column header. It is now one row that
 * scrolls sideways. Measuring the bar at 390px in a browser is done separately.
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

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

/**
 * What the cascade gives an element of class `cls`, per property (all rules here are in the
 * base layer, so specificity then source order decide). `narrow` adds the `.st-grid.st-narrow`
 * ancestor; `touch` turns on `@media (pointer: coarse)` blocks.
 */
function computed(cls: string, { narrow = true, touch = false } = {}): Map<string, string> {
  const matching = [cls];
  // The bar is a child of the grid; its parts sit in the bar
  if (narrow)
    matching.push(
      `.st-grid.st-narrow > ${cls}`,
      `.st-grid.st-narrow > :where(.st-group-bar) ${cls}`,
    );
  const won = new Map<string, { rank: number[]; value: string }>();
  rules.forEach((r, order) => {
    const applies = r.ancestors.every(
      (a) => a.startsWith('@layer') || (touch && a === '@media (pointer: coarse)'),
    );
    if (!applies) return;
    const matched = r.selectors.filter((sel) => matching.includes(sel));
    if (matched.length === 0) return;
    const spec = matched.map(specificity).sort((a, b) => compare(b, a))[0]!;
    for (const [prop, value] of declarations(r.body)) {
      const rank = [...spec, order];
      const prev = won.get(prop);
      if (!prev || compare(rank, prev.rank) >= 0) won.set(prop, { rank, value });
    }
  });
  return new Map([...won].map(([prop, { value }]) => [prop, value]));
}

const px = (value: string | undefined): number => {
  const m = value?.match(/^(-?[\d.]+)px$/);
  return m ? Number(m[1]) : Number.NaN;
};

/** Top padding from `padding`/`padding-block` shorthands. */
function paddingBlock(d: Map<string, string>): number {
  const value = d.get('padding-block') ?? d.get('padding') ?? '0px';
  return px(value.split(' ')[0]);
}

describe('narrow grids: the group/pivot bar is one scrolling row (C146)', () => {
  it('the bar does not wrap and scrolls sideways', () => {
    const bar = computed('.st-group-bar');
    expect(bar.get('flex-wrap')).toBe('nowrap');
    expect(bar.get('overflow-x')).toBe('auto');
    expect(bar.get('scroll-snap-type')).toMatch(/^x\b/);
  });

  it('the zones keep their content on one line and their full width', () => {
    const zone = computed('.st-group-bar-zone');
    expect(zone.get('flex-wrap')).toBe('nowrap');
    expect(zone.get('flex-shrink')).toBe('0');
  });

  it.each(['.st-group-bar-label', '.st-group-bar-empty', '.st-group-chip', '.st-group-bar-switch'])(
    '%s does not break its text',
    (cls) => {
      expect(computed(cls).get('white-space')).toBe('nowrap');
    },
  );

  it.each(['.st-group-bar-switch', '.st-group-bar-zone', '.st-group-chip'])(
    '%s is a snap point',
    (cls) => {
      expect(computed(cls).get('scroll-snap-align')).toBeTruthy();
    },
  );

  it('the chips and buttons do not shrink', () => {
    for (const cls of ['.st-group-chip', '.st-group-bar-switch']) {
      expect(computed(cls).get('flex-shrink')).toBe('0');
    }
    // Already flex-shrink: 0 everywhere
    expect(computed('.st-group-bar-add').get('flex-shrink')).toBe('0');
  });

  it('on a touch screen the bar is at most 48px tall', () => {
    const bar = computed('.st-group-bar', { touch: true });
    const tallest = Math.max(
      ...['.st-group-chip', '.st-group-bar-add', '.st-group-bar-switch'].map((cls) =>
        px(computed(cls, { touch: true }).get('height')),
      ),
    );
    const border = px(bar.get('border-bottom')?.split(' ')[0]);
    const height = tallest + 2 * paddingBlock(bar) + border;
    expect(height).toBeLessThanOrEqual(48);
  });

  it('a focus ring fits inside the scroll box, which clips overflow', () => {
    // outline 2px + offset 1px on the chip buttons
    expect(paddingBlock(computed('.st-group-bar'))).toBeGreaterThanOrEqual(3);
  });

  it('wide grids still wrap the bar', () => {
    const bar = computed('.st-group-bar', { narrow: false });
    expect(bar.get('flex-wrap')).toBe('wrap');
    expect(bar.has('overflow-x')).toBe(false);
    expect(computed('.st-group-bar-zone', { narrow: false }).get('flex-wrap')).toBe('wrap');
  });
});
