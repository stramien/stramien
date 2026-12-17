/**
 * `@stramien/vue/modular`: the Vue component with the grid's optional features opt-in.
 *
 * `StramienGrid` here takes a `modules` prop and creates the grid with `createGridCore`, so a
 * bundler leaves out every feature module the app does not pass. Without modules the grid still
 * renders, sorts, resizes and moves columns, selects and groups rows, filters through the quick
 * filter and `setFilterModel`, copies, pastes and exports CSV. An option or api method of a
 * missing module warns once in development and does nothing.
 *
 * ```vue
 * <script setup lang="ts">
 * import { StramienGrid, cellEditingModule, paginationModule } from '@stramien/vue/modular';
 * const modules = [cellEditingModule, paginationModule];
 * </script>
 * <template>
 *   <StramienGrid :row-data="rows" :column-defs="cols" pagination :modules="modules" />
 * </template>
 * ```
 *
 * `modules` is read once, when the grid is created. To change it, give the component a new `key`.
 *
 * @packageDocumentation
 */
import { createGridCore } from '@stramien/core/modular';
import { defineStramienGrid, type StramienGridModularComponent } from './grid-component.js';

export {
  cardLayoutModule,
  cellEditingModule,
  cellSelectionModule,
  columnMenuModule,
  contextMenuModule,
  excelExportModule,
  fillHandleModule,
  filterPanelModule,
  filterPopoverModule,
  findModule,
  floatingFiltersModule,
  type GridModule,
  groupBarModule,
  inferColumnsModule,
  masterDetailModule,
  paginationModule,
  pivotModule,
  rowDragModule,
  serverSideModule,
} from '@stramien/core/modular';
export * from './core-exports.js';
export {
  type StramienGridEmits,
  type StramienGridExpose,
  type StramienGridInstance,
  type StramienGridModularComponent as StramienGridComponent,
  type StramienGridModularProps as StramienGridProps,
  type StramienGridSlots,
  vanillaRenderer,
} from './grid-component.js';

/**
 * The Stramien data grid as a Vue 3 component, with only the feature modules passed in
 * `modules` (none by default), read once when the grid is created. Generic over the row type,
 * like `StramienGrid` from `@stramien/vue`.
 *
 * Docs ship in the packages: node_modules/@stramien/vue/llms.txt maps them.
 */
export const StramienGrid = defineStramienGrid((el, options, modules) =>
  createGridCore(el, options, modules),
) as unknown as StramienGridModularComponent;
