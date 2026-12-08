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
