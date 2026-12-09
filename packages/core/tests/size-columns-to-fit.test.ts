import { afterEach, describe, expect, it } from 'vitest';
import { distributeWidths } from '../src/columns/column-controller.js';
import { createGrid } from '../src/index.js';

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('distributeWidths', () => {
  it('fills the space exactly, in proportion', () => {
    const w = distributeWidths(
      [
        { weight: 100, min: 10, max: 1000 },
        { weight: 200, min: 10, max: 1000 },
        { weight: 100, min: 10, max: 1000 },
      ],
      601,
    );
    expect(sum(w)).toBe(601);
    expect(w[1]).toBeGreaterThan(w[0]!);
  });

  it('takes the width a minimum adds back from the other columns', () => {
    // Shrinking to 300 would make the small column 30, below its minimum of 64
    const w = distributeWidths(
      [
        { weight: 100, min: 64, max: 1000 },
        { weight: 450, min: 64, max: 1000 },
        { weight: 450, min: 64, max: 1000 },
      ],
      300,
    );
    expect(w[0]).toBe(64);
    expect(sum(w)).toBe(300);
  });

  it('respects maximums and gives their space to the others', () => {
    const w = distributeWidths(
      [
        { weight: 100, min: 10, max: 120 },
        { weight: 100, min: 10, max: 1000 },
      ],
      1000,
    );
    expect(w).toEqual([120, 880]);
  });

  it('changes nothing when the columns already fit', () => {
    const cols = [65, 175, 90, 130, 64, 101].map((weight) => ({ weight, min: 64, max: 2000 }));
    const total = sum(cols.map((c) => c.weight));
    expect(distributeWidths(cols, total)).toEqual(cols.map((c) => c.weight));
  });

  it('ends at the minimums when they do not fit', () => {
    const w = distributeWidths(
      [
        { weight: 1, min: 64, max: 1000 },
        { weight: 1, min: 64, max: 1000 },
      ],
      100,
    );
    expect(w).toEqual([64, 64]);
  });
});

describe('sizeColumnsToFit', () => {
  let hosts: HTMLElement[] = [];
  afterEach(() => {
    for (const h of hosts) h.remove();
    hosts = [];
  });

  it('fits in one go, leaving out the pinned zone border, and is stable', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const widths = [65, 175, 90, 130, 80, 150, 120, 100, 175, 70, 110];
    const api = createGrid<Record<string, unknown>>(el, {
      rowData: [{ id: 1 }],
      columnDefs: [
        { field: 'thingId', pinned: 'left', width: 320 },
        ...widths.map((width, i) => ({ field: `c${i}`, width })),
      ],
      rowSelection: 'multiple',
      masterDetail: true,
      detailCellRenderer: () => 'detail',
    });
    // A 1400px scroller: the rows' pinned segments (their columns plus a 1px border) stick to
    // its side, and the columns fit in what that border leaves
    const center = el.querySelector('.st-body-center') as HTMLElement;
    Object.defineProperty(center, 'clientWidth', { get: () => 1400, configurable: true });
    const target = 1400 - 1;

    api.sizeColumnsToFit();
    const after = api.getColumns().filter((c) => !c.hide);
    expect(sum(after.map((c) => c.width))).toBe(target);

    const first = after.map((c) => c.width);
    api.sizeColumnsToFit();
    expect(
      api
        .getColumns()
        .filter((c) => !c.hide)
        .map((c) => c.width),
    ).toEqual(first);
  });
});
