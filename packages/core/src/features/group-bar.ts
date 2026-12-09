import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { type GroupBarDeps, GroupBarView } from '../renderer/group-bar-view.js';

/**
 * The group bar as an opt-in module (`groupBarModule`, option `rowGroupPanelShow`): the bar
 * under the toolbar with the row group columns as chips to add and remove, and, while it
 * shows, the column menu's group items of the other columns left to it. With `pivotModule`
 * too, `pivotPanelShow` adds the pivot switch and the pivot columns and values. This file is
 * the only one that imports the bar's view, so a grid created without the module leaves it out
 * of the bundle. Row grouping itself, and the column menu's Group by items, stay in the core.
 */

/** What the bar reads and changes of the grid: GroupBarDeps but for what the renderer gives. */
export type GroupBarGridPort<TData> = Omit<
  GroupBarDeps<TData>,
  'el' | 'popoverHost' | 'isCardMode'
>;

/** What the group bar reads and calls on the grid core. */
export type GroupBarHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'api' | 'columnController' | 'rowModel'
>;

/** The group bar's view of the grid core. */
export function groupBarGridPort<TData>(host: GroupBarHost<TData>): GroupBarGridPort<TData> {
  return {
    getGroupBar: () => {
      if (host.options.treeData || host.rowModel.getMode() !== 'clientSide') return null;
      const rowsShow = host.options.rowGroupPanelShow ?? 'never';
      // Without the pivot module the grid's options leave pivotPanelShow and pivotMode out
      const pivotShow = host.options.pivotPanelShow ?? 'never';
      const pivot =
        pivotShow === 'always' || (pivotShow === 'onlyWhenPivoting' && !!host.options.pivotMode);
      const rows =
        pivot ||
        rowsShow === 'always' ||
        (rowsShow === 'onlyWhenGrouping' &&
          host.columnController.getRowGroupColumnIds().length > 0);
      return rows ? { rows, pivot } : null;
    },
    isPivotMode: () => Boolean(host.options.pivotMode),
    getRowGroupColumnIds: () => host.columnController.getRowGroupColumnIds(),
    getPivotColumnIds: () => host.columnController.getPivotColumnIds(),
    onSetRowGroupColumns: (colIds) => host.api.setRowGroupColumns(colIds),
    onSetPivotColumns: (colIds) => host.api.setPivotColumns(colIds),
    onSetPivotMode: (pivotMode) => host.api.setPivotMode(pivotMode),
    onSetColumnAggFunc: (colId, aggFunc) => host.api.setColumnAggFunc(colId, aggFunc),
    getAllColumns: () => host.columnController.getAllColumns(),
  };
}

/**
 * What the module's core half gives: what its renderer half reads. Written once for every row
 * type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface GroupBarCore extends CoreFeature<any> {
  grid: GroupBarGridPort<unknown>;
}

/**
 * The group bar: pass it to `createGridCore` to get the bar of `rowGroupPanelShow` (and, with
 * `pivotModule`, of `pivotPanelShow`). `createGrid` always has it.
 */
export const groupBarModule: AnyRowGridModule<GroupBarCore> = {
  id: 'groupBar',
  optionKeys: ['rowGroupPanelShow'],
  core: (host) => ({ grid: groupBarGridPort(host) }),
  renderer: (host, core) => {
    const el = document.createElement('div');
    el.className = 'st-group-bar';
    el.setAttribute('role', 'group');
    el.hidden = true;
    const view = new GroupBarView<unknown>(host, {
      ...core.grid,
      el,
      popoverHost: host.popoverHost,
      isCardMode: () => host.isCardMode(),
    });
    return {
      toolbarSlot: {
        el,
        render: () => view.render(),
        // While the bar shows, the column menu leaves the other columns' items to it
        columnMenuTakeover: () => core.grid.getGroupBar(),
      },
    };
  },
};
