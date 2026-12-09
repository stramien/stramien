import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { FormatCellValueOptions } from '../src/index.js';
import * as root from '../src/index.js';
import type { QuickFilterCache, RowModel } from '../src/internal.js';

// The engine's classes and private helpers are not public API: they live on the unstable
// `@stramien/core/internal` entry so a refactor of them is not a breaking change (finding C73).

const INTERNAL_NAMES = [
  'ColumnController',
  'RowModel',
  'SelectionController',
  'EventBus',
  'UndoRedoStack',
  'StramienGridCore',
  'sortRowNodes',
  'normalizeSelectionConfig',
  'DETAIL_COL_ID',
  'SELECTION_COL_ID',
  'buildQuickFilterHaystack',
  'parseQuickFilterTokens',
] as const;

// The value and filter helpers @stramien/charts builds on stay public
const PUBLIC_HELPERS = [
  'filterRowNodes',
  'getRawCellValue',
  'getFormattedCellValue',
  'matchesColumnFilter',
  'resolveColumnFilterType',
  'setFilterKey',
  'BLANK_SET_KEY',
] as const;

const corePkg = JSON.parse(
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../package.json'), 'utf8'),
) as {
  exports: Record<string, unknown>;
  scripts: { build: string };
};

// Variable specifiers keep a missing entry from failing the whole file at transform time
const INTERNAL_PATH = '../src/internal.js';
const importInternal = (): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ INTERNAL_PATH);

describe('public exports', () => {
  it.each(INTERNAL_NAMES)('the root entry does not export %s', (name) => {
    expect(Object.hasOwn(root, name)).toBe(false);
  });

  it.each(PUBLIC_HELPERS)('the root entry still exports %s', (name) => {
    expect(Object.hasOwn(root, name)).toBe(true);
  });

  it('the internal entry exports the type of RowModel.quickFilterCache', () => {
    // A type-only export: without it the bundled internal.d.ts names a type it does not
    // export, and `pnpm typecheck:tests` fails on this import
    expectTypeOf<RowModel<{ id: number }>['quickFilterCache']>().toEqualTypeOf<
      QuickFilterCache<{ id: number }>
    >();
  });

  it('the root entry exports the options type of getFormattedCellValue', () => {
    // A type-only export: `pnpm typecheck:tests` fails when it is missing
    expectTypeOf<FormatCellValueOptions>().toEqualTypeOf<
      NonNullable<Parameters<typeof root.getFormattedCellValue>[4]>
    >();
  });

  it('the internal entry exports every engine class and helper', async () => {
    const internal = await importInternal();
    for (const name of INTERNAL_NAMES) {
      expect(Object.hasOwn(internal, name), name).toBe(true);
    }
  });

  it('@stramien/core/internal resolves to the source internal entry under vitest', async () => {
    const specifier = '@stramien/core/internal';
    const viaAlias = await import(/* @vite-ignore */ specifier);
    const direct = await importInternal();
    expect(viaAlias.ColumnController).toBe(direct.ColumnController);
  });

  it('the package maps ./internal to built files and builds src/internal.ts', () => {
    expect(corePkg.exports['./internal']).toEqual({
      types: './dist/internal.d.ts',
      import: './dist/internal.js',
      default: './dist/internal.js',
    });
    expect(corePkg.scripts.build).toContain('src/internal.ts');
  });
});

// C77: `@stramien/core/modular` makes optional features opt-in. It exports createGridCore and
// the module objects instead of createGrid, and leaves out what pulls every module in.
const MODULAR_PATH = '../src/modular.js';
const importModular = (): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ MODULAR_PATH);

/** Names the modular entry must not export: createGrid and the engine's own classes. */
const NOT_MODULAR_NAMES = [...INTERNAL_NAMES, 'createGrid', 'GridCore', 'ALL_MODULES'] as const;

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '../src');

/** The names in the `export { … }` and `export type { … }` lists of a source file. */
function exportListNames(file: string): string[] {
  const source = readFileSync(resolve(srcDir, file), 'utf8');
  const names: string[] = [];
  for (const match of source.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const item of match[1]!.split(',')) {
      const name = item
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
        .pop();
      if (name) names.push(name);
    }
  }
  return names.sort();
}

describe('modular entry (C77)', () => {
  it('the package maps ./modular to built files and builds src/modular.ts', () => {
    expect(corePkg.exports['./modular']).toEqual({
      types: './dist/modular.d.ts',
      import: './dist/modular.js',
      default: './dist/modular.js',
    });
    expect(Object.keys(corePkg.exports['./modular'] as object)).toEqual([
      'types',
      'import',
      'default',
    ]);
    expect(corePkg.scripts.build).toContain('src/modular.ts');
  });

  it('exports createGridCore', async () => {
    const modular = await importModular();
    expect(typeof modular.createGridCore).toBe('function');
  });

  it.each(NOT_MODULAR_NAMES)('the modular entry does not export %s', async (name) => {
    const modular = await importModular();
    expect(Object.hasOwn(modular, name)).toBe(false);
  });

  it('exports the same values as the root entry, with createGridCore for createGrid', async () => {
    const modular = await importModular();
    const { ALL_MODULES } = await importInternal();
    const modules = ALL_MODULES as readonly unknown[];
    // The module objects are the modular entry's own exports
    const modularNames = Object.keys(modular).filter((name) => !modules.includes(modular[name]));
    const expected = Object.keys(root)
      .filter((name) => name !== 'createGrid')
      .concat('createGridCore');
    expect(modularNames.sort()).toEqual(expected.sort());
    for (const [name, value] of Object.entries(root)) {
      if (name !== 'createGrid') expect(modular[name], name).toBe(value);
    }
  });

  it('re-exports the same types and helpers as the root entry', async () => {
    const { ALL_MODULES } = await importInternal();
    const modular = await importModular();
    const moduleNames = Object.keys(modular).filter((name) =>
      (ALL_MODULES as readonly unknown[]).includes(modular[name]),
    );
    const expected = exportListNames('index.ts')
      .filter((name) => name !== 'createGrid')
      .concat(moduleNames)
      // The type of a modules list, which only createGridCore and the adapters' modular
      // entries take
      .concat('GridModule')
      .sort();
    expect(exportListNames('modular.ts')).toEqual(expected);
  });

  it('imports nothing that pulls in createGrid or the list of every module', () => {
    const source = readFileSync(resolve(srcDir, 'modular.ts'), 'utf8');
    const specifiers = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) {
      expect(specifier).not.toMatch(/^\.\/(index|internal)\.js$/);
      expect(specifier).not.toMatch(/(^|\/)create-grid\.js$/);
      // Module objects come from their own files under features/; the list of all of them does not
      expect(specifier).not.toMatch(/(^|\/)features\/all\.js$/);
    }
  });

  it('@stramien/core/modular resolves to the source modular entry under vitest', async () => {
    const specifier = '@stramien/core/modular';
    const viaAlias = await import(/* @vite-ignore */ specifier);
    const direct = await importModular();
    expect(viaAlias.createGridCore).toBe(direct.createGridCore);
  });

  it('the browser test config takes the source aliases, @stramien/core/modular included', () => {
    // Read as text: importing a vitest config loads esbuild, which does not run under jsdom
    const repoRoot = resolve(srcDir, '../../..');
    const base = readFileSync(resolve(repoRoot, 'vitest.config.ts'), 'utf8');
    const browser = readFileSync(resolve(repoRoot, 'vitest.browser.config.ts'), 'utf8');
    expect(base).toContain('find: /^@stramien\\/core\\/modular$/');
    expect(base).toContain("'./packages/core/src/modular.ts'");
    expect(browser).toContain('resolve: base.resolve');
  });
});
