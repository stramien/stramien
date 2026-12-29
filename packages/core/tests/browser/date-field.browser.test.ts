/**
 * Date fields in the grid's `locale`, their calendar, and the time of a date filter, in a real
 * browser: focus moving between a field and its calendar, the top layer, popovers and layout.
 */
import '../../src/styles/st-grid.css';
import { page, userEvent } from '@vitest/browser/context';
import { afterEach, describe, expect, it } from 'vitest';
import type { GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  joined: string;
}

const rowData: Row[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  joined: `2026-03-${String((i % 28) + 1).padStart(2, '0')}`,
}));

function q<T extends Element = HTMLInputElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function mount(options: Partial<GridOptions<Row>> = {}, width = 900) {
  const host = document.createElement('div');
  host.style.cssText = `width:${width}px;height:480px`;
  return mountGrid<Row>(
    {
      rowData: rowData.map((r) => ({ ...r })),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'id' },
        {
          field: 'joined',
          headerName: 'Joined',
          dataType: 'date',
          filter: 'date',
          floatingFilter: true,
          editable: true,
          width: 200,
        },
      ],
      locale: 'nl-NL',
      ...options,
    },
    host,
  );
}

const day = (iso: string) => q<HTMLButtonElement>(document, `[data-st-date="${iso}"]`);
const calendar = () => document.querySelector<HTMLElement>('.st-calendar');

/** Inside the window, and what a click at its middle hits: not clipped or covered. */
function expectOnTop(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  expect(r.left).toBeGreaterThanOrEqual(0);
  expect(r.right).toBeLessThanOrEqual(window.innerWidth);
  expect(r.bottom).toBeLessThanOrEqual(window.innerHeight);
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  expect(el.contains(hit)).toBe(true);
}

afterEach(async () => {
  await page.viewport(1280, 800);
});

describe('date fields in the grid locale', () => {
  it('shows and takes dates in the locale in the filter panel', async () => {
    const { api, el } = mount({ filterPanel: true });
    const from = q(el, '.st-filter-min');
    expect(from.placeholder).toBe('dd-mm-yyyy');
    await userEvent.fill(from, '20-3-2026');
    await userEvent.keyboard('{Tab}');
    expect(from.value).toBe('20-03-2026');
    expect(api.getFilterModel().joined).toMatchObject({ value: '2026-03-20' });
  });

  it('marks text that is no date and keeps the filter', async () => {
    const { api, el } = mount({ filterPanel: true });
    api.setColumnFilter('joined', { filterType: 'date', operator: 'inRange', value: '2026-03-20' });
    const from = q(el, '.st-filter-min');
    await userEvent.fill(from, '45-3-2026');
    await userEvent.keyboard('{Tab}');
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(from.validationMessage).toBe('Enter a date as dd-mm-yyyy');
    expect(api.getFilterModel().joined).toMatchObject({ value: '2026-03-20' });
  });

  it('follows a locale changed later, and goes back to the browser field without one', () => {
    const { api, el } = mount({ filterPanel: true });
    api.setColumnFilter('joined', { filterType: 'date', operator: 'inRange', value: '2026-03-20' });
    expect(q(el, '.st-filter-min').value).toBe('20-03-2026');
    api.updateOptions({ locale: 'en-US' });
    expect(q(el, '.st-filter-min').value).toBe('03/20/2026');
    expect(q(el, '.st-floating-input').value).toBe('03/20/2026');
    api.updateOptions({ locale: undefined });
    expect(q(el, '.st-filter-min').type).toBe('date');
    expect(q(el, '.st-filter-min').value).toBe('2026-03-20');
    expect(q(el, '.st-floating-input').value).toBe('2026-03-20');
  });

  it('chooses a day with the mouse from the floating filter', async () => {
    const { api, el } = mount();
    api.setColumnFilter('joined', { filterType: 'date', operator: 'equals', value: '2026-03-04' });
    await userEvent.click(q<HTMLButtonElement>(el, '.st-floating-root .st-date-field-btn'));
    expect(calendar()?.querySelector('.st-calendar-title')?.textContent).toBe('maart 2026');
    // Weeks start on Monday in Dutch
    expect(calendar()?.querySelector<HTMLTableCellElement>('th')?.abbr).toBe('maandag');
    expectOnTop(calendar()!);
    await userEvent.click(day('2026-03-10'));
    expect(calendar()).toBeNull();
    await expect
      .poll(() => api.getFilterModel().joined)
      .toEqual({ filterType: 'date', operator: 'equals', value: '2026-03-10' });
    expect(document.activeElement).toBe(q(el, '.st-floating-input'));
  });

  it('keeps the filter popover open around its calendar', async () => {
    const { api, el } = mount();
    q<HTMLButtonElement>(el, '[data-st-col-id="joined"] .st-filter-btn').click();
    const popover = q<HTMLElement>(el, '.st-popover');
    const input = q(popover, 'input.st-popover-input');
    await userEvent.fill(input, '04-03-2026');
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expectOnTop(calendar()!);
    expect(document.activeElement).toBe(day('2026-03-04'));
    await userEvent.keyboard('{ArrowDown}{ArrowRight}{PageDown}');
    expect(document.activeElement).toBe(day('2026-04-12'));
    // Escape closes the calendar only
    await userEvent.keyboard('{Escape}');
    expect(calendar()).toBeNull();
    expect(popover.matches(':popover-open')).toBe(true);
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}{ArrowRight}{Enter}');
    expect(popover.matches(':popover-open')).toBe(true);
    expect(input.value).toBe('05-03-2026');
    await userEvent.keyboard('{Enter}');
    expect(popover.matches(':popover-open')).toBe(false);
    expect(api.getFilterModel().joined).toMatchObject({ operator: 'equals', value: '2026-03-05' });
  });

  it('edits a cell with the calendar and saves on Enter', async () => {
    const { api, el } = mount();
    api.startEditingCell({ rowId: '1', colId: 'joined' });
    const input = q(el, '.st-cell-editor-input');
    expect(input.value).toBe('01-03-2026');
    await userEvent.click(q<HTMLButtonElement>(el, '.st-cell-editing .st-date-field-btn'));
    expectOnTop(calendar()!);
    await userEvent.click(day('2026-03-12'));
    // Still editing: the calendar is part of the editor
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('12-03-2026');
    await userEvent.keyboard('{Enter}');
    expect(api.getRowNode('1')?.data.joined).toBe('2026-03-12');
  });

  it('saves a cell when a click elsewhere closes the calendar', async () => {
    const { api, el } = mount();
    api.startEditingCell({ rowId: '1', colId: 'joined' });
    await userEvent.fill(q(el, '.st-cell-editor-input'), '9-3-26');
    await userEvent.click(q<HTMLButtonElement>(el, '.st-cell-editing .st-date-field-btn'));
    await userEvent.click(q<HTMLElement>(el, '.st-cell[data-st-col-id="id"]'));
    expect(calendar()).toBeNull();
    expect(el.querySelector('.st-cell-editing')).toBeNull();
    expect(api.getRowNode('1')?.data.joined).toBe('2026-03-09');
  });

  it('removes an open calendar with the grid', async () => {
    const { api, el } = mount({ filterPanel: true });
    await userEvent.click(q<HTMLButtonElement>(el, '.st-filter-range .st-date-field-btn'));
    expect(calendar()).not.toBeNull();
    api.destroy();
    expect(calendar()).toBeNull();
  });
});

describe('the time of a date filter', () => {
  const columnDefs: GridOptions<Row>['columnDefs'] = [
    { field: 'joined', headerName: 'Joined', filter: 'date', filterTime: true },
  ];

  it.each([
    ['the browser fields', undefined],
    ['nl-NL', 'nl-NL'],
    ['en-US', 'en-US'],
  ])('fits the sidebar with %s', (_name, locale) => {
    const { el } = mount({ columnDefs, locale, filterPanel: true });
    const body = q<HTMLElement>(el, '.st-filter-panel-body');
    expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    const inputs = [...body.querySelectorAll<HTMLInputElement>('.st-filter-range input')];
    expect(inputs).toHaveLength(4);
    for (const input of inputs) {
      input.disabled = false;
      if (input.type === 'text') {
        input.value = input.matches('.st-date-field-time') ? '12:30 PM' : '12/30/2026';
        // The text is not cut off
        expect(input.scrollWidth).toBeLessThanOrEqual(input.clientWidth);
      } else {
        expect(input.offsetWidth).toBeGreaterThan(input.type === 'date' ? 110 : 80);
      }
    }
  });

  it('filters on a typed time from the popover', async () => {
    const { api, el } = mount({ columnDefs, locale: 'en-US' });
    q<HTMLButtonElement>(el, '.st-filter-btn').click();
    const [date, time] = [
      ...el.querySelectorAll<HTMLInputElement>('.st-popover input.st-popover-input'),
    ];
    await userEvent.fill(date!, '3/4/2026');
    await userEvent.fill(time!, '2:30 pm');
    await userEvent.keyboard('{Enter}');
    expect(api.getFilterModel().joined).toMatchObject({ value: '2026-03-04T14:30' });
  });
});

describe('collapsing the filter panel', () => {
  it('folds the sidebar away with its own button and brings it back from the toolbar', async () => {
    const { el } = mount({ filterPanel: true });
    const panel = q<HTMLElement>(el, '.st-filter-panel');
    const surface = q<HTMLElement>(el, '.st-grid-surface');
    const button = q<HTMLButtonElement>(panel, '.st-filter-panel-close');
    const width = surface.offsetWidth;
    expect(button.getAttribute('aria-label')).toBe('Collapse filters');
    await userEvent.click(button);
    expect(panel.offsetWidth).toBe(0);
    expect(surface.offsetWidth).toBeGreaterThan(width + 200);
    const toggle = q<HTMLButtonElement>(el, '.st-filter-panel-btn');
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.keyboard('{Enter}');
    expect(panel.offsetWidth).toBe(240);
  });

  it('keeps a Close button in the drawer', async () => {
    const { el } = mount({ filterPanel: true }, 500);
    await userEvent.click(q<HTMLButtonElement>(el, '.st-filter-panel-btn'));
    const close = q<HTMLButtonElement>(el, '.st-filter-panel-close');
    expect(close.getAttribute('aria-label')).toBe('Close filters');
    await userEvent.click(close);
    expect(q<HTMLElement>(el, '.st-filter-panel').offsetWidth).toBe(0);
  });
});
