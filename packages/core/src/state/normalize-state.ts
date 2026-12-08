import type {
  BuiltInAggFunc,
  ColumnFilterModel,
  ColumnStateItem,
  FilterModel,
  GridLayout,
  GridState,
  SortModelItem,
} from '../api/types.js';

const LAYOUTS: readonly GridLayout[] = ['table', 'list', 'gallery'];
const AGG_FUNCS: readonly BuiltInAggFunc[] = ['sum', 'avg', 'min', 'max', 'count'];
const FILTER_TYPES: readonly string[] = ['text', 'number', 'date', 'set'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function normalizeColumn(
  item: unknown,
  path: string,
  issues: string[],
): Partial<ColumnStateItem> | null {
  if (!isRecord(item) || typeof item.colId !== 'string') {
    issues.push(path);
    return null;
  }
  const out: Partial<ColumnStateItem> = { colId: item.colId };
  if (item.width !== undefined) {
    if (typeof item.width === 'number' && Number.isFinite(item.width) && item.width > 0) {
      out.width = item.width;
    } else issues.push(`${path}.width`);
  }
  if (item.pinned !== undefined) {
    if (item.pinned === 'left' || item.pinned === 'right' || item.pinned === null) {
      out.pinned = item.pinned;
    } else issues.push(`${path}.pinned`);
  }
  if (item.hide !== undefined) {
    if (typeof item.hide === 'boolean') out.hide = item.hide;
    else issues.push(`${path}.hide`);
  }
  if (item.aggFunc !== undefined) {
    if (item.aggFunc === null || AGG_FUNCS.includes(item.aggFunc as BuiltInAggFunc)) {
      out.aggFunc = item.aggFunc as BuiltInAggFunc | null;
    } else issues.push(`${path}.aggFunc`);
  }
  return out;
}

function normalizeStringList(value: unknown, path: string, issues: string[]): string[] | null {
  if (!Array.isArray(value)) {
    issues.push(path);
    return null;
  }
  const out: string[] = [];
  value.forEach((v, i) => {
    if (typeof v === 'string') out.push(v);
    else issues.push(`${path}[${i}]`);
  });
  return out;
}

function normalizeColumnFilter(
  model: unknown,
  path: string,
  issues: string[],
): ColumnFilterModel | null {
  if (!isRecord(model) || !FILTER_TYPES.includes(model.filterType as string)) {
    issues.push(path);
    return null;
  }
  if (model.filterType === 'set') {
    const values = normalizeStringList(model.values, `${path}.values`, issues);
    return values ? ({ ...model, values } as unknown as ColumnFilterModel) : null;
  }
  const filterType = model.filterType as 'text' | 'number' | 'date';
  if (!isValidCondition(filterType, model)) {
    issues.push(path);
    return null;
  }
  const out = { ...model };
  if (out.condition2 !== undefined && !isValidCondition(filterType, out.condition2)) {
    issues.push(`${path}.condition2`);
    delete out.condition2;
    delete out.join;
  }
  return out as unknown as ColumnFilterModel;
}

/** A text, number or date condition whose operator and values have the right types. */
function isValidCondition(filterType: 'text' | 'number' | 'date', cond: unknown): boolean {
  if (!isRecord(cond)) return false;
  if (cond.operator !== undefined && typeof cond.operator !== 'string') return false;
  const valueType = filterType === 'number' ? 'number' : 'string';
  // Text values are strings; number and date values may also be null (no value yet)
  const ok = (v: unknown) =>
    v === undefined || typeof v === valueType || (filterType !== 'text' && v === null);
  return ok(cond.value) && ok(cond.valueTo);
}

/**
 * Restored grid state (`initialState`, `applyState`) with every field type-checked. State
 * usually comes from `JSON.parse` of storage or a URL, so it can hold anything: invalid
 * fields and entries are dropped (their paths pushed onto `issues`) and the rest is kept,
 * instead of letting a bad value throw inside the grid. Column ids are not checked against
 * the columns: the grid already ignores ids it does not know.
 */
export function normalizeState(input: unknown, issues: string[] = []): Partial<GridState> {
  if (input === undefined || input === null) return {};
  if (!isRecord(input)) {
    issues.push('state');
    return {};
  }
  const out: Partial<GridState> = {};

  if (input.columns !== undefined) {
    if (Array.isArray(input.columns)) {
      const columns: ColumnStateItem[] = [];
      input.columns.forEach((item, i) => {
        const col = normalizeColumn(item, `columns[${i}]`, issues);
        // pinned and hide may be left out: applyColumnState reads them as null and false
        if (col) columns.push(col as ColumnStateItem);
      });
      out.columns = columns;
    } else issues.push('columns');
  }

  if (input.layout !== undefined) {
    if (LAYOUTS.includes(input.layout as GridLayout)) out.layout = input.layout as GridLayout;
    else issues.push('layout');
  }

  if (input.rowGroupColumns !== undefined) {
    const ids = normalizeStringList(input.rowGroupColumns, 'rowGroupColumns', issues);
    if (ids) out.rowGroupColumns = ids;
  }

  if (input.pivot !== undefined) {
    if (isRecord(input.pivot)) {
      const pivot: { mode: boolean; columns?: string[] } = { mode: Boolean(input.pivot.mode) };
      if (input.pivot.columns !== undefined) {
        const ids = normalizeStringList(input.pivot.columns, 'pivot.columns', issues);
        if (ids) pivot.columns = ids;
      }
      // Without columns, applyState keeps the pivot columns and initialState uses none
      out.pivot = pivot as GridState['pivot'];
    } else issues.push('pivot');
  }

  if (input.sortModel !== undefined) {
    if (Array.isArray(input.sortModel)) {
      const sortModel: SortModelItem[] = [];
      input.sortModel.forEach((item, i) => {
        if (
          isRecord(item) &&
          typeof item.colId === 'string' &&
          (item.sort === 'asc' || item.sort === 'desc')
        ) {
          sortModel.push({ colId: item.colId, sort: item.sort });
        } else issues.push(`sortModel[${i}]`);
      });
      out.sortModel = sortModel;
    } else issues.push('sortModel');
  }

  if (input.filterModel !== undefined) {
    if (isRecord(input.filterModel)) {
      const filterModel: FilterModel = {};
      for (const [colId, model] of Object.entries(input.filterModel)) {
        const filter = normalizeColumnFilter(model, `filterModel.${colId}`, issues);
        if (filter) filterModel[colId] = filter;
      }
      out.filterModel = filterModel;
    } else issues.push('filterModel');
  }

  if (input.quickFilterText !== undefined) {
    if (typeof input.quickFilterText === 'string') out.quickFilterText = input.quickFilterText;
    else issues.push('quickFilterText');
  }

  if (input.pagination !== undefined) {
    if (isRecord(input.pagination)) {
      const pagination: { currentPage?: number; pageSize?: number } = {};
      const { currentPage, pageSize } = input.pagination;
      if (currentPage !== undefined) {
        if (typeof currentPage === 'number' && Number.isFinite(currentPage) && currentPage >= 0) {
          pagination.currentPage = Math.floor(currentPage);
        } else issues.push('pagination.currentPage');
      }
      if (pageSize !== undefined) {
        if (typeof pageSize === 'number' && Number.isFinite(pageSize) && pageSize >= 1) {
          pagination.pageSize = Math.floor(pageSize);
        } else issues.push('pagination.pageSize');
      }
      // Either may be missing: applyState and initialState read them one at a time
      out.pagination = pagination as GridState['pagination'];
    } else issues.push('pagination');
  }

  return out;
}

/** {@link normalizeState}, with one console warning that lists what was dropped. */
export function normalizeStateWithWarning(input: unknown): Partial<GridState> {
  const issues: string[] = [];
  const state = normalizeState(input, issues);
  if (issues.length > 0) {
    console.warn(
      `Stramien: ignored invalid parts of the restored grid state: ${issues.join(', ')}.`,
    );
  }
  return state;
}
