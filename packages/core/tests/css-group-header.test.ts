import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * jsdom does not lay out or stick, so these tests read st-grid.css itself (U8, U23, U31).
 * Column-group labels used to be the group cell's own text, centred over the whole span and
 * clipped by the cell: once the span scrolled partly out of view, the label sat off-centre or
 * disappeared, and on a phone it was cut at the viewport edge without an ellipsis. The label
 * is now a `.st-header-group-label` span (renderer-14) that sticks to the start of the visible
 * part of its span and ends in an ellipsis. Seeing it stick is a real-browser check.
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

function declarations(body: string): [string, string][] {
  const out: [string, string][] = [];
  for (const part of body.split(/;(?![^(]*\))/)) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    out.push([
      part.slice(0, colon).trim(),
      part
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, ' '),
    ]);
  }
  return out;
}

const rules = parseRules(css);

/** Declarations of the base-layer rules whose selector list names `selector`, in source order. */
function base(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!r.ancestors.every((a) => a.startsWith('@layer'))) continue;
    if (!r.selectors.includes(selector)) continue;
    for (const [prop, value] of declarations(r.body)) out.set(prop, value);
  }
  return out;
}

/**
 * The value each rule that targets `cls` itself (media, narrow and touch variants included)
 * ends up giving `prop`: the last declaration in the rule, so a fallback before it is skipped.
 */
function anywhere(cls: string, prop: string): string[] {
  const own = new RegExp(`${cls.replace('.', '\\.')}(?![\\w-])(?![^,]*\\s)`);
  const found: string[] = [];
  for (const r of rules) {
    if (!r.selectors.some((s) => own.test(s))) continue;
    const values = declarations(r.body).filter(([p]) => p === prop);
    if (values.length > 0) found.push(values[values.length - 1]![1]);
  }
  return found;
}

describe('column-group header labels (U8, U23, U31)', () => {
  it('the label sticks to the start of the visible part of its span', () => {
    const label = base('.st-header-group-label');
    expect(label.get('position')).toBe('sticky');
    expect(label.has('inset-inline-start')).toBe(true);
    expect(label.get('max-width')).toBe('100%');
  });

  it('the label, not the cell, ends in an ellipsis', () => {
    const label = base('.st-header-group-label');
    expect(label.get('overflow')).toBe('hidden');
    expect(label.get('text-overflow')).toBe('ellipsis');
    expect(label.get('white-space')).toBe('nowrap');
    expect(anywhere('.st-header-group-cell', 'text-overflow')).toEqual([]);
  });

  it('the cell does not become a scroll container, which would stop the label sticking', () => {
    // overflow: clip still clips but is no scroll container, so the label sticks to the
    // centre zone's scrollport. hidden/auto/scroll on the cell would make it the scrollport.
    expect(base('.st-header-group-cell').get('overflow') ?? 'visible').toMatch(/^(visible|clip)$/);
    for (const value of anywhere('.st-header-group-cell', 'overflow')) {
      expect(value).toMatch(/^(visible|clip)$/);
    }
    expect(anywhere('.st-header-group-cell', 'overflow-x')).toEqual([]);
  });

  it('labels are aligned to the start of the span, not centred over it', () => {
    expect(base('.st-header-group-cell').get('justify-content')).toBe('flex-start');
  });
});
