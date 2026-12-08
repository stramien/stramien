import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Adapter and chart tests run against source, not a possibly stale dist build
    alias: [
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
    include: ['packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
    // Real-browser tests run with `pnpm test:browser` (vitest.browser.config.ts), not in jsdom
    exclude: [...configDefaults.exclude, 'packages/*/tests/browser/**'],
    setupFiles: ['./vitest.setup.ts'],
    globals: false,
  },
});
