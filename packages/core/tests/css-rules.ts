/**
 * Reading the grid's stylesheet in tests that check its rules without a browser (jsdom does not
 * apply CSS). The sheet is read as it is published (`scripts/bundle-css.mjs` inlines the parts
 * of `st-grid.css`) and parsed into plain rules with the at-rules around each. A small parser,
 * enough for this stylesheet: no strings with braces, no nested style rules.
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleCss } from '../../../scripts/bundle-css.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** Path of the grid's stylesheet entry. */
export const GRID_CSS_PATH = resolve(here, '../src/styles/st-grid.css');

/** `text` without its comments. */
export const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');

/** The grid's stylesheet as published (its parts inlined), without comments. */
export const gridCss = (): string => stripComments(bundleCss(GRID_CSS_PATH));

/** A style rule and the at-rules it sits in. */
export interface Rule {
  /** The selector list as written, whitespace collapsed. */
  prelude: string;
  /** Top-level selectors (commas inside `:is()`, `:not()` or `:has()` do not split). */
  selectors: string[];
  body: string;
  /** Preludes of the enclosing at-rules (`@layer`, `@media`, `@supports`, `@keyframes`). */
  ancestors: string[];
}

/** `s` split at the commas outside parentheses, each part trimmed. */
export function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** Index of the `}` that closes the `{` at `open`. */
export function matchingBrace(source: string, open: number): number {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  throw new Error('unbalanced braces in the stylesheet');
}

/** Every style rule of `source` (without comments), in source order. */
export function parseRules(source: string): Rule[] {
  const rules: Rule[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      const prelude = source.slice(start, i).trim().replace(/\s+/g, ' ');
      const close = matchingBrace(source, i);
      const inner = source.slice(i + 1, close);
      if (prelude.startsWith('@') || inner.includes('{')) {
        stack.push(prelude);
        start = i + 1;
        continue;
      }
      rules.push({
        prelude,
        selectors: splitTopLevel(prelude),
        body: inner,
        ancestors: [...stack],
      });
      i = close;
      start = i + 1;
    } else if (ch === '}') {
      stack.pop();
      start = i + 1;
    } else if (ch === ';' && stack.length === 0) {
      start = i + 1;
    }
  }
  return rules;
}

/** The declarations of a rule body in order, values with whitespace collapsed; repeats kept. */
export function declarationList(body: string): [string, string][] {
  const out: [string, string][] = [];
  for (const part of body.split(/;(?![^(]*\))/)) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    out.push([
      part.slice(0, colon).trim(),
      part
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, ' '),
    ]);
  }
  return out;
}

/** The declarations of a rule body by property; a repeated property keeps its last value. */
export const declarations = (body: string): Map<string, string> => new Map(declarationList(body));

/** The rule sits in no layer, in `stramien.base` or in `stramien.theme`: 2, 0 or 1. */
export function layerRank(r: Rule): number {
  const layer = r.ancestors.find((a) => a.startsWith('@layer'));
  if (!layer) return 2;
  return layer.includes('stramien.theme') ? 1 : 0;
}

/**
 * Specificity of one selector as [ids, classes, types]. `:where()` counts nothing; `:is(x)`,
 * `:not(x)` and `:has(x)` count as `x` (one argument, no nesting). Throws on any other
 * parenthesised part rather than guess.
 */
export function specificity(selector: string): [number, number, number] {
  const plain = selector
    .replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '')
    .replace(/:(has|not|is)\(([^()]*)\)/g, ' $2 ');
  if (plain.includes('(')) throw new Error(`specificity() does not handle ${selector}`);
  const s = plain.replace(/\[[^\]]*\]/g, ' .attr ');
  const ids = (s.match(/#[\w-]+/g) ?? []).length;
  const classes =
    (s.match(/\.[\w-]+/g) ?? []).length + (s.match(/(^|[^:]):(?!:)[\w-]+/g) ?? []).length;
  const types =
    (s.match(/::[\w-]+/g) ?? []).length + (s.match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return [ids, classes, types];
}

/** Compares two specificities (or other number tuples) left to right. */
export function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}
