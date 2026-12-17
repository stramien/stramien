// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  anchorsOf,
  checkPackageDocs,
  headingSlug,
  linksOf,
  REQUIRED_DOCS,
} from '../check-package-docs.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('headingSlug and anchorsOf', () => {
  it('make the anchors GitHub and npm make', () => {
    expect(headingSlug('13. Row heights and scrolling')).toBe('13-row-heights-and-scrolling');
    expect(headingSlug('Using Stramien with Tailwind CSS (or another CSS reset)')).toBe(
      'using-stramien-with-tailwind-css-or-another-css-reset',
    );
    expect(headingSlug('Light, dark & compact modes')).toBe('light-dark--compact-modes');
    expect(headingSlug('4. Master–detail rows')).toBe('4-masterdetail-rows');
  });

  it('drops backticks, numbers repeated headings and skips code blocks', () => {
    const anchors = anchorsOf(
      '# `GridOptions<TData>`\n## Usage\n```md\n## Not a heading\n```\n## Usage\n',
    );
    expect([...anchors]).toEqual(['gridoptionstdata', 'usage', 'usage-1']);
  });
});

describe('linksOf', () => {
  it('reads link targets outside code', () => {
    const md =
      'See [a](./a.md#x) and [b](<b c.md> "title").\n`[no](no.md)`\n```\n[no](no.md)\n```\n';
    expect(linksOf(md)).toEqual(['./a.md#x', 'b c.md']);
  });
});

describe('checkPackageDocs', () => {
  let scope: string | undefined;
  afterEach(() => {
    if (scope) rmSync(scope, { recursive: true, force: true });
    scope = undefined;
  });

  /** A scratch node_modules/@stramien with every required file, plus `files` (path to text). */
  function scratch(files: Record<string, string>): string {
    scope = mkdtempSync(join(tmpdir(), 'stramien-docs-'));
    const all: Record<string, string> = {};
    for (const [pkg, required] of Object.entries(REQUIRED_DOCS)) {
      for (const file of required) all[`${pkg}/${file}`] = '# Title\n';
    }
    Object.assign(all, files);
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(scope, path)), { recursive: true });
      writeFileSync(join(scope, path), text);
    }
    return scope;
  }

  it('passes links to files and headings in the same and in other packages', () => {
    const dir = scratch({
      'core/docs/guides.md': '# Guides\n## 1. Editing\nSee [api](./api.md#title).\n',
      'react/README.md':
        '[Editing](../core/docs/guides.md#1-editing) [top](#title) [x](https://example.com)\n# Title\n',
    });
    expect(checkPackageDocs(dir)).toEqual([]);
  });

  it('reports a missing file, a missing heading, a link out of the packages and a repository link', () => {
    const dir = scratch({
      'core/README.md': [
        '# Title',
        '[gone](./docs/gone.md)',
        '[heading](./docs/guides.md#nope)',
        '[out](../../package.json)',
        '[repo](https://github.com/stramien/stramien/blob/main/docs/guides.md)',
      ].join('\n'),
    });
    rmSync(join(dir, 'vue/llms.txt'));
    expect(checkPackageDocs(dir)).toEqual([
      '@stramien/core/README.md: ./docs/gone.md points at a file that is not there',
      '@stramien/core/README.md: ./docs/guides.md#nope points at a heading that is not there',
      '@stramien/core/README.md: ../../package.json leaves the @stramien packages',
      '@stramien/core/README.md: https://github.com/stramien/stramien/blob/main/docs/guides.md points at the repository; link the file in the package',
      '@stramien/vue: llms.txt is missing',
    ]);
  });

  it('finds no broken links in the docs of the packages in the repository', () => {
    // The published tarballs are checked by check-packages.mjs; this catches a broken link
    // while editing, before a build
    expect(checkPackageDocs(join(repoRoot, 'packages'), { requireFiles: false })).toEqual([]);
  });
});
