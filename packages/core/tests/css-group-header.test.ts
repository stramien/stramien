import { describe, expect, it } from 'vitest';
import { declarationList, gridCss, parseRules } from './css-rules.js';

/*
 * jsdom does not lay out or stick, so these tests read st-grid.css itself (U8, U23, U31).
 * Column-group labels used to be the group cell's own text, centred over the whole span and
 * clipped by the cell: once the span scrolled partly out of view, the label sat off-centre or
 * disappeared, and on a phone it was cut at the viewport edge without an ellipsis. The label
 * is now a `.st-header-group-label` span (renderer-14) that sticks to the start of the visible
 * part of its span and ends in an ellipsis. Seeing it stick is a real-browser check.
 */
const css = gridCss();

const rules = parseRules(css);

/** Declarations of the base-layer rules whose selector list names `selector`, in source order. */
function base(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rules) {
    if (!r.ancestors.every((a) => a.startsWith('@layer'))) continue;
    if (!r.selectors.includes(selector)) continue;
    for (const [prop, value] of declarationList(r.body)) out.set(prop, value);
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
    const values = declarationList(r.body).filter(([p]) => p === prop);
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
