/**
 * The header button a popover hangs from stays shown while the popover is open, in a real
 * browser (`pnpm test:browser`). Focus and the pointer are then in the popover, which lives
 * outside the header cell, so neither :hover nor :focus-within of the header keeps the button
 * shown; its aria-expanded="true" does.
 */
import '../../src/styles/st-grid.css';
import { userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  amount: number;
}

const rowData: Row[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, amount: i * 10 }));

function makeHost(): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = '600px';
  host.style.height = '300px';
  return host;
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function setup() {
  const { el } = mountGrid<Row>(
    {
      rowData,
      columnDefs: [
        { field: 'id', width: 120 },
        { field: 'amount', width: 200, filter: 'number' },
      ],
    },
    makeHost(),
  );
  const header = () => q(el, '.st-header-cell[data-st-col-id="amount"]');
  const actions = () => q(header(), '.st-header-actions');
  const popover = () => q(el, '.st-popover:not(.st-context-menu)');
  const parking = () => q(el, '.st-body-viewport .st-cell[data-st-col-id="id"]');
  const shown = () => {
    const style = getComputedStyle(actions());
    return { opacity: style.opacity, position: style.position };
  };
  return { el, header, actions, popover, parking, shown };
}

describe('the header button of an open popover stays shown', () => {
  it('after a mouse open, once the pointer leaves the header', async () => {
    const { el, header, popover, parking, shown } = setup();
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);
    await userEvent.hover(header());
    await userEvent.click(q(header(), '.st-menu-btn'));
    expect(popover().matches(':popover-open')).toBe(true);
    // Into the menu: neither hover nor focus is on the header any more
    await userEvent.hover(q(popover(), '.st-menu-item'));
    expect(header().matches(':hover, :focus-within')).toBe(false);
    await expect.poll(shown).toEqual({ opacity: '1', position: 'static' });

    // A click on a body cell light-dismisses the menu: the button hides again
    await userEvent.click(parking());
    await expect.poll(() => popover().matches(':popover-open')).toBe(false);
    // Cleared by the 'toggle' event, a task of its own
    await expect.poll(() => q(header(), '.st-menu-btn').getAttribute('aria-expanded')).toBeNull();
    await expect.poll(shown).toEqual({ opacity: '0', position: 'absolute' });
  });

  it('after a keyboard open (Alt+ArrowDown on the header cell)', async () => {
    const { el, header, popover, parking, shown } = setup();
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);
    await userEvent.hover(parking());
    header().focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(popover().matches(':popover-open')).toBe(true);
    expect(popover().contains(document.activeElement)).toBe(true);
    await expect.poll(shown).toEqual({ opacity: '1', position: 'static' });
    // The menu hangs from the visible button: its top edge is at or below the button's bottom
    const btn = q(header(), '.st-menu-btn').getBoundingClientRect();
    expect(popover().getBoundingClientRect().top).toBeGreaterThanOrEqual(btn.bottom - 1);
  });

  it('for the funnel when the filter opens from the column menu', async () => {
    const { el, header, popover, parking, shown } = setup();
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBeGreaterThan(0);
    await userEvent.hover(header());
    await userEvent.click(q(header(), '.st-menu-btn'));
    const filterItem = [...popover().querySelectorAll<HTMLElement>('.st-menu-item')].find(
      (b) => b.textContent === 'Filter…',
    );
    if (!filterItem) throw new Error('No Filter… item');
    await userEvent.click(filterItem);
    await userEvent.hover(parking());
    expect(popover().getAttribute('role')).toBe('dialog');
    expect(q(header(), '.st-filter-btn').getAttribute('aria-expanded')).toBe('true');
    await expect.poll(shown).toEqual({ opacity: '1', position: 'static' });
  });
});
