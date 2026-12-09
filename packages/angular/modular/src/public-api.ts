/**
 * `@stramien/angular/modular`: the Angular component with the grid's optional features opt-in.
 *
 * `StramienGridComponent` here has a `modules` input and creates the grid with `createGridCore`,
 * so a bundler leaves out every feature module the app does not pass. Without modules the grid
 * still renders, sorts, resizes and moves columns, selects and groups rows, filters through the
 * quick filter and `setFilterModel`, copies, pastes and exports CSV. An option or api method of a
 * missing module warns once in development and does nothing.
 *
 * Also exports what `@stramien/core/modular` exports (the 18 modules, `createGridCore`, the
 * types and helpers) and the template directives.
 */
export * from '@stramien/core/modular';
export {
  AngularMountAdapter,
  type StCellEditorComponent,
  type StCellRendererComponent,
  type StDetailRendererComponent,
} from './angular-mount-adapter';
export { StCellDirective, type StCellTemplateContext } from './st-cell.directive';
export { StDetailDirective, type StDetailTemplateContext } from './st-detail.directive';
export { StEditorDirective, type StEditorTemplateContext } from './st-editor.directive';
export { StramienGridComponent } from './st-grid.component';
/** @internal The shared base of the two components; not for apps. */
export { StramienGridBase } from './st-grid-base';
