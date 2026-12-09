/**
 * A grid nested in another grid's detail row, in a real browser (`pnpm test:browser`). The
 * stylesheet's grid-state rules (page scroll, sticky header, density, card layout, narrow,
 * expand on row click, pinned-column shadows) style the grid that has the state, not a grid
 * nested in its detail rows. A nested default grid in a page-scrolling parent used to grow to
 * all its rows (overflow-y: visible), render every row and not scroll inside its host.
 * Each rule is checked three ways: the parent keeps it, a nested grid without the state does
 * not get it, and a nested grid with the state in a default parent does.
 */
import '../../src/styles/st-grid.css';
import { page } from '@vitest/browser/context';
import { afterEach, describe, expect, it } from 'vitest';
import type { ColDef, GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  name: string;
  city: string;
  amount: number;
}

const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  name: `Row ${i + 1}`,
  city: ['Amsterdam', 'Berlin', 'Lisbon'][i % 3] as string,
  amount: i * 10,
}));

const columnDefs: ColDef<Row>[] = [{ field: 'name' }, { field: 'city' }, { field: 'amount' }];

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

const css = (el: Element, pseudo?: string) => getComputedStyle(el, pseudo);

/**
 * An outer grid (5 rows, the first expanded) with a grid nested in its detail row. The nested
 * grid's host is 220px tall in a 240px detail row.
 */
async function mountNested(
  outer: Partial<GridOptions<Row>> = {},
  inner: Partial<GridOptions<Row>> = {},
  outerHostStyle: Partial<CSSStyleDeclaration> = {},
  innerHostStyle: Partial<CSSStyleDeclaration> = {},
) {
  const outerHost = document.createElement('div');
  Object.assign(outerHost.style, { width: '800px', ...outerHostStyle });
  const { api, el } = mountGrid<Row>(
    {
      rowData: rows.slice(0, 5),
      getRowId: ({ data }) => String(data.id),
      columnDefs,
      masterDetail: true,
      detailRowHeight: 240,
      detailCellRenderer: () => {
        const host = document.createElement('div');
        host.className = 'nested-host';
        Object.assign(host.style, { height: '220px', ...innerHostStyle });
        return host;
      },
      ...outer,
    },
    outerHost,
  );
  const outerRoot = q(el, '.st-grid');
  api.setRowExpanded('1', true);
  await expect.poll(() => el.querySelector('.nested-host')).not.toBeNull();
  const host = q<HTMLDivElement>(el, '.nested-host');
  const nested = mountGrid<Row>(
    { rowData: rows, getRowId: ({ data }) => String(data.id), columnDefs, ...inner },
    host,
  );
  const nestedRoot = q(host, '.st-grid');
  if (nested.api.getDisplayedRows().length > 0) {
    await expect.poll(() => nestedRoot.querySelector('.st-body-center .st-row')).not.toBeNull();
  }
  return { api, nestedApi: nested.api, outerRoot, nestedRoot };
}

describe('grid-state styles stop at a nested grid', () => {
  afterEach(async () => {
    window.scrollTo(0, 0);
    await page.viewport(1280, 800);
  });

  it('a nested grid in a page-scrolling parent scrolls its own rows', async () => {
    const { outerRoot, nestedRoot } = await mountNested({ heightMode: 'content' });
    expect(outerRoot.hasAttribute('data-st-page-scroll')).toBe(true);
    expect(nestedRoot.hasAttribute('data-st-page-scroll')).toBe(false);

    // The parent still grows with its rows
    const outerVp = q(outerRoot, ':scope > .st-main > .st-grid-surface > .st-body-viewport');
    expect(css(outerVp).overflowY).toBe('visible');
    expect(css(q(outerRoot, ':scope > .st-main > .st-grid-surface > .st-hscroll')).position).toBe(
      'sticky',
    );

    const vp = q(nestedRoot, '.st-body-viewport');
    expect(css(vp).overflowY).not.toBe('visible');
    expect(css(vp).flexGrow).toBe('1');
    expect(css(q(nestedRoot, '.st-hscroll')).position).not.toBe('sticky');
    expect(vp.clientHeight).toBeLessThanOrEqual(220);
    // Virtualized: a window of rows, not all 200
    expect(nestedRoot.querySelectorAll('.st-body-center .st-row').length).toBeLessThan(60);
    vp.scrollTop = 2000;
    expect(vp.scrollTop).toBeGreaterThan(1000);
    await expect
      .poll(() => nestedRoot.querySelector('.st-row[data-st-row-id="60"]'))
      .not.toBeNull();
  });

  it('an empty nested grid in a content-height parent gets no overlay min-height', async () => {
    const { outerRoot, nestedRoot } = await mountNested({ heightMode: 'content' }, { rowData: [] });
    expect(outerRoot.dataset.stHeight).toBe('content');
    await expect.poll(() => q(nestedRoot, '.st-overlay').hidden).toBe(false);
    // A default-height nested grid with no rows fills its host, without the 120px floor
    // meant for a content-height grid
    const nestedVp = q(nestedRoot, '.st-body-viewport');
    expect(css(nestedVp).minHeight).not.toBe('120px');

    // An empty content-height grid nested in a default parent keeps it
    const inverse = await mountNested(
      { maxHeight: '600px' },
      { heightMode: 'content', rowData: [] },
      {},
      { height: 'auto' },
    );
    await expect.poll(() => q(inverse.nestedRoot, '.st-overlay').hidden).toBe(false);
    expect(css(q(inverse.nestedRoot, '.st-body-viewport')).minHeight).toBe('120px');
  });

  it('a page-scrolling nested grid in a default parent grows with its rows', async () => {
    const { nestedRoot } = await mountNested(
      { maxHeight: '600px' },
      { heightMode: 'content', rowData: rows.slice(0, 20) },
      {},
      { height: 'auto' },
    );
    expect(nestedRoot.hasAttribute('data-st-page-scroll')).toBe(true);
    expect(css(q(nestedRoot, '.st-body-viewport')).overflowY).toBe('visible');
    expect(css(q(nestedRoot, '.st-hscroll')).position).toBe('sticky');
  });

  it('a sticky header stays with the grid that asked for it', async () => {
    const { outerRoot, nestedRoot } = await mountNested({
      heightMode: 'content',
      stickyHeader: true,
    });
    expect(
      css(q(outerRoot, ':scope > .st-main > .st-grid-surface > .st-header-stack')).position,
    ).toBe('sticky');
    const stack = q(nestedRoot, '.st-header-stack');
    expect(css(stack).position).toBe('static');
    expect(css(stack).display).toBe('contents');
    const cell = q(nestedRoot, '.st-body-viewport .st-cell');
    expect(css(cell).scrollMarginBottom).toBe('0px');

    const inverse = await mountNested(
      { maxHeight: '600px' },
      { heightMode: 'content', stickyHeader: true, rowData: rows.slice(0, 20) },
      {},
      { height: 'auto' },
    );
    expect(css(q(inverse.nestedRoot, '.st-header-stack')).position).toBe('sticky');
    expect(css(q(inverse.nestedRoot, '.st-body-viewport .st-cell')).scrollMarginBottom).toBe(
      '16px',
    );
  });

  it('compact density is the parent’s own', async () => {
    const { outerRoot, nestedRoot } = await mountNested(
      { density: 'compact', pagination: true, paginationPageSize: 5, maxHeight: '600px' },
      { pagination: true, paginationPageSize: 20 },
    );
    expect(outerRoot.dataset.stDensity).toBe('compact');
    expect(nestedRoot.hasAttribute('data-st-density')).toBe(false);
    expect(css(q(outerRoot, ':scope > .st-pagination')).paddingTop).toBe('5px');
    expect(css(q(outerRoot, ':scope > .st-pagination .st-page-btn')).height).toBe('24px');
    expect(css(q(nestedRoot, '.st-pagination')).paddingTop).toBe('7px');
    expect(css(q(nestedRoot, '.st-page-btn')).height).toBe('28px');

    const inverse = await mountNested(
      { maxHeight: '600px' },
      { density: 'compact', pagination: true, paginationPageSize: 20 },
    );
    expect(css(q(inverse.nestedRoot, '.st-pagination')).paddingTop).toBe('5px');
    expect(css(q(inverse.nestedRoot, '.st-page-btn')).height).toBe('24px');
  });

  it('a card layout parent leaves a nested table alone', async () => {
    const { outerRoot, nestedRoot } = await mountNested({ layout: 'list', maxHeight: '700px' }, {});
    expect(outerRoot.classList.contains('st-card-layout')).toBe(true);
    expect(nestedRoot.classList.contains('st-card-layout')).toBe(false);
    const outerRow = q(
      outerRoot,
      ':scope > .st-main > .st-grid-surface > .st-body-viewport .st-row',
    );
    expect(css(outerRow).display).toBe('grid');

    expect(css(q(nestedRoot, '.st-header-stack')).display).not.toBe('none');
    expect(css(q(nestedRoot, '.st-body-viewport .st-row')).display).not.toBe('grid');
    const cell = q(nestedRoot, '.st-body-viewport .st-cell');
    expect(css(cell).height).not.toBe('24px');

    const inverse = await mountNested({ maxHeight: '600px' }, { layout: 'list' });
    expect(inverse.nestedRoot.classList.contains('st-card-layout')).toBe(true);
    expect(css(q(inverse.nestedRoot, '.st-header-stack')).display).toBe('none');
    expect(css(q(inverse.nestedRoot, '.st-body-viewport .st-row')).display).toBe('grid');
  });

  it('expand on row click gives only the parent’s rows the pointer', async () => {
    const { outerRoot, nestedRoot } = await mountNested(
      { expandOnRowClick: true, maxHeight: '600px' },
      {},
    );
    expect(outerRoot.classList.contains('st-expand-on-row-click')).toBe(true);
    const outerRow = q(
      outerRoot,
      ':scope > .st-main > .st-grid-surface > .st-body-viewport .st-row',
    );
    expect(css(outerRow).cursor).toBe('pointer');
    expect(css(q(nestedRoot, '.st-body-viewport .st-row')).cursor).not.toBe('pointer');

    const inverse = await mountNested(
      { maxHeight: '600px' },
      { masterDetail: true, expandOnRowClick: true },
    );
    expect(inverse.nestedRoot.classList.contains('st-expand-on-row-click')).toBe(true);
    expect(css(q(inverse.nestedRoot, '.st-body-viewport .st-row')).cursor).toBe('pointer');
  });

  it('a narrow parent leaves a wide nested grid alone', async () => {
    const { outerRoot, nestedRoot } = await mountNested(
      { pagination: true, paginationPageSize: 5, maxHeight: '600px' },
      { pagination: true, paginationPageSize: 20 },
      { width: '500px' },
      { width: '760px' },
    );
    await expect.poll(() => outerRoot.classList.contains('st-narrow')).toBe(true);
    expect(nestedRoot.classList.contains('st-narrow')).toBe(false);
    expect(css(q(outerRoot, ':scope > .st-pagination')).paddingTop).toBe('8px');
    expect(css(q(nestedRoot, '.st-pagination')).paddingTop).toBe('7px');

    const inverse = await mountNested(
      { maxHeight: '600px' },
      { pagination: true, paginationPageSize: 20 },
      {},
      { width: '400px' },
    );
    await expect.poll(() => inverse.nestedRoot.classList.contains('st-narrow')).toBe(true);
    expect(css(q(inverse.nestedRoot, '.st-pagination')).paddingTop).toBe('8px');
  });

  it('a parent scrolled sideways shadows only its own pinned columns', async () => {
    const wide: ColDef<Row>[] = [
      { field: 'name', pinned: 'left', width: 120 },
      { field: 'city', width: 400 },
      { field: 'amount', width: 400 },
    ];
    const { outerRoot, nestedRoot } = await mountNested(
      { columnDefs: wide, maxHeight: '600px' },
      { columnDefs: wide },
      { width: '600px' },
      { width: '560px' },
    );
    const outerCenter = q(
      outerRoot,
      ':scope > .st-main > .st-grid-surface > .st-body-viewport > .st-body-center',
    );
    outerCenter.scrollLeft = 200;
    await expect.poll(() => outerRoot.classList.contains('st-scrolled-left')).toBe(true);
    expect(nestedRoot.classList.contains('st-scrolled-left')).toBe(false);

    const outerLeft = q(
      outerRoot,
      ':scope > .st-main > .st-grid-surface > .st-body-viewport > .st-body-center .st-row-pinned-left',
    );
    expect(css(outerLeft, '::after').content).not.toBe('none');
    expect(css(q(nestedRoot, '.st-row-pinned-left'), '::after').content).toBe('none');
    expect(css(q(nestedRoot, '.st-header-root .st-zone-left'), '::after').content).toBe('none');

    const nestedCenter = q(nestedRoot, '.st-body-center');
    nestedCenter.scrollLeft = 200;
    await expect.poll(() => nestedRoot.classList.contains('st-scrolled-left')).toBe(true);
    expect(css(q(nestedRoot, '.st-row-pinned-left'), '::after').content).not.toBe('none');
    expect(css(q(nestedRoot, '.st-header-root .st-zone-left'), '::after').content).not.toBe('none');
  });
});
