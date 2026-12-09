/**
 * Inputs and hit areas on a touch screen, in a real browser (`pnpm test:browser`). Under
 * `(pointer: coarse)` every text input and select uses at least 16px text, so iOS Safari does
 * not zoom the page on focus (U2), and is at least 40px tall (U6); small icon buttons get hit
 * areas of 24px or more (C114, WCAG 2.5.8). css-touch.test.ts checks the rules in st-grid.css;
 * this checks what Chromium computes from them, so a more specific rule that wins over them
 * shows up here.
 *
 * Chromium's touch emulation (CDP) makes `(pointer: coarse)` and `(hover: none)` match. That
 * is Chromium, not WebKit: whether iOS Safari really skips the zoom stays a manual check.
 */
/// <reference types="@vitest/browser/providers/playwright" />
import '../../src/styles/st-grid.css';
import { cdp } from '@vitest/browser/context';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ColDef, GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  name: string;
  team: string;
  amount: number;
  notes: string;
}

const TEAMS = ['Core', 'Web', 'Data', 'Ops'];

const rowData: Row[] = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  name: `Person ${i + 1}`,
  team: TEAMS[i % TEAMS.length]!,
  amount: (i * 37) % 1000,
  notes: `Note ${i + 1}`,
}));

const columnDefs: ColDef<Row>[] = [
  { field: 'name', filter: 'text', floatingFilter: true, editable: true, width: 160 },
  {
    field: 'team',
    filter: 'set',
    floatingFilter: true,
    enableRowGroup: true,
    editable: true,
    cellEditor: 'select',
    cellEditorParams: { values: TEAMS },
    width: 140,
  },
  { field: 'amount', filter: 'number', dataType: 'number', editable: true, width: 120 },
  { field: 'notes', cellEditor: 'largeText', editable: true, width: 160 },
];

const session = cdp();

beforeAll(async () => {
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
});

afterAll(async () => {
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
});

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function mount(options: Partial<GridOptions<Row>> = {}, width = 900, height = 520) {
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  return mountGrid<Row>(
    {
      rowData,
      columnDefs,
      getRowId: ({ data }) => String(data.id),
      rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
      globalSearch: true,
      find: true,
      pagination: true,
      paginationPageSize: 20,
      paginationPageSizeSelector: [20, 50],
      rowGroupPanelShow: 'always',
      defaultColDef: { resizable: true },
      ...options,
    },
    host,
  );
}

/** Font size and border-box height of a control, as Chromium lays it out. */
function metrics(el: HTMLElement) {
  return {
    fontSize: Number.parseFloat(getComputedStyle(el).fontSize),
    height: el.getBoundingClientRect().height,
  };
}

function expectTouchInput(el: HTMLElement, label: string) {
  const m = metrics(el);
  expect(m.fontSize, `${label} font-size`).toBeGreaterThanOrEqual(16);
  expect(m.height, `${label} height`).toBeGreaterThanOrEqual(40);
}

function expectTarget(el: HTMLElement, min: number, label: string) {
  const r = el.getBoundingClientRect();
  expect(r.width, `${label} width`).toBeGreaterThanOrEqual(min);
  expect(r.height, `${label} height`).toBeGreaterThanOrEqual(min);
}

describe('touch screens (coarse pointer emulation)', () => {
  it('emulates a coarse pointer without hover', () => {
    // The premise of every other test here
    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
    expect(matchMedia('(hover: none)').matches).toBe(true);
  });

  it('gives toolbar, floating filter and pager controls 16px text and 40px height', async () => {
    const { el } = mount();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    expectTouchInput(q(el, '.st-search-input'), 'search');
    expectTouchInput(q(el, '.st-find-input'), 'find');
    expectTouchInput(q(el, '.st-page-size-select'), 'page size');
    expectTouchInput(q(el, '.st-floating-cell input'), 'floating input');
    expectTouchInput(q(el, '.st-floating-cell select'), 'floating select');
  });

  it('gives filter popover inputs and selects 16px text and 40px height', async () => {
    const { el } = mount();
    const header = q(el, '.st-header-cell[data-st-col-id="amount"]');
    q<HTMLButtonElement>(header, '.st-filter-btn').click();
    const popover = q(el, '.st-popover');
    await expect
      .poll(() => popover.querySelectorAll('input.st-popover-input').length)
      .toBeGreaterThan(0);
    const shown = (selector: string) =>
      [...popover.querySelectorAll<HTMLElement>(selector)].filter((c) => !c.closest('[hidden]'));
    const inputs = shown('input.st-popover-input');
    const selects = shown('select');
    // The number filter: an operator select and a value box at least
    expect(inputs.length).toBeGreaterThan(0);
    expect(selects.length).toBeGreaterThan(0);
    for (const input of inputs) expectTouchInput(input, 'popover input');
    for (const select of selects) expectTouchInput(select, 'popover select');
  });

  it.each([
    ['text', 'name', '.st-cell-editor-input'],
    ['number', 'amount', '.st-cell-editor-input'],
    ['select', 'team', '.st-cell-editor-select'],
    ['largeText', 'notes', '.st-cell-editor-textarea'],
  ])('gives the %s cell editor at least 16px text', async (_, colId, selector) => {
    const { api, el } = mount();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    api.startEditingCell({ rowId: '1', colId });
    await expect.poll(() => document.querySelector(selector)).not.toBeNull();
    expect(metrics(q(document, selector)).fontSize).toBeGreaterThanOrEqual(16);
  });

  it('gives the filter drawer close button 40px and its Min/Max inputs 16px text', async () => {
    const { el } = mount({ filterPanel: true, pagination: false }, 380, 600);
    const root = q(el, '.st-grid');
    await expect.poll(() => root.classList.contains('st-filter-drawer-mode')).toBe(true);
    q<HTMLButtonElement>(root, '.st-filter-panel-btn').click();
    const panel = q(root, ':scope > .st-filter-panel');
    await expect.poll(() => panel.hidden).toBe(false);
    expectTarget(q(panel, '.st-filter-panel-close'), 40, 'drawer close');
    expectTouchInput(q(panel, '.st-filter-min'), 'drawer Min');
    expectTouchInput(q(panel, '.st-filter-max'), 'drawer Max');
  });

  it('gives icon buttons hit areas of at least 24px (header, find, pager, chips, resize)', async () => {
    const { api, el } = mount();
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    const header = q(el, '.st-header-cell[data-st-col-id="name"]');
    // Without hover the buttons always show, at 28px
    expectTarget(q(header, '.st-filter-btn'), 28, 'header filter button');
    expectTarget(q(header, '.st-menu-btn'), 28, 'header menu button');
    expect(el.querySelectorAll('.st-find-btn').length).toBeGreaterThan(0);
    expect(el.querySelectorAll('.st-page-btn').length).toBeGreaterThan(0);
    for (const btn of el.querySelectorAll<HTMLElement>('.st-find-btn')) {
      expectTarget(btn, 40, 'find button');
    }
    for (const btn of el.querySelectorAll<HTMLElement>('.st-page-btn')) {
      expectTarget(btn, 40, 'pager button');
    }
    const handle = q(header, '.st-resize-handle');
    expect(handle.getBoundingClientRect().width).toBeGreaterThanOrEqual(24);
    api.setRowGroupColumns(['team']);
    await expect.poll(() => el.querySelector('.st-group-chip-remove')).not.toBeNull();
    expectTarget(q(el, '.st-group-chip-remove'), 24, 'group chip remove');
  });

  it('lets a tap beside a row checkbox select the row (24px hit area)', async () => {
    const { api, el } = mount();
    await expect
      .poll(() => el.querySelectorAll('.st-body-viewport .st-checkbox').length)
      .toBeGreaterThan(0);
    const box = q(el, '.st-body-viewport .st-row .st-checkbox');
    const r = box.getBoundingClientRect();
    expect(r.width).toBeLessThan(24);
    // 9px right of the centre: outside a 16px box, inside its 24px hit area
    const x = r.left + r.width / 2 + 9;
    const y = r.top + r.height / 2;
    expect(document.elementFromPoint(x, y)).toBe(box);
    box.click();
    expect(api.getSelectedRows()).toHaveLength(1);
  });
});
