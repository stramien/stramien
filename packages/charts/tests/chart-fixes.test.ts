import { createGrid, type GridApi, type GridOptions } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';
import { attachGridCharts, gridCharts } from '../src/plugin/grid-charts-plugin.js';

interface Row {
  id: number;
  region: string;
  revenue: number;
  profit: number;
}

const threeRows = (): Row[] => [
  { id: 1, region: 'EMEA', revenue: 400, profit: 120 },
  { id: 2, region: 'Americas', revenue: 300, profit: 90 },
  { id: 3, region: 'APAC', revenue: 200, profit: 60 },
];

const hosts: HTMLElement[] = [];

function mountHost(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

function setupGrid(options: Partial<GridOptions<Row>> = {}) {
  const el = mountHost();
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: threeRows(),
    getRowId: ({ data }) => String(data.id),
    cellSelection: true,
    rowSelection: 'multiple',
    columnDefs: [
      { field: 'region', filter: 'set' },
      { field: 'revenue', dataType: 'number' },
      { field: 'profit', dataType: 'number' },
    ],
    ...options,
  });
  return { el, api };
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const settleFrames = async () => {
  await nextFrame();
  await nextFrame();
};

const panelOf = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-chart-panel')!;
const panelButton = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('.st-chart-panel-btn')].find(
    (b) => b.textContent === label,
  )!;
const barCount = (el: HTMLElement) => el.querySelectorAll('.st-chart-bars rect').length;
const stackedBarCount = (el: HTMLElement) =>
  el.querySelectorAll('.st-chart-bars rect[rx="1.5"]').length;
const pressKey = (target: HTMLElement, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts.length = 0;
  for (const s of document.head.querySelectorAll('style[data-test]')) s.remove();
});

describe('attachGridCharts() next to an existing chart panel', () => {
  it('controls the panel of a grid that already has gridCharts()', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts()] });
    const handle = attachGridCharts(api);

    expect(handle.isOpen()).toBe(false);
    handle.open('filtered');
    expect(handle.isOpen()).toBe(true);
    expect(el.querySelectorAll('.st-chart-panel')).toHaveLength(1);
    expect(panelOf(el).hidden).toBe(false);

    handle.setType('line');
    expect(panelButton(el, 'Line').getAttribute('aria-pressed')).toBe('true');

    handle.close();
    expect(handle.isOpen()).toBe(false);
    expect(panelOf(el).hidden).toBe(true);

    handle.destroy();
    expect(el.querySelector('.st-chart-panel')).toBeNull();
    api.destroy();
  });

  it('applies the options of a later attach, and opens when they ask for it', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts()] });
    const handle = attachGridCharts(api, { open: true, fallbackScope: 'all' });
    expect(handle.isOpen()).toBe(true);
    expect(panelOf(el).hidden).toBe(false);
    handle.destroy();
    api.destroy();
  });

  it('keeps one working panel when called twice', () => {
    const { el, api } = setupGrid();
    const first = attachGridCharts(api);
    const second = attachGridCharts(api);

    second.open('filtered');
    expect(second.isOpen()).toBe(true);
    expect(el.querySelectorAll('.st-chart-panel')).toHaveLength(1);

    // The first handle was replaced: destroying it leaves the panel of the second alone
    first.destroy();
    expect(el.querySelectorAll('.st-chart-panel')).toHaveLength(1);
    expect(second.isOpen()).toBe(true);

    second.destroy();
    expect(el.querySelector('.st-chart-panel')).toBeNull();
    api.destroy();
  });
});

describe('docked panel state the user changed', () => {
  it('lets the Stacked button turn off stacking that chartOptions turned on', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts({ open: true, chartOptions: { stacked: true } })],
    });
    expect(stackedBarCount(el)).toBe(6);
    const stackedBtn = panelButton(el, 'Stacked');
    expect(stackedBtn.getAttribute('aria-pressed')).toBe('true');

    stackedBtn.click();
    expect(stackedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(stackedBarCount(el)).toBe(0);
    expect(barCount(el)).toBe(6);

    // The same options passed again (as an inline React prop does) are not a new command
    api.updateOptions({
      plugins: [gridCharts({ open: true, chartOptions: { stacked: true } })],
    });
    expect(stackedBarCount(el)).toBe(0);

    // A changed option is
    api.updateOptions({ plugins: [gridCharts({ open: true, chartOptions: { stacked: false } })] });
    api.updateOptions({ plugins: [gridCharts({ open: true, chartOptions: { stacked: true } })] });
    expect(stackedBarCount(el)).toBe(6);
    api.destroy();
  });

  it('keeps a resized panel when the same panelSize is passed again', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true, panelSize: 260 })] });
    const panel = panelOf(el);
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;
    expect(panel.style.height).toBe('260px');

    pressKey(splitter, 'ArrowUp');
    pressKey(splitter, 'ArrowUp');
    expect(panel.style.height).toBe('300px');

    api.updateOptions({ plugins: [gridCharts({ open: true, panelSize: 260 })] });
    expect(panel.style.height).toBe('300px');
    pressKey(splitter, 'ArrowUp');
    expect(panel.style.height).toBe('320px');
    pressKey(splitter, 'ArrowDown');

    api.updateOptions({ plugins: [gridCharts({ open: true, panelSize: 220 })] });
    expect(panel.style.height).toBe('220px');
    api.destroy();
  });

  it('does not reopen a panel the user closed when the same open: true is passed again', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    pressKey(panelOf(el), 'Escape');
    expect(panelOf(el).hidden).toBe(true);
    api.updateOptions({ plugins: [gridCharts({ open: true })] });
    expect(panelOf(el).hidden).toBe(true);
    api.destroy();
  });

  it('responds to the first key press back after resizing past the limit', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    const panel = panelOf(el);
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;

    for (let i = 0; i < 30; i++) pressKey(splitter, 'ArrowUp');
    expect(panel.style.height).toBe('540px');
    pressKey(splitter, 'ArrowDown');
    expect(panel.style.height).toBe('520px');

    for (let i = 0; i < 40; i++) pressKey(splitter, 'ArrowDown');
    expect(panel.style.height).toBe('170px');
    pressKey(splitter, 'ArrowUp');
    expect(panel.style.height).toBe('190px');
    api.destroy();
  });

  it('starts the next drag from the size on screen after dragging past the limit', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    const panel = panelOf(el);
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;
    const drag = (fromY: number, toY: number) => {
      splitter.dispatchEvent(new MouseEvent('pointerdown', { clientY: fromY, bubbles: true }));
      document.dispatchEvent(new MouseEvent('pointermove', { clientY: toY, bubbles: true }));
      document.dispatchEvent(new MouseEvent('pointerup', { clientY: toY, bubbles: true }));
    };

    drag(1000, 0); // far past the 540px limit
    expect(panel.style.height).toBe('540px');
    drag(500, 510);
    expect(panel.style.height).toBe('530px');
    api.destroy();
  });
});

describe('attachGridCharts() handle.update()', () => {
  it('applies an option again after the user changed what it set', () => {
    const { el, api } = setupGrid();
    const handle = attachGridCharts(api, { open: true });
    const panel = panelOf(el);
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;

    handle.update({ panelSize: 300 });
    expect(panel.style.height).toBe('300px');
    pressKey(splitter, 'ArrowUp');
    expect(panel.style.height).toBe('320px');
    handle.update({ panelSize: 300 });
    expect(panel.style.height).toBe('300px');

    handle.update({ chartOptions: { stacked: true } });
    expect(stackedBarCount(el)).toBe(6);
    panelButton(el, 'Stacked').click();
    expect(stackedBarCount(el)).toBe(0);
    handle.update({ chartOptions: { stacked: true } });
    expect(stackedBarCount(el)).toBe(6);
    // Another chart option leaves Stacked as it is
    handle.update({ chartOptions: { dataLabels: true } });
    expect(stackedBarCount(el)).toBe(6);

    handle.update({ open: true });
    pressKey(panel, 'Escape');
    expect(handle.isOpen()).toBe(false);
    handle.update({ open: true });
    expect(handle.isOpen()).toBe(true);
    handle.update({ open: false });
    expect(handle.isOpen()).toBe(false);
    handle.destroy();
    api.destroy();
  });
});

describe('docked panel on a cell range', () => {
  it('falls back to the rows when a page change drops the range', async () => {
    const { el, api } = setupGrid({
      pagination: true,
      paginationPageSize: 2,
      plugins: [gridCharts()],
    });
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 1,
      startColId: 'region',
      endColId: 'revenue',
    });
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="region"]',
    )!;
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')]
      .find((b) => b.textContent === 'Chart Selection')!
      .click();
    const badge = el.querySelector('.st-chart-panel-scope')!;
    expect(badge.textContent).toBe('Selected Cells');
    expect(barCount(el)).toBe(2);

    api.goToPage(1);
    await settleFrames();
    expect(api.getCellRange()).toBeNull();
    expect(badge.textContent).toBe('Filtered Rows');
    expect(barCount(el)).toBe(6);
    expect(el.querySelector<HTMLElement>('.st-chart-panel .st-chart-empty')!.hidden).toBe(true);
    api.destroy();
  });
});

describe('scope badge', () => {
  it.each([
    ['all', 'All Rows'],
    ['displayed', 'Displayed Rows'],
    ['filtered', 'Filtered Rows'],
    ['selected', 'Selected Rows'],
  ] as const)('names the %s scope', (fallbackScope, label) => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true, fallbackScope })] });
    expect(el.querySelector('.st-chart-panel-scope')!.textContent).toBe(label);
    api.destroy();
  });
});

describe('closed panel', () => {
  it('stops drawing while closed and catches up when opened again', async () => {
    const { el, api } = setupGrid();
    const handle = attachGridCharts(api, { open: true });
    await settleFrames();
    expect(barCount(el)).toBe(6);

    handle.close();
    api.applyTransaction({ add: [{ id: 4, region: 'LATAM', revenue: 150, profit: 50 }] });
    await settleFrames();
    expect(barCount(el)).toBe(6);

    handle.open();
    expect(barCount(el)).toBe(8);

    // And follows the grid again
    api.applyTransaction({ add: [{ id: 5, region: 'Nordics', revenue: 90, profit: 20 }] });
    await settleFrames();
    expect(barCount(el)).toBe(10);
    handle.destroy();
    api.destroy();
  });
});

describe('chart linked to a grid', () => {
  it('follows the page with scope: displayed', async () => {
    const { api } = setupGrid({ pagination: true, paginationPageSize: 2 });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      scope: 'displayed',
      category: 'region',
      values: ['revenue'],
    });
    const labels = () =>
      [...host.querySelectorAll('.st-chart-bars rect')].map((r) => r.getAttribute('aria-label'));
    await settleFrames();
    expect(labels()).toHaveLength(2);
    expect(labels()[0]).toContain('EMEA');

    api.goToPage(1);
    await settleFrames();
    expect(labels()).toHaveLength(1);
    expect(labels()[0]).toContain('APAC');

    api.setPageSize(3);
    await settleFrames();
    expect(labels()).toHaveLength(3);
    chart.destroy();
    api.destroy();
  });

  it('selects the rows of a clicked bar with one selectionChanged event', () => {
    const rows: Row[] = Array.from({ length: 1000 }, (_, i) => ({
      id: i + 1,
      region: 'EMEA',
      revenue: 10,
      profit: 1,
    }));
    rows.push({ id: 1001, region: 'APAC', revenue: 5, profit: 1 });
    const { api } = setupGrid({ rowData: rows });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'select',
      category: 'region',
      values: ['revenue'],
    });
    api.selectRow('1001', true);
    let events = 0;
    api.on('selectionChanged', () => {
      events++;
    });

    const emeaBar = () => host.querySelector<SVGElement>('.st-chart-bars rect')!;
    emeaBar().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(events).toBe(1);
    expect(api.getSelectedNodes()).toHaveLength(1000);
    expect(api.getRowNode('1001')!.selected).toBe(false);

    // Clicking the same bar again clears the selection
    chart.refresh();
    emeaBar().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(events).toBe(2);
    expect(api.getSelectedNodes()).toHaveLength(0);
    chart.destroy();
    api.destroy();
  });

  it('selects one row of a clicked bar in single selection mode', () => {
    const { api } = setupGrid({
      rowSelection: 'single',
      rowData: [...threeRows(), { id: 4, region: 'EMEA', revenue: 50, profit: 5 }],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'select',
      category: 'region',
      values: ['revenue'],
    });
    host
      .querySelector<SVGElement>('.st-chart-bars rect')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getSelectedNodes().map((n) => n.id)).toEqual(['1']);
    chart.destroy();
    api.destroy();
  });
});

describe('date categories', () => {
  it('sorts Date objects in time order', () => {
    const model = extractChartModel(
      {
        data: [
          { when: new Date('2026-05-01T00:00:00Z'), total: 5 },
          { when: new Date('2026-08-01T00:00:00Z'), total: 8 },
          { when: new Date('2026-03-01T00:00:00Z'), total: 3 },
          { when: new Date('2026-01-01T00:00:00Z'), total: 1 },
          { when: new Date('2025-12-01T00:00:00Z'), total: 12 },
        ],
        type: 'line',
        category: 'when',
        values: ['total'],
      },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.categories).toEqual([
      '2025-12-01',
      '2026-01-01',
      '2026-03-01',
      '2026-05-01',
      '2026-08-01',
    ]);
  });

  it('sorts timestamps of different lengths in time order', () => {
    const el = mountHost();
    const early = Date.UTC(1999, 0, 1); // 12 digits
    const late = Date.UTC(2023, 0, 1); // 13 digits
    const api = createGrid<{ id: number; when: number; total: number }>(el, {
      rowData: [
        { id: 1, when: late, total: 2 },
        { id: 2, when: early, total: 1 },
      ],
      columnDefs: [
        { field: 'when', dataType: 'date' },
        { field: 'total', dataType: 'number' },
      ],
    });
    const model = extractChartModel(
      { api, type: 'line', category: 'when', values: ['total'] },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.rawCategories).toEqual([early, late]);
    api.destroy();
  });

  it('leaves a text column in row order', () => {
    const model = extractChartModel(
      {
        data: [
          { when: '2026-03-10', total: 3 },
          { when: '2026-01-15', total: 1 },
        ],
        type: 'line',
        category: 'when',
        values: ['total'],
      },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    // Plain strings are not a date column: their order is the order of the rows
    expect(model.categories).toEqual(['2026-03-10', '2026-01-15']);
  });
});

describe('scatter chart', () => {
  it('draws the points when the category column has more than 8 distinct values', () => {
    const host = mountHost();
    const data = Array.from({ length: 12 }, (_, i) => ({
      name: `Customer ${i + 1}`,
      spend: 100 + i * 10,
      orders: 3 + i,
    }));
    const chart = createChart(host, {
      data,
      type: 'scatter',
      category: 'name',
      xField: 'spend',
      yField: 'orders',
    });
    expect(host.querySelectorAll('.st-chart-scatter-dot')).toHaveLength(12);
    expect(host.querySelector<HTMLElement>('.st-chart-empty')!.hidden).toBe(true);
    // One series, so one colour
    const fills = new Set(
      [...host.querySelectorAll('.st-chart-scatter-dot')].map((d) => d.getAttribute('fill')),
    );
    expect(fills.size).toBe(1);
    chart.destroy();
  });

  it('still colours and toggles points per category for 8 or fewer', () => {
    const host = mountHost();
    const data = Array.from({ length: 6 }, (_, i) => ({
      team: i % 2 ? 'North' : 'South',
      spend: 100 + i * 10,
      orders: 3 + i,
    }));
    const chart = createChart(host, {
      data,
      type: 'scatter',
      category: 'team',
      xField: 'spend',
      yField: 'orders',
    });
    expect(host.querySelectorAll('.st-chart-scatter-dot')).toHaveLength(6);
    const legend = [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')];
    expect(legend).toHaveLength(2);
    legend[0]!.click();
    expect(host.querySelectorAll('.st-chart-scatter-dot')).toHaveLength(3);
    chart.destroy();
  });
});

describe('legend', () => {
  it('shows a hidden series again when it becomes the only one', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: threeRows(),
      type: 'column',
      category: 'region',
      values: ['revenue', 'profit'],
    });
    const legend = [...host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')];
    legend[1]!.click(); // hide profit
    expect(barCount(host)).toBe(3);

    chart.update({ values: ['profit'] });
    expect(barCount(host)).toBe(3);
    expect(host.querySelector<HTMLElement>('.st-chart-empty')!.hidden).toBe(true);

    // And the series is not still hidden when the other one comes back
    chart.update({ values: ['revenue', 'profit'] });
    expect(barCount(host)).toBe(6);
    chart.destroy();
  });
});

describe('export', () => {
  it('writes the styles that come from CSS classes into the exported SVG', () => {
    const style = document.createElement('style');
    style.dataset.test = 'true';
    style.textContent = `
      .st-chart-tick-label { fill: rgb(1, 2, 3); font-size: 11px; }
      .st-chart-gridline { stroke: rgb(4, 5, 6); stroke-dasharray: 2 3; }
      .st-chart-point-hover { opacity: 0; }
    `;
    document.head.appendChild(style);

    const host = mountHost();
    const data = Array.from({ length: 60 }, (_, i) => ({ day: `D${i}`, total: i * 3 + 1 }));
    const chart = createChart(host, { data, type: 'line', category: 'day', values: ['total'] });
    const markup = chart.exportSvg();
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');

    const tick = doc.querySelector('.st-chart-tick-label')!;
    expect(tick.getAttribute('style')).toContain('fill: rgb(1, 2, 3)');
    expect(tick.getAttribute('style')).toContain('font-size: 11px');
    const gridline = doc.querySelector('.st-chart-gridline')!;
    expect(gridline.getAttribute('style')).toContain('stroke: rgb(4, 5, 6)');
    // Hover-only dots stay invisible outside the page
    const hoverDot = doc.querySelector('.st-chart-point-hover')!;
    expect(hoverDot.getAttribute('style')).toContain('opacity: 0');
    expect(markup).not.toContain('var(');
    expect(markup.match(/xmlns="/g)).toHaveLength(1);
    expect(markup).not.toContain('tabindex');
    expect(markup).not.toContain('data-st-key');
    // A background the image carries itself, not one that depends on the viewer's theme
    expect(doc.documentElement.firstElementChild!.tagName).toBe('rect');
    // The chart on screen is left as it was
    expect(host.querySelector('.st-chart-tick-label')!.getAttribute('style')).toBeNull();
    chart.destroy();
  });
});
