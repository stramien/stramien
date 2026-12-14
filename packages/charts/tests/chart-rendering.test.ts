import { createGrid, type GridApi, type GridOptions } from '@stramien/core';
import { de, nl } from '@stramien/core/locales';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChart, StramienChartCore } from '../src/chart.js';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT, resolveChartLocale } from '../src/i18n.js';
import { gridCharts } from '../src/plugin/grid-charts-plugin.js';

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

function setupGrid<T = Row>(options: Partial<GridOptions<T>> = {}) {
  const el = mountHost();
  const api = createGrid<T>(el, {
    rowData: threeRows() as unknown as T[],
    getRowId: ({ data }) => String((data as { id: number }).id),
    cellSelection: true,
    rowSelection: 'multiple',
    columnDefs: [
      { field: 'region', filter: 'set' },
      { field: 'revenue', dataType: 'number' },
      { field: 'profit', dataType: 'number' },
    ],
    ...options,
  } as GridOptions<T>) as GridApi<T>;
  return { el, api };
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const settleFrames = async () => {
  await nextFrame();
  await nextFrame();
};

type RenderSpy = { renderNow: () => void };
const spyOnRenders = () =>
  vi.spyOn(StramienChartCore.prototype as unknown as RenderSpy, 'renderNow');

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('many categories', () => {
  const manyRows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      name: `Item ${i + 1}`,
      total: (i * 37) % 101,
      cost: i % 7,
    }));

  it.each(['column', 'bar'] as const)('draws %s bars that never overlap', (type) => {
    const host = mountHost();
    const chart = createChart(host, {
      data: manyRows(250),
      type,
      category: 'name',
      values: ['total'],
    });
    const rects = [...host.querySelectorAll('.st-chart-bars rect')];
    expect(rects).toHaveLength(250);
    const pos = type === 'column' ? 'x' : 'y';
    const size = type === 'column' ? 'width' : 'height';
    for (let i = 1; i < rects.length; i++) {
      const prevEnd =
        Number(rects[i - 1]!.getAttribute(pos)) + Number(rects[i - 1]!.getAttribute(size));
      expect(Number(rects[i]!.getAttribute(pos))).toBeGreaterThanOrEqual(prevEnd - 0.11);
    }
    chart.destroy();
  });

  it('keeps grouped bars of one category inside its band', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: manyRows(200),
      type: 'column',
      category: 'name',
      values: ['total', 'cost'],
    });
    const rects = [...host.querySelectorAll('.st-chart-bars rect')];
    expect(rects).toHaveLength(400);
    // The second bar of a category ends before the first bar of the next one starts
    for (let i = 1; i + 1 < rects.length; i += 2) {
      const end = Number(rects[i]!.getAttribute('x')) + Number(rects[i]!.getAttribute('width'));
      expect(Number(rects[i + 1]!.getAttribute('x'))).toBeGreaterThanOrEqual(end - 0.11);
    }
    chart.destroy();
  });

  it('draws a sample of a very long column chart and says so', () => {
    const host = mountHost();
    const data = manyRows(1000);
    const model = extractChartModel(
      { data, type: 'column', category: 'name', values: ['total'] },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.categories.length).toBeLessThanOrEqual(300);
    expect(model.sampled).toEqual({ shown: model.categories.length, total: 1000 });

    const chart = createChart(host, { data, type: 'column', category: 'name', values: ['total'] });
    const note = host.querySelector<HTMLElement>('.st-chart-note')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe(`Showing ${model.categories.length} of 1,000 points`);

    chart.update({ data: manyRows(20) });
    expect(note.hidden).toBe(true);
    expect(note.textContent).toBe('');
    chart.destroy();
  });

  it('says so for sampled line and scatter charts too, and not for aggregated ones', () => {
    const line = extractChartModel(
      { data: manyRows(3000), type: 'line', category: 'name', values: ['total'] },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(line.sampled?.total).toBe(3000);
    const scatter = extractChartModel(
      { data: manyRows(3000), type: 'scatter', category: 'name', xField: 'total', yField: 'cost' },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(scatter.sampled?.total).toBe(3000);
    // 3,000 rows in three categories are three bars: nothing is left out
    const grouped = extractChartModel(
      {
        data: manyRows(3000).map((r, i) => ({ ...r, group: `G${i % 3}` })),
        type: 'column',
        category: 'group',
        values: ['total'],
      },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(grouped.sampled).toBeUndefined();
  });
});

describe('renders per grid change', () => {
  it('draws the docked chart once for a data change, and once for a filter change', async () => {
    const { api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    await settleFrames();
    const renders = spyOnRenders();

    api.applyTransaction({ add: [{ id: 4, region: 'LATAM', revenue: 150, profit: 50 }] });
    await settleFrames();
    expect(renders).toHaveBeenCalledTimes(1);

    renders.mockClear();
    api.setColumnFilter('region', { filterType: 'set', values: ['EMEA'] });
    await settleFrames();
    expect(renders).toHaveBeenCalledTimes(1);
    api.destroy();
  });

  it('draws once for several changes in one frame', async () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    await settleFrames();
    const renders = spyOnRenders();
    for (let i = 0; i < 3; i++) {
      api.applyTransaction({ add: [{ id: 10 + i, region: `R${i}`, revenue: 1, profit: 1 }] });
    }
    await settleFrames();
    expect(renders).toHaveBeenCalledTimes(1);
    expect(el.querySelectorAll('.st-chart-bars rect').length).toBeGreaterThan(0);
    api.destroy();
  });

  it('draws for a new selection or cell range only in the scope that plots it', async () => {
    const { api } = setupGrid();
    const filteredHost = mountHost();
    const selectedHost = mountHost();
    const filtered = createChart(filteredHost, { api, category: 'region', values: ['revenue'] });
    const selected = createChart(selectedHost, {
      api,
      scope: 'selected',
      category: 'region',
      values: ['revenue'],
    });
    await settleFrames();
    const bars = (host: HTMLElement) => host.querySelectorAll('.st-chart-bars rect').length;
    const before = filteredHost.querySelector('.st-chart-bars')!;
    api.selectRow('1', true);
    api.selectRow('2', true);
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 1,
      startColId: 'region',
      endColId: 'revenue',
    });
    await settleFrames();
    expect(bars(selectedHost)).toBe(2);
    // Not drawn again: the same elements
    expect(filteredHost.querySelector('.st-chart-bars')).toBe(before);
    filtered.destroy();
    selected.destroy();
    api.destroy();
  });

  it('reads the rows again for a grid change, not for a legend toggle or a new size', async () => {
    const { api } = setupGrid();
    const host = mountHost();
    const chart = createChart(host, { api, category: 'region', values: ['revenue', 'profit'] });
    const reads = vi.spyOn(api, 'getFilteredRows');
    host.querySelector<HTMLButtonElement>('.st-chart-legend-item')!.click();
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(3);
    expect(reads).not.toHaveBeenCalled();

    api.applyTransaction({ update: [{ id: 1, region: 'EMEA', revenue: 1, profit: 999 }] }); // Revenue is off
    await settleFrames();
    expect(reads).toHaveBeenCalled();
    expect(host.querySelector('.st-chart-bars rect')!.getAttribute('aria-label')).toContain('999');
    chart.destroy();
    api.destroy();
  });

  it('stays on the rows it was opened on when a cell range appears', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 1,
      startColId: 'region',
      endColId: 'revenue',
    });
    // The panel was opened on the rows: a range does not take it over
    expect(el.querySelector('.st-chart-panel-scope')!.textContent).toBe('Filtered Rows');
    api.destroy();
  });

  it('skips the resize callback that reports the size it already drew', () => {
    const callbacks: Array<() => void> = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          callbacks.push(cb);
        }
        observe() {}
        disconnect() {}
      },
    );
    const host = mountHost();
    const chart = createChart(host, { data: threeRows(), category: 'region', values: ['revenue'] });
    const stage = host.querySelector<HTMLElement>('.st-chart-stage')!;
    const renders = spyOnRenders();

    // The first callback of an observer carries the size the chart was drawn at
    for (const cb of callbacks) cb();
    expect(renders).not.toHaveBeenCalled();

    Object.defineProperty(stage, 'clientWidth', { value: 400, configurable: true });
    for (const cb of callbacks) cb();
    return settleFrames().then(() => {
      expect(renders).toHaveBeenCalledTimes(1);
      expect(host.querySelector('svg')!.getAttribute('width')).toBe('400');
      chart.destroy();
    });
  });
});

describe('default series', () => {
  const mixed = () => [
    { region: 'EMEA', revenue: 497_000, profit: 121_000, customers: 310, nps: 48 },
    { region: 'Americas', revenue: 388_000, profit: 97_000, customers: 240, nps: 52 },
    { region: 'APAC', revenue: 205_000, profit: 44_000, customers: 150, nps: 61 },
  ];

  it('leaves out columns on a much smaller scale than the first one', () => {
    const model = extractChartModel({ data: mixed(), type: 'column' }, DEFAULT_CHART_LOCALE_TEXT);
    expect(model.series.map((s) => s.id)).toEqual(['revenue', 'profit']);
  });

  it('plots what was asked for, whatever the scale', () => {
    const model = extractChartModel(
      { data: mixed(), type: 'column', values: ['revenue', 'nps'] },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.series.map((s) => s.id)).toEqual(['revenue', 'nps']);
  });

  it('plots every column of a selected cell range', () => {
    const { api } = setupGrid<ReturnType<typeof mixed>[number] & { id?: number }>({
      rowData: mixed(),
      getRowId: ({ data }) => data.region,
      columnDefs: [
        { field: 'region' },
        { field: 'revenue', dataType: 'number' },
        { field: 'customers', dataType: 'number' },
      ],
    });
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 2,
      startColId: 'region',
      endColId: 'customers',
    });
    const model = extractChartModel({ api, scope: 'cellRange' }, DEFAULT_CHART_LOCALE_TEXT);
    expect(model.series.map((s) => s.id)).toEqual(['revenue', 'customers']);
    api.destroy();
  });
});

describe('axis labels', () => {
  const tickLabels = (host: HTMLElement) =>
    [...host.querySelectorAll('.st-chart-grid .st-chart-tick-label')].map((t) => t.textContent);

  it('uses the series format when all series agree on it', () => {
    const host = mountHost();
    const euro = (v: number) => `€${v}`;
    const chart = createChart(host, {
      data: threeRows(),
      type: 'column',
      category: 'region',
      values: [
        { field: 'revenue', valueFormatter: euro },
        { field: 'profit', valueFormatter: euro },
      ],
    });
    expect(tickLabels(host).every((t) => t?.startsWith('€'))).toBe(true);
    chart.update({ type: 'line' });
    expect(tickLabels(host).every((t) => t?.startsWith('€'))).toBe(true);
    chart.destroy();
  });

  it('falls back to short numbers when the series differ or the text is long', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: threeRows(),
      type: 'column',
      category: 'region',
      values: [
        { field: 'revenue', valueFormatter: (v) => `€${v}` },
        { field: 'profit', valueFormatter: (v) => `${v} pcs` },
      ],
    });
    expect(tickLabels(host).some((t) => t?.includes('€') || t?.includes('pcs'))).toBe(false);

    chart.update({
      data: threeRows().map((r) => ({ ...r, revenue: r.revenue * 100_000 })),
      values: [{ field: 'revenue', valueFormatter: (v) => `EUR ${v.toFixed(2)}` }],
    });
    expect(tickLabels(host).some((t) => t?.includes('EUR'))).toBe(false);
    chart.destroy();
  });

  it('gives each axis of a scatter chart one format, and titles both axes', () => {
    const euro = ({ value }: { value: unknown }) => `€${Number(value).toLocaleString('en')}`;
    const { api } = setupGrid({
      rowData: [
        { id: 1, region: 'EMEA', revenue: 4_000, profit: 6_000 },
        { id: 2, region: 'Americas', revenue: 13_000, profit: 21_000 },
        { id: 3, region: 'APAC', revenue: 24_000, profit: 9_000 },
      ],
      columnDefs: [
        { field: 'region' },
        { field: 'revenue', dataType: 'number', valueFormatter: euro },
        { field: 'profit', dataType: 'number', valueFormatter: euro },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, { api, type: 'scatter', xField: 'revenue', yField: 'profit' });
    const labels = tickLabels(host);
    // Below and above 10,000 alike: not "€5,000" next to "15k"
    expect(labels.length).toBeGreaterThan(4);
    expect(labels.every((t) => t?.startsWith('€'))).toBe(true);
    const titles = [...host.querySelectorAll('.st-chart-axis-title')];
    expect(titles.map((t) => t.textContent)).toEqual(['Revenue', 'Profit']);
    expect(titles[1]!.getAttribute('transform')).toMatch(/^rotate\(-90 /);
    chart.destroy();
    api.destroy();
  });
});

describe('chart texts', () => {
  it('picks the translation by the locale code of the grid texts', () => {
    const { api } = setupGrid({
      localeText: { ...nl, clearFilter: 'Leegmaken', columns: 'Velden' },
    });
    expect(resolveChartLocale(api, undefined).chartStacked).toBe('Gestapeld');
    api.updateOptions({ localeText: de });
    expect(resolveChartLocale(api, undefined).chartStacked).toBe('Gestapelt');
    api.updateOptions({ localeText: { localeCode: 'fr-CA' } });
    expect(resolveChartLocale(api, undefined).chartStacked).toBe('Empilé');
    api.destroy();
  });

  it('is English for texts without a known code, with overrides on top', () => {
    const { api } = setupGrid({ localeText: { columns: 'Kolommen', localeCode: 'fy' } });
    expect(resolveChartLocale(api, undefined).chartStacked).toBe('Stacked');
    expect(resolveChartLocale(api, { chartStacked: 'Steapele' }).chartStacked).toBe('Steapele');
    expect(resolveChartLocale(undefined, undefined).chartClose).toBe('Close chart panel');
    api.destroy();
  });
});

describe('server-side rows', () => {
  it('labels the panel "Loaded Rows" when the grid holds only part of the rows', async () => {
    const all = Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      region: `R${i % 4}`,
      revenue: 10 + i,
      profit: i,
    }));
    const { el, api } = setupGrid({
      rowData: [],
      rowModelType: 'serverSide',
      pagination: true,
      paginationPageSize: 10,
      serverSideDatasource: {
        getRows: async ({ startRow, endRow }) => ({
          rows: all.slice(startRow, endRow),
          totalRows: all.length,
        }),
      },
      plugins: [gridCharts({ open: true })],
    });
    await new Promise((r) => setTimeout(r, 0));
    await settleFrames();
    expect(api.getFilteredRows()).toHaveLength(10);
    expect(el.querySelector('.st-chart-panel-scope')!.textContent).toBe('Loaded Rows');
    expect(el.querySelectorAll('.st-chart-bars rect').length).toBeGreaterThan(0);
    api.destroy();
  });

  it('labels the rows of a cursor datasource "Loaded Rows" until the last page is in', async () => {
    const all = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      region: `R${i % 3}`,
      revenue: 10 + i,
      profit: i,
    }));
    const cursorGrid = (pageSize: number) =>
      setupGrid({
        rowData: [],
        rowModelType: 'serverSide',
        paginationPageSize: pageSize,
        serverSideDatasource: {
          getRowsAfter: async ({
            cursor,
            pageSize: size,
          }: {
            cursor: string | null;
            pageSize: number;
          }) => {
            // jsdom has no viewport height, so the grid asks for the next page at once: the
            // server keeps it back, as one that has not answered yet
            if (cursor) return new Promise<never>(() => {});
            const start = 0;
            const end = start + size;
            return {
              rows: all.slice(start, end),
              nextCursor: end < all.length ? String(end) : null,
            };
          },
        },
        plugins: [gridCharts({ open: true })],
      });
    const partial = cursorGrid(10);
    const complete = cursorGrid(50);
    await new Promise((r) => setTimeout(r, 0));
    await settleFrames();
    expect(partial.api.getFilteredRows()).toHaveLength(10);
    expect(partial.el.querySelector('.st-chart-panel-scope')!.textContent).toBe('Loaded Rows');
    expect(complete.api.getFilteredRows()).toHaveLength(30);
    expect(complete.el.querySelector('.st-chart-panel-scope')!.textContent).toBe('Filtered Rows');
    partial.api.destroy();
    complete.api.destroy();
  });

  it('keeps "Filtered Rows" for a client-side grid with row groups', () => {
    const { el, api } = setupGrid({
      columnDefs: [
        { field: 'region', rowGroup: true },
        { field: 'revenue', dataType: 'number' },
        { field: 'profit', dataType: 'number' },
      ],
      plugins: [gridCharts({ open: true })],
    });
    expect(api.getDisplayedRows().some((n) => n.isGroupRow)).toBe(true);
    expect(el.querySelector('.st-chart-panel-scope')!.textContent).toBe('Filtered Rows');
    api.destroy();
  });

  it('keeps "Filtered Rows" for a client-side grid with pages', () => {
    const { el, api } = setupGrid({
      pagination: true,
      paginationPageSize: 2,
      plugins: [gridCharts({ open: true })],
    });
    expect(el.querySelector('.st-chart-panel-scope')!.textContent).toBe('Filtered Rows');
    api.destroy();
  });
});

describe('gridCharts({ contextMenu: false })', () => {
  it('adds nothing to the context menu, and leaves the browser menu alone', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ contextMenu: false })] });
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="region"]',
    )!;
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    cell.dispatchEvent(event);
    expect(el.querySelector('.st-context-menu .st-menu-item')).toBeNull();
    expect(event.defaultPrevented).toBe(false);
    api.destroy();
  });
});
