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

See the [Stramien documentation](https://github.com/stramien/stramien#readme) for full API details.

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

## License

MIT © 2026 Erik-Jan van Baaren
