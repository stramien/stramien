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

export function createGrid<TData = Record<string, unknown>>(
  container: HTMLElement,
  options: GridOptions<TData>,
): GridApi<TData> {
  const instance = new StramienGridCore<TData>(container, options);
  return instance.api;
}
