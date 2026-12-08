import type { GridApi, ResolvedColDef, RowNode, SortModelItem } from '../api/types.js';
import { getRawCellValue } from '../values/cell-value.js';

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

function toComparableTimestamp(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function isDefaultBlank(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

function defaultCompareValues(
  a: unknown,
  b: unknown,
  dataType?: 'text' | 'number' | 'date' | 'boolean',
): number {
  const aNil = isDefaultBlank(a);
  const bNil = isDefaultBlank(b);
  if (aNil && bNil) return 0;
  if (aNil) return 1;
  if (bNil) return -1;

  if (dataType === 'number' || (typeof a === 'number' && typeof b === 'number')) {
    return Number(a) - Number(b);
  }

  if (dataType === 'date' || (a instanceof Date && b instanceof Date)) {
    return toComparableTimestamp(a) - toComparableTimestamp(b);
  }

  if (dataType === 'boolean' || (typeof a === 'boolean' && typeof b === 'boolean')) {
    return Number(Boolean(a)) - Number(Boolean(b));
  }

  return collator.compare(String(a), String(b));
}

export function sortRowNodes<TData>(
  nodes: RowNode<TData>[],
  sortModel: SortModelItem[],
  columns: ResolvedColDef<TData, unknown>[],
  api: GridApi<TData>,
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
    );

  if (activeSorts.length === 0) {
    return [...nodes];
  }

  // Pre-extract values once per row per sorted column to avoid repeated getters during sort
  const decorated = nodes.map((node) => ({
    node,
    values: activeSorts.map(({ colDef }) => getRawCellValue(node, colDef, api)),
  }));

  decorated.sort((entryA, entryB) => {
    for (let i = 0; i < activeSorts.length; i++) {
      const { item, colDef } = activeSorts[i]!;
      const valA = entryA.values[i];
      const valB = entryB.values[i];

      let cmp: number;
      const blankCheck =
        typeof colDef.sortBlanksLast === 'function'
          ? colDef.sortBlanksLast
          : colDef.sortBlanksLast === true ||
              (!colDef.comparator && colDef.sortBlanksLast !== false)
            ? isDefaultBlank
            : null;

      if (blankCheck) {
        const aBlank = blankCheck(valA);
        const bBlank = blankCheck(valB);
        if (aBlank && bBlank) {
          cmp = 0;
        } else if (aBlank) {
          // Keep blank values at the bottom regardless of sort direction
          return 1;
        } else if (bBlank) {
          return -1;
        } else {
          cmp = colDef.comparator
            ? colDef.comparator(valA, valB, entryA.node, entryB.node)
            : defaultCompareValues(valA, valB, colDef.dataType);
        }
      } else if (colDef.comparator) {
        cmp = colDef.comparator(valA, valB, entryA.node, entryB.node);
      } else {
        cmp = defaultCompareValues(valA, valB, colDef.dataType);
      }

      if (cmp !== 0) {
        return item.sort === 'asc' ? cmp : -cmp;
      }
    }
    return entryA.node.sourceIndex - entryB.node.sourceIndex;
  });

  return decorated.map((entry) => entry.node);
}
