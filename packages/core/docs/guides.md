# Feature guides

How to use each feature, with examples. The options and the API are the same in vanilla TypeScript, Angular, React and Vue.

---

## 1. Inline cell editing, validation & undo/redo

Enable editing per column with `editable: true` (or a predicate `(params) => boolean`). Editors infer sensible defaults from `dataType`, or can be configured explicitly via `cellEditor` and `cellEditorParams`.

```ts
const columnDefs: ColumnDefItem<Employee>[] = [
  {
    field: 'name',
    editable: true,
    validator: ({ value }) => (!String(value ?? '').trim() ? 'Name is required' : null),
  },
  {
    field: 'department',
    editable: true,
    cellEditor: 'select',
    cellEditorParams: { values: ['Engineering', 'Design', 'Product', 'Sales'] },
  },
  {
    field: 'salary',
    dataType: 'number',
    editable: true,
    cellEditor: 'number',
    cellEditorParams: { min: 40000, max: 300000, step: 1000 },
    validator: ({ value }) => {
      const n = Number(value);
      return Number.isNaN(n) || n < 40000 || n > 300000
        ? 'Salary must be between $40,000 and $300,000'
        : null;
    },
  },
  { field: 'hiredAt', dataType: 'date', editable: true, cellEditor: 'date' },
];
```

- Double-click a cell (or press `Enter` / `F2`) to edit.
- Press `Tab` / `Shift+Tab` to commit and jump to the next/previous editable cell.
- Return a non-empty string from `validator` to block invalid commits and display an inline error banner.
- `cellEditor: 'largeText'` is for notes and descriptions: it opens a text box over the cell, at least 320px wide (narrower only in a grid narrower than that). `Enter` saves, `Shift+Enter` starts a new line, and `Escape` cancels; a footer under the text box says so (`largeTextEditorHint` in `localeText`). `cellEditorParams: { maxLength: 500, rows: 8 }` caps the length and sets the height, and with `maxLength` the footer counts characters (`largeTextEditorCounter`, `{count} / {max}`). The box stays inside the grid: near the grid's right edge it lines up with the cell's right edge, and near the bottom it opens upward. Add `wrapText: true` and `autoHeight: true` to show every line in the cell.
- Cells whose editor is `'checkbox'` (including editable `dataType: 'boolean'` columns) toggle in place: click the checkbox, or press `Space`, `Enter` or `F2` on the cell.
- Undo/Redo is enabled by default (`Cmd/Ctrl+Z` and `Cmd/Ctrl+Shift+Z` / `Ctrl+Y`). Listen to `cellValueChanged` (or `onCellValueChanged`) to persist edits to your backend; `event.source` distinguishes `'edit'`, `'undo'`, and `'redo'`. Undo and redo leave a cell alone when its value changed since the edit (a transaction or live update wrote a newer one). New `rowData` or `setRowData()` keeps the history of rows that come back with the same ID and value, so copying rows into state in `onCellValueChanged` (React, Vue, Angular) does not break `Ctrl+Z`. A server-side load of fresh rows clears the history.
### Per-row editors

`cellEditor` and `cellEditorParams` also take a function of the row, so one column can mix editors. Group rows of tree data are never editable.

```ts
{
  field: 'desired',
  editable: true,
  cellEditor: ({ data }) =>
    data.valueType === 'boolean' ? 'checkbox'
      : data.valueType === 'number' ? 'number'
      : data.valueType === 'string[]' ? 'tags' // a custom editor, see below
      : 'text',
  cellEditorParams: ({ data }) => ({
    ariaLabel: `Desired value of ${data.path.join('.')}`,
    ...data.constraints, // e.g. { min: 4, max: 16 } or { values: [...] }
  }),
}
```

Edited values keep their type: number editors commit numbers, checkboxes booleans, and `select` options given as numbers, booleans or `{ value, label }` commit those values. `onCellValueChanged`, `validator`, `valueSetter` and undo/redo apply to every editor.

An emptied number editor commits `null`. Text the browser cannot read as a number (`-`, `1e`, or `12,5` in browsers that expect a decimal point) is not saved: the editor stays open and says so (`editorInvalidNumber` in `localeText`). A `select` editor commits as soon as an option is picked with the mouse or by touch. From the keyboard, arrow keys and typing only move through the options; `Enter`, `Tab` or leaving the cell commits.

### Custom cell editors

Register an editor by name in the `cellEditors` option (or give it directly as `cellEditor: { component: MyEditor }`). It receives `CellEditorComponentParams`: `value`, `data`, `node`, `colDef`, `api`, `editorParams` (the resolved `cellEditorParams`), `editorName`, `eGridCell`, plus:

- `setValue(value)`: the value to commit, kept as is (no `valueParser`);
- `stopEditing(cancel?)`: commits (returns `false` if the validator rejected the value) or cancels. Called while the editor is still being built, it ends the edit right after the editor has mounted.

The grid keeps the keyboard: `Enter` commits, `Escape` cancels, `Tab` commits and moves to the next editable cell, and focus leaving the cell commits. An editor that needs one of those keys itself (e.g. `Enter` to add a tag) calls `event.stopPropagation()` on it. The first focusable element of the editor gets focus when it opens.

Angular, as a template or a component:

```html
<stramien-grid [rowData]="settings()" [columnDefs]="columnDefs">
  <ng-template stEditor="tags" let-p>
    <app-tags-input [value]="p.value" (valueChange)="p.setValue($event)" />
  </ng-template>
</stramien-grid>
```

The template context (`let-p`: `value`, `setValue`, `stopEditing`, `data`, `editorParams`, …) is loosely typed, because one template can serve rows of any type. For a fully typed editor, use a component:

```ts
// [cellEditors]="{ tags: TagsEditorComponent }", with a `params` input or field
export class TagsEditorComponent implements StCellEditorComponent<Setting, string[]> {
  params?: CellEditorComponentParams<Setting, string[]>;
}
```

React (props are the params):

```tsx
function TagsEditor({ value, setValue }: CellEditorComponentParams<Setting, string[]>) {
  return <TagsInput autoFocus value={value} onChange={setValue} />;
}
<StramienGrid cellEditors={{ tags: TagsEditor }} /* ... */ />
```

Vue: a component in `cellEditors` (declare the params you use as props), or an `#editor-tags` scoped slot.

Vanilla TypeScript: a function that returns an element, or `{ element, getValue?, focus?, destroy? }`:

```ts
const tags: VanillaCellEditorFn<Setting, string[]> = (params) => {
  const input = document.createElement('input');
  input.value = params.value.join(', ');
  input.addEventListener('input', () =>
    params.setValue(input.value.split(',').map((s) => s.trim()).filter(Boolean)),
  );
  return input;
};
createGrid(el, { cellEditors: { tags }, /* ... */ });
```

Framework adapters implement this with the optional `canMountEditor` / `mountEditor` methods of `ComponentMountAdapter`.

---

## 2. Live data updates

There are two ways to update data that is on screen. Both work best with a stable `getRowId`:

```ts
// Grid config
{
  getRowId: ({ data }) => String(data.id),
  enableCellChangeFlash: true,
}
```

**Replace all the data.** Pass the complete new data set with `api.setRowData(rows)`, `api.updateOptions({ rowData: rows })` or the `rowData` prop of the React, Vue or Angular component. New objects are fine (for example a fresh API response). The grid compares every cell with the previous data by row id and updates only the cells whose value changed:

```ts
const rows = await fetch('/api/employees').then((r) => r.json());
api.setRowData(rows);
```

**Send only what changed.** When you already know the changes, for example from a WebSocket feed, `api.applyTransaction(...)` skips the search for them. It reads only the rows it names: their cells for change flashes, and their cells again for the matches of an open find bar. Filtering, sorting and grouping still run over all rows. Cells in other rows are not compared, so a `valueGetter` that reads other rows (a share of a total, say) is not refreshed by it: call `api.refreshCells()` for those, or pass new data with `setRowData`.

```ts
api.applyTransaction({
  update: [{ ...existingRow, salary: existingRow.salary + 1500 }],
  add: [newEmployee],
  remove: [departedEmployee],
});
```

Either way, Stramien patches the changed cells in place without stealing focus from active inputs, filters or editors, keeps the scroll position, flashes updated values directionally (green up / red down for numbers) and recomputes `pinnedBottomSummary` and group aggregates.

When an update changes more than 20,000 cells, the grid stops listing them and renders every visible cell again instead, still in place and without flashes. Flashing that many cells tells the user nothing, and listing the changes of a large data set costs more than redrawing the rows on screen.

Without `getRowId`, a row is matched by its object, or by its position when it is a new object. Replacing the data with new objects in another order then looks like every row changed.

A cell counts as changed when its raw value (from `field` or `valueGetter`) is a different value by `Object.is`, except that two `Date` objects holding the same time are the same value. Other objects and arrays are compared by identity: a `valueGetter` that builds a new array or object on every call makes its cells change, and flash, on every update. Return a primitive (or a `Date`) instead, and leave the display to a `valueFormatter` or cell renderer. Sorting and filtering use the same value.

**Batch frequent updates.** A feed that sends a message per row change would render the grid, and move rows in a sorted grid, for every message. `api.applyTransactionAsync(tx)` queues transactions and applies them together once per `asyncTransactionWaitMillis` (default 50 ms):

```ts
// Grid config
{ getRowId: ({ data }) => String(data.id), asyncTransactionWaitMillis: 3000 }

socket.onmessage = (msg) => api.applyTransactionAsync({ update: [JSON.parse(msg.data)] });
```

With `getRowId`, the queued changes of one row merge into one: the last update wins, a row added and removed again within the wait never shows, and a row removed or updated and then added again is replaced when the grid has it and added when it does not (as applying the transactions one by one would). While the page is hidden the queue is held and applied in one go when it shows again, so a background tab does no rendering. `api.flushAsyncTransactions()` applies the queue now. New `rowData` or `setRowData` drops the queue, as it replaces the data. An optional callback gets the result of the batch its transaction was applied in.

When any field of a row changes (or the row is replaced by a new object), cells that can depend on other fields are rendered again too, even if their own value did not change: columns without a `field`, and columns with a `valueGetter`, `valueFormatter`, `cellRenderer`, or a function `cellClass` / `editable`. An open detail panel of that row is rendered again as well. React and Angular cell components and detail panels receive the new params in place and keep their local state; adapters can support this through the optional `update(params)` method of the handle their `mount` returns.

Sorting and filtering (client-side) keep the rendered rows that stay on screen: their DOM nodes, mounted cell components and open detail panels are moved to their new place instead of being created again, so component state survives a sort click. Only rows that come into view are rendered, and only rows that leave are unmounted. A column change (showing, hiding, moving or pinning a column) still renders the rows from scratch. Pinned rows and the `pinnedBottomSummary` row keep their cells too and only update the texts that changed.

### Values that change without new data

Some cells change while their data does not, such as a "5 minutes ago" label. For relative times, use the `relativeTimeColumn()` preset:

```ts
import { relativeTimeColumn } from '@stramien/core';

{ field: 'lastSeen', headerName: 'Laatst gezien', ...relativeTimeColumn({ locale: 'nl' }) }
```

The cell shows "5 minuten geleden", and the exact date and time on hover. The text comes from the browser's `Intl.RelativeTimeFormat`, so every locale works without translations. The value stays the time itself (milliseconds since the epoch, a `Date` or a date string), so sorting and the date filter use the real time, and CSV export, copy and search use the exact date and time. Options: `locale`, `style` (`'long'`, `'short'` "5 min. ago", `'narrow'`), `numeric` (`'auto'` says "now" and "yesterday", `'always'` uses numbers), `refreshInterval` and `dateTimeFormat`.

The grid renders the column's cells on screen again every 30 seconds, pauses while the page is hidden, and catches up when it shows again. Times less than 45 seconds away show as "now", so the text is never more than one interval behind. Any column can do the same with `refreshInterval` (in ms, at least 1000), for example a countdown with its own `valueFormatter`.

For other values that change outside the grid, such as data you changed in place, `api.refreshCells()` renders the cells on screen again from the current row data, in place, keeping cell components and an open editor. Pass `columns` and/or `rowIds` to limit it:

```ts
api.refreshCells({ columns: ['status'], rowIds: ['42'] });
```

Neither `refreshInterval` nor `refreshCells` filters or sorts again. When the values that rows are sorted or filtered by change, pass new data (`setRowData`, `rowData`) or use `applyTransaction`.

---

## 3. Server-side / async data source

Switch to `rowModelType: 'serverSide'` and supply a `serverSideDatasource` to delegate sorting, filtering, global search, and pagination to your API:

```ts
const serverDatasource: ServerSideDatasource<Employee> = {
  async getRows({ startRow, endRow, sortModel, filterModel, quickFilterText, signal }) {
    const res = await fetch('/api/employees/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startRow, endRow, sortModel, filterModel, quickFilterText }),
      signal, // aborted when a newer request starts, the datasource or rowModelType changes, or the grid is destroyed
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return {
      rows: data.items,
      totalRows: data.total,
      distinctValues: data.facets, // optional: populates 'set' floating filters
    };
  },
};
```

- Stale in-flight requests are automatically aborted via `AbortSignal`.
- While loading, a non-disruptive top progress bar is shown without hiding headers or filters.
- On error, a retryable error overlay is rendered inside the grid body; call `api.refreshServerSide()` to trigger a manual refresh.

**With `pagination: true`** the grid asks for one page at a time (`startRow = page × paginationPageSize`) and the pager moves between them.

**Without pagination** the grid loads rows as the user scrolls. It asks for blocks of `max(50, paginationPageSize)` rows: first `startRow: 0`, then, when the user scrolls within `rowsNearEndThreshold` rows (default 10) of the last loaded row, the block that starts where the previous one ended (`startRow: 50, endRow: 100`, and so on). New rows are added below the loaded ones. A block that leaves the end in view loads the next one straight away. Loading stops when `totalRows` rows are loaded, or when a block has fewer rows than asked (or none). The total then becomes the number of rows loaded, so the grid never counts rows it cannot reach. A sort, filter or search change, or `api.refreshServerSide()`, aborts the running request and starts over from the first block, at the top when more than one block was loaded. When a later block fails, the loaded rows stay and a bar offers to try again. `api.hasMoreRows()` says whether another block follows. The grid needs a height (a fixed height, or `heightMode: 'content'` with the page scrolling); a grid that grows with every row it gets never has rows out of view and keeps loading blocks until the end.

### Loading more rows as the user scrolls

For an API that pages with a cursor ("give me the next 50 after this one"), keep the client-side row model and add rows when the user gets near the end. `onRowsNearEnd` fires when the last visible row is within `rowsNearEndThreshold` rows (default 10) of the last row:

```ts
let cursor = '';
let done = false;
let loading = false;

const api = createGrid(el, {
  columnDefs,
  rowData: [],
  getRowId: ({ data }) => data.id,
  onRowsNearEnd: async () => {
    if (loading || done) return;
    loading = true;
    try {
      const page = await fetch(`/api/audit?after=${cursor}`).then((r) => r.json());
      api.applyTransaction({ add: page.items });
      cursor = page.nextCursor;
      done = !page.nextCursor;
    } finally {
      loading = false;
    }
  },
});
```

It fires once per row count, so scrolling around near the end doesn't repeat it. It fires again after rows are added (`applyTransaction`, `applyTransactionAsync`), after the row data is replaced (`setRowData`, a new `rowData` prop), and when the user scrolls away from the end and back, which retries a load that failed. Keep a `loading` flag as above, because that can happen while a load is still running. It also fires when the rows don't fill the grid yet, so an empty or short grid loads until it is full (with no rows, `lastVisibleRowIndex` is `-1`). An empty grid therefore asks for the first page as soon as it mounts: don't fetch that page separately as well. It waits while the grid's `loading` option is on. A filter that leaves only a few rows counts too: check what your handler loads in that case. It is not called with `pagination` or the server-side row model. The grid needs a height (a fixed height, or `heightMode: 'content'` with the page scrolling); a grid that grows with every row it gets never has rows out of view and keeps asking for more.

Sorting and filtering stay client-side, over the rows loaded so far. When the API sorts or filters, reload with `setRowData` (from `onSortChanged` / `onFilterChanged`) and keep loading from there.

---

## 4. Master–detail rows

Enable `masterDetail: true` to add a pinned-left expand chevron column and full-width collapsible detail panels. The chevron is not a Tab stop: with the keyboard, Enter or Space on its cell opens and closes the panel.

### Angular (`<ng-template stDetail>`)

Pass your rows signal/array to `[stDetail]` for strict Angular template type inference (`let-emp` is automatically typed as `Employee`):

```html
<stramien-grid [rowData]="employees()" [columnDefs]="columnDefs" [masterDetail]="true">
  <ng-template [stDetail]="employees()" let-emp>
    <div class="detail-card">
      <strong>{{ emp.name }}</strong>: {{ emp.role }}
      <p>{{ emp.notes }}</p>
    </div>
  </ng-template>
</stramien-grid>
```

### React (portal renderer, keeps React context)

```tsx
<StramienGrid
  rowData={employees}
  columnDefs={columnDefs}
  masterDetail
  detailCellRenderer={({ data }) => (
    <div className="detail-card">
      <strong>{data.name}</strong>: {data.role}
      <p>{data.notes}</p>
    </div>
  )}
/>
```

### Vue 3 (`#detail` scoped slot, keeps Pinia, Router & `provide`/`inject`)

```vue
<StramienGrid :row-data="employees" :column-defs="columnDefs" :master-detail="true">
  <template #detail="{ data }">
    <div class="detail-card">
      <strong>{{ data.name }}</strong>: {{ data.role }}
      <p>{{ data.notes }}</p>
    </div>
  </template>
</StramienGrid>
```

### Vanilla TypeScript

```ts
createGrid(container, {
  rowData: employees,
  columnDefs,
  masterDetail: true,
  detailCellRenderer: ({ data }) => {
    const el = document.createElement('div');
    el.textContent = `${data.name}: ${data.notes}`;
    return el;
  },
});
```

Control expansion programmatically with `api.setRowExpanded(id, true)`, `api.toggleRowExpanded(id)`, `api.expandAllRows()`, and `api.collapseAllRows()`.

---

## 5. Pinned summary rows & live aggregations

Use `pinnedBottomSummary` to render a sticky footer row that recalculates automatically on filter, edit, or live transaction updates:

```ts
const columnDefs: ColumnDefItem<Employee>[] = [
  {
    field: 'id',
    pinned: 'left',
    aggFunc: 'count',
    summaryFormatter: ({ value }) => `${value} rows`,
  },
  { field: 'name', pinned: 'left' },
  {
    field: 'salary',
    dataType: 'number',
    aggFunc: 'avg', // 'sum' | 'avg' | 'min' | 'max' | 'count' | custom fn
    summaryFormatter: ({ value }) => `Avg $${Math.round(Number(value)).toLocaleString()}`,
  },
];

// Grid option:
pinnedBottomSummary: {
  labelColId: 'name',
  label: 'Summary',
  scope: 'filtered', // 'filtered' (default) | 'all' | 'displayed'
}
```

You can also pin arbitrary static or custom rows with `pinnedTopRowData` / `pinnedBottomRowData` (or `api.setPinnedTopRowData(...)` / `api.setPinnedBottomRowData(...)`).

---

## 6. Multi-level column headers & text wrap

Nest `ColGroupDef` objects arbitrarily inside `columnDefs`, and enable `wrapText: true` + `autoHeight: true` on long-text columns:

```ts
const columnDefs: ColumnDefItem<Employee>[] = [
  {
    groupId: 'identity',
    headerName: 'Identity',
    children: [
      { field: 'id', width: 82, pinned: 'left' },
      { field: 'name', width: 170, pinned: 'left' },
    ],
  },
  {
    groupId: 'notesGroup',
    headerName: 'Compensation & Notes',
    children: [
      { field: 'salary', width: 155, dataType: 'number' },
      {
        field: 'notes',
        width: 260,
        minWidth: 240, // prevents flex columns from squishing wrapped text
        flex: 1,
        wrapText: true,
        autoHeight: true,
      },
    ],
  },
];
```

Wrapped text keeps its line breaks: a value of `'1\n2\n3'` shows three lines, and with `autoHeight` the row grows to fit them. Runs of spaces still collapse to one.

> **Tip:** Always set a sensible `minWidth` (e.g. `200`–`240`) on `flex` columns with `wrapText: true` so they don't collapse on narrower viewports. Variable-height virtualization works automatically with both `autoHeight` columns and expanded Master–Detail rows, even on 10k+ row datasets.

---

## 7. State persistence, column chooser & CSV export

Persist column order, widths, pins, visibility, sort, filters, search, and pagination automatically:

```ts
const STORAGE_KEY = 'my-grid-state-v1';
const initialState = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? undefined;

// Grid options:
{
  initialState,
  columnChooser: true,
  csvExport: { fileName: 'employees.csv' },
  onStateChanged: ({ state }) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  },
}
```

In pivot mode the column chooser shows "Not available in pivot mode" instead of the column list (the grid then shows only the pivot result columns, so hiding a source column would change nothing on screen), and column menus leave out **Show hidden columns**.

Reset back to defaults at any time with `api.resetState()`, or trigger programmatic CSV exports with `api.exportDataAsCsv({ onlySelected: true })`.

An export from the toolbar or the context menu is confirmed: screen readers hear "Exported 120 rows to employees.csv" (`exportDone` in `localeText`), and the toolbar shows the same text for a few seconds. While an Excel workbook is being built, the **Export Excel** button has `aria-busy="true"` and ignores further clicks. When the Excel file can't be built, screen readers hear "Export failed" (`exportFailed`) and the toolbar shows it; the error is logged with `console.error`. Exports through the API are not announced.

`initialState` is applied while the grid is created, before `gridReady`, and does not fire `stateChanged`. Neither do new `columnDefs` or `rowData`, nor columns resizing with the grid. `stateChanged` fires when the user changes the state (sorting, filtering, searching, resizing or moving a column, changing page) and when you call an API method that changes it, `applyState` and `resetState` included. Saving the state in `onStateChanged` from the start is therefore safe: it never writes back the state the grid was restored from. `sortChanged` and `filterChanged` (and the column events) carry a `source`: `'ui'` when the user made the change, `'api'` for an API call and `'state'` for `applyState`, which fires them only for a sort or filter that actually changed. `setSortModel` and `setFilterModel` with the model the grid already has fire nothing, so an app that keeps the sort in the URL can call `setSortModel` on every route change and push a history entry only for `source === 'ui'`.

The grid checks restored state (`initialState` and `applyState`) field by field, because it usually comes from storage or a URL that someone may have edited. Anything with the wrong type is dropped and the rest is still applied: a sort entry without `'asc'` or `'desc'`, a filter that is not an object, a `layout` that does not exist, a pin side other than `'left'` or `'right'`, a page size below 1. The grid logs a console warning that lists what it dropped, once per grid for the same problem. A number filter value saved as a numeric string (`'5'`, as a URL gives it) is read as a number. Column ids the grid does not know are ignored. Nothing in restored state makes the grid throw, but `JSON.parse` itself still throws on text that is not JSON, so wrap it in a `try` if the storage may be corrupt.

With client-side rows, the saved page is applied after the restored filters, search and sort, so it counts the pages of the restored rows. When the grid has no rows yet (rows that load after the grid is created), the page waits for the first rows. Changing the page, page size or filters before they arrive drops it.

---

## 8. Content-height layout & sticky header

By default the grid fills its container and scrolls its rows inside. To let the page scroll instead (no scroll area inside a scrolling page), use `heightMode: 'content'`:

```ts
createGrid(el, {
  heightMode: 'content',
  // Leave room for a sticky app bar above the grid (any CSS length)
  stickyHeader: { top: 'var(--topbar-h)' },
  // ...
});
```

- The grid is as tall as its rows. Rows are still virtualized, against the part of the page (or of the nearest scrolling ancestor) that is on screen.
- Group headers, column headers, floating filters and pinned top rows stick together at `top`; `stickyHeader: false` turns that off.
- The horizontal scrollbar sticks to the bottom of the screen.
- Keyboard navigation scrolls the page and keeps the focused cell clear of the sticky header.
- Add `maxHeight: '70vh'` (any CSS length) to grow only up to that height and scroll inside from there; the header then stays at the top of the grid by itself.

Make sure no ancestor between the grid and the scrolling element has `overflow: hidden`, which would stop the header from sticking (`overflow: clip` is fine).

`top` counts from the visible top edge of the page or of the scrolling element, also when that element has top padding (plain CSS `position: sticky` would count from inside the padding and leave a band of rows above the header). The grid reads the padding again when the window resizes.

## 9. Tree data details

- `treeExpandAllControl: 'header'` adds an expand/collapse-all chevron in front of the tree column's header text, styled like the row chevrons. While any node is collapsed a click expands all levels; otherwise it collapses all. Its name and tooltip follow the action (**Expand All** / **Collapse All**) and `aria-expanded` is `true` when everything is expanded. Clicking it does not sort. The chevron is not a Tab stop; with the keyboard, the tree column's menu (Alt+↓ on its header cell) has the same **Expand All** / **Collapse All** item. Use `'toolbar'` for **Expand All** / **Collapse All** toolbar buttons instead, or `'both'`.
- To remember the expanded nodes (e.g. when the user comes back to the page), listen to `treeExpansionChanged`, which fires for single toggles and for expand/collapse all, and store its `expandedIds`.
- The expand/collapse button of a tree row is named `Toggle <displayed value of the tree cell>` (the path segment for group rows). `treeToggleLabel: ({ node, data, label, expanded, api }) => string` changes it.
- Set filters skip empty values of parent rows in tree data: parents stay visible while a descendant matches, so a blank choice for them would filter nothing.
- When rows change (new `rowData`, `applyTransaction`, edits), the aggregated values of their ancestor group rows are re-rendered too.

## 10. Translating the built-in text

Every text the grid shows or announces can be replaced with `localeText`. Keys you leave out stay English.

Dutch, German, French and Spanish ship with the core package, in a separate entry point (grids that do not import one do not load it):

```ts
import { de, es, fr, nl } from '@stramien/core/locales';

createGrid(el, { localeText: nl });
// Change a few texts of a translation:
createGrid(el, { localeText: { ...nl, columns: 'Velden' } });
```

The same import works with the Angular, React and Vue packages (install `@stramien/core` next to them, as for the stylesheet), e.g. `<stramien-grid [localeText]="nl">`. The translations use singular and plural forms where a count is shown (`1 rij`, `2 rijen`). `plural(singular, plural, countKey?)` from the same entry point builds such a text for your own translations.

To write your own:

```ts
import { createGrid, DEFAULT_LOCALE_TEXT, type LocaleText } from '@stramien/core';

const pt: LocaleText = {
  columns: 'Colunas',
  exportCsv: 'Exportar CSV',
  rowCountFiltered: '{filtered} de {total} linhas',
  filterContains: 'Contém',
  blankValue: '(Vazio)',
  // A function gets the placeholder values, e.g. for plurals
  rowCount: ({ count }) => (count === '1' ? '1 linha' : `${count} linhas`),
};

createGrid(el, { localeText: pt /* ... */ });
```

- `DEFAULT_LOCALE_TEXT` lists every key with its English text; the comments in its type name the placeholders each key gets.
- Counts are passed already formatted for the user's locale (`1,234`), so a function value receives them as strings.
- `blankValue` only changes the label of the empty-value choice in set filters. The filter model keeps `(Blank)`, so saved filters keep working in every language.
- `booleanTrue` and `booleanFalse` work the same way for `booleanColumn()`: the cells, set filter lists and group rows show the translated text, but the filter model and the row group keys keep `Yes` and `No` (or the column's own `trueLabel` / `falseLabel`). A saved filter `{ filterType: 'set', values: ['Yes'] }` works in every language, and expanded groups stay open when the language changes.
- Options that set a text themselves still win: `noRowsMessage`, `noMatchingRowsMessage`, `ariaLabel`, `globalSearch.placeholder` / `ariaLabel`, `pinnedBottomSummary.label`, `treeToggleLabel`.
- `api.updateOptions({ localeText })` (or the `localeText` input/prop in the adapters) switches language at runtime.

## 11. Selecting, copying and pasting cell blocks

```ts
createGrid(el, {
  cellSelection: true, // or { paste: false } to select and copy only
  onCellSelectionChanged: ({ range }) => console.log(range), // { startRowIndex, endRowIndex, colIds }
  // ...
});
```

- **Select:** drag across cells, Shift+click to extend from the first cell, or Shift+arrow keys. A plain click or arrow key starts over; Escape clears. Sorting, filtering, changing page or changing columns clears the block too, and so does switching `cellSelection` off with `updateOptions` (with a `cellSelectionChanged` event whose `range` is `null`).
- **Copy:** Ctrl/Cmd+C copies the block as tab-separated text (displayed values), ready for a spreadsheet. Without a block it copies the selected rows or the focused cell. Selected rows are copied in the order on screen (with grouping or tree data, in the tree's order, rows in collapsed groups included); selected rows that a filter or the search hides are left out. With server-side rows, the selected rows of other pages are copied too, in the order they were selected.
- **Paste:** Ctrl/Cmd+V pastes a block copied from a spreadsheet (or the grid) from the top-left cell of the block, or the focused cell. A single value fills the whole selected block.
  - Pasted columns go to data columns only: the selection checkbox and row-number columns are passed over, just as copy leaves them out, so a block copied with the checkbox column in the range pastes back into the same columns.
  - Only editable cells change. Group rows, read-only cells, cells a `colSpan` covers, values the column's `validator` rejects and text that does not fit the column (e.g. `lots` in a number column) are skipped; the screen reader announcement says how many.
  - Values are read the way the column shows them, so the grid's own copied cells paste back as the same values:
    - Numbers also when formatted (`$1,250.50`, `(1,250)`, `1.250,75`), with the separators of the grid's `locale`. A lone `.` or `,` that is not the locale's decimal separator groups thousands only after 1 to 3 digits (not starting with 0) and before exactly three: `1.500` is 1500 in `de-DE`, but `1234.567` and `0.500` are fractions. The grid's own copies paste back exactly: a number column without a `valueFormatter` copies the raw number (`1.234`), and pasting that copy reads it as written, so it stays 1.234 in a `de-DE` grid, where `1.234` from anywhere else, or from a text cell, is 1234. `currencyColumn()`, `percentColumn()`, `numberColumn()`, `ratingColumn()` and `barColumn()` read their own format, in their own `locale`: `1.234 €` from `currencyColumn({ locale: 'de-DE', currency: 'EUR' })` is 1234 in any grid, `50%` in `percentColumn({ scale: 'unit' })` is 0.5 (plain `0.5` stays 0.5), a compact `$1.4M` is 1,400,000, and a rating copied as `4.6 (1,284)` is 4.6.
    - Dates as `YYYY-MM-DD`, an ISO date-time, or the text the column shows for a date (`31/12/2024` in a column whose `valueFormatter` shows `en-GB` dates). The cell keeps its kind of value: a `Date` stays a `Date`, a timestamp a number, text stays text. Text that is not a date, and days that do not exist (`2024-02-31`), are skipped.
    - Checkboxes and boolean columns from the column's own labels (`booleanColumn`'s `trueLabel`/`falseLabel`, or the localized `Yes`/`No`) and from `true`/`yes`/`on`/`1`/`x`.
    - Select columns by option value or label, and a column's `valueParser` when it has one.
  - The whole paste is one undo step, and `cellValueChanged` fires for each cell with `source: 'paste'`.
  - The pasted area stays selected.
- A drag across cells does not also select or expand the row it ends on; Shift+click extends the cell block instead of selecting a range of rows (use the row checkboxes for that).
- Style the block with `--st-range-bg` and `--st-range-border` (default: the accent colours).

## 12. Row grouping

Tree data needs a path per row. When the hierarchy is just "rows that share a value", group by columns instead:

```ts
columnDefs: [
  { field: 'name', headerName: 'Employee' },
  { field: 'department', rowGroup: true, enableRowGroup: true },
  { field: 'team', rowGroup: true, enableRowGroup: true },
  { field: 'salary', aggFunc: 'sum' },
  { field: 'id', aggFunc: 'count' },
],
groupDefaultExpanded: 1,          // departments open, teams closed
treeExpandAllControl: 'header',
```

The rows are now grouped by department, then team. Group rows are built on the tree data model, so what works for tree data works for them: aggregates from `aggFunc`, the child count badge, `groupDefaultExpanded`, the expand/collapse APIs and `treeExpandAllControl`, the `treeExpansionChanged` event, `ArrowRight` / `ArrowLeft` and the `treegrid` ARIA roles. Filtering keeps the groups that contain matches and opens them while the filter is active. Sorting orders the groups among themselves and the rows within each group: sorting by an `aggFunc` column orders groups by their aggregate, and sorting by a grouped column orders them by its values, and sorting by the group column orders each level by its own grouped column in the same way (numbers as numbers, `(Blank)` last). Without a sort, groups appear in the order of their first row. A group row only holds the values of the grouped columns, the group column and the aggregates, so a column's `valueGetter` is never called for it: a computed column with an `aggFunc` shows its aggregate there (and sorts the groups by it), and one without an `aggFunc` stays empty. The same goes for the group rows tree data makes for path segments without a row of their own. Each group row has the values by column id in `node.aggData` and `node.groupData`.

- **Order:** columns with a `rowGroupIndex` come first (lowest outermost), then the other `rowGroup: true` columns in definition order. `rowGroupIndex` on its own also groups by the column.
- **Keys:** rows are grouped by the grouped column's displayed text (after its `valueFormatter`). A `dataType: 'number'` column without a `valueFormatter` groups by the raw number (`12345.678`), and its group rows show that number in the grid's `locale`, as its cells do (`12,345.68`, or `12.345,68` in `'de-DE'`); copying a group row's group cell copies that text. Empty values (`null`, `undefined`, `''`) form one `(Blank)` group, as in set filters; a real value `"(Blank)"` would join it. Group row ids are built from the group keys, so expanded groups stay expanded when `rowData` is replaced or changed with `applyTransaction`.
- **Columns:** the grouped columns are hidden, as their values show in the group rows (`groupHideGroupedColumns: false` keeps them, and group rows then show their value in them). If every visible column is grouped, they all stay visible so the grid never ends up without columns. The group key, child count and toggle go in an automatic group column, placed first and pinned left. Its header joins the grouped columns' headers (`Department › Team`), its width is estimated from the longest key (at most 400px; a width the user drags stays, and is saved in `getState()`) when the grouping changes, and data rows leave it blank. It follows the grouping as it changes, so the keys never show under another column's header, also when users regroup in the group bar or leave pivot mode. A `treeColumnId` that is displayed and not grouped holds the keys instead. `autoGroupColumn: { headerName: 'Group', width: 240 }` sets the header and a fixed width; `autoGroupColumn: false` puts the keys in `treeColumnId`, or else in the first visible column that is not grouped, whose `valueFormatter` then does not apply to the group key. In the column chooser, a column hidden by grouping is shown unchecked and disabled.
- **Changing the grouping:** `api.setRowGroupColumns(['department'])` / `api.getRowGroupColumns()`, the column menu items **Group by &lt;column&gt;** / **Ungroup &lt;column&gt;** on columns with `enableRowGroup`, or the group bar: `rowGroupPanelShow: 'always'` (or `'onlyWhenGrouping'`) shows the group columns above the header as chips, with **×** to remove one and **+** to add a column with `enableRowGroup`. The grouping is part of `getState()` (`rowGroupColumns`), so `initialState` and `applyState` restore it and `resetState()` goes back to the column definitions. Passing new `columnDefs` with the same `rowGroup` settings keeps a grouping set through the API or menu; definitions that change their grouping replace it. Changing the group columns collapses the groups again.
- **Edits:** editing a grouped value (with `groupHideGroupedColumns: false`) moves the row to its new group and updates the aggregates of both groups. Undo moves it back.
- **CSV export** writes the data rows in group order, collapsed groups included, with the grouped columns even while they are hidden. Group rows are not exported. (Tree data exports the displayed rows instead.)
- **Selection** skips group rows: checkboxes, select all and the pinned summary count data rows only.
- **Group rows have no data row of their own:** they get no master–detail toggle, and `actionsColumn()` leaves them empty (`showOnGroupRows: true` shows the buttons there too). Pasting skips them.
- **Limits:** grouping needs the client-side row model and is ignored while `treeData` is on. In both cases the grid logs one console warning and leaves the columns visible.

## 13. Row heights and scrolling

`rowHeight` sets one height for all rows. When a row's height follows from its data, `getRowHeight` returns it, and the grid lays the rows out before they are drawn, without measuring:

```ts
getRowHeight: ({ data }) => (data.slots > 1 ? data.slots * 28 + 12 : undefined),
```

Return `undefined` (or nothing) for the default height. With `autoHeight` columns the result is the row's minimum, and rows still grow to fit their content. Group rows the grid builds (row grouping, and tree data paths without a row of their own) use `rowHeight`. The function runs for every row on each render, so keep it to simple arithmetic.

To scroll from code, for a deep link or "jump to" action, or to restore a view:

```ts
api.ensureRowVisible('device-42');            // as little scrolling as needed
api.ensureRowVisible('device-42', 'center');  // or 'start' / 'end'
api.ensureIndexVisible(250);                  // the 251st row after filtering and sorting

const position = api.getScrollPosition();     // { top, left } in px
api.setScrollPosition(position);
```

These move to the row's page first when the grid is paginated, and return `false` when the row is not displayed: filtered out, inside a collapsed group, or (server-side) not on the loaded page. In page-scroll mode (`heightMode: 'content'`) they scroll the page or the scrolling ancestor, and keep the row clear of the sticky header. `top` is then how far the page has scrolled past the top of the grid's rows.

### Very many rows

Browsers cap how tall an element can be (about 17.9 million px in Firefox, 33.5 million px in Chrome and Safari), so a body as tall as all its rows would stop scrolling somewhere around half a million rows. When the rows add up to more than 15 million px (375,000 rows at 40 px), the grid caps the body's height at 15 million px and stretches the scroll: the scrollbar's whole range covers all the rows, and the last scroll position shows the last row. The first and last 10,000 px scroll at the normal speed. In between, a pixel of scrolling moves more than a pixel of rows, so a mouse wheel goes through rows faster. The arrow keys, Ctrl+End and the scroll methods still move to exact rows. `getScrollPosition().top` and `setScrollPosition` keep counting in row pixels, so a saved position works whatever the row count.

Stretching needs the grid to scroll its own body, so it does not apply in page-scroll mode (`heightMode: 'content'` without `maxHeight`). There the browser's limit applies: give a grid with that many rows a height, or page the rows.

For your own event handling, body rows carry `data-st-row-id` (the row id, for `api.getRowNode(id)`) and `data-st-row-index` (the displayed position on the page, from 0). Cells carry `data-st-row-index`, `data-st-col-id` and `data-st-col-index`.

## 14. Row links

When every row opens a page of its own, `getRowHref` makes the rows links:

```ts
getRowHref: ({ data }) => `/devices/${data.id}`,
```

- The row's first column with text (with tree data or row grouping, the group column, the one with the expand buttons) shows its text as a real `<a href>`. The automatic group column is blank on data rows, so while it shows the groups, the link goes in the first column after it. Clicking the link, middle-clicking, Ctrl/Cmd-clicking, the browser's "Open link in new tab" and screen readers all treat it as the link it is.
- Middle-click or Ctrl/Cmd-click anywhere else on the row opens the link in a new tab too. A plain click elsewhere does what it did before: select, expand, or nothing.
- With the keyboard, Enter on the link cell follows the link, and Ctrl/Cmd+Enter opens it in a new tab. If that cell is editable, Enter edits it as usual.
- Return nothing for rows without a page. Group rows the grid builds have no link.
- Only relative, `http(s)`, `mailto` and `tel` URLs make links. The grid sets the link itself, out of reach of your framework's URL sanitizer, so it checks the scheme: any other URL (say, a `javascript:` URL taken from user content) gives the row no link and opens no tab, and the grid warns once in the console. For a custom app protocol, list its scheme: `allowedUrlSchemes: ['myapp']`.

In a single-page app, keep the client-side router in charge of plain clicks: call `event.preventDefault()` in `onCellClicked` (or `onRowClicked`) and navigate yourself. Middle-click and Ctrl/Cmd-click still open a new tab.

```ts
onCellClicked: ({ event, data, colDef }) => {
  if (colDef.colId !== 'name' || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  router.navigateByUrl(`/devices/${data.id}`);
},
```

## 15. Column widths

Columns are as wide as their `width` (default 160px), and the grid scrolls sideways when they don't fit. Three ways to make them fill the grid instead:

- **`fitColumns: true`** grows the columns to fill the width, in proportion to their `width`: on first display, when the grid resizes, and when columns are shown, hidden or pinned. It only adds space: no column gets narrower than its `width` (a column without a `width` can shrink to its `minWidth`), so on a phone the grid scrolls sideways instead of cutting every value short. A row-drag grip column keeps its width. A column the user resizes keeps that width, and the others fit around it. `getState()` saves only the widths the user chose, and `resetState()` makes all columns fit again.
- **`flex`** on some columns: those take the width the others leave (`flex: 2` gets twice the share of `flex: 1`) and follow the grid's width, while the other columns keep theirs.
- **`api.sizeColumnsToFit()`**, or "Fit All Columns" in a column menu, fits the columns once, at the current width.

Leave `flex` and `sizeColumnsToFit()` off for grids with many columns, where narrow, unreadable columns are worse than a horizontal scrollbar; `fitColumns` is safe there, as it never makes a column narrower than its `width`.

To fit a grid whose `width`s add up to more than a narrow screen, use `flex` instead of `fitColumns`: give the column that can best give up space (a title or a description) `flex: 1` and a `minWidth`, and keep `width` on the others. That column grows and shrinks with the grid, while `fitColumns` only grows.

The grid takes its width from its container, never from its columns (it sets `contain: inline-size`). In a row of flex items or a `1fr` grid track it therefore gets narrower with the window, and its `flex` columns with it. A container that is as wide as its content instead, such as a `<dialog>`, an inline-block or an absolutely positioned box without a `width`, needs a width of its own: `dialog { width: min(1000px, 90vw) }`.

To resize a column without a pointer, focus its header cell and press Alt+→ to make it 10px wider or Alt+← to make it 10px narrower (50px with Shift). The width stays within the column's `minWidth` and `maxWidth`, screen readers hear the new width ("Name is now 170 pixels wide"), and `columnResized` fires as it does after a drag. Columns with `resizable: false` keep their width.

## 16. Row styles from data

`getRowClass` and `rowClassRules` put CSS classes on body rows, from their data. Use either or both:

```ts
getRowClass: ({ data }) => (data.archived ? 'row-archived' : undefined),
rowClassRules: {
  'row-overdue': ({ data }) => data.dueAt < Date.now(),
  'row-mine': ({ data }) => data.ownerId === currentUserId,
},
```

- The classes go on the row in every zone, so a pinned column gets the background too. They follow the data: an `applyTransaction` update, a new `rowData` or a live tick re-checks the row, also for fields that no column shows. `refreshCells()` re-checks them too, for rules that read something other than the row, such as the clock.
- A new `getRowClass` or `rowClassRules` (from `updateOptions` or a changed prop) applies to the rendered rows straight away, without rebuilding them.
- They apply to body rows, including tree and group rows, not to pinned top/bottom rows. A group row the grid builds (`node.isGroupRow`) has only its group key and aggregates in `data`.

Set the row background through the row tokens, so hover and selection keep their colors:

```css
.row-overdue {
  --st-row-odd: color-mix(in srgb, var(--st-danger) 8%, var(--st-surface-elevated));
  --st-row-even: color-mix(in srgb, var(--st-danger) 11%, var(--st-surface-elevated));
}
.row-archived {
  color: var(--st-text-secondary);
}
```

## 17. Tooltips

When text doesn't fit, a cell, header or badge ends in "…". Resting the pointer on it shows the full text. Turn this off with `truncatedTextTooltip: false`.

For a tooltip of your own, set `tooltip` on the column:

```ts
{ field: 'email', tooltip: true },                                // the formatted value
{ field: 'status', tooltip: ({ data }) => data.statusReason },    // text from the row
```

A function that returns nothing gives that cell no tooltip of its own (cut-off text still shows its full text). Both are the browser's native tooltip (`title`), shown on hover with the mouse only. Screen readers read the cell's full text anyway, as an ellipsis only hides it visually.

## 18. Context menu

`contextMenu: true` opens the grid's own menu when a body cell is right-clicked, or with the context menu key or Shift+F10 on the focused cell. It has **Copy**, **Copy With Headers** and **Export All Rows as CSV** (not with server-side rows, unless `csvExport` is set), and **Export All Rows to Excel** with `excelExport`. The export items act on the whole grid (the rows that pass the filters), not on the selected cells. When `csvExport` or `excelExport` is `{ onlySelected: true }`, that item exports only the selected rows and reads **Export Selected Rows as CSV** or **Export Selected Rows to Excel** (`contextMenuExportSelectedCsv` / `contextMenuExportSelectedExcel` in `localeText`). Arrow keys, Home and End move through it, Enter chooses, and Escape closes it and returns focus to the cell.

To add your own items, use `getContextMenuItems`. It gets the cell (`data`, `node`, `colDef`, `value`, `rowIndex`, `api`) and the default items, and turns the menu on by itself:

```ts
getContextMenuItems: ({ data, defaultItems }) => [
  { label: 'Open', action: ({ data }) => router.navigate(`/orders/${data.id}`) },
  { label: 'Mark as paid', disabled: data.paid, action: ({ data }) => markPaid(data.id) },
  'separator',
  ...defaultItems,
  'separator',
  { label: 'Delete', danger: true, action: ({ data }) => deleteOrder(data.id) },
],
```

- Built-in items go by name: `'copy'`, `'copyWithHeaders'`, `'exportCsv'` and `'separator'`.
- An item's `action` gets the row as it is when the item is chosen, so data that changed while the menu was open is current.
- `shortcut: '⌘D'` shows a hint at the right of an item. It doesn't bind the key.
- Return an empty array to show the browser's own menu for that cell.
- Items of plugins, such as "Chart Selection" from `@stramien/charts`, come after yours below a separator. `defaultItems` holds the grid's own items only.
- Rows the grid builds for row grouping (`node.isGroupRow`) have only their group key and aggregates in `data`: return just `defaultItems` for them when your items act on a record.
- Copy copies the cell that was right-clicked. When that cell is inside a selected block of cells (`cellSelection`), or its row is one of several selected rows, it copies the block or the selected rows, as Ctrl/Cmd+C does. A right-click outside the selected block selects the cell first, as in a spreadsheet.
- Cells being edited, links (with `getRowHref`) and detail panels keep the browser's menu, for paste, spellcheck and "Open link in new tab".

`onCellContextMenu` (`cellContextMenu` in Vue and Angular) fires on a right-click on a body cell, with or without `contextMenu`, except in an editor, a link, a form control or a detail panel. Use it to build a menu of your own; call `event.preventDefault()` to stop the browser's menu.


## 19. Colored values

`cellTone` colors a cell's value by what it means, without coloring the whole cell: red for a low battery, green for a positive margin.

```ts
{ field: 'battery', cellTone: ({ value }) => (value < 15 ? 'danger' : value < 30 ? 'warning' : undefined) },
{ field: 'status', cellTone: 'info', cellToneStyle: 'dot' },
```

The tones are `'danger'`, `'warning'`, `'success'`, `'info'`, `'purple'` and `'neutral'`, the same as `badgeColumn`, and follow the light or dark theme (`--st-danger` and the other tokens). `cellToneStyle: 'dot'` keeps the text color and puts a small marker before the value instead; its shape differs per tone (a circle, a diamond for warning, a triangle for danger) for readers who don't tell the colors apart. The marker is drawn with CSS, so copy, CSV export and search see only the value.

For thresholds and signs, `toneColumn()` writes the function for you:

```ts
{ field: 'battery', ...toneColumn({ below: { 15: 'danger', 30: 'warning' } }) },   // < 15 red, < 30 amber
{ field: 'cpu', ...toneColumn({ above: { 80: 'warning', 95: 'danger' } }) },
{ field: 'margin', ...toneColumn({ negative: 'danger', positive: 'success' }) },
{ field: 'state', ...toneColumn({ map: { offline: 'danger', online: 'success' }, style: 'dot' }) },
```

## 20. Totals of selected cells

With `cellSelection`, selecting two or more cells shows, in a status strip below the rows, their **Sum**, **Avg**, **Min**, **Max** and **Count**, as in a spreadsheet. Sum, average and the extremes count number cells only, by the same rule as the built-in `aggFunc`s: a number, or text that is a number such as `'12'` (blank text is not 0). Count counts every cell with a value. When the numbers come from one column (or columns with the same `valueFormatter`), the totals are formatted like its cells, so a currency column sums to `€1,830,577`.

`api.getCellRangeSummary()` returns the same numbers (and their formatted text) for your own status bar. The strip stays in place while cell selection is on, so the rows don't move when a block is selected and the totals never cover a cell. `cellSelectionSummary: false` removes the strip.

## 21. Column summaries in the column menu

The column menu (⋮ in a header) starts with what the column holds: how many values, how many distinct and how many empty, and for number and date columns the lowest, highest and (numbers) average value, formatted like the column. A column counts as numbers when at least 90% of its values are numbers or text that is a number (`'12'`), by the same rule as the built-in `aggFunc`s, whatever its `dataType`. It counts the rows that pass the filters and the search, and says so when they limit it. `api.getColumnInsights(colId)` returns it as data; `columnMenuInsights: false` leaves it out. Server-side rows have no summary, as the grid only sees one page.

## 22. Animated rows

When sorting, filtering or new data moves rows, they slide to their new place (pinned columns move with them), and rows that come into view fade in, so you can follow what changed in a live, sorted grid. Scrolling, paging and expanding a detail row don't animate, nor does anything while a detail panel or an editor is open, or when the system asks for reduced motion. `animateRows: false` turns it off.

## 23. Search syntax

The global search understands column terms next to plain words:

| Query | Rows where… |
| --- | --- |
| `status:active` | Status contains "active" (for number columns: equals) |
| `status=done`, `status="on hold"` | Status is exactly that (ignoring case) |
| `battery<20`, `amount>=1000`, `amount!=0` | the number compares so |
| `hired>2024-01-01`, `due<2025-06` | the date compares so, by calendar day |
| `city:"new york"` | quotes keep spaces in a value |
| `-status:done` | excludes those rows |
| `"door sensor"` | the exact phrase appears anywhere |

A term names a column by its id, field or header name, ignoring case and spaces (`unitprice:` finds "Unit price"). Text with a colon that isn't a column, such as `10:30` or a URL, is searched as typed, and so is a plain `-500`. The terms work with tree data and grouping too. They apply to client-side rows; a server-side datasource gets the text as typed in `quickFilterText`. `searchSyntax: false` treats every word as plain text again.

Numbers read in the grid's `locale` (default: the browser's language): `price>1,000` is a thousand in English and `price>1.000` in German, while `1,5` stays one and a half. A date without a time compares calendar days as the date filter does, so a row hired at 14:00 on 31 January matches `hired<=2024-01-31`; a date with a time (`hired>2024-01-31T12:00`) compares the moment.

The grid keeps the text it searches for each row (plain words read every searchable cell, formatted, with its subtitle), so typing another query doesn't read and format every cell again. New row data, a transaction, a cell edit, other `columnDefs`, any `updateOptions` call (such as a new `locale`) and `api.refreshCells()` make it read rows again. If a `valueGetter`, `valueFormatter`, `cellSubtitle` or `getQuickFilterText` reads something outside the row and that changes, call `api.refreshCells()` so the next search sees it.

## 24. Moving rows by dragging

Give a column `rowDrag: true` and its cells get a grip:

```ts
columnDefs: [
  { colId: 'drag', rowDrag: true, headerName: '', width: 44, pinned: 'left' },
  { field: 'title' },
  // …
],
rowDragManaged: true,
onRowDragEnd: ({ data, fromIndex, toIndex }) => saveOrder(data.id, toIndex),
```

A grip-only column like this one (no `field` or `valueGetter`) keeps its 44px with `fitColumns` and with `sizeColumnsToFit()` (or "Fit All Columns"), has no column menu, and isn't sortable unless the column itself sets `sortable: true` (a `sortable: true` in `defaultColDef` or a column type doesn't reach it). Drag a row by its grip: a label follows the pointer, a line shows where it lands, the body scrolls near its edges, and Escape cancels. With the keyboard, Alt+↑ and Alt+↓ move the focused row one place (from any cell of a row with a grip). Screen readers hear "Row moved to position 3 of 12".

- **`rowDragManaged: true`**: the grid moves the row itself. Dragging is then off (the grip says why) while the rows are sorted, filtered (by a column filter or the external filter), searched, grouped, paged or server-side, as the order on screen isn't the rows' own order then.
- **Without it**: the grid only reports the drop in `onRowDragEnd` (`rowDragEnd` in Vue and Angular); you reorder `rowData` and the grid shows it.

Either way, store the new order from `onRowDragEnd`: a new `rowData` (a prop update, `setRowData`) replaces the order the grid holds.

## 25. Cards on narrow screens

`cardLayout: true` shows the rows as cards when the grid is narrower than 600px, instead of a table you scroll sideways:

```ts
cardLayout: { breakpoint: 600, fields: 5 },
```

Each card has the first column as its title (with the row's checkbox and expand toggle beside it), then the next `fields` columns as label and value. Renderers, badges, sparklines and colored values work as in the table. Leave a column out of the cards with `ColDef.cardHidden`. A **Sort by** control replaces the hidden header; the global search keeps working. The grid switches back to the table when it gets wider (on rotation, or a resized window).

## 26. Placeholder rows while loading

While the first rows load (`loading`, or a server-side or cursor datasource) the body shows grey placeholder rows, shaped like the columns, instead of a "Loading…" message. Screen readers still hear "Loading…". `loadingSkeleton: false` brings back the message.

## 27. Copy as a table

Copying more than one cell (Ctrl/Cmd+C, or Copy in the context menu) puts an HTML table on the clipboard next to the tab-separated text. Pasting into a document, an email or a chat app then gives a table, and spreadsheets still get one value per cell (a line break in a cell stays in that cell); plain text fields get the tab-separated text as before. Cell text is escaped and number columns are right aligned. `copyHtml: false` copies text only.

In the tab-separated text, a cell that contains a tab or a line break, or starts with a double quote, is wrapped in double quotes (inner quotes doubled), the way spreadsheets write it, so a multi-line cell pastes back as one cell, into the grid or a spreadsheet. Text a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return, such as `=HYPERLINK(...)`) gets a leading `'` in the text and the HTML table, by the same rule as CSV export's `sanitizeFormulas`; numbers such as `-5` are left alone. Text that already starts with `'` before one of those characters gets one more (`'=x` copies as `''=x`). Pasting into the grid removes one such `'` again, so copying within the grid round-trips, including `'=x`. Text pasted from elsewhere that starts with an apostrophe before one of those characters loses it too (`'abc` keeps it). `clipboardSanitizeFormulas: false` copies and pastes text unchanged. `buildTsvString(rows, columns, api, { sanitizeFormulas })` writes the same text.

## 28. A grid without column definitions

Leave `columnDefs` out (not `[]`) and the grid picks the columns from the data, one per field:

```ts
createGrid(el, { rowData: await fetch('/api/devices').then((r) => r.json()) });
```

| Values | Column |
| --- | --- |
| numbers | right aligned, number filter, `12,345` in the grid's `locale`; `id`, `…Id` and `…_id` fields as written |
| `true` / `false` | a check mark, set filter |
| `YYYY-MM-DD` | date filter |
| date-times, `Date` | "5 minutes ago" (`relativeTimeColumn`) |
| `http(s)://…` | a link that opens in a new tab |
| arrays of numbers | a sparkline |
| other arrays | the items, comma separated |
| a few distinct texts | set filter; other text: text filter |
| nested objects | one column per field, `maker.name` |

The columns follow the data: rows with new fields add columns, and the user's widths and order stay while the fields and types stay the same. `inferColumnDefs(rows)` returns the same column definitions, to start from and adjust. Keys named `__proto__`, `constructor` or `prototype` never become columns: the grid does not read or write field paths with those names, so untrusted JSON cannot use them to change `Object.prototype`.

## 29. Cursor pagination (infinite scroll from a server)

For an API that pages with cursors ("the next 50 after this one") rather than offsets, give `serverSideDatasource` a `getRowsAfter` instead of `getRows`:

```ts
rowModelType: 'serverSide',
paginationPageSize: 50,
serverSideDatasource: {
  getRowsAfter: async ({ cursor, pageSize, sortModel, filterModel, quickFilterText, signal }) => {
    const res = await fetch(`/api/audit?after=${cursor ?? ''}&limit=${pageSize}`, { signal });
    const { items, page } = await res.json();
    return { rows: items, nextCursor: page.next_cursor };
  },
},
```

The grid loads the first page (with placeholder rows), and the next one when the user scrolls near the end, until `nextCursor` is `null` (or `hasMore: false`). A page shorter than the screen loads the next one straight away. Sorting, filtering and searching are the server's: a change aborts the running request and starts over from the first page, at the top. When a later page fails, the loaded rows stay and a bar offers to try again; a failed first page shows the error with a Retry button. `pagination` doesn't apply.

## 30. Thumbnails and star ratings

Two presets for catalogues, media libraries and the like:

```ts
rowHeight: 64,
columnDefs: [
  { field: 'imageUrl', headerName: '', ...imageColumn({ width: 48, height: 48 }) },
  { field: 'name', cellSubtitle: ({ data }) => data.brand, cellSubtitlePosition: 'below' },
  { field: 'rating', ...ratingColumn({ count: (p) => p.reviews }) },
],
```

**`imageColumn({ width, height, shape, fit, alt, src })`** shows the column's value (or `src(data)`) as a lazily loaded image of a fixed size (48 × 48 by default; give rows room with `rowHeight`), with a neutral placeholder while it loads, for a missing URL and when it fails to load. `shape` is `'rounded'`, `'circle'` (avatars) or `'square'`. Without `alt` the image is decorative, which suits a thumbnail next to the name; pass `alt: (data) => data.name` when the picture says something the row doesn't. Only http(s), relative and `data:image` URLs load. The column isn't sorted, filtered or searched; CSV export keeps the URL.

**`ratingColumn({ max, count, showValue, locale })`** draws the value as stars, partly filled for 4.6, with the number before them and the review count after: **4.6 ★★★★★ (1,284)**. Screen readers hear "4.6 out of 5, 1,284 reviews" (`localeText.ratingLabel` and `ratingLabelWithReviews`, or the `ariaLabel` option). It sorts and filters as a number; search, copy and CSV use "4.6 (1,284)", so `rating>=4.5` works in the search box.

In cards (`cardLayout`), an image column becomes the card's picture on the left and an `actionsColumn` its buttons at the bottom (`ColDef.cardRole: 'image' | 'actions' | 'title'` sets this for any column).

## 31. Gallery view

`layout: 'gallery'` shows the rows as cards side by side, as many per line as fit, with the picture on top: a catalogue, a media library, a team page. `layoutToggle` adds Table and Gallery buttons to the toolbar, and the choice is part of the grid state.

```ts
layoutToggle: ['table', 'gallery'],            // or true; or set layout: 'gallery'
galleryLayout: { minCardWidth: 220, imageHeight: 150, fields: 3 },
```

A gallery card shows the `cardRole: 'image'` column (an `imageColumn`) as its picture, the title, the next `fields` columns as values (their labels stay for screen readers), and the `actionsColumn` buttons at the bottom. Cards are as wide as the space allows, at least `minCardWidth`; when the grid gets wider or narrower, the number per line follows and the first card in view stays in view. Virtual scrolling works per line of cards, so large catalogues stay fast. Sorting (with a Sort by control), filters, the search, selection, links, the context menu and the row animation all work as in the table. The arrow keys move to the next card (←/→) or line (↑/↓). Tree data and row grouping always show as a table, and cards leave out pinned top and bottom rows (such as `pinnedBottomSummary`). With the keyboard, Tab and Shift+Tab go through a card's fields, its link and buttons. `layout: 'list'` shows one card per line at any width, as `cardLayout` does on narrow screens.

## 32. Filter panel

`filterPanel` puts the filters in a sidebar next to the rows, as in a web shop:

```ts
filterPanel: { columns: ['category', 'brand', 'price', 'rating'], position: 'left' },
```

- **Checkboxes with counts** for set filter columns. Each count is the number of rows that pass the search and every *other* filter, so ticking "Audio" narrows the brand counts but leaves the other categories' counts, and you can tick more than one. Values are in alphabetical order, so nothing moves while you tick; the first 8 show, with "Show N more" (a ticked value further down stays visible).
- **Min – max** for number columns, **from – to** for date columns, and a **Contains…** field for text columns you list.
- It uses the ordinary column filters: column menus, floating filters, Clear Filters, `setFilterModel` and `getState` stay in step with it. A filter the panel can't show (say "not equal" from a column menu) is named, with a Clear button.

Without `columns`, every column with a set, number or date filter gets a section, hidden columns too. The button in the panel's header collapses it, which gives the rows its width. A **Filters** button in the toolbar (with the number of active filters) shows and hides the panel too, and brings a collapsed one back; on a grid narrower than 760px the panel opens as a drawer over the rows instead. The drawer is a modal dialog: a scrim (`.st-filter-scrim`) dims the rest of the grid, which is inert while it is open, and Tab stays inside it. Escape, ×, a tap on the scrim and the footer's **Show N rows** button close it and put focus back on the Filters button; a tap outside the grid closes it too. The footer (`.st-filter-panel-footer`) also has **Clear all**. With server-side rows the checkboxes list the known values without counts.

## 33. Moving columns

Drag a column's header to move it. The drag starts once the pointer has moved a few pixels, so a click still sorts; on a touch screen, press and hold the header first. A line shows where the column will land, over the header and the rows, and no line shows where dropping would change nothing. Only the left–right position of the pointer counts, so you can let go over the rows too. Near the edges of a wide grid, the columns scroll along. Escape cancels.

Dropping a column among pinned columns pins it on that side; dropping a pinned column among the others unpins it. When the grid is too narrow to show pinned zones, a drag only reorders and keeps the column's pin.

The column menu also has **Sort Ascending**, **Sort Descending** and **Clear Sort** (on a multi-sort it changes or removes only this column), **Filter…**, which opens the column's filter, and **Clear Filter** while one is active, so everything the header's own buttons do can be done from the menu.

Without a pointer, the column menu has **Move Left** and **Move Right**: they move the column one place within its zone, keep focus on the column and tell screen readers the new position.

The header row is one stop in the Tab order and the body is another; the buttons in header cells are not Tab stops. Arrow keys move between header cells (↓ goes on into the body). Enter or Space on a header cell sorts the column (with Shift it adds the column to the sort), Enter or Space on the selection column's header toggles select-all, Alt+← and Alt+→ make the column narrower or wider (see [Column widths](#15-column-widths)), and Alt+↓ opens the column menu with focus on its first item. Arrow keys, Home and End move through the menu, and Escape or Tab closes it and returns focus to the header cell. When a click on the menu button opened it, focus returns to that button instead. The filter popover works the same way: it opens with focus in its first value box (from the funnel, or from **Filter…** in the column menu), and Escape, Apply and Clear return focus to where it was opened from. In the body, row checkboxes, detail chevrons and action buttons are not Tab stops either: Space on a cell selects its row, and Tab into the body (or the header) returns to the cell that last had focus there. Set `movable: false` on a column to keep it in place; listen to `columnMoved` (`onColumnMoved`) to save the order, or use the grid state, which holds it.

## 34. Excel export

`excelExport: true` adds an **Export Excel** button to the toolbar and an **Export All Rows to Excel** item to the context menu. Both download an .xlsx file of the rows that pass the filters, in the grid's sort order, with the columns in on-screen order:

```ts
excelExport: { fileName: 'orders', sheetName: 'Orders' },
```

Or export from your own button with `api.exportDataAsExcel(params)`. It returns a promise that resolves once the download has started and rejects (after a `console.error`) when the file can't be built. `api.getDataAsExcel(params)` returns the file as a `Blob`, to upload or attach.

In the file:

- **Numbers, dates and booleans are real Excel values**, so they can be summed, sorted and charted. A number column's numeric strings become numbers too. Text, and values that a `valueFormatter` turns into labels (a status code shown as "Open"), are the text the grid shows. Text never runs as a formula in Excel, and a leading zero (`01234`) stays.
- **Formats:** `currencyColumn()` cells keep their currency symbol and decimals and `percentColumn()` cells their percent sign; set `excelNumberFormat` on a column for others (`'#,##0.00'`, `'0.0%'`, `'dd-mm-yyyy'`). Dates use `yyyy-mm-dd`, with `hh:mm` when they have a time. A `YYYY-MM-DD` string keeps its day in every time zone; dates before March 1900 go out as text.
- **Layout:** column group headers become merged cells above the column headers, the header rows stay in view while scrolling, the headers get filter buttons, and the columns keep their grid widths. `columnGroups: false`, `freezeHeader: false` and `autoFilter: false` turn these off.
- **The same rows as CSV:** `onlySelected`, `columnIds`, `includeHiddenColumns` and `skipHeader` work as in `CsvExportParams`. With row grouping, the data rows in group order (no group rows); columns with `suppressCsvExport` (such as `actionsColumn()`) are left out.

The download is compressed, about a tenth of the size of `getDataAsExcel`'s uncompressed file. There are no other styles (colors, borders, cell classes), formulas or more than one sheet. A sheet holds at most 1,048,576 rows, Excel's limit, header rows included: past it the remaining rows are left out and a `console.warn` says how many rows there were. Columns are not cut off: an export of more than 16,384 columns, Excel's column limit, fails with an error instead. Narrow it with `columnIds`, or leave the hidden columns out.

## 35. Pivoting

Pivot mode turns grouped rows into a pivot table. The row group columns give the rows, the `pivot` columns give the columns, and the columns with an `aggFunc` give the values:

```ts
columnDefs: [
  { field: 'region', rowGroup: true },
  { field: 'country', rowGroup: true },
  { field: 'quarter', pivot: true, enablePivot: true },
  { field: 'product', enablePivot: true },
  { field: 'revenue', aggFunc: 'sum', ...currencyColumn({ currency: 'EUR' }) },
  { field: 'profit', aggFunc: 'sum', ...currencyColumn({ currency: 'EUR' }) },
],
pivotMode: true,
pivotRowTotals: 'after',
pinnedBottomSummary: { label: 'Total' },
```

Each quarter becomes a column group with a Sum of Revenue and a Sum of Profit column under it. With one value column, the quarters are the columns themselves.

- **Rows:** one row per group; the data rows are left out, so the deepest groups (countries here) have no toggle. Group rows open and close as with row grouping. Without row group columns there is one Total row.
- **Columns:** a pinned column on the left shows the group keys, under a header made of the grouped columns' names (Region › Country). The pivot keys are the pivot column's displayed text (the raw number of a `dataType: 'number'` column without a `valueFormatter`, whose headers, group cells and CSV export show it in the grid's `locale`), in the order of their values: numbers by size, dates by date, text alphabetically, and `(Blank)` last; a `comparator` on the pivot column decides instead. With more pivot columns, every combination that occurs becomes a column, nested in that order. Without value columns, each key gets a Count column.
- **Values:** each cell aggregates only the rows of its group and key, with the value column's `aggFunc` and formatting (so `currencyColumn` cells keep their currency). A group without rows for a key shows an empty cell. `pivotRowTotals: 'before' | 'after'` adds a total column per value column; `pinnedBottomSummary` gives the grand total of every column.
- **Sorting:** click a pivot column's header to order the groups by it (within each parent). The group column sorts each level by its grouped column, as sorting by that column would (numbers as numbers, `(Blank)` last).
- **The group bar:** `pivotPanelShow: 'always'` puts a bar above the header with a **Pivot** switch and, in pivot mode, the **Rows**, **Columns** and **Values** as chips. **+** adds a column (to Rows, **Group Rows by…**, with `enableRowGroup`; to Columns, **Split Columns by…**, with `enablePivot`, where each value of the column becomes a column; to Values with `enableValue`, using its `defaultAggFunc`), **×** removes one, and clicking a value (Sum of Revenue) picks another aggFunc from `allowedAggFuncs`. With no values left, each cell counts rows. `'onlyWhenPivoting'` shows the bar in pivot mode only. While the bar shows, column menus keep to their own column. Values changed here also change the group totals and the summary row outside pivot mode; from code, `api.setColumnAggFunc('revenue', 'avg')` and `api.getValueColumns()`.
- **Changing it without the bar:** columns with `enablePivot` get **Pivot by &lt;column&gt;** in their menu, which also turns pivot mode on. In pivot mode the source columns are not shown, so every column menu offers **Pivot by &lt;column&gt;** for each column with `enablePivot` that isn't pivoted yet (it adds a pivot level), **Stop Pivoting by &lt;column&gt;**, **Ungroup &lt;column&gt;** (with `enableRowGroup`) and **Leave Pivot Mode**. From code: `api.setPivotMode(true)`, `api.setPivotColumns(['product'])`, `api.getPivotResultColumns()`. Pivot mode and the pivot columns are part of `getState()` (`pivot: { mode, columns }`) and fire `pivotChanged`.
- **Live data and filters:** the pivot keys come from the rows that pass the filters and the search, so filtering out a quarter removes its columns. Updates refresh the values in place; a new key adds its column.
- **Look:** the deepest groups look like ordinary striped rows, the subtotal rows above them get a tint (`--st-pivot-subtotal-bg`) and bold text, and the total columns a see-through tint (`--st-pivot-total-bg`) and bold text. The classes are `st-row-pivot-subtotal`, `st-row-pivot-leaf` and `st-cell-pivot-total`.
- **Export:** CSV and Excel export write the pivot table: every group row, with its key path in the group column (EMEA › Germany), and in Excel the pivot keys as merged header cells.

Limits: client-side rows only, not with `treeData`. Generated columns can't be filtered, edited, moved, pinned or hidden; filter the source columns instead (the filter panel and the search keep working). At most `pivotMaxColumns` (200) columns are generated. The selection column is not shown in pivot mode, the toolbar row count counts the data rows, and the charts plugin does not chart the pivot table yet.

## 36. Your own filter

For a filter that lives outside the grid, such as a "Show archived" switch or a date range picker above it, give the grid two functions:

```ts
let minAge: number | null = null;

const api = createGrid(el, {
  isExternalFilterPresent: () => minAge !== null,
  doesExternalFilterPass: (node) => node.data.age >= minAge!,
});

ageInput.addEventListener('change', () => {
  minAge = ageInput.value ? Number(ageInput.value) : null;
  api.onFilterChanged();
});
```

The grid asks `isExternalFilterPresent()` every time it filters; while it returns `true`, a row must pass `doesExternalFilterPass(node)` as well as the column filters and the search. After your filter changes, call `api.onFilterChanged()`: it filters again, goes back to the first page and fires `filterChanged`. With row grouping and tree data, groups without passing rows are left out, as with column filters; the toolbar row count ("Showing 2 of 3 rows"), the filter panel counts and chart cross-filtering take it into account. "Clear Filters" leaves it alone, as it is yours. With server-side rows, filter on the server instead.

In React, Vue and Angular, pass the two functions as props. When a prop gets a new function while the external filter is on (or turns it on or off), the grid filters again by itself, so a function that reads your state needs no `api.onFilterChanged()`. Such a refilter does not fire `filterChanged`. In React, wrap the functions in `useCallback` with your filter state as dependency, so other renders don't filter again:

```tsx
const [minAge, setMinAge] = useState<number | null>(null);
const isExternalFilterPresent = useCallback(() => minAge !== null, [minAge]);
const doesExternalFilterPass = useCallback((node) => node.data.age >= minAge!, [minAge]);

<StramienGrid
  isExternalFilterPresent={isExternalFilterPresent}
  doesExternalFilterPass={doesExternalFilterPass}
  /* ... */
/>
```

## 37. Filters with two conditions

A text, number or date filter in the column menu has room for a second condition. It shows once the first is filled in, with **AND** or **OR** between them: "Rating ≤ 2 OR ≥ 5", "Name starts with A OR ends with re", "Joined before 1 February OR after 30 April".

In the filter model the first condition stays where it always was, and the second goes in `condition2`:

```ts
api.setColumnFilter('age', {
  filterType: 'number',
  operator: 'lessThan',
  value: 5,
  join: 'or', // 'and' when left out
  condition2: { operator: 'greaterThan', value: 20 },
});
```

- A second condition without a value (where its operator needs one) is dropped when the filter is set, along with `join`. It never matches every row, and `getFilterModel()`, `getState()` and `filterChanged` don't contain it.
- `Blank` and `Not Blank` work as conditions too: `{ operator: 'blank', join: 'or', condition2: { operator: 'greaterThan', value: 5 } }`.
- A floating filter can't hold two conditions, so it shows them read-only ("< 5 OR > 20"); change them in the column menu. Once the filter has one condition again, the floating filter takes typing again. The filter panel shows such a filter as a custom filter with a Clear button, and the column's filter chip shows both conditions.
- **Server-side rows:** the datasource receives `condition2` and `join` in `filterModel` as they are. A backend written for one condition will ignore the second without an error, so handle both fields there.

## 38. Row numbers

`rowNumbers: true` adds a column at the start of the grid that numbers the rows, as a spreadsheet does:

```ts
createGrid(el, { rowNumbers: true, cellSelection: true, /* ... */ });
```

- The number is the row's position in the displayed rows, so it follows sorting, filtering and grouping (group rows are numbered too) and counts on over pages: the first row of page 2 with 25 rows a page is 26. Pinned and summary rows have no number.
- The column is pinned to the left, before the selection checkboxes. It grows by a digit when the row count does; `rowNumbers: { width: 60 }` fixes its width.
- With `cellSelection`, clicking a number selects all the row's cells, and Shift+click or dragging down the numbers selects more rows, ready to copy or chart. `rowNumbers: { suppressCellSelectionIntegration: true }` turns that off. Row selection by clicking a row works there as anywhere in the row.
- The column is never exported, moved, hidden, filtered or saved in the grid state. It also shows in pivot mode, where it numbers the pivot rows.

## 39. Column spanning

A cell can take the room of the columns to its right, for section headers, notes or milestone rows. `colSpan` says how many columns it covers, per row:

```ts
columnDefs: [
  {
    field: 'title',
    colSpan: ({ data }) => (data.milestone ? 5 : 1),
  },
  { field: 'status' },
  { field: 'owner' },
  { field: 'points' },
  { field: 'due' },
  { field: 'notes' },
],
```

- The spanning cell is as wide as the columns it covers together, also after resizing them, and the covered cells are not shown. Spans are worked out again when the row's data changes, and when columns move, are hidden or are pinned.
- A span stops at the edge of the column's zone: a column pinned left never covers center columns. A number below 2, or a callback that throws, spans nothing.
- Keyboard: moving down or up into a covered cell lands on the spanning cell, and moving right from the spanning cell jumps past the span. Covered cells are never edited: Tab while editing skips them, and paste and the fill handle leave them as they are.
- Screen readers hear the span (`aria-colspan`). Auto-sizing a column ignores cells that span it.
- The data is unchanged: CSV and Excel export, copying a cell range, filters and the search still see every cell, covered ones included.
- Grids with a `colSpan` column render all columns rather than only those in view, so a span can start left of the visible area. Spans apply to body rows; pinned and summary rows don't span.

## 40. Find

Find highlights text in the grid without hiding rows, like Ctrl+F in a document. The search (`globalSearch`) filters rows; find only marks them, and you step from match to match.

```ts
const api = createGrid(el, {
  rowData,
  columnDefs,
  find: true, // a find box in the toolbar
});

// Or drive it yourself
api.updateOptions({ findSearchValue: 'germ' });
api.findNext();
api.findGetActiveMatch(); // { node, colId, numInMatch: 1, matchNumber: 2 }
```

- Matching ignores case and accents ("arhus" finds "Århus") and looks at the text a cell shows, formatted values and group names included. Row numbers, the selection column and cells hidden by a column span are skipped.
- Every row that passes the filters counts, over all pages and inside collapsed groups (row grouping, pivot mode and tree data). Moving to a match expands the groups it is in, changes the page when needed and scrolls the row and column into view. Typing only counts and marks: when the first match sits in a collapsed group, the next `findNext()` / `findPrevious()` (or Enter) opens it before moving on.
- The matches follow the data: sorting, filtering, editing and new rows count them again, and the active match stays where it is while it still exists.
- `findChanged` (`onFindChanged`) fires with `{ findSearchValue, activeMatch, totalMatches }`, so you can build your own find box.
- In the toolbar box, Enter goes to the next match, Shift+Enter to the previous one, and Escape clears it. Ctrl/Cmd+F inside the grid jumps to the box instead of the browser's own find.
- The matched text is marked with the [CSS Custom Highlight API](https://developer.mozilla.org/docs/Web/API/CSS_Custom_Highlight_API), which leaves the cell's DOM alone. Where a browser doesn't have it, the whole cell is marked instead. The cell with the active match also gets an outline and the class `st-find-active`; every cell with a match has `st-find-match`. Colours: `--st-find-match`, `--st-find-match-text`, `--st-find-active` and `--st-find-active-text`.

## 41. Fill handle

With `cellSelection.handle`, the selected cells get a small square at their bottom-right corner. Drag it to fill more cells, as in a spreadsheet:

```ts
cellSelection: {
  handle: {
    mode: 'fill',
    direction: 'y', // only up and down; default 'xy'
  },
},
```

- Two or more numbers with the same step continue the series: 10, 15 fills 20, 25, 30, rounded to the decimals of the selected values. Dates (`Date` objects or `YYYY-MM-DD` text) continue by the same number of days.
- A single number is copied; hold Alt (Option on a Mac) while dropping to count up by one instead (down when filling up or left). With Alt, a series is copied rather than continued. Text and mixed values repeat in order.
- Filling down or up works per column. Filling sideways works per row and converts each value through text into the next column's type, so a number can land in a text column, and text that isn't a number is skipped in a number column.
- The fill writes only cells the user could edit: not group rows, utility columns (row numbers, selection), cells a span covers, or columns with `suppressFillHandle`. Each value is parsed and checked by the column's `validator` as a paste is. The whole fill is one undo step, and `cellValueChanged` fires with `source: 'fill'`.
- Dragging the handle back into the selection clears the cells it leaves (empty text, so `null` in a number column), unless `suppressClearOnFillReduction` is set; then the selection only shrinks.
- `setFillValue({ initialValues, currentIndex, currentCellValue, direction, value, node, data, colDef, api })` returns your own value for a new cell, or `false` for the built-in `value`.
- While you drag, the cells to be filled get `st-fill-preview` (a dashed outline) and the cells to be cleared `st-fill-clear`. The grid doesn't scroll by itself when you drag past its edge, so make the target rows visible first.

## 42. Number formats

A `dataType: 'number'` column without a `valueFormatter` shows its numbers in the grid's `locale`: at most two decimals, and thousands separators from five digits on, so `12345` shows as `12,345` (`12.345` in German) and the year `2024` stays `2024`. CSV export, copy and set-filter values keep the raw `12345`, and search and find match both spellings. `numberColumn()` fixes the decimals, the locale or the grouping:

```ts
{ field: 'units', dataType: 'number' },                          // 12,345 · 3.14 · 2024
{ field: 'weight', ...numberColumn({ decimals: 2 }) },            // 12,345.00
{ field: 'year', ...numberColumn({ grouping: false }) },          // 12345
{ field: 'score', ...numberColumn({ locale: 'de-DE', grouping: true }) }, // 2.024
```

Like any `valueFormatter`, `numberColumn()` (and `currencyColumn()`, `percentColumn()`) also formats what CSV export and copy produce. Averages in the summary row, the selected-cells summary and column insights reach these presets unrounded, so `numberColumn({ decimals: 4 })` averages to `0.0012`, not `0.0000`; columns without a formatter round averages to two decimals.

## 43. Smaller bundles

`createGrid` and the components of `@stramien/react`, `@stramien/vue` and `@stramien/angular` include every feature. Each package also has a `/modular` entry that includes only the feature modules you pass, so your bundler leaves the rest out. Without modules the grid still renders, sorts, resizes and moves columns, selects and groups rows, filters through the quick filter and `setFilterModel`, copies, pastes and exports CSV.

```ts
// Vanilla
import { cellEditingModule, createGridCore, paginationModule } from '@stramien/core/modular';
createGridCore(el, options, [cellEditingModule, paginationModule]);
```

```tsx
// React and Vue: the same StramienGrid, with a modules prop
import { cellEditingModule, paginationModule, StramienGrid } from '@stramien/react/modular';
const modules = [cellEditingModule, paginationModule];
<StramienGrid rowData={rows} columnDefs={columns} pagination modules={modules} />;
```

```html
<!-- Angular: StramienGridComponent and the directives from @stramien/angular/modular -->
<stramien-grid [rowData]="rows" [columnDefs]="columns" [pagination]="true" [modules]="modules" />
```

`modules` is read once, when the grid is created; to switch modules, create the component again (a new `key` in React and Vue, `@if` in Angular). An option or api method of a module the grid was created without does nothing and, in development, warns once with the module's name. The core README's [Smaller bundles](../README.md#smaller-bundles) section lists the 18 modules. Without modules, the modular entries are about a third smaller than the full ones.

## 44. Date fields in your locale

A browser shows its own date inputs in the browser's language, and a page can't change that. Set the grid's `locale` and its date fields follow that instead:

```ts
createGrid(el, { locale: 'nl-NL', localeText: nl });

api.updateOptions({ locale: 'en-GB' }); // or later
```

This applies to the date filters (the column's filter, the floating filter and the filter panel) and to the date editor. In `'nl-NL'` you type and read `31-12-2026`. The button in the field, or Alt+↓, opens a calendar with the locale's month names and first day of the week. Arrow keys move by day and week, Page Up and Page Down by month (with Shift by year), Enter chooses and Escape closes.

Typing is lenient about separators and leading zeros, takes `2026-12-31` in every locale, and completes a year of two digits when you leave the field. Text that isn't a date is marked, and the filter stays as it was.

- Values don't change with the locale: filter models, `cellValueChanged` and your data keep `YYYY-MM-DD`.
- `locale` also sets how numbers are shown and typed.
- The words in the fields come from `localeText` (`dateFieldOpen`, `dateFieldDay` and others).
- Cells show dates as their `valueFormatter` writes them.
- Without `locale`, the fields are the browser's own.

## 45. Date filters with a time

Set `filterTime` on a column whose values have a time:

```ts
{ field: 'createdAt', dataType: 'date', filter: 'date', filterTime: true }
```

The column's filter and the filter panel then have a time field next to each date. It can stay empty: the filter is about the whole day, as without `filterTime`. With a time, the value in the filter model is `YYYY-MM-DDTHH:mm`, in local time:

```ts
api.setColumnFilter('createdAt', {
  filterType: 'date',
  operator: 'inRange',
  value: '2026-03-04T09:00',
  valueTo: '2026-03-04T17:30',
});
```

A time stands for its whole minute. "Equals 09:00" matches 09:00:45, "after 09:00" starts at 09:01, and a range includes both of its ends. One end of a range can have a time while the other is a whole day.

The model works without `filterTime` as well; the option only adds the fields. A floating filter takes a day, so it shows a filter with a time read-only. A server-side datasource gets these values in `filterModel`, so check that your server reads them before you turn on `filterTime`.
