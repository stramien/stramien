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
        'packages/core/src/**': { lines: 93, statements: 93, branches: 85, functions: 94 },
        'packages/charts/src/**': { lines: 93, statements: 93, branches: 82, functions: 93 },
        'packages/react/src/**': { lines: 98, statements: 98, branches: 86, functions: 100 },
        'packages/vue/src/**': { lines: 98, statements: 98, branches: 87, functions: 54 },
        'packages/angular/{src,charts/src}/**': {
          lines: 87,
          statements: 87,
          branches: 81,
          functions: 57,
        },
      },
    },
  },
});
