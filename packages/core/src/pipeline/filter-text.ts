import type {
  ColumnFilterModel,
  NumberFilterModel,
  NumberFilterOperator,
  ResolvedColDef,
  SetFilterModel,
} from '../api/types.js';
import { createTranslator, type Translate } from '../i18n/locale-text.js';
import { formatDateText, formatTimeText, splitDateTime } from '../values/date-text.js';
import { formatLocaleNumber, parseLocaleNumber } from '../values/value-semantics.js';
import { secondFilterCondition, setKeyLabel } from './filter-engine.js';

const englishText: Translate = createTranslator(() => undefined);

/**
 * Lower bound of a date range with only an end date. The filter engine has no open lower
 * bound for dates; the inputs show this sentinel as empty and the summaries as `≤ end`.
 */
export const EARLIEST_DAY = '0001-01-01';

// Digits with `.` or `,` separators (grouping or decimal, decided by parseLocaleNumber)
const NUM = String.raw`[-+]?(?:\d+(?:[.,]\d+)*(?:[.,]\d*)?|[.,]\d+)`;
const COMPARISON = new RegExp(String.raw`^(<=|>=|!=|<>|≠|≤|≥|<|>|=)?\s*(${NUM})$`);
const RANGE = new RegExp(String.raw`^(${NUM})\s*(?:\.\.|–|—|-)\s*(${NUM})$`);

const OPERATOR_BY_SYMBOL: Record<string, NumberFilterOperator> = {
  '': 'equals',
  '=': 'equals',
  '!=': 'notEqual',
  '<>': 'notEqual',
  '≠': 'notEqual',
  '<': 'lessThan',
  '<=': 'lessThanOrEqual',
  '≤': 'lessThanOrEqual',
  '>': 'greaterThan',
  '>=': 'greaterThanOrEqual',
  '≥': 'greaterThanOrEqual',
};

const SYMBOL_BY_OPERATOR: Partial<Record<NumberFilterOperator, string>> = {
  equals: '',
  notEqual: '!=',
  lessThan: '<',
  lessThanOrEqual: '<=',
  greaterThan: '>',
  greaterThanOrEqual: '>=',
};

function toNumber(text: string, locale: string | undefined): number {
  return parseLocaleNumber(text, locale) ?? Number.NaN;
}

/**
 * Parses the text of a floating number filter: `20`, `=20`, `<20`, `<=20`, `>50`, `>=50`,
 * `!=0` (or `<>0`, `≠0`) and ranges `10-20`, `10..20`, `-5 - 5`. Numbers are read in
 * `locale` (the grid's `locale`; `undefined` means the runtime default), see
 * `parseLocaleNumber`: in `en-US` `1,500` is 1500 and `1,5` is 1.5, in `de-DE` `1.500` is
 * 1500. Returns `null` for empty text (no filter) and `undefined` for text that is not (yet)
 * a valid filter.
 */
export function parseNumberFilterText(
  text: string,
  locale?: string,
): NumberFilterModel | null | undefined {
  const raw = text.trim();
  if (!raw) return null;
  const range = RANGE.exec(raw);
  if (range) {
    const a = toNumber(range[1]!, locale);
    const b = toNumber(range[2]!, locale);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      return {
        filterType: 'number',
        operator: 'inRange',
        value: Math.min(a, b),
        valueTo: Math.max(a, b),
      };
    }
  }
  const cmp = COMPARISON.exec(raw.replace(/\s+/g, ' '));
  if (cmp) {
    const value = toNumber(cmp[2]!, locale);
    if (Number.isFinite(value)) {
      return { filterType: 'number', operator: OPERATOR_BY_SYMBOL[cmp[1] ?? '']!, value };
    }
  }
  return undefined;
}

/**
 * The floating filter text for a number filter model (the inverse of the parser), with the
 * decimal separator of `locale` and no grouping.
 */
export function formatNumberFilterText(model: NumberFilterModel, locale?: string): string {
  if (model.operator === 'inRange') {
    if (model.value == null || model.valueTo == null) return '';
    return `${formatLocaleNumber(model.value, locale)}-${formatLocaleNumber(model.valueTo, locale)}`;
  }
  const symbol = SYMBOL_BY_OPERATOR[model.operator];
  if (symbol === undefined || model.value == null) return '';
  return `${symbol}${formatLocaleNumber(model.value, locale)}`;
}

/**
 * A short, human-readable summary of an active column filter, e.g. `< 20` or `3 selected`.
 * Numbers use the decimal separator of `locale` (the grid's `locale`; `undefined` means the
 * runtime default) and dates its format (`undefined`: `YYYY-MM-DD`). With the column, a set filter value shows as its label (a translated
 * `booleanColumn()` key).
 */
export function describeFilterModel<TData = unknown>(
  model: ColumnFilterModel,
  t: Translate = englishText,
  locale?: string,
  colDef?: ResolvedColDef<TData, unknown>,
): string {
  const second = secondFilterCondition(model);
  if (second) {
    const {
      condition2: _c,
      join: _j,
      ...first
    } = model as Exclude<ColumnFilterModel, SetFilterModel>;
    const join = t(model.filterType !== 'set' && model.join === 'or' ? 'filterOr' : 'filterAnd');
    return `${describeCondition(first as ColumnFilterModel, t, locale)} ${join} ${describeCondition(second, t, locale)}`;
  }
  return describeCondition(model, t, locale, colDef);
}

/** A date filter value in a summary: as `locale` writes it, or as the model has it without one. */
function dateText(value: string, locale: string | undefined): string {
  const { date, time } = splitDateTime(value);
  const day = locale ? formatDateText(date, locale) : date;
  if (!time) return day;
  return `${day} ${locale ? formatTimeText(time, locale) : time}`;
}

const SUMMARY_SYMBOL_BY_OPERATOR: Partial<Record<NumberFilterOperator, string>> = {
  ...SYMBOL_BY_OPERATOR,
  equals: '=',
  notEqual: '≠',
  lessThanOrEqual: '≤',
  greaterThanOrEqual: '≥',
};

function describeCondition<TData>(
  model: ColumnFilterModel,
  t: Translate,
  locale: string | undefined,
  colDef?: ResolvedColDef<TData, unknown>,
): string {
  if ('operator' in model) {
    if (model.operator === 'blank') return t('filterBlank');
    if (model.operator === 'notBlank') return t('filterNotBlank');
  }
  const num = (value: number | null | undefined) =>
    value == null ? '' : formatLocaleNumber(value, locale);
  switch (model.filterType) {
    case 'set': {
      if (model.values.length !== 1) return t('selectedCount', { count: model.values.length });
      const only = model.values[0]!;
      return setKeyLabel(colDef, only, t);
    }
    case 'number': {
      if (model.operator === 'inRange') return `${num(model.value)}–${num(model.valueTo)}`;
      const symbol = SUMMARY_SYMBOL_BY_OPERATOR[model.operator] ?? '';
      return `${symbol} ${num(model.value)}`.trim();
    }
    case 'date': {
      const v = dateText(model.value ?? '', locale);
      if (model.operator === 'inRange') {
        // An open start (the popover's EARLIEST_DAY) or end reads as one bound, not a range
        const from = model.value === EARLIEST_DAY ? '' : v;
        const to = dateText(model.valueTo ?? '', locale);
        if (!from && to) return `≤ ${to}`;
        if (from && !to) return `≥ ${from}`;
        return `${from}–${to}`;
      }
      if (model.operator === 'before') return t('summaryBefore', { value: v });
      if (model.operator === 'after') return t('summaryAfter', { value: v });
      return v;
    }
    case 'text': {
      const v = model.value ?? '';
      switch (model.operator) {
        case 'equals':
          return `= ${v}`;
        case 'notEqual':
          return `≠ ${v}`;
        case 'notContains':
          return t('summaryNotContains', { value: v });
        case 'startsWith':
          return `${v}…`;
        case 'endsWith':
          return `…${v}`;
        default:
          return `“${v}”`;
      }
    }
    default:
      return t('summaryFiltered');
  }
}
