# Contributing to Stramien

Thanks for your interest in contributing to **Stramien**!

## Development Setup

Requirements:
- **Node.js** `>= 20`
- **pnpm** `10+` (`corepack enable`)

```bash
git clone https://github.com/stramien/stramien.git
cd stramien
pnpm install
pnpm build
pnpm test
```

## Useful Scripts

| Command | Description |
| --- | --- |
| `pnpm build` | Build `@stramien/core`, `@stramien/angular`, `@stramien/react`, and `@stramien/vue` |
| `pnpm build:demos` | Production-build all four playground apps |
| `pnpm test` | Run Vitest unit & integration test suites |
| `pnpm test:browser` | Run the real-browser tests in headless Chromium (see [Browser tests](#browser-tests)) |
| `pnpm test:coverage` | Run the unit tests with coverage and check the per-package thresholds (see [Coverage](#coverage)). Run `pnpm build` first |
| `pnpm coverage:summary` | Print the coverage of each package from the last `pnpm test:coverage` run as a Markdown table |
| `pnpm typecheck` | Run TypeScript checks across all packages and demos |
| `pnpm typecheck:tests` | Typecheck every package's tests against the source (`tsconfig.test.json`). Not yet part of `pnpm typecheck` or CI: some known test-only errors remain |
| `pnpm lint` | Run Biome linter and formatter checks |
| `pnpm lint:fix` | Auto-fix safe Biome lint and formatting issues |
| `pnpm dev:angular` | Start the Angular 19 playground (`http://localhost:4200`) |
| `pnpm dev:react` | Start the React 19 playground (`http://localhost:5173`) |
| `pnpm dev:vue` | Start the Vue 3 playground (`http://localhost:5174`) |
| `pnpm dev:vanilla` | Start the Vanilla TypeScript playground |

## Architecture Guidelines

- **`@stramien/core` stays zero-dependency.** Keep all grid logic, data pipelines, DOM rendering, and theme tokens inside `packages/core`.
- **Framework adapters stay thin.** `@stramien/angular` and `@stramien/react` should delegate grid behavior to `@stramien/core` and focus on idiomatic reactivity and custom component/template mounting.
- **Playground parity.** All three demo apps (`demo-angular`, `demo-react`, `demo-vanilla`) showcase the exact same dataset and feature set. When adding a demo feature, update all three.

## Writing Tests

Tests run in Vitest with jsdom and import from `src`, not from `dist`. Tests that need real layout run in a browser instead (see [Browser tests](#browser-tests)).

- **Mount grids with `mountGrid`.** In core tests, import it from `packages/core/tests/helpers.ts` instead of writing a local `setup()` that creates a host and calls `createGrid`. It attaches a host to `document.body`, mounts the grid, and after the test calls `api.destroy()` and removes the host, so document listeners, observers and timers do not leak into later tests. Call it inside a test or a `beforeEach`, not in `beforeAll`.

  ```ts
  import { mountGrid } from './helpers.js';

  it('sorts by name', () => {
    const { api, el } = mountGrid({ rowData, columnDefs: [{ field: 'name' }] });
    // ...
  });
  ```

- **`document.body` is cleared after every test** by `vitest.setup.ts`. Do not rely on elements left over from an earlier test. Clearing the body does not destroy grids, so still use `mountGrid` (or call `api.destroy()` yourself).
- **Name new test files after the feature** they cover (`csv-export.test.ts`, `selection.test.ts`), not after a review round or a source of feedback.

### Browser tests

jsdom does no layout: every `getBoundingClientRect`, `clientHeight` and `offsetWidth` is 0 unless a test stubs it. Behaviour that depends on real layout (virtualized scrolling, pinned and sticky CSS, column resize and reorder drags, popover placement, themes) belongs in a browser test, which runs in headless Chromium through [Vitest browser mode](https://vitest.dev/guide/browser/) and Playwright.

- **Setup:** after `pnpm install`, download the browser once with `pnpm exec playwright install chromium`. On Linux add `--with-deps` to install the system libraries too.
- **Run:** `pnpm test:browser` (config: `vitest.browser.config.ts`). `pnpm test` does not run these files, and `pnpm test:browser` runs nothing else.
- **Where:** name the file `*.browser.test.ts` and put it in `packages/<package>/tests/browser/`. See `packages/core/tests/browser/smoke.browser.test.ts` for an example.
- **Styles and size:** import `../../src/styles/st-grid.css` and give the host an explicit width and height (`mountGrid(options, host)` accepts a host). Without a height the grid lays out no rows.
- **Interactions:** use `userEvent` from `@vitest/browser/context` (`click`, `hover`, `dragAndDrop`, `keyboard`). It drives the page through Playwright, so the browser sends real pointer and keyboard events. Rendering is asynchronous, so wait with `expect.poll(...)` or `expect.element(...)` instead of reading the DOM right after an action.
- **Assert geometry,** not only classes: compare `getBoundingClientRect()` values, `scrollHeight` and computed styles.
- **Screenshots:** `page.screenshot()` saves to `.vitest-browser/screenshots/` (gitignored), as do the screenshots taken when a test fails. Do not pass a `path` option: it is resolved next to the test file and the image would land in the source tree. CI uploads them as an artifact when the job fails. Pixels differ between macOS and the Linux CI runner, so do not compare against committed baselines.
- **CI:** the `browser-tests` job in `.github/workflows/ci.yml` installs Chromium (cached per Playwright version) and runs `pnpm test:browser`.

### Coverage

`pnpm test:coverage` runs the jsdom suite with V8 coverage over every package's `src`, prints a summary and writes an HTML report to `coverage/index.html` (gitignored). The browser tests are not counted.

- **Build first.** The Angular component tests load the built package from `packages/angular/dist` and map it back to `src` through its source map. Without a fresh `pnpm build` they are skipped or measure stale code, and the Angular threshold fails.
- **Thresholds are a ratchet.** `coverage.thresholds` in `vitest.config.ts` sets lines, statements, branches and functions for each package. The run fails when a package drops below its numbers, and the error names the package glob, for example `Coverage for lines (92.10%) does not meet "packages/core/src/**" threshold (93%)`.
- **Raising the ratchet.** When your change raises coverage, run `pnpm test:coverage` and `pnpm coverage:summary`, then set each number you improved to the new value rounded down to a whole percent. Rounding down leaves room for the small run-to-run differences V8 reports (a few hundredths of a percent). Commit the new thresholds with the tests that earned them.
- **Do not lower a threshold** to get a change through. If coverage drops, add tests for the code you added or changed. The one exception: deleting well-tested code can lower the percentage on its own. Then lower only that package's number and say why in the pull request.
- **CI** runs `pnpm test:coverage` in the `verify` job, after the library build, and adds the per-package table to the job summary.

## Pull Requests

1. Fork the repository and create a feature branch from `main`.
2. Add or update unit tests in `packages/core/tests/` for new behavior or bug fixes (see [Writing Tests](#writing-tests)).
3. Ensure `pnpm lint`, `pnpm build`, `pnpm test:coverage` (which runs `pnpm test` with the coverage thresholds), `pnpm test:browser`, `pnpm typecheck`, and `pnpm build:demos` all pass.
4. Open a pull request describing the change and why it helps.
