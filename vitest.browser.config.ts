import { defineConfig } from 'vitest/config';
import base from './vitest.config';

/**
 * Real-browser tests: `pnpm test:browser`.
 *
 * Runs `packages/*\/tests/browser/**\/*.browser.test.ts` in headless Chromium through Playwright,
 * so layout, scrolling, sticky and pinned CSS and pointer drags are checked against a real
 * rendering engine instead of jsdom stubs. These files are excluded from the jsdom run in
 * vitest.config.ts. The same `@stramien/*` source aliases apply.
 */
export default defineConfig({
  resolve: base.resolve,
  esbuild: base.esbuild,
  test: {
    include: ['packages/*/tests/browser/**/*.browser.test.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
    globals: false,
    browser: {
      enabled: true,
      provider: 'playwright',
      // Headless everywhere: locally the default would open a visible window
      headless: true,
      // A fixed viewport keeps geometry assertions and screenshots stable across machines
      viewport: { width: 1280, height: 800 },
      // page.screenshot() and failure screenshots; gitignored
      screenshotDirectory: '.vitest-browser/screenshots',
      instances: [{ browser: 'chromium' }],
    },
  },
});
