import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/chart.js';
import type { ChartDatumClickEvent, ChartType } from '../src/types.js';

interface Row {
  label: string;
  value: number;
  other: number;
}

const rows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => ({ label: `C${i}`, value: (i % 17) + 1, other: i + 1 }));

const hosts: HTMLElement[] = [];

function mountHost(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

const datums = (host: HTMLElement) => [...host.querySelectorAll<SVGElement>('.st-chart-datum')];
const tooltipOf = (host: HTMLElement) => host.querySelector<HTMLElement>('.st-chart-tooltip')!;
const pointer = (el: Element, type: string, init: MouseEventInit = {}) =>
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, ...init }));

afterEach(() => {
  vi.restoreAllMocks();
  for (const h of hosts) h.remove();
  hosts.length = 0;
});

/** Listeners added to the chart's elements while a chart of `n` points of `type` is drawn. */
function listenersForChart(type: ChartType, n: number): { count: number; points: number } {
  const spy = vi.spyOn(EventTarget.prototype, 'addEventListener');
  const host = mountHost();
  const chart = createChart(host, {
    data: rows(n),
    type,
    category: 'label',
    values: type === 'scatter' ? ['value', 'other'] : ['value'],
    onDatumClick: () => {},
  });
  // On the chart's own elements: not the ones jsdom adds to the document once
  const count = spy.mock.contexts.filter((t) => t instanceof Node && host.contains(t)).length;
  const points = datums(host).length;
  spy.mockRestore();
  chart.destroy();
  return { count, points };
}

describe('chart events are delegated', () => {
  it.each(['column', 'bar', 'line', 'pie', 'scatter'] as const)(
    'adds as many listeners for 500 points as for 5 in a %s chart',
    (type) => {
      const small = listenersForChart(type, 5);
      const large = listenersForChart(type, 500);
      expect(large.points).toBeGreaterThan(small.points);
      expect(large.count).toBe(small.count);
    },
  );

  it('adds no listeners when the chart is drawn again', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows(500),
      type: 'line',
      category: 'label',
      values: ['value'],
    });
    const spy = vi.spyOn(EventTarget.prototype, 'addEventListener');
    chart.refresh();
    expect(spy).not.toHaveBeenCalled();
    chart.destroy();
  });

  it('shows the tooltip of the point under the pointer, follows it and hides it', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows(3),
      type: 'column',
      category: 'label',
      values: ['value'],
    });
    const tooltip = tooltipOf(host);
    const bar = datums(host)[1]!;
    pointer(bar, 'pointerover', { clientX: 10, clientY: 10 });
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toContain('C1');

    // Straight onto the next bar: its tooltip, not the first
    const next = datums(host)[2]!;
    pointer(bar, 'pointerout', { relatedTarget: next });
    pointer(next, 'pointerover', { relatedTarget: bar, clientX: 30, clientY: 10 });
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toContain('C2');

    pointer(next, 'pointermove', { clientX: 40, clientY: 10 });
    expect(tooltip.textContent).toContain('C2');

    pointer(next, 'pointerout', { relatedTarget: host.querySelector('svg') });
    expect(tooltip.hidden).toBe(true);

    // Moving over the drawing but not a point shows nothing
    pointer(host.querySelector('svg')!, 'pointermove', { clientX: 1, clientY: 1 });
    expect(tooltip.hidden).toBe(true);
    chart.destroy();
  });

  it('shows the tooltip of a focused point and hides it when focus leaves', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: rows(3),
      type: 'line',
      category: 'label',
      values: ['value'],
    });
    const tooltip = tooltipOf(host);
    const point = datums(host)[0]!;
    point.focus();
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toContain('C0');
    point.blur();
    expect(tooltip.hidden).toBe(true);
    chart.destroy();
  });

  it('reports a click and Enter or Space on a point with its datum', () => {
    const clicks: ChartDatumClickEvent<Row>[] = [];
    const host = mountHost();
    const chart = createChart<Row>(host, {
      data: rows(3),
      type: 'pie',
      category: 'label',
      values: ['value'],
      onDatumClick: (e) => clicks.push(e),
    });
    // The slices are drawn largest first: C2, C1, C0
    const slices = datums(host);
    pointer(slices[0]!, 'click');
    expect(clicks).toHaveLength(1);
    expect(clicks[0]!.datum.category).toBe('C2');
    expect(clicks[0]!.event.type).toBe('click');

    slices[2]!.focus();
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    slices[2]!.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    slices[2]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
    );
    expect(clicks.map((c) => c.datum.category)).toEqual(['C2', 'C0', 'C0']);

    // Not a point: nothing to report
    pointer(host.querySelector('svg')!, 'click');
    expect(clicks).toHaveLength(3);
    chart.destroy();
  });
});

describe('no innerHTML in the charts package', () => {
  it('builds and clears every element without HTML strings', () => {
    const srcDir = join(__dirname, '..', 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(name)) files.push(path);
      }
    };
    walk(srcDir);
    const offenders = files.filter((f) => /\binnerHTML\b/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
