// @vitest-environment node
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * tooling-05 (C123): the tests are typechecked by the root tsconfig.test.json
 * (`pnpm typecheck:tests`), which `pnpm typecheck` (and so CI) runs. These checks cover the setup:
 * that every package's tests are in the program, that the program has no environment errors
 * (missing node, vitest or library declarations), which would bury the real errors, and that it
 * has no type errors at all.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const configPath = resolve(root, 'tsconfig.test.json');

/** Cannot find module, missing node globals, untyped module, missing type reference. */
const ENVIRONMENT_CODES = new Set([2307, 2591, 2580, 7016, 2688]);

let program: ts.Program | undefined;
let configErrors: readonly ts.Diagnostic[] = [];

function format(diags: readonly ts.Diagnostic[]): string[] {
  return diags.map((d) => {
    const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
    if (!d.file || d.start === undefined) return `TS${d.code}: ${msg}`;
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    const file = d.file.fileName.slice(root.length + 1);
    return `${file}(${line + 1},${character + 1}) TS${d.code}: ${msg}`;
  });
}

beforeAll(() => {
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  if (read.error) {
    configErrors = [read.error];
    return;
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, root, undefined, configPath);
  configErrors = parsed.errors;
  program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options });
}, 120_000);

describe('typecheck:tests setup (C123)', () => {
  it('has a typecheck:tests script that typecheck runs', () => {
    const pkg = JSON.parse(ts.sys.readFile(resolve(root, 'package.json')) ?? '{}') as {
      scripts?: Record<string, string>;
    };
    expect(pkg.scripts?.['typecheck:tests']).toBe('tsc -p tsconfig.test.json');
    expect(pkg.scripts?.typecheck).toContain('typecheck:tests');
  });

  it('parses tsconfig.test.json without errors', () => {
    expect(format(configErrors)).toEqual([]);
    expect(program).toBeDefined();
  });

  it("includes every package's tests, the browser tests and the vitest setup", () => {
    const files = new Set((program?.getRootFileNames() ?? []).map((f) => f.slice(root.length + 1)));
    for (const file of [
      'packages/core/tests/core-fixes.test.ts',
      'packages/core/tests/browser/smoke.browser.test.ts',
      'packages/charts/tests/adapters.test.tsx',
      'packages/react/tests/StramienGrid.test.tsx',
      'packages/vue/tests/StramienGrid.test.ts',
      'packages/angular/tests/components.test.ts',
      'vitest.setup.ts',
    ]) {
      expect(files, file).toContain(file);
    }
  });

  it('reports no environment errors (missing node, library or module declarations)', () => {
    if (!program) throw new Error('no program');
    const diags = [
      ...program.getOptionsDiagnostics(),
      ...program.getGlobalDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ].filter((d) => ENVIRONMENT_CODES.has(d.code));
    expect(format(diags)).toEqual([]);
  }, 120_000);

  it('reports no type errors in the tests', () => {
    if (!program) throw new Error('no program');
    const diags = [
      ...program.getOptionsDiagnostics(),
      ...program.getGlobalDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ];
    expect(format(diags)).toEqual([]);
  }, 120_000);
});
