import { createGrid, type GridApi } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';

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

const pointY = (host: HTMLElement, label: string) => {
  const dot = [...host.querySelectorAll<SVGCircleElement>('.st-chart-points circle')].find(
    (c) => c.getAttribute('aria-label') === label,
  );
  if (!dot) throw new Error(`No point labelled ${label}`);
  return Number(dot.getAttribute('cy'));
};

describe('stacked area with negative values', () => {
  const data = [
    { m: 'Jan', a: 10, b: -6 },
    { m: 'Feb', a: 8, b: 4 },
  ];

  it('draws a negative value below the baseline, as its label says', () => {
    const host = mountHost();
    createChart(host, { data, type: 'area', stacked: true, category: 'm', values: ['a', 'b'] });
    const zeroY = Number(host.querySelector('.st-chart-axis-line')!.getAttribute('y1'));
    const janA = pointY(host, 'Jan, A: 10');
    const janB = pointY(host, 'Jan, B: -6');
    const febA = pointY(host, 'Feb, A: 8');
    const febB = pointY(host, 'Feb, B: 4');
    expect(janA).toBeLessThan(zeroY);
    // B stacks downwards from zero, not on top of A
    expect(janB).toBeGreaterThan(zeroY);
    // Positive values still stack on top of each other
    expect(febB).toBeLessThan(febA);
    // -6 is drawn as far below zero as 6 would be above it (A's 10 is 10 above it)
    expect((janB - zeroY) / (zeroY - janA)).toBeCloseTo(0.6, 2);
  });

  it('puts the negative stack inside the value axis', () => {
    const host = mountHost();
    createChart(host, {
      data: [{ m: 'Jan', a: -10, b: -20 }],
      type: 'area',
      stacked: true,
      category: 'm',
      values: ['a', 'b'],
    });
    const ticks = [...host.querySelectorAll('.st-chart-grid .st-chart-tick-label')].map((t) =>
      Number(t.textContent),
    );
    expect(Math.min(...ticks)).toBeLessThanOrEqual(-30);
  });
});

describe('scatter sampling', () => {
  const bigScatter = () => {
    const data: Array<{ x: number; y: number | null }> = Array.from({ length: 10_000 }, (_, i) => ({
      x: i % 50,
      y: (i * 7) % 50,
    }));
    // Outliers on rows a stride would skip
    data[1] = { x: 50, y: 100_000 };
    data[5] = { x: -500, y: 20 };
    return data;
  };

  it('keeps the outliers of a sampled scatter chart', () => {
    const model = extractChartModel(
      { data: bigScatter(), type: 'scatter', xField: 'x', yField: 'y' },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.sampled).toBeDefined();
    const ys = model.scatterPoints.map((p) => p.y);
    const xs = model.scatterPoints.map((p) => p.x);
    expect(Math.max(...ys)).toBe(100_000);
    expect(Math.min(...xs)).toBe(-500);
    expect(model.scatterPoints.length).toBeLessThanOrEqual(1200);
  });

  it('counts the points it draws, not the rows it looked at', () => {
    const data = bigScatter();
    for (let i = 10; i < 2000; i++) data[i]!.y = null;
    const model = extractChartModel(
      { data, type: 'scatter', xField: 'x', yField: 'y' },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.sampled).toBeDefined();
    expect(model.sampled!.shown).toBe(model.scatterPoints.length);
    // Rows without an x or y could never be drawn: they are not counted as points
    expect(model.sampled!.total).toBe(10_000 - 1990);
  });

  it('draws every point, without a note, when the drawable points fit', () => {
    const data = bigScatter().slice(0, 2000);
    for (let i = 10; i < 1500; i++) data[i]!.y = null;
    const model = extractChartModel(
      { data, type: 'scatter', xField: 'x', yField: 'y' },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.scatterPoints.length).toBe(510);
    expect(model.sampled).toBeUndefined();
  });
});

describe("a real category called 'Other'", () => {
  function setup(cats: string[]) {
    const api: GridApi<{ id: number; cat: string; v: number }> = createGrid(mountHost(), {
      rowData: cats.map((cat, i) => ({ id: i, cat, v: (i + 1) * 10 })),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'cat', filter: 'set' },
        { field: 'v', dataType: 'number' },
      ],
    });
    return api;
  }

  it('filters to it when its bar is clicked', () => {
    const api = setup(['Books', 'Other', 'Toys']);
    const host = mountHost();
    createChart(host, {
      api,
      type: 'column',
      category: 'cat',
      values: ['v'],
      clickAction: 'filter',
    });
    const bar = host.querySelector<SVGElement>('.st-chart-bars rect[aria-label^="Other"]')!;
    bar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel()).toEqual({ cat: { filterType: 'set', values: ['Other'] } });
  });

  it("marks only the pie's rollup slice as the rest, and does not filter by it", () => {
    // 'Other' is the biggest real slice; Ant..Eel are rolled up into the rest
    const api = setup(['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Other']);
    const host = mountHost();
    createChart(host, {
      api,
      type: 'pie',
      category: 'cat',
      values: ['v'],
      maxSlices: 3,
      clickAction: 'filter',
    });
    const model = extractChartModel(
      { api, type: 'pie', category: 'cat', values: ['v'], maxSlices: 3 },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    const datums = model.series[0]!.datums;
    expect(datums.map((d) => d!.category)).toEqual(['Other', 'Eel', 'Other']);
    expect(datums.map((d) => Boolean(d!.isOther))).toEqual([false, false, true]);

    const slices = [...host.querySelectorAll<SVGElement>('.st-chart-slice')];
    expect(slices).toHaveLength(3);
    // The rollup slice: no filter
    slices[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel()).toEqual({});
    // The real 'Other' slice filters to it
    slices[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel()).toEqual({ cat: { filterType: 'set', values: ['Other'] } });
  });

  it('highlights the real slice, not the rollup with the same text', async () => {
    const api = setup(['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Other']);
    const host = mountHost();
    createChart(host, {
      api,
      type: 'pie',
      category: 'cat',
      values: ['v'],
      maxSlices: 3,
      clickAction: 'filter',
    });
    api.setFilterModel({ cat: { filterType: 'set', values: ['Other'] } });
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const slices = [...host.querySelectorAll<SVGElement>('.st-chart-slice')];
    expect(slices[0]!.classList.contains('is-active')).toBe(true);
    expect(slices[2]!.classList.contains('is-active')).toBe(false);
    expect(slices[2]!.classList.contains('is-dimmed')).toBe(true);
    const items = [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')];
    expect(items.map((b) => b.classList.contains('is-active'))).toEqual([true, false, false]);
    // Each slice has its own key, so focus returns to the right one after a new drawing
    expect(slices[0]!.dataset.stKey).not.toBe(slices[2]!.dataset.stKey);
  });

  it('filters by the legend item of the real slice, not the rollup with the same text', () => {
    const api = setup(['Ant', 'Bee', 'Cat', 'Dog', 'Eel', 'Other']);
    const host = mountHost();
    createChart(host, {
      api,
      type: 'pie',
      category: 'cat',
      values: ['v'],
      maxSlices: 3,
      clickAction: 'filter',
    });
    const items = [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')];
    expect(items.map((b) => b.textContent)).toEqual(['Other', 'Eel', 'Other']);
    items[2]!.click();
    expect(api.getFilterModel()).toEqual({});
    items[0]!.click();
    expect(api.getFilterModel()).toEqual({ cat: { filterType: 'set', values: ['Other'] } });
  });
});
