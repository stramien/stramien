import { createGrid } from '@stramien/core';
import { nl } from '@stramien/core/locales';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/chart.js';
import type { ChartType } from '../src/types.js';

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
  vi.restoreAllMocks();
});

const SAMPLE = [
  { region: 'EMEA', revenue: 420, profit: 140, customers: 40 },
  { region: 'Americas', revenue: 310, profit: 95, customers: 28 },
  { region: 'APAC', revenue: 215, profit: 70, customers: 22 },
];

describe('createChart SVG rendering', () => {
  it.each<ChartType>(['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'])(
    'renders accessible SVG geometry for %s chart',
    (type) => {
      const host = mountHost();
      const chart = createChart(host, {
        data: SAMPLE,
        type,
        title: `Test ${type}`,
        category: 'region',
        values: type === 'pie' || type === 'donut' ? ['revenue'] : ['revenue', 'profit'],
        xField: 'revenue',
        yField: 'profit',
        sizeField: 'customers',
      });

      const svg = host.querySelector('svg.st-chart-svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('role')).toBe('graphics-document');
      const symbols = host.querySelectorAll('[role="graphics-symbol"]');
      expect(symbols.length).toBeGreaterThan(0);

      chart.destroy();
    },
  );

  it('renders a full-circle element when a pie or donut has a single 100% slice', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: [{ region: 'EMEA', revenue: 500 }],
      type: 'donut',
      category: 'region',
      values: ['revenue'],
    });
    const circle = host.querySelector('.st-chart-slices circle[role="graphics-symbol"]');
    expect(circle).not.toBeNull();
    chart.destroy();
  });

  it('renders stacked columns and negative values with valid positive heights', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: [
        { q: 'Q1', a: 120, b: -40 },
        { q: 'Q2', a: 80, b: 60 },
      ],
      type: 'column',
      stacked: true,
      category: 'q',
      values: ['a', 'b'],
    });
    const rects = [...host.querySelectorAll<SVGRectElement>('.st-chart-bars rect')];
    expect(rects).toHaveLength(4);
    for (const r of rects) {
      expect(Number(r.getAttribute('height'))).toBeGreaterThan(0);
      expect(Number.isNaN(Number(r.getAttribute('y')))).toBe(false);
    }
    chart.destroy();
  });

  it('toggles series visibility from the interactive legend while keeping at least one series active', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: SAMPLE,
      type: 'column',
      category: 'region',
      values: ['revenue', 'profit'],
    });
    const legendBtns = [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')];
    expect(legendBtns).toHaveLength(2);
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(6);

    legendBtns[1]!.click();
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(3);

    // Trying to mute the last remaining visible series is ignored
    const refreshedBtns = [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')];
    refreshedBtns[0]!.click();
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(3);

    chart.destroy();
  });

  it('shows and hides the tooltip on focus/blur and exports standalone SVG markup', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: SAMPLE,
      type: 'column',
      category: 'region',
      values: ['revenue'],
    });

    const tooltip = host.querySelector<HTMLElement>('.st-chart-tooltip')!;
    expect(tooltip.hidden).toBe(true);

    const firstBar = host.querySelector<SVGElement>('[role="graphics-symbol"]')!;
    // Real focus: the chart listens for focusin and focusout, which bubble to it
    firstBar.focus();
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toContain('EMEA');

    firstBar.blur();
    expect(tooltip.hidden).toBe(true);

    const svgText = chart.exportSvg();
    expect(svgText).toContain('<svg');
    expect(svgText).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svgText).not.toContain('var(--st-chart-');

    chart.destroy();
  });

  it('auto-detects Dutch chart strings when bound to a grid with @stramien/core/locales nl', () => {
    const gridHost = mountHost();
    const chartHost = mountHost();
    const api = createGrid(gridHost, {
      rowData: [],
      columnDefs: [{ field: 'name' }, { field: 'value', dataType: 'number' }],
      localeText: nl,
    });
    const chart = createChart(chartHost, { api });
    const empty = chartHost.querySelector<HTMLElement>('.st-chart-empty')!;
    expect(empty.textContent).toBe('Geen numerieke gegevens om te tekenen');
    chart.destroy();
    api.destroy();
  });
});
