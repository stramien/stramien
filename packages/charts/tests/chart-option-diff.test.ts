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

  it('still redraws when a chart option really changes', () => {
    const { el, api } = setup(declared({ onOpenChange: () => {} }));
    const update = vi.spyOn(StramienChartCore.prototype, 'update');
    api.updateOptions({
      plugins: [
        gridCharts(
          declared({
            onOpenChange: () => {},
            chartOptions: { category: 'region', values: [{ field: 'revenue' }], title: 'New' },
          }),
        ),
      ],
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.st-chart-panel')!.textContent).toContain('New');
  });
});
