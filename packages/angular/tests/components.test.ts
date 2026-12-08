// The components of the built package, compiled at run time by @angular/compiler (see
// built-package.ts). Without a build this suite is skipped locally and fails in CI.
import '@angular/compiler';
import {
  type ApplicationRef,
  type ComponentRef,
  createComponent,
  provideZonelessChangeDetection,
  type Type,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { GridApi } from '@stramien/core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chartsPath, gridPath, requireBuiltPackage } from './built-package.js';

const built = requireBuiltPackage();

interface Row {
  id: number;
  region: string;
  revenue: number;
}

const rows: Row[] = [
  { id: 1, region: 'EMEA', revenue: 400 },
  { id: 2, region: 'Americas', revenue: 300 },
  { id: 3, region: 'APAC', revenue: 200 },
];

let app: ApplicationRef;
let refs: Array<ComponentRef<unknown>> = [];

async function mount<T>(component: Type<T>, inputs: Record<string, unknown>) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ref = createComponent(component, {
    environmentInjector: app.injector,
    hostElement: host,
  });
  for (const [name, value] of Object.entries(inputs)) ref.setInput(name, value);
  app.attachView(ref.hostView);
  refs.push(ref as ComponentRef<unknown>);
  await settle();
  return { ref, host };
}

async function settle() {
  for (let i = 0; i < 3; i++) {
    app.tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

afterEach(() => {
  for (const ref of refs) {
    (ref.location.nativeElement as HTMLElement).remove();
    ref.destroy();
  }
  refs = [];
});

describe.runIf(built)('Angular components (built package)', () => {
  // biome-ignore lint/suspicious/noExplicitAny: classes of a module loaded at run time
  let StramienGridComponent: Type<any>;
  // biome-ignore lint/suspicious/noExplicitAny: as above
  let StramienChartComponent: Type<any>;

  beforeAll(async () => {
    ({ StramienGridComponent } = await import(/* @vite-ignore */ gridPath));
    ({ StramienChartComponent } = await import(/* @vite-ignore */ chartsPath));
    app = await createApplication({ providers: [provideZonelessChangeDetection()] });
  });

  it('emits modelUpdated, themeChanged and localeTextChanged from the grid', async () => {
    const { ref } = await mount(StramienGridComponent, {
      rowData: rows,
      columnDefs: [{ field: 'region' }, { field: 'revenue' }],
      getRowId: ({ data }: { data: Row }) => String(data.id),
      theme: 'light',
    });
    const calls: string[] = [];
    ref.instance.modelUpdated.subscribe(() => calls.push('model'));
    ref.instance.themeChanged.subscribe((e: { theme: string }) => calls.push(`theme ${e.theme}`));
    ref.instance.localeTextChanged.subscribe((e: { localeText?: { columns?: string } }) =>
      calls.push(`locale ${e.localeText?.columns}`),
    );
    const api = ref.instance.getApi() as GridApi<Row>;
    expect(api).toBeDefined();

    ref.setInput('theme', 'dark');
    ref.setInput('localeText', { columns: 'Kolommen' });
    await settle();
    api.applyTransaction({ add: [{ id: 4, region: 'Nordics', revenue: 100 }] });
    // New texts run the rows again (cells may show them)
    expect(calls).toEqual(['model', 'theme dark', 'locale Kolommen', 'model']);
  });

  it('draws a chart of a grid and follows its inputs', async () => {
    const grid = await mount(StramienGridComponent, {
      rowData: rows,
      columnDefs: [
        { field: 'region', filter: 'set' },
        { field: 'revenue', dataType: 'number' },
      ],
      getRowId: ({ data }: { data: Row }) => String(data.id),
    });
    const api = grid.ref.instance.getApi() as GridApi<Row>;
    const { ref, host } = await mount(StramienChartComponent, {
      api,
      category: 'region',
      values: ['revenue'],
      title: 'Revenue',
      clickAction: 'filter',
    });
    const bars = () => [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')];
    expect(bars()).toHaveLength(3);
    expect(host.querySelector('.st-chart-title')?.textContent).toBe('Revenue');
    expect(host.querySelector('svg')?.getAttribute('aria-label')).toBe('Revenue');

    // An input change reaches the chart
    ref.setInput('type', 'pie');
    ref.setInput('title', 'Share');
    await settle();
    expect(host.querySelectorAll('.st-chart-slices path')).toHaveLength(3);
    expect(host.querySelector('.st-chart-title')?.textContent).toBe('Share');

    // A click filters the grid, and the chart follows the grid
    host
      .querySelector<SVGElement>('.st-chart-slices path')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().region).toEqual({ filterType: 'set', values: ['EMEA'] });
    expect(ref.instance.getChart()).not.toBeNull();
  });

  it('emits datumClick, and shows points as clickable only when someone listens', async () => {
    const plain = await mount(StramienChartComponent, {
      data: rows,
      category: 'region',
      values: ['revenue'],
    });
    expect(plain.host.querySelector('.st-chart-datum-clickable')).toBeNull();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const ref = createComponent(StramienChartComponent, {
      environmentInjector: app.injector,
      hostElement: host,
    });
    const clicked: string[] = [];
    ref.instance.datumClick.subscribe((e: { datum: { category: string } }) =>
      clicked.push(e.datum.category),
    );
    ref.setInput('data', rows);
    ref.setInput('category', 'region');
    ref.setInput('values', ['revenue']);
    app.attachView(ref.hostView);
    refs.push(ref);
    await settle();
    const bar = host.querySelectorAll<SVGElement>('.st-chart-bars rect')[1]!;
    expect(bar.classList.contains('st-chart-datum-clickable')).toBe(true);
    bar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['Americas']);
  });

  it('destroys the chart with the component', async () => {
    const { ref, host } = await mount(StramienChartComponent, {
      data: rows,
      category: 'region',
      values: ['revenue'],
    });
    expect(host.querySelector('.st-chart')).not.toBeNull();
    ref.destroy();
    refs = refs.filter((r) => r !== ref);
    expect(host.querySelector('.st-chart')).toBeNull();
    host.remove();
  });
});
