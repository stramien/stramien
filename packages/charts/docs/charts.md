# Charts (`@stramien/charts`)

`@stramien/charts` draws SVG charts from Stramien grids. It has no dependencies, and the charts work with a keyboard and screen readers. `@stramien/core` stays chart-free; install `@stramien/charts` only where you use it.

## Installation

```bash
pnpm add @stramien/charts
```

Import the stylesheet once after `@stramien/core/styles.css`:

```ts
import '@stramien/core/styles.css';
import '@stramien/charts/styles.css';
```

## 1. Interactive grid charts (`gridCharts`)

Pass `plugins: [gridCharts()]` on any Stramien grid to enable **Chart Selection** in the right-click context menu, an optional toolbar toggle, and a live resizable docked chart panel (`position: 'bottom' | 'right'`). The options are listed under [The chart panel](#the-chart-panel-gridcharts).

```ts
import { createGrid } from '@stramien/core';
import { gridCharts } from '@stramien/charts';

const api = createGrid(el, {
  rowData: sales,
  columnDefs,
  cellSelection: true,
  plugins: [
    gridCharts({
      position: 'bottom',
      toolbarButton: true,
      defaultType: 'column',
    }),
  ],
});
```

Or attach imperatively after `createGrid`:

```ts
import { attachGridCharts } from '@stramien/charts';

const charts = attachGridCharts(api, { position: 'right' });
charts.open('filtered');
```

A grid has one chart panel. On a grid that already has one (from `gridCharts()` or an earlier call), `attachGridCharts()` applies its options to that panel and returns a handle that controls it.

## 2. Charts next to the grid or in a detail panel (`createChart`)

Use `createChart()` (or framework components) to mount charts bound either to a live `GridApi` or to a plain `data` array (such as a row's trend history inside a Master–Detail panel).

### Vanilla TypeScript

```ts
import { createChart } from '@stramien/charts';

const chart = createChart(chartEl, {
  api,
  type: 'column',
  title: 'Revenue & Profit by Region',
  category: 'region',
  values: ['revenue', 'profit'],
  clickAction: 'filter',
});
```

### React (`@stramien/charts/react`)

```tsx
import { StramienChart } from '@stramien/charts/react';

<StramienChart
  api={gridApi}
  type="donut"
  title="Revenue Share by Product"
  category="product"
  values={['revenue']}
  height={220}
  clickAction="filter"
/>
```

### Vue 3 (`@stramien/charts/vue`)

```vue
<script setup lang="ts">
import { StramienChart } from '@stramien/charts/vue';
</script>

<template>
  <StramienChart
    :api="gridApi"
    type="column"
    category="region"
    :values="['revenue', 'profit']"
    click-action="filter"
  />
</template>
```

The Vue and React components pass the chart only the props that changed. An array with the same items, such as the inline `:values` above, an inline `referenceLines` array whose lines have the same values (dates compared by their time), or a new `@datum-click` listener is no change, so a parent that renders again for something else does not make the chart read its data and draw again.

### Angular (`@stramien/angular/charts`)

```ts
import { StramienChartComponent } from '@stramien/angular/charts';
```

```html
<stramien-chart
  [api]="gridApi"
  type="area"
  category="quarter"
  [values]="['revenue']"
  [height]="220"
  clickAction="filter"
/>
```

## Chart options

`createChart(container, options)` and the framework components take these options. `chart.update(partial)` changes them later.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `api` | `GridApi` | | The grid to chart. The chart follows its data, filters, sorting, selection, pages, theme and language. |
| `data` | `TData[]` | | Rows to chart without a grid, such as a row's history in a detail panel. |
| `type` | `'column' \| 'bar' \| 'line' \| 'area' \| 'pie' \| 'donut' \| 'scatter'` | `'column'` | |
| `scope` | `'filtered' \| 'displayed' \| 'all' \| 'selected' \| 'cellRange'` | `'filtered'` | Which rows of the grid to plot: those that match the filters, those on screen (the current page), all rows, the selected rows, or the selected block of cells. |
| `category` | `string` | first text column | Column id or field to plot by. |
| `values` | `Array<string \| ChartSeriesDef>` | see below | The columns to plot. For `scatter` the first is X and the second Y. |
| `xField` / `yField` / `sizeField` | `string` | | Columns of a `scatter` chart: X, Y and the size of the points. |
| `stacked` | `boolean` | `false` | Stack the series of a `column`, `bar` or `area` chart. Positive values stack up from zero and negative values down from it. |
| `aggFunc` | `'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| 'none'` | the column's `aggFunc`, else `'sum'` | How rows with the same category become one value. |
| `maxSlices` | `number` | `8` | Slices of a `pie` or `donut` before the rest becomes "Other" (its datum has `isOther: true`). At most `8`, the number of series colors, so no two slices share a color. "Other" is drawn in the neutral `--st-chart-other`. |
| `title` / `subtitle` | `string` | | Shown above the chart, and in exported images. |
| `legend` | `boolean` | on with several series, and for pie and donut | |
| `gridlines` | `boolean` | `true` | |
| `dataLabels` | `boolean` | `false` | Values on bars and points where there is room. |
| `referenceLines` | `ChartReferenceLine[]` | | Dashed marker lines at a category (a launch date) or at a value (a target). See [Reference lines](#reference-lines). |
| `height` | `number` | height of the container, else `240` | In pixels. |
| `theme` | `'auto' \| 'light' \| 'dark' \| 'inherit'` | the grid's theme | For a chart outside a grid. |
| `clickAction` | `'none' \| 'filter' \| 'select'` | `'none'` | What a click (or Enter) on a bar, slice or point does to the grid. See [Clicking a chart](#clicking-a-chart). |
| `onDatumClick` | `(event) => void` | | Called with `{ datum, chart, event }` for a click or Enter on a bar, slice or point. `datum` has the category, value, the rows behind it (`rows`, `rowIds`) and more; `isOther` is `true` on the "Other" slice of a pie or donut. |
| `ariaLabel` | `string` | the title | Name of the chart for screen readers. |
| `emptyMessage` | `string` | "No numeric data to plot" | |
| `localeText` | `Partial<ChartLocaleText>` | | Replaces chart texts. See [Translations](#translations). |

A chart instance has `update(options)`, `refresh()`, `exportSvg(fileName?)`, `exportPng(fileName?)`, `getElement()` and `destroy()`.

### Which columns a chart plots

Without `values`, a chart plots the numeric columns of the grid (not a column named `id`), up to six. It leaves out columns on a very different scale from the first one, more than twenty times larger or smaller: revenue in the hundreds of thousands and a score from 1 to 10 share one axis, and the score would be a flat line at the bottom. Name the columns in `values` to plot them whatever their scale. A chart of a cell range plots the numeric columns in the range, up to six.

When a category holds several rows (a grouped grid, or a region that appears on many rows), the chart draws one combined value a category, and its own pick follows each column's `aggFunc`:

- When some columns add up (`aggFunc: 'sum'` or `'count'`), it plots only those. A column without an `aggFunc` would be summed, and a total of unit prices means nothing; an `avg` column, such as a margin, would be a flat line next to totals.
- The yardstick for the scale is the largest of those columns, judged on the totals the chart draws, not on single rows. On the Sales tab of the demos, grouped by region, that is Revenue; Units (a hundred times smaller) are left out.
- Without any column that adds up, it plots the columns with an `aggFunc`, and without any `aggFunc` at all, every numeric column, summed.

A chart-wide `aggFunc` (or the panel's aggregation) changes the values drawn and their scale, not which columns count as measures. A scatter chart plots a point a row and keeps the rule of the first column. Name the columns in `values` (or pick them in the panel) to plot an average or a price anyway.

A value can be a column id or an object:

```ts
values: [
  'revenue',
  { field: 'profit', label: 'Net profit', color: '#0a7', aggFunc: 'avg' },
  { field: 'margin', valueFormatter: (v) => `${v.toFixed(1)}%` },
]
```

| Property | Description |
| --- | --- |
| `field` | Column id, or a property path in the rows. |
| `label` | Name in the legend and tooltips. Default: the column's `headerName`. |
| `color` | Any CSS color. Default: `--st-chart-1` to `--st-chart-8`. |
| `aggFunc` | Aggregation for this series. |
| `valueFormatter` | `(value: number) => string` for tooltips, labels and the axis. Default: the column's `valueFormatter`. |
| `valueGetter` | `(row) => unknown`, for plain `data` without grid columns. |
| `valueAxis` | `'primary'` (default) or `'secondary'`. See [A second value axis](#a-second-value-axis). |

The axis uses the format of the series when all series format a value the same way (one series, or several in the same currency or unit). Otherwise it shows short plain numbers (`150K`).

A category column with `dataType: 'date'` is plotted in time order, whatever the sort of the grid.

### A second value axis

Two measures on very different scales, such as course completions next to learner counts, can each get their own axis. Put the smaller one on the secondary axis:

```ts
values: ['learners', { field: 'completions', valueAxis: 'secondary' }]
```

Series on the secondary axis get a scale of their own, with its labels on the right of the plot. It has as many ticks as the left axis, so its labels sit on the same gridlines, and zero is on the same gridline on both axes when both show zero, unless the values of one axis are all above zero and those of the other all below it. The gridlines follow the left axis. When the legend switches off every series of the left axis, they follow the right one. The legend, the table for screen readers and the chart's description add "(right axis)" to the name of each series on it (`chartSeriesSecondaryAxis` in `localeText`). Tooltips and exported images work as for any other series.

The secondary axis works on `line`, `area` and `column` charts. Columns of both axes stand side by side in each category, each measured against its own axis. `valueAxis` is ignored on a stacked chart, where all series stack on one axis, and on `bar`, `pie`, `donut` and `scatter` charts. The right axis stays on the right in a right-to-left page, because the plot itself is not mirrored. That is why the option is named `'secondary'` and not `'right'`.

### Reference lines

`referenceLines` draws dashed lines across the plot of a `column`, `bar`, `line` or `area` chart:

```ts
referenceLines: [
  { axis: 'category', value: new Date(2026, 2, 12), label: 'Launch', tone: 'danger' },
  { axis: 'value', value: 2000, label: 'Target', tone: 'success' },
  { axis: 'value', value: 30, valueAxis: 'secondary', label: 'Completion goal' },
]
```

| Property | Description |
| --- | --- |
| `axis` | `'category'`: a line at a category, upright on column, line and area charts and level on a bar chart. `'value'`: a line at a number on the value axis. |
| `value` | For a category line, the category's label or value. On a date category it can be a `Date`, a timestamp or a `YYYY-MM-DD` text. It marks that day, the category whose days hold it (a month, when the column's `valueFormatter` groups dates by month), or the point between the two dates around it when no row has that day. For a value line, a number. |
| `label` | Text beside the line, inside the plot. It goes on whichever side of the line has room and is shortened with … when the plot is too narrow. |
| `tone` | `'neutral'` (default), `'info'`, `'success'`, `'warning'` or `'danger'`. |
| `valueAxis` | For a value line on a chart with a second axis: `'secondary'` measures `value` against the right axis. |

A category line whose category the chart does not have, a date before the first or after the last date, and a value outside its axis are left out. A value line on an axis with no series on screen is left out too. Reference lines are not drawn on `pie`, `donut` and `scatter` charts.

The lines are drawn over the series but take no clicks, hover or focus: the pointer reaches the bar or point below. Screen readers get them from the chart's description ("Reference line Target at 2,000"; `chartReferenceLine` and `chartReferenceLineLabelled` in `localeText`). They are in exported images.

The colors are `--st-chart-ref-neutral` (the axis text color) and `--st-chart-ref-info`, `-success`, `-warning` and `-danger`, which follow the grid's `--st-info`, `--st-success`, `--st-warning` and `--st-danger` inside a grid and have the same light and dark values outside one.

### Clicking a chart

With `clickAction: 'filter'`, a click on a bar, slice or point filters the grid to that category, using the column's own filter (set, text or date). The chart keeps showing the other categories with the chosen one highlighted. A second click on it clears the filter. A date category filters to its first and last day with an "in range" date filter: one day, or a whole month or year when the column's `valueFormatter` groups dates that way. Labels whose days interleave, such as weekdays or hours, filter by the label instead. The bar of empty cells (labelled —) filters to the blanks. The "Other" slice of a pie or donut does not filter. A real category with the same text does.

With `clickAction: 'select'`, a click selects the rows behind the bar, slice or point, and fires `selectionChanged` once. A second click clears the selection. The grid needs `rowSelection`.

### Scatter charts

A scatter chart draws a point for each row, at the values of `xField` and `yField` (or the first two `values`), and titles both axes with the column names. `sizeField` sets the size of the points. Rows are not combined.

### Large data

Rows with the same category are aggregated, so a chart of 100,000 rows by region is a handful of bars. A chart with more categories than fit draws a sample: at most 300 bars, or 1,200 points of a line, area or scatter chart. The sample of a line or area chart keeps the lowest and highest values of each stretch, so the shape stays. The sample of a scatter chart spreads evenly over the rows and always keeps the points with the lowest and highest X and Y, so outliers stay. Rows without an X or a Y are not counted as points. The chart then says "Showing 300 of 12,000 points" below the plot, and in an exported image.

## The chart panel (`gridCharts`)

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `position` | `'bottom' \| 'right'` | `'bottom'` | Where the panel docks. In a narrow or low grid it opens as a drawer over the rows. |
| `open` | `boolean` | `false` | Open the panel. A framework can bind it; the panel only opens or closes when the value changes. |
| `onOpenChange` | `(open: boolean) => void` | | Called when the panel opens or closes. |
| `defaultType` | `ChartType` | `'column'` | |
| `allowedTypes` | `ChartType[]` | all seven | The types in the switcher, in this order. |
| `fallbackScope` | `'filtered' \| 'displayed' \| 'all' \| 'selected'` | `'filtered'` | The rows to plot when no block of cells is selected. |
| `panelSize` | `number` | `260` (bottom), `380` (right) | Height or width in pixels. The user can drag the edge. Without it, a bottom panel takes at most 45% of the grid's height (not below 170px), so that rows stay in sight; a grid with `heightMode: 'content'` keeps 260px. |
| `toolbarButton` | `boolean` | `false` | A Chart button in the grid's toolbar. |
| `contextMenu` | `boolean` | `true` | Add "Chart Selection" to the context menu. See [Context menu](#context-menu). |
| `contextMenuLabel` | `string` | "Chart Selection" | |
| `columnPicker` | `boolean` | `true` | Show the Category, Values and Combine rows pickers. |
| `clickAction` | `'none' \| 'filter' \| 'select'` | `'none'` | As for a chart. |
| `chartOptions` | object | | For the chart in the panel: `category` and `values` (the columns it starts with), `stacked` (the starting state of the Stacked button), `aggFunc`, `maxSlices`, `title`, `subtitle`, `gridlines`, `dataLabels`, `referenceLines` and `onDatumClick`. A series in `values` keeps its `valueAxis` when the user picks columns. |
| `localeText` | `Partial<ChartLocaleText>` | | Replaces chart texts. |

Options passed with `gridCharts()` are declarative: pass the plugin again with other options (as a framework does on every render) and the panel follows. An option you no longer pass goes back to its default. What the user did in the meantime, such as resizing the panel or closing it, stays.

A new function alone, such as an inline `onOpenChange`, `chartOptions.onDatumClick`, or a `valueFormatter` or `valueGetter` in `chartOptions.values`, is no change either: the panel calls the latest one, without drawing the chart again. What the chart already drew with an earlier function stays until it draws again, when the data or another option changes: labels from an earlier `valueFormatter`, and also the plotted values from an earlier `valueGetter`. A `valueGetter` that now returns other values for the same rows does not redraw the chart by itself; to show them at once, call `update()` on the handle of `attachGridCharts()`, which always draws the chart anew.

`attachGridCharts(api, options)` returns a handle:

| Method | Description |
| --- | --- |
| `open(scope?)` / `close()` / `toggle()` / `isOpen()` | |
| `setType(type)` | |
| `update(options)` | Changes options. These stay in effect until you change them again. |
| `destroy()` | Removes the panel. |

### What the user sees

"Chart Selection" plots the selected block of cells. With one cell selected it plots the selected rows if there are several, and otherwise the rows of `fallbackScope`. The panel says which: "Selected cells", "Selected rows", "Filtered rows". The chart follows the grid while the panel is open; a closed panel does no work.

The panel has a **Category** select and a **Values** list to choose the columns, the chart types, a **Stacked** button (disabled for types that cannot stack), and SVG and PNG download buttons. A pie or donut plots one value and a scatter chart two, so ticking another value there replaces the oldest. While the chart plots a block of cells the Category and Values pickers are disabled and show the columns of the block.

A **Combine rows** select says how the rows of a category are combined: Sum, Average, Minimum, Maximum or Count. It starts from each column's `aggFunc` (a sum when it has none), and says "Per column" when those differ. A choice there applies to all values, also those described with an `aggFunc` in `chartOptions.values`. It is disabled when each category is one row, and for a scatter chart, which draws a point for each row. Give a column such as a score or a percentage `aggFunc: 'avg'`, so that the chart does not add them up.

### Context menu

`gridCharts()` adds "Chart Selection" after the grid's own menu items, or after the items of your `getContextMenuItems`. On a grid without `contextMenu` this turns the menu on, with Copy, Copy With Headers and Export All Rows as CSV above the chart item. To keep the grid without a menu, pass `gridCharts({ contextMenu: false, toolbarButton: true })`. The grid's `contextMenu: false` also keeps the item out, and so does a `getContextMenuItems` that returns no items for a cell.

### Server-side rows

In the server-side row model the grid holds the rows it loaded, not all rows that match the filters. A chart plots those, and the panel says "Loaded rows". With pages that is the current page. With a cursor datasource it is the rows loaded so far, until the last page is in. The panel asks the grid with `api.hasMoreRows()`. For totals over all rows on the server, fetch them yourself and pass them to `createChart({ data })`.

## Keyboard and screen readers

A chart is one stop in the tab order. Inside it, the arrow keys move between bars, slices or points, and Home and End go to the first and last. Enter or Space does what a click does. Focus stays on the same point when the chart is drawn again, for example after it filtered the grid. Tab moves on to the legend, where each item switches a series off and on.

Every bar, slice and point has a name for screen readers ("EMEA, Revenue: 400"), and a focused one has a visible outline. A chart of plain `data` also has its values as a table that only screen readers get, up to 100 rows. A chart of a grid has none, because the grid is that table.

In the panel, Escape closes the Values list and then the panel. Focus returns to the toolbar button, else to the cell the panel was opened from, else, when that row is gone, to the grid. The edge of the panel is a separator that the arrow keys move.

In forced colors mode (Windows high contrast) the bars, slices, points and legend swatches keep their series colors, axis text and lines take the system colors, and a focused point gets a system-color outline.

## Exporting

`chart.exportSvg('sales.svg')` downloads an SVG and returns its markup; without a file name it only returns the markup. `chart.exportPng('sales.png')` downloads a PNG at twice the size of the chart on screen (three times on a screen of that density), so that it stays sharp in a document or a slide. The image has the title, the subtitle and the legend, the colors of the theme on screen and its background, so a chart exported in dark mode is readable anywhere. Series switched off in the legend are left out.

## Translations

Charts take their language from the grid: a grid with `localeText` from `@stramien/core/locales` (`nl`, `de`, `fr`, `es`) has its charts in that language, also when you spread the translation and change a few texts. The grid's texts carry a `localeCode` (`'nl'`) that the charts go by. For another language, pass the chart texts yourself:

```ts
gridCharts({ localeText: { chartStacked: 'Staplad', chartClose: 'Stäng diagrammet' } });
```

`DEFAULT_CHART_LOCALE_TEXT`, exported from `@stramien/charts`, has every key. `chartSampled` takes `{shown}` and `{total}`, `chartSeriesSecondaryAxis` takes `{series}`, and `chartReferenceLine` and `chartReferenceLineLabelled` take `{value}` and `{label}`.

## Theming

Charts use the grid's `--st-*` variables, so they follow the light, dark and custom themes. Series colors are `--st-chart-1` to `--st-chart-8`, and the "Other" slice of a pie or donut is `--st-chart-other`, a neutral gray. The default palette has a light and a dark value for each slot (`--st-chart-1-light`, `--st-chart-1-dark` and so on), and neighboring slots differ in hue and lightness. Slots 1 to 6, the ones most charts use, also stay apart for color-blind readers; slot 7 (violet) is close to slot 1 (blue) for them. In a line chart the lines also differ in pattern: series 1 is solid and series 2 to 8 each have their own dash pattern, which the legend shows as well.

The series colors do not follow `--st-accent`, so a theme accent never lands on the same color as one of the slots. A theme that wants its accent as the first series, or its own palette, sets the slots on `.st-chart`:

```css
.my-theme .st-chart {
  --st-chart-1: var(--st-accent);
  --st-chart-2: #b45309;
}
```

To change one slot in light and dark mode at once, set its `-light` and `-dark` values instead. Browsers without `light-dark()` get the light values, or the dark ones when the system is in dark mode.

There are 8 series colors. A column, bar or line chart with more than 8 series reuses them from the start (series 9 has the color of series 1), so give such series their own `color`, or chart fewer at a time. A pie or donut never shows more than 8 slices.

Chart styles are in cascade layers, like the grid's. A reset outside a layer (Tailwind CSS 3's preflight, normalize.css) beats them and strips the frame and legend pills of a chart outside a grid. Import `@stramien/core/reset-guard.css` right after the reset and before your own CSS; it guards standalone charts and the chart panel as well as the grid. See [Tailwind CSS 3 and other resets outside a layer](../../core/docs/theming.md#tailwind-css-3-and-other-resets-outside-a-layer). A reset in a layer (Tailwind CSS 4) needs only the [layer order](../../core/docs/theming.md#using-stramien-with-tailwind-css-or-another-css-reset).
