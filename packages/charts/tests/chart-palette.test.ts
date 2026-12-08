import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';
import { LEGEND_LINE_SAMPLE, seriesDashArray } from '../src/svg-utils.js';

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

const twelveCategories = () =>
  Array.from({ length: 12 }, (_, i) => ({ cat: `C${i + 1}`, v: 120 - i * 5 }));

describe('pie palette', () => {
  it("draws 'Other' in the neutral colour and never repeats a slice colour", () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: twelveCategories(),
      type: 'pie',
      category: 'cat',
      values: ['v'],
      maxSlices: 10,
    });
    const fills = [...host.querySelectorAll<SVGElement>('.st-chart-slice')].map((s) =>
      s.getAttribute('fill'),
    );
    expect(fills.at(-1)).toBe('var(--st-chart-other)');
    expect(new Set(fills).size).toBe(fills.length);

    const swatches = [...host.querySelectorAll<HTMLElement>('.st-chart-legend-item')].map(
      (b) => b.dataset.stColor,
    );
    expect(swatches).toEqual(fills);
    chart.destroy();
  });

  it('caps maxSlices at the size of the palette', () => {
    const model = extractChartModel(
      { data: twelveCategories(), type: 'pie', category: 'cat', values: ['v'], maxSlices: 10 },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.categories).toHaveLength(8);
    expect(model.series[0]!.datums.at(-1)?.isOther).toBe(true);
  });
});

describe('line series patterns', () => {
  const rows = ['Jan', 'Feb', 'Mar'].map((month, i) => ({
    month,
    a: 10 + i,
    b: 20 + i,
    c: 30 + i,
    d: 40 + i,
  }));
  const linePaths = (host: HTMLElement) =>
    [...host.querySelectorAll<SVGPathElement>('.st-chart-lines path')].map((p) =>
      p.getAttribute('stroke-dasharray'),
    );

  it('draws series 1 solid and gives every later series its own dash pattern', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows,
      type: 'line',
      category: 'month',
      values: ['a', 'b', 'c', 'd'],
    });
    const dashes = linePaths(host);
    expect(dashes).toHaveLength(4);
    expect(dashes[0]).toBeNull();
    for (const d of dashes.slice(1)) expect(d).toMatch(/^\d/);
    expect(new Set(dashes).size).toBe(4);
    chart.destroy();
  });

  it('keeps each series on its pattern when another is hidden in the legend', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows,
      type: 'line',
      category: 'month',
      values: ['a', 'b', 'c', 'd'],
    });
    const before = linePaths(host);
    host.querySelector<HTMLButtonElement>('.st-chart-legend-item')!.click();
    expect(linePaths(host)).toEqual(before.slice(1));
    chart.destroy();
  });

  it('shows the dash pattern in the legend and in the exported legend', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows,
      type: 'line',
      category: 'month',
      values: ['a', 'b'],
    });
    const dashes = linePaths(host);
    const samples = [...host.querySelectorAll('.st-chart-legend-item')].map((b) =>
      b.querySelector('.st-chart-legend-swatch line')?.getAttribute('stroke-dasharray'),
    );
    expect(samples).toEqual([null, dashes[1]]);

    const svg = new DOMParser().parseFromString(chart.exportSvg(), 'image/svg+xml');
    const legendLines = [...svg.querySelectorAll('svg > line')];
    expect(legendLines.map((l) => l.getAttribute('stroke-dasharray'))).toEqual([null, dashes[1]]);
    chart.destroy();
  });

  it('fits every dash pattern within the legend line sample', () => {
    const patterns = Array.from({ length: 8 }, (_, i) => seriesDashArray(i) ?? '');
    expect(new Set(patterns).size).toBe(8);
    for (const p of patterns.filter(Boolean)) {
      const period = p.split(' ').reduce((acc, n) => acc + Number(n), 0);
      expect(period, p).toBeLessThanOrEqual(LEGEND_LINE_SAMPLE - 2);
    }
  });

  it('keeps filled swatches on column charts', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows,
      type: 'column',
      category: 'month',
      values: ['a', 'b'],
    });
    expect(host.querySelector('.st-chart-legend-swatch line')).toBeNull();
    chart.destroy();
  });
});
