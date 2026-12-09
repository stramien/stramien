import type { GridModule } from '../core/grid-module.js';

/**
 * Every optional feature module, in setup order: what `createGrid` runs (core/create-grid.ts).
 * Empty until the first feature moves into a module. Only create-grid.ts and the `/internal`
 * entry import this file; the grid core and the renderer never import a feature.
 */
export const ALL_MODULES: readonly GridModule[] = [];
