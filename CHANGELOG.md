# Changelog

All notable changes to **Stramien** (formerly YA-Grid) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.20.0] - 2026-12-06

### Added
- **Fill handle.** `cellSelection: { handle: { mode: 'fill' } }` puts a handle on the selected cells' corner. Drag it to fill more cells.
  - Number and date series continue; anything else repeats. Alt copies a series or counts up a single number.
  - Filling sideways converts values to each column's type. Dragging back into the selection clears cells, unless `suppressClearOnFillReduction` is set.
  - Edits only editable, visible cells, checks validators, and is one undo step (`source: 'fill'`). Also `direction`, `setFillValue` and `suppressFillHandle`. The Tasks demo has it.
- **Find.** `findSearchValue` highlights matching text in the grid without hiding rows, ignoring case and accents.
  - `findNext()`, `findPrevious()` and `findGoTo(n)` step through the matches and scroll to them, over pages; `findChanged` reports the active match and the total.
  - `find: true` adds a toolbar box with the count and previous / next buttons, which Ctrl/Cmd+F focuses.
  - Uses the CSS Custom Highlight API, marking whole cells where a browser lacks it. The Sales demo has the box.
- **Column spanning.** `colSpan` on a column lets a cell cover the columns to its right, per row (a number or a function).
  - The covered cells are hidden, the spanning cell follows column resizes and data updates, and spans stop at the pinned zone's edge.
  - Keyboard navigation and Tab-editing skip covered cells.
  - Milestone rows in the Tasks demo use it.
- **Row numbers.** `rowNumbers: true` adds a column with each row's number. It follows sorting, filtering and grouping, counts on over pages, and grows with the row count. With `cellSelection`, clicking a number selects the row's cells, and Shift+click or a drag selects more rows. It is a prop in Vue and Angular, and the Sales demo shows it.
- **Filters with two conditions.** A text, number or date filter in the column menu takes a second condition, with AND or OR between them. In the filter model the second is `condition2` with `join: 'and' | 'or'`; existing models are unchanged. An incomplete second condition is dropped.
  - Floating filters show two conditions read-only, and filter chips and the filter panel describe both.
  - New types: `TextFilterCondition`, `NumberFilterCondition`, `DateFilterCondition` and `FilterJoin`.
  - The texts are in every included language.
  - Server-side datasources receive the second condition in `filterModel` and need to apply it.
- **Large text editor.** `cellEditor: 'largeText'` edits notes and other long text in a multi-line text box over the cell. `Enter` saves, `Shift+Enter` adds a line, and `Escape` cancels. `cellEditorParams` takes `maxLength` and `rows`.
- **External filter.** `isExternalFilterPresent` and `doesExternalFilterPass` add your own filter next to the column filters and the search, with AG Grid's names. `api.onFilterChanged()` filters again after your filter changed, and `api.doesRowPassExternalFilter(node)` tells whether a row passes it. The filter panel counts and chart cross-filtering apply it too. In React, Vue and Angular these are props, and a new function filters again by itself.
- **Pivoting.** `pivotMode: true` shows the grouped rows as a pivot table: one row per group (the data rows are left out) and one column per pivot key and value column.
  - New column settings `pivot`, `pivotIndex` and `enablePivot`, and grid options `pivotRowTotals` and `pivotMaxColumns`. Value columns are the columns with an `aggFunc`, or a row count without them.
  - The pivot keys come from the filtered rows, sorted by value. They become merged column group headers, and a pinned group column shows the row keys.
  - Grand totals come from `pinnedBottomSummary`.
  - Column menus have Pivot by, Stop pivoting by and Leave pivot mode. While pivoted, every column menu offers Pivot by for each hidden column with `enablePivot`.
  - New API: `setPivotMode`, `isPivotMode`, `setPivotColumns`, `getPivotColumns` and `getPivotResultColumns`. New event: `pivotChanged`. `pivot` is now part of the grid state.
  - A group bar above the header (`pivotPanelShow`, `rowGroupPanelShow`, the AG Grid names) shows the row group columns, the pivot columns and the values as chips. + adds a column, × removes one, a click on a value changes its aggFunc, and a switch turns pivot mode on and off. New column settings `enableValue`, `allowedAggFuncs` and `defaultAggFunc`, and new API `setColumnAggFunc` and `getValueColumns`; a changed aggFunc is saved in the column state. While the bar shows, column menus keep to their own column. The Pivot demo builds its table with it, and the Sales demo shows the grouping.
  - Subtotal rows are tinted and bold, the deepest rows are striped like data rows, and the total columns are tinted and bold.
  - CSV and Excel export write the pivot table.
  - The options are props in React, Vue and Angular, and the texts are in every included language. A Pivot tab in the demos shows it.
- **Excel export.** `api.exportDataAsExcel(params)` downloads an .xlsx file and `api.getDataAsExcel(params)` returns one as a `Blob`. There are no dependencies.
  - The rows and columns are the same as CSV export.
  - Numbers, dates and booleans are real Excel values, and text stays text.
  - Column groups become merged header cells; the header is frozen, has filter buttons and keeps the grid's column widths.
  - `currencyColumn()` and `percentColumn()` keep their format, and the new column setting `excelNumberFormat` sets others.
  - `excelExport: true` adds an Export Excel button to the toolbar and an Export Excel item to the context menu (built-in item `'exportExcel'`). It is a prop in React, Vue and Angular.
  - Downloads are compressed where the browser has `CompressionStream`.
  - New texts `exportExcel` and `contextMenuExportExcel` in every included language.
- **Move Left / Move Right** in the column menu move a column without a mouse. Focus stays on the column's menu button and screen readers hear the new position. New texts `moveColumnLeft`, `moveColumnRight` and `columnMovedTo` in every included language.

### Fixed
- **Moving columns by dragging** works reliably. The drag follows the pointer instead of the browser's drag and drop, so:
  - letting go anywhere moves the column, also over the rows, instead of snapping back;
  - the drop line shows where the column lands and does not show where nothing would change;
  - the header scrolls near the edges of a wide grid, so far columns are within reach;
  - pressing a header's filter or menu button no longer starts a drag, and the click that ends a drag no longer sorts;
  - it works on touch screens, with a press and hold;
  - a column lands where it was dropped also when pinned and unpinned columns are mixed in the column order.
- **Column menu focus:** after Pin, Hide, Auto-size and the other items, focus goes back to the column's menu button instead of the page.
- **Drop lines in forced colors:** the row and column drop lines stay visible in Windows high contrast mode.

## [0.19.0] - 2026-12-05

### Added
- **Charts (`@stramien/charts`):** a new package with column, bar, line, area, pie, donut and scatter charts, drawn as SVG without dependencies. `createChart()` charts a grid (`api`) or plain rows (`data`) and follows the grid's data, filters, selection, pages, theme and language. Components for React (`@stramien/charts/react`), Vue (`@stramien/charts/vue`) and Angular (`@stramien/angular/charts`). See [docs/charts.md](./docs/charts.md).
- **Chart panel (`gridCharts()`):** "Chart selection" in the context menu and an optional toolbar button open a resizable panel below or beside the rows. It plots the selected cells, the selected rows or the filtered rows, with pickers for the category, the values and how rows that share a category are combined, a type switcher, stacking, and SVG and PNG downloads. `attachGridCharts(api)` does the same for a running grid and returns a handle.
- **Click a chart to filter or select:** `clickAction: 'filter'` filters the grid to the bar, slice or point that was clicked and keeps the other categories in view; `'select'` selects its rows. A date category filters to its range of days, so a bar per month filters to that month.
- **Charts from the keyboard:** a chart is one tab stop; arrow keys, Home and End move between its points and Enter acts as a click. Every point has a name for screen readers, and a chart of plain data also has its values as a table for them.
- **Plugins:** `GridOptions.plugins` and `api.registerPlugin()` let a package add context menu items, toolbar buttons and docked panels to a grid. See [Plugins](./docs/api.md#plugins-1).
- **API:** `api.setSelectedRows(rowIds)` replaces the selection with one `selectionChanged` event. `api.getFilteredRows()`, `api.getAllRows()`, `api.getTheme()`, `api.getRootElement()` and `api.getLocaleText()`. `api.hasMoreRows()` says whether a server datasource has rows the grid has not loaded. Events `modelUpdated`, `themeChanged` and `localeTextChanged`, with the options `onModelUpdated`, `onThemeChanged` and `onLocaleTextChanged`, React props, Vue events and Angular outputs of the same names.
- **`localeCode`:** the translations in `@stramien/core/locales` carry their language code, which packages with their own texts go by.
- **Demos:** a Charts tab in all four playgrounds.

## [0.18.1] - 2026-12-01

### Fixed
- **Filter panel:** ticking a value no longer moves it. Values keep a fixed alphabetical order (blanks last) in every section, and the panel header keeps its height when "Clear all" appears.

## [0.18.0] - 2026-12-01

### Added
- **`imageColumn()`:** thumbnails from a URL column, lazily loaded at a fixed size, with a placeholder while loading, for missing URLs and failed loads. Only http(s), relative and `data:image` URLs load.
- **`ratingColumn()`:** star ratings, partly filled, with the value and an optional review count ("4.6 ★★★★★ (1,284)"), read as "4.6 out of 5, 1,284 reviews". Sorts and filters as a number.
- **Card pictures and buttons:** in `cardLayout`, an image column is the card's picture on the left and an actions column its buttons at the bottom (`ColDef.cardRole`). Fields with a subtitle below get two lines in a card.
- **Gallery view (`layout: 'gallery'`):** cards side by side, as many per line as fit (`galleryLayout.minCardWidth`), with the picture on top, the title, a few fields and the buttons. Virtual scrolling per line of cards; the first card in view stays in view when the number per line changes; arrow keys move between cards; sorting, filters, search, selection and links work as in the table. `layout: 'list'` shows one card per line at any width. Tree data and grouping stay a table.
- **`layoutToggle`:** Table / Gallery (/ List) buttons in the toolbar; the choice is saved in the grid state. `api.getLayout()` / `api.setLayout()`.
- **Filter panel (`filterPanel`):** filters in a sidebar: checkboxes with counts per value (each counted over the other filters, as in a web shop), min–max for numbers, from–to for dates, "Contains…" for listed text columns. It uses the ordinary column filters, so column menus and floating filters stay in step. A Filters button shows and hides it; below 760px it opens as a drawer.
- **Demos:** a Products tab: a store catalogue as a table or a gallery, with the filter panel, thumbnails, sale prices, ratings with review counts, stock levels, Add to cart, and product cards on phones.

## [0.17.0] - 2026-12-01

### Added
- **Colored values (`cellTone`, `toneColumn()`):** color a cell's value by what it means (`'danger'`, `'warning'`, `'success'`, `'info'`, `'purple'`, `'neutral'`), without coloring the cell. `toneColumn({ below: { 15: 'danger', 30: 'warning' } })`, `{ negative, positive }` and `{ map }` write the function. `cellToneStyle: 'dot'` puts a marker before the value instead, shaped per tone (circle, diamond, triangle) for readers who don't tell the colors apart.
- **Totals of selected cells:** with `cellSelection`, two or more selected cells show their Sum, Avg, Min, Max and Count at the bottom right, formatted like the column. `api.getCellRangeSummary()`; `cellSelectionSummary: false` hides the bar.
- **Column summaries:** the column menu starts with the column's values, distinct and empty counts, and lowest / highest / average for numbers and dates, over the filtered rows. `api.getColumnInsights(colId)`.
- **Search syntax:** the global search takes column terms: `status:active`, `battery<20`, `hired>=2024-01-01`, `city:"new york"`, `state=done`, `-status:done`. Text with a colon that isn't a column (`10:30`, URLs) is searched as typed.
- **Animated rows:** rows slide to their new place when sorting, filtering or data changes move them, and rows coming into view fade in. Not while scrolling or paging, and not with reduced motion.
- **Row dragging:** `ColDef.rowDrag` shows a grip to drag rows to another place (with a ghost, a drop line and auto-scroll; Escape cancels), or Alt+↑/↓ from the keyboard. `rowDragManaged` lets the grid reorder its rows; `onRowDragEnd` / `rowDragEnd` reports `{ node, fromIndex, toIndex }`.
- **Cards on narrow screens (`cardLayout`):** below a breakpoint (600px) rows become cards with the first column as the title and the next columns as label and value, and a Sort by control. `ColDef.cardHidden` leaves a column out.
- **Placeholder rows while loading:** grey rows shaped like the columns replace the "Loading…" message while the first rows load.
- **Copy as a table:** copying several cells also puts an HTML table on the clipboard, so pasting into documents and chat apps keeps the table.
- **Grids without column definitions:** leave `columnDefs` out and the grid picks typed columns from the data (numbers, booleans, dates, date-times, links, sparklines, nested fields). `inferColumnDefs(rows)` returns them.
- **Cursor pagination:** a `serverSideDatasource` with `getRowsAfter({ cursor, pageSize, sortModel, filterModel, quickFilterText, signal })` returning `{ rows, nextCursor }` loads pages as the user scrolls, starts over on sort, filter or search, and keeps the rows (with a retry bar) when a later page fails.
- **Translations** of the new labels in Dutch, German, French and Spanish.
- **Demos:** five new showcase tabs in every playground: Devices (live values, tones, links, cards), Tasks (row dragging, editing), Sales (selection totals, grouped totals, copy as a table), Audit log (cursor pagination) and Instant grid (paste JSON, no column definitions).

### Changed
These are on by default; each has an off switch:
- The column menu shows the column summary (`columnMenuInsights: false`).
- The global search reads column terms such as `status:active` (`searchSyntax: false`).
- Rows animate when sorting, filtering or data moves them (`animateRows: false`).
- Placeholder rows replace the "Loading…" message (`loadingSkeleton: false`).
- Copying several cells adds an HTML table to the clipboard (`copyHtml: false`).
- The selected-cells summary bar shows with `cellSelection` (`cellSelectionSummary: false`).
- `columnDefs` is optional; leaving it out (`undefined`) now picks columns from the data. An explicit `[]` still means no columns. The Vue and Angular `columnDefs` defaults changed from `[]` to `undefined` for this.

## [0.16.0] - 2026-12-01

### Added
- **`getRowClass` and `rowClassRules`:** CSS classes on body rows from their data, e.g. `rowClassRules: { 'row-overdue': ({ data }) => data.overdue }`. The classes go on the row in every zone, follow data changes (also of fields no column shows), and a new rule applies to the rendered rows without rebuilding them. For backgrounds, set `--st-row-odd` / `--st-row-even` in the class so hover and selection keep their colors (see the theming docs).
- **Tooltips:** cell and header text cut off with an ellipsis shows its full text on hover (`truncatedTextTooltip`, on by default). `ColDef.tooltip` sets a tooltip of your own: `true` for the formatted value, or a function of the cell.
- **Context menu:** `contextMenu: true` opens the grid's own menu on a right-click on a body cell, or with the context menu key or Shift+F10: Copy, Copy with headers and Export CSV. `getContextMenuItems({ data, node, colDef, value, defaultItems, … })` adds items of your own (`{ label, action, disabled, danger, shortcut }`) and separators. The menu works with the keyboard (arrows, Home/End, Enter, Escape back to the cell). Cells being edited, links and detail panels keep the browser's menu. New labels are translated in the Dutch, German, French and Spanish locales.
- **`onCellContextMenu` / `cellContextMenu` event** on every right-click on a body cell, with or without the grid's menu.
- **Demos:** rows of people on leave are tinted (`rowClassRules`), and a right-click opens a menu with Show details, Duplicate row, Copy, Export CSV and Delete row.

## [0.15.0] - 2026-12-01

### Added
- **`onRowsNearEnd` and `rowsNearEndThreshold`:** infinite scroll with client-side rows. The event fires when the user scrolls within `rowsNearEndThreshold` rows (default 10) of the last row, once per row count (and again when the user scrolls away and back, to retry), so an app that pages with a cursor can append the next batch with `applyTransaction`. Also on `api.on('rowsNearEnd')`, the Angular `(rowsNearEnd)` output and the Vue `@rows-near-end` event.
- **`@stramien/core/reset-guard.css`:** for CSS resets that are not in a cascade layer, such as Tailwind CSS 3's preflight. Imported right after the reset, it keeps the reset away from the grid's own buttons and inputs, while content in cells keeps it and utility classes still win.
- **`badgeColumn({ map })` takes a function** `(value, data) => tone | config`, for open-ended values such as audit actions; returning `undefined` uses `defaultTone`.

### Fixed
- **`badgeColumn`** no longer matches values such as `constructor` against inherited object properties of `map`.

## [0.14.0] - 2026-11-30

### Added
- **`fitColumns: true`:** the columns always fill the grid's width exactly, in proportion to their `width`: on first display, when the grid resizes, and when columns are shown, hidden or pinned. A column the user resizes keeps that width and the others fit around it. `getState()` then saves only the widths the user chose, `resetState()` lets every column fit again, and columns never go below their `minWidth` (the grid scrolls sideways instead). Forwarded by all adapters.

- **`theme: 'inherit'`:** the grid follows the `color-scheme` of the page (or a wrapper element) instead of the operating system, for apps with their own light/dark switch.
- **Docs:** using Stramien with Tailwind CSS (declare the cascade layer order, or preflight resets the grid's buttons and inputs), keeping `columnDefs` and `rowData` stable in React, and following an app's theme.

### Fixed
- **`flex` columns fill the width exactly.** They lost up to a pixel per column to rounding down, counted the pinned zones' borders and a vertical scrollbar as space, and didn't pass on the space a column couldn't take because of its `minWidth` or `maxWidth`.

## [0.13.1] - 2026-11-30

### Fixed
- **"Fit all columns" (`api.sizeColumnsToFit()`) fits in one click.** Columns held at their `minWidth` or `maxWidth` took or left space the other columns didn't make up for, and the last column could be pushed past the edge, so a horizontal scrollbar was left and every further click got a bit closer. Widths are now spread again over the columns that aren't at a limit, until everything fits, and the borders of the pinned zones and a vertical scrollbar are left out of the space. A second click changes nothing.

## [0.13.0] - 2026-11-30

### Changed
- **YA-Grid is now Stramien** (Dutch for the grid canvas you embroider on). The repository moved to [stramien/stramien](https://github.com/stramien/stramien), the demos to [stramien.github.io/stramien](https://stramien.github.io/stramien/), and everything named `ya` was renamed. The API is otherwise unchanged; to upgrade, replace:

  | Before | After |
  | --- | --- |
  | `@ya-grid/core`, `@ya-grid/react`, `@ya-grid/vue`, `@ya-grid/angular` | `@stramien/core`, `@stramien/react`, `@stramien/vue`, `@stramien/angular` |
  | `@ya-grid/core/styles.css`, `@ya-grid/core/locales` | `@stramien/core/styles.css`, `@stramien/core/locales` |
  | `<ya-grid>`, `YaGridComponent` (Angular) | `<stramien-grid>`, `StramienGridComponent` |
  | `yaCell`, `yaDetail`, `yaEditor`, `YaCellDirective`, … | `stCell`, `stDetail`, `stEditor`, `StCellDirective`, … |
  | `<YaGrid>`, `YaGridProps` (React, Vue) | `<StramienGrid>`, `StramienGridProps` |
  | `YaGridCore` | `StramienGridCore` |
  | CSS classes `.ya-*`, tokens `--ya-*`, attributes `data-ya-*` | `.st-*`, `--st-*`, `data-st-*` |
  | Cascade layers `ya-grid.base`, `ya-grid.theme` | `stramien.base`, `stramien.theme` |

  The default CSV file name is now `export.csv`.

## [0.12.0] - 2026-11-30

### Added
- **`getRowHeight({ data, node, api })`:** a height per row from its data, laid out before the rows render. `undefined` means `rowHeight`; with `autoHeight` columns it is the row's minimum. Forwarded by all adapters.
- **Scroll API:** `api.ensureRowVisible(rowId, align?)` and `api.ensureIndexVisible(index, align?)` scroll a row into view (`'auto'`, `'start'`, `'center'` or `'end'`), moving to its page first, and keep it clear of the sticky header in page-scroll mode. `api.getScrollPosition()` / `api.setScrollPosition({ top, left })` read and restore the position.
- **`applyTransactionAsync(tx, callback?)` and `asyncTransactionWaitMillis`** (default 50 ms): queue live updates and apply them together. With `getRowId` the queued changes of a row merge into one. The queue is held while the page is hidden and applied when it shows. `flushAsyncTransactions()` applies it now; new `rowData` drops it.
- **`getRowHref({ data, node, api })`:** makes rows links. The first column (the hierarchy column with tree data or grouping) shows a real `<a href>`, middle-click and Ctrl/Cmd-click anywhere on the row open it in a new tab, and Enter on the link cell follows it. Forwarded by all adapters.
- **`relativeTimeColumn()`:** a column preset that shows times as "5 minutes ago" in any locale (`Intl.RelativeTimeFormat`), with the exact date and time on hover. Sorting, the date filter, CSV export, copy and search use the real time. The grid keeps the text current every 30 seconds and pauses while the page is hidden.
- **`ColDef.refreshInterval`:** renders a column's cells on screen again every so many ms, for text that changes with the clock.
- **`refreshCells({ columns, rowIds })`:** limits a refresh to some columns and rows, for values that change without new data such as relative times.
- **`getQuickFilterText` receives `value`**, the cell's value from `field` or `valueGetter` (new `QuickFilterTextParams` type).
- **`data-ya-row-index` on body rows**, the displayed position on the page, as on their cells.
- **Docs:** a guide for [migrating from AG Grid](./docs/migrating-from-ag-grid.md), and notes on change detection (`Object.is`, return primitives from a `valueGetter`), on when `stateChanged` fires, on the sticky header in a scroll container with top padding, and on the `auto` theme following the operating system.

### Fixed
- **A new `Date` object with the same time no longer counts as a change**, so a `valueGetter` that builds one on every call stops flashing its cells on every data update. Edits and pastes that leave a date as it was are no longer recorded as changes either.
- **Angular:** a height the app gives `<ya-grid>` (such as `.grid { height: 60vh }`) is no longer overridden by the component's own `height: 100%`, which is now in a cascade layer.
- **`wrapText` keeps line breaks:** `'1\n2\n3'` shows three lines, and `autoHeight` rows grow to fit them.
- **`initialState.pagination.currentPage` is restored** for client-side rows; the grid always opened on the first page.
- **`refreshCells()` renders cells in place.** It rebuilt every visible row, mounting React, Vue and Angular cell components again and losing their state.

### Changed
- **The sticky header pins to the visible top of a scroll container with top padding.** CSS counts a sticky `top` from inside the padding, so with `padding-top: 40px` the header used to stop 40px down and rows showed above it. `stickyHeader.top` now counts from the container's edge. Remove a workaround such as `top: 'calc(-1 * <padding>)'`, which would now move the header above the edge. Keyboard navigation and the scroll API also keep rows clear of the header in such containers.
- **Replacing all row data stays fast when most of it changed.** `setRowData`, `updateOptions({ rowData })` (the adapters' `rowData` prop) and `applyTransaction` already updated only the cells whose value changed. An update that changes more than 20,000 cells now stops comparing and renders the visible cells again in place, without change flashes. A refetch that only replaces the row objects and changes a few values still flashes those. Focus, the scroll position, an open editor and open detail panels are kept, as before. Comparing the data also costs less: replacing 100,000 rows × 20 columns where every value changed took about 1 s in tests and now takes under 0.1 s. The live data guide now describes replacing all the data next to `applyTransaction`.

## [0.11.0] - 2026-11-30

### Added
- **Translations:** Dutch, German, French and Spanish for every built-in text, from the new `@ya-grid/core/locales` entry point (`import { nl } from '@ya-grid/core/locales'` → `localeText: nl`). Only grids that import one load it. Counts use singular and plural forms (`1 rij` / `2 rijen`; French singular for 0 and 1), and `plural()` helps write the same in your own translations. New `CompleteLocaleText` type for a full translation.

### Changed
- **English texts with a count use the singular for one** (`1 row`, `Pasted 1 cell`, `Search "x" matched 1 row`). These entries of `DEFAULT_LOCALE_TEXT` are now functions built with `plural()` instead of strings; `plural` is also exported from `@ya-grid/core` and the adapters.

## [0.10.0] - 2026-11-30

### Added
- **Row grouping:** group rows by one or more columns' values with `ColDef.rowGroup: true` (order with `rowGroupIndex`) or `api.setRowGroupColumns(colIds)` / `api.getRowGroupColumns()`. Group rows reuse the tree data model, so they get `aggFunc` aggregates, child counts, `groupDefaultExpanded`, the expand/collapse APIs, `treeExpandAllControl`, `treeExpansionChanged`, filter auto-expand, sorting within each level and `treegrid` ARIA. Empty values form one `(Blank)` group, and group row ids derive from the group keys, so expansion survives `rowData` updates and transactions. Editing a grouped value moves the row to its new group. Client-side row model only; ignored (with one console warning) while `treeData` is on.
- **`groupHideGroupedColumns`** (default `true`): hides the grouped columns while grouped, without marking them hidden in the column state. Forwarded by all adapters.
- **`ColDef.enableRowGroup`:** adds **Group by &lt;column&gt;** / **Ungroup &lt;column&gt;** to the column menu.
- **`GridState.rowGroupColumns`:** `getState()`, `applyState()`, `initialState` and `resetState()` include the grouping.
- CSV export of grouped data writes the data rows in group order (collapsed groups included) with the grouped columns.
- **Cell selection, copy and paste:** `cellSelection: true | { paste?: boolean }` selects a block of cells by dragging, Shift+click or Shift+arrow keys (Escape clears). Ctrl/Cmd+C copies it as tab-separated text; Ctrl/Cmd+V pastes a block from a spreadsheet into the editable cells, parsed like the column's editor (formatted numbers included) and validated, as one undo step, with `cellValueChanged` `source: 'paste'`. A single value fills the whole block. New `api.getCellRange()` / `setCellRange()`, `cellSelectionChanged` event, `--ya-range-bg` / `--ya-range-border` tokens. Forwarded by all adapters.
- **Column virtualization:** body rows render only the center columns near the visible area (plus a buffer of half the viewport, at least 240px) when there are 8 or more and they do not all fit, so wide grids scroll smoothly sideways. Pinned columns, headers, floating filters and pinned rows stay fully rendered; the focused and the edited cell are always kept; keyboard navigation renders the target column first; `autoSizeAllColumns()` measures every column. Not used with `autoHeight` columns. On by default; `virtualization: { columns: false }` turns it off.
- **`localeText`:** overrides for every built-in text (toolbar, header and column menu labels, filter operators and placeholders, set filter labels, pagination, active filter summaries and screen reader announcements). Values are strings with `{name}` placeholders or functions of those values; the English defaults are exported as `DEFAULT_LOCALE_TEXT`. Changing it at runtime rebuilds the toolbar and pagination. Forwarded by all adapters.

### Fixed
- Group rows the grid builds (tree data paths without their own row, and now row grouping) no longer get a master–detail toggle, and `actionsColumn` leaves them empty (`showOnGroupRows: true` brings the buttons back).
- Scrolling the body sideways back to an earlier position without a wheel or pointer (e.g. by focusing a cell) could be ignored, leaving the header out of line with the body.

## [0.9.0] - 2026-11-29

### Added
- **`cellSubtitle` in custom renderers:** `CellRendererParams.subtitle` holds the cell's resolved subtitle, and Angular `yaCell` templates get it as `subtitle` (`let-sub="subtitle"`), so cells drawn by a renderer or template can place it themselves. It follows live updates of the row.
- **Expand/collapse-all control for tree data:** `treeExpandAllControl: 'header' | 'toolbar' | 'both' | boolean` (default `false`). `'header'` (or `true`) puts a chevron in front of the tree column's header text, in the row chevrons' style: it expands all levels while any node is collapsed, otherwise collapses all, with a matching name, tooltip and `aria-expanded`. `'toolbar'` adds **Expand all** / **Collapse all** toolbar buttons. Forwarded by all adapters.
- **`treeExpansionChanged` event** (`onTreeExpansionChanged`, Angular/Vue `treeExpansionChanged`): fires after any change to the expanded tree nodes (one node, `expandAllTreeNodes()`, `collapseAllTreeNodes()` or the new controls) with `source`, `expanded`, the toggled `node` and `expandedIds`.

## [0.8.0] - 2026-11-29

### Added
- **Content-height layout:** `heightMode: 'content'` makes the grid as tall as its rows and lets the page (or the nearest scrolling ancestor) scroll them, still virtualized against what is on screen. `maxHeight` caps the height, after which the grid scrolls inside. Forwarded by all adapters, whose host elements then follow the grid's height instead of filling their container.
- **Sticky header:** in content mode the group headers, column headers, floating filters and pinned top rows stick together at the top of the screen (`stickyHeader: boolean | { top }`, e.g. `{ top: 'var(--topbar-h)' }` below an app bar). The horizontal scrollbar sticks to the bottom of the screen, and keyboard navigation keeps the focused cell clear of the header.
- **`ColDef.cellSubtitle`** (and `cellSubtitlePosition: 'inline' | 'below'`): muted secondary text next to the value, such as an ID beside a name. It is searched by the quick filter, matched by the column's text filter and shown in the cell tooltip.
- **`ColDef.filterValues`:** set filter options supplied by the column, as an array or as a function of the values found in the data.
- **Floating number filter comparisons:** type `<20`, `<=20`, `>50`, `>=50`, `!=0` or a range `10-20`. A filter chosen in the column menu shows the same way (e.g. `>10`).
- **Active filters in the floating row:** filterable columns without a floating control show their active filter as a summary (`< 20`, `3 selected`) with a clear button.
- **`density: 'comfortable'`** with 44px rows.
- **`singleClickEdit`** (grid option and `ColDef` override): start editing on a single click.
- **`treeToggleLabel`** to name tree expand/collapse buttons.
- **Typed `yaCell` templates in Angular:** `[yaCellRows]="rows()"` types `let-row="data"`.
- **Tokens** for group header and detail label styling: `--ya-header-group-font-size`, `--ya-header-group-text-transform`, `--ya-header-group-letter-spacing`, `--ya-detail-label-text-transform`, `--ya-detail-label-letter-spacing`.

### Changed
- **The grid uses the host page's font.** `--ya-font-family` is unset by default; set it to use another font (the old default was `system-ui, …`).
- **The floating number filter is a text input,** so comparisons can be typed. A plain number means "equals"; the input shows the operator of a filter set in the column menu.
- **The floating set filter shows `N selected`** instead of `All` when several values are chosen in the column menu.
- **The header rows sit in a `.ya-header-stack` wrapper** (`display: contents` unless the header is sticky).

### Fixed
- **Tree group rows re-render their aggregates** when `rowData` is replaced, rows are updated through `applyTransaction`, or a cell is edited. Before, they kept the old values until the next full redraw.
- **Tree toggle buttons are named after the tree cell's displayed value** for real rows ("Toggle Anouk Mulder") instead of the path segment or row ID.
- **Empty cells in set filters** are always `(Blank)`; an empty string no longer collides with the floating filter's `All` option. In tree data, empty values of parent rows are not offered.

## [0.7.0] - 2026-11-29

### Added
- **Per-row cell editors:** `cellEditor` and `cellEditorParams` accept a function of the row (`value`, `data`, `node`, `colDef`, `api`), so one column can mix checkbox, number, text, select and custom editors. Group rows stay non-editable.
- **Custom cell editors:** register editors by name with the new `cellEditors` option, or pass `cellEditor: { component }`. Editors get `CellEditorComponentParams` with `setValue` and `stopEditing`, and commit typed values through the normal pipeline (`validator`, `valueSetter`, `onCellValueChanged`, undo/redo). Supported as Angular `<ng-template yaEditor="name">` templates (`YaEditorDirective`) and components, React components, Vue components and `#editor-<name>` slots, and vanilla `VanillaCellEditorFn`s. `ComponentMountAdapter` gets optional `canMountEditor` / `mountEditor` methods.
- **`select` editor options with typed values:** `cellEditorParams.values` takes numbers, booleans and `{ value, label }` options as well as strings; non-string values are committed as they are.
- **`cellEditorParams.ariaLabel`** names the editor control and the checkbox of checkbox cells.

### Changed
- **Checkbox cells toggle in place.** Editable cells whose editor is `'checkbox'` (including editable `dataType: 'boolean'` and `booleanColumn()` columns) no longer open an editor: a click on the checkbox, or `Space`, `Enter`, `F2` or a double-click on the cell, toggles the value. On those cells `Space` toggles the value instead of the row selection. Without a `cellRenderer` the cell shows a real checkbox.
- **The number and date editors are chosen per cell:** parsing of typed text follows the editor the cell actually used (`dataType` still applies).

## [0.6.0] - 2026-11-29

### Added
- **Tree Data / Hierarchical Rows (`@ya-grid/core`, forwarded by `@ya-grid/angular`, `@ya-grid/react`, `@ya-grid/vue`):**
  - Enable hierarchical org charts (`CEO → VP → Lead → Team`) and folder/category trees with `treeData: true`, `getDataPath: (data) => string[]`, `treeColumnId`, `groupDefaultExpanded` (`0`, `n`, or `-1`), `treeShowChildCount`, and `treeIndentPx`.
  - Supports both real parent rows and auto-synthesized filler group rows with `aggFunc` rollups (`sum`, `avg`, `min`, `max`, `count`, or custom) without double-counting summary totals.
  - Sibling-only sorting at each level, ancestor-preserving search and column filtering with automatic branch expansion, live `applyTransaction` tree updates, and imperative APIs (`setTreeNodeExpanded`, `toggleTreeNodeExpanded`, `expandAllTreeNodes`, `collapseAllTreeNodes`, `getExpandedTreeNodeIds`) plus `treeNodeToggled` / `onTreeNodeToggled` event (`TreeNodeToggledEvent`).
  - Full WAI-ARIA `treegrid` semantics (`role="treegrid"`, `aria-level`, `aria-expanded`) and `ArrowRight` / `ArrowLeft` keyboard expand/collapse and parent navigation, with indented vertical guide lines, animated chevrons, and descendant count pills.
- **`expandOnRowClick` option:** Toggle a row's Master–Detail panel on single row click while suppressing click-to-select (keeping checkboxes, tree chevrons, action buttons, and active cell editors independent). Forwarded in Angular, React, and Vue adapters and enabled by default across all 4 playgrounds.
- **Custom CSS theme examples & Org Tree dataset across all 4 playgrounds:** Added `Nordic Teal`, `Blueprint`, `Trading Desk`, and `Midnight Plum` theme examples plus an interactive 43-person 4-level Org Tree dataset with Expand All / Collapse All controls.

### Changed
- **Bottom bar & sparse-row framing:** Moved the horizontal scrollbar strip directly beneath `.ya-body-viewport` and above `.ya-pinned-bottom-root`, removing the floating white gap between Summary and Pagination on overlay scrollbars, stretching pinned left/right zone dividers (`min-height: 100%`) and scroll shadows cleanly to the footer on sparse tables, and styling scrollbars with standard `scrollbar-width`/`scrollbar-color` plus WebKit fallback.
- **Editable cell cursor:** Removed the spreadsheet `+` (`cursor: cell`) override on `.ya-cell-editable` so rows show a consistent `pointer` (with `expandOnRowClick`) or default cursor across all columns.
- **Demo density polish:** Hid the verbose `Notes` column by default across all 4 playgrounds (still inspectable in Master–Detail and toggleable via Columns chooser).

## [0.5.1] - 2026-11-29

### Fixed
- **Scrolling up near the bottom of a grid with expanded detail rows** no longer jitters or gets stuck. The browser's scroll anchoring and the grid's own anchoring both corrected the position; `.ya-body-viewport` now sets `overflow-anchor: none`.
- **Jumping to the bottom of a grid with `autoHeight` rows** now reaches the last row on the first try.
- **Live updates and edits refresh cells that read other fields of the row:** columns without a `field`, and columns with a `valueGetter`, `valueFormatter`, `cellRenderer` or a function `cellClass`/`editable`. For example, an `actionsColumn` button with `disabled: ({ data }) => data.locked` now follows `locked`, and its `onClick` gets the current data. Open detail panels of changed rows show the new data too.
- **Responsive pinning:** `applyState`, `moveColumn` and `sizeColumnsToFit` re-check whether pinned columns fit. Dropping a column while pinning is collapsed no longer pins it, and the column menu's pin items are disabled while collapsed.
- **Grids inside shrink-to-fit parents** (inline-block, unsized flex items) no longer collapse to zero width. The narrow layout now uses a `.ya-narrow` class set from the grid's width instead of a container query.
- **Action buttons** are no longer separate Tab stops. Enter or F2 on an actions cell focuses its first enabled button, Left/Right move between buttons, Escape returns to the cell, and the focus ring shows in forced-colors mode.
- **CSV export** no longer prefixes `'` to signed formatted numbers (`-$1,250`, `-5%`, `+3.2%`); formula injection is still neutralised. `actionsColumn()` columns are left out of the export.
- **Presets:** `currencyColumn`/`percentColumn` no longer throw when `minimumFractionDigits` exceeds the default maximum; the sparkline comparator never returns NaN and keeps empty/missing series last in both ascending and descending order (#5); sparklines handle extreme values; `booleanColumn` treats `"false"`, `"0"`, `"no"`, `"off"` and `""` as false; icon names such as `constructor` no longer throw.
- **`columnTypes`** are applied left to right when a listed type also extends a later one.
- **Vue adapter (`@ya-grid/vue`):**
  - A throwing `#cell-…` slot, plain-function renderer or component now blanks only its own cell; before, the error escaped the boundary and every Vue cell went blank.
  - An inline `detailCellRenderer` no longer remounts every cell and open detail panel on each parent render.
  - Plain functions are called like Vue functional components, `(props, { attrs, slots, emit })`.
  - `class`, `style`, `id` and `data-*` on `<YaGrid>` go to the host element instead of being dropped with a warning.
  - Unchanged cells no longer re-render when other cells mount or unmount (e.g. on scroll).
  - Cell and detail components keep their state when another field of their row changes.
  - Async component renderers (`defineAsyncComponent`) pass only `params` while loading and re-render with their declared props once resolved, preventing stray DOM attributes (#6).
- **Publish workflow:** the release tag is passed through `env` instead of being pasted into the script, manual runs must start from the release tag, every package's version is checked, prereleases are published under the `next` dist-tag, and npm is pinned to 11.x.

### Changed
- **Vue: component renderers receive only the props they declare** (`params` and/or keys such as `value`, `data`), so params no longer fall through as DOM attributes like `api="[object Object]"`. A component that read undeclared keys from `attrs` should declare them, or set `inheritAttrs: false` to receive every key.
- **Vue: rows reach the core as raw objects** (`toRaw`), so `params.data`, `node.data` and `getSelectedRows()` return raw objects rather than reactive proxies. `applyTransaction({ remove: [row] })` now works with a deep `ref` and no `getRowId`, and the api methods accept proxies.

### Added
- `ColDef.sortBlanksLast` (boolean or predicate) lets columns with custom comparators keep blank values at the bottom in both ascending and descending sorts.
- `ColDef.suppressCsvExport` leaves a column out of CSV export.
- `MountedComponentHandle.update(params)` (optional): adapters can re-render a mounted cell or detail component with new params, keeping its state. The React and Angular adapters implement it.
- React, Vue and Angular re-export the same core types, plus `markVanillaRenderer` and `VANILLA_RENDERER_SYMBOL`.

## [0.5.0] - 2026-11-29

### Added
- **`actionsColumn()` built-in preset (`@ya-grid/core`, re-exported by `@ya-grid/angular`, `@ya-grid/react`, `@ya-grid/vue`):**
  - Declarative row action buttons with optional built-in crisp inline SVG icons (`'edit'`, `'delete'`, `'view'`, `'copy'`, `'download'`, `'plus'`, `'check'`, `'external'`, `'more'`) or any custom text/DOM/SVG icon factory.
  - Supports icon-only (`iconOnly: true` with `aria-label` + tooltip), icon + label, or text-only buttons, `'ghost' | 'outline' | 'solid'` variants, `'default' | 'primary' | 'danger'` tones, and static or per-row `disabled` / `hidden` predicates.
  - Automatically stops `click` and `dblclick` propagation (preventing unintended row selection or editing), sets `sortable: false` / `filter: false` / `searchable: false` / `editable: false` / empty CSV export, and renders via native DOM (`VANILLA_RENDERER_SYMBOL`) at 60fps across all framework adapters.
- **Playgrounds (24 columns, 100% parity):** Wired live right-pinned **Actions** (**Inspect details**, **Duplicate row**, and **Delete row** with VP/server-side protection) into Angular, React, Vue, and Vanilla demos.

## [0.4.0] - 2026-11-29

### Added
- **Reusable `columnTypes` registry (`@ya-grid/core`, `@ya-grid/angular`, `@ya-grid/react`, `@ya-grid/vue`):** Define named column presets once in `GridOptions.columnTypes` and compose them on any column via `ColDef.type?: string | string[]` with `defaultColDef → columnTypes → colDef` precedence and cycle-safe nested type resolution.
- **Built-in zero-dependency column presets:** Tree-shakeable helpers exported from `@ya-grid/core` and re-exported by all framework adapters, with light/dark theme tokens and native DOM rendering (`VANILLA_RENDERER_SYMBOL`):
  - `currencyColumn()` — native `Intl.NumberFormat` with standard & accounting (`($3,200)`) notation, compact mode, tabular numerals, and optional positive/negative sign coloring.
  - `percentColumn()` — `'percent'` (`85` → `85%`) and `'unit'` (`0.85` → `85%`) scales with optional sign coloring.
  - `barColumn()` — accessible `role="progressbar"` inline bars with `min`/`max` clamping and threshold tones (`warn`, `danger`, `invert`).
  - `badgeColumn()` — semantic theme-aware status pills (`success`, `info`, `warning`, `danger`, `purple`, `neutral`) with optional status dots.
  - `booleanColumn()` — `'icon'`, `'pill'`, or `'text'` display with checkbox editor.
  - `sparklineColumn()` — inline SVG `'area'`, `'line'`, and `'bar'` charts for `number[]` series with trend coloring, optional latest value label, ARIA summary, and latest-value sorting.
  - `createBuiltInColumnTypes()` — ready-to-spread preset map (`currency`, `accounting`, `percent`, `bar`, `badge`, `boolean`, `sparkline`).
- **23-column playgrounds:** All four playgrounds (Angular, React, Vue, Vanilla) now showcase sparklines, threshold capacity bars, accounting YoY deltas, badges, booleans, and right-pinned financial totals.

### Changed
- **CI/CD:** Switched `.github/workflows/publish.yml` to tokenless **npm Trusted Publishing (OIDC)** with `npm >= 11.5.1` and Sigstore provenance.

## [0.3.1] - 2026-11-29

### Added
- **Automated npm publishing (`.github/workflows/publish.yml`):** Publishes `@ya-grid/core`, `@ya-grid/angular`, `@ya-grid/react`, and `@ya-grid/vue` in topological order with npm provenance attestation on published GitHub Releases (and manual `workflow_dispatch`).

### Changed
- **Select dropdown styling (`@ya-grid/core` & playgrounds):** Polished native `<select>` controls (`.ya-floating-select`, `.ya-popover-select`, `.ya-page-size-select`, `.ya-cell-editor-select`, and demo header controls) with a consistent `appearance: none` + SVG chevron baseline and progressive `appearance: base-select` top-layer menu styling on desktop hover devices while preserving native mobile OS pickers.
- **Playgrounds (Angular, React, Vue, Vanilla):** Expanded all four demos to 20 columns across 6 column groups (including left- and right-pinned zones), 500 default paginated rows, 10k & 50k virtualized modes, and a lazy-initialized 100k async server-side dataset.

### Fixed
- **`@ya-grid/core` README:** Corrected `pinnedBottomSummary` example option name from `labelColumn` to `labelColId`.

## [0.3.0] - 2026-11-28

### Added
- **`@ya-grid/vue`** — Vue 3 adapter (`<YaGrid>`) with `<Teleport>`-based scoped slots (`#cell-<colId>`, `#detail`), Vue component cell/detail renderers, `vanillaRenderer()` escape hatch, per-cell `onErrorCaptured` error isolation, changed-prop diffing, and `getApi()` via `defineExpose`.
- **`apps/demo-vue`** — Vue 3 playground with 100% feature parity alongside the Angular, React, and Vanilla demos, deployed automatically to GitHub Pages (`/vue/`).

## [0.2.1] - 2026-11-28

### Fixed
- **Touch & horizontal scroll smoothness:** Eliminated a bidirectional scroll-event echo loop between `.ya-body-center` and the bottom `.ya-hscroll-viewport` scrollbar strip that pulled the table backwards behind the user's finger during fast horizontal swipes. Added a scroll-leader lock (`hScrollLeader`), passive scroll/touch/wheel listeners, cached synced zone elements & max scroll bounds (removing per-frame `querySelectorAll` and synchronous reflows), and `overscroll-behavior-x: contain`.

## [0.2.0] - 2026-11-28

### Added
- **Keyed row pool during virtual scrolling (#2):** `DomRenderer` now keeps rendered rows keyed by `rowId` across left, center, and right zones. Virtual scroll steps, Master–Detail toggles, and live transactions only mount entering rows and evict leaving rows, preserving DOM nodes, `aria-owns` links, and local React/Angular cell component state (`useState`, component fields) while rows remain in the window.
- **Variable-height virtualization (#3):** Grids with `autoHeight` columns and/or expanded Master–Detail rows stay virtualized via a Fenwick-tree `VirtualHeightIndex` (`O(log n)` prefix sums, height updates, and offset lookups), per-row measured height caching, targeted cache invalidation on resize/data/collapse, and scroll-anchor correction when rows above the viewport change height.
- **Responsive small-screen & touch support:**
  - `responsivePinning` (enabled by default, `minCenterWidth: 220`) automatically collapses pinned left/right columns into the center horizontal scroll zone on narrow viewports and restores pinning automatically via `ResizeObserver` when widened, without losing saved column state.
  - `@media (hover: none)` keeps column filter/menu actions visible and tappable on touch devices.
  - `@container ya-grid (max-width: 600px)` adapts toolbar, search input, pagination, and detail panel spacing inside narrow containers, and popovers clamp to `min(300px, calc(100vw - 24px))`.

### Fixed
- **React:** custom cell renderers no longer crash the whole React tree when a cell value changes or a cell is edited; event callbacks always see the latest props; changing one prop no longer re-applies all others (which undid `applyTransaction`, cleared the user's search and reset theme/density set via the API).
- **Angular:** only bound, changed inputs are sent to the grid (unbound `theme`/`density`/`loading` no longer reset API changes); `getApi()` works inside `(gridReady)`; components with a plain `params` field receive their params; template changes re-render cells; the published `package.json` no longer points `main`/`types` at missing files.
- **Virtual scrolling:** no more blank viewport at the bottom of long grids or after filtering while scrolled; `--ya-row-height` overrides and viewport height changes are respected.
- **Pinned summary:** `avg` is no longer rounded to an integer, blank cells are no longer counted as `0`, and `min`/`max` no longer overflow the stack on very large data sets.
- **Dates** are displayed and filtered by their local calendar day (they showed one day early east of UTC); the date editor opens with the cell's date.
- **Selection:** server-side selection survives page/sort/filter changes; `selectionChanged` fires when selected rows leave the data.
- **Editing:** open editors survive re-renders (scrolling, live updates); the select editor no longer writes its first option into empty cells or mutates `cellEditorParams.values`; Tab at the last editable cell keeps focus in the grid; destroying the grid while editing no longer fires callbacks.
- **Rendering:** `cellClass` classes are removed when they stop applying; popovers anchor to the button that opened them; the horizontal scrollbar sits at the bottom of the grid; pinned columns stay aligned with classic scrollbars; column resize uses pointer capture.
- **Accessibility:** one `role="row"` per data row, correct `aria-rowindex`/`aria-rowcount` with pagination, header groups and pinned rows; Ctrl+End/Home and PageUp/PageDown work in virtualized grids.
- **Filters & options:** floating filters keep the popover's operator; the set filter popover ignores values that left the data; `updateOptions` applies `globalSearch`, `columnChooser`, `csvExport`, `virtualization`, detail options, messages, `getRowId` and `rowHeight` after creation; a failed clipboard write no longer causes an unhandled rejection.

### Changed
- Default row IDs (no `getRowId`) follow the row object instead of its position, so removals no longer shift selection, expansion and undo onto other rows. The first load still produces `"0"`…`"n-1"`, and a new object replacing one that left the data at the same position keeps that position's ID (immutable updates behave as before).
- Dates are formatted, searched and filtered in local time instead of UTC.
- CSV export neutralises spreadsheet formulas by default (`sanitizeFormulas: false` to opt out) and uses on-screen column order.
- A new `columnDefs` array keeps the user's column widths, order, pinning and visibility; `resetState()` restores the definitions.
- `api.setDensity()` and row height changes re-render the body.

## [0.1.0] - 2026-11-27

### Added
- **`@ya-grid/core`** — Zero-dependency TypeScript data grid engine, virtualized DOM renderer, and layered CSS-variable theme system (`light`, `dark`, `auto`, `compact`).
  - Built-in toolbar **Global Search** (multi-term, case- & diacritic-insensitive, debounced, per-column `searchable` & `getQuickFilterText`).
  - **Sorting & Column Filtering:** Multi-column sort (`Intl.Collator` natural + numeric/date), `text`/`number`/`date`/`set` filters with floating filters and non-blocking empty-state overlay.
  - **Row Virtualization:** Windowed vertical rendering for 10k–100k+ rows across pinned-left, center, and pinned-right zones.
  - **Inline Cell Editing & Undo/Redo:** Double-click / `Enter` / `F2` editors (`text`, `number`, `select`, `date`, `checkbox`), `valueParser`/`valueSetter`/`validator`, `Tab`/`Shift+Tab` navigation, and `Cmd/Ctrl+Z` undo / `Cmd/Ctrl+Shift+Z` redo.
  - **Live Data Updates:** `api.applyTransaction({ add, update, remove })` with surgical in-place cell patching (preserves focus) and directional change flashing (`enableCellChangeFlash`).
  - **Grid State Persistence & Column Chooser:** `getState()`, `applyState()`, `resetState()`, `onStateChanged`, and toolbar Columns popover.
  - **CSV Export & Clipboard Copy:** RFC-4180 CSV export and `Cmd/Ctrl+C` TSV clipboard copy.
  - **Server-Side / Async Row Model:** `rowModelType: 'serverSide'` with `AbortSignal` cancellation, non-disruptive loading indicator, and retryable error overlay.
  - **Text Wrap & Auto Row Height:** Per-column and grid-level `wrapText` / `autoHeight` with synchronized 3-zone row heights.
  - **Multi-Level Column Headers:** Arbitrary nested `ColGroupDef` across pinned and center zones.
  - **Master–Detail Rows:** Collapsible full-width detail panels, programmatic expand/collapse API, and `ResizeObserver` height syncing.
  - **Pinned Summary Rows:** Sticky `pinnedTopRowData` / `pinnedBottomRowData` and live declarative `pinnedBottomSummary` (`sum`, `avg`, `min`, `max`, `count`, custom `AggFunc`).
  - **Column Interactions, Selection & A11y:** Drag resize/reorder, left/right pinning, single/multi/Shift-range selection, pagination bar, and WAI-ARIA `grid` keyboard navigation.
- **`@ya-grid/angular`** — Modern Angular (v18+, standalone, Signals, zoneless-ready) `<ya-grid>` component with `<ng-template yaCell>`, `<ng-template yaDetail>`, and standalone component cell/detail renderers.
- **`@ya-grid/react`** — React 18/19 `<YaGrid>` component with Portal-based custom cell and Master–Detail renderers that preserve React Context.
- **Identical Playgrounds** — Angular 19, React 19, and Vanilla TypeScript demos showcasing full feature parity.
