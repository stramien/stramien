import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  revealDemoTab,
  updateDemoTabOverflow,
  watchDemoTabOverflow,
} from '../../../apps/demo-vanilla/src/demo-data';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

const DEMOS = ['demo-vanilla', 'demo-react', 'demo-vue', 'demo-angular'] as const;

/** Every demo source file that renders the tab strip or a panel under it. */
const TAB_FILES: Record<(typeof DEMOS)[number], string[]> = {
  'demo-vanilla': ['apps/demo-vanilla/src/main.ts'],
  'demo-react': ['apps/demo-react/src/App.tsx', 'apps/demo-react/src/ShowcasePanel.tsx'],
  'demo-vue': ['apps/demo-vue/src/App.vue', 'apps/demo-vue/src/ShowcasePanel.vue'],
  'demo-angular': [
    'apps/demo-angular/src/app/app.component.ts',
    'apps/demo-angular/src/app/showcase-panel.component.ts',
  ],
};

/** The declarations of the first rule whose selector is exactly `selector`. */
function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1] as string;
}

const TAB_WIDTH = 100;
const TAB_COUNT = 9;

/**
 * A tab strip with fake layout: 9 tabs of 100px in a 300px-wide list that
 * starts at x=0. jsdom has no layout, so widths, scroll and boxes are stubbed.
 */
function makeStrip(width = 300): HTMLElement {
  const list = document.createElement('nav');
  let scrollLeft = 0;
  const scrollWidth = TAB_WIDTH * TAB_COUNT;
  Object.defineProperty(list, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(list, 'scrollWidth', {
    configurable: true,
    get: () => Math.max(scrollWidth, width),
  });
  Object.defineProperty(list, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (v: number) => {
      scrollLeft = Math.max(0, Math.min(Math.max(scrollWidth, width) - width, v));
    },
  });
  list.getBoundingClientRect = () => new DOMRect(0, 0, width, 40);
  for (let i = 0; i < TAB_COUNT; i++) {
    const tab = document.createElement('a');
    tab.id = `tab-btn-t${i}`;
    tab.className = 'demo-tab';
    tab.getBoundingClientRect = () => new DOMRect(i * TAB_WIDTH - scrollLeft, 0, TAB_WIDTH, 40);
    list.appendChild(tab);
  }
  document.body.appendChild(list);
  return list;
}

/** The visible box of a tab inside the strip, in strip coordinates. */
function visibleSpan(list: HTMLElement, id: string): [number, number] {
  const box = list.querySelector(`#tab-btn-${id}`)!.getBoundingClientRect();
  return [box.left, box.right];
}

describe('demo tab bar (overflow cue, focus ring, nav semantics)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('updateDemoTabOverflow', () => {
    it('marks only the end while the strip is scrolled to the start', () => {
      const list = makeStrip();
      updateDemoTabOverflow(list);
      expect(list.hasAttribute('data-overflow-start')).toBe(false);
      expect(list.hasAttribute('data-overflow-end')).toBe(true);
    });

    it('marks both edges in the middle and only the start at the end', () => {
      const list = makeStrip();
      list.scrollLeft = 200;
      updateDemoTabOverflow(list);
      expect(list.hasAttribute('data-overflow-start')).toBe(true);
      expect(list.hasAttribute('data-overflow-end')).toBe(true);
      list.scrollLeft = 10_000;
      updateDemoTabOverflow(list);
      expect(list.hasAttribute('data-overflow-start')).toBe(true);
      expect(list.hasAttribute('data-overflow-end')).toBe(false);
    });

    it('marks nothing when every tab fits', () => {
      const list = makeStrip(1200);
      list.setAttribute('data-overflow-end', '');
      updateDemoTabOverflow(list);
      expect(list.hasAttribute('data-overflow-start')).toBe(false);
      expect(list.hasAttribute('data-overflow-end')).toBe(false);
    });
  });

  describe('revealDemoTab', () => {
    it('scrolls a deep-linked tab past the right edge into view, clear of the fade', () => {
      const list = makeStrip();
      revealDemoTab(list, 't6');
      const [left, right] = visibleSpan(list, 't6');
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(300 - 24);
      expect(list.hasAttribute('data-overflow-start')).toBe(true);
    });

    it('scrolls back to the first tab when it is off the left edge', () => {
      const list = makeStrip();
      list.scrollLeft = 600;
      revealDemoTab(list, 't0');
      expect(list.scrollLeft).toBe(0);
      expect(list.hasAttribute('data-overflow-start')).toBe(false);
    });

    it('leaves the strip alone when the tab is already in view', () => {
      const list = makeStrip();
      list.scrollLeft = 100;
      revealDemoTab(list, 't2');
      expect(list.scrollLeft).toBe(100);
    });

    it('ignores an unknown tab id', () => {
      const list = makeStrip();
      expect(() => revealDemoTab(list, 'nope')).not.toThrow();
      expect(list.scrollLeft).toBe(0);
    });
  });

  it('watchDemoTabOverflow follows scrolling and stops when disposed', () => {
    const list = makeStrip();
    const stop = watchDemoTabOverflow(list);
    expect(list.hasAttribute('data-overflow-end')).toBe(true);
    list.scrollLeft = 10_000;
    list.dispatchEvent(new Event('scroll'));
    expect(list.hasAttribute('data-overflow-end')).toBe(false);
    stop();
    list.scrollLeft = 0;
    list.dispatchEvent(new Event('scroll'));
    expect(list.hasAttribute('data-overflow-end')).toBe(false);
  });

  for (const demo of DEMOS) {
    describe(demo, () => {
      const css = read(`apps/${demo}/src/styles.css`);
      const sources = TAB_FILES[demo].map(read).join('\n');

      it('uses nav links with aria-current instead of an incomplete tablist', () => {
        expect(sources).not.toMatch(/role=["']tab(list|panel)?["']/);
        expect(sources).not.toMatch(/setAttribute\('role', 'tab'\)/);
        expect(sources).not.toContain('aria-selected');
        expect(sources).toMatch(/<nav[^>]*class(Name)?="demo-tabs"[^>]*aria-label="Demos"/);
        expect(sources).toContain('aria-current');
        expect(sources).not.toMatch(/<button[^>]*className="demo-tab"/);
      });

      it('names each panel after its tab as a region', () => {
        // A named region: role="region" in templates, <section> in TSX (Biome's useSemanticElements)
        expect(sources).toMatch(/(role="region"|<section)[^>]*aria-labelledby="tab-btn-employees"/);
        expect(sources.match(/role="region"|<section aria-labelledby/g)?.length).toBe(2);
      });

      it('styles the current tab from aria-current', () => {
        expect(css).not.toContain('.demo-tab[aria-selected');
        expect(ruleBody(css, '.demo-tab[aria-current="page"]')).toContain('var(--demo-accent)');
      });

      it('draws the focus ring inside the tab so the strip does not clip it', () => {
        const ring = ruleBody(css, '.demo-tab:focus-visible');
        expect(ring).toMatch(/outline:\s*2px solid var\(--demo-accent\)/);
        expect(ring).toMatch(/outline-offset:\s*-2px/);
      });

      it('fades each edge of the strip that hides tabs', () => {
        expect(ruleBody(css, '.demo-tabs[data-overflow-end]')).toContain('mask-image');
        expect(ruleBody(css, '.demo-tabs[data-overflow-start]')).toContain('mask-image');
        expect(ruleBody(css, '.demo-tabs[data-overflow-start][data-overflow-end]')).toContain(
          'mask-image',
        );
        // A tab focused from the keyboard scrolls clear of the fade, ring included
        expect(ruleBody(css, '.demo-tabs')).toMatch(/scroll-padding-inline:\s*32px/);
      });

      it('watches the overflow and reveals the active tab', () => {
        expect(sources).toContain('watchDemoTabOverflow(');
        expect(sources).toContain('revealDemoTab(');
      });
    });
  }
});
