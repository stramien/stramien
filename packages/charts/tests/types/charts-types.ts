/**
 * Type-level tests for the public charts API. Nothing here runs: the file passes when it
 * typechecks (`pnpm typecheck:tests`), so an `@ts-expect-error` line that stops erroring
 * fails too.
 */
import { attachGridCharts, createChart, gridCharts } from '@stramien/charts';
import { createGrid, type GridApi, type GridOptions } from '@stramien/core';

interface Sale {
  id: number;
  region: string;
  revenue: number;
}

declare const el: HTMLElement;
declare const rows: Sale[];
declare const api: GridApi<Sale>;

// A plugin made before the grid it goes into, with or without options, fits a typed grid.
const charts = gridCharts({ open: true, chartOptions: { values: [{ field: 'revenue' }] } });
createGrid<Sale>(el, { rowData: rows, plugins: [charts] });
export const stored: GridOptions<Sale> = { rowData: rows, plugins: [gridCharts()] };
const made = () => gridCharts({ open: true });
api.updateOptions({ plugins: [made()] });

// Given inline, the grid's row type still reaches the chart callbacks.
createGrid<Sale>(el, {
  rowData: rows,
  plugins: [
    gridCharts({
      chartOptions: {
        onDatumClick: (e) => {
          const region: string | undefined = e.datum.rows[0]?.region;
          // @ts-expect-error a Sale has no 'name'
          e.datum.rows[0]?.name;
          return region;
        },
      },
    }),
  ],
});
attachGridCharts(api, {
  chartOptions: {
    values: [{ field: 'revenue', valueGetter: (row) => row.revenue * 2 }],
  },
});

// The docked chart takes a title and a subtitle; the panel's own settings are not options.
gridCharts<Sale>({ chartOptions: { title: 'Revenue', subtitle: 'By region' } });
// @ts-expect-error the panel sets the chart type (defaultType, the switcher)
gridCharts<Sale>({ chartOptions: { type: 'pie' } });
// @ts-expect-error the panel plots the grid's rows
gridCharts<Sale>({ chartOptions: { data: rows } });

// A series on the secondary value axis, and reference lines at a date and at a value.
createChart<Sale>(el, {
  data: rows,
  values: ['revenue', { field: 'id', valueAxis: 'secondary' }],
  referenceLines: [
    { axis: 'category', value: new Date(2026, 2, 1), label: 'Launch', tone: 'info' },
    { axis: 'value', value: 100, valueAxis: 'secondary' },
  ],
});
// @ts-expect-error the axes are 'primary' and 'secondary', not sides of the plot
createChart<Sale>(el, { values: [{ field: 'revenue', valueAxis: 'right' }] });
// @ts-expect-error a tone is one of the status colours
createChart<Sale>(el, { referenceLines: [{ axis: 'value', value: 1, tone: 'red' }] });
gridCharts<Sale>({ chartOptions: { referenceLines: [{ axis: 'category', value: 'EMEA' }] } });
