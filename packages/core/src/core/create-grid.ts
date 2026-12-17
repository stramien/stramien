import type { GridApi, GridOptions } from '../api/types.js';
import { ALL_MODULES } from '../features/all.js';
import type { GridModule } from './grid-module.js';
import { GridCore } from './st-grid.js';

/**
 * The full-featured grid core: GridCore with every module there is (features/all.ts). Same
 * two-argument constructor as before the module system, for `/internal` users and tests.
 */
export class StramienGridCore<TData = Record<string, unknown>> extends GridCore<TData> {
  constructor(container: HTMLElement, options: GridOptions<TData>) {
    // A module is written once for every row type; GridModule<TData> cannot say that of one
    // shared list, so the list is cast to this grid's row type
    super(container, options, ALL_MODULES as readonly GridModule<TData>[]);
  }
}

/**
 * Creates a grid in `container` with every feature. For a smaller bundle with only the features
 * you pass, use `createGridCore` from `@stramien/core/modular`.
 *
 * Docs ship in this package (they match the installed version): node_modules/@stramien/core/llms.txt
 * maps them, docs/guides.md shows each feature and docs/api.md lists every option and method.
 *
 * @param container The element the grid renders into. Give it a height.
 * @param options The grid options.
 * @returns The grid api. Call `destroy()` on it when the element is removed.
 */
export function createGrid<TData = Record<string, unknown>>(
  container: HTMLElement,
  options: GridOptions<TData>,
): GridApi<TData> {
  const instance = new StramienGridCore<TData>(container, options);
  return instance.api;
}
