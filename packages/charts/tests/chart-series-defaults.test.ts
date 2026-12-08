import {
  createGrid,
  currencyColumn,
  type GridApi,
  type GridOptions,
  percentColumn,
} from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';
import { attachGridCharts, gridCharts } from '../src/plugin/grid-charts-plugin.js';

interface Sale {
  id: number;
  region: string;
  country: string;
  product: string;
  units: number;
  price: number;
  revenue: number;
  margin: number;
}

/** The Sales showcase in small: four products a country, prices from 19 to 499. */
function salesRows(): Sale[] {
  const countries: Record<string, string[]> = {
    EMEA: ['Netherlands', 'Germany', 'France', 'Spain'],
    Americas: ['United States', 'Canada', 'Brazil'],
    APAC: ['Japan', 'Australia', 'Singapore'],
  };
  const prices: Record<string, number> = { Starter: 19, Team: 49, Business: 129, Enterprise: 499 };
  const rows: Sale[] = [];
  let id = 1;
  let seed = 7;
  const next = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (const [region, list] of Object.entries(countries)) {
    for (const country of list) {
      for (const [product, price] of Object.entries(prices)) {
        const units = Math.round(20 + next() * 480);
        rows.push({
          id: id++,
          region,
          country,
          product,
          units,
          price,
          revenue: units * price,
          margin: Math.round((next() * 0.55 - 0.05) * 1000) / 10,
        });
      }
    }
  }
  return rows;
}

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts.splice(0)) h.remove();
});

function salesGrid(extra: Partial<GridOptions<Sale>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Sale> = createGrid<Sale>(el, {
    rowData: salesRows(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'region', rowGroup: true },
      { field: 'country' },
      { field: 'product' },
      { field: 'units', dataType: 'number', aggFunc: 'sum' },
      { field: 'price', ...currencyColumn<Sale>({ currency: 'EUR' }) },
      { field: 'revenue', ...currencyColumn<Sale>({ currency: 'EUR' }), aggFunc: 'sum' },
      { field: 'margin', ...percentColumn<Sale>(), aggFunc: 'avg' },
    ],
    ...extra,
  });
  return { el, api };
}

describe('default series on a grouped grid', () => {
  it('plots the measures that add up, judged on the totals it draws', () => {
    const { api } = salesGrid();
    const model = extractChartModel({ api, type: 'column' }, DEFAULT_CHART_LOCALE_TEXT);
    expect(model.categoryColId).toBe('region');
    const ids = model.series.map((s) => s.id);
    // Revenue is the measure of the grid; its totals are the yardstick
    expect(ids).toContain('revenue');
    // A total of unit prices means nothing, and an average is a flat line next to totals
    expect(ids).not.toContain('price');
    expect(ids).not.toContain('margin');
    for (const s of model.series) expect(s.aggFunc).toBe('sum');
  });

  it('plots an averaged or unaggregated column that was asked for', () => {
    const { api } = salesGrid();
    const model = extractChartModel(
      { api, type: 'column', values: ['price', 'margin'] },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.series.map((s) => s.id)).toEqual(['price', 'margin']);
  });

  it('keeps every measure in a grid without any aggFunc', () => {
    const data = [
      { region: 'EMEA', revenue: 400, profit: 120 },
      { region: 'EMEA', revenue: 300, profit: 90 },
      { region: 'APAC', revenue: 200, profit: 60 },
    ];
    const model = extractChartModel({ data, type: 'column' }, DEFAULT_CHART_LOCALE_TEXT);
    expect(model.series.map((s) => s.id)).toEqual(['revenue', 'profit']);
  });

  it('keeps to the same measures when all values are averaged', () => {
    const { api } = salesGrid();
    const model = extractChartModel(
      { api, type: 'column', aggFunc: 'avg' },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    const ids = model.series.map((s) => s.id);
    expect(ids).toContain('revenue');
    expect(ids).not.toContain('price');
    expect(ids).not.toContain('margin');
    for (const s of model.series) expect(s.aggFunc).toBe('avg');
  });

  it("keeps to the same measures when the panel's aggregation changes", () => {
    const { el } = salesGrid({ plugins: [gridCharts<Sale>({ open: true })] });
    const legend = () =>
      [...el.querySelectorAll('.st-chart-bars rect')]
        .map((r) => r.getAttribute('aria-label') ?? '')
        .filter((label) => label.startsWith('EMEA, '))
        .map((label) => label.split(':')[0]);
    const before = legend();
    expect(before).toContain('EMEA, Revenue');
    const agg = el.querySelector<HTMLSelectElement>('.st-chart-agg-select')!;
    agg.value = 'avg';
    agg.dispatchEvent(new Event('change', { bubbles: true }));
    expect(legend()).toEqual(before);
  });

  it('gives a scatter chart two columns to plot, a point a row', () => {
    const { api } = salesGrid();
    const model = extractChartModel({ api, type: 'scatter' }, DEFAULT_CHART_LOCALE_TEXT);
    expect(model.scatterXColId).toBe('units');
    expect(model.scatterYColId).toBe('price');
    expect(model.scatterPoints.length).toBe(40);
  });
});

describe('default height of the chart panel', () => {
  const openPanel = (
    gridHeight: number,
    panelSize?: number,
    extra: Partial<GridOptions<Sale>> = {},
  ) => {
    const plugin = gridCharts<Sale>({ toolbarButton: true, ...(panelSize ? { panelSize } : {}) });
    const grid = salesGrid({ plugins: [plugin], ...extra });
    // The grid's root, which holds the bottom panel
    const root = grid.el.querySelector<HTMLElement>('.st-grid')!;
    Object.defineProperty(root, 'clientHeight', { value: gridHeight, configurable: true });
    Object.defineProperty(root, 'clientWidth', { value: 1000, configurable: true });
    const button = [...grid.el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === DEFAULT_CHART_LOCALE_TEXT.chartToolbarToggle,
    )!;
    button.click();
    const panel = grid.el.querySelector<HTMLElement>('.st-chart-panel')!;
    expect(panel.parentElement).toBe(root);
    lastApi = grid.api;
    return panel;
  };
  let lastApi: GridApi<Sale> | null = null;

  it('opens at no more than 45% of the grid height', () => {
    const panel = openPanel(460);
    const height = Number.parseFloat(panel.style.height);
    expect(height).toBeGreaterThan(0);
    expect(height).toBeLessThanOrEqual(460 * 0.45);
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;
    expect(Number(splitter.getAttribute('aria-valuenow'))).toBe(height);
  });

  it('resizes from the height it shows', () => {
    const panel = openPanel(460);
    const height = Number.parseFloat(panel.style.height);
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(panel.style.height).toBe(`${height + 20}px`);
  });

  it('keeps 260px in a tall grid', () => {
    const panel = openPanel(900);
    expect(panel.style.height).toBe('260px');
  });

  it('keeps 260px in a grid whose height follows its rows', () => {
    // Its height holds the panel, so a share of it would shrink the panel step by step
    const panel = openPanel(460, undefined, { heightMode: 'content' });
    expect(panel.style.height).toBe('260px');
  });

  it('applies a size asked for later, also the default one', () => {
    const panel = openPanel(460);
    expect(Number.parseFloat(panel.style.height)).toBeLessThan(260);
    attachGridCharts(lastApi!).update({ panelSize: 260 });
    expect(panel.style.height).toBe('260px');
  });

  it('keeps a panel size that was asked for', () => {
    const panel = openPanel(460, 300);
    expect(panel.style.height).toBe('300px');
  });
});
