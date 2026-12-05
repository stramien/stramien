import type {
  ColumnFilterModel,
  NumberFilterModel,
  NumberFilterOperator,
  SetFilterModel,
} from '../api/types.js';
import { createTranslator, type Translate } from '../i18n/locale-text.js';
import { BLANK_SET_KEY, secondFilterCondition } from './filter-engine.js';

const englishText: Translate = createTranslator(() => undefined);

const NUM = String.raw`[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)`;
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

function toNumber(text: string): number {
  return Number(text.replace(',', '.'));
}

/**
 * Parses the text of a floating number filter: `20`, `=20`, `<20`, `<=20`, `>50`, `>=50`,
 * `!=0` (or `<>0`, `≠0`) and ranges `10-20`, `10..20`, `-5 - 5`. A decimal comma is
 * accepted. Returns `null` for empty text (no filter) and `undefined` for text that is not
 * (yet) a valid filter.
 */
export function parseNumberFilterText(text: string): NumberFilterModel | null | undefined {
  const raw = text.trim();
  if (!raw) return null;
  const range = RANGE.exec(raw);
  if (range) {
    const a = toNumber(range[1]!);
    const b = toNumber(range[2]!);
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
    const value = toNumber(cmp[2]!);
    if (Number.isFinite(value)) {
      return { filterType: 'number', operator: OPERATOR_BY_SYMBOL[cmp[1] ?? '']!, value };
    }
  }
  return undefined;
}

/** The floating filter text for a number filter model (the inverse of the parser). */
export function formatNumberFilterText(model: NumberFilterModel): string {
  if (model.operator === 'inRange') {
    if (model.value == null || model.valueTo == null) return '';
    return `${model.value}-${model.valueTo}`;
  }
  const symbol = SYMBOL_BY_OPERATOR[model.operator];
  if (symbol === undefined || model.value == null) return '';
  return `${symbol}${model.value}`;
}

/** A short, human-readable summary of an active column filter, e.g. `< 20` or `3 selected`. */
export function describeFilterModel(model: ColumnFilterModel, t: Translate = englishText): string {
  const second = secondFilterCondition(model);
  if (second) {
    const {
      condition2: _c,
      join: _j,
      ...first
    } = model as Exclude<ColumnFilterModel, SetFilterModel>;
    const join = t(model.filterType !== 'set' && model.join === 'or' ? 'filterOr' : 'filterAnd');
    return `${describeCondition(first as ColumnFilterModel, t)} ${join} ${describeCondition(second, t)}`;
  }
  return describeCondition(model, t);
}

function describeCondition(model: ColumnFilterModel, t: Translate): string {
  if ('operator' in model) {
    if (model.operator === 'blank') return t('filterBlank');
    if (model.operator === 'notBlank') return t('filterNotBlank');
  }
  switch (model.filterType) {
    case 'set': {
      if (model.values.length !== 1) return t('selectedCount', { count: model.values.length });
      const only = model.values[0]!;
      return only === BLANK_SET_KEY ? t('blankValue') : only;
    }
    case 'number': {
      if (model.operator === 'inRange') return `${model.value ?? ''}–${model.valueTo ?? ''}`;
      const symbol =
        model.operator === 'equals'
          ? '='
          : model.operator === 'notEqual'
            ? '≠'
            : model.operator === 'lessThanOrEqual'
              ? '≤'
              : model.operator === 'greaterThanOrEqual'
                ? '≥'
                : (SYMBOL_BY_OPERATOR[model.operator] ?? '');
      return `${symbol} ${model.value ?? ''}`.trim();
    }
    case 'date': {
      const v = model.value ?? '';
      if (model.operator === 'inRange') return `${v}–${model.valueTo ?? ''}`;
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
