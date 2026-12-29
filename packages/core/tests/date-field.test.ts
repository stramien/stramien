import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../src/i18n/locale-text.js';
import { DateField, type DateFieldOptions } from '../src/renderer/date-field.js';
import { mountGrid } from './helpers.js';

// What needs no layout; focus, clipping and popovers are in browser/date-field.browser.test.ts

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function field(options: Partial<DateFieldOptions> = {}) {
  const grid = new AbortController();
  const f = new DateField({
    locale: 'nl-NL',
    inputClass: 'x',
    label: 'Joined',
    t: createTranslator(() => undefined),
    signal: grid.signal,
    ...options,
  });
  document.body.appendChild(f.el);
  cleanups.push(() => {
    grid.abort();
    f.el.remove();
  });
  return { f, grid };
}

function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

const calendar = () => document.querySelector<HTMLElement>('.st-calendar');
const press = (key: string, init: KeyboardEventInit = {}) =>
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  );
const focusedDay = () => (document.activeElement as HTMLElement).dataset.stDate;
const openButton = (f: DateField) => f.el.querySelector<HTMLButtonElement>('.st-date-field-btn')!;

describe('DateField', () => {
  it('is the plain browser input without a locale or time', () => {
    const { f } = field({ locale: undefined, min: '2026-01-01', max: '2026-12-31' });
    expect(f.el).toBe(f.input);
    expect(f.input.type).toBe('date');
    expect([f.input.min, f.input.max]).toEqual(['2026-01-01', '2026-12-31']);
    f.value = '2026-03-04';
    expect(f.value).toBe('2026-03-04');
    expect(f.hint).toBe('');
  });

  it('holds ISO values whatever it shows', () => {
    const { f } = field({ time: true });
    f.value = '2026-03-04T14:30';
    const [date, time] = [...f.el.querySelectorAll('input')];
    expect([date!.value, time!.value]).toEqual(['04-03-2026', '14:30']);
    expect(f.value).toBe('2026-03-04T14:30');
    f.value = '';
    expect(f.value).toBe('');
    expect(time!.disabled).toBe(true);
  });

  it('says what to type for a date and for a time', () => {
    const { f } = field({ time: true });
    const [date, time] = [...f.el.querySelectorAll('input')] as HTMLInputElement[];
    type(date!, '99-1-2026');
    expect(f.incomplete).toBe(true);
    expect(date!.validationMessage).toBe('Enter a date as dd-mm-yyyy');
    type(date!, '4-3-26');
    expect(date!.value).toBe('04-03-2026');
    expect(date!.validationMessage).toBe('');
    type(time!, '25:00');
    expect(f.incomplete).toBe(true);
    expect(time!.validationMessage).toBe('Enter a time as 14:30');
    expect(time!.getAttribute('aria-invalid')).toBe('true');
  });

  it('takes no part in a form while hidden', () => {
    const { f } = field({ time: true });
    type(f.input, 'nope');
    f.hidden = true;
    expect(f.input.willValidate).toBe(false);
    f.hidden = false;
    expect(f.input.disabled).toBe(false);
  });

  it('opens no calendar while read-only', () => {
    const { f } = field();
    f.readOnly = true;
    expect(openButton(f).hidden).toBe(true);
    f.input.focus();
    press('ArrowDown', { altKey: true });
    expect(calendar()).toBeNull();
  });
});

describe('the calendar of a date field', () => {
  function open(options: Partial<DateFieldOptions> = {}) {
    const made = field(options);
    made.f.value = '2026-01-31';
    made.f.input.focus();
    press('ArrowDown', { altKey: true });
    return made;
  }

  it('moves by day, week, month and year', () => {
    open();
    expect(focusedDay()).toBe('2026-01-31');
    press('PageDown');
    // The last day of a shorter month
    expect(focusedDay()).toBe('2026-02-28');
    press('PageUp', { shiftKey: true });
    expect(focusedDay()).toBe('2025-02-28');
    press('PageDown', { shiftKey: true });
    press('PageUp');
    press('ArrowRight');
    press('ArrowUp');
    press('ArrowLeft');
    press('ArrowDown');
    expect(focusedDay()).toBe('2026-01-28');
    press('Home');
    expect(focusedDay()).toBe('2026-01-26');
    press('End');
    expect(focusedDay()).toBe('2026-02-01');
  });

  it('stays between min and max', () => {
    open({ min: '2026-01-30', max: '2026-02-02' });
    press('PageDown');
    expect(focusedDay()).toBe('2026-02-02');
    const day = (iso: string) =>
      document.querySelector<HTMLButtonElement>(`[data-st-date="${iso}"]`)!;
    expect(day('2026-02-03').disabled).toBe(true);
    press('PageUp');
    expect(focusedDay()).toBe('2026-01-30');
  });

  it('steps by month with its buttons and keeps Tab inside', () => {
    open();
    const [previous, next] = [
      ...calendar()!.querySelectorAll<HTMLButtonElement>('.st-calendar-step'),
    ];
    press('Tab');
    expect(document.activeElement).toBe(previous);
    press('Tab', { shiftKey: true });
    expect(focusedDay()).toBe('2026-01-31');
    next!.click();
    expect(calendar()!.querySelector('.st-calendar-title')!.textContent).toBe('februari 2026');
  });

  it('reports a chosen day as typing does, and returns focus', () => {
    const { f } = open();
    const seen = vi.fn();
    f.el.addEventListener('input', () => seen('input', f.value));
    f.el.addEventListener('change', () => seen('change', f.value));
    document.querySelector<HTMLElement>('[data-st-date="2026-01-05"]')!.click();
    expect(seen.mock.calls).toEqual([
      ['input', '2026-01-05'],
      ['change', '2026-01-05'],
    ]);
    expect(calendar()).toBeNull();
    expect(document.activeElement).toBe(f.input);
  });

  it('closes on its button, Escape, a press outside and the end of the grid', () => {
    const { f, grid } = open();
    expect(openButton(f).getAttribute('aria-expanded')).toBe('true');
    openButton(f).click();
    expect(calendar()).toBeNull();
    expect(openButton(f).hasAttribute('aria-expanded')).toBe(false);

    openButton(f).click();
    press('Escape');
    expect(calendar()).toBeNull();
    expect(document.activeElement).toBe(f.input);

    openButton(f).click();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(calendar()).toBeNull();

    openButton(f).click();
    grid.abort();
    expect(calendar()).toBeNull();
  });
});

describe('the date editor in a locale', () => {
  it('keeps editing on text that is no date and saves YYYY-MM-DD', () => {
    const { api, el } = mountGrid({
      rowData: [{ id: '1', d: '2026-03-04' }],
      getRowId: ({ data }) => data.id,
      columnDefs: [{ field: 'd', dataType: 'date', editable: true }],
      locale: 'nl-NL',
    });
    api.startEditingCell({ rowId: '1', colId: 'd' });
    const input = el.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input.value = '40-3-2026';
    input.focus();
    press('Enter');
    expect(el.querySelector('.st-cell-editor-error')?.textContent).toBe(
      'Enter a date as dd-mm-yyyy',
    );
    expect(api.getRowNode('1')?.data.d).toBe('2026-03-04');
    input.value = '5-3-26';
    press('Enter');
    expect(api.getRowNode('1')?.data.d).toBe('2026-03-05');
  });
});

it('collapses the filter panel sidebar with its own button', () => {
  const { el } = mountGrid({
    rowData: [{ d: '2026-03-04' }],
    columnDefs: [{ field: 'd', filter: 'date' }],
    filterPanel: true,
  });
  el.querySelector<HTMLButtonElement>('.st-filter-panel-close')!.click();
  expect(el.querySelector<HTMLElement>('.st-filter-panel')!.hidden).toBe(true);
  const toggle = el.querySelector<HTMLButtonElement>('.st-filter-panel-btn')!;
  expect(document.activeElement).toBe(toggle);
  toggle.click();
  expect(el.querySelector<HTMLElement>('.st-filter-panel')!.hidden).toBe(false);
});
