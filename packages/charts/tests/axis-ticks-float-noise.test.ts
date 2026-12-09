import { afterEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/chart.js';
import { niceLinearScale } from '../src/scales/nice-scale.js';

// Review finding C98: when every value on a non-zero-anchored axis lies within a
// few ULPs of the others, the tick step falls below the float spacing at `min`,
// so `v += step` never advanced and the tick loop ran until a RangeError.
// A synchronous hang cannot be interrupted by the timeout, but the 1 s budget
// still marks a slow (looping) run as failed.

const CASES: Array<[label: string, lo: number, hi: number]> = [
  ['0.3 vs 0.1 + 0.2', 0.3, 0.1 + 0.2],
  ['1 vs 1 + 2^-52', 1, 1 + 2 ** -52],
  ['1e16 vs 1e16 + 2', 1e16, 1e16 + 2],
  ['2^60 vs 2^60 + 256', 2 ** 60, 2 ** 60 + 256],
  ['1000.5 vs 1000.5000000000001', 1000.5, 1000.5000000000001],
  ['-0.3 vs -(0.1 + 0.2)', -(0.1 + 0.2), -0.3],
];

function expectSaneScale(lo: number, hi: number, anchorZero: boolean) {
  const scale = niceLinearScale(lo, hi, 5, anchorZero);
  expect(scale.ticks.length).toBeGreaterThanOrEqual(2);
  expect(scale.ticks.length).toBeLessThanOrEqual(50);
  for (const t of scale.ticks) expect(Number.isFinite(t)).toBe(true);
  for (let i = 1; i < scale.ticks.length; i++) {
    expect(scale.ticks[i]!).toBeGreaterThan(scale.ticks[i - 1]!);
  }
  expect(scale.step).toBeGreaterThan(0);
  expect(scale.min).toBeLessThanOrEqual(Math.min(lo, hi));
  expect(scale.max).toBeGreaterThanOrEqual(Math.max(lo, hi));
  return scale;
}

describe('niceLinearScale with float-noise ranges (C98)', () => {
  for (const [label, lo, hi] of CASES) {
    it(`terminates with a padded axis for ${label}`, { timeout: 1000 }, () => {
      expectSaneScale(lo, hi, false);
    });
  }

  it('still produces the usual ticks for ordinary ranges', () => {
    expect(niceLinearScale(0, 100, 5, false).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceLinearScale(12, 94, 5, true).ticks).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceLinearScale(0.1, 0.3, 5, false).ticks).toEqual([0.1, 0.15, 0.2, 0.25, 0.3]);
  });

  it('pads an exactly equal range as before', () => {
    const scale = niceLinearScale(0.3, 0.3, 5, false);
    expect(scale.min).toBeLessThan(0.3);
    expect(scale.max).toBeGreaterThan(0.3);
  });

  it('never loops on non-finite or denormal extents', { timeout: 1000 }, () => {
    for (const [lo, hi] of [
      [0, Number.MIN_VALUE],
      [-Number.MAX_VALUE, Number.MAX_VALUE],
      [Number.NaN, 1],
      [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY],
    ] as const) {
      const scale = niceLinearScale(lo, hi, 5, false);
      expect(scale.ticks.length).toBeLessThanOrEqual(50);
    }
  });
});

describe('line chart with near-equal values (C98)', () => {
  const hosts: HTMLElement[] = [];
  afterEach(() => {
    for (const el of hosts.splice(0)) el.remove();
  });

  it('renders instead of hanging when avg(0.1, 0.2) sits next to 0.15', { timeout: 1000 }, () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const chart = createChart(el, {
      type: 'line',
      data: [
        { k: 'a', v: 0.1 },
        { k: 'a', v: 0.2 },
        { k: 'b', v: 0.15 },
      ],
      category: 'k',
      values: [{ field: 'v', aggFunc: 'avg' }],
    });
    expect(el.querySelector('svg')).not.toBeNull();
    chart.destroy();
  });
});
