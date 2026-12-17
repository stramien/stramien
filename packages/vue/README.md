# @stramien/vue

Vue 3.3+ adapter for [Stramien](https://github.com/stramien/stramien) with `<Teleport>`-based scoped slots (`#cell-<colId>`, `#detail`) and Vue component cell/detail renderers.

## Install

```bash
pnpm add @stramien/vue @stramien/core
```

## Usage

```vue
<script setup lang="ts">
import '@stramien/core/styles.css';
import { ref } from 'vue';
import { StramienGrid, type ColumnDefItem } from '@stramien/vue';

interface Employee {
  id: number;
  name: string;
  status: string;
  salary: number;
  notes: string;
}

const employees = ref<Employee[]>([
  { id: 1, name: 'Alice', status: 'Active', salary: 142000, notes: 'Core architecture' },
]);

const columnDefs: ColumnDefItem<Employee>[] = [
  { field: 'name', pinned: 'left', filter: 'text', floatingFilter: true, editable: true },
  { field: 'status', filter: 'set' },
  { field: 'salary', dataType: 'number', editable: true, aggFunc: 'avg' },
  { field: 'notes', minWidth: 240, flex: 1, wrapText: true, autoHeight: true },
];
</script>

<template>
  <div style="height: 640px">
    <StramienGrid
      :row-data="employees"
      :column-defs="columnDefs"
      :get-row-id="({ data }) => String(data.id)"
      :master-detail="true"
      :pinned-bottom-summary="{ labelColId: 'name', label: 'Summary' }"
      :global-search="true"
      :pagination="true"
      row-selection="multiple"
    >
      <template #cell-status="{ value }">
        <span class="badge">{{ value }}</span>
      </template>

      <template #detail="{ data }">
        <div><strong>{{ data.name }}</strong>: {{ data.notes }}</div>
      </template>
    </StramienGrid>
  </div>
</template>
```

### How props & slots work

- **Scoped slots:** Provide `#cell-<colId>="{ value, formattedValue, data, node, colDef, api }"` for any column, and `#detail="{ data, node, api }"` for Master–Detail rows. All slots render through Vue `<Teleport>`, preserving Pinia, Vue Router, `provide`/`inject`, and reactivity. Each cell is its own component, so a cell re-renders only when its own params change (scrolling does not re-run the slots of cells that stay visible).
- **Component renderers:** Pass any Vue component (SFC, `defineComponent`, `defineAsyncComponent`) as `cellRenderer` or `detailCellRenderer` in `columnDefs` / props. The component receives only the props it declares: declare `params` to get the whole params object, and/or individual keys (`value`, `formattedValue`, `data`, `node`, `colDef`, `api`, ...). Undeclared keys are not passed, so they never end up as DOM attributes on the component's root element. Exceptions: a component with `inheritAttrs: false` receives every key (read them from `attrs`), and so does an async component that has not finished loading.
- **Function renderers:** A plain function is called like a Vue functional component, `(props, { attrs, slots, emit })`, where `props` (and `attrs`) is the params object plus a `params` key. It can return a VNode, a string, `null`, or a DOM `Node` (mounted as is). A `props` option on the function is not used for validation or defaults. An inline `detailCellRenderer` function is fine: the grid gets a stable wrapper that calls the latest function, so a parent re-render does not remount rows or open detail panels.
- **Vanilla DOM renderers:** Wrap plain DOM functions with `vanillaRenderer(fn)` so the grid core renders them directly, without going through Vue.
- **Error isolation:** If a slot, function or component throws, only that cell (or detail panel) renders empty; the error is logged with `console.error` and the other cells keep rendering.
- **Changed-prop diffing:** After mount, only props whose value changed (`Object.is`) are sent to `updateOptions`, so unrelated updates never overwrite `applyTransaction` rows, active search text, or imperative `api.setTheme(...)`.
- **Reactive data:** `rowData`, `pinnedTopRowData` and `pinnedBottomRowData` may be reactive (`ref`, `reactive`). The grid stores the raw objects (`toRaw`), because row identity relies on object identity; `params.data`, `node.data` and `api.getSelectedRows()` therefore return raw objects. Mutating a row in place or pushing onto the array is not picked up: assign a new array or use `api.applyTransaction(...)`. `applyTransaction`, `setRowData` and `setPinned*RowData` accept both raw objects and reactive proxies.
- **Attributes:** `class`, `style`, `id`, `data-*` and other attributes go on the grid's host `<div>` (which defaults to `width: 100%; height: 100%`), e.g. `<StramienGrid class="my-grid" style="height: 480px" />`.
- **Grid API:** Access the API via `@grid-ready="({ api }) => ..."` or `gridRef.value?.getApi()`.
- **Typed rows:** `StramienGrid` is generic over the row type, like the React and Angular components. vue-tsc infers it from `:row-data` (or `:column-defs`), and then checks the column definitions, callbacks such as `getRowId`, the event payloads (`@cell-clicked="(e) => e.data.name"`) and the `#cell-*`, `#editor-*` and `#detail` slot params against it. The slot `value` is typed `any`. For a typed template ref, name the row type: `ref<InstanceType<typeof StramienGrid<Row>>>()`. The types are exported as `StramienGridProps<TData>`, `StramienGridEmits<TData>`, `StramienGridSlots<TData>` and `StramienGridInstance<TData>`. Render functions (`h(StramienGrid, ...)`) keep loose `any` rows.

Every option, api method and event is in the [API reference](../core/docs/api.md) of `@stramien/core`.

## Smaller bundles

`StramienGrid` from `@stramien/vue` includes every grid feature. `StramienGrid` from `@stramien/vue/modular` is the same component with a `modules` prop: it includes only the feature modules you pass, and your bundler leaves the rest out.

```vue
<script setup lang="ts">
import { cellEditingModule, paginationModule, StramienGrid } from '@stramien/vue/modular';

const modules = [cellEditingModule, paginationModule];
</script>

<template>
  <StramienGrid :row-data="rows" :column-defs="columns" pagination :modules="modules" />
</template>
```

The modular entry exports the 18 modules and the same types and helpers as `@stramien/vue`. Without modules the component is about 74 kB instead of 111 kB (minified and brotli-compressed, Vue excluded). See [Smaller bundles](../core/README.md#smaller-bundles) in the core README for what each module adds and what works without any.

`modules` is read once, when the grid is created. To switch modules, give the component a new `key`.

## Documentation

The grid's documentation ships in @stramien/core and matches the installed version: [feature guides](../core/docs/guides.md), [API reference](../core/docs/api.md), [theming](../core/docs/theming.md), and [llms.txt](../core/llms.txt), a map for coding agents. This package has its own [llms.txt](./llms.txt) and [CHANGELOG.md](./CHANGELOG.md).

## License

MIT © 2026 Erik-Jan van Baaren
