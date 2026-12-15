/**
 * Reference lines and the secondary value axis in a real browser (`pnpm test:browser`): label
 * placement is estimated from the text length when drawing, so these check against the real
 * text boxes that the labels stay inside the plot and the axis labels inside the chart.
 */
import '../../src/styles/chart-tokens.css';
import '../../src/styles/st-charts.css';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../../src/chart.js';
import type { ChartInstance, ChartOptions } from '../../src/types.js';

interface Day {
  day: Date;
  learners: number;
  completions: number;
}

const local = (y: number, m: number, d: number) => new Date(y, m - 1, d);

const days = (): Day[] =>
  Array.from({ length: 12 }, (_, i) => ({
    day: local(2026, 3, 1 + i),
    learners: 1000 + i * 120,
    completions: 10 + ((i * 7) % 25),
  }));

const charts: ChartInstance<Day>[] = [];
const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const c of charts) c.destroy();
  for (const h of hosts) h.remove();
  charts.length = 0;
  hosts.length = 0;
});

function mount(width: number, options: Partial<ChartOptions<Day>>, dir?: 'rtl') {
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  if (dir) host.dir = dir;
  document.body.appendChild(host);
  hosts.push(host);
  charts.push(
    createChart<Day>(host, {
      type: 'line',
      data: days(),
      category: 'day',
      values: ['learners', { field: 'completions', valueAxis: 'secondary' }],
      height: 240,
      ...options,
    }),
  );
  return host.querySelector<SVGSVGElement>('svg.st-chart-svg')!;
}

/** The plot's box, from the extent of the gridlines and the first category line. */
function plotBox(svg: SVGSVGElement) {
  const grid = [...svg.querySelectorAll<SVGLineElement>('.st-chart-grid line')];
  const ys = grid.map((l) => Number(l.getAttribute('y1')));
  return {
    left: Number(grid[0]!.getAttribute('x1')),
    right: Number(grid[0]!.getAttribute('x2')),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

function expectInside(el: SVGGraphicsElement, box: ReturnType<typeof plotBox>, what: string) {
  const b = el.getBBox();
  expect(b.width + b.height, `${what} is drawn`).toBeGreaterThan(0);
  expect(b.x, `${what} left`).toBeGreaterThanOrEqual(box.left - 0.5);
  expect(b.x + b.width, `${what} right`).toBeLessThanOrEqual(box.right + 0.5);
  expect(b.y, `${what} top`).toBeGreaterThanOrEqual(box.top - 0.5);
  expect(b.y + b.height, `${what} bottom`).toBeLessThanOrEqual(box.bottom + 0.5);
}

describe('reference line labels in a real browser', () => {
  for (const width of [640, 320, 160]) {
    it(`stay inside the plot of a ${width}px chart, at the first, middle and last date`, () => {
      const svg = mount(width, {
        referenceLines: [
          { axis: 'category', value: local(2026, 3, 1), label: 'First day of the course run' },
          { axis: 'category', value: local(2026, 3, 6), label: 'Launch', tone: 'danger' },
          { axis: 'category', value: local(2026, 3, 12), label: 'Last day of the course run' },
          { axis: 'value', value: 2000, label: 'Target learners for the spring cohort' },
          { axis: 'value', value: 30, valueAxis: 'secondary', label: 'Completion goal' },
        ],
      });
      const box = plotBox(svg);
      const labels = [...svg.querySelectorAll<SVGTextElement>('.st-chart-ref-label')];
      expect(labels.length).toBeGreaterThan(0);
      for (const label of labels) expectInside(label, box, `"${label.textContent}"`);
      // The lines themselves stay in the plot too
      for (const line of svg.querySelectorAll<SVGLineElement>('.st-chart-ref-line')) {
        expectInside(line, { ...box, left: box.left - 1, right: box.right + 1 }, 'line');
      }
    });
  }

  it('puts the label of a value line at the top of the axis below the line', () => {
    // 2500 is the top of the learners axis for this data (1000..2320)
    const svg = mount(640, { referenceLines: [{ axis: 'value', value: 2500, label: 'Top' }] });
    const box = plotBox(svg);
    const line = svg.querySelector<SVGLineElement>('.st-chart-ref-line')!;
    expect(Number(line.getAttribute('y1'))).toBeCloseTo(box.top, 0);
    const label = svg.querySelector<SVGTextElement>('.st-chart-ref-label')!;
    expectInside(label, box, 'Top');
    expect(label.getBBox().y).toBeGreaterThan(box.top);
  });

  it('keeps the labels of the right axis inside the chart', () => {
    for (const width of [640, 160]) {
      const svg = mount(width, {});
      const right = [...svg.querySelectorAll<SVGTextElement>('.st-chart-tick-label-secondary')];
      expect(right.length).toBeGreaterThan(1);
      const svgWidth = Number(svg.getAttribute('width'));
      for (const label of right) {
        const b = label.getBBox();
        expect(b.x + b.width, label.textContent ?? '').toBeLessThanOrEqual(svgWidth);
      }
    }
  });

  it('keeps the right axis on the right and the labels inside the plot in a right-to-left page', () => {
    const svg = mount(
      480,
      {
        referenceLines: [
          { axis: 'category', value: local(2026, 3, 1), label: 'First day of the course run' },
          { axis: 'category', value: local(2026, 3, 12), label: 'Last day of the course run' },
          { axis: 'value', value: 2000, label: 'Target learners' },
        ],
      },
      'rtl',
    );
    const box = plotBox(svg);
    for (const label of svg.querySelectorAll<SVGTextElement>('.st-chart-ref-label')) {
      expectInside(label, box, `"${label.textContent}"`);
    }
    const svgWidth = Number(svg.getAttribute('width'));
    for (const label of svg.querySelectorAll<SVGTextElement>('.st-chart-tick-label-secondary')) {
      const b = label.getBBox();
      expect(b.x, label.textContent ?? '').toBeGreaterThanOrEqual(box.right);
      expect(b.x + b.width, label.textContent ?? '').toBeLessThanOrEqual(svgWidth);
    }
    for (const label of svg.querySelectorAll<SVGTextElement>('.st-chart-tick-label-primary')) {
      const b = label.getBBox();
      expect(b.x, label.textContent ?? '').toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, label.textContent ?? '').toBeLessThanOrEqual(box.left);
    }
  });

  it('lets the pointer through to the column under the line', () => {
    const svg = mount(640, {
      type: 'column',
      values: ['learners'],
      referenceLines: [{ axis: 'category', value: local(2026, 3, 6), label: 'Launch' }],
    });
    const line = svg.querySelector<SVGLineElement>('.st-chart-ref-line')!;
    const r = line.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 10);
    expect(hit?.classList.contains('st-chart-datum')).toBe(true);
  });
});
