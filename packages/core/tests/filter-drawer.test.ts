import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridOptions } from '../src/index.js';

type Item = { id: number; name: string; cat: string; price: number };

const items = (): Item[] =>
  Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    name: `Item ${i + 1}`,
    cat: ['Audio', 'Kitchen', 'Office'][i % 3]!,
    price: 10 * (i + 1),
  }));

let hosts: HTMLElement[] = [];
let width = 500;

beforeEach(() => {
  width = 500;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('st-grid') || this.classList.contains('st-grid-surface')
      ? width
      : 0;
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Item>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Item>(el, {
    rowData: items(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name' },
      { field: 'cat', filter: 'set' },
      { field: 'price', dataType: 'number', filter: 'number' },
    ],
    filterPanel: true,
    ...options,
  });
  const root = el.querySelector<HTMLElement>('.st-grid')!;
  const panel = el.querySelector<HTMLElement>('.st-filter-panel')!;
  const btn = el.querySelector<HTMLButtonElement>('.st-filter-panel-btn')!;
  const scrim = () => root.querySelector<HTMLElement>(':scope > .st-filter-scrim');
  const footer = () => panel.querySelector<HTMLElement>('.st-filter-panel-footer')!;
  const showRows = () => footer().querySelector<HTMLButtonElement>('.st-filter-panel-show')!;
  const footerClear = () =>
    footer().querySelector<HTMLButtonElement>('.st-filter-panel-footer-clear')!;
  return { el, api, root, panel, btn, scrim, footer, showRows, footerClear };
}

const pointerdown = (target: Element) =>
  target.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));

describe('filter drawer (phone widths)', () => {
  it('opens as a modal dialog over a scrim, with the rest of the grid inert', () => {
    const { root, panel, btn, scrim } = setup();
    expect(scrim()).toBeNull();
    btn.click();
    expect(panel.hidden).toBe(false);
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.getAttribute('aria-label')).toBe('Filters');
    expect(scrim()).not.toBeNull();
    const toolbar = root.querySelector<HTMLElement>(':scope > .st-toolbar')!;
    const main = root.querySelector<HTMLElement>(':scope > .st-main')!;
    expect(toolbar.hasAttribute('inert')).toBe(true);
    expect(main.hasAttribute('inert')).toBe(true);
    // The panel, the scrim and the live region stay live
    expect(panel.hasAttribute('inert')).toBe(false);
    expect(scrim()!.hasAttribute('inert')).toBe(false);
    expect(root.querySelector('[role="status"]')!.closest('[inert]')).toBeNull();
    expect(root.hasAttribute('inert')).toBe(false);
    // Focus lands on a visible control in the panel
    const active = document.activeElement as HTMLElement;
    expect(panel.contains(active)).toBe(true);
    expect(active.closest('[hidden]')).toBeNull();
  });

  it('closes on a tap on the scrim and gives focus back to the Filters button', () => {
    const { root, panel, btn, scrim } = setup();
    btn.click();
    // Pressing does not move focus out of the drawer; the click that follows closes it, so
    // the tap can't fall through to what the scrim covered
    const down = new Event('pointerdown', { bubbles: true, cancelable: true });
    scrim()!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(panel.hidden).toBe(false);
    scrim()!.click();
    expect(panel.hidden).toBe(true);
    expect(scrim()).toBeNull();
    expect(root.querySelector('[inert]')).toBeNull();
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(btn);
  });

  it('closes on a pointerdown outside the grid, but not on one inside the drawer', () => {
    const { panel, btn } = setup();
    btn.click();
    pointerdown(panel.querySelector('.st-filter-section')!);
    expect(panel.hidden).toBe(false);
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    hosts.push(outside);
    pointerdown(outside);
    expect(panel.hidden).toBe(true);
  });

  it('has a footer with "Show N rows", which closes the drawer, and "Clear all"', () => {
    const { api, panel, btn, footer, showRows, footerClear } = setup();
    btn.click();
    expect(footer().hidden).toBe(false);
    expect(showRows().textContent).toBe('Show 12 rows');
    expect(footerClear().hidden).toBe(true);
    panel.querySelector<HTMLInputElement>('.st-filter-section input[value="Audio"]')!.click();
    expect(api.getDisplayedRows()).toHaveLength(4);
    expect(showRows().textContent).toBe('Show 4 rows');
    expect(footerClear().hidden).toBe(false);
    // One "Clear all" in the drawer: the footer's
    expect(
      panel.querySelector<HTMLElement>('.st-filter-panel-head .st-filter-panel-clear')!.hidden,
    ).toBe(true);
    footerClear().click();
    expect(api.getFilterModel()).toEqual({});
    expect(api.getDisplayedRows()).toHaveLength(12);
    expect(showRows().textContent).toBe('Show 12 rows');
    showRows().click();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(btn);
  });

  it('says "Show 1 row" for one row', () => {
    const { api, btn, showRows } = setup();
    btn.click();
    api.setFilterModel({ name: { filterType: 'text', operator: 'equals', value: 'Item 3' } });
    expect(showRows().textContent).toBe('Show 1 row');
  });

  it('takes the text from localeText', () => {
    const { api, btn, showRows } = setup({
      localeText: { filterPanelShowRows: ({ count }) => `Toon ${count}` },
    });
    btn.click();
    api.setFilterModel({ name: { filterType: 'text', operator: 'equals', value: 'Item 3' } });
    expect(showRows().textContent).toBe('Toon 1');
  });

  it('keeps Tab inside the drawer', () => {
    const { panel, btn } = setup();
    btn.click();
    const focusables = [...panel.querySelectorAll<HTMLElement>('button, input')].filter(
      (b) => !b.closest('[hidden]') && !(b as HTMLButtonElement).disabled,
    );
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    last.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    last.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    const back = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    first.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it('keeps focus and Escape in the drawer after a tap on a blank part of it', () => {
    const { panel, btn } = setup();
    btn.click();
    expect(panel.tabIndex).toBe(-1);
    panel.focus();
    expect(document.activeElement).toBe(panel);
    const back = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    panel.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(panel.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(panel);
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(btn);
  });

  it('stays open on a pointerdown inside the drawer when the grid is in a shadow root', () => {
    const outer = document.createElement('div');
    document.body.appendChild(outer);
    hosts.push(outer);
    const shadow = outer.attachShadow({ mode: 'open' });
    const el = document.createElement('div');
    shadow.appendChild(el);
    createGrid<Item>(el, {
      rowData: items(),
      columnDefs: [{ field: 'name' }, { field: 'cat', filter: 'set' }],
      filterPanel: true,
    });
    el.querySelector<HTMLButtonElement>('.st-filter-panel-btn')!.click();
    const panel = el.querySelector<HTMLElement>('.st-filter-panel')!;
    expect(panel.hidden).toBe(false);
    panel
      .querySelector('.st-filter-section')!
      .dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(panel.hidden).toBe(false);
  });

  it('drops the modal state when the grid widens to a sidebar', () => {
    const { api, root, panel, btn, scrim, footer } = setup();
    btn.click();
    width = 1000;
    // Any render places the panel again (a resize does the same)
    api.setFilterModel({ cat: { filterType: 'set', values: ['Audio'] } });
    // A wide grid shows the sidebar: no dialog, no scrim, nothing inert, no footer
    expect(panel.classList.contains('st-filter-panel-drawer')).toBe(false);
    expect(panel.getAttribute('role')).toBe('complementary');
    expect(panel.hasAttribute('aria-modal')).toBe(false);
    expect(panel.hasAttribute('tabindex')).toBe(false);
    expect(scrim()).toBeNull();
    expect(root.querySelector('[inert]')).toBeNull();
    expect(footer().hidden).toBe(true);
  });

  it('removes the scrim and inert when the grid is destroyed with the drawer open', () => {
    const { api, root, btn } = setup();
    btn.click();
    const toolbar = root.querySelector<HTMLElement>(':scope > .st-toolbar')!;
    api.destroy();
    expect(toolbar.hasAttribute('inert')).toBe(false);
    expect(document.querySelector('.st-filter-scrim')).toBeNull();
  });
});
