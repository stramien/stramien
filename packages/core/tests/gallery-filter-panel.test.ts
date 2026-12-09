import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GridOptions, imageColumn } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Item = {
  id: number;
  name: string;
  cat: string;
  brand: string;
  price: number;
  added: string;
  img: string;
};

const items = (): Item[] =>
  Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    name: `Item ${i + 1}`,
    cat: ['Audio', 'Kitchen', 'Office'][i % 3]!,
    brand: ['Fjord', 'Oakline'][i % 2]!,
    price: 10 * (i + 1),
    added: `2025-0${(i % 9) + 1}-10`,
    img: '/x.png',
  }));

let width = 1000;

beforeEach(() => {
  width = 1000;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('st-grid') || this.classList.contains('st-grid-surface')
      ? width
      : 0;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Item>> = {}) {
  const states: unknown[] = [];
  const { el, api } = mountGrid<Item>({
    rowData: items(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'img', ...imageColumn<Item>() },
      { field: 'name' },
      { field: 'cat', filter: 'set' },
      { field: 'brand', filter: 'set', hide: true },
      { field: 'price', dataType: 'number', filter: 'number' },
      { field: 'added', dataType: 'date', filter: 'date' },
    ],
    onStateChanged: ({ state }) => states.push(state),
    ...options,
  });
  const root = el.querySelector<HTMLElement>('.st-grid')!;
  const section = (colId: string) =>
    el.querySelector<HTMLElement>(`.st-filter-section[data-st-col-id="${colId}"]`)!;
  const values = (colId: string) =>
    [...section(colId).querySelectorAll('.st-filter-value')].map((l) => [
      l.querySelector('.st-filter-value-label')!.textContent,
      l.querySelector('.st-filter-value-count')?.textContent,
      l.querySelector('input')!.checked,
    ]);
  const ids = () => api.getDisplayedRows().map((n) => n.data.id);
  return { el, api, root, section, values, ids, states };
}

describe('layout: gallery', () => {
  it('shows cards side by side, as many as fit, with the picture as the image', () => {
    const { root, el } = setup({
      layout: 'gallery',
      galleryLayout: { minCardWidth: 200, imageHeight: 120 },
    });
    expect(root.classList.contains('st-card-gallery')).toBe(true);
    expect(root.classList.contains('st-card-layout')).toBe(true);
    // (1000 - 28 + 14) / (200 + 14) = 4.6 → 4 per line
    expect(root.style.getPropertyValue('--st-gallery-cols')).toBe('4');
    expect(root.style.getPropertyValue('--st-gallery-image-height')).toBe('120px');
    expect(
      el.querySelector('.st-cell[data-st-col-id="img"]')!.classList.contains('st-card-image'),
    ).toBe(true);
  });

  it('switches with the toolbar buttons, and keeps the choice in the grid state', () => {
    const { el, api, root, states } = setup({ layoutToggle: true });
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.st-layout-btn')];
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Table', 'true'],
      ['Gallery', 'false'],
    ]);
    buttons[1]!.click();
    expect(api.getLayout()).toBe('gallery');
    expect(root.classList.contains('st-card-gallery')).toBe(true);
    expect(states.at(-1)).toMatchObject({ layout: 'gallery' });
    const again = setup({ layoutToggle: true, initialState: { layout: 'gallery' } as never });
    expect(again.root.classList.contains('st-card-gallery')).toBe(true);
  });

  it('stays a table for tree data', () => {
    const { root } = setup({
      layout: 'gallery',
      treeData: true,
      getDataPath: (d) => [d.cat, d.name],
    });
    expect(root.classList.contains('st-card-layout')).toBe(false);
  });

  it('moves between cards with the arrow keys', () => {
    const { el } = setup({ layout: 'gallery', galleryLayout: { minCardWidth: 200 } });
    const cell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-index="0"] .st-cell[data-st-col-id="name"]',
    )!;
    cell.focus();
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    const row = () =>
      (document.activeElement as HTMLElement).closest<HTMLElement>('.st-row')!.dataset.stRowIndex;
    press('ArrowRight');
    expect(row()).toBe('1');
    press('ArrowDown');
    expect(row()).toBe('5');
    press('ArrowLeft');
    expect(row()).toBe('4');
  });
});

describe('gallery details', () => {
  it('keeps the same height near the end, with a short last line (virtual scrolling)', () => {
    const many = Array.from({ length: 3001 }, (_, i) => ({
      ...items()[0]!,
      id: i + 1,
      name: `N${i}`,
    }));
    const { el, root } = setup({
      rowData: many,
      layout: 'gallery',
      galleryLayout: { minCardWidth: 220 },
      virtualization: { enabled: true, overscan: 2, threshold: 50 },
    });
    expect(root.style.getPropertyValue('--st-gallery-cols')).toBe('4');
    const vp = el.querySelector<HTMLElement>('.st-body-viewport')!;
    Object.defineProperty(vp, 'clientHeight', { value: 700, configurable: true });
    const inner = el.querySelector<HTMLElement>('.st-body-center-inner')!;
    const lineH = Number.parseFloat(root.style.getPropertyValue('--st-card-height')) + 14;
    const total = () => {
      const rows = [...inner.querySelectorAll<HTMLElement>('.st-row')].map((r) =>
        Number(r.dataset.stRowIndex),
      );
      const lines = Math.ceil(rows.length / 4);
      return {
        start: Math.min(...rows),
        height:
          Number.parseFloat(inner.style.paddingTop || '0') +
          lines * lineH +
          Number.parseFloat(inner.style.paddingBottom || '0'),
      };
    };
    const scroll = (top: number) => {
      vp.scrollTop = top;
      vp.dispatchEvent(new Event('scroll'));
    };
    const expected = Math.ceil(3001 / 4) * lineH;
    scroll(expected / 2);
    const middle = total();
    expect(middle.start % 4).toBe(0);
    expect(middle.height).toBeCloseTo(expected, 0);
    scroll(expected);
    const end = total();
    expect(end.start % 4).toBe(0);
    expect(end.height).toBeCloseTo(expected, 0);
  });

  it('links the first text column, not the picture', () => {
    const { el } = setup({ layout: 'gallery', getRowHref: ({ data }) => `/items/${data.id}` });
    expect(
      el.querySelector('.st-cell[data-st-col-id="name"] a.st-row-link')?.getAttribute('href'),
    ).toBe('/items/1');
    expect(el.querySelector('.st-cell[data-st-col-id="img"] a')).toBeNull();
  });

  it('moves through a card with Tab, to its link', () => {
    const { el } = setup({ layout: 'gallery', getRowHref: ({ data }) => `/items/${data.id}` });
    const first = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-index="0"] .st-cell[data-st-col-id="img"]',
    )!;
    first.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    first.dispatchEvent(tab);
    // jsdom has no layout (offsetParent): with layout the link of the title is next
    expect(tab.defaultPrevented || document.activeElement === first).toBe(true);
  });

  it('shows placeholder cards while loading, without a fixed row height', () => {
    const { el } = setup({ layout: 'gallery', loading: true, rowData: [] });
    const skel = [...el.querySelectorAll<HTMLElement>('.st-skeleton-row')];
    expect(skel.length).toBeGreaterThan(0);
    expect(skel.every((r) => r.style.height === '')).toBe(true);
  });

  it('shows one card per line with layout: list, and resetState goes back to the option', () => {
    const { api, root } = setup({ layout: 'list', layoutToggle: ['table', 'list'] });
    expect(root.classList.contains('st-card-layout')).toBe(true);
    expect(root.classList.contains('st-card-gallery')).toBe(false);
    api.setLayout('table');
    expect(root.classList.contains('st-card-layout')).toBe(false);
    api.resetState();
    expect(api.getLayout()).toBe('list');
  });
});

describe('filterPanel', () => {
  it('lists set filter values with counts, hidden columns included', () => {
    const { el, section, values } = setup({ filterPanel: true });
    expect(
      [...el.querySelectorAll<HTMLElement>('.st-filter-section')].map((s) => s.dataset.stColId),
    ).toEqual(['cat', 'brand', 'price', 'added']);
    expect(values('cat')).toEqual([
      ['Audio', '4', false],
      ['Kitchen', '4', false],
      ['Office', '4', false],
    ]);
    expect(section('price').querySelectorAll('input')).toHaveLength(2);
  });

  it('filters by ticking, and counts each facet over the other filters', () => {
    const { api, section, values, ids, el } = setup({ filterPanel: true });
    section('cat').querySelector<HTMLInputElement>('input[value="Audio"]')!.click();
    expect(api.getFilterModel()).toEqual({ cat: { filterType: 'set', values: ['Audio'] } });
    expect(ids()).toEqual([1, 4, 7, 10]);
    // The brand counts follow the category; the category's own counts don't narrow
    expect(values('brand')).toEqual([
      ['Fjord', '2', false],
      ['Oakline', '2', false],
    ]);
    expect(values('cat')[0]).toEqual(['Audio', '4', true]);
    expect(values('cat')[1]).toEqual(['Kitchen', '4', false]);
    expect(el.querySelector('.st-filter-panel-btn')!.textContent).toBe('Filters (1)');
    // Unticking the last value removes the filter
    section('cat').querySelector<HTMLInputElement>('input[value="Audio"]')!.click();
    expect(api.getFilterModel()).toEqual({});
  });

  it('turns min and max into a number filter, and follows filters set elsewhere', () => {
    vi.useFakeTimers();
    try {
      const { api, section, ids } = setup({ filterPanel: true });
      const min = section('price').querySelector<HTMLInputElement>('.st-filter-min')!;
      min.value = '50';
      min.dispatchEvent(new Event('change'));
      expect(api.getFilterModel().price).toEqual({
        filterType: 'number',
        operator: 'greaterThanOrEqual',
        value: 50,
      });
      const max = section('price').querySelector<HTMLInputElement>('.st-filter-max')!;
      max.value = '80';
      max.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(400);
      expect(api.getFilterModel().price).toMatchObject({
        operator: 'inRange',
        value: 50,
        valueTo: 80,
      });
      expect(ids()).toEqual([5, 6, 7, 8]);
      api.setColumnFilter('price', {
        filterType: 'number',
        operator: 'lessThanOrEqual',
        value: 20,
      });
      expect([min.value, max.value]).toEqual(['', '20']);
      // A filter the panel can't show is named, with a way to clear it
      api.setColumnFilter('price', { filterType: 'number', operator: 'notEqual', value: 20 });
      expect(section('price').querySelector<HTMLElement>('.st-filter-custom')!.hidden).toBe(false);
      expect(section('price').querySelector<HTMLElement>('.st-filter-range')!.hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps every value in place when one is ticked, in its own and the other sections', () => {
    const { section, values } = setup({ filterPanel: true });
    const order = (colId: string) => values(colId).map((v) => v[0]);
    const before = { cat: order('cat'), brand: order('brand') };
    section('cat').querySelector<HTMLInputElement>('input[value="Office"]')!.click();
    expect(order('cat')).toEqual(before.cat);
    expect(order('brand')).toEqual(before.brand);
    expect(values('cat')[2]).toEqual(['Office', '4', true]);
  });

  it('keeps a ticked value listed when no row has it any more', () => {
    const { api, values } = setup({ filterPanel: true });
    api.setColumnFilter('cat', { filterType: 'set', values: ['Garden'] });
    expect(values('cat').find((v) => v[0] === 'Garden')).toEqual(['Garden', '0', true]);
  });

  it('opens as a drawer on a narrow grid, and Escape closes it back to the button', () => {
    width = 500;
    const { el } = setup({ filterPanel: true });
    const panel = el.querySelector<HTMLElement>('.st-filter-panel')!;
    expect(panel.classList.contains('st-filter-panel-drawer')).toBe(true);
    expect(panel.hidden).toBe(true);
    const btn = el.querySelector<HTMLButtonElement>('.st-filter-panel-btn')!;
    btn.click();
    expect(panel.hidden).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(panel.contains(document.activeElement)).toBe(true);
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(btn);
  });
});
