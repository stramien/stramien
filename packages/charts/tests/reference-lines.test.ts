import { createGrid, type GridApi } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { attachGridCharts } from '../src/plugin/grid-charts-plugin.js';
import type { ChartOptions } from '../src/types.js';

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

interface Sale {
  region: string;
  revenue: number;
  target: number;
}

const sales = (): Sale[] => [
  { region: 'EMEA', revenue: 400, target: 2 },
  { region: 'Americas', revenue: 300, target: 4 },
  { region: 'APAC', revenue: 200, target: 6 },
];

function saleChart(options: Partial<ChartOptions<Sale>>) {
  const host = mountHost();
  const chart = createChart<Sale>(host, {
    data: sales(),
    category: 'region',
    values: ['revenue'],
    ...options,
  });
  return { host, chart };
}

interface Day {
  day: Date;
  signups: number;
}

/** Local midnight, as a date picker gives it. */
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d);

const days = (): Day[] => [
  { day: local(2026, 3, 1), signups: 10 },
  { day: local(2026, 3, 2), signups: 12 },
  { day: local(2026, 3, 4), signups: 30 },
  { day: local(2026, 3, 5), signups: 28 },
];

function dayChart(options: Partial<ChartOptions<Day>>) {
  const host = mountHost();
  const chart = createChart<Day>(host, {
    type: 'line',
    data: days(),
    category: 'day',
    values: ['signups'],
    ...options,
  });
  return { host, chart };
}

const refLines = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGLineElement>('.st-chart-ref .st-chart-ref-line'),
];
const refLabels = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGTextElement>('.st-chart-ref .st-chart-ref-label'),
];
const num = (el: Element, attr: string) => Number(el.getAttribute(attr));

describe('reference lines', () => {
  it('draws a dashed vertical line at a category of a column chart, with its label', () => {
    const { host } = saleChart({
      type: 'column',
      referenceLines: [{ axis: 'category', value: 'Americas', label: 'Reorg' }],
    });
    const [line] = refLines(host);
    expect(line).toBeDefined();
    expect(num(line!, 'x1')).toBe(num(line!, 'x2'));
    // At the middle of the Americas bar
    const bar = host.querySelector<SVGRectElement>('.st-chart-bars rect[aria-label^="Americas"]')!;
    expect(num(line!, 'x1')).toBeCloseTo(num(bar, 'x') + num(bar, 'width') / 2, 0);
    expect(line!.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(refLabels(host).map((l) => l.textContent)).toEqual(['Reorg']);
  });

  it('is not focusable, not a point, and lets the pointer through', () => {
    const { host } = saleChart({
      type: 'column',
      referenceLines: [{ axis: 'category', value: 'APAC', label: 'Launch' }],
    });
    const group = host.querySelector('.st-chart-ref')!;
    expect(group.getAttribute('aria-hidden')).toBe('true');
    expect(group.getAttribute('pointer-events')).toBe('none');
    expect(group.querySelector('[tabindex], .st-chart-datum')).toBeNull();
    // Read out in the chart's description instead
    expect(host.querySelector('svg.st-chart-svg > desc')?.textContent).toContain('Launch');
  });

  it('marks a date on a time-series line chart, between the dates it falls on', () => {
    const { host } = dayChart({
      referenceLines: [
        { axis: 'category', value: local(2026, 3, 2), label: 'On a day' },
        // No row on 3 March: halfway between the 2nd and the 4th
        { axis: 'category', value: local(2026, 3, 3), label: 'Between' },
        { axis: 'category', value: local(2026, 4, 1), label: 'After the data' },
      ],
    });
    const points = [...host.querySelectorAll<SVGCircleElement>('.st-chart-point')].map((p) =>
      num(p, 'cx'),
    );
    const lines = refLines(host);
    expect(refLabels(host).map((l) => l.textContent)).toEqual(['On a day', 'Between']);
    expect(num(lines[0]!, 'x1')).toBeCloseTo(points[1]!, 0);
    expect(num(lines[1]!, 'x1')).toBeCloseTo((points[1]! + points[2]!) / 2, 0);
  });

  it('matches a date given as text, and a text category by its label', () => {
    const { host } = dayChart({
      referenceLines: [{ axis: 'category', value: '2026-03-04', label: 'Text date' }],
    });
    const point = [...host.querySelectorAll<SVGCircleElement>('.st-chart-point')][2]!;
    expect(num(refLines(host)[0]!, 'x1')).toBeCloseTo(num(point, 'cx'), 0);

    const { host: other } = saleChart({
      type: 'line',
      referenceLines: [
        { axis: 'category', value: 'EMEA' },
        { axis: 'category', value: 'Nowhere' },
      ],
    });
    expect(refLines(other)).toHaveLength(1);
  });

  it('draws a horizontal line at a value, and none outside the axis', () => {
    const { host } = saleChart({
      type: 'column',
      referenceLines: [
        { axis: 'value', value: 250, label: 'Goal', tone: 'success' },
        { axis: 'value', value: 99_999, label: 'Too high' },
      ],
    });
    const lines = refLines(host);
    expect(lines).toHaveLength(1);
    expect(num(lines[0]!, 'y1')).toBe(num(lines[0]!, 'y2'));
    expect(lines[0]!.closest('.st-chart-ref-success')).not.toBeNull();
    // Between the 200 and 300 gridlines
    const tick = (text: string) =>
      [...host.querySelectorAll<SVGTextElement>('.st-chart-grid .st-chart-tick-label')].find(
        (l) => l.textContent === text,
      )!;
    const y200 = num(tick('200'), 'y') - 3.5;
    const y300 = num(tick('300'), 'y') - 3.5;
    expect(num(lines[0]!, 'y1')).toBeCloseTo((y200 + y300) / 2, 0);
  });

  it('reads a value line on the secondary axis when it says so', () => {
    const options: Partial<ChartOptions<Sale>> = {
      type: 'line',
      values: ['revenue', { field: 'target', valueAxis: 'secondary' }],
    };
    const { host } = saleChart({
      ...options,
      referenceLines: [
        { axis: 'value', value: 6, valueAxis: 'secondary', label: 'Max target' },
        // 6 on the primary axis (200..400) is outside it
        { axis: 'value', value: 6, label: 'Ignored' },
      ],
    });
    const lines = refLines(host);
    expect(refLabels(host).map((l) => l.textContent)).toEqual(['Max target']);
    // At the height of the highest target point
    const top = Math.min(
      ...[...host.querySelectorAll<SVGCircleElement>('.st-chart-point')]
        .filter((p) => p.getAttribute('aria-label')?.includes('Target'))
        .map((p) => num(p, 'cy')),
    );
    expect(num(lines[0]!, 'y1')).toBeCloseTo(top, 0);
  });

  it('turns with a horizontal bar chart', () => {
    const { host } = saleChart({
      type: 'bar',
      referenceLines: [
        { axis: 'category', value: 'APAC', label: 'Row' },
        { axis: 'value', value: 250, label: 'Goal' },
      ],
    });
    const [cat, val] = refLines(host);
    expect(num(cat!, 'y1')).toBe(num(cat!, 'y2'));
    expect(num(val!, 'x1')).toBe(num(val!, 'x2'));
  });

  it('is ignored on pie, donut and scatter charts', () => {
    for (const type of ['pie', 'donut', 'scatter'] as const) {
      const { host } = saleChart({
        type,
        values: ['revenue', 'target'],
        referenceLines: [
          { axis: 'category', value: 'APAC', label: 'A' },
          { axis: 'value', value: 250, label: 'B' },
        ],
      });
      expect(host.querySelector('.st-chart-ref'), type).toBeNull();
    }
  });

  it('keeps the labels of lines close together apart', () => {
    const { host } = dayChart({
      referenceLines: [
        { axis: 'category', value: local(2026, 3, 2), label: 'Launch day' },
        { axis: 'category', value: local(2026, 3, 3), label: 'Press release' },
        { axis: 'value', value: 20, label: 'Target' },
        { axis: 'value', value: 21, label: 'Stretch target' },
      ],
    });
    const boxes = [...host.querySelectorAll<SVGRectElement>('.st-chart-ref-label-bg')].map((r) => ({
      x: num(r, 'x'),
      y: num(r, 'y'),
      right: num(r, 'x') + num(r, 'width'),
      bottom: num(r, 'y') + num(r, 'height'),
    }));
    expect(refLabels(host)).toHaveLength(4);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap = a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
        expect(overlap, `labels ${i} and ${j} overlap`).toBe(false);
      }
    }
  });

  it('leaves out a label that has no free place, keeping its line', () => {
    const { host } = saleChart({
      type: 'column',
      height: 160,
      referenceLines: Array.from({ length: 30 }, () => ({
        axis: 'category' as const,
        value: 'Americas',
        label: 'Same place',
      })),
    });
    expect(refLines(host)).toHaveLength(30);
    expect(refLabels(host).length).toBeLessThan(30);
    expect(refLabels(host).length).toBeGreaterThan(0);
  });

  it('keeps the label inside the plot at the last category', () => {
    const { host } = dayChart({
      referenceLines: [
        { axis: 'category', value: local(2026, 3, 5), label: 'A rather long label for the end' },
        { axis: 'category', value: local(2026, 3, 1), label: 'Start' },
      ],
    });
    const [end, start] = refLabels(host);
    expect(end!.getAttribute('text-anchor')).toBe('end');
    expect(start!.getAttribute('text-anchor')).toBe('start');
  });

  it('follows update() and is kept in the SVG export', () => {
    const { host, chart } = saleChart({ type: 'column' });
    expect(refLines(host)).toHaveLength(0);
    chart.update({
      referenceLines: [{ axis: 'value', value: 300, label: 'Goal', tone: 'danger' }],
    });
    expect(refLines(host)).toHaveLength(1);
    const markup = chart.exportSvg();
    expect(markup).toContain('st-chart-ref-line');
    expect(markup).toContain('Goal');
    chart.update({ referenceLines: undefined });
    expect(refLines(host)).toHaveLength(0);
  });

  it('works in the docked grid panel through chartOptions', () => {
    const host = mountHost();
    const api: GridApi<Sale> = createGrid<Sale>(host, {
      rowData: sales(),
      columnDefs: [{ field: 'region' }, { field: 'revenue', dataType: 'number' }],
    });
    const handle = attachGridCharts(api, {
      open: true,
      chartOptions: {
        category: 'region',
        values: ['revenue'],
        referenceLines: [{ axis: 'category', value: 'APAC', label: 'Launch' }],
      },
    });
    const panel = host.querySelector<HTMLElement>('.st-chart-panel')!;
    expect(refLabels(panel).map((l) => l.textContent)).toEqual(['Launch']);
    handle.setType('pie');
    expect(refLines(panel)).toHaveLength(0);
    handle.destroy();
    api.destroy();
  });
});
