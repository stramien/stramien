import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { ColumnMenus, type ColumnMenusDeps } from '../renderer/column-menus.js';
import { MENU_ICON, svgIcon } from '../renderer/svg-icon.js';

/**
 * The column menu as an opt-in module (`columnMenuModule`, options `columnChooser` and
 * `columnMenuInsights`): the menu button of the header cells (also opened with Alt+ArrowDown on
 * a header cell) and its menu with the column summary at its top, and the toolbar's column
 * chooser. This file is the only one that imports their view, so a grid created without the
 * module leaves it out of the bundle: header cells have no menu button and the toolbar no
 * Columns button. `api.getColumnInsights` stays in the core.
 */

/** What the menus read and change of the grid: ColumnMenusDeps but for what the renderer gives. */
export type ColumnMenuGridPort<TData> = Omit<
  ColumnMenusDeps<TData>,
  | 'popoverHost'
  | 'headerCellFor'
  | 'openFilterPopover'
  | 'hasFilterPopover'
  | 'groupBarView'
  | 'getGroupBar'
> & {
  /** `columnChooser` is set: the toolbar shows the Columns button. */
  isChooserEnabled(): boolean;
};

/** What the menus read and call on the grid core. */
export type ColumnMenuGridHost<TData> = Pick<
  CoreModuleHost<TData>,
  | 'options'
  | 'api'
  | 'columnController'
  | 'rowModel'
  | 'hierarchy'
  | 'pivot'
  | 'sortModel'
  | 'filterModel'
  | 'withSource'
  | 'computeColumnInsights'
>;

/** The menus' view of the grid core. A change made from a menu has the `'ui'` source. */
export function columnMenuGridPort<TData>(
  host: ColumnMenuGridHost<TData>,
): ColumnMenuGridPort<TData> {
  return {
    isChooserEnabled: () => Boolean(host.options.columnChooser),
    onResetState: () => host.api.resetState(),
    isPivotMode: () => Boolean(host.options.pivotMode),
    isColumnGroupHidden: (colId) => host.columnController.isGroupHidden(colId),
    onSetColumnVisible: (colId, visible) =>
      host.withSource('ui', () => host.api.setColumnVisible(colId, visible)),
    getAllColumns: () => host.columnController.getAllColumns(),
    getColumnInsights: (colId) =>
      host.options.columnMenuInsights === false ? null : host.computeColumnInsights(colId),
    getSortModel: () => host.sortModel,
    onSetSortModel: (model) => host.withSource('ui', () => host.api.setSortModel(model)),
    getFilterModel: () => host.filterModel,
    onColumnFilterChange: (colId, model) =>
      host.withSource('ui', () => host.api.setColumnFilter(colId, model)),
    getFilteredRowCount: () => host.rowModel.getFilteredCount(),
    getTreeExpandAllControl: () => host.hierarchy.resolveTreeExpandAllControl(),
    getTreeColumnId: () => host.hierarchy.resolveTreeColumnId(),
    getTreeExpandAllState: () => host.hierarchy.getTreeExpandAllState(),
    onExpandAllTreeNodes: () => host.api.expandAllTreeNodes(),
    onCollapseAllTreeNodes: () => host.api.collapseAllTreeNodes(),
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    previewColumnMove: (colId, toIndex, pinned) =>
      host.columnController.previewMove(colId, toIndex, pinned),
    onMoveColumn: (colId, toIndex, pinned) =>
      host.withSource('ui', () => host.api.moveColumn(colId, toIndex, pinned)),
    isPinningCollapsed: () => host.columnController.isPinningCollapsed(),
    onPinColumn: (colId, pinned) =>
      host.withSource('ui', () => host.api.setColumnPinned(colId, pinned)),
    onAutoSizeColumn: (colId) => host.withSource('ui', () => host.api.autoSizeColumn(colId)),
    onSizeColumnsToFit: () => host.api.sizeColumnsToFit(),
    canRowGroup: () => !host.options.treeData && host.rowModel.getMode() === 'clientSide',
    canPivot: () =>
      host.pivot.isAvailable() &&
      !host.options.treeData &&
      host.rowModel.getMode() === 'clientSide',
    getRowGroupColumnIds: () => host.columnController.getRowGroupColumnIds(),
    onSetRowGroupColumns: (colIds) => host.api.setRowGroupColumns(colIds),
    getPivotColumnIds: () => host.columnController.getPivotColumnIds(),
    onSetPivotColumns: (colIds) => host.api.setPivotColumns(colIds),
    onSetPivotMode: (pivotMode) => host.api.setPivotMode(pivotMode),
  };
}

/**
 * What the module's core half gives: what its renderer half reads. Written once for every row
 * type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface ColumnMenuCore extends CoreFeature<any> {
  grid: ColumnMenuGridPort<unknown>;
}

/**
 * The column menu: pass it to `createGridCore` to get the header cells' column menu (with the
 * `columnMenuInsights` summary) and the `columnChooser` toolbar button. `createGrid` always
 * has it.
 */
export const columnMenuModule: AnyRowGridModule<ColumnMenuCore> = {
  id: 'columnMenu',
  optionKeys: ['columnChooser', 'columnMenuInsights'],
  core: (host) => ({ grid: columnMenuGridPort(host) }),
  renderer: (host, core) => {
    let menus: ColumnMenus<unknown> | null = null;
    /**
     * The chooser and the menus, built when one first opens: by then every module is set up,
     * so the bar whose items the column menu leaves to it while it shows (the group bar) is
     * known.
     */
    const columnMenus = (): ColumnMenus<unknown> => {
      if (menus) return menus;
      const groupBar = host.columnMenuTakeoverSlot();
      menus = new ColumnMenus<unknown>(host, {
        ...core.grid,
        popoverHost: host.popoverHost,
        headerCellFor: (colId) => host.headerCellFor(colId),
        openFilterPopover: (col, trigger, returnTo) =>
          host.openFilterPopover(col, trigger, returnTo),
        hasFilterPopover: () => host.hasFilterPopover(),
        ...(groupBar ? { groupBarView: groupBar } : {}),
        getGroupBar: () => groupBar?.columnMenuTakeover?.() ?? null,
      });
      return menus;
    };
    return {
      columnMenu: {
        createButton: (col, accessibleName) => {
          const menuBtn = document.createElement('button');
          menuBtn.type = 'button';
          menuBtn.className = 'st-header-icon-btn st-menu-btn';
          menuBtn.tabIndex = -1;
          menuBtn.setAttribute('aria-label', host.t('columnActions', { column: accessibleName }));
          menuBtn.setAttribute('aria-haspopup', 'menu');
          menuBtn.replaceChildren(svgIcon(MENU_ICON));
          menuBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            columnMenus().openColumnMenu(menuBtn, col);
          });
          return menuBtn;
        },
        openColumnMenu: (trigger, col, returnTo) =>
          columnMenus().openColumnMenu(trigger, col, returnTo),
      },
      columnChooser: {
        isEnabled: () => core.grid.isChooserEnabled(),
        createButton: () => {
          const chooserBtn = document.createElement('button');
          chooserBtn.type = 'button';
          chooserBtn.className = 'st-toolbar-btn st-column-chooser-btn';
          chooserBtn.textContent = host.t('columns');
          chooserBtn.setAttribute('aria-haspopup', 'dialog');
          chooserBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            columnMenus().openChooser(chooserBtn);
          });
          return chooserBtn;
        },
      },
    };
  },
};
