# @stramien/charts

SVG charts for [Stramien](https://github.com/stramien/stramien) grids, without dependencies.

## Install

```bash
pnpm add @stramien/core @stramien/charts
```

## Usage

A chart panel in the grid, opened from the context menu ("Chart Selection") or a toolbar button:

```ts
import '@stramien/core/styles.css';
import '@stramien/charts/styles.css';
import { createGrid } from '@stramien/core';
import { gridCharts } from '@stramien/charts';

createGrid(el, {
  rowData: sales,
  columnDefs,
  cellSelection: true,
  plugins: [gridCharts({ toolbarButton: true })],
});
```

A chart next to a grid, which follows its filters and filters it back on a click:

```ts
import { createChart } from '@stramien/charts';

createChart(chartEl, {
  api,
  type: 'column',
  category: 'region',
  values: ['revenue', 'profit'],
  clickAction: 'filter',
});
```

Pass `data` in place of `api` to chart plain rows.

## What it has

- Seven chart types: `column`, `bar`, `line`, `area`, `pie`, `donut` and `scatter`, with stacking for columns, bars and areas.
- A docked chart panel (`gridCharts()`, `attachGridCharts()`) that plots the selected cells, the selected rows or the filtered rows, with pickers for the columns and SVG and PNG downloads.
- Components for React (`@stramien/charts/react`), Vue (`@stramien/charts/vue`) and Angular (`@stramien/angular/charts`).
- The grid's column names, formats, aggregations, theme and language (English, Dutch, German, French, Spanish).
- Keyboard access to every bar, slice and point, with names for screen readers.

## Documentation

The documentation ships in this package and matches the installed version: [docs/charts.md](./docs/charts.md) has every option, [llms.txt](./llms.txt) is a map for coding agents and [CHANGELOG.md](./CHANGELOG.md) lists every release. The grid's own docs are in [@stramien/core](../core/README.md#documentation).
