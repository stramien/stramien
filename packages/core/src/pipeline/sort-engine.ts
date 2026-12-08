import type { GridApi, ResolvedColDef, RowNode, SortModelItem } from '../api/types.js';
import { getRawCellValue, isPlainNumberText } from '../values/cell-value.js';
import { parseLocalDate, toBooleanValue } from '../values/value-semantics.js';

type SortDataType = 'text' | 'number' | 'date' | 'boolean';

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/**
 * A date value as epoch milliseconds, or null when it is not a date. `YYYY-MM-DD` strings are
 * local midnight, as the cells show and the filters read them (a day that does not exist,
 * such as `2024-02-31`, is not a date); other text goes through `Date.parse`.
 */
function toComparableTimestamp(value: unknown): number | null {
  if (value instanceof Date) return finiteOrNull(value.getTime());
  if (typeof value === 'number') return finiteOrNull(value);
  const text = String(value).trim();
  if (DATE_ONLY.test(text)) return parseLocalDate(text)?.getTime() ?? null;
  return finiteOrNull(Date.parse(text));
}

/**
 * A number-column value as a finite number, or null. Text counts when it is a number as
 * written (`'12'`, `' 3.5 '`), the rule the aggregates use; `'N/A'`, `'-'` and whitespace
 * do not.
 */
function toComparableNumber(value: unknown): number | null {
  if (typeof value === 'string') return isPlainNumberText(value) ? Number(value) : null;
  return finiteOrNull(Number(value));
}

/** The default blank check: `null`, `undefined`, `''` and `NaN`. */
function isDefaultBlank(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (typeof value === 'number' && Number.isNaN(value))
  );
}

/**
 * Converts a raw value once, before sorting, into what the default comparison compares:
 * a finite number for number, date and boolean columns, or null for a blank or a value the
 * column's `dataType` cannot read (`'N/A'` in a number column, an unparseable date). Without
 * a `dataType`, non-finite numbers and invalid dates are null, `Date`s are their timestamp and
 * other values stay as they are.
 */
function toSortKey(value: unknown, dataType: SortDataType | undefined): unknown {
  if (isDefaultBlank(value)) return null;
  switch (dataType) {
    case 'number':
      return toComparableNumber(value);
    case 'date':
      return toComparableTimestamp(value);
    case 'boolean':
      return toBooleanValue(value) ? 1 : 0;
  }
  if (typeof value === 'number') return finiteOrNull(value);
  if (value instanceof Date) return finiteOrNull(value.getTime());
  return value;
}

/**
 * Compares two sort keys (see {@link toSortKey}). Blanks (null) sort after other values;
 * numbers are compared without subtraction, so the result is never NaN.
 */
function compareSortKeys(a: unknown, b: unknown): number {
  const aNil = a === null;
  const bNil = b === null;
  if (aNil && bNil) return 0;
  if (aNil) return 1;
  if (bNil) return -1;

  if (typeof a === 'number' && typeof b === 'number') {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  if (typeof a === 'boolean' && typeof b === 'boolean') {
    return Number(a) - Number(b);
  }

  return collator.compare(String(a), String(b));
}

/**
 * Sorts row nodes by a sort model. Each sorted column's value is read and, without a custom
 * `comparator`, converted once per row (numbers, timestamps, booleans as 0/1), so comparisons
 * never re-parse values. A custom `comparator` and a `sortBlanksLast` predicate receive the
 * raw values. `readValue` replaces how a row's value is read for a column (by default
 * {@link getRawCellValue}).
 */
export function sortRowNodes<TData>(
  nodes: RowNode<TData>[],
  sortModel: SortModelItem[],
  columns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
  readValue: (node: RowNode<TData>, colDef: ResolvedColDef<TData, unknown>) => unknown = (
    node,
    colDef,
  ) => getRawCellValue(node, colDef, api),
): RowNode<TData>[] {
  if (sortModel.length === 0) {
    return [...nodes];
  }

  const activeSorts = sortModel
    .map((item) => ({
      item,
      colDef: columns.find((c) => c.colId === item.colId),
    }))
    .filter((entry): entry is { item: SortModelItem; colDef: ResolvedColDef<TData, unknown> } =>
      Boolean(entry.colDef?.sortable),
    )
    .map(({ item, colDef }) => ({
      item,
      colDef,
      // A predicate gets the raw value; the default check runs on the sort key, so values the
      // column cannot read join the blanks
      blankPredicate: typeof colDef.sortBlanksLast === 'function' ? colDef.sortBlanksLast : null,
      defaultBlanksLast:
        colDef.sortBlanksLast === true || (!colDef.comparator && colDef.sortBlanksLast !== false),
    }));

  if (activeSorts.length === 0) {
    return [...nodes];
  }

  // Read and convert values once per row per sorted column, so the comparator only compares
  const decorated = nodes.map((node) => {
    const values: unknown[] = [];
    const keys: unknown[] = [];
    for (const { colDef } of activeSorts) {
      const raw = readValue(node, colDef);
      values.push(raw);
      keys.push(colDef.comparator ? raw : toSortKey(raw, colDef.dataType));
    }
    return { node, values, keys };
  });

  decorated.sort((entryA, entryB) => {
    for (let i = 0; i < activeSorts.length; i++) {
      const { item, colDef, blankPredicate, defaultBlanksLast } = activeSorts[i]!;
      const valA = entryA.values[i];
      const valB = entryB.values[i];
      const keyA = entryA.keys[i];
      const keyB = entryB.keys[i];

      let aBlank = false;
      let bBlank = false;
      if (blankPredicate) {
        aBlank = blankPredicate(valA);
        bBlank = blankPredicate(valB);
      } else if (defaultBlanksLast) {
        aBlank = isDefaultBlank(keyA);
        bBlank = isDefaultBlank(keyB);
      }

      let cmp: number;
      if (aBlank && bBlank) {
        cmp = 0;
      } else if (aBlank) {
        // Keep blank values at the bottom regardless of sort direction
        return 1;
      } else if (bBlank) {
        return -1;
      } else if (colDef.comparator) {
        cmp = colDef.comparator(valA, valB, entryA.node, entryB.node);
      } else {
        cmp = compareSortKeys(keyA, keyB);
      }

      if (cmp !== 0) {
        return item.sort === 'asc' ? cmp : -cmp;
      }
    }
    return entryA.node.sourceIndex - entryB.node.sourceIndex;
  });

  return decorated.map((entry) => entry.node);
}
