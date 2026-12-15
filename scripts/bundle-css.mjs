#!/usr/bin/env node
/**
 * Joins a stylesheet and the parts it imports into one file: each `@import './part.css';` line
 * is replaced by that file's text, in place, so the parts keep their cascade order. Parts may
 * import parts of their own. Only relative imports on a line of their own are inlined; any
 * other `@import` (a URL, a `layer()` or media condition) is an error, as the published sheet
 * must not load anything.
 *
 * Usage: `node scripts/bundle-css.mjs <entry.css> <out.css>`
 *
 * The packages' builds write their published stylesheet with it, and the tests that read a
 * stylesheet's text read it through `bundleCss`, so they see what is published.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const IMPORT_LINE = /^@import\s+(['"])(\.{1,2}\/[^'"]+\.css)\1\s*;[ \t]*$/;

/**
 * The text of `entry` with every relative `@import` line replaced by the imported file's text.
 * @param {string} entry Path of the stylesheet.
 * @param {readonly string[]} [chain] The files importing this one, to catch a cycle.
 * @returns {string}
 */
export function bundleCss(entry, chain = []) {
  const file = resolve(entry);
  if (chain.includes(file)) {
    throw new Error(`bundle-css: ${file} imports itself through ${chain.join(' -> ')}`);
  }
  const lines = readFileSync(file, 'utf8').split('\n');
  return lines
    .map((line) => {
      if (!line.startsWith('@import')) return line;
      const m = IMPORT_LINE.exec(line);
      if (!m) throw new Error(`bundle-css: cannot inline "${line}" in ${file}`);
      // A part ends with a newline; the import line had none of its own
      return bundleCss(resolve(dirname(file), m[2]), [...chain, file]).replace(/\n$/, '');
    })
    .join('\n');
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const [entry, out] = process.argv.slice(2);
  if (!entry || !out) {
    console.error('Usage: node scripts/bundle-css.mjs <entry.css> <out.css>');
    process.exit(1);
  }
  writeFileSync(out, bundleCss(entry));
}
