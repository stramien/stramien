import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Adapter and chart tests run against source, not a possibly stale dist build
    alias: [
      {
        find: /^@stramien\/core\/internal$/,
        replacement: fileURLToPath(new URL('./packages/core/src/internal.ts', import.meta.url)),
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
    include: ['packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
    globals: false,
  },
});
