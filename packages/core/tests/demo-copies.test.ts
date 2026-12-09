// @vitest-environment node
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEMO_SOURCE_DIRS,
  findDemoCopyMismatches,
  SHARED_DEMO_FILES,
} from '../../../scripts/check-demo-copies.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

describe('demo copies (scripts/check-demo-copies.mjs)', () => {
  const tempRoots: string[] = [];

  afterEach(() => {
    for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Copies the shared demo files of the real repo into a scratch root. */
  function scratchCopy(): string {
    const root = mkdtempSync(join(tmpdir(), 'stramien-demo-copies-'));
    tempRoots.push(root);
    for (const dir of DEMO_SOURCE_DIRS) {
      for (const file of SHARED_DEMO_FILES) {
        cpSync(join(repoRoot, dir, file), join(root, dir, file));
      }
    }
    return root;
  }

  it('the four demos ship byte-identical showcases.ts and demo-data.ts', () => {
    expect(findDemoCopyMismatches(repoRoot)).toEqual([]);
  });

  it('checks every demo app and both shared files', () => {
    expect(DEMO_SOURCE_DIRS).toEqual([
      'apps/demo-vanilla/src',
      'apps/demo-react/src',
      'apps/demo-vue/src',
      'apps/demo-angular/src/app',
    ]);
    expect(SHARED_DEMO_FILES).toEqual(['showcases.ts', 'demo-data.ts']);
  });

  it.each(
    DEMO_SOURCE_DIRS.slice(1).flatMap((dir: string) =>
      SHARED_DEMO_FILES.map((file: string) => [dir, file]),
    ),
  )('reports a one-byte change in %s/%s', (dir, file) => {
    const root = scratchCopy();
    const target = join(root, dir, file);
    writeFileSync(target, `${readFileSync(target, 'utf8')} `);

    const mismatches = findDemoCopyMismatches(root);
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]).toContain(`${dir}/${file}`);
  });

  it('reports a changed reference copy against every other demo', () => {
    const root = scratchCopy();
    const target = join(root, DEMO_SOURCE_DIRS[0], 'demo-data.ts');
    writeFileSync(target, readFileSync(target, 'utf8').replace('export', 'export '));

    const mismatches = findDemoCopyMismatches(root);
    expect(mismatches).toHaveLength(DEMO_SOURCE_DIRS.length - 1);
    expect(mismatches[0]).toMatch(/line \d+/);
  });

  it('reports a missing copy', () => {
    const root = scratchCopy();
    rmSync(join(root, 'apps/demo-vue/src/showcases.ts'));

    const mismatches = findDemoCopyMismatches(root);
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]).toContain('apps/demo-vue/src/showcases.ts');
    expect(mismatches[0]).toMatch(/missing/i);
  });
});
