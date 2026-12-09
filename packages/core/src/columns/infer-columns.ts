import type { CellRendererParams, ColDef, ColumnDefItem } from '../api/types.js';
import { markAverageInput } from '../values/cell-value.js';
import { isSafeNavigationUrl } from '../values/url-safety.js';
import {
  booleanColumn,
  markVanillaRenderer,
  relativeTimeColumn,
  sparklineColumn,
} from './column-types.js';

export interface InferColumnDefsOptions {
  /** Rows looked at to pick column types (default 100). */
  sampleSize?: number;
  /**
   * Text columns with at most this many distinct values in the sample get a set filter
   * (a checklist of values) instead of a text filter. Default 12.
   */
  setFilterMaxValues?: number;
}

type Kind = 'number' | 'boolean' | 'date' | 'dateTime' | 'url' | 'numberArray' | 'array' | 'text';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
const URL_RE = /^https?:\/\/[^\s]+$/i;
/** Keys that field paths refuse (see `setFieldValue`), so they never become columns. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Whether a field holds identifiers, which read as numbers but are not quantities: `id` (any
 * case), or a name ending in `Id`, `ID`, `_id` or `_ID` (`customerId`, `order_id`), judged by
 * the leaf of a dotted field. `paid` and `valid` are not identifiers.
 */
function isIdField(field: string): boolean {
  const leaf = field.slice(field.lastIndexOf('.') + 1);
  return /^id$/i.test(leaf) || /(?:[a-z\d](?:Id|ID)|_(?:id|ID))$/.test(leaf);
}

/**
 * Identifiers show as typed (`12345`, not `12,345`): any `valueFormatter` opts a number column
 * out of the implicit number format. Averages reach it rounded to two decimals (`2.33`).
 */
const plainValue = markAverageInput(
  ({ value }: { value: unknown }): string =>
    value === null || value === undefined ? '' : String(value),
  'rounded',
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function kindOf(value: unknown): Kind {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (value instanceof Date) return 'dateTime';
  if (Array.isArray(value)) {
    return value.length > 0 && value.every((v) => typeof v === 'number') ? 'numberArray' : 'array';
  }
  if (typeof value === 'string') {
    if (DATE_ONLY.test(value)) return 'date';
    if (DATE_TIME.test(value) && !Number.isNaN(Date.parse(value))) return 'dateTime';
    if (URL_RE.test(value)) return 'url';
  }
  return 'text';
}

/** Opens http(s) links in a new tab; anything else (never a `javascript:` URL) is text. */
const linkRenderer = markVanillaRenderer(({ value }: CellRendererParams<unknown, unknown>) => {
  const href =
    typeof value === 'string' && URL_RE.test(value) && isSafeNavigationUrl(value) ? value : null;
  if (!href) return value == null ? '' : String(value);
  const a = document.createElement('a');
  a.className = 'st-cell-value st-cell-link';
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = href.replace(/^https?:\/\//i, '');
  a.title = href;
  return a;
});

/**
 * Column definitions guessed from the rows, used when a grid gets `rowData` and no
 * `columnDefs`: one column per field (one level of nested objects becomes `parent.child`
 * columns), with a type from the values:
 *
 * - numbers: right aligned, number filter
 * - `true` / `false`: boolean
 * - `YYYY-MM-DD` dates: date filter; date-times and `Date` objects: "5 minutes ago"
 * - `http(s)://` text: a link that opens in a new tab
 * - arrays of numbers: a sparkline; other arrays: the items joined with commas
 * - text: a set filter for a handful of distinct values, else a text filter
 *
 * Keys named `__proto__`, `constructor` or `prototype` (at either level) are skipped: field
 * paths with those segments are never read or written.
 */
export function inferColumnDefs<TData = Record<string, unknown>>(
  rows: readonly TData[],
  options: InferColumnDefsOptions = {},
): ColumnDefItem<TData>[] {
  const { sampleSize = 100, setFilterMaxValues = 12 } = options;
  const sample = rows.slice(0, Math.max(1, sampleSize));
  const fields: string[] = [];
  const kinds = new Map<string, Set<Kind>>();
  const distinct = new Map<string, Set<string>>();

  const visit = (field: string, value: unknown) => {
    if (!kinds.has(field)) {
      fields.push(field);
      kinds.set(field, new Set());
      distinct.set(field, new Set());
    }
    if (value === null || value === undefined || value === '') return;
    kinds.get(field)!.add(kindOf(value));
    const seen = distinct.get(field)!;
    if (seen.size <= setFilterMaxValues) seen.add(String(value));
  };

  for (const row of sample) {
    if (!isPlainObject(row)) continue;
    for (const [key, value] of Object.entries(row)) {
      // JSON.parse keeps "__proto__" as an own key; such fields are never read or written
      if (UNSAFE_KEYS.has(key)) continue;
      if (isPlainObject(value)) {
        for (const [sub, subValue] of Object.entries(value)) {
          if (!UNSAFE_KEYS.has(sub) && !isPlainObject(subValue)) visit(`${key}.${sub}`, subValue);
        }
      } else {
        visit(key, value);
      }
    }
  }

  return fields.map((field): ColDef<TData, unknown> => {
    const seen = kinds.get(field)!;
    const list = [...seen];
    // Mixed dates and date-times read as dates; any other mix is text
    const kind: Kind =
      list.length === 0
        ? 'text'
        : list.length === 1
          ? list[0]!
          : list.every((k) => k === 'date' || k === 'dateTime')
            ? 'date'
            : 'text';
    const base: ColDef<TData, unknown> = { field };
    switch (kind) {
      case 'number':
        return {
          ...base,
          dataType: 'number',
          filter: 'number',
          align: 'right',
          ...(isIdField(field) ? { valueFormatter: plainValue } : {}),
        };
      case 'boolean':
        return {
          ...base,
          ...(booleanColumn<TData>() as ColDef<TData, unknown>),
          dataType: 'boolean',
          filter: 'set',
        };
      case 'date':
        return { ...base, dataType: 'date', filter: 'date' };
      case 'dateTime':
        return { ...base, ...relativeTimeColumn<TData>() };
      case 'url':
        return {
          ...base,
          filter: 'text',
          cellRenderer: linkRenderer as ColDef<TData>['cellRenderer'],
        };
      case 'numberArray':
        return {
          ...base,
          ...(sparklineColumn<TData>() as ColDef<TData, unknown>),
          sortable: false,
        };
      case 'array':
        return {
          ...base,
          valueFormatter: ({ value }) =>
            Array.isArray(value) ? value.join(', ') : String(value ?? ''),
          filter: 'text',
        };
      default: {
        const values = distinct.get(field)!;
        const few =
          values.size > 0 && values.size <= setFilterMaxValues && values.size < sample.length;
        return { ...base, filter: few ? 'set' : 'text' };
      }
    }
  });
}

/** Identity of a set of inferred columns: their fields and types. */
export function inferredColumnsSignature(defs: ColumnDefItem<unknown>[]): string {
  return defs
    .map((d) => {
      const c = d as ColDef<unknown>;
      // Not the filter: a text column may switch between set and text filter as data grows
      return `${c.field}:${c.dataType ?? ''}:${c.cellRenderer ? 'r' : ''}`;
    })
    .join('|');
}
