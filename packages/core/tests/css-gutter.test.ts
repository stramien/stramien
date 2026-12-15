import { describe, expect, it } from 'vitest';
import { declarations, gridCss, parseRules, type Rule } from './css-rules.js';

/*
 * jsdom does not lay out or draw scrollbars, so these tests read st-grid.css itself (U18, U29).
 * The header, floating filter, group header, pinned top/bottom rows and the bottom scrollbar
 * row all reserve a stable scrollbar gutter so right-pinned columns line up with the body.
 * That only works when every one of them reserves it at the same scrollbar width as
 * .st-body-viewport: with classic scrollbars a thin gutter is narrower than the default one,
 * and the pinned-right divider stepped about 4px between the header and the body. Measuring
 * the divider in a browser with classic scrollbars is done separately.
 */
const css = gridCss();

const rules = parseRules(css);

/** Rules that always apply: inside cascade layers only, no media or supports condition. */
const unconditional = rules.filter((r) => r.ancestors.every((a) => a.startsWith('@layer')));

/** Rules inside the legacy WebKit fallback, for browsers without standard scrollbar-color. */
const legacy = rules.filter((r) =>
  r.ancestors.some((a) => /^@supports not \(scrollbar-color: auto\)$/.test(a)),
);

/** The last value `prop` gets on exactly `selector` in `from`, in source order. */
function lastValue(from: Rule[], selector: string, prop: string): string | undefined {
  let value: string | undefined;
  for (const r of from) {
    if (!r.selectors.includes(selector)) continue;
    const v = declarations(r.body).get(prop);
    if (v !== undefined) value = v;
  }
  return value;
}

const BODY = '.st-body-viewport';

/** Every plain class selector that always reserves a stable gutter. */
const gutterSelectors = [
  ...new Set(
    unconditional
      .filter((r) => declarations(r.body).get('scrollbar-gutter') === 'stable')
      .flatMap((r) => r.selectors),
  ),
];

describe('scrollbar gutters line up across rows (U18, U29)', () => {
  it('finds the body viewport and every row that mirrors its gutter', () => {
    expect(gutterSelectors).toEqual(
      expect.arrayContaining([
        BODY,
        '.st-header-root',
        '.st-floating-root',
        '.st-header-groups-root',
        '.st-pinned-top-root',
        '.st-pinned-bottom-root',
        '.st-hscroll',
      ]),
    );
  });

  it('the body viewport reserves a thin gutter', () => {
    expect(lastValue(unconditional, BODY, 'scrollbar-width')).toBe('thin');
  });

  it.each(gutterSelectors.filter((s) => s !== BODY))(
    '%s reserves its gutter at the same scrollbar width as the body',
    (selector) => {
      expect(lastValue(unconditional, selector, 'scrollbar-width')).toBe(
        lastValue(unconditional, BODY, 'scrollbar-width'),
      );
    },
  );

  describe('legacy WebKit fallback', () => {
    const bodyWidth = lastValue(legacy, `${BODY}::-webkit-scrollbar`, 'width');

    it('the body viewport uses an 8px WebKit scrollbar', () => {
      expect(lastValue(legacy, BODY, 'scrollbar-width')).toBe('auto');
      expect(bodyWidth).toBe('8px');
    });

    it.each(gutterSelectors.filter((s) => s !== BODY))(
      '%s reserves the same 8px gutter as the body',
      (selector) => {
        // Chromium ignores ::-webkit-scrollbar while scrollbar-width is set to anything but auto
        expect(lastValue(legacy, selector, 'scrollbar-width')).toBe('auto');
        expect(lastValue(legacy, `${selector}::-webkit-scrollbar`, 'width')).toBe(bodyWidth);
      },
    );
  });
});
