# Working on Stramien

Instructions for coding agents (Claude Code, Codex, Cursor, Copilot and others) and for people.
CONTRIBUTING.md has the setup, the scripts and the release process; this file says how to make a
change fit the codebase.

## The bar for a change

Passing tests is not enough. A change also has to fit the architecture and leave it healthy.
Stramien's first review, at v0.20.0, found 190 issues: one renderer class had grown to 10,000
lines because each feature was added where it was quickest to add. Splitting it took a large
refactor. These rules exist so that does not happen again.

Before writing code, look beyond the feature you were asked for:

- Find where similar logic already lives and reuse it. Parsing, formatting, value comparison,
  URL checks and state normalisation each have one home (see the layout below). Do not write a
  second copy.
- Decide which module the code belongs in before you write it. If the natural place is a file
  that is already long or does several jobs, say so and propose a split.
- Think through how the change interacts with what is there: `getState`/`setState`, undo,
  events, `updateOptions` after creation, `destroy`, nested grids (master-detail), the modular
  entry without the feature, and the other features turned on at the same time. Test the
  combinations that matter.
- When you notice debt outside your task, report it with a recommendation. Fix small, related
  things; propose bigger ones instead of quietly widening the change.

## Layout of `@stramien/core`

| Folder | What lives there |
| --- | --- |
| `api/types.ts` | Every public type: `GridOptions`, `ColDef`, `GridApi`, events. JSDoc on each key. |
| `core/` | The grid core. `st-grid.ts` (`GridCore`) wires the controllers together and runs the row pipeline (`pipeline.ts`). Each concern has its own controller (`edit-controller.ts`, `clipboard-controller.ts`, `cell-range-controller.ts`, ...). `core/api/` builds the `GridApi`, one file per area. |
| `core/grid-module.ts` | The module system: `GridModule`, the hooks a module may give, `ModuleRegistry`. |
| `core/update-options.ts` | `OPTION_EFFECT` and `updateOptions`. |
| `core/missing-features.ts` | What a grid without a module does when its options or methods are used. |
| `features/` | One file per optional feature module (find, pivot, context menu, filter UI, Excel export, ...). `all.ts` lists them for `createGrid`. |
| `renderer/` | The DOM. `dom-renderer.ts` (`DomRenderer`) builds the shell and coordinates views; each part of the UI is its own view or controller (`body-view.ts`, `header-view.ts`, `popover-host.ts`, `pagination-view.ts`, ...). Views get a `RendererContext` and a narrow `Pick<RendererCallbacks, ...>`, never the whole grid. |
| `pipeline/` | Pure row logic: filter, sort, group, aggregate, pivot, tree. No DOM. |
| `values/` | Cell values: reading, comparing, formatting (`cell-value.ts`, `value-semantics.ts`) and URL safety. |
| `styles/` | The stylesheet. `st-grid.css` declares the cascade layers and imports the parts in `styles/grid/` (one per area of the UI) in cascade order; `scripts/bundle-css.mjs` joins them into `dist/styles.css`. Add rules to the part for their area. |
| `columns/`, `selection/`, `editing/`, `export/`, `state/`, `i18n/`, `locales/`, `a11y/` | What the names say. |

Entry points: `index.ts` (`createGrid`, every feature), `modular.ts` (`createGridCore` plus
opt-in modules), `internal.ts` (engine classes for Stramien's own packages; not public API) and
`locales.ts`. `GridCore` and `DomRenderer` import nothing from `features/`; only
`core/create-grid.ts` and `internal.ts` do.

## Where new code goes

- **An optional feature is a module.** Add it in `features/<name>.ts` as a `GridModule` with a
  core half and/or a renderer half, put its view in `renderer/`, add it to `features/all.ts`
  and export it from `modular.ts`. List its api methods in `MODULE_METHODS` and its options in
  `MODULE_OPTIONS` (missing-features.ts), so a modular grid without it warns once instead of
  breaking. Add a marker for it to `scripts/size-probe.mjs` so `bundle-probe.test.ts` proves it
  stays out of bundles that do not import it.
- **Do not add feature logic to `GridCore` (`st-grid.ts`) or `DomRenderer`.** They coordinate.
  If a module needs something they do not offer yet, add a hook kind to `grid-module.ts`
  together with the code that runs it, so no hook exists that nothing calls.
- **Each framework package has two entries.** `@stramien/react`, `@stramien/vue` and
  `@stramien/angular` create the grid with `createGrid`; their `/modular` entries use
  `createGridCore` and a `modules` prop or input. Both render one shared component
  (`GridHost` in `packages/react/src/grid-component.tsx`, `defineStramienGrid` in
  `packages/vue/src/grid-component.ts`, `StramienGridBase` in
  `packages/angular/modular/src/st-grid-base.ts`), so adapter behaviour goes there, once. The
  modular entries must never import `createGrid` (or, in Angular, the primary entry); a test
  in each package's `tests/modular.test.*` fails if they do.
- **A new view** takes `RendererContext` and the narrowest `Pick` of callbacks it needs. It owns
  its listeners (use `ctx.signal` or remove them in `destroy`) and only queries its own grid's
  elements (`ctx.ownQuery`, `ctx.ownsCell`): a nested grid in a detail panel has the same
  classes and ids.
- **Keep files under 800 lines.** `pnpm check:file-size` fails on a longer file. The files that
  were already longer are listed in `scripts/file-size-baseline.json` and may not grow; when
  you shrink one, run `pnpm check:file-size --update`. Never raise a number in that file to
  get a change through: split the file.

## Adding to the public API

A new grid option:

1. Add the key to `GridOptions` in `api/types.ts` with JSDoc.
2. Classify it in `OPTION_EFFECT` (update-options.ts). The typecheck fails until you do. A
   `data`, `columns`, `recompute` or `appearance` option also needs its handler in
   `updateOptions`; `undefined` must reset it to its default.
3. Add a Vue prop (`packages/vue/src/grid-props.ts`) and an Angular input
   (`packages/angular/modular/src/st-grid-base.ts`). Both typechecks fail until you do. The React
   component takes `GridOptions` as props and passes them on.
4. Document it in `packages/core/docs/api.md` (`pnpm check:docs` fails otherwise) and, for a feature, in
   `packages/core/docs/guides.md`.
5. If plain-JavaScript users can get its value wrong, add a check to `validate-options.ts`.
6. If a module owns it, add it to `MODULE_OPTIONS`.

A new event: add it to `GridEventMap` and the `EVENT_OPTION` table in `st-grid.ts`, its
`onXxx` option to `GridOptions`, the Vue emit (`gridEmits`), the Angular output and React's
`EVENT_KEYS` (`packages/react/src/grid-component.tsx`, which keeps inline handlers from
re-rendering the grid). Emit it through `emit()`, which isolates listeners that throw. A new
function option whose presence changes behaviour goes in React's `OPTIONAL_FN_KEYS`.

A new UI string: add the key to `i18n/locale-text.ts` and a real translation to each of
`locales/{nl,de,fr,es}.ts`. `locales.test.ts` fails when a locale is missing a key or a
placeholder.

## Documentation

The docs ship in the npm packages, because some users install from a mirror and cannot reach
the repository: `packages/core/docs/` (guides, API reference, theming), `packages/charts/docs/`,
and in every package a `README.md` and an `llms.txt` that maps the docs for coding agents. The
build copies the root `CHANGELOG.md` into each package.

- Write the docs in the package that owns the feature, not in the root README.
- Link with relative paths that work in `node_modules` as well as in the repository
  (`../core/docs/guides.md#12-row-grouping`), never to the repository on GitHub.
  `scripts/tests/check-package-docs.test.ts` and `pnpm check:packages` fail on a link to a file
  or heading that is not there.
- When a feature or entry point changes what an agent should know first, update `llms.txt`.

## Tests

- Write the failing test first, and see it fail for the right reason.
- Mount grids with `mountGrid` from `packages/core/tests/helpers.ts`, so each test destroys its
  grid.
- jsdom does no layout. Behaviour that depends on layout, scrolling, focus, popover placement,
  pointer drags or CSS belongs in a browser test (`packages/<pkg>/tests/browser/*.browser.test.ts`,
  `pnpm test:browser`). If you cannot test it there, say it is unverified.
- Name test files after the feature they cover, not after a review or a ticket.
- Never weaken an assertion or lower a coverage threshold to get a change through. If a test
  asserted old behaviour that changed on purpose, update it and say so.

## Budgets and checks

`pnpm size` holds the bundle budgets (`.size-limit.json`), `vitest.config.ts` the coverage
thresholds and `scripts/file-size-baseline.json` the file sizes. Treat all three as ratchets:
lower a number when you earn it; raising one needs a stated reason in the commit and the
maintainer's agreement.

Before you finish a series of changes, run the gate once: `pnpm lint`, `pnpm build`,
`pnpm typecheck`, `pnpm test:coverage`, `pnpm test:browser`, `pnpm test:angular`,
`pnpm build:demos`, `pnpm check:demos`, `pnpm check:docs`, `pnpm check:packages`,
`pnpm check:file-size` and `pnpm size`. While working, run only the tests for the files you
touch.

## Demos

The four demo apps show the same features on the same data. `showcases.ts` and `demo-data.ts`
must stay byte-identical across them: edit the copy in `apps/demo-vanilla/src/`, copy it over
the other three and run `pnpm check:demos`.

## Security

- Links from data go through `isSafeNavigationUrl` (`values/url-safety.ts`) and
  `allowedUrlSchemes`.
- Text from data is set with `textContent`, never `innerHTML`. The grid runs under Trusted
  Types; `trusted-types.browser.test.ts` checks it.
- Read and write field paths only through `values/cell-value.ts`, which refuses `__proto__`,
  `constructor` and `prototype` segments. Objects keyed by data (row ids, column ids, filter
  and state models) must not let those keys reach a prototype either: use a `Map` or
  `Object.create(null)`.
- Report a security problem in a published version privately to the maintainer, not in a
  public issue or pull request.

## Commits and releases

- Do not name other data grid products anywhere: code, warnings, docs, the changelog, commit
  messages, pull requests and release notes. Option names that other grids use (`domLayout`)
  are fine. `scripts/tests/product-names.test.ts` checks the tracked files; check the rest
  yourself.
- Use conventional commits (`fix(core): ...`, `feat(vue): ...`), with the finding or issue in
  the body. No attribution lines.
- A change users can see needs an entry under `[Unreleased]` in `CHANGELOG.md` and a changeset
  (`pnpm changeset`). List breaking changes separately.
- Do not push, open pull requests, publish or tag a release without the maintainer's explicit
  go-ahead.
