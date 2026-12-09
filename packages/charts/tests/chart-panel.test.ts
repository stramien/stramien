import { createGrid, type GridApi, type GridOptions } from '@stramien/core';
import { nl } from '@stramien/core/locales';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/chart.js';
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

const panelOf = (el: HTMLElement) => el.querySelector<HTMLElement>('.st-chart-panel')!;
const typeLabels = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>('.st-chart-type-group .st-chart-panel-btn')].map(
    (b) => b.textContent,
  );
const panelButton = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('.st-chart-panel-btn')].find(
    (b) => b.textContent === label,
  )!;
const openFromMenu = (el: HTMLElement) => {
  const cell = el.querySelector<HTMLElement>(
    '.st-body-viewport .st-cell[data-st-col-id="region"]',
  )!;
  cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')]
    .find((b) => b.textContent === 'Chart selection')!
    .click();
};

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts.length = 0;
  vi.restoreAllMocks();
});

describe('panel controls', () => {
  it('keeps the Stacked button in place, disabled, for types that cannot stack', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    const stacked = panelButton(el, 'Stacked');
    expect(stacked.hidden).toBe(false);
    expect(stacked.disabled).toBe(false);
    panelButton(el, 'Pie').click();
    expect(stacked.hidden).toBe(false);
    expect(stacked.disabled).toBe(true);
    panelButton(el, 'Area').click();
    expect(stacked.disabled).toBe(false);
    api.destroy();
  });

  it('keeps handle.setType() to the allowed types', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts({ open: true, allowedTypes: ['column', 'line'] })],
    });
    attachGridCharts(api).setType('pie');
    expect(el.querySelector('.st-chart-slices')).toBeNull();
    expect(panelButton(el, 'Column').getAttribute('aria-pressed')).toBe('true');
    attachGridCharts(api).setType('line');
    expect(panelButton(el, 'Line').getAttribute('aria-pressed')).toBe('true');
    api.destroy();
  });

  it('follows allowedTypes when it changes', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts({ open: true, allowedTypes: ['column', 'line', 'pie'] })],
    });
    expect(typeLabels(el)).toEqual(['Column', 'Line', 'Pie']);
    panelButton(el, 'Line').click();

    api.updateOptions({ plugins: [gridCharts({ open: true, allowedTypes: ['bar', 'line'] })] });
    expect(typeLabels(el)).toEqual(['Bar', 'Line']);
    expect(panelButton(el, 'Line').getAttribute('aria-pressed')).toBe('true');

    // The type on screen is no longer allowed: the first allowed one takes over
    api.updateOptions({ plugins: [gridCharts({ open: true, allowedTypes: ['pie', 'donut'] })] });
    expect(typeLabels(el)).toEqual(['Pie', 'Donut']);
    expect(panelButton(el, 'Pie').getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelectorAll('.st-chart-slices .st-chart-datum').length).toBeGreaterThan(0);

    api.updateOptions({ plugins: [gridCharts({ open: true })] });
    expect(typeLabels(el)).toHaveLength(7);
    api.destroy();
  });

  it('drops a declared option that is no longer passed', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts({ open: true, clickAction: 'select', contextMenuLabel: 'Plot' })],
    });
    expect(el.querySelector('.st-chart-datum-clickable')).not.toBeNull();
    api.updateOptions({ plugins: [gridCharts({ open: true })] });
    expect(el.querySelector('.st-chart-datum')).not.toBeNull();
    expect(el.querySelector('.st-chart-datum-clickable')).toBeNull();
    api.destroy();
  });

  it('keeps what handle.update() set when the declared options come in again', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    const handle = attachGridCharts(api);
    handle.update({ clickAction: 'select' });
    expect(el.querySelector('.st-chart-datum-clickable')).not.toBeNull();
    api.updateOptions({ plugins: [gridCharts({ open: true })] });
    expect(el.querySelector('.st-chart-datum-clickable')).not.toBeNull();
    handle.destroy();
    api.destroy();
  });

  it('does not draw again when a render passes the same declared options', () => {
    const declared = () =>
      gridCharts({ open: true, chartOptions: { values: [{ field: 'revenue' }], title: 'Sales' } });
    const { el, api } = setupGrid({ plugins: [declared()] });
    const svg = el.querySelector('.st-chart-panel svg')!;
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    marker.setAttribute('class', 'probe');
    svg.appendChild(marker);
    api.updateOptions({ plugins: [declared()] });
    // The same svg, not drawn again
    expect(el.querySelector('.st-chart-panel svg .probe')).not.toBeNull();
    // A change is drawn
    api.updateOptions({
      plugins: [
        gridCharts({ open: true, chartOptions: { values: [{ field: 'profit' }], title: 'Sales' } }),
      ],
    });
    expect(el.querySelector('.st-chart-panel svg .probe')).toBeNull();
    expect(
      el.querySelector('.st-chart-panel .st-chart-bars rect')!.getAttribute('aria-label'),
    ).toContain('Profit');
    api.destroy();
  });

  it('translates every label of the panel when the grid texts change', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    const panel = panelOf(el);
    const labels = () => ({
      panel: panel.getAttribute('aria-label'),
      close: panel.querySelector('.st-chart-panel-close')!.getAttribute('aria-label'),
      splitter: panel.querySelector('.st-chart-splitter')!.getAttribute('aria-label'),
      svg: panelButton(el, 'SVG').getAttribute('aria-label'),
      png: panelButton(el, 'PNG').title,
      scope: panel.querySelector('.st-chart-panel-scope')!.textContent,
    });
    expect(labels().close).toBe('Close chart panel');
    api.updateOptions({ localeText: nl });
    expect(labels()).toEqual({
      panel: 'Grafiek',
      close: 'Grafiek sluiten',
      splitter: 'Formaat grafiekpaneel wijzigen',
      svg: 'Download SVG',
      png: 'Download PNG',
      scope: 'Gefilterde rijen',
    });
    expect(panelButton(el, 'Gestapeld')).toBeDefined();
    api.destroy();
  });
});

describe('opening and closing the panel', () => {
  it('scrolls the panel into view when the user opens it, not when it opens by itself', () => {
    const scrolled: Element[] = [];
    const proto = HTMLElement.prototype as { scrollIntoView?: unknown };
    const had = 'scrollIntoView' in proto;
    proto.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      const auto = setupGrid({ plugins: [gridCharts({ open: true })] });
      expect(scrolled).toHaveLength(0);
      auto.api.destroy();

      const { el, api } = setupGrid({ plugins: [gridCharts({ toolbarButton: true })] });
      openFromMenu(el);
      expect(scrolled).toEqual([panelOf(el)]);
      api.destroy();
    } finally {
      if (!had) delete proto.scrollIntoView;
    }
  });

  it('opens without scrollIntoView where there is none', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts()] });
    expect(() => openFromMenu(el)).not.toThrow();
    expect(panelOf(el).hidden).toBe(false);
    api.destroy();
  });

  it('gives focus back to the toolbar button when Escape closes the panel', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ toolbarButton: true })] });
    const toggle = el.querySelector<HTMLButtonElement>('[data-st-plugin-item]')!;
    toggle.focus();
    toggle.click();
    const typeBtn = panelButton(el, 'Line');
    typeBtn.focus();
    typeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panelOf(el).hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    api.destroy();
  });

  it('gives focus back to the cell the panel was opened from', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts()] });
    const cell = () =>
      el.querySelector<HTMLElement>(
        '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="revenue"]',
      )!;
    cell().focus();
    cell().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')]
      .find((b) => b.textContent === 'Chart selection')!
      .click();
    const typeBtn = panelButton(el, 'Line');
    typeBtn.focus();
    typeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panelOf(el).hidden).toBe(true);
    expect(document.activeElement).toBe(cell());
    api.destroy();
  });

  it('does not change the page of the grid to give focus back', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      region: `R${i % 3}`,
      revenue: 10 + i,
      profit: i,
    }));
    const { el, api } = setupGrid({
      rowData: many,
      pagination: true,
      paginationPageSize: 10,
      plugins: [gridCharts()],
    });
    const cell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="revenue"]',
    )!;
    cell.focus();
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')]
      .find((b) => b.textContent === 'Chart selection')!
      .click();
    api.goToPage(1);
    const typeBtn = panelButton(el, 'Line');
    typeBtn.focus();
    typeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(api.getPaginationState().currentPage).toBe(1);
    expect(el.querySelector('.st-body-viewport')!.contains(document.activeElement)).toBe(true);
    api.destroy();
  });

  it('tells the app the panel closed, and gives focus to the grid, when the plugin goes', () => {
    const onOpenChange = vi.fn();
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true, onOpenChange })] });
    onOpenChange.mockClear();
    panelButton(el, 'Line').focus();
    api.updateOptions({ plugins: [] });
    expect(el.querySelector('.st-chart-panel')).toBeNull();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(el.querySelector('.st-body-viewport')!.contains(document.activeElement)).toBe(true);
    api.destroy();
  });

  it('gives focus to the grid when the row the panel was opened from is gone', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts()] });
    const cell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="2"] .st-cell[data-st-col-id="revenue"]',
    )!;
    cell.focus();
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')]
      .find((b) => b.textContent === 'Chart selection')!
      .click();
    api.applyTransaction({ remove: [{ id: 2, region: 'Americas', revenue: 300, profit: 90 }] });
    const typeBtn = panelButton(el, 'Line');
    typeBtn.focus();
    typeBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).not.toBe(document.body);
    expect(el.querySelector('.st-body-viewport')!.contains(document.activeElement)).toBe(true);
    api.destroy();
  });

  it('leaves focus alone when the panel closes while the user is elsewhere', () => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ open: true })] });
    const handle = attachGridCharts(api);
    const outside = document.createElement('button');
    el.appendChild(outside);
    outside.focus();
    handle.close();
    expect(document.activeElement).toBe(outside);
    handle.destroy();
    api.destroy();
  });
});

describe('the panel as a drawer', () => {
  // Opens the bottom panel in a grid whose root reports the given height
  const openInShortGrid = (options: Partial<GridOptions<Row>> = {}) => {
    const { el, api } = setupGrid({ plugins: [gridCharts({ toolbarButton: true })], ...options });
    const root = el.querySelector<HTMLElement>('.st-grid')!;
    Object.defineProperty(root, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(root, 'clientWidth', { value: 1000, configurable: true });
    el.querySelector<HTMLButtonElement>('[data-st-plugin-item]')!.click();
    return { panel: panelOf(el), api };
  };

  it('becomes a drawer at the bottom of a short grid', () => {
    const { panel, api } = openInShortGrid();
    expect(panel.classList.contains('st-chart-panel-drawer')).toBe(true);
    api.destroy();
  });

  it('stays docked at the bottom of a grid whose height follows its rows', () => {
    // Its height grows with the panel, so there is no lack of room to make up for
    const { panel, api } = openInShortGrid({ heightMode: 'content' });
    expect(panel.classList.contains('st-chart-panel-drawer')).toBe(false);
    expect(panel.style.height).toBe('260px');
    api.destroy();
  });
});

describe('clicking a date', () => {
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y!, m! - 1, d!, 14, 30);
  };

  it('filters the grid to the rows of that day, and a second click clears it', () => {
    const el = mountHost();
    const rows = [
      { id: 1, when: day('2026-05-01'), total: 5 },
      { id: 2, when: day('2026-05-01'), total: 7 },
      { id: 3, when: day('2026-03-01'), total: 3 },
      { id: 4, when: day('2026-01-01'), total: 1 },
    ];
    const api = createGrid<(typeof rows)[number]>(el, {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'when', dataType: 'date', filter: 'date' },
        { field: 'total', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'when',
      values: ['total'],
    });
    const bars = () => [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')];
    expect(bars()).toHaveLength(3);
    // In time order: January, March, May (two rows)
    bars()[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toEqual({
      filterType: 'date',
      operator: 'inRange',
      value: '2026-05-01',
      valueTo: '2026-05-01',
    });
    expect(api.getFilteredRowCount()).toBe(2);

    chart.refresh();
    expect(bars()).toHaveLength(3);
    const active = host.querySelector<SVGElement>('.st-chart-bars rect.is-active')!;
    expect(active).toBe(bars()[2]);
    active.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toBeUndefined();
    expect(api.getFilteredRowCount()).toBe(4);
    chart.destroy();
    api.destroy();
  });

  it('keeps rows the external filter leaves out out of the cross-filtered chart', () => {
    const rows = [
      { id: 1, when: day('2026-05-01'), total: 5 },
      { id: 2, when: day('2026-03-01'), total: 3 },
      { id: 3, when: day('2026-01-01'), total: 1 },
    ];
    const api = createGrid<(typeof rows)[number]>(mountHost(), {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'when', dataType: 'date', filter: 'date' },
        { field: 'total', dataType: 'number' },
      ],
      isExternalFilterPresent: () => true,
      doesExternalFilterPass: (node) => node.data.total !== 3,
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'when',
      values: ['total'],
    });
    const bars = () => [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')];
    expect(bars()).toHaveLength(2);
    bars()[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilteredRowCount()).toBe(1);
    chart.refresh();
    // January and May only: March stays out while the chart shows every category
    expect(bars()).toHaveLength(2);
    chart.destroy();
    api.destroy();
  });

  const monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dateGrid = (label: (d: Date) => string) => {
    const rows = [
      { id: 1, when: day('2026-03-02'), total: 5 }, // Monday
      { id: 2, when: day('2026-03-31'), total: 7 }, // Tuesday
      { id: 3, when: day('2026-04-06'), total: 3 }, // Monday
      { id: 4, when: day('2026-04-14'), total: 1 }, // Tuesday
      { id: 5, when: day('2026-05-05'), total: 2 }, // Tuesday
    ];
    const api = createGrid<(typeof rows)[number]>(mountHost(), {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        {
          field: 'when',
          dataType: 'date',
          filter: 'date',
          valueFormatter: ({ value }) => label(value as Date),
        },
        { field: 'total', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'when',
      values: ['total'],
    });
    const bar = (category: string) =>
      [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')].find((r) =>
        r.getAttribute('aria-label')?.startsWith(`${category},`),
      )!;
    return { api, chart, bar };
  };

  it('filters a month to its first and last day', () => {
    const { api, chart, bar } = dateGrid((d) => monthName[d.getMonth()]!);
    bar('Mar').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toEqual({
      filterType: 'date',
      operator: 'inRange',
      value: '2026-03-02',
      valueTo: '2026-03-31',
    });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1', '2']);
    chart.refresh();
    expect(bar('Mar').classList.contains('is-active')).toBe(true);
    expect(bar('Apr').classList.contains('is-dimmed')).toBe(true);
    bar('Mar').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toBeUndefined();
    chart.destroy();
    api.destroy();
  });

  it('filters a month to its days also with a blank date, and the blank bar to the blanks', () => {
    const rows = [
      { id: 1, when: day('2026-03-02') as Date | null, total: 5 },
      { id: 2, when: day('2026-03-31'), total: 7 },
      { id: 3, when: day('2026-04-06'), total: 3 },
      { id: 4, when: null, total: 4 },
    ];
    const api = createGrid<(typeof rows)[number]>(mountHost(), {
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        {
          field: 'when',
          dataType: 'date',
          filter: 'date',
          valueFormatter: ({ value }) => (value ? monthName[(value as Date).getMonth()]! : ''),
        },
        { field: 'total', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'when',
      values: ['total'],
    });
    const bar = (category: string) =>
      [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')].find((r) =>
        r.getAttribute('aria-label')?.startsWith(`${category},`),
      )!;
    bar('Mar').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toEqual({
      filterType: 'date',
      operator: 'inRange',
      value: '2026-03-02',
      valueTo: '2026-03-31',
    });
    api.setFilterModel({});
    chart.refresh();
    bar('—').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toEqual({ filterType: 'date', operator: 'blank' });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['4']);
    chart.destroy();
    api.destroy();
  });

  it('filters labels that share days, such as weekdays, by the label', () => {
    const { api, chart, bar } = dateGrid((d) => weekday[d.getDay()]!);
    bar('Mon').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().when).toEqual({ filterType: 'set', values: ['Mon'] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1', '3']);
    chart.destroy();
    api.destroy();
  });
});

describe('clicking a category', () => {
  type Sale = { id: number; region: string | null; revenue: number };
  const sales = (): Sale[] => [
    { id: 1, region: 'EMEA', revenue: 400 },
    { id: 2, region: '', revenue: 300 },
    { id: 3, region: null, revenue: 200 },
    { id: 4, region: 'APAC', revenue: 100 },
  ];

  function setup(filter: 'set' | 'text') {
    const api = createGrid<Sale>(mountHost(), {
      rowData: sales(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'region', filter },
        { field: 'revenue', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'region',
      values: ['revenue'],
    });
    const click = (selector: string, label: string) =>
      [...host.querySelectorAll<SVGElement>(selector)]
        .find((r) => /^(.*?)[,:] /.exec(r.getAttribute('aria-label') ?? '')?.[1] === label)!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return { api, chart, click };
  }

  it('cross-filters the column it plots when it picks the category itself', () => {
    // Revenue is the series, so the chart plots by id, the other shown column
    const api = createGrid<Sale>(mountHost(), {
      rowData: sales(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'revenue', dataType: 'number' },
        { field: 'id', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, { api, clickAction: 'filter', values: ['revenue'] });
    const bar = (label: string) =>
      [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')].find((r) =>
        r.getAttribute('aria-label')?.startsWith(`${label},`),
      )!;
    bar('1').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().id).toEqual({ filterType: 'set', values: ['1'] });
    // The other bars stay, dimmed, and a second click clears the filter
    chart.refresh();
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(4);
    expect(host.querySelectorAll('.st-chart-bars rect.is-dimmed')).toHaveLength(3);
    bar('1').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().id).toBeUndefined();
    chart.destroy();
    api.destroy();
  });

  it('filters the bar of empty cells to the blanks of a set filter', () => {
    const { api, chart, click } = setup('set');
    click('.st-chart-bars rect', '—');
    expect(api.getFilterModel().region).toEqual({ filterType: 'set', values: ['(Blank)'] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['2', '3']);
    chart.destroy();
    api.destroy();
  });

  it('filters by the text as the grid formats it, also with spaces around it', () => {
    const api = createGrid<Sale>(mountHost(), {
      rowData: sales(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'region', filter: 'set', valueFormatter: ({ value }) => ` ${value ?? ''} ` },
        { field: 'revenue', dataType: 'number' },
      ],
    });
    const host = mountHost();
    const chart = createChart(host, {
      api,
      clickAction: 'filter',
      category: 'region',
      values: ['revenue'],
    });
    [...host.querySelectorAll<SVGElement>('.st-chart-bars rect')]
      .find((r) => r.getAttribute('aria-label')?.startsWith('EMEA,'))!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().region).toEqual({ filterType: 'set', values: [' EMEA '] });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['1']);
    chart.destroy();
    api.destroy();
  });

  it('filters the bar of empty cells to the blanks of a text filter', () => {
    const { api, chart, click } = setup('text');
    click('.st-chart-bars rect', '—');
    expect(api.getFilterModel().region).toEqual({ filterType: 'text', operator: 'blank' });
    expect(api.getFilteredRows().map((n) => n.id)).toEqual(['2', '3']);
    api.setFilterModel({});
    chart.refresh();
    click('.st-chart-bars rect', 'APAC');
    expect(api.getFilterModel().region).toEqual({
      filterType: 'text',
      operator: 'equals',
      value: 'APAC',
    });
    chart.destroy();
    api.destroy();
  });
});

describe('exported image', () => {
  it('carries the title, the subtitle and the legend of the chart', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: threeRows(),
      type: 'column',
      category: 'region',
      values: ['revenue', 'profit'],
      title: 'Sales by region',
      subtitle: 'FY 2026',
    });
    const markup = chart.exportSvg();
    const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const texts = [...doc.querySelectorAll('text')].map((t) => t.textContent);
    expect(texts).toContain('Sales by region');
    expect(texts).toContain('FY 2026');
    expect(texts).toContain('Revenue');
    expect(texts).toContain('Profit');
    // Taller than the plot alone, and the plot is all there
    const root = doc.documentElement;
    const plotHeight = Number(host.querySelector('svg')!.getAttribute('height'));
    expect(Number(root.getAttribute('height'))).toBeGreaterThan(plotHeight);
    expect(doc.querySelectorAll('.st-chart-bars rect')).toHaveLength(6);
    expect(markup.match(/xmlns="/g)).toHaveLength(1);
    chart.destroy();
  });

  it('leaves out a series the legend has hidden, and has no extras without title or legend', () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: threeRows(),
      type: 'column',
      category: 'region',
      values: ['revenue', 'profit'],
    });
    host.querySelectorAll<HTMLButtonElement>('.st-chart-legend-item')[1]!.click();
    const hidden = new DOMParser().parseFromString(chart.exportSvg(), 'image/svg+xml');
    const texts = [...hidden.querySelectorAll('text')].map((t) => t.textContent);
    expect(texts).toContain('Revenue');
    expect(texts).not.toContain('Profit');

    chart.update({ values: ['revenue'], legend: false });
    const plain = new DOMParser().parseFromString(chart.exportSvg(), 'image/svg+xml');
    expect(plain.documentElement.getAttribute('height')).toBe(
      host.querySelector('svg')!.getAttribute('height'),
    );
    chart.destroy();
  });

  it('draws the PNG at the size of the exported image', async () => {
    const host = mountHost();
    const chart = createChart(host, {
      data: threeRows(),
      category: 'region',
      values: ['revenue', 'profit'],
      title: 'Sales by region',
    });
    const sizes: Array<{ width: number; height: number }> = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      sizes.push({ width: this.width, height: this.height });
      return null;
    });
    await chart.exportPng('x.png');
    const exported = new DOMParser().parseFromString(chart.exportSvg(), 'image/svg+xml');
    const height = Number(exported.documentElement.getAttribute('height'));
    const width = Number(exported.documentElement.getAttribute('width'));
    const ratio = sizes.at(-1)!.height / sizes.at(-1)!.width;
    expect(ratio).toBeCloseTo(height / width, 2);
    chart.destroy();
  });
});

describe('column pickers', () => {
  interface Wide extends Row {
    country: string;
    units: number;
  }
  const wideRows = (): Wide[] => [
    { id: 1, region: 'EMEA', country: 'NL', revenue: 400, profit: 120, units: 310 },
    { id: 2, region: 'EMEA', country: 'DE', revenue: 300, profit: 90, units: 280 },
    { id: 3, region: 'APAC', country: 'JP', revenue: 200, profit: 60, units: 150 },
  ];
  function setupWide(options: Partial<GridOptions<Wide>> = {}) {
    const el = mountHost();
    const api = createGrid<Wide>(el, {
      rowData: wideRows(),
      getRowId: ({ data }) => String(data.id),
      cellSelection: true,
      columnDefs: [
        { field: 'region' },
        { field: 'country' },
        { field: 'revenue', dataType: 'number' },
        { field: 'profit', dataType: 'number' },
        { field: 'units', dataType: 'number' },
      ],
      plugins: [gridCharts({ open: true })],
      ...options,
    });
    return { el, api };
  }
  const select = (el: HTMLElement) =>
    el.querySelector<HTMLSelectElement>('.st-chart-panel-select')!;
  const valuesBtn = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('.st-chart-values-btn')!;
  const boxes = (el: HTMLElement) => [
    ...el.querySelectorAll<HTMLInputElement>('.st-chart-values-list input[type="checkbox"]'),
  ];
  const checked = (el: HTMLElement) =>
    boxes(el)
      .filter((b) => b.checked)
      .map((b) => b.value);
  const barCount = (el: HTMLElement) => el.querySelectorAll('.st-chart-bars rect').length;
  const pick = (box: HTMLInputElement) => box.click();

  it('closes the Values list with the panel', () => {
    const { el, api } = setupWide();
    valuesBtn(el).click();
    expect(el.querySelector<HTMLElement>('.st-chart-values-list')!.hidden).toBe(false);
    const handle = attachGridCharts(api);
    handle.close();
    handle.open();
    expect(el.querySelector<HTMLElement>('.st-chart-values-list')!.hidden).toBe(true);
    expect(valuesBtn(el).getAttribute('aria-expanded')).toBe('false');
    api.destroy();
  });

  it('lists the columns and shows what the chart plots', () => {
    const { el, api } = setupWide();
    expect(select(el).getAttribute('aria-label')).toBe('Category');
    expect([...select(el).options].map((o) => [o.value, o.textContent])).toEqual([
      ['region', 'Region'],
      ['country', 'Country'],
      ['revenue', 'Revenue'],
      ['profit', 'Profit'],
      ['units', 'Units'],
    ]);
    expect(select(el).value).toBe('region');
    expect(valuesBtn(el).textContent).toBe('Values');
    expect(boxes(el).map((b) => b.value)).toEqual(['revenue', 'profit', 'units']);
    expect(checked(el)).toEqual(['revenue', 'profit', 'units']);
    api.destroy();
  });

  it('plots by the category the user picks', () => {
    const { el, api } = setupWide();
    expect(barCount(el)).toBe(2 * 3); // EMEA, APAC
    select(el).value = 'country';
    select(el).dispatchEvent(new Event('change', { bubbles: true }));
    expect(barCount(el)).toBe(3 * 3);
    expect(select(el).value).toBe('country');
    // The pick stays when the data changes
    api.applyTransaction({
      add: [{ id: 4, region: 'APAC', country: 'AU', revenue: 1, profit: 1, units: 1 }],
    });
    attachGridCharts(api).update({});
    expect(barCount(el)).toBe(4 * 3);
    api.destroy();
  });

  it('plots the values the user picks, and keeps one', () => {
    const { el, api } = setupWide();
    valuesBtn(el).click();
    expect(valuesBtn(el).getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector<HTMLElement>('.st-chart-values-list')!.hidden).toBe(false);

    pick(boxes(el)[2]!);
    expect(checked(el)).toEqual(['revenue', 'profit']);
    expect(barCount(el)).toBe(2 * 2);
    pick(boxes(el)[0]!);
    expect(checked(el)).toEqual(['profit']);
    expect(barCount(el)).toBe(2);
    // The last one cannot go
    expect(boxes(el)[1]!.disabled).toBe(true);
    pick(boxes(el)[2]!);
    expect(checked(el)).toEqual(['profit', 'units']);
    expect(boxes(el)[1]!.disabled).toBe(false);
    api.destroy();
  });

  it('keeps focus on the box that was ticked', () => {
    const { el, api } = setupWide();
    valuesBtn(el).click();
    const box = boxes(el)[2]!;
    box.focus();
    pick(box);
    expect(document.activeElement).toBe(box);
    expect(boxes(el)[2]).toBe(box);
    api.destroy();
  });

  it('offers one value for a pie and two for a scatter chart', () => {
    const { el, api } = setupWide();
    panelButton(el, 'Pie').click();
    expect(checked(el)).toEqual(['revenue']);
    pick(boxes(el)[1]!);
    expect(checked(el)).toEqual(['profit']);

    panelButton(el, 'Scatter').click();
    expect(checked(el)).toHaveLength(2);
    pick(boxes(el).find((b) => !b.checked)!);
    expect(checked(el)).toHaveLength(2);
    expect(el.querySelectorAll('.st-chart-datum').length).toBe(3);
    api.destroy();
  });

  it('closes the list on Escape and on a click elsewhere, before the panel', () => {
    const { el, api } = setupWide();
    const list = el.querySelector<HTMLElement>('.st-chart-values-list')!;
    valuesBtn(el).click();
    boxes(el)[0]!.focus();
    boxes(el)[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(list.hidden).toBe(true);
    expect(panelOf(el).hidden).toBe(false);
    expect(document.activeElement).toBe(valuesBtn(el));

    valuesBtn(el).click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(list.hidden).toBe(true);
    expect(valuesBtn(el).getAttribute('aria-expanded')).toBe('false');
    api.destroy();
  });

  it('is off while the chart plots a cell range, which is the pick', () => {
    const { el, api } = setupWide({ plugins: [gridCharts()] });
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 2,
      startColId: 'region',
      endColId: 'revenue',
    });
    openFromMenu(el);
    expect(panelOf(el).querySelector('.st-chart-panel-scope')!.textContent).toBe('Selected cells');
    expect(select(el).disabled).toBe(true);
    expect(valuesBtn(el).disabled).toBe(true);
    expect(select(el).value).toBe('region');
    expect(checked(el)).toEqual(['revenue']);

    // Without the range the pickers work again, on the rows the panel falls back to
    api.setCellRange(null);
    expect(select(el).disabled).toBe(false);
    expect(valuesBtn(el).disabled).toBe(false);
    expect(checked(el)).toEqual(['revenue', 'profit', 'units']);
    api.destroy();
  });

  it('takes a numeric column as the category, and leaves it out of the values', () => {
    const { el, api } = setupWide();
    select(el).value = 'units';
    select(el).dispatchEvent(new Event('change', { bubbles: true }));
    expect(select(el).value).toBe('units');
    // Every series on screen has a box, and the category is not one of them
    expect(boxes(el).map((b) => b.value)).toEqual(['revenue', 'profit']);
    expect(checked(el)).toEqual(['revenue', 'profit']);
    expect(barCount(el)).toBe(3 * 2);
    valuesBtn(el).click();
    pick(boxes(el)[0]!);
    expect(checked(el)).toEqual(['profit']);
    expect(boxes(el)[1]!.disabled).toBe(true);
    api.destroy();
  });

  it('plots the cells of a range, whatever columns are configured', () => {
    const { el, api } = setupWide({
      plugins: [gridCharts({ chartOptions: { category: 'country', values: ['units'] } })],
    });
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 2,
      startColId: 'region',
      endColId: 'revenue',
    });
    openFromMenu(el);
    expect(select(el).value).toBe('region');
    expect(checked(el)).toEqual(['revenue']);
    api.setCellRange(null);
    expect(select(el).value).toBe('country');
    expect(checked(el)).toEqual(['units']);
    api.destroy();
  });

  it('starts from chartOptions.category and values, and can be left out', () => {
    const { el, api } = setupWide({
      plugins: [
        gridCharts({ open: true, chartOptions: { category: 'country', values: ['units'] } }),
      ],
    });
    expect(select(el).value).toBe('country');
    expect(checked(el)).toEqual(['units']);
    expect(barCount(el)).toBe(3);

    api.updateOptions({ plugins: [gridCharts({ open: true, columnPicker: false })] });
    expect(el.querySelector<HTMLElement>('.st-chart-panel-fields')!.hidden).toBe(true);
    api.destroy();
  });

  it('follows the columns of the grid', () => {
    const { el, api } = setupWide();
    valuesBtn(el).click();
    pick(boxes(el)[0]!); // profit, units
    api.setColumnVisible('units', false);
    attachGridCharts(api).update({});
    expect(boxes(el).map((b) => b.value)).toEqual(['revenue', 'profit']);
    expect(checked(el)).toEqual(['profit']);
    expect([...select(el).options].map((o) => o.value)).not.toContain('units');
    api.destroy();
  });

  const aggSelect = (el: HTMLElement) =>
    el.querySelector<HTMLSelectElement>('.st-chart-agg-select')!;
  const barLabels = (el: HTMLElement) =>
    [...el.querySelectorAll('.st-chart-bars rect')].map((r) => r.getAttribute('aria-label'));
  const choose = (sel: HTMLSelectElement, value: string) => {
    sel.value = value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('combines the rows of a category as the user picks, for all values', () => {
    const { el, api } = setupWide();
    const agg = aggSelect(el);
    expect(agg.getAttribute('aria-label')).toBe('Combine rows');
    expect([...agg.options].map((o) => [o.value, o.textContent])).toEqual([
      ['sum', 'Sum'],
      ['avg', 'Average'],
      ['min', 'Minimum'],
      ['max', 'Maximum'],
      ['count', 'Count'],
    ]);
    expect(agg.value).toBe('sum');
    expect(agg.disabled).toBe(false);
    expect(barLabels(el)).toContain('EMEA, Revenue: 700');

    choose(agg, 'avg');
    expect(barLabels(el)).toContain('EMEA, Revenue: 350');
    expect(barLabels(el)).toContain('EMEA, Units: 295');
    expect(aggSelect(el).value).toBe('avg');
    api.destroy();
  });

  it("starts from the columns' aggFunc, and says when they differ", () => {
    const { el, api } = setupWide({
      columnDefs: [
        { field: 'region' },
        { field: 'country' },
        { field: 'revenue', dataType: 'number', aggFunc: 'sum' },
        { field: 'profit', dataType: 'number', aggFunc: 'avg' },
      ],
      // Left to itself the chart plots the summed column only: an average is named
      plugins: [gridCharts({ open: true, chartOptions: { values: ['revenue', 'profit'] } })],
    });
    const agg = aggSelect(el);
    expect(agg.value).toBe('');
    expect(agg.selectedOptions[0]!.textContent).toBe('Per column');
    expect(agg.selectedOptions[0]!.disabled).toBe(true);
    expect(barLabels(el)).toEqual(
      expect.arrayContaining(['EMEA, Revenue: 700', 'EMEA, Profit: 105']),
    );

    // A pick overrides both, and also a value described with its own aggregation
    attachGridCharts(api).update({
      chartOptions: { values: [{ field: 'revenue', aggFunc: 'min' }, 'profit'] },
    });
    expect(barLabels(el)).toContain('EMEA, Revenue: 300');
    choose(agg, 'max');
    expect(barLabels(el)).toEqual(
      expect.arrayContaining(['EMEA, Revenue: 400', 'EMEA, Profit: 120']),
    );
    api.destroy();
  });

  it('stays on after the user picked, so that a pick can be undone', () => {
    const { el, api } = setupWide();
    choose(aggSelect(el), 'count');
    expect(barLabels(el)).toContain('EMEA, Revenue: 2');
    // Each country is one row: nothing to combine, but Count still makes every bar 1
    select(el).value = 'country';
    select(el).dispatchEvent(new Event('change', { bubbles: true }));
    expect(barLabels(el)).toContain('NL, Revenue: 1');
    expect(aggSelect(el).disabled).toBe(false);
    choose(aggSelect(el), 'sum');
    expect(barLabels(el)).toContain('NL, Revenue: 400');
    // Not for a scatter chart, which combines nothing
    attachGridCharts(api).setType('scatter');
    expect(aggSelect(el).disabled).toBe(true);
    api.destroy();
  });

  it('is off when each category is one row, or for a scatter chart', () => {
    const { el, api } = setupWide();
    select(el).value = 'country';
    select(el).dispatchEvent(new Event('change', { bubbles: true }));
    expect(aggSelect(el).disabled).toBe(true);
    select(el).value = 'region';
    select(el).dispatchEvent(new Event('change', { bubbles: true }));
    expect(aggSelect(el).disabled).toBe(false);
    attachGridCharts(api).setType('scatter');
    expect(aggSelect(el).disabled).toBe(true);
    api.destroy();
  });
});
