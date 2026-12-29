export type LocaleTextParams = Record<string, string | number>;

const PLACEHOLDER = /\{(\w+)\}/g;

/** Fills `{name}` placeholders; unknown names are left as they are. */
export function formatLocaleText(template: string, params?: LocaleTextParams): string {
  if (!params) return template;
  return template.replace(PLACEHOLDER, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/**
 * A locale text that picks the singular or plural template by a count placeholder (the grid
 * passes counts already formatted, e.g. `'1'` or `'1,234'`). `singularFor` lists the counts
 * that take the singular form (French also uses it for 0).
 */
export function plural(
  singular: string,
  pluralForm: string,
  countKey = 'count',
  singularFor: readonly string[] = ['1'],
): (params: LocaleTextParams) => string {
  return (params) =>
    formatLocaleText(
      singularFor.includes(String(params[countKey])) ? singular : pluralForm,
      params,
    );
}

/**
 * Every piece of text the grid shows or announces, in English. Override any of them with the
 * `localeText` grid option. `{name}` placeholders are filled in by the grid; a function value
 * gets the same values as an object. Texts with a count are such functions (`plural()`), so
 * they read `1 row` / `2 rows`.
 *
 * Commands, menu items, select options and titles are in Title Case ("Clear Filters", "Export
 * All Rows as CSV"), with articles, conjunctions and prepositions of up to three letters in lower
 * case. Messages, placeholders, field labels and text only screen readers hear are in sentence
 * case. `locale-text-casing.test.ts` checks the Title Case keys.
 */
export const DEFAULT_LOCALE_TEXT = {
  /**
   * The language of these texts, as a BCP 47 code. Not shown anywhere: packages that bring
   * their own translations (such as `@stramien/charts`) pick theirs by it.
   */
  localeCode: 'en',
  // Grid
  gridLabel: 'Data Grid',
  loading: 'Loading…',
  retry: 'Retry',
  noRows: 'No rows to display',
  noMatchingRows: 'No matching rows found',
  loadError: 'Failed to load rows from server',
  summaryLabel: 'Summary',

  // Toolbar
  searchPlaceholder: 'Search all columns…',
  searchLabel: 'Search all columns',
  clearSearch: 'Clear search',
  clearFilters: 'Clear Filters',
  columns: 'Columns',
  exportCsv: 'Export CSV',
  exportExcel: 'Export Excel',
  /** Confirmation after an export. Placeholders: `{count}`, `{fileName}`. */
  exportDone: plural('Exported {count} row to {fileName}', 'Exported {count} rows to {fileName}'),
  /** After a toolbar or context menu export that could not build its file. */
  exportFailed: 'Export failed',
  expandAll: 'Expand All',
  collapseAll: 'Collapse All',
  /** Result count without filters. Placeholders: `{count}`. */
  rowCount: plural('{count} row', '{count} rows'),
  /** Result count while filtered. Placeholders: `{filtered}`, `{total}`. */
  rowCountFiltered: plural(
    'Showing {filtered} of {total} row',
    'Showing {filtered} of {total} rows',
    'total',
  ),

  // Header
  selectAllRows: 'Select all rows',
  /** Placeholders: `{column}`. */
  filterColumn: 'Filter {column}',
  /** Placeholders: `{column}`. */
  columnActions: 'Column actions for {column}',

  // Floating filters
  /** Placeholders: `{column}`. */
  floatingFilterPlaceholder: 'Filter {column}…',
  floatingNumberFilterHint: 'A number, a comparison (<20, <=20, >50, >=50, !=0) or a range (10-20)',
  /** Placeholders: `{column}`. */
  clearColumnFilter: 'Clear filter on {column}',
  floatingSetAll: 'All',
  /** Placeholders: `{count}`. */
  selectedCount: '{count} selected',

  // Rows and cells
  /** Placeholders: `{index}` (1-based). */
  selectRow: 'Select row {index}',
  expandRowDetails: 'Expand row details',
  collapseRowDetails: 'Collapse row details',
  /** Placeholders: `{id}`. */
  rowDetails: 'Details for row {id}',
  /** Placeholders: `{label}`. The `treeToggleLabel` option takes precedence. */
  treeToggle: 'Toggle {label}',
  /** Placeholders: `{column}`. */
  editCell: 'Edit {column}',
  /** Placeholders: `{error}`. */
  editNotSaved: 'Edit not saved: {error}',
  /** `booleanColumn` label of true, unless the column sets `trueLabel`. */
  booleanTrue: 'Yes',
  /** `booleanColumn` label of false, unless the column sets `falseLabel`. */
  booleanFalse: 'No',
  /** What screen readers hear for a `ratingColumn` cell. Placeholders: `{rating}`, `{max}`. */
  ratingLabel: '{rating} out of {max}',
  /** A `ratingColumn` cell with reviews. Placeholders: `{rating}`, `{max}`, `{count}`. */
  ratingLabelWithReviews: plural(
    '{rating} out of {max}, {count} review',
    '{rating} out of {max}, {count} reviews',
  ),
  /** Shown in the number editor when the browser cannot read its text as a number. */
  editorInvalidNumber: 'Enter a valid number',
  /**
   * Last, disabled option of a `select` editor without `values` when the column has more than
   * 500 distinct values (only the first 500 are listed). Placeholders: `{count}`.
   */
  cellEditorMoreValues: plural('{count} more value not listed', '{count} more values not listed'),
  /** Keyboard hint in the footer of the `largeText` editor. */
  largeTextEditorHint: 'Enter to save · Shift+Enter for new line · Esc to cancel',
  /** Character counter of the `largeText` editor with `maxLength`. Placeholders: `{count}`, `{max}`. */
  largeTextEditorCounter: '{count} / {max}',

  // Pagination
  pageSize: 'Page size:',
  rowsPerPage: 'Rows per page',
  firstPage: 'First page',
  previousPage: 'Previous page',
  nextPage: 'Next page',
  lastPage: 'Last page',
  /** Rows shown on this page. Placeholders: `{start}`, `{end}`, `{total}`. */
  pageRange: '{start}–{end} of {total}',
  /** Placeholders: `{page}`, `{total}`. */
  pageOf: 'Page {page} of {total}',

  // Column chooser
  findColumn: 'Find column…',
  showAllColumns: 'Show All',
  resetLayout: 'Reset Layout',
  /** Column chooser, in place of the column list while pivot mode is on. */
  columnChooserPivotNote: 'Not available in pivot mode',

  // Column menu
  menuSortAscending: 'Sort Ascending',
  menuSortDescending: 'Sort Descending',
  menuClearSort: 'Clear Sort',
  /** Opens the column's filter. */
  menuFilter: 'Filter…',
  menuClearFilter: 'Clear Filter',
  pinTooNarrow: 'The grid is too narrow to pin columns',
  pinLeft: 'Pin Left',
  pinRight: 'Pin Right',
  noPin: 'No Pin',
  moveColumnLeft: 'Move Left',
  moveColumnRight: 'Move Right',
  /** Placeholders: `{column}`, `{position}`, `{count}`. */
  columnMovedTo: '{column} moved to column {position} of {count}',
  /** Keyboard column resize (Alt+ArrowLeft/Right). Placeholders: `{column}`, `{width}` (px). */
  columnResizedTo: '{column} is now {width} pixels wide',
  autoSizeColumn: 'Auto-Size Column',
  fitAllColumns: 'Fit All Columns',
  hideColumn: 'Hide Column',
  /** Row grouping. Placeholders: `{column}`. */
  groupBy: 'Group by {column}',
  /** Row grouping. Placeholders: `{column}`. */
  ungroup: 'Ungroup {column}',
  /** Pivoting. Placeholders: `{column}`. */
  pivotBy: 'Pivot by {column}',
  /** Pivoting. Placeholders: `{column}`. */
  stopPivotBy: 'Stop Pivoting by {column}',
  leavePivotMode: 'Leave Pivot Mode',
  /** Header of a pivot value column. Placeholders: `{agg}`, `{column}`. */
  pivotValueHeader: '{agg} of {column}',
  pivotTotal: 'Total',
  /** Pivoting. Placeholders: `{column}`. */
  pivotTotalOf: 'Total {column}',
  pivotAggSum: 'Sum',
  pivotAggAvg: 'Average',
  pivotAggMin: 'Min',
  pivotAggMax: 'Max',
  pivotAggCount: 'Count',
  groupBarLabel: 'Grouping and pivot',
  groupBarRows: 'Rows',
  groupBarColumns: 'Columns',
  groupBarValues: 'Values',
  groupBarPivot: 'Pivot',
  groupBarNoRows: 'No grouping',
  groupBarNoColumns: 'None',
  groupBarNoValues: 'Count of rows',
  groupBarAddRows: 'Group Rows by…',
  groupBarAddColumns: 'Split Columns by…',
  groupBarAddValues: 'Add a Value',
  /** Group bar. Placeholders: `{column}`. */
  groupBarRemove: 'Remove {column}',
  /** Group bar, a value chip. Placeholders: `{value}` (e.g. "Sum of Revenue"). */
  groupBarChangeAgg: '{value}: change how it is totalled',
  /** Column chooser tooltip of a column hidden because the rows are grouped by it. */
  groupHiddenHint: 'Hidden while the rows are grouped by this column',
  showHiddenColumns: 'Show Hidden Columns',
  /** Placeholders: `{column}`. */
  showColumn: 'Show "{column}"',

  // Filter popover
  /** Placeholders: `{column}`. */
  filterTitle: 'Filter: {column}',
  filterContains: 'Contains',
  filterNotContains: 'Does Not Contain',
  filterEquals: 'Equals',
  filterTextNotEqual: 'Does Not Equal',
  filterNotEqual: 'Not Equal',
  filterStartsWith: 'Starts With',
  filterEndsWith: 'Ends With',
  filterBlank: 'Blank',
  filterNotBlank: 'Not Blank',
  filterLessThan: 'Less Than',
  filterLessThanOrEqual: 'Less Than or Equal',
  filterGreaterThan: 'Greater Than',
  filterGreaterThanOrEqual: 'Greater Than or Equal',
  filterInRange: 'In Range',
  rowNumberHeader: 'Row number',
  /** The header of the master-detail toggle column, for screen readers. */
  detailColumnHeader: 'Row details',
  findPlaceholder: 'Find…',
  findLabel: 'Find in grid',
  findPrevious: 'Previous match',
  findNext: 'Next match',
  findNone: 'No matches',
  findCount: '{current} of {total}',
  findTotal: plural('{total} match', '{total} matches', 'total'),
  filterAnd: 'AND',
  filterOr: 'OR',
  filterJoinLabel: 'Combine the conditions with',
  filterSecondCondition: 'Second condition',
  filterBefore: 'Before',
  filterAfter: 'After',
  filterValuePlaceholder: 'Filter value…',
  filterFromPlaceholder: 'Value…',
  filterToPlaceholder: 'To value…',
  searchValues: 'Search values…',
  selectAll: '(Select All)',
  /** Below a set filter list that shows only its first 500 values. Placeholders: `{count}`. */
  setFilterRefineSearch: 'Refine your search to see {count} more',
  /** Last option of a floating set filter with more than 500 values; opens the column's filter. */
  setFilterMoreValues: 'More…',
  /** Label of the empty-value choice in set filters (the filter model keeps `(Blank)`). */
  blankValue: '(Blank)',
  clearFilter: 'Clear',
  applyFilter: 'Apply',

  // Date fields in the grid's `locale`, and the time of a date filter
  /** The letters of the pattern a date is typed in (`dd-mm-yyyy`); the locale gives the order. */
  dateFieldDay: 'dd',
  dateFieldMonth: 'mm',
  dateFieldYear: 'yyyy',
  dateFieldOpen: 'Choose date',
  dateFieldTime: 'Time',
  /** Placeholders: `{format}` (e.g. dd-mm-yyyy). */
  dateFieldInvalid: 'Enter a date as {format}',
  /** Placeholders: `{format}` (e.g. 14:30). */
  timeFieldInvalid: 'Enter a time as {format}',
  calendarPreviousMonth: 'Previous month',
  calendarNextMonth: 'Next month',

  // Active filter summaries (floating row)
  /** Placeholders: `{value}`. */
  summaryBefore: 'before {value}',
  /** Placeholders: `{value}`. */
  summaryAfter: 'after {value}',
  /** Placeholders: `{value}`. */
  summaryNotContains: 'not “{value}”',
  summaryFiltered: 'Filtered',

  // Filter panel (filterPanel) and layouts (layoutToggle)
  filterPanelTitle: 'Filters',
  filterPanelClear: 'Clear All',
  filterPanelClearOne: 'Clear',
  filterPanelClose: 'Close filters',
  /** The sidebar's own button that hides it; the toolbar's Filters button shows it again. */
  filterPanelCollapse: 'Collapse filters',
  filterPanelToggle: 'Filters',
  /** Placeholders: `{count}`. */
  filterPanelToggleActive: 'Filters ({count})',
  /** Placeholders: `{count}`. */
  filterPanelShowMore: plural('Show {count} More', 'Show {count} More'),
  filterPanelShowLess: 'Show Less',
  /** The filter drawer's footer button that closes it. Placeholders: `{count}`. */
  filterPanelShowRows: plural('Show {count} Row', 'Show {count} Rows'),
  filterPanelMin: 'Min',
  filterPanelMax: 'Max',
  filterPanelFrom: 'From',
  filterPanelTo: 'To',
  filterPanelContains: 'Contains…',
  filterPanelCustom: 'Custom filter',
  layoutToggle: 'Layout',
  layoutTable: 'Table',
  layoutList: 'List',
  layoutGallery: 'Gallery',

  // Card layout (cardLayout)
  cardSortBy: 'Sort by',
  cardSortNone: 'None',
  cardSortAscending: 'Ascending, switch to descending',
  cardSortDescending: 'Descending, switch to ascending',

  // Row dragging (ColDef.rowDrag)
  rowDragHandle: 'Drag to move row',
  rowDragBlocked: 'Clear sorting, filters and grouping to move rows',
  /** Placeholders: `{position}`, `{count}`. */
  rowMoved: 'Row moved to position {position} of {count}',

  // Selected cells summary bar (cellSelectionSummary)
  selectionSum: 'Sum',
  selectionAvg: 'Avg',
  selectionMin: 'Min',
  selectionMax: 'Max',
  selectionCount: 'Count',

  // Column insights (columnMenuInsights)
  /** Placeholders: `{count}`. */
  insightsValues: plural('{count} value', '{count} values'),
  /** Placeholders: `{count}`. */
  insightsDistinct: '{count} distinct',
  /** Placeholders: `{count}`. */
  insightsEmpty: '{count} empty',
  insightsMin: 'Min',
  insightsMax: 'Max',
  insightsAvg: 'Avg',
  insightsFiltered: 'In the filtered rows',
  insightsLabel: 'Column summary',

  // Context menu (contextMenu)
  contextMenu: 'Cell actions',
  contextMenuCopy: 'Copy',
  contextMenuCopyWithHeaders: 'Copy With Headers',
  contextMenuExportCsv: 'Export All Rows as CSV',
  contextMenuExportExcel: 'Export All Rows to Excel',
  contextMenuExportSelectedCsv: 'Export Selected Rows as CSV',
  contextMenuExportSelectedExcel: 'Export Selected Rows to Excel',

  // Screen reader announcements
  copied: 'Copied to clipboard',
  copyFailed: 'Copy to clipboard failed',
  /** Placeholders: `{query}`, `{count}`. */
  searchMatched: plural(
    'Search "{query}" matched {count} row',
    'Search "{query}" matched {count} rows',
  ),
  /** Placeholders: `{count}`. */
  searchCleared: plural(
    'Search cleared, showing {count} row',
    'Search cleared, showing {count} rows',
  ),
  /** Placeholders: `{count}`. */
  filterUpdated: plural(
    'Filter updated, {count} matching row',
    'Filter updated, {count} matching rows',
  ),
  /** Placeholders: `{count}`. */
  filtersCleared: plural(
    'All filters cleared, showing {count} row',
    'All filters cleared, showing {count} rows',
  ),
  /** Placeholders: `{column}`, `{direction}` (`sortAscending` / `sortDescending`), `{count}`. */
  sortedBy: plural(
    'Sorted by {column}, {direction}, {count} row',
    'Sorted by {column}, {direction}, {count} rows',
  ),
  sortAscending: 'ascending',
  sortDescending: 'descending',
  /** Placeholders: `{column}`. */
  sortCleared: 'Cleared sort on {column}',
  /** Placeholders: `{label}`. */
  nodeExpanded: '{label} expanded',
  /** Placeholders: `{label}`. */
  nodeCollapsed: '{label} collapsed',
  /** Placeholders: `{count}`. */
  pastedCells: plural('Pasted {count} cell', 'Pasted {count} cells'),
  /** Placeholders: `{count}`, `{skipped}`. */
  pastedCellsSkipped: plural(
    'Pasted {count} cell, skipped {skipped}',
    'Pasted {count} cells, skipped {skipped}',
  ),
  filledCells: plural('Filled {count} cell', 'Filled {count} cells'),
  filledCellsSkipped: plural(
    'Filled {count} cell, skipped {skipped}',
    'Filled {count} cells, skipped {skipped}',
  ),
  fillHandle: 'Fill handle: drag to fill more cells',
  /** Placeholders: `{rows}`, `{columns}`. */
  cellsSelected: '{rows} by {columns} cells selected',
  expandedAll: 'Expanded all tree branches',
  collapsedAll: 'Collapsed all tree branches',
} as const;

export type LocaleTextKey = keyof typeof DEFAULT_LOCALE_TEXT;

/** A translated text: a string with `{name}` placeholders, or a function of the values. */
export type LocaleTextValue = string | ((params: LocaleTextParams) => string);

/** A full translation: every key of `DEFAULT_LOCALE_TEXT`. */
export type CompleteLocaleText = Record<LocaleTextKey, LocaleTextValue>;

/** Overrides for the grid's built-in text (see `DEFAULT_LOCALE_TEXT` for the keys). */
export type LocaleText = Partial<Record<LocaleTextKey, LocaleTextValue>>;

export type Translate = (key: LocaleTextKey, params?: LocaleTextParams) => string;

/** A translate function reading the current overrides on every call. */
export function createTranslator(getOverrides: () => LocaleText | undefined): Translate {
  return (key, params) => {
    const value = getOverrides()?.[key] ?? DEFAULT_LOCALE_TEXT[key];
    return typeof value === 'function'
      ? value(params ?? {})
      : formatLocaleText(value as string, params);
  };
}
