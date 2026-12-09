/**
 * axe-core on the grid in its main configurations and states, in a real browser: the ARIA
 * structure (grid, rowgroup, row, gridcell), names, contrast and focusable scrollers. 0.21.0
 * broke `aria-required-children` for every grid without a unit test noticing.
 */
import '../../src/styles/st-grid.css';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import type { GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

type Row = Record<string, string | number>;

const columnDefs = [{ field: 'a' }, { field: 'b' }, { field: 'c' }];
const rowData: Row[] = Array.from({ length: 30 }, (_, i) => ({ a: `a${i % 3}`, b: i, c: `c${i}` }));

async function violations(options: GridOptions<Row>) {
  const host = document.createElement('div');
  host.style.width = '700px';
  host.style.height = '320px';
  const { el } = mountGrid<Row>(options, host);
  await new Promise((r) => setTimeout(r, 50));
  if (options.rowModelType === 'serverSide') {
    await expect.poll(() => el.querySelector('.st-overlay')?.textContent).toContain('Backend 503');
  }
  const result = await axe.run(el, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] },
  });
  return result.violations.map((v) => ({
    rule: v.id,
    nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary ?? ''}`),
  }));
}

const CASES: Record<string, GridOptions<Row>> = {
  'with rows': { rowData, columnDefs },
  'without rows': { rowData: [], columnDefs },
  'a search without matches': { rowData, columnDefs, quickFilterText: 'no such value' },
  loading: { rowData: [], columnDefs, loading: true, loadingSkeleton: false },
  'loading with skeleton rows': { rowData: [], columnDefs, loading: true, loadingSkeleton: true },
  'a load error': {
    columnDefs,
    rowModelType: 'serverSide',
    serverSideDatasource: {
      getRows: async () => {
        throw new Error('Backend 503');
      },
    },
  },
  'a pinned column': {
    rowData,
    columnDefs: [{ field: 'a', pinned: 'left' }, { field: 'b' }, { field: 'c', pinned: 'right' }],
  },
  'an empty grid with a pinned column': {
    rowData: [],
    columnDefs: [{ field: 'a', pinned: 'left' }, { field: 'b' }],
  },
  'row selection': { rowData, columnDefs, rowSelection: 'multiple' },
  'single row selection': { rowData, columnDefs, rowSelection: 'single' },
  'row numbers': { rowData, columnDefs, rowNumbers: true },
  'master detail': {
    rowData,
    columnDefs,
    masterDetail: true,
    detailCellRenderer: () => document.createTextNode('Detail'),
  },
  'row grouping': {
    rowData,
    columnDefs: [{ field: 'a', rowGroup: true }, { field: 'b' }, { field: 'c' }],
  },
};

/**
 * Rows over pinned zones are drawn as one element per zone, linked with aria-owns, which axe
 * does not follow: known failures until each row is one element.
 */
const PINNED_ZONES = new Set([
  'a pinned column',
  'row selection',
  'row numbers',
  'master detail',
  'row grouping',
]);

describe('axe', () => {
  for (const [name, options] of Object.entries(CASES)) {
    const test = PINNED_ZONES.has(name) ? it.fails : it;
    test(`finds no violations: ${name}`, async () => {
      expect(await violations(options)).toEqual([]);
    });
  }
});
