import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STATUS_TONES, STATUSES } from '../../../apps/demo-vanilla/src/demo-data';
import { buildDetailCard } from '../../../apps/demo-vanilla/src/detail-card';
import { SHOWCASES } from '../../../apps/demo-vanilla/src/showcases';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

const STYLESHEETS = [
  'apps/demo-vanilla/src/styles.css',
  'apps/demo-react/src/styles.css',
  'apps/demo-vue/src/styles.css',
  'apps/demo-angular/src/styles.css',
];

/** The files that render the Employees status pill (cell and detail card). */
const STATUS_FILES = [
  'apps/demo-vanilla/src/main.ts',
  'apps/demo-vanilla/src/detail-card.ts',
  'apps/demo-react/src/App.tsx',
  'apps/demo-vue/src/App.vue',
  'apps/demo-angular/src/app/app.component.ts',
];

/** The declarations of the first rule whose selector list contains `selector`. */
function ruleBody(css: string, selector: string): string {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selectors, body] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((selectors as string).split(',').some((s) => s.trim() === selector)) return body as string;
  }
  throw new Error(`no rule for ${selector}`);
}

describe('showcase themes show their accent (U14)', () => {
  for (const file of STYLESHEETS) {
    describe(file, () => {
      const css = read(file);
      for (const theme of ['terminal', 'plum']) {
        const t = `.st-theme-${theme}`;

        it(`${theme}: underlines the header with the accent`, () => {
          expect(ruleBody(css, `${t} .st-header-root`)).toMatch(
            /border-bottom:\s*2px solid var\(--st-accent\)/,
          );
        });

        it(`${theme}: marks the sorted column header with the accent`, () => {
          expect(ruleBody(css, `${t} .st-header-cell[aria-sort="ascending"]`)).toContain(
            'var(--st-accent)',
          );
          expect(css).toContain(`${t} .st-header-cell[aria-sort="descending"]`);
        });

        it(`${theme}: borders the group chips with the accent`, () => {
          expect(ruleBody(css, `${t} .st-group-chip`)).toMatch(
            /border-color:\s*var\(--st-accent\)/,
          );
        });

        it(`${theme}: colours on-target data bars with the accent`, () => {
          expect(ruleBody(css, `${t} .st-bar-fill[data-tone="success"]`)).toMatch(
            /background-color:\s*var\(--st-accent\)/,
          );
        });
      }

      it('terminal: keeps the warning tone apart from the amber accent', () => {
        const body = ruleBody(css, '.st-theme-terminal .st-grid');
        const accent = /--st-accent:\s*([^;]+);/.exec(body)?.[1]?.trim();
        const warning = /--st-warning:\s*([^;]+);/.exec(body)?.[1]?.trim();
        expect(accent).toBe('#f59e0b');
        // Amber vs yellow-amber bars are indistinguishable; warning goes orange
        expect(warning).not.toMatch(/^#f(59e0b|bbf24|cd34d)$/i);
      });
    });
  }
});

describe('content colours work in dark mode (U15)', () => {
  it('draws product tiles translucent so they take the grid background', () => {
    const products = SHOWCASES.find((s) => s.id === 'products');
    expect(products).toBeDefined();
    const rows = products?.createOptions().rowData as { image: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const { image } of rows) {
      const svg = decodeURIComponent(image.replace(/^data:image\/svg\+xml,/, ''));
      const tile = /<rect width="64" height="64"([^>]*)\/>/.exec(svg)?.[1] ?? '';
      const opacity = Number(/fill-opacity="([\d.]+)"/.exec(tile)?.[1] ?? '1');
      // An opaque pastel tile glares on a dark grid
      expect(opacity).toBeLessThanOrEqual(0.5);
    }
  });

  it('maps every status to a built-in badge tone', () => {
    expect(STATUS_TONES).toEqual({
      Active: 'success',
      Remote: 'info',
      Onboarding: 'purple',
      'On Leave': 'warning',
    });
    for (const status of STATUSES) expect(STATUS_TONES[status]).toBeDefined();
  });

  for (const file of STATUS_FILES) {
    it(`${file}: renders status pills with .st-badge, not fixed pastels`, () => {
      const src = read(file);
      for (const hex of ['#dcfce7', '#dbeafe', '#f3e8ff', '#fef3c7', '#166534', '#1e40af']) {
        expect(src).not.toContain(hex);
      }
      expect(src).not.toMatch(/status-pill|statusColors|STATUS_PALETTE/);
      expect(src).toContain('st-badge');
      expect(src).toContain('STATUS_TONES');
    });
  }

  it('gives the vanilla detail card a toned .st-badge', () => {
    const card = buildDetailCard(
      {
        id: 1,
        name: 'Ada',
        role: 'Engineer',
        department: 'Engineering',
        team: 'Platform',
        level: 'L5',
        status: 'Onboarding',
        notes: '',
        salary: 100000,
        bonusPct: 10,
        rating: 4.5,
        performance: 80,
      } as never,
      'purple',
    );
    const badge = card.querySelector('.st-badge') as HTMLElement | null;
    expect(badge?.textContent).toBe('Onboarding');
    expect(badge?.dataset.tone).toBe('purple');
    expect(badge?.getAttribute('style') ?? '').toBe('');
  });
});
