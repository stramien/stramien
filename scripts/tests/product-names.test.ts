// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Stramien's code and docs describe Stramien on its own terms and do not name other data grid
// products (AGENTS.md, "Commits and releases"). Option names that other grids use, such as
// domLayout, may appear; the product name may not.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const FORBIDDEN = /\bag[ _-]?grid\b/i;

/** The repository's tracked files, as git lists them. */
function trackedFiles(): string[] {
  return execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
}

describe('product names', () => {
  it('the pattern finds the name in its spellings, and not inside other words', () => {
    // Built from parts, so this file does not spell the name itself
    const spellings = [' ', '-', '', '_'].map((sep) => `ag${sep}grid`);
    for (const text of [...spellings, ...spellings.map((s) => s.toUpperCase())]) {
      expect(FORBIDDEN.test(text), text).toBe(true);
    }
    for (const text of ['rowDragGrid', 'dragGridPort', 'a grid']) {
      expect(FORBIDDEN.test(text), text).toBe(false);
    }
  });

  it('no tracked file names another data grid product', () => {
    const hits: string[] = [];
    for (const file of trackedFiles()) {
      if (FORBIDDEN.test(file)) hits.push(file);
      let text: string;
      try {
        text = readFileSync(resolve(repoRoot, file), 'utf8');
      } catch {
        continue; // deleted in the working tree
      }
      if (text.includes('\0')) continue; // binary
      text.split('\n').forEach((line, i) => {
        if (FORBIDDEN.test(line)) hits.push(`${file}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
