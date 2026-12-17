import { createGrid } from '@stramien/core';
import { defineStramienGrid, type StramienGridComponent } from './grid-component.js';

export {
  type StramienGridComponent,
  type StramienGridEmits,
  type StramienGridExpose,
  type StramienGridInstance,
  type StramienGridProps,
  type StramienGridSlots,
  vanillaRenderer,
} from './grid-component.js';

/**
 * The Stramien data grid as a Vue 3 component, generic over the row type: with
 * `:row-data="rows"` (a `Row[]`), the column definitions, callbacks such as `getRowId`, the
 * event payloads and the `#cell-*`, `#editor-*` and `#detail` slot params are typed for `Row`.
 * It has every feature; for a smaller bundle with only the features you pass, use `StramienGrid`
 * from `@stramien/vue/modular`.
 *
 * Docs ship in the packages: node_modules/@stramien/vue/llms.txt maps them.
 */
export const StramienGrid = defineStramienGrid((el, options) =>
  createGrid(el, options),
) as unknown as StramienGridComponent;
