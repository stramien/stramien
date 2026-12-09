import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaginationState } from '../src/api/types.js';
import type { LocaleTextKey, LocaleTextParams } from '../src/i18n/locale-text.js';
import { type PaginationDeps, PaginationView } from '../src/renderer/pagination-view.js';

/** PaginationView on its own, with stub deps: no grid, no createGrid. */

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function page(overrides: Partial<PaginationState> = {}): PaginationState {
  return {
    enabled: true,
    currentPage: 0,
    pageSize: 10,
    totalRows: 35,
    totalPages: 4,
    startRow: 1,
    endRow: 10,
    ...overrides,
  };
}

function setup(initial: Partial<PaginationState> = {}, sizes: number[] | false = false) {
  const el = document.createElement('div');
  el.hidden = true;
  document.body.appendChild(el);
  hosts.push(el);
  const live = { state: page(initial), sizes, prefix: '' };
  const deps: PaginationDeps = {
    el,
    t: (key: LocaleTextKey, params?: LocaleTextParams) =>
      `${live.prefix}${key}${params ? JSON.stringify(params) : ''}`,
    getPaginationState: vi.fn(() => live.state),
    getPageSizeSelector: vi.fn(() => live.sizes),
    onGoToPage: vi.fn(),
    onSetPageSize: vi.fn(),
  };
  const view = new PaginationView(deps);
  const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('.st-page-btn')];
  const select = () => el.querySelector<HTMLSelectElement>('.st-page-size-select');
  const spans = () => [...el.querySelectorAll<HTMLSpanElement>('span')];
  return { el, live, deps, view, buttons, select, spans };
}

describe('PaginationView', () => {
  it('stays hidden and empty while pagination is off', () => {
    const { el, view } = setup({ enabled: false });
    view.render();
    expect(el.hidden).toBe(true);
    expect(el.childElementCount).toBe(0);
  });

  it('shows the range, the page text and four buttons', () => {
    const { el, view, buttons, spans, select } = setup();
    view.render();
    expect(el.hidden).toBe(false);
    expect(spans()[0]?.textContent).toBe('pageRange{"start":"1","end":"10","total":"35"}');
    expect(spans()[1]?.textContent).toBe('pageOf{"page":1,"total":4}');
    expect(buttons().map((b) => b.getAttribute('aria-label'))).toEqual([
      'firstPage',
      'previousPage',
      'nextPage',
      'lastPage',
    ]);
    expect(buttons().map((b) => b.disabled)).toEqual([true, true, false, false]);
    expect(select()).toBeNull();
  });

  it('updates in place: a second render keeps the same nodes', () => {
    const { live, view, buttons, spans } = setup();
    view.render();
    const before = [...buttons(), ...spans()];
    live.state = page({ currentPage: 3, startRow: 31, endRow: 35 });
    view.render();
    expect([...buttons(), ...spans()]).toEqual(before);
    expect(spans()[1]?.textContent).toBe('pageOf{"page":4,"total":4}');
    expect(buttons().map((b) => b.disabled)).toEqual([false, false, true, true]);
  });

  it('shows zero rows and disables every button without pages', () => {
    const { view, buttons, spans } = setup({
      totalRows: 0,
      totalPages: 0,
      startRow: 0,
      endRow: 0,
    });
    view.render();
    expect(spans()[0]?.textContent).toBe('rowCount{"count":0}');
    expect(spans()[1]?.textContent).toBe('pageOf{"page":0,"total":0}');
    expect(buttons().every((b) => b.disabled)).toBe(true);
  });

  it('the buttons read the page at click time', () => {
    const { live, deps, view, buttons } = setup({ currentPage: 1 });
    view.render();
    live.state = page({ currentPage: 2 });
    const [first, prev, next, last] = buttons();
    first!.click();
    prev!.click();
    next!.click();
    last!.click();
    expect(vi.mocked(deps.onGoToPage).mock.calls).toEqual([[0], [1], [3], [3]]);
  });

  it('adds the current page size to the selector in order and reports a change', () => {
    const { deps, view, select } = setup({ pageSize: 15 }, [10, 20, 50]);
    view.render();
    const sel = select()!;
    expect([...sel.options].map((o) => o.value)).toEqual(['10', '15', '20', '50']);
    expect(sel.value).toBe('15');
    expect(sel.getAttribute('aria-label')).toBe('rowsPerPage');
    sel.value = '50';
    sel.dispatchEvent(new Event('change'));
    expect(deps.onSetPageSize).toHaveBeenCalledWith(50);
  });

  it('builds again when the page-size selector comes or goes', () => {
    const { live, view, select } = setup({}, [10, 20]);
    view.render();
    expect(select()).not.toBeNull();
    live.sizes = false;
    view.render();
    expect(select()).toBeNull();
    live.sizes = [10, 25];
    view.render();
    expect([...select()!.options].map((o) => o.value)).toEqual(['10', '25']);
  });

  it('keeps the selector value while it has focus', () => {
    const { live, view, select } = setup({}, [10, 20]);
    view.render();
    const sel = select()!;
    sel.focus();
    live.state = page({ pageSize: 20 });
    view.render();
    expect(select()).toBe(sel);
    expect(sel.value).toBe('10');
  });

  it('reset() builds the labels again on the next render', () => {
    const { live, view, buttons } = setup();
    view.render();
    const before = buttons();
    live.prefix = 'nl:';
    view.reset();
    view.render();
    expect(buttons()[0]).not.toBe(before[0]);
    expect(buttons()[0]?.getAttribute('aria-label')).toBe('nl:firstPage');
  });

  it('destroy() leaves the DOM to the grid and builds afresh if rendered again', () => {
    const { el, view, buttons } = setup();
    view.render();
    const before = buttons();
    view.destroy();
    expect(el.childElementCount).toBe(2);
    view.render();
    expect(buttons()[0]).not.toBe(before[0]);
  });
});
