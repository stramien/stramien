import type {
  DateFilterCondition,
  NumberFilterCondition,
  TextFilterCondition,
} from '../api/types.js';

/**
 * Turns filter inputs into filter conditions and back, for both the column filter popover
 * and the filter panel, so the two build the same models and show each other's filters.
 */

/**
 * Lower bound of a date range with only an end date. The filter engine has no open lower
 * bound for dates; the inputs show this sentinel as empty.
 */
export const EARLIEST_DAY = '0001-01-01';

export type FilterConditionKind = 'text' | 'number' | 'date';
export type AnyFilterCondition = TextFilterCondition | NumberFilterCondition | DateFilterCondition;

/** A number input's value: `null` when empty, `undefined` when it doesn't parse. */
export function parseNumberInput(raw: string): number | null | undefined {
  const s = raw.trim();
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * A number range with either end open: `inRange` with both, `greaterThanOrEqual` with only
 * a minimum, `lessThanOrEqual` with only a maximum, `null` with neither.
 */
export function numberRangeCondition(
  min: number | null,
  max: number | null,
): NumberFilterCondition | null {
  if (min !== null && max !== null) return { operator: 'inRange', value: min, valueTo: max };
  if (min !== null) return { operator: 'greaterThanOrEqual', value: min };
  if (max !== null) return { operator: 'lessThanOrEqual', value: max };
  return null;
}

/**
 * A date range (`YYYY-MM-DD` inputs) with either end open: an empty start becomes
 * {@link EARLIEST_DAY}, an empty end `null`. `null` when both are empty.
 */
export function dateRangeCondition(from: string, to: string): DateFilterCondition | null {
  const start = from.trim();
  const end = to.trim();
  if (!start && !end) return null;
  return { operator: 'inRange', value: start || EARLIEST_DAY, valueTo: end || null };
}

/** A date condition's value as an input shows it: the open-start sentinel is empty. */
export function dateInputValue(value: string | null | undefined): string {
  return value && value !== EARLIEST_DAY ? value : '';
}

/**
 * One condition from an operator and its inputs (the second only for `inRange`), or `null`
 * while it is incomplete. `inRange` takes either end open.
 */
export function readFilterCondition(
  kind: FilterConditionKind,
  operator: string,
  raw1: string,
  raw2: string,
): AnyFilterCondition | null {
  if (operator === 'blank' || operator === 'notBlank') {
    return { operator } as AnyFilterCondition;
  }
  if (kind === 'text') {
    return raw1.trim() ? ({ operator, value: raw1 } as TextFilterCondition) : null;
  }
  if (kind === 'number') {
    const value = parseNumberInput(raw1);
    const to = parseNumberInput(raw2);
    if (operator === 'inRange') {
      if (value === undefined || to === undefined) return null;
      const range = numberRangeCondition(value, to);
      return range && { ...range, valueTo: range.valueTo ?? null };
    }
    if (value === null || value === undefined) return null;
    return {
      operator,
      value,
      valueTo: to ?? null,
    } as NumberFilterCondition;
  }
  if (operator === 'inRange') return dateRangeCondition(raw1, raw2);
  if (!raw1) return null;
  return { operator, value: raw1, valueTo: raw2 || null } as DateFilterCondition;
}

/** The two input values that show a condition (the inverse of {@link readFilterCondition}). */
export function conditionInputValues(
  kind: FilterConditionKind,
  condition: AnyFilterCondition | undefined,
): [string, string] {
  if (!condition) return ['', ''];
  const { value } = condition;
  const valueTo = (condition as NumberFilterCondition | DateFilterCondition).valueTo;
  if (kind === 'date') {
    return [
      condition.operator === 'inRange'
        ? dateInputValue(value as string | null)
        : String(value ?? ''),
      String(valueTo ?? ''),
    ];
  }
  return [value == null ? '' : String(value), valueTo == null ? '' : String(valueTo)];
}
