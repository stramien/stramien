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
| `pnpm build` | Build `@stramien/core`, `@stramien/charts`, `@stramien/angular`, `@stramien/react`, and `@stramien/vue` |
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
- **Framework adapters stay thin.** `@stramien/angular`, `@stramien/react`, and `@stramien/vue` should delegate grid behavior to `@stramien/core` and focus on idiomatic reactivity and custom component/template mounting.
- **Playground parity.** All four demo apps (`demo-angular`, `demo-react`, `demo-vue`, `demo-vanilla`) showcase the exact same dataset and feature set. When adding a demo feature, update all four.
- **Shared demo files stay byte-identical.** Each demo has its own copy of `showcases.ts` and `demo-data.ts` (`apps/demo-*/src/`, and `apps/demo-angular/src/app/`). Edit the copy in `apps/demo-vanilla/src/`, copy it over the other three, and run `node scripts/check-demo-copies.mjs` to confirm they match.

## Pull Requests

1. Fork the repository and create a feature branch from `main`.
2. Add or update unit tests in `packages/core/tests/` for new behavior or bug fixes.
3. Ensure `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm typecheck`, and `pnpm build:demos` all pass.
4. Open a pull request describing the change and why it helps.
