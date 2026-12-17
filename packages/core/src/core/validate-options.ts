/**
 * Development-time checks of grid options, column definitions and sort and filter models.
 * TypeScript catches all of these, so they are for plain JavaScript, JSON or server-driven
 * configs and `as any` ports from other grids. Every problem logs one console warning (once per
 * page) and nothing is changed: the grid behaves as it would without the check. Off when
 * `process.env.NODE_ENV` is `'production'`, so bundlers that replace it can drop the checks.
 */

// Core has no @types/node: declare just what the production check reads
declare const process: { env: Record<string, string | undefined> };

const PREFIX = '[stramien]';
const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`${PREFIX} ${message}`);
}

/** Forgets the warnings given so far, so they are given again. For tests. @internal */
export function resetOptionWarnings(): void {
  warned.clear();
}

/**
 * The middle of every warning about an absent module: what is missing, how to add it, and where
 * the shipped docs list the modules (an install from a mirror has no access to the repository).
 * @internal
 */
export function needsModule(id: string): string {
  return `needs the "${id}" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component; "Smaller bundles" in the README of @stramien/core lists them)`;
}

/**
 * Whether the checks run: not when `process.env.NODE_ENV` is `'production'`. Bundlers replace
 * `process.env.NODE_ENV` by its value, but not `typeof process`, so a `typeof` guard would stay
 * true in a production browser bundle; the replaced expression decides here on its own. In a
 * browser without the replacement, reading `process` throws and the checks run.
 * @internal
 */
export function optionValidationEnabled(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    return true;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const show = (v: unknown): string => {
  if (typeof v === 'string') return `"${v}"`;
  if (typeof v === 'function') return 'a function';
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
};

/**
 * Grid options common in other grids that Stramien spells differently or does not need, with what to use instead. Exported for tests. @internal
 */
export const OPTION_HINTS: Record<string, string> = {
  domLayout: "use heightMode: 'content' for domLayout: 'autoHeight'",
  autoGroupColumnDef: 'use autoGroupColumn: { headerName, width, minWidth }',
  groupDisplayType: 'use autoGroupColumn, or treeColumnId to show groups in one of your columns',
  grandTotalRow: 'use pinnedBottomSummary',
  getRowStyle: 'use getRowClass with CSS',
  rowStyle: 'use getRowClass with CSS',
  rowClass: 'use getRowClass',
  getRowNodeId: 'use getRowId',
  immutableData: 'use getRowId',
  enableRangeSelection: 'use cellSelection: true',
  enableFillHandle: "use cellSelection: { handle: { mode: 'fill' } }",
  rowMultiSelectWithClick: 'use rowSelection: { enableClickSelection: true }',
  suppressRowClickSelection: 'use rowSelection: { enableClickSelection: false }',
  isRowSelectable: 'use rowSelection: { isRowSelectable }',
  overlayNoRowsTemplate: 'use noRowsMessage',
  noRowsOverlayComponent: 'use noRowsMessage',
  overlayLoadingTemplate: 'use loading, or loadingSkeleton',
  loadingOverlayComponent: 'use loading, or loadingSkeleton',
  datasource: 'use serverSideDatasource',
  statusBar: 'cellSelectionSummary shows Sum / Avg / Min / Max / Count of the selected cells',
  sideBar: 'use filterPanel for a filter sidebar, columnChooser for a column picker',
  includeHiddenColumnsInQuickFilter: 'not needed: the global search reads hidden columns too',
  suppressCsvExport: 'use csvExport: false',
  suppressExcelExport: 'use excelExport: false',
  suppressMovableColumns: 'use defaultColDef: { movable: false }',
  defaultCsvExportParams: 'use csvExport: { ...params }',
  defaultExcelExportParams: 'use excelExport: { ...params }',
  components: 'register named editors in cellEditors; a cellRenderer is given on the column',
  frameworkComponents:
    'register named editors in cellEditors; a cellRenderer is given on the column',
  getLocaleText: 'use localeText',
  onFirstDataRendered: 'use onGridReady: client-side rows are rendered before it fires',
  onColumnVisible: 'use onColumnVisibilityChanged',
  onStateUpdated: 'use onStateChanged',
  onColumnPivotChanged: 'use onPivotChanged',
  onColumnPivotModeChanged: 'use onPivotChanged',
  onRangeSelectionChanged: 'use onCellSelectionChanged',
  onCellEditingStopped: 'use onCellValueChanged',
};

/** Levenshtein distance, capped: returns `max + 1` once it is over `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] ?? max + 1;
}

/** The known option a misspelled one most likely means, if one is close. */
function closestKey(key: string, known: ReadonlySet<string>): string | undefined {
  const lower = key.toLowerCase();
  let best: string | undefined;
  let bestDistance = key.length >= 8 ? 2 : 1;
  for (const k of known) {
    if (k.toLowerCase() === lower) return k;
    const d = editDistance(lower, k.toLowerCase(), bestDistance);
    if (d <= bestDistance && (best === undefined || d < bestDistance)) {
      best = k;
      bestDistance = d;
    }
  }
  return key.length >= 4 ? best : undefined;
}

function unknownOptionMessage(key: string, known: ReadonlySet<string>): string {
  const head = `Unknown grid option "${key}"`;
  const hint = Object.hasOwn(OPTION_HINTS, key) ? OPTION_HINTS[key] : undefined;
  if (hint) return `${head}: ${hint}.`;
  const close = closestKey(key, known);
  if (close) return `${head}. Did you mean "${close}"?`;
  if (/^suppress[A-Z]/.test(key)) {
    return `${head}. Stramien has no suppress* grid options: features are turned on and off with their own option (for example csvExport: false), and per column on the column definition.`;
  }
  return `${head}; it is ignored.`;
}

const ROW_SELECTION_MODES: Record<string, 'single' | 'multiple'> = {
  multiRow: 'multiple',
  singleRow: 'single',
  multi: 'multiple',
};

function validateRowSelection(value: unknown): void {
  if (value === undefined || value === null || value === false) return;
  if (value === 'single' || value === 'multiple') return;
  if (typeof value === 'string') {
    const hint = Object.hasOwn(ROW_SELECTION_MODES, value) ? ROW_SELECTION_MODES[value] : undefined;
    warnOnce(
      hint
        ? `rowSelection "${value}" is not a Stramien selection mode: use rowSelection: '${hint}'.`
        : `rowSelection ${show(value)} is not a selection mode: use 'single' or 'multiple'.`,
    );
    return;
  }
  if (!isRecord(value)) {
    warnOnce(
      `rowSelection ${show(value)} is not valid: use 'single', 'multiple' or { mode: 'single' | 'multiple', ... }.`,
    );
    return;
  }
  const mode = value.mode;
  if (mode === 'single' || mode === 'multiple') return;
  const hint =
    typeof mode === 'string' && Object.hasOwn(ROW_SELECTION_MODES, mode)
      ? ROW_SELECTION_MODES[mode]
      : undefined;
  warnOnce(
    hint
      ? `rowSelection.mode "${mode}" is not a Stramien selection mode: use mode: '${hint}' (checkboxes and the header checkbox are on by default only for 'multiple').`
      : `rowSelection.mode ${show(mode)} is not a selection mode: use 'single' or 'multiple'.`,
  );
}

const FILTER_TYPES: readonly string[] = ['text', 'number', 'date', 'set'];
const FOREIGN_FILTERS: Record<string, string> = {
  agTextColumnFilter: 'text',
  agNumberColumnFilter: 'number',
  agDateColumnFilter: 'date',
  agSetColumnFilter: 'set',
};

/** Names of `createBuiltInColumnTypes()` (column-types.ts), for a hint when they are missing. */
const BUILT_IN_TYPE_NAMES: readonly string[] = [
  'currency',
  'accounting',
  'percent',
  'bar',
  'badge',
  'boolean',
  'sparkline',
  'relativeTime',
  'image',
  'rating',
];
const FOREIGN_COLUMN_TYPES: Record<string, string> = {
  numericColumn: "use dataType: 'number' and align: 'right'",
  rightAligned: "use align: 'right'",
};

function describeColumn(def: Record<string, unknown>, fallback: string): string {
  const id = def.colId ?? def.field ?? def.headerName;
  return typeof id === 'string' && id !== '' ? `column "${id}"` : fallback;
}

function validateColDef(
  def: Record<string, unknown>,
  where: string,
  columnTypes: Record<string, unknown> | undefined,
  missingModule: ((key: string) => string | undefined) | undefined,
): void {
  const pinned = def.pinned;
  if (pinned !== undefined && pinned !== null && pinned !== 'left' && pinned !== 'right') {
    warnOnce(
      pinned === true
        ? `pinned: true on ${where}: use pinned: 'left' (or 'right').`
        : pinned === false
          ? `pinned: false on ${where}: use pinned: null for an unpinned column.`
          : `pinned ${show(pinned)} on ${where} is not valid: use 'left', 'right' or null.`,
    );
  }

  const filter = def.filter;
  if (filter !== undefined && filter !== null && typeof filter !== 'boolean') {
    const type = isRecord(filter) ? filter.type : filter;
    if (!(typeof type === 'string' && FILTER_TYPES.includes(type))) {
      const foreignFilter =
        typeof type === 'string' && Object.hasOwn(FOREIGN_FILTERS, type)
          ? FOREIGN_FILTERS[type]
          : undefined;
      warnOnce(
        foreignFilter
          ? `filter "${type}" on ${where} is not a Stramien filter type: use filter: '${foreignFilter}'.`
          : typeof filter === 'function'
            ? `filter on ${where} is a component: use filter: { type, predicate } for a custom filter.`
            : `filter ${show(type)} on ${where} is not a filter type: use true, 'text', 'number', 'date', 'set' or { type, predicate }.`,
      );
    }
  }

  const typeSpec = def.type;
  if (typeSpec !== undefined && typeSpec !== null) {
    const names = Array.isArray(typeSpec) ? typeSpec : [typeSpec];
    for (const name of names) {
      if (typeof name === 'string' && columnTypes && Object.hasOwn(columnTypes, name)) continue;
      const foreignHint =
        typeof name === 'string' && Object.hasOwn(FOREIGN_COLUMN_TYPES, name)
          ? FOREIGN_COLUMN_TYPES[name]
          : undefined;
      const builtIn = typeof name === 'string' && BUILT_IN_TYPE_NAMES.includes(name);
      warnOnce(
        foreignHint
          ? `Column type "${name}" on ${where} is not a Stramien column type: ${foreignHint}.`
          : builtIn
            ? `Unknown column type "${name}" on ${where}: pass columnTypes: createBuiltInColumnTypes() to use the built-in types.`
            : `Unknown column type ${show(name)} on ${where}: define it in columnTypes. The type is ignored.`,
      );
    }
  }

  if (!missingModule) return;
  for (const key of Object.keys(def)) {
    const value = def[key];
    if (value === undefined || value === false) continue;
    const id = missingModule(key);
    if (id !== undefined) {
      warnOnce(`Column option "${key}" on ${where} ${needsModule(id)}. The option is ignored.`);
    }
  }
}

/**
 * Checks column definitions, `defaultColDef` and the `columnTypes` presets: `pinned`,
 * `filter` and `type` values, and with `missingModule` (the id of the absent module that owns
 * a column key, if any; see missing-features.ts) the keys of absent modules that are set
 * (undefined and false, which leave the feature off, do not warn). Warns once per problem;
 * changes nothing.
 */
export function validateColumnDefs(
  columnDefs: unknown,
  defaultColDef: unknown,
  columnTypes: unknown,
  missingModule?: (key: string) => string | undefined,
): void {
  if (!optionValidationEnabled()) return;
  const types = isRecord(columnTypes) ? columnTypes : undefined;
  if (isRecord(defaultColDef)) {
    validateColDef(defaultColDef, 'defaultColDef', types, missingModule);
  }
  if (types) {
    for (const [name, preset] of Object.entries(types)) {
      if (isRecord(preset)) validateColDef(preset, `column type "${name}"`, types, missingModule);
    }
  }
  if (!Array.isArray(columnDefs)) return;
  const visit = (items: unknown[], path: string) => {
    items.forEach((item, i) => {
      if (!isRecord(item)) return;
      const itemPath = `${path}[${i}]`;
      if (Array.isArray(item.children)) {
        visit(item.children, `${itemPath}.children`);
        return;
      }
      validateColDef(item, describeColumn(item, `columnDefs${itemPath}`), types, missingModule);
    });
  };
  visit(columnDefs, '');
}

/** Checks the `sort` of every sort model item (`'asc'` or `'desc'`). Changes nothing. */
export function validateSortModel(model: unknown, source: string): void {
  if (!optionValidationEnabled() || model === undefined || model === null) return;
  if (!Array.isArray(model)) {
    warnOnce(`${source}: the sort model must be an array of { colId, sort }.`);
    return;
  }
  for (const item of model) {
    if (!isRecord(item) || typeof item.colId !== 'string') {
      warnOnce(`${source}: sort model item ${show(item)} needs a colId and a sort.`);
      continue;
    }
    const sort = item.sort;
    if (sort === 'asc' || sort === 'desc') continue;
    const lower = typeof sort === 'string' ? sort.toLowerCase() : undefined;
    warnOnce(
      lower === 'asc' || lower === 'desc'
        ? `${source}: sort "${sort}" for column "${item.colId}" must be lower case: use '${lower}'.`
        : `${source}: sort ${show(sort)} for column "${item.colId}" is not valid: use 'asc' or 'desc', or leave the column out of the model.`,
    );
  }
}

/**
 * Checks a filter model (column id to column filter): each filter's `filterType`, and that a
 * text, number or date filter has an `operator`. `type` and `filter` keys and a combined
 * model (`conditions`), as other grids write them, get a hint: the grid does not read them, so such a filter
 * does not filter as meant. Changes nothing.
 */
export function validateFilterModel(model: unknown, source: string): void {
  if (!optionValidationEnabled() || model === undefined || model === null) return;
  if (!isRecord(model)) {
    warnOnce(`${source}: the filter model must be an object of column id to column filter.`);
    return;
  }
  for (const [colId, filter] of Object.entries(model)) validateColumnFilter(colId, filter, source);
}

/** Checks the filter of one column (see {@link validateFilterModel}). Changes nothing. */
export function validateColumnFilter(colId: string, filter: unknown, source: string): void {
  if (!optionValidationEnabled() || filter === undefined || filter === null) return;
  const where = `${source}: the filter of column "${colId}"`;
  if (!isRecord(filter)) {
    warnOnce(`${where} is not a column filter: use { filterType, operator, value }.`);
    return;
  }
  const filterType = filter.filterType;
  if (typeof filterType !== 'string' || !FILTER_TYPES.includes(filterType)) {
    warnOnce(`${where} has filterType ${show(filterType)}: use 'text', 'number', 'date' or 'set'.`);
    return;
  }
  if (filterType === 'set') return;
  if (Array.isArray(filter.conditions)) {
    warnOnce(
      `${where} is a combined model (operator and conditions), which Stramien does not read: use the first condition with join and condition2.`,
    );
    return;
  }
  if ('operator' in filter) return;
  warnOnce(
    'type' in filter || 'filter' in filter
      ? `${where} uses type and filter keys, which Stramien does not read: use operator and value (and valueTo for filterTo). As given it filters nothing.`
      : `${where} has no operator, so it filters nothing.`,
  );
}

/**
 * Warns about the column ids in `ids` for which `hasColumn` is false (an unknown colId in a
 * sort model, filter model or restored state). Changes nothing.
 */
export function validateColumnIds(
  ids: Iterable<string>,
  source: string,
  hasColumn: (colId: string) => boolean,
): void {
  if (!optionValidationEnabled()) return;
  for (const id of ids) {
    if (typeof id !== 'string' || hasColumn(id)) continue;
    warnOnce(
      `${source}: no column has the id "${id}". A column's id is its colId, or its field when it has none.`,
    );
  }
}

/**
 * Values that leave an option's feature off, besides undefined and false: setting an option of
 * an absent module to one of them does not warn (`layout: 'table'`, the table every grid has).
 */
const FEATURE_OFF_VALUES: Readonly<Record<string, unknown>> = { layout: 'table' };

/**
 * What the grid does with an option value whose module is absent (see MODULE_OPTION_VALUES),
 * by option key: the end of the warning.
 */
const MISSING_VALUE_EFFECTS: Readonly<Record<string, string>> = {
  rowModelType: 'The grid loads no rows and shows the error overlay.',
  pagination: 'The rows are still paged, but no pager shows.',
};

/**
 * Checks grid options: unknown keys (with the Stramien name for options of other grids and a
 * suggestion for typos), `rowSelection`, the column definitions, `initialSortModel` and
 * `initialFilterModel`.
 * `options` holds the keys to check (all options, or an update); `merged` is the whole set
 * after it, for `columnTypes`. `knownKeys` are the option names. `missingModule` gives the id
 * of the absent module that owns an option, if any (see missing-features.ts): setting such an
 * option warns, while undefined and false, which leave the feature off, do not (nor do the
 * values of FEATURE_OFF_VALUES). `missingColumnModule` does the same for the column keys (see
 * validateColumnDefs). `missingValueModule` gives the id of the absent module that owns an
 * option's value, if any (`rowModelType: 'serverSide'`, `pagination: true`, see
 * MODULE_OPTION_VALUES): setting such a value warns with what the grid does instead (see
 * MISSING_VALUE_EFFECTS), and the option stays. Changes nothing.
 */
export function validateGridOptions(
  options: object,
  merged: object,
  knownKeys: ReadonlySet<string>,
  missingModule?: (key: string) => string | undefined,
  missingColumnModule?: (key: string) => string | undefined,
  missingValueModule?: (key: string, value: unknown) => string | undefined,
): void {
  if (!optionValidationEnabled() || !isRecord(options)) return;
  for (const key of Object.keys(options)) {
    if (!knownKeys.has(key)) warnOnce(unknownOptionMessage(key, knownKeys));
    const value = options[key];
    const valueId = missingValueModule?.(key, value);
    if (valueId !== undefined) {
      const effect = Object.hasOwn(MISSING_VALUE_EFFECTS, key)
        ? MISSING_VALUE_EFFECTS[key]
        : 'The option stays set.';
      warnOnce(`Grid option "${key}": ${JSON.stringify(value)} ${needsModule(valueId)}. ${effect}`);
    }
    if (!missingModule || value === undefined || value === false) continue;
    if (Object.hasOwn(FEATURE_OFF_VALUES, key) && FEATURE_OFF_VALUES[key] === value) continue;
    // An event handler of an absent module does no harm: its event never fires. The React, Vue
    // and Angular components pass a handler for every event, so a warning here would fire on
    // every grid they create.
    if (/^on[A-Z]/.test(key)) continue;
    const id = missingModule(key);
    if (id !== undefined) {
      warnOnce(`Grid option "${key}" ${needsModule(id)}. The option is ignored.`);
    }
  }
  if ('rowSelection' in options) validateRowSelection(options.rowSelection);
  if ('columnDefs' in options || 'defaultColDef' in options || 'columnTypes' in options) {
    // The whole set: new columnTypes can make the existing columns' types unknown
    const all = merged as Record<string, unknown>;
    validateColumnDefs(all.columnDefs, all.defaultColDef, all.columnTypes, missingColumnModule);
  }
  if ('initialSortModel' in options)
    validateSortModel(options.initialSortModel, 'initialSortModel');
  if ('initialFilterModel' in options)
    validateFilterModel(options.initialFilterModel, 'initialFilterModel');
}
