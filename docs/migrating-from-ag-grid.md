# Migrating from AG Grid

Most AG Grid column and grid options have the same name in Stramien: `field`, `headerName`, `width`, `minWidth`, `flex`, `pinned`, `hide`, `sortable`, `resizable`, `valueGetter`, `valueFormatter`, `editable`, `rowGroup`, `aggFunc`, `treeData`, `getDataPath`, `masterDetail`, `pagination`, `paginationPageSize`, `getRowId`, `applyTransaction`, `onGridReady`, `onCellValueChanged` and `onSelectionChanged` all work as you would expect. This page lists what is different.

In development the grid logs a console warning for many AG Grid names it does not use, such as `domLayout`, `autoGroupColumnDef`, `filter: 'agTextColumnFilter'`, `rowSelection: { mode: 'multiRow' }` and `pinned: true`. The warning names the Stramien replacement.

## Column definitions

| AG Grid | Stramien |
| --- | --- |
| `filter: true` | `filter: true` picks the filter from `dataType`: `'number'`, `'date'`, else text. |
| `filter: 'agTextColumnFilter'` | `filter: 'text'` |
| `filter: 'agNumberColumnFilter'` | `filter: 'number'`, or `filter: true` with `dataType: 'number'` |
| `filter: 'agDateColumnFilter'` | `filter: 'date'` with `dataType: 'date'` |
| `filter: 'agSetColumnFilter'` | `filter: 'set'` |
| `cellEditor: 'agTextCellEditor'`, `'agNumberCellEditor'`, `'agDateCellEditor'`, `'agSelectCellEditor'`, `'agCheckboxCellEditor'` | `'text'`, `'number'`, `'date'`, `'select'` (`cellEditorParams.values`), `'checkbox'` |
| `cellEditor: 'agLargeTextCellEditor'`, `cellEditorPopup: true` | `cellEditor: 'largeText'`, always in a panel over the cell. `cellEditorParams` `maxLength` and `rows` are the same; `cols` is left out (the panel is as wide as the cell, at least 320px). In Stramien `Enter` saves and `Shift+Enter` adds a line. |
| `initialWidth` | `width` (the user's width is kept in the grid state) |
| `colSpan: (params) => number` | The same; the params have `node`, `data`, `colDef` and `api`. A plain number works too. |
| `cellStyle` | `cellClass`, a string, array or function of the cell |
| `tooltipField`, `tooltipValueGetter` | `tooltip: true` (the formatted value) or `tooltip: (params) => text`. Cut-off text shows its full text on hover without either (`truncatedTextTooltip`). |
| `cellRenderer` (component) | `cellRenderer` returning a React element; a `#cell-<colId>` slot in Vue; `<ng-template stCell="colId">` in Angular |
| `autoHeight`, `wrapText` | The same. Wrapped text keeps its line breaks. |
| `getQuickFilterText({ value, data })` | The same: the params have `value`, `data`, `node`, `colDef` and `api`. |
| `enableCellChangeFlash` | The same, on the column or for the whole grid. |

## Grid options

| AG Grid | Stramien |
| --- | --- |
| `rowData` via `setGridOption('rowData', rows)` | `api.setRowData(rows)`, or the `rowData` prop/input. Only cells whose value changed are updated. |
| `domLayout: 'autoHeight'` | `heightMode: 'content'`: the page scrolls, with a sticky header. |
| `domLayout: 'print'` | No print layout. Printing shows the rendered rows (those in view plus a few around them) in the light palette, without the toolbar and pager; use `exportDataAsCsv` or `exportDataAsExcel` for all rows. See [Printing](./theming.md#printing). |
| `enableRtl` | Not supported: right-to-left layouts (`dir="rtl"`) are not available yet. |
| `getRowHeight(params)` | `getRowHeight({ data, node, api })`; return `undefined` for `rowHeight`. |
| `getRowClass`, `rowClassRules` | The same, with `{ data, node, rowIndex, api }`. |
| `getRowStyle` | `getRowClass` and CSS; for backgrounds set `--st-row-odd` / `--st-row-even` in the class. |
| `cellClassRules` with colors | `cellTone` / `toneColumn({ below, above, negative, positive, map })`: the value is colored, not the cell. |
| `rowDragManaged`, `rowDrag`, `onRowDragEnd` | The same names: `rowDrag: true` on a column, `rowDragManaged: true`, `onRowDragEnd({ node, fromIndex, toIndex })`. |
| `animateRows` | The same, on by default. |
| Side bar with the filters tool panel | `filterPanel`: a filter sidebar with counts per value (faceted), min–max and from–to, a drawer on narrow grids. |
| `cellSelection: { handle: { mode: 'fill' } }`, `setFillValue`, `suppressFillHandle` | The same names, without an Enterprise licence: `direction` and `suppressClearOnFillReduction` too. `setFillValue` also gets the built-in `value`, and returns `false` for it as in AG Grid. Mouse, pen and touch; the grid doesn't scroll by itself while you drag past its edge. |
| Status bar `agAggregationComponent` | Built in: `cellSelectionSummary` shows Sum / Avg / Min / Max / Count of the selected cells. |
| Infinite row model with `getRows({ startRow })` | For cursor APIs: `serverSideDatasource: { getRowsAfter({ cursor }) }`. For offsets, `getRows`: without `pagination` it loads blocks from `startRow` as the user scrolls. |
| `getContextMenuItems` | The same idea: `getContextMenuItems({ data, node, colDef, value, defaultItems })` returns `'copy'`, `'copyWithHeaders'`, `'exportCsv'`, `'exportExcel'`, `'separator'` and `{ label, action, disabled, danger, shortcut }` items. No sub-menus. |
| Row click handlers that open a page | `getRowHref`: real links, with middle-click and Ctrl/Cmd-click opening a new tab. |
| `asyncTransactionWaitMillis` | The same, for `applyTransactionAsync`. The queue is also held while the page is hidden. |
| `rowSelection: { mode: 'multiRow' }` | `rowSelection: 'multiple'` or `{ mode: 'multiple', checkboxes, headerCheckbox, … }` |
| `rowNumbers`, `rowNumbers: { suppressCellSelectionIntegration }` | The same, without an Enterprise licence. Stramien adds `width`; AG Grid's row resizer and `exportRowNumbers` are not there (row numbers are never exported). |
| `autoGroupColumnDef` | `autoGroupColumn: { headerName, width, minWidth }` for the automatic group column (on by default), or `treeColumnId` to show the group key and toggle in one of your own columns. |
| `pivotMode`, `pivot`, `pivotIndex`, `enablePivot`, `pivotRowTotals` | The same names, without an Enterprise licence. Value columns are the columns with an `aggFunc`. Grand totals: `pinnedBottomSummary` instead of `grandTotalRow`. `pivotMaxColumns` caps the generated columns (200). No `pivotDefaultExpanded`, no column group totals, no server-side pivoting. |
| `api.setPivotMode()`, `setPivotColumns()`, `getPivotColumns()`, `getPivotResultColumns()` | The same names. `columnPivotChanged` / `columnPivotModeChanged` → one `pivotChanged` event. |
| `rowGroupPanelShow`, `pivotPanelShow` | The same names and values, shown as one bar above the header: chips with **+** and **×** instead of drag and drop, and the values (with an aggFunc picker) in the same bar instead of the side bar's columns tool panel. No reordering of chips yet. |
| `enableValue`, `allowedAggFuncs`, `defaultAggFunc`, `api.setColumnAggFunc()`, `getValueColumns()` | The same names. `getValueColumns()` returns column ids. No `addValueColumns` / `removeValueColumns` / `setValueColumns` (use `setColumnAggFunc`, `null` removes) and no `columnValueChanged` event (`stateChanged` fires). A changed aggFunc is saved in the column state as `aggFunc`. |
| `isExternalFilterPresent`, `doesExternalFilterPass`, `api.onFilterChanged()` | The same names. |
| `includeHiddenColumnsInQuickFilter` | The default: the global search reads every column, hidden ones too. |
| `theme` (Theming API) | CSS custom properties (`--st-*`) and `theme: 'auto' \| 'light' \| 'dark'`. The default `'auto'` follows the operating system, so pass `theme: 'light'` in an app that is always light. |
| `localeText` | The same idea with Stramien's own keys; Dutch, German, French and Spanish ship in `@stramien/core/locales`. |

## Filter models

A column filter model uses `operator` and `value` where AG Grid uses `type` and `filter`:

```ts
// AG Grid
{ name: { filterType: 'text', type: 'contains', filter: 'berlin' } }

// Stramien
{ name: { filterType: 'text', operator: 'contains', value: 'berlin' } }
{ age: { filterType: 'number', operator: 'inRange', value: 18, valueTo: 65 } }
{ joined: { filterType: 'date', operator: 'after', value: '2024-01-31' } }
{ team: { filterType: 'set', values: ['Red', 'Blue'] } }
```

Date filter values are `YYYY-MM-DD` strings. Saved filter models from AG Grid need converting before you pass them to `initialState`. In development, `setFilterModel`, `setColumnFilter` and `initialFilterModel` log a console warning for a filter that still has AG Grid's `type` and `filter` keys or its `conditions` array, since the grid does not read them.

AG Grid's combined model (`operator: 'AND' | 'OR'` with a `conditions` array) becomes the first condition plus `join` and `condition2`, because Stramien's `operator` is the comparison:

```ts
// AG Grid
{ age: { filterType: 'number', operator: 'OR', conditions: [
  { filterType: 'number', type: 'lessThan', filter: 5 },
  { filterType: 'number', type: 'greaterThan', filter: 20 },
] } }

// Stramien
{ age: { filterType: 'number', operator: 'lessThan', value: 5,
  join: 'or', condition2: { operator: 'greaterThan', value: 20 } } }
```

Stramien allows two conditions, as AG Grid does by default (`maxNumConditions: 2`).

## API and events

| AG Grid | Stramien |
| --- | --- |
| `getState()` / `setState()`, `initialState` | `getState()` / `applyState()`, `initialState` |
| `stateUpdated` | `stateChanged`. It does not fire for `initialState`, so you can save from the first event. |
| `firstDataRendered` | `gridReady`: client-side rows are rendered before it fires. |
| `refreshCells({ columns, rowNodes })` | `refreshCells({ columns, rowIds })`, in place. It does not sort or filter again. |
| `refreshClientSideRowModel('sort')` | Not needed: new `rowData` is filtered and sorted again. |
| `ensureIndexVisible(index, 'top' \| 'middle' \| 'bottom')` | `ensureIndexVisible(index, 'start' \| 'center' \| 'end')`; also moves to the row's page. |
| `ensureNodeVisible(node)` | `ensureRowVisible(rowId)` |
| `getVerticalPixelRange()` | `getScrollPosition()` → `{ top, left }`; restore with `setScrollPosition()`. |
| `setGridOption('quickFilterText', text)` | `api.setQuickFilter(text)` |
| `findSearchValue`, `findNext()`, `findPrevious()`, `findGoTo(n)`, `findClearActive()`, `findGetTotalMatches()`, `findGetActiveMatch()`, `findChanged` | The same names, without an Enterprise licence. `find: true` adds a ready-made find box to the toolbar. No `findOptions` (matching always ignores case and accents) and no `findRefresh()`: matches follow data, sorting and filtering by themselves. Full rows only; detail rows and pinned rows are not searched. |
| `api.setGridOption(key, value)` | `api.updateOptions({ key: value })` |
| `exportDataAsExcel(params)` / `getDataAsExcel(params)` | The same names, without an Enterprise licence. `fileName`, `sheetName`, `onlySelected`, `columnKeys` → `columnIds`, `skipColumnHeaders` → `skipHeader`. No `excelStyles`: set `excelNumberFormat` on a column for its number format. One sheet; no formulas, images or row group outlines. |

## Group rows and `valueGetter`

As in AG Grid, a group row has its aggregates in `node.aggData`, by column id. Its grouped values are in `node.groupData`, keyed by each grouped column's own id (AG Grid keys them by the auto group column). Stramien never calls a `valueGetter` for a group row, so a getter does not need a `params.data ? ... : null` guard: a computed column shows its `aggFunc` aggregate on group rows, or nothing without one.

## Change detection

Stramien compares a cell's old and new raw value with `Object.is`, and two `Date` objects with the same time as equal. A `valueGetter` that returns a new array or object on every call makes its cells change, and flash, on every update. Return a primitive or a `Date`, and format it for display. See [Live data updates](./guides.md#2-live-data-updates).
