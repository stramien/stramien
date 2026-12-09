import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Row = { id: number; name: string; score: number };

const rows = (): Row[] => [
  { id: 1, name: 'Ann', score: 30 },
  { id: 2, name: 'Bo', score: 10 },
  { id: 3, name: 'Cy', score: 20 },
];

let calls: { rowId: string; keyframes: Keyframe[] }[] = [];

beforeEach(() => {
  calls = [];
  // jsdom has no layout or Web Animations: a row's top follows its displayed index
  (Element.prototype as { animate?: unknown }).animate = function (
    this: HTMLElement,
    keyframes: Keyframe[],
  ) {
    calls.push({ rowId: this.dataset.stRowId ?? '', keyframes });
    return { cancel: () => {} } as unknown as Animation;
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const idx = Number((this as HTMLElement).dataset?.stRowIndex ?? 0);
    return {
      top: idx * 40,
      bottom: idx * 40 + 40,
      left: 0,
      right: 100,
      width: 100,
      height: 40,
    } as DOMRect;
  });
});

afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const { el, api } = mountGrid<Row>({
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name', pinned: 'left' },
      { field: 'score', dataType: 'number' },
    ],
    ...options,
  });
  return { el, api };
}

const shifts = () =>
  calls
    .filter((c) => 'transform' in c.keyframes[0]!)
    .map((c) => [c.rowId, c.keyframes[0]!.transform]);

describe('animateRows', () => {
  it('slides each row (in every zone) from its old place after a sort', () => {
    const { api } = setup();
    calls = [];
    api.setSortModel([{ colId: 'score', sort: 'asc' }]);
    // Bo 1→0, Cy 2→1, Ann 0→2; each row in two zones
    expect(shifts()).toEqual([
      ['2', 'translateY(40px)'],
      ['2', 'translateY(40px)'],
      ['3', 'translateY(40px)'],
      ['3', 'translateY(40px)'],
      ['1', 'translateY(-80px)'],
      ['1', 'translateY(-80px)'],
    ]);
  });

  it('fades in rows that come back after a filter, and moves the rest', () => {
    const { api } = setup();
    api.setQuickFilter('ann');
    calls = [];
    api.setQuickFilter('');
    const fades = calls.filter((c) => 'opacity' in c.keyframes[0]!).map((c) => c.rowId);
    expect(new Set(fades)).toEqual(new Set(['2', '3']));
  });

  it('does not animate scrolling, an unchanged order or with animateRows: false', () => {
    const { api } = setup();
    calls = [];
    api.refreshCells();
    api.setColumnWidth('name', 300);
    expect(shifts()).toEqual([]);
    const off = setup({ animateRows: false });
    calls = [];
    off.api.setSortModel([{ colId: 'score', sort: 'asc' }]);
    expect(calls).toEqual([]);
  });

  it('does not animate a page change, where no row stays', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `R${i}`, score: i }));
    const { api } = setup({ rowData: many, pagination: true, paginationPageSize: 5 });
    calls = [];
    api.goToPage(1);
    expect(calls).toEqual([]);
  });
});
