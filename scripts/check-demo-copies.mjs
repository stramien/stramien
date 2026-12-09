#!/usr/bin/env node
/**
 * Checks that the four demo apps ship byte-identical copies of the shared
 * demo sources (`showcases.ts` and `demo-data.ts`).
 *
 * Usage: `node scripts/check-demo-copies.mjs [repo-root]`
 *
 * Exits 0 when every copy matches the vanilla demo's copy, and 1 (listing each
 * mismatch) otherwise. Edit the vanilla copy, then copy it over the others.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Source folders of the demo apps; the first one holds the reference copy. */
export const DEMO_SOURCE_DIRS = [
  'apps/demo-vanilla/src',
  'apps/demo-react/src',
  'apps/demo-vue/src',
  'apps/demo-angular/src/app',
];

/** Files that must be byte-identical in every demo source folder. */
export const SHARED_DEMO_FILES = ['showcases.ts', 'demo-data.ts'];

/**
 * Returns the 1-based line number of the first difference between two buffers.
 * @param {Buffer} a
 * @param {Buffer} b
 * @returns {number}
 */
function firstDifferingLine(a, b) {
  const length = Math.min(a.length, b.length);
  let line = 1;
  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return line;
    if (a[i] === 0x0a) line++;
  }
  return line;
}

/**
 * Compares every demo's copy of the shared files against the reference copy.
 * @param {string} root Repository root.
 * @returns {string[]} One human-readable message per mismatch; empty when all copies match.
 */
export function findDemoCopyMismatches(root) {
  const [referenceDir, ...otherDirs] = DEMO_SOURCE_DIRS;
  const mismatches = [];
  for (const file of SHARED_DEMO_FILES) {
    const referencePath = `${referenceDir}/${file}`;
    if (!existsSync(join(root, referencePath))) {
      mismatches.push(`${referencePath} is missing (reference copy)`);
      continue;
    }
    const reference = readFileSync(join(root, referencePath));
    for (const dir of otherDirs) {
      const copyPath = `${dir}/${file}`;
      if (!existsSync(join(root, copyPath))) {
        mismatches.push(`${copyPath} is missing`);
        continue;
      }
      const copy = readFileSync(join(root, copyPath));
      if (!copy.equals(reference)) {
        const line = firstDifferingLine(reference, copy);
        mismatches.push(
          `${copyPath} differs from ${referencePath} (first difference at line ${line})`,
        );
      }
    }
  }
  return mismatches;
}

// Node resolves symlinks in import.meta.url but not in argv[1], so compare real paths.
const invokedDirectly =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
  const mismatches = findDemoCopyMismatches(root);
  if (mismatches.length > 0) {
    console.error('Demo copies are out of sync:');
    for (const message of mismatches) console.error(`  - ${message}`);
    console.error(
      `Edit ${DEMO_SOURCE_DIRS[0]}/<file>, then copy it over the other demos so all copies match.`,
    );
    process.exit(1);
  }
  console.log(
    `Demo copies match: ${SHARED_DEMO_FILES.join(', ')} across ${DEMO_SOURCE_DIRS.length} demos.`,
  );
}
