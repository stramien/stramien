import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_NARROW_QUERY,
  isDemoNarrow,
  watchDemoNarrow,
} from '../../../apps/demo-vanilla/src/demo-data';
import { SHOWCASES, showcaseHeightMode } from '../../../apps/demo-vanilla/src/showcases';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

const DEMOS = ['demo-vanilla', 'demo-react', 'demo-vue', 'demo-angular'] as const;

const APP_FILES: Record<(typeof DEMOS)[number], string> = {
  'demo-vanilla': 'apps/demo-vanilla/src/main.ts',
  'demo-react': 'apps/demo-react/src/App.tsx',
  'demo-vue': 'apps/demo-vue/src/App.vue',
  'demo-angular': 'apps/demo-angular/src/app/app.component.ts',
};

/** Where each demo renders the showcase intro (the "try this" list). */
const PANEL_FILES: Record<(typeof DEMOS)[number], string> = {
  'demo-vanilla': 'apps/demo-vanilla/src/main.ts',
  'demo-react': 'apps/demo-react/src/ShowcasePanel.tsx',
  'demo-vue': 'apps/demo-vue/src/ShowcasePanel.vue',
  'demo-angular': 'apps/demo-angular/src/app/showcase-panel.component.ts',
};

/** The body of the first `@media <query>` block, braces balanced. */
function mediaBlock(css: string, query: string): string {
  const start = css.indexOf(`@media ${query}`);
  if (start < 0) throw new Error(`no @media ${query}`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error('unbalanced braces');
}

/** The declarations of the first rule whose selector list contains `selector`. */
function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[\\s},])${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1] as string;
}

/** Fake `matchMedia` whose result can be flipped, firing `change` like a real query list. */
function fakeMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const mql = {
    get matches() {
      return matches;
    },
    media: DEMO_NARROW_QUERY,
    addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (e: { matches: boolean }) => void) => listeners.delete(fn),
  };
  const matchMedia = vi.fn(() => mql);
  return {
    matchMedia,
    listeners,
    set(next: boolean) {
      matches = next;
      for (const fn of [...listeners]) fn({ matches: next });
    },
  };
}

describe('demo phone layout (one scroll container, compact intro)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses one narrow-screen breakpoint, shared by the stylesheets and the scripts', () => {
    expect(DEMO_NARROW_QUERY).toBe('(max-width: 640px)');
  });

  it('isDemoNarrow reads the query, and is false without matchMedia', () => {
    const fake = fakeMatchMedia(true);
    vi.stubGlobal('matchMedia', fake.matchMedia);
    expect(isDemoNarrow()).toBe(true);
    expect(fake.matchMedia).toHaveBeenCalledWith(DEMO_NARROW_QUERY);
    fake.set(false);
    expect(isDemoNarrow()).toBe(false);
    vi.stubGlobal('matchMedia', undefined);
    expect(isDemoNarrow()).toBe(false);
  });

  it('watchDemoNarrow reports each change until it is stopped', () => {
    const fake = fakeMatchMedia(false);
    vi.stubGlobal('matchMedia', fake.matchMedia);
    const seen: boolean[] = [];
    const stop = watchDemoNarrow((narrow) => seen.push(narrow));
    fake.set(true);
    fake.set(false);
    expect(seen).toEqual([true, false]);
    stop();
    expect(fake.listeners.size).toBe(0);
    fake.set(true);
    expect(seen).toEqual([true, false]);
  });

  it('watchDemoNarrow is a no-op without matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    const stop = watchDemoNarrow(() => {
      throw new Error('not called');
    });
    expect(() => stop()).not.toThrow();
  });

  it('showcase grids take the height of their rows on narrow screens', () => {
    const fill = SHOWCASES.find((s) => !s.fitContent)!;
    const fit = SHOWCASES.find((s) => s.fitContent)!;
    expect(showcaseHeightMode(fill, false)).toBe('fill');
    expect(showcaseHeightMode(fill, true)).toBe('content');
    expect(showcaseHeightMode(fit, false)).toBe('content');
    expect(showcaseHeightMode(fit, true)).toBe('content');
  });

  for (const demo of DEMOS) {
    describe(demo, () => {
      const css = read(`apps/${demo}/src/styles.css`);
      const app = read(APP_FILES[demo]);
      const panel = read(PANEL_FILES[demo]);

      it('sizes the employees grid from the stylesheet, not inline or scoped styles', () => {
        expect(ruleBody(css, '.demo-employees-grid')).toMatch(/height:\s*clamp\(/);
        expect(app).toContain('demo-employees-grid');
        expect(app).not.toMatch(/height:\s*'?clamp\(520px/);
      });

      it('on narrow screens hides the page header visually and lets the grids grow', () => {
        const narrow = mediaBlock(css, DEMO_NARROW_QUERY);
        expect(ruleBody(narrow, '.demo-page-header')).toMatch(/clip-path:\s*inset\(50%\)/);
        expect(ruleBody(narrow, '.demo-employees-grid')).toMatch(/height:\s*auto/);
        expect(ruleBody(narrow, '.demo-showcase-grid')).toMatch(/height:\s*auto/);
        expect(ruleBody(narrow, '.demo-showcase-intro h2')).toMatch(/clip-path:\s*inset\(50%\)/);
        expect(ruleBody(narrow, '.demo-try:not([open]) > summary')).toMatch(
          /text-overflow:\s*ellipsis/,
        );
        expect(ruleBody(narrow, '.demo-feature-list')).toMatch(/clip-path:\s*inset\(50%\)/);
        expect(ruleBody(narrow, '.demo-label-long')).toMatch(/display:\s*none/);
      });

      it('puts Theme and Density in a popover menu on narrow screens only', () => {
        expect(ruleBody(css, '.demo-view-menu-button')).toMatch(/display:\s*none/);
        // Wide: the popover is shown inline, as a plain row of selects
        expect(ruleBody(css, '.demo-view-controls[popover]')).toMatch(/display:\s*flex/);
        const narrow = mediaBlock(css, DEMO_NARROW_QUERY);
        expect(ruleBody(narrow, '.demo-view-menu-button')).toMatch(/display:\s*inline-flex/);
        expect(ruleBody(narrow, '.demo-view-controls[popover]:not(:popover-open)')).toMatch(
          /display:\s*none/,
        );
        expect(app).toMatch(/class(Name)?="demo-view-controls[^"]*"[^>]*\spopover/);
        expect(app).toMatch(/popover[tT]arget="demo-view-controls"/);
        expect(app).toMatch(/id="demo-view-controls"/);
      });

      it('drops the floating filters and uses content height on narrow screens', () => {
        expect(app).not.toMatch(/floatingFilter: true/);
        expect(app).toMatch(/floatingFilter: !narrow/);
        expect(app).toMatch(/narrow(\(\))? \? 'content' : 'fill'/);
        expect(app).toMatch(/watchDemoNarrow\(|useDemoNarrow\(/);
      });

      it('shows the long Wrap and Live labels only on wide screens', () => {
        expect(app).toContain('demo-label-long');
        expect(app).toContain('demo-selected-badge');
      });

      it('collapses the "try this" list behind a disclosure, closed on narrow screens', () => {
        expect(panel).toMatch(/<details[^>]*class(Name)?="demo-try"/);
        expect(panel).toMatch(/<summary[\s>]/);
        expect(panel).toMatch(/showcaseHeightMode\(/);
        expect(panel).toMatch(/open[^\n]*!narrow/);
      });
    });
  }
});
