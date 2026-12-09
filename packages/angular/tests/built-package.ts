// The Angular component suites load the built package: its components use signal inputs and
// decorators, which only the Angular compiler handles, so vitest's esbuild can't load the
// source. Locally a missing build skips those suites; in CI it fails them, so a missing
// build can never pass as green. Build first: pnpm --filter @stramien/angular build
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist/fesm2022');
export const gridPath = resolve(dist, 'stramien-angular.mjs');
export const chartsPath = resolve(dist, 'stramien-angular-charts.mjs');
export const modularPath = resolve(dist, 'stramien-angular-modular.mjs');

/** Whether the built package exists; throws in CI when it does not. */
export function requireBuiltPackage(): boolean {
  const built = existsSync(gridPath) && existsSync(chartsPath) && existsSync(modularPath);
  const ci = process.env.CI;
  if (!built && ci && ci !== 'false' && ci !== '0') {
    throw new Error(
      `The Angular component tests need the built package (${dist}). ` +
        'Run `pnpm --filter @stramien/angular build` before testing.',
    );
  }
  return built;
}
