import type { GridModule } from '../core/grid-module.js';
import { cardLayoutModule } from './card-layout.js';
import { cellEditingModule } from './cell-editing.js';
import { cellSelectionModule } from './cell-selection.js';
import { columnMenuModule } from './column-menu.js';
import { contextMenuModule } from './context-menu.js';
import { excelExportModule } from './excel-export.js';
import { fillHandleModule } from './fill-handle.js';
import { filterPanelModule, filterPopoverModule, floatingFiltersModule } from './filter-ui.js';
import { findModule } from './find.js';
import { groupBarModule } from './group-bar.js';
import { inferColumnsModule } from './infer-columns.js';
import { masterDetailModule } from './master-detail.js';
import { paginationModule } from './pagination.js';
import { pivotModule } from './pivot.js';
import { rowDragModule } from './row-drag.js';
import { serverSideModule } from './server-side.js';

/**
 * Every optional feature module, in setup order: what `createGrid` runs (core/create-grid.ts).
 * Only create-grid.ts and the `/internal` entry import this file; the grid core and the
 * renderer never import a feature.
 */
export const ALL_MODULES: readonly GridModule[] = [
  // First: its highlights go on a cell before the other modules' cell decorators (the fill
  // handle) run, and it is destroyed after every other module, as before find was a module
  findModule,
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
  // Has no hooks whose order matters and no destroy: the core ends its requests on destroy
  serverSideModule,
  // Its pager goes after the other modules' footer strips (the status strip) wherever it is
  // listed (see PagerSlot); its destroy only drops the view's references
  paginationModule,
  // Each gives a hook of its own kind (the header's filter button, the header row, the panel
  // beside the surface and the toolbar's Filters button), so their place among the others does
  // not matter; their destroy stops the floating inputs' debounces and closes the drawer
  filterPopoverModule,
  floatingFiltersModule,
  filterPanelModule,
  // Gives only the cell editor (no hook whose order matters) and has no destroy: DomRenderer
  // suspends the edit in progress where it is destroyed, as before the editor was a module
  cellEditingModule,
  // Gives only the column inference (first wins, and no other module gives one) and has no
  // destroy, so its place does not matter
  inferColumnsModule,
];
