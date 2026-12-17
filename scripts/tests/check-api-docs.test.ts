// @vitest-environment node
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  docSection,
  documentedNames,
  findMissingApiDocs,
  interfaceKeys,
} from '../check-api-docs.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('interfaceKeys', () => {
  it('reads the top-level keys, not those of nested types, callbacks or comments', () => {
    const source = `
export interface Other { nope: string }
/** A comment with { braces: true } */
export interface Opts<TData = Record<string, unknown>> extends Base {
  /** \`inComment: x\` and a brace { */
  rowData?: TData[];
  // lineComment: never
  nested?: { inner: number; deeper?: { deepest: string } };
  onThing?: (event: { api: unknown }) => void;
  readonly frozen: 'a:b' | "c{d";
  method(params: { x: number }): string;
  generic?: Map<string, { key: number }>;
  arrow?: (a: number) => { result: string };
}
`;
    expect(interfaceKeys(source, 'Opts')).toEqual([
      'rowData',
      'nested',
      'onThing',
      'frozen',
      'method',
      'generic',
      'arrow',
    ]);
  });

  it('throws for an interface it cannot find or read', () => {
    expect(() => interfaceKeys('export interface A { x: 1 }', 'B')).toThrow(/not found/);
    expect(() => interfaceKeys('export interface A {}', 'A')).toThrow(/no keys/);
  });
});

describe('documentedNames', () => {
  it('takes the code spans of the first cell of each table row only', () => {
    const section = [
      'Text that names `mentioned` in passing.',
      '| Option | Type | Description |',
      '| --- | --- | --- |',
      '| `width` / `minWidth` | `number` | Uses `notAKey` here. |',
      '| `isFoo` / `doesBar` | `() => boolean` | … |',
    ].join('\n');
    const names = documentedNames(section);
    expect([...names].sort()).toEqual(['doesBar', 'isFoo', 'minWidth', 'width']);
  });
});

describe('docSection', () => {
  it('stops at the next level-two heading', () => {
    const markdown = '## A\n| `a` |\n### Sub\n| `b` |\n## B\n| `c` |';
    expect(documentedNames(docSection(markdown, 'A'))).toEqual(new Set(['a', 'b']));
  });
});

describe('packages/core/docs/api.md', () => {
  it('documents every GridOptions and ColDef key of types.ts', () => {
    expect(findMissingApiDocs(repoRoot)).toEqual([]);
  });
});
