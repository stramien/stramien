#!/usr/bin/env node
/**
 * Keeps source files small: fails when a file under packages/<package>/src grows past
 * MAX_LINES lines.
 *
 * Files that were already longer when the check was added are listed in
 * scripts/file-size-baseline.json with the most lines each may have. That list is a ratchet:
 * - a listed file may not grow past its number;
 * - when a listed file shrinks, its number must come down with it (run with `--update`), so it
 *   cannot grow back;
 * - `--update` only lowers numbers and drops files that are back under MAX_LINES. It never
 *   raises a number or adds a file: split the file instead (see CONTRIBUTING.md, Architecture).
 *
 * Usage: `node scripts/check-file-size.mjs [--update] [repo-root]`
 */
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most lines a source file may have, unless the baseline lists it. */
export const MAX_LINES = 800;

/** Extensions of the files the check counts. */
export const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.vue', '.css'];

/** Where the baseline lives, relative to the repository root. */
export const BASELINE_PATH = 'scripts/file-size-baseline.json';

/**
 * Counts the lines of a text, as `wc -l` does plus a last line without a newline.
 * @param {string} text
 * @returns {number}
 */
export function countLines(text) {
  if (text.length === 0) return 0;
  let lines = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) lines++;
  return text.endsWith('\n') ? lines : lines + 1;
}

/**
 * Lists every source file under packages/<package>/src with its line count.
 * @param {string} root Repository root.
 * @returns {Map<string, number>} Repository-relative path (with forward slashes) to lines.
 */
export function measureSourceFiles(root) {
  const sizes = new Map();
  const packagesDir = join(root, 'packages');
  if (!existsSync(packagesDir)) return sizes;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
        sizes.set(
          relative(root, path).split(sep).join('/'),
          countLines(readFileSync(path, 'utf8')),
        );
      }
    }
  };
  for (const pkg of readdirSync(packagesDir, { withFileTypes: true })) {
    const src = join(packagesDir, pkg.name, 'src');
    if (pkg.isDirectory() && existsSync(src)) walk(src);
  }
  return sizes;
}

/**
 * Compares the measured files with the limit and the baseline.
 * @param {Map<string, number>} sizes From measureSourceFiles.
 * @param {Record<string, number>} baseline Path to the most lines that file may have.
 * @param {number} [maxLines]
 * @returns {{ errors: string[], updated: Record<string, number> }} One message per problem,
 *   and the baseline with every number lowered to the file's size (what `--update` writes).
 */
export function checkFileSizes(sizes, baseline, maxLines = MAX_LINES) {
  const errors = [];
  const updated = {};
  for (const [path, lines] of [...sizes].sort(([a], [b]) => a.localeCompare(b))) {
    const ceiling = baseline[path];
    if (ceiling === undefined) {
      if (lines > maxLines) {
        errors.push(
          `${path} has ${lines} lines, over the ${maxLines}-line limit. Split it into modules.`,
        );
      }
      continue;
    }
    if (lines > ceiling) {
      errors.push(
        `${path} grew to ${lines} lines; the baseline allows ${ceiling}. Move code out of it instead of adding to it.`,
      );
      updated[path] = ceiling;
    } else if (lines > maxLines) {
      updated[path] = lines;
      if (lines < ceiling) {
        errors.push(
          `${path} shrank from ${ceiling} to ${lines} lines. Run \`pnpm check:file-size --update\` to lower its baseline.`,
        );
      }
    } else {
      errors.push(
        `${path} is back under ${maxLines} lines. Run \`pnpm check:file-size --update\` to drop it from the baseline.`,
      );
    }
  }
  for (const path of Object.keys(baseline)) {
    if (!sizes.has(path)) {
      errors.push(
        `${path} is in the baseline but no longer exists. Run \`pnpm check:file-size --update\` to drop it.`,
      );
    }
  }
  return { errors, updated };
}

// Node resolves symlinks in import.meta.url but not in argv[1], so compare real paths.
const invokedDirectly =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const args = process.argv.slice(2);
  const update = args.includes('--update');
  const rootArg = args.find((arg) => arg !== '--update');
  const root = resolve(rootArg ?? fileURLToPath(new URL('..', import.meta.url)));
  const baselineFile = join(root, BASELINE_PATH);
  const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {};
  const sizes = measureSourceFiles(root);
  const { errors, updated } = checkFileSizes(sizes, baseline);
  if (update) {
    writeFileSync(baselineFile, `${JSON.stringify(updated, null, 2)}\n`);
    console.log(`Wrote ${BASELINE_PATH} (${Object.keys(updated).length} files).`);
    const left = checkFileSizes(sizes, updated).errors;
    for (const message of left) console.error(`  - ${message}`);
    process.exit(left.length > 0 ? 1 : 0);
  }
  if (errors.length > 0) {
    console.error('Source file size check failed:');
    for (const message of errors) console.error(`  - ${message}`);
    process.exit(1);
  }
  console.log(
    `Source file sizes OK: ${sizes.size} files, ${Object.keys(baseline).length} on the baseline, limit ${MAX_LINES} lines.`,
  );
}
