import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyDemoPageTheme,
  type DemoThemeId,
  getDemoPageThemeClass,
} from '../../../apps/demo-vanilla/src/demo-data';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

const DEMOS = ['demo-vanilla', 'demo-react', 'demo-vue', 'demo-angular'] as const;

const APP_FILES: Record<(typeof DEMOS)[number], string> = {
  'demo-vanilla': 'apps/demo-vanilla/src/main.ts',
  'demo-react': 'apps/demo-react/src/App.tsx',
  'demo-vue': 'apps/demo-vue/src/App.vue',
  'demo-angular': 'apps/demo-angular/src/app/app.component.ts',
};

/** The declarations of the first rule whose selector is exactly `selector`. */
function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1] as string;
}

/** Hex colours, ignoring the percent-encoded ones inside data: URLs. */
const HEX = /(?<![%\w])#[0-9a-f]{3,8}\b/i;

describe('demo page theme (page follows the grid theme)', () => {
  afterEach(() => {
    document.documentElement.className = '';
  });

  it('maps every theme choice to the page class of its base mode', () => {
    const expected: Record<DemoThemeId, string> = {
      auto: 'page-theme-auto',
      light: 'page-theme-light',
      dark: 'page-theme-dark',
      nordic: 'page-theme-light',
      blueprint: 'page-theme-light',
      terminal: 'page-theme-dark',
      plum: 'page-theme-dark',
    };
    for (const [id, cls] of Object.entries(expected)) {
      expect(getDemoPageThemeClass(id as DemoThemeId)).toBe(cls);
    }
  });

  it('puts one page class on the root and replaces the previous one', () => {
    const root = document.documentElement;
    root.classList.add('keep-me');
    applyDemoPageTheme('dark');
    expect(root.classList.contains('page-theme-dark')).toBe(true);
    applyDemoPageTheme('nordic');
    expect(root.classList.contains('page-theme-light')).toBe(true);
    expect(root.classList.contains('page-theme-dark')).toBe(false);
    expect(root.classList.contains('keep-me')).toBe(true);
    applyDemoPageTheme('auto', root);
    expect([...root.classList].filter((c) => c.startsWith('page-theme-'))).toEqual([
      'page-theme-auto',
    ]);
  });

  it('vanilla main.ts no longer forces a light body with an inline style', () => {
    expect(read('apps/demo-vanilla/src/main.ts')).not.toContain('document.body.style.cssText');
  });

  for (const demo of DEMOS) {
    describe(demo, () => {
      const css = read(`apps/${demo}/src/styles.css`);

      it('styles the body from page tokens, not fixed light colours', () => {
        const body = ruleBody(css, 'body');
        expect(body).not.toMatch(HEX);
        expect(body).toContain('var(--demo-page-bg)');
        expect(body).toContain('var(--demo-text)');
      });

      it('lets the page class force light or dark, and Auto follow the OS', () => {
        expect(ruleBody(css, ':root')).toMatch(/color-scheme:\s*light dark/);
        expect(ruleBody(css, ':root')).toMatch(/--demo-page-bg:\s*light-dark\(/);
        expect(ruleBody(css, ':root.page-theme-light')).toMatch(/color-scheme:\s*light/);
        expect(ruleBody(css, ':root.page-theme-dark')).toMatch(/color-scheme:\s*dark/);
      });

      it('has no OS-only dark rules for the tab bar', () => {
        expect(css).not.toMatch(/prefers-color-scheme:\s*dark\)\s*\{\s*\.demo-tab/);
        expect(ruleBody(css, '.demo-tabs')).not.toMatch(HEX);
        expect(ruleBody(css, '.demo-tabbar')).not.toMatch(HEX);
      });

      it('colours the page chrome from tokens', () => {
        for (const selector of [
          '.demo-page-header p',
          '.demo-tab',
          '.demo-tab:hover',
          '.demo-showcase-intro p',
          '.demo-showcase-intro ul',
          '.demo-instant textarea',
        ]) {
          expect(ruleBody(css, selector), selector).not.toMatch(HEX);
        }
      });

      it('applies the page class from the Theme select', () => {
        expect(read(APP_FILES[demo])).toContain('applyDemoPageTheme(');
      });
    });
  }

  for (const [file, selectors] of [
    ['apps/demo-vanilla/src/styles.css', ['.demo-select', '.demo-select:hover']],
    ['apps/demo-vue/src/App.vue', ['.header p', '.controls select', '.toggle-btn', '.badge']],
    [
      'apps/demo-angular/src/app/app.component.ts',
      ['.header p', '.controls select', '.toggle-btn', '.badge'],
    ],
  ] as const) {
    it(`${file} colours its controls from page tokens`, () => {
      const source = read(file);
      for (const selector of selectors) {
        expect(ruleBody(source, selector), selector).not.toMatch(HEX);
      }
    });
  }

  it('vanilla and React controls next to the grid use page tokens', () => {
    const main = read('apps/demo-vanilla/src/main.ts');
    expect(main).not.toMatch(/Btn\.style\.(background|borderColor|color) = .*#/);
    expect(main).not.toMatch(/id="(wrapBtn|liveBtn|selectedBadge)"[^>]*#[0-9a-f]{3}/i);
    const app = read('apps/demo-react/src/App.tsx');
    expect(app).not.toMatch(/active \? '#2563eb'/);
  });
});
