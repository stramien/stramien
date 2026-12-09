# Stramien (Yet Another Grid)

[![CI](https://github.com/stramien/stramien/actions/workflows/ci.yml/badge.svg)](https://github.com/stramien/stramien/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-2563eb.svg)](https://stramien.github.io/stramien/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A modern, framework-agnostic TypeScript data grid built with a **zero-dependency core engine** and built-in virtualized DOM renderer, with first-class **Angular (v18 to v22, Signals, zoneless)**, **React (18/19)**, and **Vue (3.3+)** adapters.

### Live Playgrounds

Try all four identical interactive playgrounds directly on GitHub Pages. Each has the same tabs: Employees (the full feature tour), Devices, Products, Tasks, Sales, Charts, Pivot, Audit log and Instant grid:

- **[Angular 22 Playground (Signals + Zoneless)](https://stramien.github.io/stramien/angular/)**
- **[React 19 Playground (Portals)](https://stramien.github.io/stramien/react/)**
- **[Vue 3 Playground (Teleport + Scoped Slots)](https://stramien.github.io/stramien/vue/)**
- **[Vanilla TypeScript Playground](https://stramien.github.io/stramien/vanilla/)**

[![Stramien React playground with its demo tabs: grouped column headers, a pinned sparkline trend column, an expanded detail row, row actions and a pinned summary row](./docs/demo-screenshot.png)](https://stramien.github.io/stramien/)

## Packages

| Package | Description |
| --- | --- |
| [`@stramien/core`](./packages/core) | Zero-dependency data grid engine, virtualized DOM renderer, and CSS-variable light/dark theme system |
| [`@stramien/charts`](./packages/charts) | Zero-dependency SVG charts (`column`, `bar`, `line`, `area`, `pie`, `donut`, `scatter`), interactive `gridCharts()` range panel, and React/Vue wrappers |
| [`@stramien/angular`](./packages/angular) | Modern Angular standalone `<stramien-grid>` and `<stramien-chart>` (`@stramien/angular/charts`) components, Signal inputs/outputs, zoneless-ready |
| [`@stramien/react`](./packages/react) | React 18/19 `<StramienGrid>` component with Portal-based custom React cell and Master–Detail renderers |
| [`@stramien/vue`](./packages/vue) | Vue 3.3+ `<StramienGrid>` component with `<Teleport>`-based scoped slots (`#cell-<colId>`, `#detail`) and Vue component renderers |

The React peer range is `^18.0.0 || ^19.0.0` (also for `@stramien/charts/react`) and the Vue peer range is `^3.3.0` (also for `@stramien/charts/vue`). Besides the locked React 19 and Vue 3.5, CI runs the adapter and chart tests on the latest React 18 and Vue 3.3, and builds an app on the lowest Angular major of the `@stramien/angular` peer range.

## Features

- **Built-in Column Types, Sparklines & Row Actions:** Reusable `columnTypes` registry (`type: 'currency'` or `type: [...]`) plus tree-shakeable zero-dependency presets: `currencyColumn` (including accounting notation & sign coloring), `percentColumn`, `numberColumn` (decimals, locale and grouping), `barColumn` (accessible threshold progress bars), `badgeColumn` (tones from a value map or a function), `booleanColumn`, `sparklineColumn` (inline SVG area/line/bar charts with trend coloring), `imageColumn` (lazy thumbnails with placeholders), `ratingColumn` (stars with review counts), `relativeTimeColumn` ("5 minutes ago" in any locale, kept current), `actionsColumn` (icon/text row action buttons with per-row disabled/hidden state), and `createBuiltInColumnTypes()`.
- **Integrated & Companion Charts (`@stramien/charts`):** Optional zero-dependency SVG charts (`column`, `bar`, `line`, `area`, `pie`, `donut`, `scatter`) via `gridCharts()` ("Chart selection" context menu + resizable docked panel) and `createChart()` / framework wrappers (`@stramien/charts/react`, `@stramien/charts/vue`, `@stramien/angular/charts`) with live filtering, click-to-filter, and SVG/PNG export.
- **Built-in Global Search:** One toolbar search box to filter across all searchable fields (multi-term, case- & diacritic-insensitive, debounced, with result count, clear button, `Escape` to clear, and per-column `searchable` / `getQuickFilterText` controls).
- **Text Wrap & Auto Row Height:** Per-column `wrapText: true` and `autoHeight: true` (plus grid-level defaults) with synchronized row height measurement across pinned-left, center, and pinned-right zones.
- **Multi-Level Column Headers:** Arbitrary nested `ColGroupDef` (`{ headerName, children: [...] }`) in `columnDefs` with sticky group headers aligned across pinned-left, center, and pinned-right zones, preserving leaf sort, filter, resize, and drag-reorder.
- **Master–Detail Rows:** `masterDetail: true` with an inline expand chevron column, full-width collapsible detail panel spanning pinned and center zones, programmatic API (`setRowExpanded`, `toggleRowExpanded`, `expandAllRows`, `collapseAllRows`), and native framework templates (`<ng-template stDetail>` in Angular, React Portals in React, DOM elements in Vanilla).
- **Tree Data (Hierarchical Rows):** `treeData: true` + `getDataPath: (row) => string[]` for org charts (`CEO → VP → Lead → Team`) and folder/category hierarchies, with `treeColumnId`, `groupDefaultExpanded`, auto-synthesized group rows with `aggFunc` rollups, sibling-only sorting, ancestor-preserving search/filtering, WAI-ARIA `treegrid` semantics (`ArrowRight` / `ArrowLeft`), `expandAllTreeNodes` / `collapseAllTreeNodes` APIs, and an optional expand/collapse-all control in the tree column header or toolbar (`treeExpandAllControl`).
- **Row Grouping:** group rows by column values (`rowGroup: true` on e.g. Department and Team, or `api.setRowGroupColumns([...])`, or **Group by** in the column menu) into collapsible group rows with `aggFunc` aggregates and child counts, built on the tree data model (same expand/collapse APIs, filtering and sorting). Grouping is saved in the grid state, and CSV export writes the grouped data rows.
- **Pivoting:** `pivotMode: true` with `pivot: true` on a column turns grouped rows into a pivot table, with a column per pivot key and value column, merged key headers, row totals (`pivotRowTotals`) and grand totals (`pinnedBottomSummary`). It follows filters and live data, and exports to CSV and Excel. A group bar above the header (`pivotPanelShow`, `rowGroupPanelShow`) shows the rows, columns and values as chips to add, remove and switch between Sum, Average, Min, Max and Count.
- **Pinned Summary Rows (Top & Bottom):** Sticky `pinnedTopRowData` / `pinnedBottomRowData` plus live declarative `pinnedBottomSummary` aggregation (`sum`, `avg`, `min`, `max`, `count`, or custom `AggFunc`) that updates automatically on filter, edit, or live transaction ticks.
- **Translatable Text:** `localeText` replaces every built-in label, placeholder, filter operator and screen reader announcement (English defaults exported as `DEFAULT_LOCALE_TEXT`), with Dutch, German, French and Spanish included in `@stramien/core/locales`.
- **Row & Column Virtualization:** Windowed vertical rendering (`virtualization: true`) for 10k–100k+ rows at 60fps across pinned-left, center, and pinned-right zones, and windowed center columns for wide grids.
- **Inline Cell Editing & Undo/Redo:** Double-click / `Enter` / `F2` inline editing (`text`, multi-line `largeText`, `number`, `select`, `date`, `checkbox`), custom `valueParser`/`valueSetter`/`validator`, `Tab`/`Shift+Tab` traversal, and `Cmd/Ctrl+Z` undo / `Cmd/Ctrl+Shift+Z` redo.
- **Live Data Updates:** replace all the data (`setRowData` or the `rowData` prop) and the grid updates only the cells that changed, or send the changes with `api.applyTransaction({ add, update, remove })`, or batch a busy feed with `api.applyTransactionAsync(...)`. Cells are patched in place without stealing focus, with directional cell change flashing (`enableCellChangeFlash: true`).
- **Grid State Persistence & Column Chooser:** `api.getState()` / `api.applyState()` / `api.resetState()` + `onStateChanged` + built-in toolbar **Columns** chooser popover.
- **Cell Range Selection & Paste:** `cellSelection: true` selects blocks of cells by drag, Shift+click or Shift+arrows, copies them as tab-separated text and pastes spreadsheet blocks into editable cells as one undo step.
- **Colored Values & Spreadsheet Feel:** `cellTone` / `toneColumn()` color values by thresholds or sign (red low battery, green margin), selected cells show their Sum, Avg, Min, Max and Count, column menus summarize what a column holds, and copying several cells pastes as a table in documents and chat apps.
- **Find & Follow:** search with column terms (`battery<20 status:offline`), rows that slide into place when sorting or live data moves them, and placeholder rows while loading.
- **Gallery View & Filter Sidebar:** switch between a table and a gallery of cards (`layout`, `layoutToggle`), and filter from a shop-style sidebar with counts per value (`filterPanel`).
- **Drag to Reorder, Cards on Phones, Instant Grids:** drag rows by a grip (or Alt+↑/↓), show rows as cards on narrow screens (`cardLayout`), and leave out `columnDefs` to have the grid pick typed columns from any JSON.
- **Cursor Pagination:** `serverSideDatasource: { getRowsAfter({ cursor }) }` for APIs that page with cursors, with infinite scroll, retry and a fresh start on sort or search.
- **Row Styles, Tooltips & Context Menu:** color rows from their data with `getRowClass` / `rowClassRules`, show the full text of cut-off cells on hover (or your own `tooltip` per column), and a keyboard-accessible right-click menu (`contextMenu`) with Copy, Copy with headers, Export all rows as CSV and items of your own (`getContextMenuItems`).
- **CSV and Excel Export & Clipboard Copy:** RFC-4180 `api.exportDataAsCsv()` / `api.getDataAsCsv()`, Excel `.xlsx` files with typed numbers and dates, merged group headers and filter buttons (`api.exportDataAsExcel()`, no dependencies), toolbar **Export CSV** and **Export Excel** buttons, and `Cmd/Ctrl+C` TSV clipboard copy.
- **Server-Side / Async Data Source:** `rowModelType: 'serverSide'` + `serverSideDatasource` with `AbortSignal` cancellation, non-disruptive loading bar, and retryable error overlay.
- **Sorting, Column Filtering, Pagination, Column Interactions & Row Selection:** Multi-sort, row numbers, column spanning (`colSpan`), find (highlight matches and step through them), a fill handle, `text`/`number`/`date`/`set` filters (text, number and date with an optional second AND/OR condition) + floating filters, a custom external filter, pagination bar, drag resize/reorder/pinning, single/multi/Shift-range selection, Light/Dark/Compact themes, and WAI-ARIA keyboard navigation.

## Quick Start (Monorepo)

Requires **Node.js 22.22.3+, 24.15+ or 26+** (what the Angular 22 CLI and ng-packagr 22 accept) and **pnpm 10+**. CI builds and tests on Node 22 and 24.

```bash
pnpm install
pnpm build
pnpm test
```

### Run the Playgrounds

All four playgrounds (`apps/demo-angular`, `apps/demo-react`, `apps/demo-vue`, `apps/demo-vanilla`) implement the exact same feature set for side-by-side parity:

```bash
pnpm dev:angular   # Angular 22 (Signals + Zoneless) demo on http://localhost:4200
pnpm dev:react     # React 19 demo on http://localhost:5173
pnpm dev:vue       # Vue 3 demo on http://localhost:5174
pnpm dev:vanilla   # Vanilla TypeScript demo
```

## Usage

### Angular (v18 to v22, Signals & Zoneless)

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
        <div><strong>{{ emp.name }}</strong> — {{ emp.notes }}</div>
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

### React (18 / 19)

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

### Vue 3.3+ (Composition API + Scoped Slots)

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

## ESM Only

The packages ship as ES modules only. There is no CommonJS build: the export maps have `types`, `import` and `default` conditions and no `require` condition (`@stramien/angular`, built by ng-packagr, has `types` and `default`). Vite, webpack 5, Next.js and the Angular CLI load them without any setup, and Node 22.12 and later can also `require()` them.

Vitest works out of the box. Jest does not: it runs tests as CommonJS and leaves `node_modules` untransformed, so the first test stops with `Must use import to load ES Module`. There are two ways around that.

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
| [API Reference](./docs/api.md) | `GridOptions`, `ColDef` / `ColGroupDef`, `GridApi` methods, and events |
| [Feature Guides](./docs/guides.md) | Inline editing, live `applyTransaction`, server-side datasource, Master–Detail, pinned summary, text wrap, and state persistence |
| [Integrated & Companion Charts](./docs/charts.md) | `gridCharts()` range charting, `createChart()`, React/Vue/Angular wrappers, click-to-filter, and `--st-chart-*` tokens |
| [Coming from another grid](./docs/coming-from-another-grid.md) | Option, filter model and API names that differ from other grids |
| [Theming & Accessibility](./docs/theming.md) | `--st-*` CSS custom properties, `@layer` overrides, dark/compact modes, and keyboard shortcuts |

## Theming

Import `@stramien/core/styles.css` (wrapped in `@layer stramien.base, stramien.theme`) and customize any `--st-*` CSS custom property or toggle `theme="auto" | "light" | "dark"` and `density="default" | "compact" | "comfortable"`. The default, `auto`, follows the operating system's light or dark mode; pass `theme="light"` in an app that is always light. See [docs/theming.md](./docs/theming.md) for the full token reference.

## Limitations

- **Right-to-left layouts** (`dir="rtl"`) are not supported yet.
- **Printing** prints the rows the grid has rendered (those in view plus a few around them), in the light palette and without the toolbar and pager. Use CSV or Excel export for the full data. See [Printing](./docs/theming.md#printing).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup and pull request guidelines.

## License

[MIT](./LICENSE) © 2026 Erik-Jan van Baaren
