import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * jsdom cannot evaluate light-dark(), prefers-color-scheme or the reversed layer order for
 * !important, so these tests check the shape of st-grid.css itself. The real-browser check
 * (a forced `color-scheme: only light` under OS dark keeps light popovers) is done separately.
 */
const here = dirname(fileURLToPath(import.meta.url));
const raw = readFileSync(resolve(here, '../src/styles/st-grid.css'), 'utf8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');

/** The body (between the braces) of the block whose prelude starts at `start`. */
function blockBody(source: string, start: number): { body: string; end: number } {
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return { body: source.slice(open + 1, i), end: i };
    }
  }
  throw new Error('unbalanced braces in st-grid.css');
}

/** Every `@supports not (color: light-dark(...))` block body. */
function supportsNotLightDarkBodies(): string[] {
  const bodies: string[] = [];
  const re = /@supports\s+not\s*\(\s*color\s*:\s*light-dark\(/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const { body, end } = blockBody(css, m.index);
    bodies.push(body);
    re.lastIndex = end;
  }
  return bodies;
}

/** Each `selector { ... }` rule that holds an !important declaration, flattened. */
function importantDeclarations(): { selector: string; decl: string }[] {
  const out: { selector: string; decl: string }[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const selector = m[1]!.trim().replace(/\s+/g, ' ');
    for (const decl of m[2]!.split(';')) {
      if (decl.includes('!important')) out.push({ selector, decl: decl.trim() });
    }
  }
  return out;
}

describe('theme cascade (C108)', () => {
  it('puts the OS-dark fallback inside @supports not (light-dark())', () => {
    const media = [...css.matchAll(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/g)];
    expect(media.length).toBeGreaterThan(0);
    const fallbacks = supportsNotLightDarkBodies();
    for (const m of media) {
      const { body } = blockBody(css, m.index ?? 0);
      // The media block that pins tokens to their -dark values must only exist where
      // light-dark() is missing; otherwise its higher specificity beats the light-dark() rule.
      if (!body.includes('var(--st-bg-dark)')) continue;
      expect(fallbacks.some((f) => f.includes(body))).toBe(true);
    }
  });

  it('keeps the light-dark() token rule unconditional on the OS scheme', () => {
    const at = css.search(/@supports\s*\(\s*color\s*:\s*light-dark\(/);
    expect(at).toBeGreaterThan(-1);
    const { body } = blockBody(css, at);
    expect(body).toContain('--st-bg: light-dark(var(--st-bg-light), var(--st-bg-dark))');
    const before = css.slice(0, at);
    // Not nested inside a prefers-color-scheme media query.
    const lastMedia = before.lastIndexOf('@media');
    if (lastMedia > -1) {
      expect(blockBody(css, lastMedia).end).toBeLessThan(at);
    }
  });
});

describe('overridable !important rules (C112)', () => {
  /*
   * Layered !important beats unlayered app !important, so a themable value behind
   * !important must come from a custom property. These remaining rules are structural
   * (beat inline sizes, `hidden`, the drag cursor) and are not meant to be themed.
   */
  const structural: { selector: string; decl: string }[] = [
    { selector: '.st-grid [hidden]', decl: 'display: none !important' },
    {
      selector:
        '.st-grid.st-card-layout > :where(.st-main) > :where(.st-grid-surface) > :where(.st-body-viewport) > :where(.st-body-center) > .st-body-center-inner',
      decl: 'width: 100% !important',
    },
    {
      selector:
        '.st-grid.st-card-layout > :where(.st-main) > :where(.st-grid-surface) > .st-body-viewport > :where(:not(.st-detail-row)) .st-cell',
      decl: 'width: auto !important',
    },
    {
      selector:
        '.st-grid.st-card-gallery > :where(.st-main) > :where(.st-grid-surface) > :where(.st-body-viewport) > :where(:not(.st-detail-row)) .st-card-image .st-image',
      decl: 'width: 100% !important',
    },
    {
      selector:
        '.st-grid.st-card-gallery > :where(.st-main) > :where(.st-grid-surface) > :where(.st-body-viewport) > :where(:not(.st-detail-row)) .st-card-image .st-image',
      decl: 'height: 100% !important',
    },
    { selector: '.st-grid.st-row-dragging-active', decl: 'cursor: grabbing !important' },
    // Print drops the inline virtual-scroll padding (C121)
    {
      selector: '.st-body-left, .st-body-center-inner, .st-body-right',
      decl: 'padding-block: 0 !important',
    },
    // Print lifts the inline maxHeight of heightMode 'content'
    {
      selector: '.st-grid, .st-grid[data-st-page-scroll]',
      decl: 'max-height: none !important',
    },
  ];
  const isStructural = (d: { selector: string; decl: string }) =>
    structural.some((s) => d.selector.startsWith(s.selector) && d.decl === s.decl);

  it('every other !important value reads a --st- custom property', () => {
    const offenders = importantDeclarations().filter(
      (d) => !isStructural(d) && !d.decl.includes('var(--st-'),
    );
    expect(offenders).toEqual([]);
  });

  it('colours the invalid editor from --st-danger', () => {
    const invalid = importantDeclarations().find(
      (d) => d.selector === '.st-cell-editor-invalid' && d.decl.startsWith('border-color'),
    );
    expect(invalid?.decl).toBe('border-color: var(--st-danger) !important');
    // The custom-editor outline follows the same token instead of a hard-coded red.
    const custom = /\.st-cell-editor-custom\.st-cell-editor-invalid\s*\{([^}]*)\}/.exec(css);
    expect(custom?.[1]).toMatch(/outline:\s*2px solid var\(--st-danger\)/);
  });

  it('sizes list-card pictures from --st-card-image-size', () => {
    const decls = importantDeclarations().filter(
      (d) =>
        d.selector ===
        '.st-grid.st-card-layout > :where(.st-main) > :where(.st-grid-surface) > :where(.st-body-viewport) > :where(:not(.st-detail-row)) .st-card-image .st-image',
    );
    expect(decls.map((d) => d.decl)).toEqual([
      'width: var(--st-card-image-size, 76px) !important',
      'height: var(--st-card-image-size, 76px) !important',
    ]);
  });
});
