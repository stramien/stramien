# @stramien/react

React 18/19 adapter for [Stramien](https://github.com/stramien/stramien) with Portal-based custom cell and Master–Detail renderers.

## Install

```bash
pnpm add @stramien/react @stramien/core
```

## Usage

```tsx
import '@stramien/core/styles.css';
import { type ColDef, StramienGrid } from '@stramien/react';

interface Row {
  id: number;
  name: string;
  notes: string;
}

// Define columns outside the component (or with useMemo). A new columnDefs array on every
// render makes the grid rebuild its columns and remount custom cells each time.
const columnDefs: ColDef<Row>[] = [{ field: 'name', filter: 'text', floatingFilter: true }];

export function Example({ rows }: { rows: Row[] }) {
  return (
    <div style={{ height: 640 }}>
      <StramienGrid<Row>
        rowData={rows}
        columnDefs={columnDefs}
        getRowId={({ data }) => String(data.id)}
        masterDetail
        detailCellRenderer={({ data }) => <div>{data.notes}</div>}
        globalSearch
        pagination
      />
    </div>
  );
}
```

### How props are applied

- After the first render, only props whose value changed (by `Object.is`) are sent to the
  grid. Unchanged props never overwrite state the grid changed itself, such as rows added
  with `api.applyTransaction`, the user's search text or a theme set through the API.
- Event handlers (`onCellClicked`, `onSelectionChanged`, …), `getRowId` and `isRowMaster`
  can be inline functions: the grid always calls the latest one. Changing what
  `isRowMaster` returns for existing rows takes effect on the next render of those rows;
  call `api.refreshCells()` to apply it immediately.
- Get the grid API from `onGridReady={(e) => …e.api}`.

### Keep `columnDefs` (and `rowData`) stable

Because props are compared by identity, an array written inline in JSX is a new value on every render, and the grid applies the column definitions again each time. It keeps the user's widths, order and pinning, but it does needless work and re-renders the header. Define columns outside the component, or memoize them:

```tsx
const columnDefs: ColumnDefItem<Device>[] = [
  { field: 'name', filter: 'text' },
  { field: 'lastSeen', ...relativeTimeColumn({ locale: 'nl' }) },
];

function Devices({ devices }: { devices: Device[] }) {
  // Or, when columns depend on props or state:
  // const columnDefs = useMemo(() => [...], [locale]);
  return (
    <StramienGrid rowData={devices} columnDefs={columnDefs} getRowId={({ data }) => data.id} />
  );
}
```

The same goes for `rowData`: pass the array from state, not `items.map(...)` in JSX, so the grid only compares data when it really changed. Callbacks (`getRowId`, `getRowHeight`, `getRowHref`, `getContextMenuItems`, event handlers) can stay inline: the adapter wraps them. `getRowClass` and `rowClassRules` are not wrapped, so that a new rule shows at once: inline, they are checked again for the rendered rows on every render. That is cheap, but define them outside the component (or with `useMemo`) when they don't change.

### React 19 and Tailwind CSS

The adapter works with React 18 and 19, including StrictMode's double mount. With Tailwind, declare the cascade layer order so Tailwind's preflight doesn't reset the grid's buttons and inputs: see [Using Stramien with Tailwind CSS](../core/docs/theming.md#using-stramien-with-tailwind-css-or-another-css-reset). Tailwind 3's preflight is not in a layer, so there import `@stramien/core/reset-guard.css` right after `tailwindcss/base` instead. The grid has no Tailwind dependency; style it through the `--st-*` tokens or with utilities on a wrapper element.

### Custom cell renderers

`cellRenderer` and `detailCellRenderer` accept React components (function components,
class components, `memo`, `forwardRef`). A plain function that returns a DOM element is
mounted as DOM too, but wrapping it in `vanillaRenderer` lets the grid render it directly
without going through React, which is faster for large grids:

```tsx
import { vanillaRenderer } from '@stramien/react';

const flagCell = vanillaRenderer(({ value }) => {
  const img = document.createElement('img');
  img.src = `/flags/${value}.svg`;
  return img;
});
```

Each cell is rendered on its own, so a cell re-renders only when its own params change (or
a context it reads changes). Scrolling, edits in other rows and re-renders of the component
that renders `<StramienGrid>` do not re-run the renderers of cells that stay visible, so you
don't need to wrap cell components in `memo` for that. Keep `columnDefs` stable (a module
constant, `useMemo` or state): a new `columnDefs` array re-renders every cell.

An error thrown by one cell renderer is logged and leaves that cell empty instead of
unmounting your app.

Every option, api method and event is in the [API reference](../core/docs/api.md) of `@stramien/core`.

## Smaller bundles

`StramienGrid` from `@stramien/react` includes every grid feature. `StramienGrid` from `@stramien/react/modular` is the same component with a `modules` prop: it includes only the feature modules you pass, and your bundler leaves the rest out.

```tsx
import { cellEditingModule, paginationModule, StramienGrid } from '@stramien/react/modular';

// Outside the component, or memoized: the grid reads `modules` once, when it is created
const modules = [cellEditingModule, paginationModule];

<StramienGrid rowData={rows} columnDefs={columns} pagination modules={modules} />;
```

The modular entry exports the 18 modules and the same types and helpers as `@stramien/react`. Without modules the component is about 73 kB instead of 109 kB (minified and brotli-compressed, React excluded). See [Smaller bundles](../core/README.md#smaller-bundles) in the core README for what each module adds and what works without any.

`modules` is read once. Passing a new array with the same modules on a re-render is fine; to switch modules, give the component a new `key`.

## Documentation

The grid's documentation ships in @stramien/core and matches the installed version: [feature guides](../core/docs/guides.md), [API reference](../core/docs/api.md), [theming](../core/docs/theming.md), and [llms.txt](../core/llms.txt), a map for coding agents. This package has its own [llms.txt](./llms.txt) and [CHANGELOG.md](./CHANGELOG.md).

## License

MIT © 2026 Erik-Jan van Baaren
