import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

/*
 * jsdom enforces no Content Security Policy, so these tests read the stylesheets (C120).
 * CSS images (backgrounds, masks) load under img-src: a `data:` URL in them is blocked by a
 * policy such as `img-src 'self'`. The marks the grid draws itself (select chevron, checkbox
 * check and dash) must use gradients or clip paths, which are not images. Seeing them under
 * a real CSP is done separately in a browser.
 */
const here = dirname(fileURLToPath(import.meta.url));
const styleDirs = [resolve(here, '../src/styles'), resolve(here, '../../charts/src/styles')];
const sheets = styleDirs.flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.css'))
    // Through bundleCss, so a sheet's text includes the parts it imports (styles/grid/)
    .map((f) => ({ file: f, text: bundleCss(resolve(dir, f)) })),
);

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
const isForcedColors = (r: Rule) => r.ancestors.some((a) => /forced-colors\s*:\s*active/.test(a));
const isPlain = (r: Rule) => r.ancestors.every((a) => a.startsWith('@layer'));
const isBaseSelect = (r: Rule) => r.ancestors.some((a) => a.includes('appearance: base-select'));

const SELECTS = [
  '.st-floating-select',
  '.st-popover-select',
  '.st-page-size-select',
  '.st-cell-editor-select',
];

describe('no data: URLs in the stylesheets (C120)', () => {
  it('found the stylesheets', () => {
    expect(sheets.map((s) => s.file)).toEqual(
      expect.arrayContaining(['st-grid.css', 'reset-guard.css', 'st-charts.css']),
    );
  });

  it.each(sheets.map((s) => [s.file, s.text]))('%s has no url(data:...)', (_file, text) => {
    const hits = text.match(/url\(\s*['"]?\s*data:/gi) ?? [];
    expect(hits).toEqual([]);
  });

  it('the stylesheets load no image at all, so img-src needs nothing for them', () => {
    const urls = sheets.flatMap((s) => s.text.match(/url\(/g) ?? []);
    expect(urls).toEqual([]);
  });
});

describe('CSS-only select chevron (C120)', () => {
  const fallback = rules.filter((r) => isPlain(r) && SELECTS.every((s) => r.selectors.includes(s)));

  it('draws the chevron with two gradient triangles in --st-text-secondary', () => {
    const d = fallback.map((r) => declarations(r.body)).find((m) => m.has('background-image'));
    expect(d).toBeDefined();
    const image = d!.get('background-image')!;
    expect(image.match(/linear-gradient\(/g)).toHaveLength(2);
    expect(image.match(/var\(--st-text-secondary\)/g)).toHaveLength(2);
    // One position per triangle, side by side; one size for both
    expect(d!.get('background-position')!.split(',')).toHaveLength(2);
    expect(d!.get('background-repeat')).toBe('no-repeat');
    expect(d!.has('background-size')).toBe(true);
  });

  it('the native picker path still clears it', () => {
    const enhanced = rules.filter(
      (r) => isBaseSelect(r) && declarations(r.body).get('background-image') === 'none',
    );
    expect(enhanced.length).toBeGreaterThan(0);
  });

  it('forced colors paints gradients away, so the fallback selects use the native arrow', () => {
    const forced = rules.filter(
      (r) => isForcedColors(r) && SELECTS.every((s) => r.selectors.includes(s)),
    );
    expect(forced).toHaveLength(1);
    const d = declarations(forced[0]!.body);
    expect(d.get('appearance')).toBe('auto');
    expect(d.get('background-image')).toBe('none');
    // After the base rule (so it wins over appearance: none) and before the base-select
    // block (so the branded picker, whose icon is text, keeps working in forced colors)
    const at = rules.indexOf(forced[0]!);
    expect(at).toBeGreaterThan(rules.indexOf(fallback[0]!));
    const firstBaseSelect = rules.findIndex(isBaseSelect);
    expect(at).toBeLessThan(firstBaseSelect);
  });
});

describe('CSS-only checkbox marks (C120)', () => {
  const variant = (pseudo: string) =>
    rules
      .filter(
        (r) =>
          isPlain(r) && r.selectors.some((s) => s.includes('.st-checkbox') && s.endsWith(pseudo)),
      )
      .map((r) => declarations(r.body));

  it('clips the check and the dash out of an --st-on-accent square', () => {
    const check = variant(':checked::before');
    expect(check.some((d) => d.get('clip-path')?.startsWith('polygon('))).toBe(true);
    expect(check.some((d) => d.get('background-color') === 'var(--st-on-accent)')).toBe(true);
    const dash = variant(':indeterminate::before');
    expect(dash.some((d) => d.get('clip-path')?.startsWith('inset('))).toBe(true);
    expect(dash.some((d) => d.get('background-color') === 'var(--st-on-accent)')).toBe(true);
  });

  it('uses no masks', () => {
    const masked = rules.filter((r) =>
      [...declarations(r.body).keys()].some((k) => /(^|-)mask(-|$)/.test(k)),
    );
    expect(masked).toEqual([]);
  });
});

describe('theming.md documents the CSP requirements (C120)', () => {
  const doc = readFileSync(resolve(here, '../../../docs/theming.md'), 'utf8');

  it('has a Content Security Policy section covering style-src, img-src and Trusted Types', () => {
    const at = doc.indexOf('## Content Security Policy');
    expect(at).toBeGreaterThan(-1);
    const end = doc.indexOf('\n## ', at + 1);
    const section = doc.slice(at, end < 0 ? undefined : end);
    expect(section).toContain('style-src');
    expect(section).toContain('img-src');
    expect(section).toContain('Trusted Types');
  });
});
