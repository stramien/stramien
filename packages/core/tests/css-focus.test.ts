import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';
import { createGrid } from '../src/index.js';

/*
 * jsdom cannot paint focus rings, forced colors or appearance: none, so these tests read
 * st-grid.css itself (C110, C111, U34, U13). The real-browser check (forced colors emulated,
 * dark mode) is done separately.
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = bundleCss(resolve(here, '../src/styles/st-grid.css'));
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule {
  /** The selector list as written, whitespace collapsed. */
  prelude: string;
  /** Top-level selectors (commas inside `:is()`/`:not()` do not split). */
  selectors: string[];
  body: string;
  /** Preludes of the enclosing at-rules (`@layer`, `@media`, `@supports`, `@keyframes`). */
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

/** Flattens the stylesheet into its leaf rules, keeping the at-rules around each one. */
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

/** Merged declarations of the plain rules that list `selector`, later rules winning. */
function decls(selector: string, pick: (r: Rule) => boolean = isPlain): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!pick(r) || !r.selectors.includes(selector)) continue;
    for (const [k, v] of declarations(r.body)) out.set(k, v);
  }
  if (out.size === 0) throw new Error(`no rule for ${selector}`);
  return out;
}

describe('focus indicators (C110, C111, U34)', () => {
  it('no focus rule removes the outline', () => {
    const offenders = rules
      .filter((r) => r.selectors.some((s) => /:focus(-visible|-within)?\b/.test(s)))
      .filter((r) => /^(none|0)$/.test(declarations(r.body).get('outline') ?? ''))
      .map((r) => r.prelude);
    expect(offenders).toEqual([]);
  });

  it('menu items keep the tint and add the shared focus ring', () => {
    const d = decls('.st-menu-item:focus-visible:not(:disabled)');
    expect(d.get('outline')).toBe('var(--st-focus-ring)');
    expect(d.get('outline-offset')).toBe('-2px');
    expect(d.get('background-color')).toBe('var(--st-row-hover)');
  });

  it.each([
    '.st-search-input:focus-visible',
    '.st-find-input:focus-visible',
    '.st-floating-input:focus-visible',
    '.st-floating-select:focus-visible',
    '.st-popover-input:focus-visible',
    '.st-popover-select:focus-visible',
    '.st-page-size-select:focus-visible',
  ])('%s shows the shared focus ring, not only a border change', (selector) => {
    const d = decls(selector);
    expect(d.get('outline')).toBe('var(--st-focus-ring)');
    expect(d.get('outline-offset')).toBe('-1px');
  });

  it('action buttons show the shared focus ring, not a faint accent-subtle halo', () => {
    const d = decls('.st-action-btn:focus-visible');
    expect(d.get('outline')).toBe('var(--st-focus-ring)');
    expect(d.get('box-shadow') ?? '').not.toContain('--st-accent-subtle');
    // Forced colors still recolours the same outline
    expect(decls('.st-action-btn:focus-visible', isForcedColors).get('outline-color')).toBe(
      'Highlight',
    );
  });
});

describe('forced colors (C111)', () => {
  it('outlines selected rows in Highlight, since their background is painted away', () => {
    const d = decls('.st-row.st-row-selected', isForcedColors);
    expect(d.get('outline')).toMatch(/\bHighlight\b/);
    expect(d.get('outline-offset')).toBe('-2px');
  });
});

/* ---- themed checkboxes (U13) ---- */

const checkboxRule = rules.find(
  (r) =>
    isPlain(r) &&
    r.prelude.includes('.st-checkbox') &&
    declarations(r.body).get('appearance') === 'none',
);

describe('themed checkboxes (U13)', () => {
  it('draws the checkbox itself: transparent box with a visible border', () => {
    expect(checkboxRule).toBeDefined();
    const d = declarations(checkboxRule!.body);
    expect(d.get('background-color')).toBe('transparent');
    // text-secondary keeps the box edge at 3:1 or more on every surface (WCAG 1.4.11)
    expect(d.get('border')).toBe('1.5px solid var(--st-text-secondary)');
  });

  it('fills checked and indeterminate boxes with the accent and clips a mark into them', () => {
    const variant = (pseudo: string) =>
      rules.filter(
        (r) => isPlain(r) && r.prelude.includes('.st-checkbox') && r.prelude.includes(pseudo),
      );
    const checked = variant(':checked').map((r) => declarations(r.body));
    expect(checked.some((d) => d.get('background-color') === 'var(--st-accent)')).toBe(true);
    const checkedMark = variant(':checked::before').map((r) => declarations(r.body));
    expect(checkedMark.some((d) => d.get('clip-path')?.startsWith('polygon('))).toBe(true);
    expect(checkedMark.some((d) => d.get('background-color') === 'var(--st-on-accent)')).toBe(true);
    const dash = variant(':indeterminate::before').map((r) => declarations(r.body));
    expect(dash.some((d) => d.get('clip-path')?.startsWith('inset('))).toBe(true);
    // The dash must come after the check, so a checked + indeterminate box shows the dash
    const lastCheck = rules.lastIndexOf(
      rules
        .filter((r) => r.prelude.includes('.st-checkbox') && r.prelude.endsWith(':checked::before'))
        .at(-1)!,
    );
    const lastDash = rules.lastIndexOf(
      rules
        .filter(
          (r) => r.prelude.includes('.st-checkbox') && r.prelude.endsWith(':indeterminate::before'),
        )
        .at(-1)!,
    );
    expect(lastDash).toBeGreaterThan(lastCheck);
  });

  it('falls back to the native checkbox in forced colors', () => {
    const forced = rules.filter((r) => isForcedColors(r) && r.prelude.includes('.st-checkbox'));
    expect(forced.some((r) => declarations(r.body).get('appearance') === 'auto')).toBe(true);
  });

  describe('covers every checkbox the grid renders', () => {
    const hosts: HTMLElement[] = [];
    afterEach(() => {
      for (const h of hosts.splice(0)) h.remove();
    });

    it('selection, header, editable cell, filter panel, column chooser and set filter', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      hosts.push(host);
      createGrid<{ id: number; name: string; cat: string; done: boolean }>(host, {
        rowData: [
          { id: 1, name: 'A', cat: 'x', done: true },
          { id: 2, name: 'B', cat: 'y', done: false },
        ],
        getRowId: ({ data }) => String(data.id),
        columnDefs: [
          { field: 'name' },
          { field: 'cat', filter: 'set' },
          { field: 'done', dataType: 'boolean', editable: true },
        ],
        rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
        filterPanel: true,
        columnChooser: true,
      });
      const boxes = () => [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
      const sources = new Set<string>();
      const expectThemed = () => {
        for (const box of boxes()) {
          const where = box.closest('.st-filter-panel')
            ? 'panel'
            : box.closest('.st-popover')
              ? 'popover'
              : box.closest('.st-header-cell')
                ? 'header'
                : 'body';
          sources.add(where);
          expect(box.matches(checkboxRule!.prelude), box.outerHTML).toBe(true);
        }
      };
      expectThemed();
      host.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!.click();
      expectThemed();
      expect([...sources].sort()).toEqual(['body', 'header', 'panel', 'popover']);
      // The set filter popover of `cat`: select-all plus one box per value
      host.querySelector<HTMLButtonElement>('.st-filter-btn[aria-label*="Cat"]')!.click();
      const setBoxes = host.querySelectorAll('.st-popover .st-set-list input[type="checkbox"]');
      expect(setBoxes.length).toBe(2);
      expectThemed();
      expect(host.querySelectorAll('.st-cell-checkbox').length).toBeGreaterThan(0);
    });
  });
});
