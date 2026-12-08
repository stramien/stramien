import type { ChartOptions } from './types.js';

/**
 * The same value, or two arrays with the same items: an inline `values={['a']}` (React) or
 * `:values="['a']"` (Vue) is a new array on every render, but no change.
 */
export function sameOptionValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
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
