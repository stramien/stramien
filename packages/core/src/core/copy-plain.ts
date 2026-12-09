import type { FilterModel } from '../api/types.js';
import { normalizeFilterModel } from '../pipeline/filter-engine.js';

/**
 * A copy of plain objects and arrays, nested ones too; other values (dates, class instances)
 * are kept as they are. The grid copies sort and filter models it takes and hands out, so that
 * an app changing its copy in place cannot change the grid's model behind its back.
 */
export function copyPlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copyPlain) as T;
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = copyPlain(v);
      return out as T;
    }
  }
  return value;
}

/** A copy of a filter model with every column filter normalised (see normalizeFilterModel). */
export function normalizeFilters(model: FilterModel): FilterModel {
  const out: FilterModel = {};
  for (const [colId, m] of Object.entries(model)) {
    if (m) out[colId] = normalizeFilterModel(copyPlain(m));
  }
  return out;
}
