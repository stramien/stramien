import type {
  ColumnFilterModel,
  CustomFilterDef,
  DateFilterCondition,
  DateFilterModel,
  FilterModel,
  FilterType,
  GridApi,
  NumberFilterCondition,
  NumberFilterModel,
  ResolvedColDef,
  RowNode,
  SetFilterModel,
  TextFilterCondition,
  TextFilterModel,
  TextFilterOperator,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { Translate } from '../i18n/locale-text.js';
import {
  formatLocalDate,
  getFormattedCellValue,
  getNumberFormat,
  getRawCellValue,
  getSetKeyCodec,
  isPlainNumberText,
  setFieldValue,
} from '../values/cell-value.js';
import { splitDateTime } from '../values/date-text.js';
import {
  isBlankValue,
  parseLocalDate,
  toLocalClockMs,
  toLocalDayMs,
} from '../values/value-semantics.js';
import { matchesSearchTerms, normalizeForSearch, parseSearchQuery } from './search-query.js';

// The cell getters and setter live in values/cell-value.ts; re-exported here so the renderer,
// exporters, editors and adapters keep importing them from the filter engine.
// parseLocalDate lives in values/value-semantics.ts.
export {
  formatLocalDate,
  getFormattedCellValue,
  getRawCellValue,
  isPlainNumberText,
  parseLocalDate,
  setFieldValue,
};

/** The column's `cellSubtitle` for a cell, or `''`. */
export function getCellSubtitle<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  rawValue: unknown,
  api: GridApi<TData>,
): string {
  const sub = colDef.cellSubtitle;
  if (sub === undefined) return '';
  if (typeof sub === 'string') return sub;
  if (node.isGroupRow) return '';
  return sub({ value: rawValue, data: node.data, node, colDef, api }) ?? '';
}

export function resolveColumnFilterType<TData>(
  colDef: ResolvedColDef<TData, unknown>,
): FilterType | null {
  if (!colDef.filter || isUtilityColumn(colDef)) return null;
  if (typeof colDef.filter === 'string') return colDef.filter;
  if (typeof colDef.filter === 'object') return colDef.filter.type;
  if (colDef.dataType === 'number') return 'number';
  if (colDef.dataType === 'date') return 'date';
  return 'text';
}

/**
 * Whether two cell values are the same value: `Object.is`, except that two `Date` objects
 * holding the same time are equal (a `valueGetter` often builds a new one on every call).
 */
export function sameCellValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
}

export function buildQuickFilterHaystack<TData>(
  node: RowNode<TData>,
  columns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
): string {
  const parts: string[] = [];
  for (const col of columns) {
    if (!col.searchable || isUtilityColumn(col)) continue;
    const raw = getRawCellValue(node, col, api);
    if (col.getQuickFilterText) {
      const text = col.getQuickFilterText({ data: node.data, node, colDef: col, api, value: raw });
      if (text) parts.push(text);
      continue;
    }
    const formatted = getFormattedCellValue(node, col, raw, api);
    if (formatted) {
      parts.push(formatted);
    }
    if (raw !== null && raw !== undefined) {
      const rawStr = raw instanceof Date ? formatLocalDate(raw) : String(raw);
      if (rawStr && rawStr !== formatted) {
        parts.push(rawStr);
      }
    }
    const subtitle = getCellSubtitle(node, col, raw, api);
    if (subtitle) parts.push(subtitle);
  }
  return normalizeForSearch(parts.join(' '));
}

/**
 * Each row's normalized quick-filter text, kept between filter runs so a new search query
 * does not read and format every cell again. A grid owns one (in its row model).
 *
 * Rows are keyed by node and the data object it holds: new row data is searched afresh.
 * Entries also drop when the columns (by identity) or the locale differ from the last run. The
 * grid calls `invalidate` for rows it changes in place (cell edits) and `clear` when
 * anything else the text depends on may have changed (an option that changes what cells read,
 * `refreshCells`). Not part of the public API.
 */
export class QuickFilterCache<TData = unknown> {
  private haystacks = new WeakMap<RowNode<TData>, { data: TData; text: string }>();
  private columns: readonly ResolvedColDef<TData, unknown>[] = [];
  private locale: string | undefined;

  /** Forgets every row. */
  clear(): void {
    this.haystacks = new WeakMap();
  }

  /** Forgets the given rows (their data changed in place). */
  invalidate(nodes: Iterable<RowNode<TData>>): void {
    for (const node of nodes) this.haystacks.delete(node);
  }

  /** Starts a filter run: drops every row when the columns or the locale changed. */
  prepare(columns: readonly ResolvedColDef<TData, unknown>[], locale: string | undefined): void {
    const same =
      locale === this.locale &&
      columns.length === this.columns.length &&
      columns.every((col, i) => col === this.columns[i]);
    if (same) return;
    this.clear();
    this.columns = [...columns];
    this.locale = locale;
  }

  /** The row's search text, built on first use and again when the node holds other data. */
  get(
    node: RowNode<TData>,
    columns: ResolvedColDef<TData, unknown>[],
    api: GridApi<TData>,
  ): string {
    const hit = this.haystacks.get(node);
    if (hit && hit.data === node.data) return hit.text;
    const text = buildQuickFilterHaystack(node, columns, api);
    this.haystacks.set(node, { data: node.data, text });
    return text;
  }
}

export function parseQuickFilterTokens(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  return normalizeForSearch(trimmed)
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function matchesTextTarget(target: string, needle: string, operator: TextFilterOperator): boolean {
  switch (operator) {
    case 'contains':
      return target.includes(needle);
    case 'notContains':
      return !target.includes(needle);
    case 'equals':
      return target === needle;
    case 'notEqual':
      return target !== needle;
    case 'startsWith':
      return target.startsWith(needle);
    case 'endsWith':
      return target.endsWith(needle);
    default:
      return true;
  }
}

/**
 * Text filter on a cell's displayed text and, when the column has one, its subtitle: a
 * positive operator matches if either text does, a negative one (`notContains`,
 * `notEqual`) only if both do.
 */
function matchesTextFilter(
  value: unknown,
  formatted: string,
  model: TextFilterModel,
  subtitle = '',
): boolean {
  if (model.operator === 'blank') return isBlankValue(value) && formatted.trim() === '';
  if (model.operator === 'notBlank') return !isBlankValue(value) || formatted.trim() !== '';

  const needle = normalizeForSearch((model.value ?? '').trim());
  if (!needle) return true;

  const target = normalizeForSearch(formatted || (value == null ? '' : String(value)));
  const main = matchesTextTarget(target, needle, model.operator);
  if (!subtitle) return main;
  const sub = matchesTextTarget(normalizeForSearch(subtitle), needle, model.operator);
  return model.operator === 'notContains' || model.operator === 'notEqual'
    ? main && sub
    : main || sub;
}

/** A cell's number for the number filter; blank cells (also whitespace-only text) are null. */
function toNumericValue(value: unknown): number | null {
  if (isBlankValue(value)) return null;
  if (typeof value === 'number') return value;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
}

function matchesNumberFilter(value: unknown, model: NumberFilterModel): boolean {
  const num = toNumericValue(value);
  if (model.operator === 'blank') return num === null;
  if (model.operator === 'notBlank') return num !== null;

  if (model.value === null || model.value === undefined || Number.isNaN(model.value)) {
    return true;
  }
  if (num === null) return false;

  switch (model.operator) {
    case 'equals':
      return num === model.value;
    case 'notEqual':
      return num !== model.value;
    case 'lessThan':
      return num < model.value;
    case 'lessThanOrEqual':
      return num <= model.value;
    case 'greaterThan':
      return num > model.value;
    case 'greaterThanOrEqual':
      return num >= model.value;
    case 'inRange': {
      const upper = model.valueTo;
      if (upper === null || upper === undefined || Number.isNaN(upper)) {
        return num >= model.value;
      }
      const lo = Math.min(model.value, upper);
      const hi = Math.max(model.value, upper);
      return num >= lo && num <= hi;
    }
    default:
      return true;
  }
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * The stretch of time a date filter value stands for, on the clock of toLocalClockMs: its
 * minute for `YYYY-MM-DDTHH:mm`, else its whole day (`end` is the first moment after it).
 * Null when it is not a date.
 */
function dateFilterSpan(value: unknown): { start: number; end: number } | null {
  const day = toLocalDayMs(value);
  if (day === null) return null;
  const time = typeof value === 'string' ? splitDateTime(value).time : '';
  if (!time) return { start: day, end: day + DAY_MS };
  // From the text, not a Date: a time the clock skips (daylight saving) stays as written
  const start = day + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * MINUTE_MS;
  return { start, end: start + MINUTE_MS };
}

function matchesDateFilter(value: unknown, model: DateFilterModel): boolean {
  const at = toLocalClockMs(value);
  if (model.operator === 'blank') return at === null;
  if (model.operator === 'notBlank') return at !== null;

  const span = dateFilterSpan(model.value);
  if (span === null) return true;
  if (at === null) return false;

  switch (model.operator) {
    case 'equals':
      return at >= span.start && at < span.end;
    case 'before':
      return at < span.start;
    case 'after':
      return at >= span.end;
    case 'inRange': {
      const to = dateFilterSpan(model.valueTo);
      if (to === null) return at >= span.start;
      // Ends given in reverse; a day and a time in it overlap, and are not
      const reversed = to.end <= span.start;
      const [lo, hi] = reversed ? [to, span] : [span, to];
      return at >= lo.start && at < hi.end;
    }
    default:
      return true;
  }
}

/** Whether a filter condition is complete: blank tests, or an operator with its value. */
export function isFilterConditionComplete(
  filterType: 'text' | 'number' | 'date',
  cond: TextFilterCondition | NumberFilterCondition | DateFilterCondition,
): boolean {
  if (cond.operator === 'blank' || cond.operator === 'notBlank') return true;
  if (filterType === 'text') return String(cond.value ?? '').trim() !== '';
  if (filterType === 'number') {
    return typeof cond.value === 'number' && Number.isFinite(cond.value);
  }
  return toLocalDayMs(cond.value) !== null;
}

/**
 * A filter's second condition as a model of its own, or `null` when it has none (or an
 * incomplete one, which is ignored rather than matching every row).
 */
export function secondFilterCondition(
  model: ColumnFilterModel,
): TextFilterModel | NumberFilterModel | DateFilterModel | null {
  if (model.filterType === 'set' || !model.condition2) return null;
  if (!isFilterConditionComplete(model.filterType, model.condition2)) return null;
  return { ...model.condition2, filterType: model.filterType } as
    | TextFilterModel
    | NumberFilterModel
    | DateFilterModel;
}

/**
 * The filter as the grid applies it: without an incomplete second condition (and its
 * `join`), so stored models and `filterChanged` payloads stay clean.
 */
export function normalizeFilterModel(model: ColumnFilterModel): ColumnFilterModel {
  if (model.filterType === 'set') return model;
  if (!('condition2' in model) && !('join' in model)) return model;
  const second = secondFilterCondition(model);
  const { condition2: _c, join: _j, ...first } = model;
  if (!second) return first as ColumnFilterModel;
  return {
    ...first,
    join: model.join === 'or' ? 'or' : 'and',
    condition2: model.condition2,
  } as ColumnFilterModel;
}

/** Set filter option shown for empty cells. */
export const BLANK_SET_KEY = '(Blank)';

/**
 * The set filter key of a cell: its formatted text, or `(Blank)` for empty cells (never
 * `''`, which would collide with the floating filter's "All" option).
 */
export function setFilterKey(value: unknown, formatted: string): string {
  if (formatted.trim()) return formatted;
  return isBlankValue(value) ? BLANK_SET_KEY : String(value);
}

/**
 * The set filter, row group and pivot key of a cell: {@link setFilterKey} of its key text
 * (`getFormattedCellValue` with `{ key: true }`), which does not follow the language.
 */
export function getCellSetKey<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  raw: unknown,
  api: GridApi<TData>,
): string {
  return setFilterKey(raw, getFormattedCellValue(node, colDef, raw, api, { key: true }));
}

/**
 * The text a set filter or row group key shows: the translated `blankValue` for `(Blank)`,
 * the translated label of a `booleanColumn()` key, and any other key as it is (also keys of
 * values no row has now, and server-side distinct values).
 */
export function setKeyLabel<TData>(
  colDef: ResolvedColDef<TData, unknown> | undefined,
  key: string,
  t: Translate,
): string {
  if (key === BLANK_SET_KEY) return t('blankValue');
  const codec = colDef ? getSetKeyCodec(colDef.valueFormatter) : undefined;
  return codec ? codec.label(key, t) : key;
}

/**
 * The text a row group or pivot key shows: {@link setKeyLabel}, except that a number in a
 * `dataType: 'number'` column without a `valueFormatter` shows as its cells do, in the grid's
 * `locale` (`1234,5` for the key `1234.5` in `'de-DE'`). The key itself stays the raw number,
 * so group ids and pivot column ids do not depend on the locale.
 */
export function groupKeyLabel<TData>(
  colDef: ResolvedColDef<TData, unknown> | undefined,
  key: string,
  t: Translate,
  locale: string | undefined,
): string {
  if (colDef && !colDef.valueFormatter && colDef.dataType === 'number') {
    // Only the keys `String(value)` gives for a finite number, as the cells format numbers
    // only; text such as `'007'` shows as it is
    const n = Number(key);
    if (Number.isFinite(n) && String(n) === key) return getNumberFormat(locale)(n);
  }
  return setKeyLabel(colDef, key, t);
}

/**
 * The set filter's ticked values as a `Set`, per model: built once instead of scanning the
 * array for every row. An entry is rebuilt when the model holds another array or the array
 * changed length; `filterRowNodes` rebuilds it once per call, so a value replaced in place
 * is seen too.
 */
const setLookups = new WeakMap<
  SetFilterModel,
  { values: readonly unknown[]; length: number; set: ReadonlySet<unknown> }
>();

function setLookup(model: SetFilterModel, fresh = false): ReadonlySet<unknown> {
  const values: readonly unknown[] = model.values;
  const hit = setLookups.get(model);
  if (!fresh && hit && hit.values === values && hit.length === values.length) return hit.set;
  const set = new Set(values);
  setLookups.set(model, { values, length: values.length, set });
  return set;
}

function matchesSetFilter(value: unknown, formatted: string, model: SetFilterModel): boolean {
  return setLookup(model).has(setFilterKey(value, formatted));
}

export function matchesColumnFilter<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  model: ColumnFilterModel,
  api: GridApi<TData>,
): boolean {
  const raw = getRawCellValue(node, colDef, api);

  if (typeof colDef.filter === 'object' && (colDef.filter as CustomFilterDef<TData>).predicate) {
    return (colDef.filter as CustomFilterDef<TData>).predicate!(raw, model, node);
  }

  // Set-filter keys and text filters read the raw number, so saved filter models stay valid
  const formatted = getFormattedCellValue(node, colDef, raw, api, { implicitFormat: false });
  const matchOne = (m: ColumnFilterModel): boolean => {
    switch (m.filterType) {
      case 'text':
        return matchesTextFilter(raw, formatted, m, getCellSubtitle(node, colDef, raw, api));
      case 'number':
        return matchesNumberFilter(raw, m);
      case 'date':
        return matchesDateFilter(raw, m);
      case 'set': {
        // A language-independent key where the column has one (booleanColumn)
        const codec = getSetKeyCodec(colDef.valueFormatter);
        return matchesSetFilter(raw, codec ? codec.key(raw) : formatted, m);
      }
      default:
        return true;
    }
  };
  const second = secondFilterCondition(model);
  if (!second) return matchOne(model);
  const first = model as TextFilterModel | NumberFilterModel | DateFilterModel;
  // An incomplete first condition leaves the second on its own
  if (!isFilterConditionComplete(first.filterType, first)) return matchOne(second);
  return model.filterType !== 'set' && model.join === 'or'
    ? matchOne(model) || matchOne(second)
    : matchOne(model) && matchOne(second);
}

export function filterRowNodes<TData>(
  nodes: RowNode<TData>[],
  columns: ResolvedColDef<TData, unknown>[],
  filterModel: FilterModel,
  quickFilterText: string,
  api: GridApi<TData>,
  searchSyntax = true,
  /** The app's own filter (`doesExternalFilterPass`), applied with the others. */
  externalFilter?: ((node: RowNode<TData>) => boolean) | null,
  /** The grid's `locale`: how numbers typed in the search read (`1,500` or `1.500`). */
  locale?: string,
  /** The grid's cache of each row's quick-filter text (internal); without one it is rebuilt. */
  quickFilterCache?: QuickFilterCache<TData> | null,
): RowNode<TData>[] {
  const { words: tokens, terms } = parseSearchQuery(quickFilterText, columns, searchSyntax, locale);
  const activeFilterEntries: Array<{
    colDef: ResolvedColDef<TData, unknown>;
    model: ColumnFilterModel;
  }> = [];

  for (const [colId, model] of Object.entries(filterModel)) {
    const colDef = columns.find((c) => c.colId === colId);
    if (colDef && model) {
      activeFilterEntries.push({ colDef, model });
      // One lookup per run, rebuilt so values changed in place since the last run count
      if (model.filterType === 'set' && Array.isArray(model.values)) setLookup(model, true);
    }
  }
  if (tokens.length > 0) quickFilterCache?.prepare(columns, locale);

  if (
    tokens.length === 0 &&
    terms.length === 0 &&
    activeFilterEntries.length === 0 &&
    !externalFilter
  ) {
    return [...nodes];
  }

  return nodes.filter((node) => {
    if (externalFilter && !externalFilter(node)) return false;
    for (const { colDef, model } of activeFilterEntries) {
      if (!matchesColumnFilter(node, colDef, model, api)) {
        return false;
      }
    }

    if (terms.length > 0) {
      if (!matchesSearchTerms(node, terms, api, getRawCellValue, getFormattedCellValue)) {
        return false;
      }
    }

    if (tokens.length > 0) {
      const haystack = quickFilterCache
        ? quickFilterCache.get(node, columns, api)
        : buildQuickFilterHaystack(node, columns, api);
      for (const token of tokens) {
        if (!haystack.includes(token)) {
          return false;
        }
      }
    }

    return true;
  });
}
