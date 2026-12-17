/**
 * `@stramien/react/modular`: the React component with the grid's optional features opt-in.
 *
 * `StramienGrid` here takes a `modules` prop and creates the grid with `createGridCore`, so a
 * bundler leaves out every feature module the app does not pass. Without modules the grid still
 * renders, sorts, resizes and moves columns, selects and groups rows, filters through the quick
 * filter and `setFilterModel`, copies, pastes and exports CSV. An option or api method of a
 * missing module warns once in development and does nothing.
 *
 * ```tsx
 * import { StramienGrid, cellEditingModule, paginationModule } from '@stramien/react/modular';
 *
 * const modules = [cellEditingModule, paginationModule];
 * <StramienGrid rowData={rows} columnDefs={cols} pagination modules={modules} />;
 * ```
 *
 * `modules` is read once, when the grid is created. To change it, give the component a new `key`.
 *
 * @packageDocumentation
 */
import { createGridCore } from '@stramien/core/modular';
import { type CreateGridFn, GridHost, type StramienGridHostProps } from './grid-component.js';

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
export { vanillaRenderer } from './grid-component.js';

/** Props of the modular `StramienGrid`: the grid options plus the feature `modules`. */
export type StramienGridProps<TData = Record<string, unknown>> = StramienGridHostProps<TData>;

const createModularGrid: CreateGridFn = (el, options, modules) =>
  createGridCore(el, options, modules);

/**
 * The Stramien grid as a React component, with only the feature modules passed in `modules`
 * (none by default). Read once, when the grid is created.
 *
 * Docs ship in the packages: node_modules/@stramien/react/llms.txt maps them.
 */
export function StramienGrid<TData = Record<string, unknown>>(props: StramienGridProps<TData>) {
  return <GridHost<TData> {...props} create={createModularGrid} />;
}
