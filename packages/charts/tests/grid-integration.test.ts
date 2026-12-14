import { createGrid, type GridApi, type GridOptions } from '@stramien/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { attachGridCharts, gridCharts } from '../src/plugin/grid-charts-plugin.js';

interface Row {
  id: number;
  region: string;
  revenue: number;
  profit: number;
}

const initialRows = (): Row[] => [
  { id: 1, region: 'EMEA', revenue: 400, profit: 120 },
  { id: 2, region: 'Americas', revenue: 300, profit: 90 },
  { id: 3, region: 'APAC', revenue: 200, profit: 60 },
];

const hosts: HTMLElement[] = [];

function setupGrid(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: initialRows(),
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

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts.length = 0;
});

describe('gridCharts plugin & GridApi integration', () => {
  it('contributes Chart selection to the context menu and preserves custom getContextMenuItems', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts()],
      getContextMenuItems: ({ defaultItems }) => [
        { label: 'Custom Item', action: () => {} },
        'separator',
        ...defaultItems,
      ],
    });

    const firstCell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="region"]',
    )!;
    firstCell.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
    );

    const items = [...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')];
    const labels = items.map((b) => b.textContent);
    expect(labels).toContain('Custom Item');
    const chartBtn = items.find((b) => b.textContent === 'Chart Selection');
    expect(chartBtn).toBeDefined();

    chartBtn!.click();
    const panel = el.querySelector<HTMLElement>('.st-chart-panel');
    expect(panel).not.toBeNull();
    expect(panel?.hidden).toBe(false);
    expect(el.querySelectorAll('.st-chart-panel .st-chart-bars rect').length).toBeGreaterThan(0);

    api.destroy();
  });

  it('opens immediately when open: true, supports toolbar toggle, position right, and Escape to close', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts({ open: true, toolbarButton: true, position: 'right' })],
    });

    const panel = el.querySelector<HTMLElement>('.st-chart-panel')!;
    expect(panel.hidden).toBe(false);
    expect(panel.classList.contains('st-chart-panel-right')).toBe(true);

    const toolbarBtn = el.querySelector<HTMLButtonElement>(
      '[data-st-plugin-item="stramien-charts-toggle"]',
    )!;
    expect(toolbarBtn.getAttribute('aria-pressed')).toBe('true');

    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
    expect(toolbarBtn.getAttribute('aria-pressed')).toBe('false');

    toolbarBtn.click();
    expect(panel.hidden).toBe(false);

    // Keyboard resize via splitter
    const splitter = panel.querySelector<HTMLElement>('.st-chart-splitter')!;
    const beforeW = parseInt(panel.style.width, 10);
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(parseInt(panel.style.width, 10)).toBe(beforeW + 20);

    api.destroy();
  });

  it('updates docked and companion charts live on transactions, filters, and cell ranges', () => {
    const { el, api } = setupGrid({
      plugins: [gridCharts({ open: true })],
    });
    const companionHost = document.createElement('div');
    document.body.appendChild(companionHost);
    hosts.push(companionHost);
    const companion = createChart(companionHost, {
      api,
      type: 'column',
      category: 'region',
      values: ['revenue'],
      clickAction: 'filter',
    });

    expect(companionHost.querySelectorAll('.st-chart-bars rect')).toHaveLength(3);

    // Live transaction updates both charts
    api.applyTransaction({ add: [{ id: 4, region: 'LATAM', revenue: 150, profit: 50 }] });
    companion.refresh();
    expect(companionHost.querySelectorAll('.st-chart-bars rect')).toHaveLength(4);

    // Clicking a bar with clickAction: 'filter' filters the grid, clicking again clears it
    const firstBar = companionHost.querySelector<SVGElement>('.st-chart-bars rect')!;
    firstBar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().region).toEqual({ filterType: 'set', values: ['EMEA'] });
    expect(api.getFilteredRowCount()).toBe(1);

    companion.refresh();
    const activeBar = companionHost.querySelector<SVGElement>('.st-chart-bars rect.is-active')!;
    expect(activeBar).not.toBeNull();
    activeBar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getFilterModel().region).toBeUndefined();
    expect(api.getFilteredRowCount()).toBe(4);

    // Docked panel reacts to cell range selection
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 1,
      startColId: 'region',
      endColId: 'revenue',
    });
    el.querySelector<HTMLButtonElement>('.st-context-menu .st-menu-item');
    const panelScope = el.querySelector<HTMLElement>('.st-chart-panel-scope')!;
    // Switch docked panel via attach/context menu -> cellRange
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="region"]',
    )!;
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const chartItem = [
      ...el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item'),
    ].find((b) => b.textContent === 'Chart Selection')!;
    chartItem.click();
    expect(panelScope.textContent).toBe('Selected Cells');

    companion.destroy();
    api.destroy();
  });

  it('supports attachGridCharts() imperative handle and clickAction select', () => {
    const { el, api } = setupGrid();
    const handle = attachGridCharts(api, { clickAction: 'select' });

    expect(handle.isOpen()).toBe(false);
    handle.open('filtered');
    expect(handle.isOpen()).toBe(true);
    handle.setType('pie');

    const slice = el.querySelector<SVGElement>('.st-chart-panel [role="graphics-symbol"]')!;
    slice.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(api.getSelectedRows().length).toBe(1);

    handle.destroy();
    expect(el.querySelector('.st-chart-panel')).toBeNull();
    api.destroy();
  });
});
