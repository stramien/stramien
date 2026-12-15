import type { ChartOptions } from './types.js';

/** Two dates at the same time, or else the same value. */
function sameScalar(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
}

const isPlainObject = (o: unknown): o is Record<string, unknown> => {
  if (typeof o !== 'object' || o === null) return false;
  const proto = Object.getPrototypeOf(o);
  return proto === Object.prototype || proto === null;
};

/** Two items of an array option: the same, or plain objects with the same values. */
function sameItem(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => Object.hasOwn(b, k) && sameScalar(a[k], b[k]));
}

/**
 * The same value, or two arrays with the same items: an inline `values={['a']}` (React) or
 * `:values="['a']"` (Vue) is a new array on every render, but no change. Items that are plain
 * objects (series definitions, reference lines) are the same when their values are, a date
 * by its time; a function in them by identity, as a new formatter may format otherwise.
 */
export function sameOptionValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!sameItem(a[i], b[i])) return false;
  }
  return true;
}

/**
 * The options that differ between two renders, or `null` when none do. An option that is no
 * longer passed comes back as `undefined`, so that the chart drops it (`update()` merges).
 */
export function changedOptions<TData>(
  prev: ChartOptions<TData>,
  next: ChartOptions<TData>,
): Partial<ChartOptions<TData>> | null {
  const a = prev as Record<string, unknown>;
  const b = next as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  let any = false;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (sameOptionValue(a[key], b[key])) continue;
    changes[key] = b[key];
    any = true;
  }
  return any ? (changes as Partial<ChartOptions<TData>>) : null;
}
