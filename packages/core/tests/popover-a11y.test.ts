import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { name: string; n: number; team: string };

const hosts: HTMLElement[] = [];
const restorers: (() => void)[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  for (const restore of restorers.splice(0).reverse()) restore();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [
      { field: 'name', filter: 'text' },
      { field: 'n', filter: 'number' },
      { field: 'team', filter: 'set' },
    ],
    rowData: Array.from({ length: 5 }, (_, i) => ({ name: `Name ${i}`, n: i, team: `T${i % 2}` })),
    ...options,
  });
  return { el, api };
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;
const menuBtn = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-menu-btn')!;
const filterBtn = (el: HTMLElement, colId: string) =>
  headerCell(el, colId).querySelector<HTMLButtonElement>('.st-filter-btn')!;
const popover = (el: HTMLElement) =>
  el.querySelector<HTMLElement>('.st-popover:not(.st-context-menu)')!;
const isOpen = (el: HTMLElement) =>
  popover(el).dataset.stPopoverOpen === 'true' || popover(el).dataset.testOpen === 'true';
const key = (k: string, opts: KeyboardEventInit = {}) => {
  const target = document.activeElement as HTMLElement;
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts });
  target.dispatchEvent(e);
  return e;
};
const active = () => document.activeElement as HTMLElement;

/** Opens a popover the way Enter on a focused button does. */
function open(trigger: HTMLButtonElement) {
  trigger.focus();
  trigger.click();
}

/** A browser with the Popover API and CSS anchor positioning, as far as the grid can tell. */
function stubNativePopover() {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  const hadCss = 'CSS' in globalThis;
  const prevCss = (globalThis as { CSS?: unknown }).CSS;
  const prevMatches = Element.prototype.matches;
  Object.defineProperty(HTMLElement.prototype, 'popover', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('popover');
    },
  });
  proto.showPopover = function (this: HTMLElement) {
    this.dataset.testOpen = 'true';
  };
  proto.hidePopover = function (this: HTMLElement) {
    delete this.dataset.testOpen;
  };
  Element.prototype.matches = function (this: Element, selector: string) {
    if (selector === ':popover-open') return (this as HTMLElement).dataset?.testOpen === 'true';
    return prevMatches.call(this, selector);
  } as Element['matches'];
  (globalThis as { CSS?: unknown }).CSS = { supports: () => true };
  restorers.push(() => {
    delete proto.popover;
    delete proto.showPopover;
    delete proto.hidePopover;
    Element.prototype.matches = prevMatches;
    if (hadCss) (globalThis as { CSS?: unknown }).CSS = prevCss;
    else delete (globalThis as { CSS?: unknown }).CSS;
  });
}

describe('column menu popover', () => {
  // Without sort and filter items (column-menu-items.test.ts), Move Left/Right come first
  const plainColumns: Partial<GridOptions<Row>> = {
    columnDefs: [
      { field: 'name', sortable: false },
      { field: 'n', sortable: false },
      { field: 'team', sortable: false },
    ],
  };

  it('is a menu that takes focus on its first enabled item', () => {
    const { el } = setup(plainColumns);
    const trigger = menuBtn(el, 'name');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    open(trigger);
    const pop = popover(el);
    expect(isOpen(el)).toBe(true);
    expect(pop.getAttribute('role')).toBe('menu');
    expect(pop.getAttribute('aria-label')).toBe('Column actions for Name');
    // The first column cannot move left: focus skips the disabled item
    expect(active().textContent).toBe('Move Right');
    const items = [...pop.querySelectorAll<HTMLButtonElement>('.st-menu-item')];
    for (const item of items) {
      expect(['menuitem', 'menuitemradio']).toContain(item.getAttribute('role'));
      expect(item.tabIndex).toBe(-1);
    }
    const noPin = items.find((b) => b.textContent === 'No Pin')!;
    expect(noPin.getAttribute('role')).toBe('menuitemradio');
    expect(noPin.getAttribute('aria-checked')).toBe('true');
    expect(items.find((b) => b.textContent === 'Pin Left')!.getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(pop.querySelector('.st-menu-divider')!.getAttribute('role')).toBe('separator');
    expect(pop.querySelector('.st-popover-title')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('moves focus with the arrow keys, Home and End', () => {
    const { el } = setup();
    open(menuBtn(el, 'name'));
    const enabled = [
      ...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item:not(:disabled)'),
    ];
    expect(active()).toBe(enabled[0]);
    expect(key('ArrowDown').defaultPrevented).toBe(true);
    expect(active()).toBe(enabled[1]);
    key('ArrowUp');
    key('ArrowUp');
    expect(active()).toBe(enabled.at(-1));
    key('Home');
    expect(active()).toBe(enabled[0]);
    key('End');
    expect(active()).toBe(enabled.at(-1));
    // The grid's own keyboard navigation does not see the keys
    expect(isOpen(el)).toBe(true);
  });

  it('closes on Escape and returns focus to its button', () => {
    const { el } = setup();
    const trigger = menuBtn(el, 'n');
    open(trigger);
    key('ArrowDown');
    expect(popover(el).contains(active())).toBe(true);
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('closes on Tab and returns focus to its button', () => {
    const { el } = setup();
    const trigger = menuBtn(el, 'n');
    open(trigger);
    key('Tab');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('returns focus to its button after an item that leaves the header as it was', () => {
    const { el } = setup();
    const trigger = menuBtn(el, 'n');
    open(trigger);
    const noPin = [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].find(
      (b) => b.textContent === 'No Pin',
    )!;
    noPin.focus();
    noPin.click();
    expect(isOpen(el)).toBe(false);
    expect(menuBtn(el, 'n').contains(active())).toBe(true);
  });

  it('returns focus to the new button when the header was built again while open', () => {
    const { el, api } = setup();
    const trigger = menuBtn(el, 'n');
    open(trigger);
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    expect(trigger.isConnected).toBe(false);
    expect(isOpen(el)).toBe(true);
    popover(el).querySelector<HTMLButtonElement>('.st-menu-item:not(:disabled)')!.focus();
    key('Escape');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(menuBtn(el, 'n'));
  });

  it('with the native Popover API: takes focus, and Escape closes it and returns focus', () => {
    stubNativePopover();
    const { el } = setup(plainColumns);
    const trigger = menuBtn(el, 'n');
    open(trigger);
    expect(isOpen(el)).toBe(true);
    expect(popover(el).getAttribute('role')).toBe('menu');
    expect(active().textContent).toBe('Move Left');
    key('Escape');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('with the native Popover API: Filter… hands the popover over to the filter', () => {
    stubNativePopover();
    const { el } = setup();
    open(menuBtn(el, 'name'));
    const filterItem = [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].find(
      (b) => b.textContent === 'Filter…',
    )!;
    filterItem.focus();
    filterItem.click();
    expect(isOpen(el)).toBe(true);
    expect(popover(el).getAttribute('role')).toBe('dialog');
    expect(popover(el).contains(active())).toBe(true);
    // Anchored to the column's funnel, which also gets focus back on Escape
    expect(filterBtn(el, 'name').style.getPropertyValue('anchor-name')).not.toBe('');
    expect(menuBtn(el, 'name').style.getPropertyValue('anchor-name')).toBe('');
    key('Escape');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(filterBtn(el, 'name'));
  });
});

describe('filter popover', () => {
  it('is a dialog named by its title, and focuses the value input', () => {
    const { el } = setup();
    const trigger = filterBtn(el, 'name');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    open(trigger);
    const pop = popover(el);
    expect(pop.getAttribute('role')).toBe('dialog');
    expect(pop.getAttribute('aria-label')).toBe('Filter: Name');
    expect(active()).toBe(pop.querySelector('input.st-popover-input'));
  });

  it('focuses the search box of a set filter', () => {
    const { el } = setup();
    open(filterBtn(el, 'team'));
    expect(active()).toBe(popover(el).querySelector('input[type="search"]'));
  });

  it('closes on Escape from an input and returns focus to the filter button', () => {
    const { el } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    expect(active().tagName).toBe('INPUT');
    key('Escape');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('with a blank operator, focuses the operator rather than the second condition', () => {
    const { el, api } = setup();
    api.setFilterModel({ name: { filterType: 'text', operator: 'blank' } } as never);
    open(filterBtn(el, 'name'));
    const first = popover(el).querySelector('.st-filter-condition')!;
    expect(active()).toBe(first.querySelector('select'));
  });

  it('switching from the column menu to the filter drops the menu role', () => {
    const { el } = setup();
    open(menuBtn(el, 'name'));
    expect(popover(el).getAttribute('role')).toBe('menu');
    open(filterBtn(el, 'name'));
    expect(popover(el).getAttribute('role')).toBe('dialog');
  });
});

describe('column chooser popover', () => {
  it('is a dialog that focuses its search box, and Escape returns focus', () => {
    const { el } = setup({ columnChooser: true });
    const trigger = el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!;
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    open(trigger);
    expect(popover(el).getAttribute('role')).toBe('dialog');
    expect(popover(el).getAttribute('aria-label')).toBe('Columns');
    expect(active()).toBe(popover(el).querySelector('input[type="search"]'));
    key('Escape');
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('returns focus to its button after Reset layout', () => {
    const { el } = setup({ columnChooser: true });
    open(el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!);
    const reset = popover(el).querySelector<HTMLButtonElement>('.st-btn-primary')!;
    reset.focus();
    reset.click();
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(el.querySelector('.st-column-chooser-btn'));
  });
});

describe('group bar menus', () => {
  it('carry no role from an earlier column menu', () => {
    const { el } = setup({
      rowGroupPanelShow: 'always',
      columnDefs: [
        { field: 'name', enableRowGroup: true },
        { field: 'team', enableRowGroup: true },
      ],
    } as Partial<GridOptions<Row>>);
    open(menuBtn(el, 'name'));
    const add = el.querySelector<HTMLButtonElement>('.st-group-bar-add')!;
    open(add);
    // The group bar menus already focused their first item
    expect(active().textContent).toBe('Name');
    expect(popover(el).getAttribute('role')).toBeNull();
    expect(popover(el).hasAttribute('aria-label')).toBe(false);
  });
});

describe('popover trigger open state', () => {
  const expanded = (btn: HTMLElement) => btn.getAttribute('aria-expanded');

  it('marks the open popover’s button expanded until the popover closes', () => {
    const { el } = setup();
    const trigger = menuBtn(el, 'n');
    expect(expanded(trigger)).toBeNull();
    open(trigger);
    expect(expanded(trigger)).toBe('true');
    // Focus is in the menu, outside the header cell: the button keeps the open state
    expect(headerCell(el, 'n').contains(active())).toBe(false);
    key('Escape');
    expect(expanded(trigger)).not.toBe('true');
  });

  it('moves the open state to the new button when the header is built again', () => {
    const { el, api } = setup();
    const trigger = menuBtn(el, 'n');
    open(trigger);
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    expect(trigger.isConnected).toBe(false);
    expect(expanded(menuBtn(el, 'n'))).toBe('true');
    popover(el).querySelector<HTMLButtonElement>('.st-menu-item:not(:disabled)')!.focus();
    key('Escape');
    expect(expanded(menuBtn(el, 'n'))).not.toBe('true');
  });

  it('hands the open state from the menu button to the funnel with Filter…', () => {
    stubNativePopover();
    const { el } = setup();
    open(menuBtn(el, 'name'));
    const filterItem = [...popover(el).querySelectorAll<HTMLButtonElement>('.st-menu-item')].find(
      (b) => b.textContent === 'Filter…',
    )!;
    filterItem.focus();
    filterItem.click();
    expect(expanded(filterBtn(el, 'name'))).toBe('true');
    expect(expanded(menuBtn(el, 'name'))).not.toBe('true');
  });

  it('clears the open state when the browser light-dismisses the popover', () => {
    stubNativePopover();
    const { el } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    expect(expanded(trigger)).toBe('true');
    // Light dismiss hides the popover without closePopover, then fires 'toggle'
    delete popover(el).dataset.testOpen;
    popover(el).dispatchEvent(new Event('toggle'));
    expect(expanded(trigger)).not.toBe('true');
  });

  it('marks the column chooser button expanded while its popover is open', () => {
    const { el } = setup({ columnChooser: true });
    const trigger = el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!;
    open(trigger);
    expect(expanded(trigger)).toBe('true');
    key('Escape');
    expect(expanded(trigger)).not.toBe('true');
  });
});

describe('popover focus containment', () => {
  const expanded = (btn: HTMLElement) => btn.getAttribute('aria-expanded');
  const bodyCell = (el: HTMLElement) =>
    el.querySelector<HTMLElement>('.st-body-viewport .st-cell[data-st-col-id="name"]')!;

  it('closes the filter when focus moves to an element outside it', () => {
    const { el } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    expect(popover(el).contains(active())).toBe(true);
    const cell = bodyCell(el);
    cell.focus();
    expect(isOpen(el)).toBe(false);
    // Focus stays where it went
    expect(active()).toBe(cell);
    expect(expanded(trigger)).not.toBe('true');
  });

  it('stays open while focus moves between its own controls', () => {
    const { el } = setup();
    open(filterBtn(el, 'n'));
    popover(el).querySelector<HTMLButtonElement>('.st-btn-primary')!.focus();
    expect(isOpen(el)).toBe(true);
  });

  it('stays open when focus leaves for nothing (another window, a click on its padding)', () => {
    const { el } = setup();
    open(filterBtn(el, 'n'));
    active().blur();
    expect(isOpen(el)).toBe(true);
  });

  it('Tab past the last control closes the filter and returns focus to its button', () => {
    const { el } = setup();
    const trigger = filterBtn(el, 'name');
    open(trigger);
    const apply = popover(el).querySelector<HTMLButtonElement>('.st-btn-primary')!;
    apply.focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(filterBtn(el, 'name'));
    expect(expanded(filterBtn(el, 'name'))).not.toBe('true');
  });

  it('Shift+Tab before the first control closes the filter and returns focus', () => {
    const { el } = setup();
    const trigger = filterBtn(el, 'name');
    open(trigger);
    popover(el).querySelector<HTMLSelectElement>('select')!.focus();
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(filterBtn(el, 'name'));
  });

  it('Tab between its controls is left to the browser', () => {
    const { el } = setup();
    open(filterBtn(el, 'name'));
    expect(active().tagName).toBe('INPUT');
    expect(key('Tab').defaultPrevented).toBe(false);
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(isOpen(el)).toBe(true);
  });

  it('Tab past the column chooser’s last button closes it and returns focus', () => {
    const { el } = setup({ columnChooser: true });
    const trigger = el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!;
    open(trigger);
    popover(el).querySelector<HTMLButtonElement>('.st-btn-primary')!.focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(trigger);
  });

  it('keeps the column chooser open while its checkboxes hide and show columns', () => {
    const { el } = setup({ columnChooser: true });
    open(el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!);
    const cb = popover(el).querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    cb.focus();
    cb.click();
    expect(isOpen(el)).toBe(true);
    expect(active()).toBe(cb);
    expect(
      el.querySelector<HTMLButtonElement>('.st-column-chooser-btn')!.getAttribute('aria-expanded'),
    ).toBe('true');
    const showAll = popover(el).querySelector<HTMLButtonElement>('.st-btn:not(.st-btn-primary)')!;
    showAll.focus();
    showAll.click();
    expect(isOpen(el)).toBe(true);
    expect(popover(el).contains(active())).toBe(true);
  });

  it('Shift+Tab before the group bar’s add menu closes it and returns focus to +', () => {
    const { el } = setup({
      rowGroupPanelShow: 'always',
      columnDefs: [
        { field: 'name', enableRowGroup: true },
        { field: 'team', enableRowGroup: true },
      ],
    } as Partial<GridOptions<Row>>);
    const add = el.querySelector<HTMLButtonElement>('.st-group-bar-add')!;
    open(add);
    expect(active().textContent).toBe('Name');
    key('Tab', { shiftKey: true });
    expect(isOpen(el)).toBe(false);
    expect(active()).toBe(el.querySelector('.st-group-bar-add'));
  });

  it('with the native Popover API: closes when focus moves outside it', () => {
    stubNativePopover();
    const { el } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    expect(isOpen(el)).toBe(true);
    bodyCell(el).focus();
    expect(isOpen(el)).toBe(false);
    expect(expanded(trigger)).not.toBe('true');
  });
});

describe('popover closed by the browser', () => {
  const expanded = (btn: HTMLElement) => btn.getAttribute('aria-expanded');
  /** The browser hides the popover by itself (light dismiss, Escape), then fires 'toggle'. */
  const browserHide = (el: HTMLElement) => {
    delete popover(el).dataset.testOpen;
    popover(el).dispatchEvent(new Event('toggle'));
  };

  it('returns focus to the new button after a light dismiss of a re-anchored popover', () => {
    stubNativePopover();
    const { el, api } = setup();
    const trigger = menuBtn(el, 'n');
    open(trigger);
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    expect(trigger.isConnected).toBe(false);
    expect(popover(el).contains(active())).toBe(true);
    browserHide(el);
    expect(active()).toBe(menuBtn(el, 'n'));
    expect(expanded(menuBtn(el, 'n'))).not.toBe('true');
  });

  it('returns focus to the new filter button when the browser closes it with focus lost', () => {
    stubNativePopover();
    const { el, api } = setup();
    open(filterBtn(el, 'n'));
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    // A click on the popover's title drops focus to the body; then Escape
    active().blur();
    browserHide(el);
    expect(active()).toBe(filterBtn(el, 'n'));
  });

  it('leaves focus to the browser when the header was not built again', () => {
    stubNativePopover();
    const { el } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    // A click on nothing outside the popover: the browser drops focus to the body
    active().blur();
    browserHide(el);
    expect(active()).toBe(document.body);
    expect(expanded(trigger)).not.toBe('true');
  });

  it('returns focus to the header cell when the menu was opened with keys on it', () => {
    stubNativePopover();
    const { el, api } = setup();
    const cell = headerCell(el, 'n');
    cell.focus();
    key('ArrowDown', { altKey: true });
    expect(isOpen(el)).toBe(true);
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    browserHide(el);
    expect(active()).toBe(headerCell(el, 'n'));
  });

  it('leaves focus where it is when it is on an element outside the popover', () => {
    stubNativePopover();
    const { el, api } = setup();
    open(filterBtn(el, 'n'));
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    active().blur();
    const cell = el.querySelector<HTMLElement>('.st-body-viewport .st-cell')!;
    cell.focus();
    browserHide(el);
    expect(active()).toBe(cell);
  });

  it('forgets the trigger: a later toggle does not move focus again', () => {
    stubNativePopover();
    const { el, api } = setup();
    open(filterBtn(el, 'n'));
    api.setSortModel([{ colId: 'name', sort: 'asc' }]);
    active().blur();
    browserHide(el);
    const trigger = filterBtn(el, 'n');
    expect(active()).toBe(trigger);
    trigger.blur();
    popover(el).dispatchEvent(new Event('toggle'));
    expect(active()).toBe(document.body);
  });
});

describe('popover trigger open state on every close path', () => {
  const expanded = (btn: HTMLElement) => btn.getAttribute('aria-expanded');

  it('drops it when the column of the open filter goes away', () => {
    const { el, api } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    api.setColumnVisible('n', false);
    expect(isOpen(el)).toBe(false);
    expect(expanded(trigger)).not.toBe('true');
  });

  it('drops it from the previous button when another button opens the popover', () => {
    const { el } = setup();
    const first = menuBtn(el, 'n');
    open(first);
    const second = filterBtn(el, 'name');
    open(second);
    expect(expanded(first)).not.toBe('true');
    expect(expanded(second)).toBe('true');
  });

  it('drops it after Apply and Clear', () => {
    const { el } = setup();
    open(filterBtn(el, 'name'));
    popover(el).querySelector<HTMLButtonElement>('.st-btn-primary')!.click();
    expect(expanded(filterBtn(el, 'name'))).not.toBe('true');
    open(filterBtn(el, 'name'));
    popover(el).querySelector<HTMLButtonElement>('.st-btn:not(.st-btn-primary)')!.click();
    expect(expanded(filterBtn(el, 'name'))).not.toBe('true');
  });

  it('drops it when a press outside closes the popover (no native Popover API)', () => {
    const { el } = setup();
    const trigger = filterBtn(el, 'n');
    open(trigger);
    el.querySelector<HTMLElement>('.st-body-viewport')!.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true }),
    );
    expect(isOpen(el)).toBe(false);
    expect(expanded(trigger)).not.toBe('true');
  });
});
