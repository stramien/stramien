import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';
import { grid } from './fixtures/device-tree.js';
import { hosts, makeRows, ROW_HEIGHT, type Row, setup } from './fixtures/virtual-rows.js';

// The viewport: the scroll space and scroll API, and the height modes with page scrolling and
// the sticky header.

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getRowHeight', () => {
  const tall = (r: Row) => (r.id % 10 === 0 ? 120 : undefined);

  it('sizes each row from its data', () => {
    const { el } = setup({ getRowHeight: ({ data }) => tall(data) });
    const row = (id: number) =>
      el.querySelector<HTMLElement>(`.st-body-center-inner .st-row[data-st-row-id="${id}"]`)!;
    expect(row(0).style.getPropertyValue('--st-row-height')).toBe('120px');
    expect(row(1).style.getPropertyValue('--st-row-height')).toBe('');
  });

  it('counts the heights in the scroll space and the scroll positions', () => {
    const { el, api, viewport } = setup({ getRowHeight: ({ data }) => tall(data) });
    const center = el.querySelector('.st-body-center-inner') as HTMLElement;
    const rendered = center.querySelectorAll('.st-row').length;
    const pad = Number.parseFloat(center.style.paddingBottom);
    // 100 rows of 120px and 900 of 40px in all; the rendered ones are not in the padding
    const renderedHeight = [...center.querySelectorAll<HTMLElement>('.st-row')].reduce(
      (sum, r) => sum + (Number(r.dataset.stRowId) % 10 === 0 ? 120 : 40),
      0,
    );
    expect(rendered).toBeGreaterThan(0);
    expect(pad + renderedHeight).toBe(100 * 120 + 900 * 40);
    // Row 20 starts after rows 0 and 10 (120px each) and 18 rows of 40px
    expect(api.ensureRowVisible('20', 'start')).toBe(true);
    expect(viewport.scrollTop).toBe(2 * 120 + 18 * 40);
  });

  it('uses rowHeight for undefined, zero and invalid results', () => {
    const { el } = setup({
      rowData: makeRows(3),
      getRowHeight: ({ data }) => [undefined, 0, Number.NaN][data.id],
    });
    for (const r of el.querySelectorAll<HTMLElement>('.st-body-center-inner .st-row')) {
      expect(r.style.getPropertyValue('--st-row-height')).toBe('');
    }
  });
});

describe('scroll API', () => {
  it('scrolls a row into view, aligned as asked', () => {
    const { api, viewport, renderedIds } = setup();
    expect(api.ensureRowVisible('500')).toBe(true);
    // auto: scrolled just far enough to show the row at the bottom
    expect(viewport.scrollTop).toBe(501 * ROW_HEIGHT - 400);
    expect(renderedIds()).toContain('500');
    api.ensureRowVisible('500', 'start');
    expect(viewport.scrollTop).toBe(500 * ROW_HEIGHT);
    api.ensureRowVisible('500', 'center');
    expect(viewport.scrollTop).toBe(500 * ROW_HEIGHT + 20 - 200);
    api.ensureRowVisible('500', 'end');
    expect(viewport.scrollTop).toBe(501 * ROW_HEIGHT - 400);
  });

  it('does not scroll for auto when the row is already in view', () => {
    const { api, viewport, scrollTo } = setup();
    scrollTo(4000);
    expect(api.ensureRowVisible('103')).toBe(true);
    expect(viewport.scrollTop).toBe(4000);
  });

  it('clamps at the end and reports rows that are not displayed', () => {
    const { api, viewport } = setup({
      columnDefs: [{ field: 'name', filter: 'text' }, { field: 'n' }],
    });
    api.ensureRowVisible('999', 'start');
    expect(viewport.scrollTop).toBe(1000 * ROW_HEIGHT - 400);
    expect(api.ensureRowVisible('nope')).toBe(false);
    expect(api.ensureIndexVisible(1000)).toBe(false);
    api.setFilterModel({ name: { filterType: 'text', operator: 'equals', value: 'Row 5' } });
    expect(api.ensureRowVisible('6')).toBe(false);
  });

  it('moves to the page of the row first', () => {
    const { api, renderedIds } = setup({ pagination: true, paginationPageSize: 100 });
    expect(api.ensureIndexVisible(250)).toBe(true);
    expect(api.getPaginationState().currentPage).toBe(2);
    expect(renderedIds()).toContain('250');
    expect(api.ensureRowVisible('42', 'start')).toBe(true);
    expect(api.getPaginationState().currentPage).toBe(0);
    expect(renderedIds()).toContain('42');
  });

  it('reads and restores the scroll position', () => {
    const { api, renderedIds, scrollTo } = setup();
    scrollTo(8000);
    expect(api.getScrollPosition()).toEqual({ top: 8000, left: 0 });
    scrollTo(0);
    api.setScrollPosition({ top: 8000 });
    expect(api.getScrollPosition().top).toBe(8000);
    expect(renderedIds()).toContain('200');
  });
});

describe('sticky header in a padded scroll container', () => {
  it("counts the container's top padding into the sticky offset", () => {
    const container = document.createElement('div');
    container.style.overflowY = 'auto';
    container.style.paddingTop = '40px';
    const el = document.createElement('div');
    container.appendChild(el);
    document.body.appendChild(container);
    hosts.push(container);
    const api = createGrid<Row>(el, {
      columnDefs: [{ field: 'name' }],
      rowData: makeRows(5),
      heightMode: 'content',
    });
    const root = el.querySelector<HTMLElement>('.st-grid')!;
    expect(root.style.getPropertyValue('--st-sticky-inset')).toBe('40px');
    api.updateOptions({ stickyHeader: false });
    expect(root.style.getPropertyValue('--st-sticky-inset')).toBe('');
  });
});

describe('layout options', () => {
  it('set the content-height, page-scroll and sticky attributes', () => {
    const { el, api } = grid({ heightMode: 'content', stickyHeader: { top: '48px' } });
    const root = el.querySelector<HTMLElement>('.st-grid')!;
    expect(root.dataset.stHeight).toBe('content');
    expect(root.hasAttribute('data-st-page-scroll')).toBe(true);
    expect(root.hasAttribute('data-st-sticky')).toBe(true);
    expect(root.style.getPropertyValue('--st-sticky-top')).toBe('48px');
    // The header rows sit in one sticky block
    const stack = root.querySelector('.st-header-stack')!;
    expect(stack.querySelector('.st-header-root')).not.toBeNull();
    expect(stack.querySelector('.st-floating-root')).not.toBeNull();

    api.updateOptions({ maxHeight: '400px' });
    expect(root.style.maxHeight).toBe('400px');
    expect(root.hasAttribute('data-st-page-scroll')).toBe(false);
    expect(root.hasAttribute('data-st-sticky')).toBe(false);

    api.updateOptions({ heightMode: 'fill', maxHeight: undefined });
    expect(root.dataset.stHeight).toBeUndefined();
    expect(root.style.maxHeight).toBe('');
    api.destroy();
  });

  it('listen to page scrolling only in page-scroll mode, and stop on destroy', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { api } = grid({ heightMode: 'content' });
    expect(add.mock.calls.some(([type]) => type === 'scroll')).toBe(true);
    api.destroy();
    expect(remove.mock.calls.some(([type]) => type === 'scroll')).toBe(true);
    add.mockRestore();
    remove.mockRestore();
  });

  it('supports the comfortable density', () => {
    const { el, api } = grid({ density: 'comfortable' });
    expect(el.querySelector<HTMLElement>('.st-grid')!.dataset.stDensity).toBe('comfortable');
    api.destroy();
  });
});
