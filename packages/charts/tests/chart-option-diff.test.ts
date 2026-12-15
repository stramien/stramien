import { createGrid, type GridApi } from '@stramien/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type App, createApp, defineComponent, h, nextTick, ref } from 'vue';
import { StramienChartCore } from '../src/chart.js';
import { changedOptions, sameOptionValue } from '../src/option-diff.js';
import { gridCharts } from '../src/plugin/grid-charts-plugin.js';
import type { ChartDatumClickEvent, GridChartsOptions } from '../src/types.js';
import { StramienChart as VueChart } from '../src/vue.js';

interface Row {
  id: number;
  region: string;
  revenue: number;
}

const ROWS: Row[] = [
  { id: 1, region: 'EMEA', revenue: 400 },
  { id: 2, region: 'APAC', revenue: 200 },
];

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  vi.restoreAllMocks();
});

describe('option diff', () => {
  it('treats arrays with the same items as the same value', () => {
    expect(sameOptionValue(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameOptionValue(['a'], ['a', 'b'])).toBe(false);
    expect(sameOptionValue(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameOptionValue({ a: 1 }, { a: 1 })).toBe(false);
  });

  it('compares plain-object items by their values, and dates in them by their time', () => {
    const lines = (day: number) => [
      { axis: 'category', value: new Date(2026, 2, day), label: 'Launch' },
      { axis: 'value', value: 100 },
    ];
    expect(sameOptionValue(lines(1), lines(1))).toBe(true);
    expect(sameOptionValue(lines(1), lines(2))).toBe(false);
    expect(sameOptionValue([{ field: 'a' }], [{ field: 'a', valueAxis: 'secondary' }])).toBe(false);
    // A function is compared as it is: a new inline formatter is a change for the chart
    const def = () => ({ field: 'a', valueFormatter: (v: number) => String(v) });
    expect(sameOptionValue([def()], [def()])).toBe(false);
  });

  it('returns only the changed keys, and undefined for a key no longer passed', () => {
    expect(changedOptions({ values: ['a'], title: 'T' }, { values: ['a'], title: 'T' })).toBeNull();
    expect(changedOptions({ values: ['a'], title: 'T' }, { values: ['a'] })).toEqual({
      title: undefined,
    });
  });
});

describe('Vue StramienChart: redraws only on a real option change', () => {
  function mountWithTick() {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const tick = ref(0);
    const title = ref('Revenue');
    const clicked: string[] = [];
    const app: App = createApp(
      defineComponent({
        setup: () => () =>
          h('div', [
            h('span', String(tick.value)),
            h(VueChart, {
              data: ROWS,
              category: 'region',
              // A new array and a new listener on every render, as in a template
              values: ['revenue'],
              title: title.value,
              onDatumClick: (e: ChartDatumClickEvent) =>
                clicked.push(`${tick.value}:${e.datum.category}`),
            }),
          ]),
      }),
    );
    app.mount(host);
    cleanups.push(() => {
      app.unmount();
      host.remove();
    });
    return { host, tick, title, clicked };
  }

  it('does not update the chart when the parent renders again with equal options', async () => {
    const { host, tick, clicked } = mountWithTick();
    const update = vi.spyOn(StramienChartCore.prototype, 'update');
    const datum = host.querySelector('.st-chart-datum')!;
    expect(datum).not.toBeNull();

    tick.value++;
    await nextTick();
    expect(host.querySelector('span')!.textContent).toBe('1');
    expect(update).not.toHaveBeenCalled();
    expect(datum.isConnected).toBe(true);

    // The listener of the latest render is the one called
    datum.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['1:EMEA']);
  });

  it('passes only the changed options on a real change', async () => {
    const { title } = mountWithTick();
    const update = vi.spyOn(StramienChartCore.prototype, 'update');
    title.value = 'Profit';
    await nextTick();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![0]).toEqual({ title: 'Profit' });
  });
});

describe('gridCharts(): redraws only on a real option change', () => {
  function setup(options: GridChartsOptions<Row>) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const api: GridApi<Row> = createGrid<Row>(el, {
      rowData: ROWS,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'region' }, { field: 'revenue', dataType: 'number' }],
      plugins: [gridCharts(options)],
    });
    cleanups.push(() => {
      api.destroy();
      el.remove();
    });
    return { el, api };
  }

  const declared = (extra: Partial<GridChartsOptions<Row>> = {}): GridChartsOptions<Row> => ({
    open: true,
    chartOptions: { category: 'region', values: [{ field: 'revenue' }] },
    ...extra,
  });

  it('does not redraw the open chart for a new inline onOpenChange, and calls the new one', () => {
    const first = vi.fn();
    const { el, api } = setup(declared({ onOpenChange: first }));
    const datum = el.querySelector('.st-chart-panel .st-chart-datum')!;
    expect(datum).not.toBeNull();
    const update = vi.spyOn(StramienChartCore.prototype, 'update');

    const second = vi.fn();
    api.updateOptions({ plugins: [gridCharts(declared({ onOpenChange: second }))] });
    expect(update).not.toHaveBeenCalled();
    expect(datum.isConnected).toBe(true);

    el.querySelector<HTMLButtonElement>('.st-chart-panel-close')!.click();
    expect(second).toHaveBeenCalledWith(false);
    expect(first).not.toHaveBeenCalledWith(false);
  });

  it('does not redraw for new inline chart callbacks, and calls the latest ones', () => {
    const clicks: string[] = [];
    const options = (n: number) =>
      declared({
        chartOptions: {
          category: 'region',
          values: [{ field: 'revenue', valueFormatter: (v: number) => `${n}:${v}` }],
          onDatumClick: (e) => clicks.push(`${n}:${e.datum.category}`),
        },
      });
    const { el, api } = setup(options(1));
    const datum = el.querySelector('.st-chart-panel .st-chart-datum')!;
    expect(datum).not.toBeNull();
    const update = vi.spyOn(StramienChartCore.prototype, 'update');

    api.updateOptions({ plugins: [gridCharts(options(2))] });
    expect(update).not.toHaveBeenCalled();
    expect(datum.isConnected).toBe(true);

    datum.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toEqual(['2:EMEA']);
  });

  it('does not redraw for new inline reference lines with the same values', () => {
    const options = () =>
      declared({
        chartOptions: {
          category: 'region',
          values: [{ field: 'revenue' }],
          referenceLines: [{ axis: 'category', value: new Date(2026, 2, 1), label: 'Launch' }],
        },
      });
    const { api } = setup(options());
    const update = vi.spyOn(StramienChartCore.prototype, 'update');
    api.updateOptions({ plugins: [gridCharts(options())] });
    expect(update).not.toHaveBeenCalled();
  });

  it('still redraws when a chart option really changes', () => {
    const { el, api } = setup(declared({ onOpenChange: () => {} }));
    const update = vi.spyOn(StramienChartCore.prototype, 'update');
    api.updateOptions({
      plugins: [
        gridCharts(
          declared({
            onOpenChange: () => {},
            chartOptions: {
              category: 'region',
              values: [{ field: 'revenue' }],
              title: 'New',
              subtitle: 'By region',
            },
          }),
        ),
      ],
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.st-chart-panel')!.textContent).toContain('New');
    expect(el.querySelector('.st-chart-panel')!.textContent).toContain('By region');
  });
});

describe('gridCharts(): pickers follow a removed column when the chart options stay the same', () => {
  interface WideRow {
    id: number;
    region: string;
    country: string;
    revenue: number;
    profit: number;
  }
  const rows: WideRow[] = [
    { id: 1, region: 'EMEA', country: 'NL', revenue: 400, profit: 40 },
    { id: 2, region: 'APAC', country: 'JP', revenue: 200, profit: 20 },
  ];
  const allColumns = [
    { field: 'region' },
    { field: 'country' },
    { field: 'revenue', dataType: 'number' as const },
    { field: 'profit', dataType: 'number' as const },
  ];

  function setup() {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const api: GridApi<WideRow> = createGrid<WideRow>(el, {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: allColumns,
      plugins: [
        gridCharts<WideRow>({
          open: true,
          chartOptions: { category: 'region', values: ['revenue'] },
        }),
      ],
    });
    cleanups.push(() => {
      api.destroy();
      el.remove();
    });
    const select = () => el.querySelector<HTMLSelectElement>('.st-chart-panel-select')!;
    const valueIds = () =>
      [...el.querySelectorAll<HTMLInputElement>('.st-chart-values-list input')].map((b) => b.value);
    return { el, api, select, valueIds };
  }

  // The chart follows the grid one drawing a frame
  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  it('drops a removed category the user picked, when it equals the declared category', async () => {
    const { api, select } = setup();
    select().value = 'region';
    select().dispatchEvent(new Event('change'));

    api.updateOptions({ columnDefs: allColumns.filter((c) => c.field !== 'region') });
    await nextFrame();
    expect([...select().options].map((o) => o.value)).toEqual(['country', 'revenue', 'profit']);
  });

  it('drops a removed value the user picked, when it equals the declared values', async () => {
    const { el, api, valueIds } = setup();
    const box = (id: string) =>
      el.querySelector<HTMLInputElement>(`.st-chart-values-list input[value="${id}"]`)!;
    // Add profit and take it away again: the pick is ['revenue'], as declared
    box('profit').click();
    box('profit').click();
    expect(valueIds()).toContain('revenue');

    api.updateOptions({ columnDefs: allColumns.filter((c) => c.field !== 'revenue') });
    await nextFrame();
    expect(valueIds()).not.toContain('revenue');
  });
});
