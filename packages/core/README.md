# @stramien/core

A TypeScript data grid without dependencies. It renders its own virtualized DOM and has themes built on CSS variables (`light`, `dark`, `auto`, and the `compact` density).

## Install

```bash
pnpm add @stramien/core
```

## Usage

```ts
import '@stramien/core/styles.css';
import { createGrid } from '@stramien/core';

const grid = createGrid(document.getElementById('grid')!, {
  rowData: rows,
  columnDefs: [
    { field: 'name', pinned: 'left', filter: 'text', floatingFilter: true },
    { field: 'salary', dataType: 'number', editable: true, aggFunc: 'avg' },
  ],
  globalSearch: true,
  pagination: true,
  pinnedBottomSummary: { labelColId: 'name', label: 'Summary' },
});
```

## Documentation

The documentation ships in this package, so it can be read offline from `node_modules/@stramien/core/`, and it matches the installed version:

| File                                                                   | Contents                                                                                                          |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [llms.txt](./llms.txt)                                                 | A map of these files for coding agents, and the mistakes to avoid                                                 |
| [docs/guides.md](./docs/guides.md)                                     | How to use each feature: editing, live data, server-side rows, master–detail, grouping, pivoting, export and more |
| [docs/api.md](./docs/api.md)                                           | `GridOptions`, `ColDef` / `ColGroupDef`, `GridApi` methods, and events                                            |
| [docs/theming.md](./docs/theming.md)                                   | `--st-*` CSS custom properties, `@layer` overrides, dark and compact modes, and keyboard shortcuts                |
| [docs/coming-from-another-grid.md](./docs/coming-from-another-grid.md) | Option, filter model and API names that differ from other grids                                                   |
| [CHANGELOG.md](./CHANGELOG.md)                                         | Every release, with breaking changes listed separately                                                            |

The same files are on [GitHub](https://github.com/stramien/stramien/tree/main/packages/core/docs), where they follow the main branch and may be ahead of your version.

## Smaller bundles

`createGrid` includes every feature. If you only use some of them, import `createGridCore` from `@stramien/core/modular` and pass the optional features you need as modules. Your bundler leaves the rest out.

```ts
import '@stramien/core/styles.css';
import {
  cellEditingModule,
  cellSelectionModule,
  createGridCore,
  filterPopoverModule,
} from '@stramien/core/modular';

const grid = createGridCore(document.getElementById('grid')!, options, [
  cellSelectionModule,
  filterPopoverModule,
  cellEditingModule,
]);
```

Without any modules the grid still renders and virtualizes rows, sorts, resizes and moves columns, selects rows, groups rows, shows tree data and pinned rows, filters through the quick filter and `api.setFilterModel`, pages through the api and the keyboard, copies and pastes, exports CSV, keeps the undo history of value changes, toggles checkbox cells and runs plugins.

| Module                  | Adds                                                                             |
| ----------------------- | -------------------------------------------------------------------------------- |
| `cellSelectionModule`   | Cell ranges, their paste and the `cellSelectionSummary` strip                    |
| `fillHandleModule`      | The fill handle (requires `cellSelectionModule`)                                 |
| `cellEditingModule`     | Cell editors (double click, Enter, F2, `startEditingCell`)                       |
| `filterPopoverModule`   | The header filter button and its filter                                          |
| `floatingFiltersModule` | The floating filter row (`ColDef.floatingFilter`)                                |
| `filterPanelModule`     | The `filterPanel` sidebar and the Filters button                                 |
| `contextMenuModule`     | The cell context menu and the `cellContextMenu` event                            |
| `columnMenuModule`      | The column menu, `columnMenuInsights` and the `columnChooser` button             |
| `findModule`            | `find`, `findSearchValue` and the find api methods                               |
| `paginationModule`      | The pager bar and the page-size selector                                         |
| `excelExportModule`     | Excel export                                                                     |
| `pivotModule`           | Pivot mode                                                                       |
| `groupBarModule`        | The row-group bar (`rowGroupPanelShow`, and `pivotPanelShow` with `pivotModule`) |
| `masterDetailModule`    | Master-detail rows                                                               |
| `rowDragModule`         | Row dragging (`ColDef.rowDrag`, `rowDragManaged`)                                |
| `cardLayoutModule`      | The `list` and `gallery` layouts and the layout toggle                           |
| `serverSideModule`      | `rowModelType: 'serverSide'` and its datasource                                  |
| `inferColumnsModule`    | Columns picked from the data when `columnDefs` is not set                        |

A module that requires another, such as `fillHandleModule`, needs that one in the list too; the grid sets it up first. Both entries return the same `GridApi` and export the same types and helpers. If you call an api method or set an option of a module the grid was created without, it does nothing (a method returns a neutral value such as `null`, `false` or `[]`), and in development the grid logs a warning once that names the missing module.

With `size-limit` (minified and brotli-compressed), `createGrid` is about 108 kB, `createGridCore` without modules about 71 kB, and with the modules for cell selection, both menus, the filter UI and cell editing about 87 kB.

The Angular, React and Vue packages have the same choice: `@stramien/react`, `@stramien/vue` and `@stramien/angular` include every feature, and their `/modular` entries take the modules in a `modules` prop or input.

## ESM only

The packages ship as ES modules only. There is no CommonJS build: the export maps have `types`, `import` and `default` conditions and no `require` condition (`@stramien/angular`, built by ng-packagr, has `types` and `default`). Vite, webpack 5, Next.js and the Angular CLI load them without any setup, and Node 22.12 and later can also `require()` them.

Vitest needs no setup. Jest does: it runs tests as CommonJS and leaves `node_modules` untransformed, so the first test stops with `Must use import to load ES Module`. There are two ways around that.

The first is to run Jest in ESM mode. Start it with `NODE_OPTIONS=--experimental-vm-modules npx jest` and write the tests with `import` (`.mjs` files, or `.js` files in a package with `"type": "module"`). TypeScript tests also need ESM output from their transform, such as ts-jest's `useESM` option; see Jest's [ECMAScript Modules](https://jestjs.io/docs/ecmascript-modules) page.

The second is to have Babel turn the Stramien packages into CommonJS. Stop Jest from skipping `@stramien/*` in `node_modules` and transform their `.js` and `.mjs` files with `babel-jest`:

```js
// jest.config.cjs
module.exports = {
  testEnvironment: 'jsdom',
  transform: {
    '^.+\\.m?js$': 'babel-jest',
    // plus your TypeScript transform, e.g. '^.+\\.tsx?$': 'ts-jest'
  },
  // Works for npm and Yarn (node_modules/@stramien/...) and pnpm (node_modules/.pnpm/@stramien+...)
  transformIgnorePatterns: ['/node_modules/(?!(\\.pnpm/)?@stramien)'],
  // Jest cannot parse CSS, so map `import '@stramien/core/styles.css'` to an empty module
  moduleNameMapper: { '\\.css$': '<rootDir>/style-stub.cjs' },
};
```

```js
// babel.config.cjs: a project-wide config, because .babelrc files do not apply to node_modules
module.exports = {
  presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
};
```

`style-stub.cjs` holds one line, `module.exports = {};`. ESM mode needs the same `moduleNameMapper` entry if your tests import the stylesheet. Presets that set their own `transformIgnorePatterns`, such as `jest-preset-angular`, need `@stramien` added to the exceptions in their pattern.

## License

MIT © 2026 Erik-Jan van Baaren
