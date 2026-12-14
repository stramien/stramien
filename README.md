# Stramien

[![CI](https://github.com/stramien/stramien/actions/workflows/ci.yml/badge.svg)](https://github.com/stramien/stramien/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-2563eb.svg)](https://stramien.github.io/stramien/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A TypeScript data grid. The core has no dependencies and renders its own virtualized DOM. Adapters for Angular (v18 to v22, signals, zoneless), React (18 and 19) and Vue (3.3 and later) wrap the same grid.

### Demos

The same demo runs in each framework, with the same tabs: Employees (the full feature tour), Devices, Products, Tasks, Sales, Charts, Pivot, Audit Log and Instant Grid.

- [Angular 22 (signals, zoneless)](https://stramien.github.io/stramien/angular/)
- [React 19 (portals)](https://stramien.github.io/stramien/react/)
- [Vue 3 (Teleport, scoped slots)](https://stramien.github.io/stramien/vue/)
- [Vanilla TypeScript](https://stramien.github.io/stramien/vanilla/)

[![The React demo on its Employees tab: grouped column headers, a pinned sparkline trend column, an expanded detail row, row actions and a pinned summary row](./docs/demo-screenshot.png)](https://stramien.github.io/stramien/)

## Packages

| Package | Description |
| --- | --- |
| [`@stramien/core`](./packages/core) | The grid engine (no dependencies), its virtualized DOM renderer and the light and dark themes, built on CSS variables |
| [`@stramien/charts`](./packages/charts) | SVG charts without dependencies (`column`, `bar`, `line`, `area`, `pie`, `donut`, `scatter`), the `gridCharts()` panel that charts a cell range, and React and Vue wrappers |
| [`@stramien/angular`](./packages/angular) | Standalone Angular components `<stramien-grid>` and `<stramien-chart>` (`@stramien/angular/charts`), with signal inputs and outputs; works without zone.js |
| [`@stramien/react`](./packages/react) | The `<StramienGrid>` component for React 18 and 19, which renders React cells and detail panels through portals |
| [`@stramien/vue`](./packages/vue) | The `<StramienGrid>` component for Vue 3.3 and later, with scoped slots (`#cell-<colId>`, `#detail`) rendered through `<Teleport>`, and Vue components as cell and detail renderers |

The React peer range is `^18.0.0 || ^19.0.0` (also for `@stramien/charts/react`) and the Vue peer range is `^3.3.0` (also for `@stramien/charts/vue`). Besides the locked React 19 and Vue 3.5, CI runs the adapter and chart tests on the latest React 18 and Vue 3.3, and builds an app on the lowest Angular major of the `@stramien/angular` peer range.

## Features

### Columns and cells

- Column presets that tree-shake and need no dependencies: `currencyColumn` (with accounting notation and sign colors), `percentColumn`, `numberColumn` (decimals, locale and grouping), `barColumn` (progress bars with thresholds, readable by screen readers), `badgeColumn` (tones from a value map or a function), `booleanColumn`, `sparklineColumn` (inline SVG area, line or bar charts colored by trend), `imageColumn` (lazy thumbnails with placeholders), `ratingColumn` (stars with review counts), `relativeTimeColumn` ("5 minutes ago" in any locale, kept current) and `actionsColumn` (icon or text buttons per row, which can be disabled or hidden per row). `createBuiltInColumnTypes()` returns them as a map to pass as `columnTypes`, so a column can say `type: 'currency'` or `type: [...]`.
- Nested column headers: put `ColGroupDef` objects (`{ headerName, children: [...] }`) in `columnDefs` at any depth. Group headers stay aligned across the pinned and center parts of the grid, and the leaf columns keep sorting, filtering, resizing and drag-reordering.
- Per-column `wrapText: true` and `autoHeight: true` (or grid-wide defaults). The pinned-left, center and pinned-right parts of a row keep the same height.
- `cellTone` and `toneColumn()` color values by threshold or sign, such as a red low battery or a green margin.
- Row styles from data with `getRowClass` or `rowClassRules`, tooltips that show the full text of cut-off cells (or your own `tooltip` per column), row numbers, column spanning (`colSpan`) and a fill handle.

### Rows and data

- Row and column virtualization: `virtualization: true` renders only the rows in view, for 10k–100k+ rows at 60fps, and wide grids render only the center columns in view.
- Live data: replace all rows (`setRowData` or the `rowData` prop) and the grid updates only the cells that changed. You can also send the changes with `api.applyTransaction({ add, update, remove })`, or batch a busy feed with `api.applyTransactionAsync(...)`. Cells are patched in place without taking focus, and `enableCellChangeFlash: true` flashes them up or down.
- Server-side data: `rowModelType: 'serverSide'` with a `serverSideDatasource`. Requests are cancelled through an `AbortSignal`, a loading bar shows without blocking the grid, and a failed load shows an error overlay with a retry button.
- Cursor pagination: `serverSideDatasource: { getRowsAfter({ cursor }) }` for APIs that page with cursors, with infinite scroll, retry, and a fresh start on sort or search. Placeholder rows show while a page loads.
- Master–detail rows: `masterDetail: true` adds an expand chevron column and a collapsible detail panel across the full width. From code: `setRowExpanded`, `toggleRowExpanded`, `expandAllRows` and `collapseAllRows`. The detail panel is a framework template: `<ng-template stDetail>` in Angular, a portal in React, DOM elements in vanilla TypeScript.
- Tree data: `treeData: true` with `getDataPath: (row) => string[]` for org charts (`CEO → VP → Lead → Team`) and folder or category trees. It has `treeColumnId` and `groupDefaultExpanded`, adds the missing parent rows with `aggFunc` rollups, sorts among siblings, and keeps ancestors visible when searching and filtering. It uses WAI-ARIA `treegrid` semantics (`ArrowRight` / `ArrowLeft`), and `expandAllTreeNodes` / `collapseAllTreeNodes` or an expand/collapse-all control in the tree column header or toolbar (`treeExpandAllControl`) open and close every level.
- Row grouping: `rowGroup: true` on columns such as Department and Team, `api.setRowGroupColumns([...])`, or Group by in the column menu. Group rows collapse, show child counts and `aggFunc` aggregates, and use the tree data model, so the same expand and collapse APIs, filters and sorting apply. The grouping is saved in the grid state, and CSV export writes the grouped data rows.
- Pivoting: `pivotMode: true` with `pivot: true` on a column turns grouped rows into a pivot table, with a column per pivot key and value column, merged key headers, row totals (`pivotRowTotals`) and grand totals (`pinnedBottomSummary`). It follows filters and live data and exports to CSV and Excel. A bar above the header (`pivotPanelShow`, `rowGroupPanelShow`) shows the rows, columns and values as chips that you add, remove and switch between Sum, Average, Min, Max and Count.
- Pinned rows at the top and bottom (`pinnedTopRowData`, `pinnedBottomRowData`), and `pinnedBottomSummary`, which aggregates a column (`sum`, `avg`, `min`, `max`, `count` or your own `AggFunc`) and updates after filters, edits and live transactions.
- Drag rows by a grip (or Alt+↑/↓) to reorder them.
- Leave out `columnDefs` and the grid picks typed columns from any JSON.

### Search, filters and sorting

- A search box in the toolbar filters across all searchable fields. It takes several terms, ignores case and accents, waits for typing to pause, shows a result count and clears with a button or `Escape`. Per column, `searchable` and `getQuickFilterText` control what it matches. Terms can name a column: `battery<20 status:offline`.
- `text`, `number`, `date` and `set` filters (text, number and date with an optional second AND/OR condition), floating filters, an external filter of your own, and a shop-style filter sidebar with counts per value (`filterPanel`).
- Multi-column sorting. Rows slide into place when sorting or live data moves them.
- Find: highlight matches without hiding rows, and step through them.

### Editing, selection and clipboard

- Inline editing on double-click, `Enter` or `F2`, with `text`, multi-line `largeText`, `number`, `select`, `date` and `checkbox` editors, your own `valueParser`, `valueSetter` and `validator`, `Tab` / `Shift+Tab` to move between cells, and `Cmd/Ctrl+Z` undo and `Cmd/Ctrl+Shift+Z` redo.
- Single, multiple and Shift-range row selection.
- `cellSelection: true` selects blocks of cells by drag, Shift+click or Shift+arrows. The selected cells show their Sum, Avg, Min, Max and Count. A block copies as tab-separated text, and copying several cells pastes as a table in documents and chat apps. Pasting a block from a spreadsheet into editable cells is one undo step.
- A right-click menu (`contextMenu`) that works from the keyboard, with Copy, Copy With Headers, Export All Rows as CSV and items of your own (`getContextMenuItems`). Column menus also summarize what a column holds.

### Layout and appearance

- Drag to resize, reorder and pin columns, and a Columns chooser in the toolbar.
- Pagination bar.
- A gallery of cards as an alternative to the table (`layout`, `layoutToggle`), and rows as cards on narrow screens (`cardLayout`).
- Light, dark and compact themes, and WAI-ARIA keyboard navigation.
- `localeText` replaces every built-in label, placeholder, filter operator and screen reader announcement. The English defaults are exported as `DEFAULT_LOCALE_TEXT`, and `@stramien/core/locales` has Dutch, German, French and Spanish.

### State, export and charts

- `api.getState()`, `api.applyState()` and `api.resetState()`, with `onStateChanged`, save and restore what the user changed.
- CSV export following RFC 4180 (`api.exportDataAsCsv()`, `api.getDataAsCsv()`), and Excel `.xlsx` export without dependencies (`api.exportDataAsExcel()`) with typed numbers and dates, merged group headers and filter buttons. The toolbar can show Export CSV and Export Excel buttons, and `Cmd/Ctrl+C` copies as TSV.
- Charts (`@stramien/charts`, optional, no dependencies): `column`, `bar`, `line`, `area`, `pie`, `donut` and `scatter` SVG charts. `gridCharts()` adds "Chart Selection" to the context menu and opens the chart in a resizable panel. `createChart()` and the framework wrappers (`@stramien/charts/react`, `@stramien/charts/vue`, `@stramien/angular/charts`) draw charts next to the grid that follow its filters, filter the grid when clicked, and export to SVG and PNG.

## Quick start (monorepo)

Requires **Node.js 22.22.3+, 24.15+ or 26+** (what the Angular 22 CLI and ng-packagr 22 accept) and **pnpm 10+**. CI builds and tests on Node 22 and 24.

```bash
pnpm install
pnpm build
pnpm test
```

### Run the demos

The four demo apps (`apps/demo-angular`, `apps/demo-react`, `apps/demo-vue`, `apps/demo-vanilla`) show the same features on the same data:

```bash
pnpm dev:angular   # Angular 22 (signals, zoneless) demo on http://localhost:4200
pnpm dev:react     # React 19 demo on http://localhost:5173
pnpm dev:vue       # Vue 3 demo on http://localhost:5174
pnpm dev:vanilla   # Vanilla TypeScript demo
```

## Usage

### Angular (v18 to v22, signals and zoneless)

Add the stylesheet once in your global `styles.css`:

```css
@import "@stramien/core/styles.css";
```

```ts
import { Component, signal } from '@angular/core';
import {
  StramienGridComponent,
  StCellDirective,
  StDetailDirective,
  type ColumnDefItem,
} from '@stramien/angular';

interface Employee {
  id: number;
  name: string;
  status: string;
  salary: number;
  notes: string;
}

@Component({
  selector: 'app-employees',
  standalone: true,
  imports: [StramienGridComponent, StCellDirective, StDetailDirective],
  template: `
    <stramien-grid
      [rowData]="employees()"
      [columnDefs]="colDefs"
      [masterDetail]="true"
      [globalSearch]="true"
      [pagination]="true"
      [pinnedBottomSummary]="{ labelColId: 'name', label: 'Summary' }"
      rowSelection="multiple"
    >
      <ng-template stCell="status" let-status>
        <span class="badge">{{ status }}</span>
      </ng-template>

      <ng-template [stDetail]="employees()" let-emp>
        <div><strong>{{ emp.name }}</strong>: {{ emp.notes }}</div>
      </ng-template>
    </stramien-grid>
  `,
})
export class EmployeesComponent {
  readonly employees = signal<Employee[]>([/* ... */]);
  readonly colDefs: ColumnDefItem<Employee>[] = [
    {
      headerName: 'Identity',
      children: [
        { field: 'id', width: 80, pinned: 'left', aggFunc: 'count' },
        { field: 'name', pinned: 'left', filter: 'text', floatingFilter: true, editable: true },
      ],
    },
    {
      headerName: 'Details',
      children: [
        { field: 'status', filter: 'set' },
        { field: 'salary', dataType: 'number', editable: true, aggFunc: 'avg' },
        { field: 'notes', minWidth: 240, flex: 1, wrapText: true, autoHeight: true },
      ],
    },
  ];
}
```

`<stramien-grid>` fills its parent's height by default. Give it a height of your own (for example `.grid { height: 60vh }` on `<stramien-grid class="grid">`) and that height wins, or use `heightMode="content"` to make it as tall as its rows.

### React (18 and 19)

```tsx
import '@stramien/core/styles.css';
import { StramienGrid, type ColumnDefItem } from '@stramien/react';

export function EmployeesTable({ rows }: { rows: Employee[] }) {
  const columnDefs: ColumnDefItem<Employee>[] = [
    { field: 'name', pinned: 'left', filter: 'text', floatingFilter: true, editable: true },
    { field: 'status', cellRenderer: ({ value }) => <span className="badge">{String(value)}</span> },
    { field: 'salary', dataType: 'number', aggFunc: 'avg' },
  ];

  return (
    <div style={{ height: 640 }}>
      <StramienGrid
        rowData={rows}
        columnDefs={columnDefs}
        masterDetail
        detailCellRenderer={({ data }) => <div>{data.notes}</div>}
        pinnedBottomSummary={{ labelColId: 'name', label: 'Summary' }}
        globalSearch
        pagination
        rowSelection="multiple"
      />
    </div>
  );
}
```

### Vue 3.3+ (Composition API and scoped slots)

```vue
<script setup lang="ts">
import '@stramien/core/styles.css';
import { StramienGrid, type ColumnDefItem } from '@stramien/vue';

const props = defineProps<{ rows: Employee[] }>();
const columnDefs: ColumnDefItem<Employee>[] = [
  { field: 'name', pinned: 'left', filter: 'text', floatingFilter: true, editable: true },
  { field: 'status', filter: 'set' },
  { field: 'salary', dataType: 'number', aggFunc: 'avg' },
];
</script>

<template>
  <div style="height: 640px">
    <StramienGrid
      :row-data="props.rows"
      :column-defs="columnDefs"
      :master-detail="true"
      :pinned-bottom-summary="{ labelColId: 'name', label: 'Summary' }"
      :global-search="true"
      :pagination="true"
      row-selection="multiple"
    >
      <template #cell-status="{ value }">
        <span class="badge">{{ value }}</span>
      </template>
      <template #detail="{ data }">
        <div>{{ data.notes }}</div>
      </template>
    </StramienGrid>
  </div>
</template>
```

### Vanilla TypeScript

```ts
import '@stramien/core/styles.css';
import { createGrid } from '@stramien/core';

const grid = createGrid(document.getElementById('grid')!, {
  rowData: employees,
  columnDefs: [
    { field: 'name', pinned: 'left', filter: 'text', floatingFilter: true },
    { field: 'salary', dataType: 'number', editable: true, aggFunc: 'avg' },
  ],
  globalSearch: true,
  pagination: true,
  pinnedBottomSummary: { labelColId: 'name', label: 'Summary' },
});
```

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

## Documentation

| Guide | Contents |
| --- | --- |
| [API reference](./docs/api.md) | `GridOptions`, `ColDef` / `ColGroupDef`, `GridApi` methods, and events |
| [Feature guides](./docs/guides.md) | How to use each feature: editing, live data, server-side rows, master–detail, grouping, pivoting, export and more |
| [Charts](./docs/charts.md) | `gridCharts()` for charts of a cell range, `createChart()`, the React, Vue and Angular wrappers, filtering by clicking a chart, and the `--st-chart-*` tokens |
| [Coming from another grid](./docs/coming-from-another-grid.md) | Option, filter model and API names that differ from other grids |
| [Theming and accessibility](./docs/theming.md) | `--st-*` CSS custom properties, `@layer` overrides, dark and compact modes, and keyboard shortcuts |

## Theming

Import `@stramien/core/styles.css` (wrapped in `@layer stramien.base, stramien.theme`) and set any `--st-*` CSS custom property, or set `theme="auto" | "light" | "dark"` and `density="default" | "compact" | "comfortable"`. The default, `auto`, follows the operating system's light or dark mode; pass `theme="light"` in an app that is always light. See [docs/theming.md](./docs/theming.md) for the full token reference.

## Limitations

- Right-to-left layouts (`dir="rtl"`) are not supported yet.
- Printing prints the rows the grid has rendered (those in view plus a few around them), in the light palette and without the toolbar and pager. Use CSV or Excel export for the full data. See [Printing](./docs/theming.md#printing).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup and pull request guidelines.

## License

[MIT](./LICENSE) © 2026 Erik-Jan van Baaren
