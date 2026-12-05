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
import { matchesSearchTerms, normalizeForSearch, parseSearchQuery } from './search-query.js';

export function getRawCellValue<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  api: GridApi<TData>,
): unknown {
  if (colDef.valueGetter) {
    return colDef.valueGetter({ data: node.data, node, colDef, api });
  }
  if (!colDef.field) return undefined;
  const field = colDef.field;
  if (!field.includes('.')) {
    return (node.data as Record<string, unknown>)?.[field];
  }
  let current: unknown = node.data;
  for (const part of field.split('.')) {
    if (current == null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Formats a Date as `YYYY-MM-DD` using its local calendar day. Dates built with
 * `new Date(y, m, d)` represent local midnight, so formatting them in UTC would shift
 * them to the previous day for anyone east of Greenwich.
 */
export function formatLocalDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parses `YYYY-MM-DD` into a local-midnight Date, or returns null. */
export function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function getFormattedCellValue<TData>(
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  rawValue: unknown,
  api: GridApi<TData>,
): string {
  if (colDef.valueFormatter) {
    return colDef.valueFormatter({
      value: rawValue,
      data: node.data,
      node,
      colDef,
      api,
    });
  }
  if (rawValue === null || rawValue === undefined) return '';
  if (rawValue instanceof Date) return formatLocalDate(rawValue);
  return String(rawValue);
}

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

export function parseQuickFilterTokens(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  return normalizeForSearch(trimmed)
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function isBlankValue(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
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

function toNumericValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isNaN(value) ? null : value;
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

/** Local calendar day of a Date, as a comparable day number (UTC ms of that y/m/d). */
function localDayMs(d: Date): number | null {
  if (Number.isNaN(d.getTime())) return null;
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Normalises a cell or filter value to a calendar day. Date objects and timestamps use
 * their local calendar day (matching how they are displayed); `YYYY-MM-DD…` strings keep
 * their literal day in every time zone.
 */
function toDateDayMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return localDayMs(value);
  if (typeof value === 'number') return localDayMs(new Date(value));
  const str = String(value).trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (isoMatch) {
    return Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const parsed = Date.parse(str);
  if (Number.isNaN(parsed)) return null;
  return localDayMs(new Date(parsed));
}

function matchesDateFilter(value: unknown, model: DateFilterModel): boolean {
  const dayMs = toDateDayMs(value);
  if (model.operator === 'blank') return dayMs === null;
  if (model.operator === 'notBlank') return dayMs !== null;

  const targetMs = toDateDayMs(model.value);
  if (targetMs === null) return true;
  if (dayMs === null) return false;

  switch (model.operator) {
    case 'equals':
      return dayMs === targetMs;
    case 'before':
      return dayMs < targetMs;
    case 'after':
      return dayMs > targetMs;
    case 'inRange': {
      const toMs = toDateDayMs(model.valueTo);
      if (toMs === null) return dayMs >= targetMs;
      const lo = Math.min(targetMs, toMs);
      const hi = Math.max(targetMs, toMs);
      return dayMs >= lo && dayMs <= hi;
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
  return toDateDayMs(cond.value) !== null;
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

function matchesSetFilter(value: unknown, formatted: string, model: SetFilterModel): boolean {
  return model.values.includes(setFilterKey(value, formatted));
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

  const formatted = getFormattedCellValue(node, colDef, raw, api);
  const matchOne = (m: ColumnFilterModel): boolean => {
    switch (m.filterType) {
      case 'text':
        return matchesTextFilter(raw, formatted, m, getCellSubtitle(node, colDef, raw, api));
      case 'number':
        return matchesNumberFilter(raw, m);
      case 'date':
        return matchesDateFilter(raw, m);
      case 'set':
        return matchesSetFilter(raw, formatted, m);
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
): RowNode<TData>[] {
  const { words: tokens, terms } = parseSearchQuery(quickFilterText, columns, searchSyntax);
  const activeFilterEntries: Array<{
    colDef: ResolvedColDef<TData, unknown>;
    model: ColumnFilterModel;
  }> = [];

  for (const [colId, model] of Object.entries(filterModel)) {
    const colDef = columns.find((c) => c.colId === colId);
    if (colDef && model) {
      activeFilterEntries.push({ colDef, model });
    }
  }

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
      const haystack = buildQuickFilterHaystack(node, columns, api);
      for (const token of tokens) {
        if (!haystack.includes(token)) {
          return false;
        }
      }
    }

    return true;
  });
}
