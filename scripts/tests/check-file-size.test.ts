// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BASELINE_PATH,
  checkFileSizes,
  countLines,
  MAX_LINES,
  measureSourceFiles,
} from '../check-file-size.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('countLines', () => {
  it('counts a last line without a newline', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\n')).toBe(1);
    expect(countLines('a\nb')).toBe(2);
    expect(countLines('a\nb\n')).toBe(2);
  });
});

describe('checkFileSizes', () => {
  const sizes = (entries: Record<string, number>) => new Map(Object.entries(entries));

  it('passes files under the limit and baseline files at their number', () => {
    const result = checkFileSizes(sizes({ 'a.ts': 10, 'big.ts': 900 }), { 'big.ts': 900 }, 800);
    expect(result.errors).toEqual([]);
    expect(result.updated).toEqual({ 'big.ts': 900 });
  });

  it('fails a new file over the limit', () => {
    const { errors, updated } = checkFileSizes(sizes({ 'new.ts': 801 }), {}, 800);
    expect(errors).toEqual([expect.stringContaining('new.ts has 801 lines')]);
    // --update never adds a file
    expect(updated).toEqual({});
  });

  it('fails a baseline file that grew, and --update keeps its number', () => {
    const { errors, updated } = checkFileSizes(sizes({ 'big.ts': 950 }), { 'big.ts': 900 }, 800);
    expect(errors).toEqual([expect.stringContaining('big.ts grew to 950 lines')]);
    expect(updated).toEqual({ 'big.ts': 900 });
  });

  it('fails a baseline file that shrank until --update lowers its number', () => {
    const { errors, updated } = checkFileSizes(sizes({ 'big.ts': 850 }), { 'big.ts': 900 }, 800);
    expect(errors).toEqual([expect.stringContaining('shrank from 900 to 850')]);
    expect(updated).toEqual({ 'big.ts': 850 });
    expect(checkFileSizes(sizes({ 'big.ts': 850 }), updated, 800).errors).toEqual([]);
  });

  it('drops baseline files that are back under the limit or gone', () => {
    const { errors, updated } = checkFileSizes(
      sizes({ 'small.ts': 700 }),
      { 'small.ts': 900, 'gone.ts': 900 },
      800,
    );
    expect(errors).toHaveLength(2);
    expect(updated).toEqual({});
  });
});

describe('the repository', () => {
  it('measures only files under packages/*/src', () => {
    const paths = [...measureSourceFiles(repoRoot).keys()];
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => /^packages\/[^/]+\/src\//.test(path))).toBe(true);
    expect(paths).toContain('packages/core/src/index.ts');
  });

  // Only growth fails here; a file that shrank is left to `pnpm check:file-size` in CI, so a
  // split in progress does not break `pnpm test`
  it('has no source file over the limit or its baseline', () => {
    const file = join(repoRoot, BASELINE_PATH);
    expect(existsSync(file)).toBe(true);
    const baseline = JSON.parse(readFileSync(file, 'utf8'));
    const { errors } = checkFileSizes(measureSourceFiles(repoRoot), baseline, MAX_LINES);
    expect(errors.filter((message) => / grew to | has \d+ lines/.test(message))).toEqual([]);
  });
});
