/**
 * A chart of plain `data` labels a `Date` category by its local calendar day, as the grid does
 * (`formatLocalDate`). Run in a time zone east of UTC, where a local-midnight Date's UTC day is
 * the day before.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { extractChartModel } from '../src/data/extract.js';
import { DEFAULT_CHART_LOCALE_TEXT } from '../src/i18n.js';

const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Europe/Amsterdam';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

describe('date categories of plain data', () => {
  it('runs east of UTC', () => {
    // Local midnight of 1 March is 23:00 UTC on 28 February here
    expect(new Date(2026, 2, 1).toISOString().slice(0, 10)).toBe('2026-02-28');
  });

  it('labels a local-midnight Date with its local day', () => {
    const model = extractChartModel(
      {
        data: [
          { day: new Date(2026, 2, 1), completions: 4 },
          { day: new Date(2026, 2, 2), completions: 7 },
        ],
        category: 'day',
        values: ['completions'],
        type: 'line',
      },
      DEFAULT_CHART_LOCALE_TEXT,
    );
    expect(model.categories).toEqual(['2026-03-01', '2026-03-02']);
  });

  it('leaves an invalid Date blank instead of throwing', () => {
    expect(() =>
      extractChartModel(
        {
          data: [{ day: new Date(Number.NaN), completions: 1 }],
          category: 'day',
          values: ['completions'],
          type: 'line',
        },
        DEFAULT_CHART_LOCALE_TEXT,
      ),
    ).not.toThrow();
  });
});
