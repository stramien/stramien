import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Adapter and chart tests run against source, not a possibly stale dist build
    alias: [
      {
        find: /^@stramien\/core\/internal$/,
        replacement: fileURLToPath(new URL('./packages/core/src/internal.ts', import.meta.url)),
      },
      {
        // The built Angular package's primary entry imports its modular entry by name; the
        // workspace does not link the package to itself, so point the name at the build
        find: /^@stramien\/angular\/modular$/,
        replacement: fileURLToPath(
          new URL('./packages/angular/dist/fesm2022/stramien-angular-modular.mjs', import.meta.url),
        ),
      },
      {
        find: /^@stramien\/core\/modular$/,
        replacement: fileURLToPath(new URL('./packages/core/src/modular.ts', import.meta.url)),
      },
      {
        find: /^@stramien\/core\/locales$/,
        replacement: fileURLToPath(new URL('./packages/core/src/locales.ts', import.meta.url)),
      },
      {
        find: /^@stramien\/core$/,
        replacement: fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      },
      {
        find: /^@stramien\/charts\/react$/,
        replacement: fileURLToPath(new URL('./packages/charts/src/react.tsx', import.meta.url)),
      },
      {
        find: /^@stramien\/charts\/vue$/,
        replacement: fileURLToPath(new URL('./packages/charts/src/vue.ts', import.meta.url)),
      },
      {
        find: /^@stramien\/charts$/,
        replacement: fileURLToPath(new URL('./packages/charts/src/index.ts', import.meta.url)),
      },
    ],
  },
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    environment: 'jsdom',
    include: [
      'packages/*/tests/**/*.test.{ts,tsx}',
      'packages/*/src/**/*.test.{ts,tsx}',
      // Release tooling (scripts/*.mjs)
      'scripts/tests/**/*.test.ts',
    ],
    // Real-browser tests run with `pnpm test:browser` (vitest.browser.config.ts), not in jsdom
    exclude: [...configDefaults.exclude, 'packages/*/tests/browser/**'],
    setupFiles: ['./vitest.setup.ts'],
    globals: false,
    // Only collected by `pnpm test:coverage`, not by `pnpm test`
    coverage: {
      provider: 'v8',
      include: [
        'packages/*/src/**/*.{ts,tsx}',
        'packages/angular/charts/src/**/*.ts',
        'packages/angular/modular/src/**/*.ts',
        // The Angular component tests (packages/angular/tests/components.test.ts) load the
        // built package, whose source map points back to packages/angular/src. Build first.
        'packages/angular/dist/fesm2022/*.mjs',
      ],
      // excludeAfterRemap drops the ng-packagr entry file the Angular source map adds
      exclude: ['**/*.test.{ts,tsx}', '**/*.d.ts', 'packages/angular/**/stramien-angular*.ts'],
      excludeAfterRemap: true,
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: './coverage',
      // Ratchet: coverage per package may not drop below these numbers. When a change raises
      // coverage, raise the numbers to the new values rounded down to a whole percent
      // (see CONTRIBUTING.md, "Coverage"). Do not lower them to make a change pass.
      thresholds: {
        'packages/core/src/**': { lines: 96, statements: 96, branches: 89, functions: 97 },
        'packages/charts/src/**': { lines: 95, statements: 95, branches: 85, functions: 95 },
        'packages/react/src/**': { lines: 98, statements: 98, branches: 90, functions: 100 },
        'packages/vue/src/**': { lines: 98, statements: 98, branches: 88, functions: 55 },
        // Branches are low because the Angular 22 compiler wraps every signal input, model and
        // query in a `ngDevMode ? { debugName } : {}` ternary. The tests run in dev mode, so V8
        // counts each of those else-branches (about a hundred) as uncovered.
        'packages/angular/{src,charts/src,modular/src}/**': {
          lines: 88,
          statements: 88,
          branches: 39,
          functions: 62,
        },
      },
    },
  },
});
