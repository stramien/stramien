import type {
  ContextMenuBuiltInItem,
  ContextMenuItemDef,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { getRawCellValue } from '../pipeline/filter-engine.js';
import {
  type ContextMenuDeps,
  ContextMenuView,
  createContextMenuEl,
} from '../renderer/context-menu-view.js';
import { contextMenuKeyHandler } from '../renderer/keyboard-controller.js';

/**
 * The context menu as an opt-in module (`contextMenuModule`, options `contextMenu`,
 * `getContextMenuItems` and `onCellContextMenu`): the grid's menu on a body cell, opened by a
 * right-click, the context menu key or Shift+F10, with its built-in items (copy, CSV export and
 * the modules' items such as the Excel export's), the app's and the plugins' items, and the
 * `cellContextMenu` event. This file is the only one that imports the menu's view, so a grid
 * created without the module leaves it out of the bundle: the browser's own menu shows, as with
 * `contextMenu: false`, and no `cellContextMenu` event fires.
 */

/** What the menu's items are put together from. */
export type ContextMenuItemsHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'api' | 'rowModel' | 'plugins' | 'modules'
>;

/** Items of the context menu for a cell, or `null` for the browser's own menu. */
export function resolveContextMenuItems<TData>(
  host: ContextMenuItemsHost<TData>,
  node: RowNode<TData>,
  colDef: ResolvedColDef<TData, unknown>,
  rowIndex: number,
): ContextMenuItemDef<TData>[] | null {
  const { contextMenu, getContextMenuItems } = host.options;
  const pluginItems =
    contextMenu === false ? [] : host.plugins.collectPluginContextMenuItems(node, colDef, rowIndex);
  if (contextMenu === false || (!contextMenu && !getContextMenuItems && pluginItems.length === 0)) {
    return null;
  }
  const defaultItems: ContextMenuBuiltInItem[] = ['copy', 'copyWithHeaders', 'separator'];
  if (host.rowModel.getMode() === 'clientSide' || host.options.csvExport) {
    defaultItems.push('exportCsv');
  }
  defaultItems.push(...host.modules.defaultContextMenuItems());
  const api = host.api;
  const items: ContextMenuItemDef<TData>[] | null | undefined = getContextMenuItems
    ? getContextMenuItems({
        api,
        node,
        data: node.data,
        colDef,
        value: getRawCellValue(node, colDef, api),
        rowIndex,
        defaultItems: [...defaultItems],
      })
    : defaultItems;
  // A handler that returns no items asks for no menu on this cell: plugins don't add one
  if (!items || items.length === 0) return null;
  if (pluginItems.length === 0) return items;
  // Plugin items come last, whatever the handler did with `defaultItems`
  return items.at(-1) === 'separator'
    ? [...items, ...pluginItems]
    : [...items, 'separator', ...pluginItems];
}

/** What the menu reads and asks of the grid core: ContextMenuDeps but for what the renderer gives. */
export type ContextMenuGridPort<TData> = Omit<
  ContextMenuDeps<TData>,
  'el' | 'bodyViewportEl' | 'closePopover' | 'focusGridCell' | 'runExport' | 'builtIn'
>;

/** What the menu's view of the grid core reads and calls. */
export type ContextMenuGridHost<TData> = ContextMenuItemsHost<TData> &
  Pick<CoreModuleHost<TData>, 'columnController' | 'clipboard' | 'cellRange' | 'emit'>;

/** The menu's view of the grid core. */
export function contextMenuGridPort<TData>(
  host: ContextMenuGridHost<TData>,
): ContextMenuGridPort<TData> {
  return {
    getContextMenuItems: (node, colDef, rowIndex) =>
      resolveContextMenuItems(host, node, colDef, rowIndex),
    onCellContextMenu: (node, colDef, rowIndex, event) => {
      const payload = {
        api: host.api,
        node,
        data: node.data,
        colDef,
        value: getRawCellValue(node, colDef, host.api),
        rowIndex,
        event,
      };
      host.emit('cellContextMenu', payload);
    },
    onContextMenuCopy: (rowIndex, colIndex, withHeaders) =>
      host.clipboard.handleCopy(rowIndex, colIndex, { fromMenu: true, withHeaders }),
    isExportOnlySelected: () => {
      const cfg = host.options.csvExport;
      return typeof cfg === 'object' && cfg !== null && Boolean(cfg.onlySelected);
    },
    getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getAllColumns: () => host.columnController.getAllColumns(),
    // The block is set once every core half is set up: read when the menu opens
    getCellRangeBounds: () => host.cellRange?.getBounds() ?? null,
    onClearCellRange: () => host.cellRange?.set(null) ?? false,
    getApi: () => host.api,
  };
}

/**
 * What the module's core half gives: what its renderer half reads. Written once for every row
 * type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface ContextMenuCore extends CoreFeature<any> {
  grid: ContextMenuGridPort<unknown>;
}

/**
 * The context menu: pass it to `createGridCore` to get the grid's menu on body cells
 * (`contextMenu`, `getContextMenuItems`, plugins' items) and the `cellContextMenu` event.
 * Together with `excelExportModule` the menu offers the Excel export. `createGrid` always has
 * it.
 */
export const contextMenuModule: AnyRowGridModule<ContextMenuCore> = {
  id: 'contextMenu',
  optionKeys: ['contextMenu', 'getContextMenuItems', 'onCellContextMenu'],
  core: (host) => ({ grid: contextMenuGridPort(host) }),
  renderer: (host, core) => {
    const el = createContextMenuEl();
    const view = new ContextMenuView<unknown>(host, {
      ...core.grid,
      el,
      bodyViewportEl: host.bodyViewportEl,
      closePopover: () => host.popoverHost.close(),
      focusGridCell: (pos, preventScroll) => host.focusGridCell(pos, preventScroll),
      runExport: () => host.runCsvExport(),
      builtIn: (item) => host.contextMenuBuiltIn(item),
    });
    return {
      popupEl: el,
      bodyContextMenu: (event) => view.handleBodyContextMenu(event),
      keyHandlers: [contextMenuKeyHandler((target, event) => view.openFromKey(target, event))],
      closeContextMenu: () => view.close(false),
    };
  },
};
