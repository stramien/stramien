/**
 * The fill handle's values. `source` is the selected cells of one column (or row), read in
 * the fill direction: top to bottom when filling down, bottom to top when filling up. Returns
 * `count` values for the new cells, nearest first.
 *
 * - Two or more numbers with a constant step continue the series, rounded to the source's
 *   decimals. Dates (`Date` or `YYYY-MM-DD` text) with a constant step in days do the same.
 * - A single number is copied; with `alt` it counts up by one (down when filling up / left,
 *   as the source order already reverses the direction).
 * - With `alt`, a series is copied instead. Anything else repeats the source in order.
 */
export function fillSeries(
  source: readonly unknown[],
  count: number,
  options: { alt?: boolean } = {},
): unknown[] {
  const n = source.length;
  if (count <= 0 || n === 0) return [];
  const repeat = () => Array.from({ length: count }, (_, i) => source[i % n]);

  if (source.every(isFiniteNumber)) {
    const nums = source as number[];
    let step: number | null = null;
    if (n === 1) step = options.alt ? 1 : null;
    else if (!options.alt) step = constantStep(nums);
    if (step === null) return repeat();
    // Loops, not Math.max(...): a spread overflows on a source of ~120k cells
    const decimals = nums.reduce((most, v) => Math.max(most, decimalPlaces(v)), 0);
    const last = nums[n - 1]!;
    return Array.from({ length: count }, (_, i) => round(last + step! * (i + 1), decimals));
  }

  const days = source.map(dayNumber);
  if (n >= 2 && !options.alt && days.every((d): d is number => d !== null)) {
    const step = constantStep(days);
    if (step !== null && Number.isInteger(step)) {
      const last = days[n - 1]!;
      const asDate = source[n - 1] instanceof Date;
      return Array.from({ length: count }, (_, i) => {
        const utc = new Date((last + step * (i + 1)) * DAY_MS);
        return asDate
          ? new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate())
          : utc.toISOString().slice(0, 10);
      });
    }
  }
  return repeat();
}

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Days since 1970-01-01 (UTC) of a date-only value, or null. */
function dayNumber(v: unknown): number | null {
  if (v instanceof Date) {
    const t = v.getTime();
    if (!Number.isFinite(t)) return null;
    // A local date at midnight is the calendar day the user sees
    return Math.round(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) / DAY_MS);
  }
  if (typeof v !== 'string') return null;
  const m = ISO_DATE.exec(v);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? Math.round(t / DAY_MS) : null;
}

/** The difference between neighbours when it is the same everywhere, else null. */
function constantStep(values: readonly number[]): number | null {
  const step = values[1]! - values[0]!;
  const tolerance = 1e-9 * values.reduce((most, v) => Math.max(most, Math.abs(v)), 1);
  for (let i = 2; i < values.length; i++) {
    if (Math.abs(values[i]! - values[i - 1]! - step) > tolerance) return null;
  }
  return step;
}

function decimalPlaces(v: number): number {
  if (Number.isInteger(v)) return 0;
  const text = String(v);
  const e = text.indexOf('e-');
  if (e !== -1) return Number(text.slice(e + 2));
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : Math.min(10, text.length - dot - 1);
}

function round(v: number, decimals: number): number {
  return Number(v.toFixed(Math.min(decimals, 10)));
}
