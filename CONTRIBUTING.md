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
| `pnpm typecheck` | Run TypeScript checks across all packages and demos |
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

Tests run in Vitest with jsdom and import from `src`, not from `dist`.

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

## Pull Requests

1. Fork the repository and create a feature branch from `main`.
2. Add or update unit tests in `packages/core/tests/` for new behavior or bug fixes (see [Writing Tests](#writing-tests)).
3. Ensure `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm typecheck`, and `pnpm build:demos` all pass.
4. Open a pull request describing the change and why it helps.
