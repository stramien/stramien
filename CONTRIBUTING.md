# Contributing to Stramien

Thanks for your interest in contributing to **Stramien**!

## Development setup

Requirements:
- **Node.js** `^22.22.3`, `^24.15.0` or `>= 26` (the `engines` field of the root `package.json`)
- **pnpm** `10+` (`corepack enable`)

```bash
git clone https://github.com/stramien/stramien.git
cd stramien
pnpm install
pnpm build
pnpm test
```

## Useful scripts

| Command | Description |
| --- | --- |
| `pnpm build` | Build `@stramien/core`, `@stramien/charts`, `@stramien/angular`, `@stramien/react`, and `@stramien/vue` |
| `pnpm build:demos` | Production-build the four demo apps |
| `pnpm test` | Run Vitest unit & integration test suites |
| `pnpm test:browser` | Run the real-browser tests in headless Chromium (see [Browser tests](#browser-tests)) |
| `pnpm test:coverage` | Run the unit tests with coverage and check the per-package thresholds (see [Coverage](#coverage)). Run `pnpm build` first |
| `pnpm coverage:summary` | Print the coverage of each package from the last `pnpm test:coverage` run as a Markdown table |
| `pnpm typecheck` | Run TypeScript checks across all packages and demos, then `pnpm typecheck:tests` |
| `pnpm typecheck:tests` | Typecheck every package's tests against the source (`tsconfig.test.json`). Part of `pnpm typecheck`, so CI runs it |
| `pnpm lint` | Run Biome linter and formatter checks |
| `pnpm check:demos` | Check that the four demos' copies of `showcases.ts` and `demo-data.ts` are byte-identical |
| `pnpm check:docs` | Check that `packages/core/docs/api.md` documents every `GridOptions` and `ColDef` key |
| `pnpm check:packages` | Pack every package and run publint, attw and a `require()` check on the tarballs, and check that each ships its docs with every link resolving in `node_modules`. Run `pnpm build` first |
| `pnpm check:file-size` | Fail when a file under `packages/*/src` passes 800 lines (see [Architecture](#architecture)). `--update` lowers the baseline after a file shrank |
| `pnpm size` | Check the bundle budgets in `.size-limit.json`. Run `pnpm build` first |
| `pnpm changeset` | Add a changeset that says how your change bumps the version (see [Releasing](#releasing)) |
| `pnpm release:version` | Apply the pending changesets: bump every `@stramien/*` package, the root and the demos to one version |
| `pnpm release:check vX.Y.Z` | Check that a release tag matches every `package.json` (the publish workflow runs it too) |
| `pnpm lint:fix` | Auto-fix safe Biome lint and formatting issues |
| `pnpm dev:angular` | Start the Angular 22 demo (`http://localhost:4200`) |
| `pnpm dev:react` | Start the React 19 demo (`http://localhost:5173`) |
| `pnpm dev:vue` | Start the Vue 3 demo (`http://localhost:5174`) |
| `pnpm dev:vanilla` | Start the vanilla TypeScript demo |

## Architecture

[AGENTS.md](AGENTS.md) has the full rules for where code goes and what a new option, event or UI
string has to be wired into. It is written for coding agents and people alike. In short:

- **Optional features are modules.** Each lives in `packages/core/src/features/` as a
  `GridModule` (`core/grid-module.ts`) with a core half and a renderer half. `createGrid` runs
  all of them (`features/all.ts`); `createGridCore` from `@stramien/core/modular` runs only the
  ones an app imports, so a bundler can leave the rest out.
- **`GridCore` (`core/st-grid.ts`) and `DomRenderer` (`renderer/dom-renderer.ts`) coordinate.**
  The work happens in controllers (`core/*-controller.ts`), views (`renderer/*-view.ts`) and
  pure functions (`pipeline/`, `values/`). A view gets a `RendererContext` and only the callbacks
  it needs.
- **Files stay under 800 lines.** CI runs `pnpm check:file-size`. The files that were longer
  when the check was added are listed in `scripts/file-size-baseline.json` and may not grow.
  When you shrink one, run `pnpm check:file-size --update` and commit the lower number. Do not
  raise a number to get a change through; split the file.
- **Adding an option is checked by the compiler.** `OPTION_EFFECT` in
  `core/update-options.ts` must classify every `GridOptions` key, and the Vue and Angular
  components must have a prop and an input for it, or the typecheck fails.

### More guidelines

- **`@stramien/core` stays zero-dependency.** Keep all grid logic, data pipelines, DOM rendering, and theme tokens inside `packages/core`.
- **Framework adapters stay thin.** `@stramien/angular`, `@stramien/react`, and `@stramien/vue` should delegate grid behavior to `@stramien/core` and focus on idiomatic reactivity and custom component/template mounting.
- **The demos match.** All four demo apps (`demo-angular`, `demo-react`, `demo-vue`, `demo-vanilla`) show the same data and the same features. When adding a demo feature, update all four.
- **Shared demo files stay byte-identical.** Each demo has its own copy of `showcases.ts` and `demo-data.ts` (`apps/demo-*/src/`, and `apps/demo-angular/src/app/`). Edit the copy in `apps/demo-vanilla/src/`, copy it over the other three, and run `node scripts/check-demo-copies.mjs` to confirm they match.

## Writing tests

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
- **Styles and size:** import `../../src/styles/st-grid.css` (it imports the parts in `styles/grid/`) and give the host an explicit width and height (`mountGrid(options, host)` accepts a host). Without a height the grid lays out no rows.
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
- **CI** runs `pnpm test:coverage` in the Node 24 `verify` job, after the library build, and adds the per-package table to the job summary.

### Lowest supported versions

The lockfile pins the newest React, Vue, Angular and Node, so CI also tests the floors the support claims name:

- **Node:** `verify` runs on Node 22 (the lowest the root `engines` field allows, set by the Angular 22 toolchain) and Node 24. Lint, `pnpm size` and coverage run on Node 24 only.
- **React and Vue:** `min-versions-react-vue` pins react, react-dom and vue to the floor of the peer ranges (the latest React 18 and Vue 3.3) and runs the React, Vue and chart tests. Use only APIs those versions have, in the adapters and in their tests. To reproduce it locally, run `node scripts/version-matrix.mjs apply-floor`, `pnpm install --no-frozen-lockfile`, `node scripts/version-matrix.mjs check-floor` and `pnpm exec vitest run packages/react packages/vue packages/charts`, then undo it with `git checkout package.json pnpm-lock.yaml && pnpm install`.
- **Angular:** `min-versions-angular` packs core, charts and the adapter and builds a scratch app with strict templates on the lowest Angular major of the `@angular/core` peer range: `pnpm build` and then `node scripts/version-matrix.mjs angular-floor`.
- **Peer ranges are bounded** (`^18.0.0 || ^19.0.0`, not `>=18.0.0`), so a new framework major is claimed only once CI tests it. `scripts/tests/version-matrix.test.ts` enforces this for the React and Vue peers, and `packages/angular/tests/angular-upgrade-01.test.ts` bounds the Angular peers by the major the adapter is built with.

## Pull requests

1. Fork the repository and create a feature branch from `main`.
2. Add or update unit tests in `packages/core/tests/` for new behavior or bug fixes (see [Writing Tests](#writing-tests)).
3. Ensure `pnpm lint`, `pnpm build`, `pnpm test:coverage` (which runs `pnpm test` with the coverage thresholds), `pnpm test:browser`, `pnpm typecheck`, `pnpm build:demos`, `pnpm check:file-size` and `pnpm size` all pass.
4. If the change affects users of a published package, run `pnpm changeset` and add an entry to the `[Unreleased]` section of `CHANGELOG.md` (see [Releasing](#releasing)).
5. Open a pull request describing the change and why it helps.

## Releasing

All `@stramien/*` packages are released together on one version, with [changesets](https://github.com/changesets/changesets). `.changeset/config.json` puts them in one `fixed` group, so a changeset for any package bumps all five. Internal ranges (such as the `@stramien/core` and `@stramien/charts` peers) are written as `workspace:^`, and pnpm replaces them with `^X.Y.Z` when it publishes, so nobody edits them by hand.

The changesets commands need Node.js 22.11+, 24 or 26+ (`@changesets/cli` 3 does not run on Node 20, 23 or 25).

### In each pull request

1. Run `pnpm changeset`, pick any of the changed `@stramien/*` packages and choose the bump:
   - **Before 1.0, use `minor` for breaking changes** and for new features, and `patch` for bug fixes. A `major` changeset turns 0.x into 1.0.0, so use it only for the 1.0 release.
   - Changes that do not reach users (tests, demos, CI, docs) need no changeset.
2. Write the release notes in the `[Unreleased]` section of `CHANGELOG.md`, as before. Changesets writes no changelogs here (`"changelog": false`), so the changeset summary can be one line.
3. Commit the new `.changeset/*.md` file with the change.

### Cutting a release

1. On a branch from an up-to-date `main`, run `pnpm release:version`. It runs `changeset version`, which bumps the five packages and deletes the consumed changesets, and then `node scripts/release-versions.mjs sync`, which copies the new version to the root `package.json` and the demos. Do not run `pnpm changeset version` on its own: it leaves the root and the demos behind, and the publish check fails.
2. In `CHANGELOG.md`, rename `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD` and add a new empty `[Unreleased]` above it.
3. Run `pnpm release:check vX.Y.Z`, then commit as `chore(release): vX.Y.Z`, open a pull request and merge it.
4. Publish a GitHub release with the tag `vX.Y.Z` on the merge commit. Mark it as a prerelease for versions like `1.0.0-beta.1`; those get the `next` dist-tag.
5. `.github/workflows/publish.yml` runs the same `release-versions.mjs check` against the tag (every `package.json` must be on that version and every internal range must use `workspace:`), then lints, builds, tests and publishes the five packages to npm with provenance. `changeset publish` and `changeset tag` are not used.
