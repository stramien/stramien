#!/usr/bin/env node
/**
 * Checks that packages/core/docs/api.md documents every `GridOptions` and `ColDef` key that
 * packages/core/src/api/types.ts declares.
 *
 * Usage: `node scripts/check-api-docs.mjs [repo-root]`
 *
 * A key counts as documented when a table row in the section of its interface
 * names it in backticks in its first cell: the `GridOptions<TData>` section for
 * options, the `ColDef<TData, TValue>` section for column properties. A mention
 * in running text does not count. Event callbacks (`onCellClicked`, …) count as
 * documented when the Events table has a row for their event (`cellClicked`).
 *
 * Exits 0 when nothing is missing, and 1 (listing each missing key) otherwise.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES_PATH = 'packages/core/src/api/types.ts';
export const DOCS_PATH = 'packages/core/docs/api.md';

/**
 * Blanks out comments and string literals, keeping line breaks and offsets, so
 * braces inside them do not count.
 * @param {string} source
 * @returns {string}
 */
function stripCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  while (i < source.length) {
    const two = source.slice(i, i + 2);
    if (two === '/*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += blank(source.slice(i, stop));
      i = stop;
    } else if (two === '//') {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? source.length : end;
      out += blank(source.slice(i, stop));
      i = stop;
    } else if (source[i] === "'" || source[i] === '"' || source[i] === '`') {
      const quote = source[i];
      let j = i + 1;
      while (j < source.length && source[j] !== quote) {
        if (source[j] === '\\') j++;
        j++;
      }
      out += quote + blank(source.slice(i + 1, j)) + (j < source.length ? quote : '');
      i = j + 1;
    } else {
      out += source[i];
      i++;
    }
  }
  return out;
}

/**
 * Returns the top-level property names of `export interface <name>` in a
 * TypeScript source, in declaration order.
 * @param {string} source
 * @param {string} name
 * @returns {string[]}
 */
export function interfaceKeys(source, name) {
  const code = stripCommentsAndStrings(source);
  const header = new RegExp(`export interface ${name}\\b[^{]*\\{`).exec(code);
  if (!header) throw new Error(`interface ${name} not found`);
  const keys = [];
  let depth = 1;
  let i = header.index + header[0].length;
  let lineStart = i;
  // A key is an identifier alone on its line before `:` (property) or `(` / `<` (method)
  const keyBefore = (end) => {
    const match = /^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)\??\s*$/.exec(code.slice(lineStart, end));
    if (match) keys.push(match[1]);
  };
  for (; i < code.length && depth > 0; i++) {
    const ch = code[i];
    if (ch === '{' || ch === '(' || ch === '[' || ch === '<') {
      if (depth === 1 && (ch === '(' || ch === '<')) keyBefore(i);
      depth++;
    } else if (ch === '}' || ch === ')' || ch === ']' || ch === '>') {
      if (ch === '>' && code[i - 1] === '=') continue; // arrow `=>`
      depth--;
    } else if (ch === '\n') {
      lineStart = i + 1;
    } else if (ch === ':' && depth === 1) {
      keyBefore(i);
    }
  }
  if (keys.length === 0) throw new Error(`interface ${name} has no keys the parser could read`);
  return keys;
}

/**
 * Returns the text of the api.md section that starts at the `## ` heading
 * containing `title`, up to the next `## ` heading.
 * @param {string} markdown
 * @param {string} title
 * @returns {string}
 */
export function docSection(markdown, title) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.startsWith('## ') && line.includes(title));
  if (start === -1) throw new Error(`section "${title}" not found in ${DOCS_PATH}`);
  let end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  if (end === -1) end = lines.length;
  return lines.slice(start, end).join('\n');
}

/**
 * Returns the names a section's tables document: every inline-code span in the
 * first cell of a table row (`| \`width\` / \`minWidth\` | …` gives both).
 * @param {string} section
 * @returns {Set<string>}
 */
export function documentedNames(section) {
  const names = new Set();
  for (const line of section.split('\n')) {
    const row = /^\|([^|]*)\|/.exec(line);
    if (!row) continue;
    for (const span of row[1].matchAll(/`([A-Za-z_$][\w$]*)/g)) names.add(span[1]);
  }
  return names;
}

/**
 * Lists the `GridOptions` and `ColDef` keys that api.md does not document.
 * @param {string} root Repository root.
 * @returns {string[]} One message per missing key; empty when all are documented.
 */
export function findMissingApiDocs(root) {
  const source = readFileSync(join(root, TYPES_PATH), 'utf8');
  const markdown = readFileSync(join(root, DOCS_PATH), 'utf8');
  const options = documentedNames(docSection(markdown, '`GridOptions<TData>`'));
  const colDef = documentedNames(docSection(markdown, '`ColDef<TData, TValue>`'));
  const events = documentedNames(docSection(markdown, 'Events'));
  const missing = [];
  for (const key of interfaceKeys(source, 'GridOptions')) {
    if (options.has(key)) continue;
    const event = /^on[A-Z]/.test(key) ? key[2].toLowerCase() + key.slice(3) : null;
    if (event && events.has(event)) continue;
    missing.push(`GridOptions.${key}`);
  }
  for (const key of interfaceKeys(source, 'ColDef')) {
    if (!colDef.has(key)) missing.push(`ColDef.${key}`);
  }
  return missing;
}

// Node resolves symlinks in import.meta.url but not in argv[1], so compare real paths.
const invokedDirectly =
  process.argv[1] !== undefined &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
  const missing = findMissingApiDocs(root);
  if (missing.length > 0) {
    console.error(`${DOCS_PATH} does not document these keys from ${TYPES_PATH}:`);
    for (const key of missing) console.error(`  - ${key}`);
    console.error(
      'Add a row for each to the GridOptions or ColDef table (or the Events table for on<Event> callbacks).',
    );
    process.exit(1);
  }
  console.log(`${DOCS_PATH} documents every GridOptions and ColDef key.`);
}
