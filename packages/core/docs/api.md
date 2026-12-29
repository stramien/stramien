# API reference

Complete reference for `@stramien/core`, `@stramien/angular`, `@stramien/react` and `@stramien/vue`.

> All types listed below are exported from `@stramien/core` and re-exported from `@stramien/angular`, `@stramien/react` and `@stramien/vue`.

---

## `GridOptions<TData>`

Passed as the second argument to `createGrid(container, options)`, as Signal inputs on `<stramien-grid>` (Angular), or as props on `<StramienGrid>` (React, and Vue, where templates write them in kebab case: `:row-data`).

In development the grid checks the options it gets from `createGrid`, `updateOptions`, `setColumnDefs`, `setSortModel`, `setFilterModel`, `setColumnFilter` and `applyState`. Each of these problems logs one console warning, and the grid still uses the value as given: an unknown option name (common names from other grids and likely typos come with the Stramien name), an unknown `rowSelection` mode, `pinned` other than `'left'`, `'right'` or `null`, a `filter` that is not a filter type, a `type` missing from `columnTypes`, a sort other than `'asc'` or `'desc'`, a column filter without a known `filterType` or without an `operator` (`type` and `filter` keys get a hint), and a column id no column has in the sort model, the filter model or restored column state. TypeScript catches the same mistakes at compile time, so the checks are meant for JavaScript, JSON configs and `as any` code. They are off when `process.env.NODE_ENV` is `'production'`.

### Data & columns

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `rowData` | `TData[]` | `[]` | Row items rendered by the grid (client-side row model). Optional: leave it out for the server-side row model. |
| `columnDefs` | `ColumnDefItem<TData>[]` | picked from the data | Leaf `ColDef` items and/or nested `ColGroupDef` column groups. Left out (not `[]`), the grid picks columns from the data: see [A grid without column definitions](./guides.md#28-a-grid-without-column-definitions). |
| `defaultColDef` | `Partial<ColDef<TData>>` | `undefined` | Defaults merged into every leaf `ColDef`. |
| `columnTypes` | `Record<string, ColumnTypeDef<TData>>` | `undefined` | Named column presets that a `ColDef.type` refers to, such as `{ money: currencyColumn({ currency: 'EUR' }) }`. A column gets `defaultColDef`, then its types from left to right, then its own properties, so each later one wins. A preset can have a `type` of its own (applied before it; a cycle stops). `createBuiltInColumnTypes()` returns the built-in ones: `currency`, `accounting`, `percent`, `bar`, `badge`, `boolean`, `sparkline`, `relativeTime`, `image` and `rating`. |
| `getRowId` | `({ data, index }) => string` | auto | Stable unique ID per row. Two rows with the same ID log a console warning (once per grid), as lookups by ID (`getRowNode`, transactions, selection) reach only one of them. Without it, IDs are assigned automatically (`"0"`, `"1"`, … on the first load): a row object keeps its ID while it stays in the data (so removals and reordering do not move selection), and a new object that replaces one that left the data at the same position inherits that ID (so replacing rows with updated copies keeps them). Provide `getRowId` for `applyTransaction` updates, for immutable data that also adds, removes or reorders rows, and for server-side selection across pages. |
| `asyncTransactionWaitMillis` | `number` | `50` | How long `applyTransactionAsync` collects transactions before applying them together, in ms. |

### Row model & server-side data

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `rowModelType` | `'clientSide' \| 'serverSide'` | `'clientSide'` | Switches between in-memory pipelines and async server-side fetching. |
| `serverSideDatasource` | `ServerSideDatasource<TData> \| CursorDatasource<TData> \| null` | `null` | `{ getRows(request): Promise<{ rows, totalRows, distinctValues? }> }` for rows by offset (one page at a time with `pagination`, else blocks loaded as the user scrolls, see the [guide](./guides.md#3-server-side--async-data-source)), or `{ getRowsAfter({ cursor, pageSize, … }): Promise<{ rows, nextCursor?, hasMore? }> }` for cursor pagination with infinite scroll ([guide](./guides.md#29-cursor-pagination-infinite-scroll-from-a-server)). Receives an `AbortSignal` for automatic cancellation. |

### Master–detail

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `masterDetail` | `boolean` | `false` | Enables the pinned-left expand chevron column and collapsible detail panels. |
| `rowNumbers` | `boolean \| { width?, suppressCellSelectionIntegration? }` | `false` | A column at the start with each row's number: its position in the displayed rows, counted over all pages (group rows included). It grows with the digits of the row count unless `width` is given. With `cellSelection`, clicking a number selects the row's cells, and Shift+click or a drag down the numbers selects more rows. Never exported, moved, hidden or saved in the state. See the [guide](./guides.md#38-row-numbers). |
| `isRowMaster` | `(data, node) => boolean` | `() => true` | Controls which rows can be expanded. |
| `detailRowHeight` | `number` | auto-measured | Optional minimum height (px) for expanded detail panels. |
| `detailCellRenderer` | `DetailCellRenderer<TData>` | default JSON | Custom detail renderer (DOM/HTML function in Vanilla, React component in React, standalone component or `<ng-template stDetail>` in Angular, component or `#detail` slot in Vue). |
| `expandOnRowClick` | `boolean` | `false` | With `masterDetail`, a click on a row opens or closes its detail panel. Clicks on checkboxes, buttons, inputs and cells being edited are left alone. A click then no longer selects the row, unless `rowSelection.enableClickSelection` is `true`. |

### Tree data

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `treeData` | `boolean` | `false` | Shows rows as a hierarchy (client-side row model). |
| `getDataPath` | `(data) => string[]` | `undefined` | Path segments of each row, e.g. `['VP Engineering', 'Platform', 'Alice']`. Required for tree data. |
| `treeColumnId` | `string` | first data column | Column that shows the indentation, expand/collapse buttons and child counts. With row grouping, the automatic group column takes over while it is unset, hidden or itself grouped (`autoGroupColumn`). |
| `groupDefaultExpanded` | `number` | `0` | Levels expanded by default (`0` = all collapsed, `-1` = all expanded). |
| `treeShowChildCount` | `boolean` | `true` | Shows a descendant count badge next to parent rows. |
| `treeIndentPx` | `number` | `22` | Indentation per level in pixels. |
| `treeToggleLabel` | `({ node, data, label, expanded, api }) => string` | `Toggle <label>` | Accessible name of a row's expand/collapse button. |
| `treeExpandAllControl` | `'header' \| 'toolbar' \| 'both' \| boolean` | `false` | Built-in expand/collapse-all control. `'header'` (or `true`) puts a chevron in front of the tree column's header text: it expands all levels while any node is collapsed, otherwise collapses all. `'toolbar'` adds **Expand All** / **Collapse All** toolbar buttons; `'both'` shows both. |

All options in this table except `treeData` and `getDataPath` also apply to [row grouping](#row-grouping).

### Row grouping

Group the rows by column values with `ColDef.rowGroup` / `rowGroupIndex` or `api.setRowGroupColumns(...)` (client-side row model only; ignored, with a one-time console warning, while `treeData` is on or with `rowModelType: 'serverSide'`). The tree data options above (`treeColumnId`, `groupDefaultExpanded`, `treeShowChildCount`, `treeIndentPx`, `treeToggleLabel`, `treeExpandAllControl`) apply to the group rows. See the [guide](./guides.md#12-row-grouping).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `autoGroupColumn` | `boolean \| { headerName?, width?, minWidth? }` | `true` | An automatic group column for the group keys, child counts and toggles, placed first and pinned left. It is used while `treeColumnId` is unset, not displayed or itself grouped, so the keys never show under another column's header. Its header joins the grouped columns' headers (`Region › Product`), its width is estimated from the longest key (at most 400px) when the grouping changes, and data rows leave it blank. It is not part of the CSV and Excel exports (the grouped columns carry the keys there). The column state holds it only after the user resizes it, and then only its width, which `initialState` and `applyState` restore when the grouping brings the column back. `false` puts the keys in `treeColumnId` or the first displayed column that is not grouped. An object sets the header, a fixed width and the minimum width. Not used in pivot mode, which has its own group column. |
| `groupHideGroupedColumns` | `boolean` | `true` | Hides the grouped columns, as their values show in the group rows. They return when ungrouped, are still exported to CSV, and are not saved as hidden in the column state. |
| `rowGroupPanelShow` | `'always' \| 'onlyWhenGrouping' \| 'never'` | `'never'` | The group bar above the header: the row group columns (**Rows**) as chips with **×** to remove them, and **+** to add columns that have `enableRowGroup`. `'onlyWhenGrouping'` shows it while the rows are grouped. Not with `treeData`, server-side rows or the card layouts. While it shows, column menus leave out the **Ungroup** items of other columns. |

### Pivoting

Pivot mode shows the grouped rows as a pivot table: one row per group of the row group columns (only group rows) and one column per pivot key and value column. See the [guide](./guides.md#35-pivoting).

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `pivotMode` | `boolean` | `false` | Turns pivot mode on. The columns with `pivot: true` (or `pivotIndex`) give the pivot keys; the columns with an `aggFunc` are the values (none: a row count per key). Without row group columns, one Total row. Client-side rows only; ignored with `treeData`. |
| `pivotRowTotals` | `'before' \| 'after'` | none | A total column per value column, over all pivot keys, before or after the pivot columns. Grand totals per column: `pinnedBottomSummary`. |
| `pivotMaxColumns` | `number` | `200` | The most columns pivot mode generates (keys times value columns); the rest are left out with a console warning. |
| `pivotPanelShow` | `'always' \| 'onlyWhenPivoting' \| 'never'` | `'never'` | The group bar with a **Pivot** switch and, in pivot mode, **Rows**, **Columns** (from columns with `enablePivot`) and **Values** (from columns with `enableValue`; click a value to change its aggFunc). `'onlyWhenPivoting'` shows it in pivot mode only. While it shows, column menus leave out the items that change other columns (**Pivot by**, **Stop Pivoting by**, **Ungroup**, **Leave Pivot Mode**). |

### Pinned summary rows

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `pinnedTopRowData` | `TData[]` | `[]` | Static or dynamic rows pinned above the scrollable body. |
| `pinnedBottomRowData` | `TData[]` | `[]` | Static or dynamic rows pinned below the scrollable body. |
| `pinnedBottomSummary` | `boolean \| PinnedSummaryConfig` | `false` | Auto-computes a sticky summary footer from column `aggFunc` definitions. Config: `{ enabled?, label?, labelColId?, scope?: 'filtered' \| 'all' \| 'displayed' }`. |

### Global search & toolbar

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `globalSearch` | `boolean \| GlobalSearchConfig` | `false` | Renders the toolbar global search input. Config: `{ enabled?, placeholder?, debounceMs?, showResultCount?, ariaLabel? }`. |
| `quickFilterText` | `string` | `''` | Controlled global search query. |
| `findSearchValue` | `string` | `''` | Text to find: matching text in the displayed columns is highlighted (ignoring case and accents) and no row is hidden; rows inside collapsed groups count too. Step through the matches with `api.findNext()` / `findPrevious()`. See [Find](./guides.md#40-find). |
| `find` | `boolean \| { placeholder? }` | `false` | A find box in the toolbar with the match count and previous / next buttons. Enter goes to the next match, Shift+Enter to the previous one, and Ctrl/Cmd+F inside the grid focuses the box. |
| `columnChooser` | `boolean` | `false` | Adds a **Columns** button in the toolbar to show/hide columns. In pivot mode it shows a note instead, as only the pivot result columns show then. |
| `searchSyntax` | `boolean` | `true` | Column terms in the global search: `status:active`, `battery<20`, `city:"new york"`, `-status:done`. See [Search syntax](./guides.md#23-search-syntax). |
| `locale` | `string` | runtime default | BCP 47 locale for numbers, shown and typed, and for the grid's date fields (see [Date fields in your locale](./guides.md#44-date-fields-in-your-locale)). **Shown:** a `dataType: 'number'` column without a `valueFormatter` shows numbers with at most two decimals and thousands separators from five digits on: `12,345` and `3.14` in `'en-US'`, `12.345` and `3,14` in `'de-DE'`, while years such as `2024` stay as they are. Its averages in group rows, the summary row, the selected-cells summary and column insights use the same format, and so does `numberColumn()` without its own `locale`. CSV export, copy, set-filter values and row group and pivot keys keep the raw number (`12345`, `3.14159`); group rows and pivot headers show it in this format, also in their copies and in a pivot table's CSV export; search and find match both spellings. Any `valueFormatter` replaces the format, also for export and copy. `inferColumnDefs` gives fields named `id` or ending in `Id`/`_id` a plain formatter, so ids show as `12345`. **Typed:** numbers in the floating number filter, number terms in the search, and pasted numbers. Their decimal separator is always decimal; the other separator groups thousands when it follows 1 to 3 digits (not starting with 0) and exactly three digits follow it: `1,500` is 1500 in `'en-US'`, `1.500` is 1500 in `'de-DE'` (where `1,5` is 1.5). After a longer or zero integer part it is decimal: `1234.567` is 1234.567 and `0.001` is 0.001 in `'de-DE'`. The grid's own copies paste back exactly: a number column without a `valueFormatter` copies `1.234` as it is, and that copy pastes back as 1.234 in `'de-DE'` too, while `1.234` typed or copied elsewhere, or copied from a text cell, pastes as 1234 there. `currencyColumn()`, `percentColumn()` and `ratingColumn()` take their own `locale` (default `'en-US'`), for showing and pasting, as does `numberColumn({ locale })`. |
| `isExternalFilterPresent` / `doesExternalFilterPass` | `() => boolean` / `(node) => boolean` | `undefined` | Your own filter, next to the column filters and the search: while `isExternalFilterPresent()` returns `true`, rows must pass `doesExternalFilterPass(node)`. Call `api.onFilterChanged()` after your filter changes. Client-side rows. See the [guide](./guides.md#36-your-own-filter). |
| `columnMenuInsights` | `boolean` | `true` | The column menu starts with what the column holds: counts, and lowest / highest / average. See [Column summaries](./guides.md#21-column-summaries-in-the-column-menu). |
| `csvExport` | `boolean \| CsvExportParams` | `false` | Adds an **Export CSV** button in the toolbar with optional default export settings. |
| `excelExport` | `boolean \| ExcelExportParams` | `false` | Adds an **Export Excel** button in the toolbar and an **Export All Rows to Excel** item to the context menu, with optional default export settings. See the [guide](./guides.md#34-excel-export). |

### Selection, pagination & virtualization

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `rowSelection` | `'single' \| 'multiple' \| RowSelectionConfig<TData> \| false` | `undefined` | Enables row selection; `false` turns it off. Config: `{ mode, checkboxes?, headerCheckbox?, selectAll?: 'all' \| 'filtered' \| 'currentPage', enableClickSelection?, isRowSelectable? }`. |
| `pagination` | `boolean` | `false` | Enables client-side or server-side pagination bar. |
| `paginationPageSize` | `number` | `25` | Rows per page. The page size from `initialState` or picked by the user stays when `pagination` is toggled or the datasource is swapped; changing `paginationPageSize` itself applies it. |
| `paginationPageSizeSelector` | `number[] \| false` | `[10, 25, 50, 100]` | Page size dropdown options, or `false` to hide. |
| `onRowsNearEnd` | `(event: RowsNearEndEvent) => void` | `undefined` | Called when the user scrolls within `rowsNearEndThreshold` rows of the last row, to load more (infinite scroll with client-side rows). Once per row count, and again after the user scrolls away and back. Not called with pagination or the server-side row model. See [Loading more rows as the user scrolls](./guides.md#loading-more-rows-as-the-user-scrolls). |
| `rowsNearEndThreshold` | `number` | `10` | How many rows before the end `onRowsNearEnd` fires. |
| `virtualization` | `boolean \| VirtualizationConfig` | `true` (auto) | Windowed rendering of rows, and of center columns when there are 8 or more and they do not all fit (pinned columns, headers and pinned rows are always rendered in full; not used with `autoHeight` columns). Config: `{ enabled?, overscan?, threshold?, columns? }`; `columns: false` keeps row windowing but renders every column. `false` turns both off. |
| `responsivePinning` | `boolean \| ResponsivePinningConfig` | `true` (`minCenterWidth: 220`) | Automatically unpins left/right columns into the center horizontal scroll zone when the viewport is too narrow to keep `minCenterWidth` available. Restores pinning automatically when widened without losing column state. |

### Inline editing & state persistence

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `singleClickEdit` | `boolean` | `false` | Start editing on a single click (checkbox cells toggle on a click anywhere in the cell). `ColDef.singleClickEdit` overrides it per column. |
| `cellEditors` | `Record<string, unknown>` | `undefined` | Custom cell editors by name, used as `cellEditor: 'name'`: React/Angular/Vue components, or `VanillaCellEditorFn`s in vanilla TypeScript (wrap those in `vanillaRenderer()` in React and Vue). See [Custom cell editors](./guides.md#custom-cell-editors). |
| `undoRedoCellEditing` | `boolean` | `true` | Enables `Cmd/Ctrl+Z` undo and `Cmd/Ctrl+Shift+Z` / `Ctrl+Y` redo for cell edits. |
| `undoRedoCellEditingLimit` | `number` | `50` | Maximum undo history depth. |
| `cellSelectionSummary` | `boolean` | `true` | Sum, Avg, Min, Max and Count of the selected cells, in a status strip below the rows. See [Totals of selected cells](./guides.md#20-totals-of-selected-cells). |
| `copyHtml` | `boolean` | `true` | Copying several cells also puts an HTML table on the clipboard, for pasting into documents and chat apps. |
| `clipboardSanitizeFormulas` | `boolean` | `true` | Copying prefixes text a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return) with `'`, by the same rule as `sanitizeFormulas` in CSV export (numbers such as `-5` stay as they are). Text that already starts with `'` before one of those characters gets one more (`'=x` copies as `''=x`). Pasting into the grid drops one such `'` again, so a copy within the grid round-trips; text pasted from elsewhere loses an apostrophe before one of those characters too. `false` copies and pastes text unchanged. |
| `cellSelection` | `boolean \| { paste?: boolean, handle?: FillHandleOptions }` | `false` | Select a block of body cells by dragging, Shift+click or Shift+arrow keys (Escape clears). Ctrl/Cmd+C copies it as tab-separated text. With `paste` (default on), Ctrl/Cmd+V pastes clipboard text into the editable cells from the block's top-left cell (or the focused cell), into data columns only (the selection and row-number columns are passed over, as copy leaves them out, and cells a `colSpan` covers are skipped), read the way the column shows values (its number format and `locale`, its date format, its boolean labels; text that does not fit is skipped) and checked by its `validator`, as one undo step; a single value fills the whole block. With `handle: { mode: 'fill', direction?: 'x' \| 'y' \| 'xy', suppressClearOnFillReduction?, setFillValue? }` a fill handle sits at the block's bottom-right corner: drag it to fill more cells (number and date series continue, other values repeat; Alt copies a series, or counts up a single number), or back into the block to clear the cells it leaves. See [Fill handle](./guides.md#41-fill-handle). |
| `initialState` | `PartialGridState` | `undefined` | Restores column order/widths/pins/visibility, row grouping (`rowGroupColumns`), sort, filters, search, and pagination on init. |
| `initialSortModel` | `SortModelItem[]` | `[]` | Initial sort order (when `initialState` is not provided). |
| `initialFilterModel` | `FilterModel` | `{}` | Initial column filters (when `initialState` is not provided). |

### Layout

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `heightMode` | `'fill' \| 'content'` | `'fill'` | `fill`: fills the container's height and scrolls rows inside. `content`: as tall as the rows; the page (or the nearest scrolling ancestor) scrolls them, still virtualized, with a sticky header and a horizontal scrollbar that sticks to the bottom of the screen. See [Content height](./guides.md#8-content-height-layout--sticky-header). |
| `maxHeight` | `string` (CSS length) | `undefined` | With `heightMode: 'content'`: grow up to this height, then scroll inside. |
| `stickyHeader` | `boolean \| { top?: string }` | `true` in page-scroll mode | Keeps group headers, headers, floating filters and pinned top rows at the top of the screen while the page scrolls. `top` is a CSS length for an app bar above it, e.g. `'var(--topbar-h)'`, measured from the visible top edge of the scrolling element (its top padding is taken into account). |

### Appearance & accessibility

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `rowHeight` | `number` | `40` | Default row height in pixels. |
| `fitColumns` | `boolean` | `false` | The columns grow to fill the grid's width, in proportion to their `width`, also when the grid resizes. None gets narrower than its `width`: when they don't fit, the grid scrolls sideways (to shrink one column with the grid, give it `flex` instead). A column the user resizes keeps that width and the others fit around it. See [Column widths](./guides.md#15-column-widths). |
| `getRowHref` | `({ data, node, api }) => string \| undefined` | `undefined` | Makes rows links: the first column's text becomes a real link, and middle-click or Ctrl/Cmd-click on the row opens it in a new tab. See [Row links](./guides.md#14-row-links). |
| `allowedUrlSchemes` | `string[]` | `undefined` | Extra URL schemes `getRowHref` may return, e.g. `['myapp']`. Without them only relative, `http(s)`, `mailto` and `tel` URLs make links; others (such as `javascript:`) are ignored with a console warning. See [Row links](./guides.md#14-row-links). |
| `getRowClass` | `({ data, node, rowIndex, api }) => string \| string[] \| undefined` | `undefined` | CSS class(es) for a body row, from its data, in every zone. Updated when the row's data changes. See [Row styles](./guides.md#16-row-styles-from-data). |
| `rowClassRules` | `Record<string, (params) => boolean>` | `undefined` | Classes that body rows get while their rule returns true. Combined with `getRowClass`. |
| `truncatedTextTooltip` | `boolean` | `true` | Shows the full text on hover for cell and header text cut off with an ellipsis. See [Tooltips](./guides.md#17-tooltips). |
| `contextMenu` | `boolean` | `false` (`true` with `getContextMenuItems`) | The grid's own menu on a right-click on a body cell, or Shift+F10 / the context menu key: Copy, Copy With Headers, Export All Rows as CSV. See [Context menu](./guides.md#18-context-menu). |
| `getContextMenuItems` | `({ data, node, colDef, value, rowIndex, api, defaultItems }) => ContextMenuItemDef[]` | `undefined` | The menu's items: `'copy'`, `'copyWithHeaders'`, `'exportCsv'`, `'exportExcel'`, `'separator'` and `{ label, action, disabled?, danger?, shortcut? }`. An empty array shows the browser's menu. |
| `getRowHeight` | `({ data, node, api }) => number \| undefined` | `undefined` | Height of one row from its data, for rows whose height is known before they render. `undefined` means `rowHeight`; with `autoHeight` columns it is the minimum. See [Row heights and scrolling](./guides.md#13-row-heights-and-scrolling). |
| `headerHeight` | `number` | `42` | Leaf header row height in pixels. |
| `theme` | `'auto' \| 'light' \| 'dark' \| 'inherit'` | `'auto'` | Color theme mode. `auto` follows the operating system (`prefers-color-scheme`), so a light app on a computer in dark mode gets a dark grid unless you pass `'light'`. `inherit` follows the `color-scheme` of the page or a wrapper, for apps with their own light/dark switch. |
| `density` | `'default' \| 'compact' \| 'comfortable'` | `'default'` | Row/padding density preset: 40px rows, 30px (`compact`) or 44px (`comfortable`). |
| `enableCellChangeFlash` | `boolean` | `false` | Flashes cells green/red when their values change through new `rowData`, `setRowData` or `applyTransaction` (not when an update changes more than 20,000 cells). |
| `ariaLabel` | `string` | `'Data grid'` | Accessible label applied to `role="grid"`. |
| `noRowsMessage` | `string` | `'No rows to display'` | Body overlay text when dataset is empty. |
| `noMatchingRowsMessage` | `string` | `'No matching rows found'` | Body overlay text when filters return zero rows (includes a **Clear Filters** action). |
| `localeText` | `LocaleText` | English | Overrides for every built-in text: toolbar, header and menu labels, filter operators, placeholders, pagination and screen reader announcements. Keys and defaults are exported as `DEFAULT_LOCALE_TEXT`; ready-made Dutch, German, French and Spanish translations come from `@stramien/core/locales` (`nl`, `de`, `fr`, `es`). Values are strings with `{name}` placeholders or functions of those values. Also the default labels of `booleanColumn()` (`booleanTrue`, `booleanFalse`; its set filter and row group keys stay `Yes` / `No` in every language, as `(Blank)` does for `blankValue`) and what screen readers hear for `ratingColumn()` (`ratingLabel`, `ratingLabelWithReviews`). Text-specific options (`noRowsMessage`, `ariaLabel`, `globalSearch.placeholder`, `treeToggleLabel`, …) win. Can be changed at runtime. The key `localeCode` (`'en'`, `'nl'`, …) is not shown anywhere: it names the language, so that packages with texts of their own, such as `@stramien/charts`, use the same one. Set it in a translation you write yourself. |
| `loading` | `boolean` | `false` | Displays a non-disruptive top progress bar. |
| `loadingSkeleton` | `boolean` | `true` | Placeholder rows instead of a "Loading…" message while the first rows load. |
| `animateRows` | `boolean` | `true` | Rows slide to their new place on sort, filter and data changes. See [Animated rows](./guides.md#22-animated-rows). |
| `layout` | `'table' \| 'list' \| 'gallery'` | `'table'` | Rows as a table, a list of cards, or a gallery of cards side by side. See [Gallery view](./guides.md#31-gallery-view). |
| `galleryLayout` | `{ minCardWidth?, imageHeight?, fields? }` | `{ 220, 150, 3 }` | Card size, picture height and fields in the gallery. |
| `layoutToggle` | `boolean \| GridLayout[]` | `false` | Table / Gallery (/ List) buttons in the toolbar; the choice is in `getState`. |
| `filterPanel` | `boolean \| { columns?, position?, open? }` | `false` | Filters as a sidebar: checkboxes with counts, min–max, from–to; a drawer on narrow grids. See [Filter panel](./guides.md#32-filter-panel). |
| `cardLayout` | `boolean \| { breakpoint?: number; fields?: number }` | off | Rows as cards when the grid is narrower than `breakpoint` (600). See [Cards](./guides.md#25-cards-on-narrow-screens). |
| `rowDragManaged` | `boolean` | `false` | The grid moves a dragged row (`ColDef.rowDrag`) itself. See [Moving rows](./guides.md#24-moving-rows-by-dragging). |

### Plugins

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `plugins` | `GridPlugin[]` | `[]` | Extensions of the grid, such as `gridCharts()` from `@stramien/charts`. Can be changed at runtime: a plugin whose `id` is already running is updated, one that is no longer passed is removed. See [Plugins](#plugins-1). |
| `componentMountAdapter` | `ComponentMountAdapter` | set by the adapter | How framework components are mounted as cells, editors and detail panels. The Angular, React and Vue components set it themselves: leave it unset. |

---

## `ColDef<TData, TValue>` & `ColGroupDef<TData>`

### Column group (`ColGroupDef`)

```ts
interface ColGroupDef<TData> {
  groupId?: string;
  headerName: string;
  headerClass?: string | string[];
  children: Array<ColDef<TData> | ColGroupDef<TData>>;
}
```

### Leaf column (`ColDef`)

`TValue` (the value type callbacks such as `valueFormatter` receive) defaults to `any`, so one `ColDef<Row>[]` holds columns of different value types and the `currencyColumn()`-style presets. For typed callback params, write `ColDef<Row, number>`, or build columns with `colDef<Row>()`, which takes the value type from the field:

```ts
import { colDef, currencyColumn } from '@stramien/core';

const col = colDef<Sale>();
const columnDefs = [
  col('region', { valueFormatter: (p) => p.value.toUpperCase() }), // p.value: string
  col('revenue', { valueFormatter: (p) => p.value.toFixed(2) }), // p.value: number
  col('revenue', { ...currencyColumn<Sale>({ currency: 'EUR' }) }),
  // col('revnue') is a type error: not a field of Sale
];
```

`colDef` takes top-level keys of `TData`. For a dot-path, write a plain `ColDef`.

| Property | Type | Description |
| --- | --- | --- |
| `colId` | `string` | Unique column identifier (defaults to `field`). An explicit `colId` always wins: a column whose ID comes from its `field` (or is generated) gets a suffix (`name_1`) when that ID is taken by an explicit `colId` elsewhere. When two columns ask for the same `colId`, the first keeps it, the other gets a suffix and the console logs a warning. |
| `field` | `keyof TData \| (string & {})` | Property key (supports dot-paths like `'address.city'`). Editors suggest the keys of `TData`. A path with a `__proto__`, `constructor` or `prototype` segment is never read or written. |
| `headerName` | `string` | Display title (auto-formatted from `field` if omitted). |
| `type` | `string \| string[]` | One or more names from `GridOptions.columnTypes`, applied left to right after `defaultColDef` and before the column's own properties. In development, a name `columnTypes` lacks logs a console warning and is ignored. Also allowed in `defaultColDef`, for columns without a `type` of their own. |
| `valueGetter` | `(params) => TValue` | Computes cell value dynamically from `params.data`. Called for data rows only: on the group rows of row grouping and tree data, the column shows its `aggFunc` aggregate (`node.aggData[colId]`), or nothing without one. |
| `cellSubtitle` | `string \| (params) => string \| null` | Muted secondary text next to (or with `cellSubtitlePosition: 'below'`, under) the value, e.g. an ID. Searched by the quick filter and matched by the column's text filter; shown in the cell tooltip. Sorting, set filters and CSV use the value only. Drawn by the default renderer; custom renderers get it as `params.subtitle` (Angular `stCell` templates: `let-sub="subtitle"`). |
| `cellSubtitlePosition` | `'inline' \| 'below'` | Where `cellSubtitle` goes: after the value (`'inline'`, the default) or under it (`'below'`). |
| `valueFormatter` | `(params) => string` | Formats the raw value for display, CSV export, copy and search. Without one, a `dataType: 'number'` column shows numbers in the grid's `locale` format (see `locale`) but exports and copies the raw number. |
| `cellRenderer` | `CellRenderer` | Custom renderer (DOM function, React component, Vue component, Angular component, or matched by `<ng-template stCell="colId">`). Renderer names (strings) are not accepted. |
| `singleClickEdit` | `boolean` | Per-column override of the grid's `singleClickEdit`. |
| `editable` | `boolean \| ((params) => boolean)` | Enables inline editing on double-click, `Enter`, or `F2`. |
| `cellEditor` | `CellEditorSpec \| ((params) => CellEditorSpec \| null \| undefined)` | `'text' \| 'largeText' \| 'number' \| 'select' \| 'date' \| 'checkbox'`, the name of a custom editor (`cellEditors` option, Angular `stEditor` template, Vue `#editor-<name>` slot), or `{ component }`. The function form picks one per row (`params`: `value`, `data`, `node`, `colDef`, `api`). Inferred from `dataType` if omitted. Editable `'checkbox'` cells show a checkbox that a click, `Space`, `Enter` or `F2` toggles without an edit state. `'largeText'` opens a multi-line text box over the cell, kept inside the grid: `Enter` saves, `Shift+Enter` adds a line, `Escape` cancels, as its footer says (with a character counter when `maxLength` is set). |
| `cellEditorParams` | `CellEditorParams \| ((params) => CellEditorParams \| null \| undefined)` | `{ values?, min?, max?, step?, placeholder?, maxLength?, rows?, ariaLabel?, ...custom }`, static or per row. `values` may hold strings, numbers, booleans or `{ value, label }` options; non-string values are committed as they are. Without `values`, a `select` editor offers the column's own values, at most 500 (the cell's value always among them), with a last disabled option saying how many more were left out (`cellEditorMoreValues` in `localeText`). `maxLength` and `rows` (height in lines, default 6) are for `largeText`. `ariaLabel` names the editor (and the checkbox of a checkbox cell). Other keys reach custom editors as `editorParams`. |
| `valueParser` | `(params) => TValue` | Converts text from the built-in `text`, `largeText`, `number`, `date` and string-valued `select` editors into the stored value. Not called for checkbox toggles, typed `select` options or custom editors. |
| `valueSetter` | `(params) => boolean` | Custom mutation logic when committing an edit. |
| `validator` | `(params) => string \| null \| undefined` | Return an error message string to reject invalid edits and show an inline validation banner. |
| `width` / `minWidth` / `maxWidth` | `number` | Column width bounds in pixels (`minWidth` defaults to `64`, or to `width` when that is smaller; `badgeColumn()` sets `96`). |
| `flex` | `number` | Takes this share of the width the other columns leave, following the grid's width. Ignored with `fitColumns`. |
| `resizable` / `movable` | `boolean` | Enables resizing by dragging the header's edge or with Alt+←/→ on the focused header cell (`true`) and moving the column by dragging its header or with Move Left / Move Right in the column menu (`true`). See the [guide](./guides.md#33-moving-columns). |
| `pinned` | `'left' \| 'right' \| null` | Pins the column to the left or right sticky zone. |
| `hide` | `boolean` | Hides the column (can be toggled back via Column Chooser or `setColumnVisible`). |
| `align` | `'left' \| 'center' \| 'right'` | Horizontal cell alignment. |
| `sortable` | `boolean` | Enables column sorting (`true` by default): a click on the header, or **Sort Ascending**, **Sort Descending** and **Clear Sort** in the column menu. Clear Sort removes only this column from a multi-sort. |
| `dataType` | `'text' \| 'number' \| 'date' \| 'boolean'` | Controls default sort comparator, editor, and filter behavior. Without a `comparator`, sorting reads each value once by this type: numbers are finite numbers and text that is a number as written (`'12'`); dates are `Date`s, timestamps and parseable text, with `YYYY-MM-DD` as local midnight; booleans sort false before true and read `'false'`, `'0'`, `'no'`, `'off'` as false, as `booleanColumn` shows them. `NaN`, `Infinity`, placeholders such as `'N/A'` in a number column and unparseable dates sort with the blanks, at the bottom. Dates: `Date` objects, timestamps and date-times with `Z` or an offset (`2024-03-10T23:30:00Z`) are shown, searched and filtered by their **local** calendar day (`YYYY-MM-DD`); `YYYY-MM-DD` strings and date-times without a zone keep their literal day. Days that do not exist (`2024-02-31`) are not dates. The date editor keeps `Date` values as `Date` objects (local midnight). |
| `comparator` | `(a, b, nodeA, nodeB) => number` | Custom sort comparator. It receives the raw cell values. |
| `sortBlanksLast` | `boolean \| (value) => boolean` | Keeps blanks at the bottom in both sort directions. On by default without a `comparator` (blanks: `null`, `undefined`, `''`, `NaN` and values the `dataType` cannot read); `true` also applies it with a `comparator`; a predicate gets the raw value and decides what is blank; `false` turns it off. |
| `filter` | `boolean \| 'text' \| 'number' \| 'date' \| 'set' \| CustomFilterDef` | Enables header filter popover, also opened by **Filter…** in the column menu (with **Clear Filter** while a filter is active). A set filter lists at most 500 values at a time, with "Refine your search to see N more" below; its search updates the list 150 ms after typing stops, and **(Select All)** ticks or clears only the values that match the search. |
| `filterTime` | `boolean` | Date filters: adds an optional time next to each date in the column's filter and the filter panel. Default `false`. See [Date filters with a time](./guides.md#45-date-filters-with-a-time). |
| `floatingFilter` | `boolean` | Renders an inline filter input/dropdown beneath the column header. The number input accepts `20`, `<20`, `<=20`, `>50`, `>=50`, `!=0` and ranges `10-20`, with numbers read in the grid's `locale` (`1,500` is 1500 in English). Whitespace-only cells count as blank in number filters. Filterable columns without one show their active filter (set in the column menu) as a small summary with a clear button. A set filter's dropdown offers its first 500 values; with more, a last **More…** option opens the column's filter, whose search finds the rest. |
| `filterValues` | `string[] \| ({ values, colDef, api }) => string[]` | Options of the set filter: an array replaces the values found in the data; a function receives them and returns the list (e.g. to add or reorder values). Empty cells are `'(Blank)'`. |
| `searchable` | `boolean` | Includes/excludes the column from Global Search (`true` by default). |
| `getQuickFilterText` | `({ value, data, node, colDef, api }) => string` | The text Global Search matches for this cell; `value` is the cell's value from `field` or `valueGetter`. |
| `suppressCsvExport` | `boolean` | Leaves the column out of CSV and Excel export, even when listed in `columnIds` (`false` by default; `actionsColumn()` sets it). Clipboard copy is unaffected. |
| `excelNumberFormat` | `string` | Excel number format for the column's number and date cells in Excel export, such as `'#,##0.00'`, `'0.0%'` or `'dd-mm-yyyy'`. `currencyColumn()`, `percentColumn()` and `numberColumn({ decimals })` set one. Dates default to `'yyyy-mm-dd'` (`'yyyy-mm-dd hh:mm'` with a time). |
| `refreshInterval` | `number` (ms) | Renders the column's cells on screen again this often (at least 1000), for text that changes with the clock. Paused while the page is hidden. Set by `relativeTimeColumn()`. |
| `wrapText` | `boolean` | Wraps cell text onto multiple lines instead of truncating with ellipsis. Line breaks in the value are kept. |
| `autoHeight` | `boolean` | Auto-measures row height across pinned and center zones to fit wrapped content. |
| `cellClass` / `headerClass` | `string \| string[] \| ((params) => ...)` | Extra CSS class(es) for cells or headers. |
| `cellTone` | `CellTone \| (params) => CellTone \| undefined` | Colors the value: `'danger'`, `'warning'`, `'success'`, `'info'`, `'purple'`, `'neutral'`. See [Colored values](./guides.md#19-colored-values) and `toneColumn()`. |
| `cellToneStyle` | `'text' \| 'dot'` | `'text'` colors the value; `'dot'` puts a shaped marker before it. |
| `rowDrag` | `boolean` | A grip that drags the row to another place (Alt+↑/↓ with the keyboard). |
| `cardHidden` | `boolean` | Leaves the column out of the cards of `cardLayout`. |
| `cardRole` | `'image' \| 'title' \| 'actions'` | The column's place in a card: the picture on the left, the title, or the buttons at the bottom. Set by `imageColumn` and `actionsColumn`. |
| `tooltip` | `boolean \| ({ value, formattedValue, data, node, colDef, api }) => string \| undefined` | Hover text for the cell: `true` shows the formatted value, a function returns the text. A native `title` (mouse only). |
| `suppressFillHandle` | `boolean` | The fill handle leaves this column's cells alone. |
| `colSpan` | `number \| ({ node, data, colDef, api }) => number` | How many columns this cell covers, from here to the right; the covered cells are not shown. Per row with the function form. A span stops at the edge of the column's pinned zone; anything below 2 (or a callback that throws) spans nothing. Export, copy, filters and the search still see every cell; paste, the fill handle and find leave covered cells alone. See the [guide](./guides.md#39-column-spanning). |
| `enableCellChangeFlash` | `boolean` | Per-column override for live cell change flashing. |
| `rowGroup` | `boolean` | Groups the rows by this column's values (see [Row Grouping](#row-grouping)). Rows are grouped by the column's displayed text (the raw number of a `dataType: 'number'` column without a `valueFormatter`, shown in the grid's `locale`); empty values form one `(Blank)` group. |
| `rowGroupIndex` | `number` | Order among the grouped columns (lower is outer). Columns without it follow in definition order. Setting it alone also groups by the column, unless `rowGroup: false`. |
| `pivot` / `pivotIndex` | `boolean` / `number` | In pivot mode, one column per distinct value of this column (per combination, with more pivot columns; `pivotIndex` orders them, outermost first, and pivots by itself). |
| `enablePivot` | `boolean` | Adds **Pivot by &lt;column&gt;** to the column menu (it also turns pivot mode on), and lets the group bar add the column to **Columns**. While pivoted without the group bar, every column menu lists **Pivot by &lt;column&gt;** for each other column with `enablePivot`, **Stop Pivoting by &lt;column&gt;** and **Leave Pivot Mode**. |
| `enableValue` | `boolean` | Lets the group bar (`pivotPanelShow`) add the column to **Values** and change its aggFunc. Default `false`. |
| `allowedAggFuncs` | `BuiltInAggFunc[]` | The aggFuncs the group bar offers for the column. Default: all built-in ones. Doesn't limit `aggFunc` or `setColumnAggFunc`. |
| `defaultAggFunc` | `BuiltInAggFunc` | The aggFunc the group bar gives the column when it adds it to **Values**. Default `'sum'`. |
| `enableRowGroup` | `boolean` | Adds **Group by &lt;column&gt;** (or **Ungroup &lt;column&gt;** while grouped) to the column menu, and lets the group bar add the column to **Rows**. While rows are grouped by such columns and the group bar is not shown, every column menu lists their **Ungroup** items, so hidden grouped columns can be ungrouped too. Default `false`. |
| `aggFunc` | `'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| ((params) => unknown)` | Aggregation used by `pinnedBottomSummary` and by the group rows of tree data and row grouping. Built-in functions use the numeric cells only: finite numbers and text that is a number (`'12'`, `' 3.5 '`), whatever the `dataType`; blank text, `NaN`, dates and other values are skipped, not counted as 0. `count` counts cells that are not `null`, `undefined` or `''`. The selected-cells summary and column insights follow the same rule. Without a `valueFormatter`/`summaryFormatter`, `avg` is shown with at most two decimals; `numberColumn()`, `percentColumn()` and `currencyColumn()` show it with their own decimals (`numberColumn({ decimals: 4 })`: `0.0012`). |
| `summaryFormatter` | `({ value, colDef, api }) => string` | Formats the aggregated value in the pinned summary row. |

---

## `GridApi<TData>`

Returned by `createGrid(...)` and passed on `(gridReady)` (Angular) / `onGridReady` (React) / `@grid-ready` (Vue).

### Data & live transactions
- `setRowData(rows)`: Replaces all client-side rows. With `getRowId`, only the cells whose value changed are updated (see [Live data updates](./guides.md#2-live-data-updates)).
- `applyTransaction({ add?, addIndex?, update?, remove? })`: Adds, updates and removes rows, patching the changed cells in place with change flashes; returns `{ add, update, remove }` affected `RowNode`s. Only the rows it names are read (for change flashes and find matches). Filtering, sorting and grouping still run over all rows. Without `getRowId`, rows are matched by object.
- `applyTransactionAsync(tx, callback?)` / `flushAsyncTransactions()`: Queues transactions and applies them together after `asyncTransactionWaitMillis` (default 50 ms), merged per row id with `getRowId`. The queue is held while the page is hidden. See [Live data updates](./guides.md#2-live-data-updates).
- `setColumnDefs(columnDefs)` / `updateOptions(partial)`: Updates the columns or options. Column changes the user (or the API) made, such as width, order, pinning and visibility, are kept for columns that still exist; `resetState()` clears them. Every option can be changed this way, except `initialState`, `initialSortModel` and `initialFilterModel`, which only apply when the grid is created. An option passed as `undefined` goes back to its default (for example `rowSelection`, `pagination`, `paginationPageSize`, `masterDetail`, `pinnedTopRowData`, `theme`, `density`, `loading`, `rowModelType`, `serverSideDatasource` and `quickFilterText`), so a prop that a framework adapter drops turns the feature off. `rowData`, `columnDefs` and `layout` passed as `undefined` are ignored.
- `getRowNode(id)` / `getDisplayedRows()` / `getFilteredRowCount()` / `getTotalRowCount()`. A group row (`node.isGroupRow`) carries `aggData` (the aggregate of each `aggFunc` column, by column id) and `groupData` (the grouped columns' values and its key in the group column, by column id).
- `getFilteredRows()` / `getAllRows()`: The row nodes that match the filters and the search, over all pages, and all row nodes the grid holds. `getDisplayedRows()` is the current page, with group rows. In the server-side row model the grid holds only the rows it loaded, so both return those, while `getFilteredRowCount()` is the total the server reported.
- `hasMoreRows()`: Whether the server has matching rows the grid has not loaded: rows on other pages of a paged server-side datasource, a next block of an offset datasource without pagination, or a next page of a cursor datasource, whose total the grid does not know. Always `false` in the client-side row model.

### Search, filters & sorting
- `setQuickFilter(text)` / `getQuickFilter()`
- `onFilterChanged()`: filters the rows again after your external filter changed; fires `filterChanged`. `doesRowPassExternalFilter(node)` tells whether a row passes it (`true` when none is present).
- `setFilterModel(model)` / `getFilterModel()` / `setColumnFilter(colId, model)` / `clearAllFilters()`: text, number and date filters take an optional second condition: `{ filterType: 'number', operator: 'lessThan', value: 5, join: 'or', condition2: { operator: 'greaterThan', value: 20 } }` (`join` is `'and'` by default; an incomplete second condition is dropped). See the [guide](./guides.md#37-filters-with-two-conditions). `setFilterModel` with the filters the grid already has (by content, in any key order) does nothing: no reload, no page reset, no `filterChanged` or `stateChanged`. `getFilterModel()` returns a copy, and the grid copies the model you pass, so changing either object in place later does not change the grid.
- `setSortModel(model)` / `getSortModel()` / `toggleColumnSort(colId, multiSort?)`: `setSortModel` with the sort the grid already has does nothing (no reload, no `sortChanged` or `stateChanged`). `getSortModel()` returns a copy.
- `findNext()` / `findPrevious()` / `findGoTo(matchNumber)`: makes a match of `findSearchValue` active (wrapping at the ends; `matchNumber` counts from 1) and scrolls to it, moving to its page and expanding the collapsed groups it is in. Matches inside collapsed groups count; when the active match is hidden in one, `findNext()` / `findPrevious()` first show that match. `findClearActive()` leaves no match active. `findGetTotalMatches()` and `findGetActiveMatch()` → `{ node, colId, numInMatch, matchNumber }` or `undefined`.

### Columns, selection & pagination
- `getColumns()` / `setColumnWidth(colId, width, finished?)` / `setColumnPinned(colId, pinned)` / `moveColumn(colId, toIndex, targetPinned?)` / `setColumnVisible(colId, visible)`
- `sizeColumnsToFit()` / `autoSizeColumn(colId)` / `autoSizeAllColumns()`
- `selectRow(rowId, selected?)` / `selectAll(scope?)` / `deselectAll()` / `setSelectedRows(rowIds)` / `getSelectedNodes()` / `getSelectedRows()`: `setSelectedRows` replaces the selection in one step and fires `selectionChanged` once (the first row only in single selection mode). In the server-side row model, selection is kept across page, sort and filter changes, and these return selected rows from other pages too (as last loaded). `selectionChanged` also fires when selected rows disappear from client-side data. With client-side rows, `getSelectedNodes()`, `getSelectedRows()` and the `selectionChanged` payload list the selected rows in the order of the row data, not as sorted on screen, and include selected rows that a filter or the search hides; with server-side rows they come in the order they were selected.
- `goToPage(index)` / `goToNextPage()` / `goToPreviousPage()` / `goToFirstPage()` / `goToLastPage()` / `setPageSize(size)` / `getPaginationState()`

### Inline editing & undo/redo
- `startEditingCell({ rowId, colId })` / `stopEditing(cancel?)`
- `undoCellEditing()` / `redoCellEditing()` / `canUndo()` / `canRedo()` (a paste is one step). Undo and redo skip a cell whose value changed since the step (for example by `applyTransaction`), so they never overwrite a newer value; they return `false` when no cell changed. Arrays and plain objects compare by content. New `rowData` or `setRowData()` keeps the steps whose rows are still there with the same ID and value, so apps that send copied rows after each change (immutable or controlled data) can still undo; steps for rows that left or got a newer value are dropped. Without `getRowId`, a different dataset gets the old position IDs, so a cell that happens to hold the same value can still be undone: provide `getRowId` when you swap in unrelated data. Switching from server-side back to client-side rows, and each server-side load of fresh rows (a refresh, or a sort, filter or page change), clear the history; loading more rows from a cursor datasource keeps it.
- `getCellRange()` → `{ startRowIndex, endRowIndex, colIds } | null` / `setCellRange({ startRowIndex, endRowIndex, startColId, endColId } | null)` (with `cellSelection`)
- `getLayout()` / `setLayout('table' | 'list' | 'gallery')`
- `getCellRangeSummary()` → `{ count, numberCount, sum?, avg?, min?, max?, formatted } | null`: totals of the selected cells. Numbers are counted as for the built-in `aggFunc`s (numeric text such as `'12'` too, blank text never)
- `getColumnInsights(colId)` → `{ rowCount, emptyCount, distinctCount, min?, max?, avg?, filtered } | null`: what a column holds

### State persistence, CSV and Excel export
- `getState()` / `applyState(partialState)` / `resetState()`: `GridState`: `{ columns, layout?, rowGroupColumns, pivot: { mode, columns }, sortModel, filterModel, quickFilterText, pagination? }`. `layout` is there when the user can switch it (`layoutToggle`). A column's entry has `aggFunc` when the user changed it (a built-in name, or `null` for none). `applyState` takes a `PartialGridState`: any part of the state, and of `pagination` the page or the page size alone. It leaves grouping unchanged when `rowGroupColumns` is missing. `initialState` and `applyState` drop invalid fields and entries (with one console warning) instead of throwing, and with client-side rows apply the page after the restored filters and sort (see the [state persistence guide](./guides.md#7-state-persistence-column-chooser--csv-export)).
- `getDataAsCsv(params?)` / `exportDataAsCsv(params?)`: columns in on-screen order. With row grouping, exports the filtered data rows in group order (collapsed groups included, no group rows) with the grouped columns, even while `groupHideGroupedColumns` hides them. With tree data, exports the displayed rows (group rows included, collapsed branches left out). `CsvExportParams`: `{ fileName?, onlySelected?, includeHiddenColumns?, columnSeparator?, columnIds?, skipHeader?, sanitizeFormulas? }`. `sanitizeFormulas` (default `true`) prefixes text cells starting with `=`, `+`, `-`, `@`, tab or carriage return with `'` so spreadsheet apps do not run them as formulas. Left unchanged: numbers such as `-5`, and signed text that a `valueFormatter` produced from a numeric raw value (`-$1,250`, `-5%`, `+3.2%` from `currencyColumn` / `percentColumn`), unless the text after the sign contains formula syntax (`=`, `+`, `-`, `(`, `\|`, `!`, `@`, `"`). This trusts your `valueFormatter`: if it copies untrusted text into a numeric column's output, that text is exported without the prefix only when it starts with `+`/`-` and contains none of those characters; text starting with `=` or `@` is always prefixed. Numeric raw values are finite numbers or strings that parse as one. Columns with `suppressCsvExport: true` (such as `actionsColumn()`) are omitted.
- `getDataAsExcel(params?)` → `Blob` / `exportDataAsExcel(params?)` → `Promise<void>`: the same rows and columns as CSV export, as an .xlsx workbook with numbers, dates and booleans as real Excel values. `getDataAsExcel` is synchronous and stores the file uncompressed; `exportDataAsExcel` compresses it (with `CompressionStream`) and downloads it a moment later; its promise rejects, after a `console.error`, when the file can't be built. Rows past Excel's 1,048,576-row limit (header rows included) are left out with a `console.warn`; more than Excel's 16,384 columns is an error (`getDataAsExcel` throws, `exportDataAsExcel` rejects). `ExcelExportParams`: `{ fileName?, sheetName?, onlySelected?, includeHiddenColumns?, columnIds?, skipHeader?, columnGroups?, freezeHeader?, autoFilter? }`. See the [guide](./guides.md#34-excel-export).

### Scrolling
- `ensureRowVisible(rowId, align?)` / `ensureIndexVisible(index, align?)`: Scrolls a displayed row into view (the index counts the filtered and sorted rows over all pages), first moving to its page. `align`: `'auto'` (default, as little scrolling as needed), `'start'`, `'center'` or `'end'`. Returns `false` when the row is not displayed. Works in page-scroll mode too.
- `getScrollPosition()` → `{ top, left }` / `setScrollPosition({ top?, left? })`: How far the body is scrolled, in px; in page-scroll mode `top` is how far the page has scrolled past the top of the rows.

### Tree data & row grouping
- `setTreeNodeExpanded(rowId, expanded)` / `toggleTreeNodeExpanded(rowId)` / `expandAllTreeNodes()` / `collapseAllTreeNodes()` / `getExpandedTreeNodeIds()`: also expand and collapse the group rows of row grouping.
- `setRowGroupColumns(colIds)` / `getRowGroupColumns()`: Groups the rows by these columns, outermost first (`[]` removes grouping; unknown ids are ignored), and fires `stateChanged`. The API grouping (also set by the column menu and `applyState`) overrides the `rowGroup` / `rowGroupIndex` of the column definitions until definitions with a different grouping are passed or `resetState()` is called, so re-passing equal `columnDefs` (as framework adapters do) keeps it.
- `setPivotMode(on)` / `isPivotMode()`: pivot mode on or off, as `pivotMode`.
- `setPivotColumns(colIds)` / `getPivotColumns()`: Pivots by these columns, outermost first (`[]` for none; unknown ids are ignored). Overrides `pivot` / `pivotIndex` of the definitions until they change their pivot columns or `resetState()` is called.
- `setColumnAggFunc(colId, aggFunc)` / `getValueColumns()`: Makes a column a value column with this aggFunc (`null` stops it aggregating), and fires `stateChanged`; `getValueColumns()` returns the ids of the columns with an aggFunc. The change applies wherever the aggFunc does: the pivot table, group rows and `pinnedBottomSummary`. It overrides the definition's `aggFunc` until definitions with a different `aggFunc` for the column are passed or `resetState()` is called, and is saved in the column state (`aggFunc`) when it is a built-in name or `null`.
- `getPivotResultColumns()`: the columns pivot mode generated, in display order (`[]` outside pivot mode). Each has `pivotRole` (`'group'`, `'result'` or `'total'`), and result columns `pivotKeys` and `pivotValueColId`.

### Master–detail, pinned summary & server-side
- `setRowExpanded(rowId, expanded)` / `toggleRowExpanded(rowId)` / `expandAllRows()` / `collapseAllRows()` / `getExpandedRowIds()`
- `setPinnedTopRowData(rows)` / `setPinnedBottomRowData(rows)`
- `setServerSideDatasource(datasource)` / `refreshServerSide()`: Swapping or removing (`null`) the datasource aborts the requests in flight (their `signal`) and ignores their responses, as does changing `rowModelType` or destroying the grid. The current page size stays.

### Theme, events & lifecycle
- `setTheme(theme)` / `getTheme()` / `setDensity(density)` / `setLoading(loading)`
- `getRootElement()`: The grid's own root element (`.st-grid`), for reading its theme variables or placing something next to it.
- `getLocaleText()`: The `localeText` option as passed.
- `getLocale()`: The `locale` option (`undefined`: the runtime locale), as number columns use it. Custom formatters can pass it to `Intl.NumberFormat`.
- `registerPlugin(plugin)`: Adds a plugin to a running grid and returns a function that removes it. See [Plugins](#plugins-1).
- `refreshCells({ columns?, rowIds? }?)`: Renders the cells on screen again, in place, from the current row data (for values that change without new data, such as a relative time). Cell components with an `update` and an open editor are kept. Does not filter or sort again, but the next global search reads the rows afresh. See [Values that change without new data](./guides.md#values-that-change-without-new-data).
- `on(event, listener)`: Subscribes to any event in `GridEventMap` and returns an `unsubscribe` function. `gridReady` fires once, inside `createGrid`; a `gridReady` listener added after that is called once on the next microtask (unless you unsubscribe or destroy the grid first).
- `destroy()`: Cleans up DOM nodes, observers, and framework mounts, and lets go of the row data. After `destroy()` the API methods that change something do nothing: they don't call `on*` callbacks or listeners, they return their empty value (`applyTransaction` gives empty `add`/`update`/`remove` lists, `ensureRowVisible` and `undoCellEditing` give `false`, `exportDataAsExcel` gives a resolved promise, `on` and `registerPlugin` give a function that does nothing), and the first such call logs one console warning. Read methods (`get…`, `is…`, `has…`, `can…`) still answer, with no rows. A second `destroy()` does nothing.

---

## Events

Available as `on<EventName>` callbacks in `GridOptions` / React props, camelCase outputs on Angular `<stramien-grid>` (e.g. `(cellValueChanged)`), kebab-case events on Vue `<StramienGrid>` (e.g. `@cell-value-changed`), and via `api.on('<eventName>', fn)`:

| Event | Payload |
| --- | --- |
| `gridReady` | `{ api }` |
| `modelUpdated` | `{ api }`. The rows the grid shows changed: new data, a transaction, an edit, a filter, a sort, grouping, or a page of server-side rows that arrived. For code that draws something from the rows. |
| `themeChanged` | `{ api, theme }`. After `setTheme()` or a new `theme` option. |
| `localeTextChanged` | `{ api, localeText }`. After `localeText` changed. |
| `rowClicked` | `{ api, node, data, rowIndex, event }` |
| `cellClicked` | `{ api, node, data, colDef, value, rowIndex, event }` |
| `cellContextMenu` | `{ api, node, data, colDef, value, rowIndex, event }`. A right-click (or the context menu key, or Shift+F10) on a body cell, with or without `contextMenu`; not in editors, links, form controls or detail panels. |
| `cellValueChanged` | `{ api, node, data, colDef, colId, oldValue, newValue, source: 'edit' \| 'undo' \| 'redo' \| 'paste' \| 'fill' }` |
| `cellSelectionChanged` | `{ api, range: { startRowIndex, endRowIndex, colIds } \| null }`. The selected cell block changed (`cellSelection`). |
| `selectionChanged` | `{ api, selectedNodes, selectedRows }` |
| `sortChanged` | `{ api, sortModel, source }`. `source` (`GridEventSource`) says who changed the sort: `'ui'` (a header click or the card layout's sort control), `'api'` (`setSortModel`, `toggleColumnSort`) or `'state'` (`applyState`, which fires it only when the sort changed). |
| `filterChanged` | `{ api, filterModel, quickFilterText, source }`. `source` is `'ui'` (a column or floating filter, the filter panel, the search box, Clear Filters), `'api'` (`setFilterModel`, `setColumnFilter`, `setQuickFilter`, `clearAllFilters`, `onFilterChanged`) or `'state'` (`applyState`, only when the filters or search text changed). |
| `columnResized` | `{ api, colId, width, finished, source }`. `source` is `'ui'` for the resize handle and auto-size from the header, `'api'` for `setColumnWidth` and `autoSizeColumn`. |
| `columnMoved` | `{ api, colId, toIndex, pinned, source }`. `source` is `'ui'` for a header drag or the column menu, `'api'` for `moveColumn`. |
| `columnPinned` | `{ api, colId, pinned, source }`. `source` is `'ui'` for the column menu, `'api'` for `setColumnPinned`. |
| `columnVisibilityChanged` | `{ api, colId, visible, source }`. `source` is `'ui'` for the column menu and its column list, `'api'` for `setColumnVisible`. |
| `paginationChanged` | `{ api, currentPage, pageSize, totalRows, totalPages }` |
| `stateChanged` | `{ api, state }` |
| `rowDetailToggled` | `{ api, node, data, expanded }` |
| `treeNodeToggled` | `{ api, node, data, expanded }`. One tree node was expanded or collapsed. |
| `rowDragEnd` | `{ api, node, data, fromIndex, toIndex }`. A row was dragged (or moved with Alt+↑/↓) to another displayed position. |
| `rowsNearEnd` | `{ api, lastVisibleRowIndex, rowCount }`. The user scrolled near the last row, or the rows don't fill the grid (see `onRowsNearEnd`). `lastVisibleRowIndex` is `-1` with no rows. |
| `treeExpansionChanged` | `{ api, source: 'node' \| 'expandAll' \| 'collapseAll', node?, expanded, expandedIds }`. After any change to the expanded tree nodes: one node, `expandAllTreeNodes()` / `collapseAllTreeNodes()`, or the built-in expand/collapse-all controls. `expandedIds` is `getExpandedTreeNodeIds()` after the change, ready to persist. |
| `pivotChanged` | `{ api, pivotMode, pivotColumns }`. After pivot mode or the pivot columns changed through the API, a column menu or `applyState`. |
| `findChanged` | `{ api, findSearchValue, activeMatch, totalMatches }`. After the find text, the active match or the number of matches changed (also when sorting, filtering or new data change the matches). |

While `createGrid` builds the grid, `gridReady` fires first. The events raised while building (such as the first `modelUpdated`, and `findChanged` for `findSearchValue`) fire right after it, still inside `createGrid`, so listeners you add in `onGridReady` hear them too. State you read in `onGridReady` (`findGetTotalMatches()`, `getState()`) is already complete.

The `on<EventName>` option runs first, then the `api.on` listeners in the order they were added. An error thrown by one of them is logged with `console.error` and doesn't reach the code that caused the event. The other listeners still run, and the grid finishes its own work: an edit can still be undone, and server-side rows that loaded are not shown as a load error.

---

## Plugins

A plugin adds to a grid from outside the core package: items in the context menu, buttons in the toolbar, a panel docked below or beside the rows. `@stramien/charts` is built this way. Pass plugins in `plugins`, or add one to a running grid with `api.registerPlugin(plugin)`.

```ts
import type { GridPlugin } from '@stramien/core';

const rowCounter: GridPlugin = {
  id: 'row-counter',
  setup({ api, rootEl, refreshToolbar }) {
    const footer = document.createElement('div');
    rootEl.appendChild(footer);
    const show = () => {
      footer.textContent = `${api.getFilteredRowCount()} rows`;
    };
    const off = api.on('modelUpdated', show);
    show();
    return {
      getToolbarItems: () => [{ id: 'row-counter-reset', label: 'Reset filters', onClick: () => api.clearAllFilters() }],
      getContextMenuItems: ({ data }) => [{ label: 'Log row', action: () => console.log(data) }],
      destroy() {
        off();
        footer.remove();
      },
    };
  },
};
```

`setup(host)` runs once per grid and gets:

| Member | Description |
| --- | --- |
| `api` | The grid's `GridApi`. |
| `rootEl` | The grid's root element. A panel appended here sits below the rows. |
| `mainEl` | The row that holds the table and its side panels. A panel appended here sits beside the rows. |
| `refreshToolbar()` | Renders the toolbar again, after what `getToolbarItems()` returns has changed. |

It returns an object with any of these:

| Member | Description |
| --- | --- |
| `getContextMenuItems(params)` | Items for the context menu of a cell. They come after the grid's own items, or after those of `getContextMenuItems` in the options, below a separator. A plugin with items turns the menu on for a grid that has `contextMenu` unset. `contextMenu: false` keeps the menu off, and a `getContextMenuItems` option that returns no items for a cell keeps the browser's menu there. |
| `getToolbarItems()` | Buttons for the toolbar: `{ id, label, active?, disabled?, onClick }`. `active` makes it a toggle button. |
| `update(plugin)` | Called with the new plugin object when one with the same `id` is passed again, which a framework does on every render. |
| `destroy()` | Called when the plugin is removed or the grid is destroyed. |

A grid runs one instance per `id`. A `setup` that throws is logged and that plugin is left out; the grid and the other plugins keep working.

---

## Value & filter helpers

These functions, exported from `@stramien/core`, read cells and test filters the way the grid does. A plugin uses them to work on what the user sees: `@stramien/charts` builds its charts with them. They take the `RowNode`s and `ResolvedColDef`s a plugin gets from `api`, such as `api.getDisplayedRows()` and `api.getColumns()`.

| Export | Description |
| --- | --- |
| `getRawCellValue(node, colDef, api)` | The cell's value: the column's `valueGetter` result, or its (dotted) field. For a group row, the column's aggregate or the group key. |
| `getFormattedCellValue(node, colDef, rawValue, api, options?)` | The text the cell shows: the column's `valueFormatter` result, or the grid's own format (locale-aware numbers in `dataType: 'number'` columns). `{ implicitFormat: false }` gives `String(value)` instead of the grid's own format. `{ key: true }` gives the set filter and row group key text, which is the same as `{ implicitFormat: false }` except that `booleanColumn()` gives `Yes` / `No` (or its own labels) in every language. |
| `resolveColumnFilterType(colDef)` | The column's filter type (`'text'`, `'number'`, `'date'` or `'set'`), or `null` for a column without a filter. |
| `matchesColumnFilter(node, colDef, model, api)` | Whether a row passes one column's filter model. |
| `filterRowNodes(nodes, columns, filterModel, quickFilterText, api, searchSyntax?)` | The rows that pass a filter model and search text, as the grid filters them. |
| `setFilterKey(value, formatted)` | The key a value has in a set filter: its formatted text, or `BLANK_SET_KEY` for an empty cell. |
| `BLANK_SET_KEY` | The set filter key of empty cells (`'(Blank)'`). |

---

## Internal entry (`@stramien/core/internal`)

`@stramien/core/internal` holds the engine's own classes and helpers: `ColumnController`, `RowModel`, `SelectionController`, `EventBus`, `UndoRedoStack`, `StramienGridCore`, `sortRowNodes`, `normalizeSelectionConfig`, `buildQuickFilterHaystack`, `parseQuickFilterTokens`, `DETAIL_COL_ID` and `SELECTION_COL_ID`. It is **not** public API: any of it can change or go away in any release, without a changelog note. Use `createGrid` and the `GridApi` it returns instead.
