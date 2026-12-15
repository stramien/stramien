import { createGrid, type GridApi } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { attachGridCharts } from '../src/plugin/grid-charts-plugin.js';
import type { ChartOptions } from '../src/types.js';

interface Week {
  week: string;
  learners: number;
  completions: number;
}

const weeks = (): Week[] => [
  { week: 'W1', learners: 1000, completions: 15 },
  { week: 'W2', learners: 1500, completions: 40 },
  { week: 'W3', learners: 2000, completions: 20 },
];

const hosts: HTMLElement[] = [];

function mountHost(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts.length = 0;
});

function chartOf(options: ChartOptions<Week>) {
  const host = mountHost();
  const chart = createChart<Week>(host, {
    data: weeks(),
    category: 'week',
    values: ['learners', { field: 'completions', valueAxis: 'secondary' }],
    ...options,
  });
  return { host, chart };
}

const secondaryLabels = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGTextElement>('.st-chart-tick-label-secondary'),
];
const primaryLabels = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGTextElement>('.st-chart-grid .st-chart-tick-label-primary'),
];
const num = (el: Element, attr: string) => Number(el.getAttribute(attr));

describe('secondary value axis', () => {
  it('plots a secondary line series on its own scale, labelled on the far side', () => {
    const { host } = chartOf({ type: 'line' });
    const right = secondaryLabels(host);
    expect(right.length).toBeGreaterThan(1);
    const left = primaryLabels(host);
    // As many labels as the primary axis: they sit on its gridlines
    expect(right.length).toBe(left.length);
    for (const [i, lbl] of right.entries()) {
      expect(lbl.getAttribute('text-anchor')).toBe('start');
      expect(num(lbl, 'y')).toBeCloseTo(num(left[i]!, 'y'), 5);
      expect(num(lbl, 'x')).toBeGreaterThan(num(left[i]!, 'x'));
    }
    // The secondary scale is about completions (15..40), not learners
    expect(right.map((l) => l.textContent)).toContain('40');

    // The highest completions point (40) is at the top of the plot, as is the highest learners
    // point (2000): each series fills its own axis
    const points = [...host.querySelectorAll<SVGCircleElement>('.st-chart-point')];
    const tops = (label: string) =>
      Math.min(
        ...points
          .filter((p) => p.getAttribute('aria-label')?.includes(label))
          .map((p) => num(p, 'cy')),
      );
    expect(tops('Completions')).toBeCloseTo(tops('Learners'), 0);
  });

  it('says in the legend and the description which series is on the right axis', () => {
    const { host } = chartOf({ type: 'line' });
    const items = [...host.querySelectorAll('.st-chart-legend-item')].map((b) => b.textContent);
    expect(items).toEqual(['Learners', 'Completions (right axis)']);
    const desc = host.querySelector('svg.st-chart-svg > desc');
    expect(desc?.textContent).toContain('Completions (right axis)');
    // The table for assistive technology names the axis in the column header
    const headers = [...host.querySelectorAll('.st-chart-data-table thead th')].map(
      (th) => th.textContent,
    );
    expect(headers).toContain('Completions (right axis)');
  });

  it('draws columns of both axes side by side, each on its own scale', () => {
    const { host } = chartOf({ type: 'column' });
    const bars = [...host.querySelectorAll<SVGRectElement>('.st-chart-bars rect')];
    expect(bars).toHaveLength(6);
    const height = (label: string) =>
      Math.max(
        ...bars
          .filter((b) => b.getAttribute('aria-label')?.includes(label))
          .map((b) => num(b, 'height')),
      );
    // 40 completions is as tall on its axis as 2000 learners is on theirs (both scales end there)
    expect(height('Completions')).toBeCloseTo(height('Learners'), 0);
    expect(secondaryLabels(host).length).toBeGreaterThan(1);
  });

  it.each([
    ['the primary', { p: [-100, 300], s: [5, 10] }],
    ['only the secondary', { p: [100, 300], s: [-5, 10] }],
    ['both', { p: [-40, 300], s: [-9, 10] }],
  ])('puts zero at the same height on both axes when %s goes below it', (_, { p, s }) => {
    const host = mountHost();
    createChart(host, {
      type: 'column',
      data: [
        { k: 'a', p: p[0], s: s[0] },
        { k: 'b', p: p[1], s: s[1] },
      ],
      category: 'k',
      values: ['p', { field: 's', valueAxis: 'secondary' }],
    });
    const zeroLeft = primaryLabels(host).find((l) => l.textContent === '0');
    const zeroRight = secondaryLabels(host).find((l) => l.textContent === '0');
    expect(zeroLeft).toBeDefined();
    expect(zeroRight).toBeDefined();
    expect(num(zeroRight!, 'y')).toBeCloseTo(num(zeroLeft!, 'y'), 5);
    // Every bar stays inside the plot of its axis
    const labels = [...primaryLabels(host), ...secondaryLabels(host)].map((l) => num(l, 'y') - 3.5);
    const [top, bottom] = [Math.min(...labels), Math.max(...labels)];
    for (const bar of host.querySelectorAll<SVGRectElement>('.st-chart-bars rect')) {
      expect(num(bar, 'y')).toBeGreaterThanOrEqual(top - 0.5);
      expect(num(bar, 'y') + num(bar, 'height')).toBeLessThanOrEqual(bottom + 0.5);
    }
  });

  it('ignores the secondary axis on stacked charts and on bar, pie and scatter charts', () => {
    for (const options of [
      { type: 'column', stacked: true },
      { type: 'area', stacked: true },
      { type: 'bar' },
      { type: 'pie' },
      { type: 'scatter' },
    ] as ChartOptions<Week>[]) {
      const { host } = chartOf(options);
      expect(secondaryLabels(host), JSON.stringify(options)).toHaveLength(0);
      const legend = host.querySelector('.st-chart-legend')?.textContent ?? '';
      expect(legend, JSON.stringify(options)).not.toContain('right axis');
    }
  });

  it('keeps the right axis when the legend hides every primary series', () => {
    const { host } = chartOf({ type: 'line' });
    // The legend is made again at each drawing: find the item anew each time
    const toggle = (start: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')]
        .find((b) => b.textContent?.startsWith(start))!
        .click();

    toggle('Learners');
    expect(primaryLabels(host)).toHaveLength(0);
    const right = secondaryLabels(host);
    expect(right.length).toBeGreaterThan(1);
    // The gridlines follow the one scale left
    const gridlines = host.querySelectorAll('.st-chart-grid line');
    expect(gridlines.length).toBe(right.length);

    // Hiding the secondary series instead leaves a chart with only the primary axis
    toggle('Learners');
    toggle('Completions');
    expect(secondaryLabels(host)).toHaveLength(0);
    expect(primaryLabels(host).length).toBeGreaterThan(1);
  });

  it('follows update(): a series moved back to the primary axis drops the right axis', () => {
    const { host, chart } = chartOf({ type: 'line' });
    expect(secondaryLabels(host).length).toBeGreaterThan(1);
    chart.update({ values: ['learners', 'completions'] });
    expect(secondaryLabels(host)).toHaveLength(0);
    chart.update({ values: ['learners', { field: 'completions', valueAxis: 'secondary' }] });
    expect(secondaryLabels(host).length).toBeGreaterThan(1);
  });

  it('keeps the right axis in the exported SVG', () => {
    const { chart } = chartOf({ type: 'line' });
    const markup = chart.exportSvg();
    expect(markup).toContain('st-chart-tick-label-secondary');
    expect(markup).toContain('Completions (right axis)');
  });

  it('works in the docked grid panel through chartOptions.values', () => {
    const host = mountHost();
    const api: GridApi<Week> = createGrid<Week>(host, {
      rowData: weeks(),
      columnDefs: [
        { field: 'week' },
        { field: 'learners', dataType: 'number' },
        { field: 'completions', dataType: 'number' },
      ],
    });
    const handle = attachGridCharts(api, {
      open: true,
      defaultType: 'line',
      chartOptions: {
        category: 'week',
        values: ['learners', { field: 'completions', valueAxis: 'secondary' }],
      },
    });
    const panel = host.querySelector('.st-chart-panel') as HTMLElement;
    expect(secondaryLabels(panel).length).toBeGreaterThan(1);
    handle.setType('bar');
    expect(secondaryLabels(panel)).toHaveLength(0);
    handle.setType('column');
    expect(secondaryLabels(panel).length).toBeGreaterThan(1);
    handle.destroy();
    api.destroy();
  });
});
