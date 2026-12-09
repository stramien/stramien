import type { GridModule } from '../core/grid-module.js';
import { cardLayoutModule } from './card-layout.js';
import { cellSelectionModule } from './cell-selection.js';
import { columnMenuModule } from './column-menu.js';
import { contextMenuModule } from './context-menu.js';
import { excelExportModule } from './excel-export.js';
import { fillHandleModule } from './fill-handle.js';
import { groupBarModule } from './group-bar.js';
import { masterDetailModule } from './master-detail.js';
import { pivotModule } from './pivot.js';
import { rowDragModule } from './row-drag.js';

/**
 * Every optional feature module, in setup order: what `createGrid` runs (core/create-grid.ts).
 * Only create-grid.ts and the `/internal` entry import this file; the grid core and the
 * renderer never import a feature.
 */
export const ALL_MODULES: readonly GridModule[] = [
  excelExportModule,
  pivotModule,
  groupBarModule,
  cellSelectionModule,
  fillHandleModule,
  contextMenuModule,
  columnMenuModule,
  cardLayoutModule,
  rowDragModule,
  masterDetailModule,
];
