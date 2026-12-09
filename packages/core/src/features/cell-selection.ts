import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { CellRangeParams, CellRangeSummary, GridApi, ResolvedColDef } from '../api/types.js';
import { CellRangeController } from '../core/cell-range-controller.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { CellRangeView } from '../renderer/cell-range-view.js';
import type { KeyHandler, NavSelection } from '../renderer/keyboard-controller.js';

/**
 * Cell selection as an opt-in module (`cellSelectionModule`, options `cellSelection` and
 * `cellSelectionSummary`): selecting blocks of body cells with the mouse (drag, Shift+click,
 * row numbers) and the keyboard (Shift+navigation, Escape), pasting into them, the drawn block,
 * the summary in the status strip under the rows, the `cellSelectionChanged` event and the api
 * methods `getCellRange`, `setCellRange` and `getCellRangeSummary`. This file is the only one
 * that imports the block's controller and view, so a grid created without the module leaves
 * them out of the bundle. Copy and paste stay in the core: without a block, a copy takes the
 * selected rows or the focused cell. The fill handle is a module of its own on top
 * (features/fill-handle.ts).
 */

/** The `GridApi` methods {@link cellSelectionApi} builds. */
export const CELL_SELECTION_API_KEYS = [
  'getCellRange',
  'getCellRangeSummary',
  'setCellRange',
] as const satisfies readonly (keyof GridApi)[];

export type CellSelectionApiKey = (typeof CELL_SELECTION_API_KEYS)[number];

/** What the cell range api reads and calls: the displayed rows and columns, and the block. */
export type CellSelectionApiHost<TData> = Pick<
  CoreModuleHost<TData>,
  'columnController' | 'rowModel'
> & {
  range: CellRangeController<TData>;
};

/** The api methods of cell selection, which the module's core half contributes. */
export function cellSelectionApi<TData>(
  host: CellSelectionApiHost<TData>,
): Pick<GridApi<TData>, CellSelectionApiKey> {
  return {
    getCellRange: () => host.range.getRange(),
    getCellRangeSummary: () => host.range.computeSummary(),

    setCellRange: (range: CellRangeParams | null) => {
      if (!range) {
        host.range.set(null);
        return;
      }
      const flat = host.columnController.getDisplayedColumnsFlat();
      const startCol = flat.findIndex((c) => c.colId === range.startColId);
      const endCol = flat.findIndex((c) => c.colId === range.endColId);
      const rowCount = host.rowModel.getDisplayedNodes().length;
      if (startCol === -1 || endCol === -1 || rowCount === 0) return;
      const clampRow = (r: number) => Math.max(0, Math.min(rowCount - 1, r));
      host.range.set(
        { rowIndex: clampRow(range.startRowIndex), colIndex: startCol },
        { rowIndex: clampRow(range.endRowIndex), colIndex: endCol },
      );
    },
  };
}

/** What the block's view reads and asks of the grid core, besides the block itself. */
export interface CellSelectionGridPort<TData> {
  /** Whether `cellSelection` is set. */
  isEnabled(): boolean;
  /** Whether clicking a row number selects the row's cells (`rowNumbers`). */
  isRowNumberCellSelection(): boolean;
  getDisplayedColumnsFlat(): ResolvedColDef<TData, unknown>[];
  /** Totals of the selected block of cells, or null for no summary bar. */
  getCellRangeSummary(): CellRangeSummary | null;
  /** Pastes clipboard text into the block, or from the focused cell (the core's paste). */
  pasteCells(text: string, focused: GridFocusPosition | null): void;
}

/** What the module's view port reads and calls on the grid core. */
export type CellSelectionGridHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'columnController' | 'clipboard'
>;

/** The block's view of the grid core. */
export function cellSelectionGridPort<TData>(
  host: CellSelectionGridHost<TData>,
  range: CellRangeController<TData>,
): CellSelectionGridPort<TData> {
  return {
    isEnabled: () => Boolean(host.options.cellSelection),
    isRowNumberCellSelection: () => {
      const cfg = host.options.rowNumbers;
      return Boolean(cfg) && !(typeof cfg === 'object' && cfg.suppressCellSelectionIntegration);
    },
    getDisplayedColumnsFlat: () => host.columnController.getDisplayedColumnsFlat(),
    getCellRangeSummary: () =>
      host.options.cellSelectionSummary === false ? null : range.computeSummary(),
    pasteCells: (text, focused) => host.clipboard.handlePaste(text, focused),
  };
}

/** The keys whose navigation a cell selection takes part in (see NavSelection). */
const NAV_SELECTION_KEYS = new Set([
  'ArrowRight',
  'ArrowLeft',
  'ArrowDown',
  'ArrowUp',
  'Home',
  'End',
  'Escape',
]);

/**
 * What the block does while the grid's own navigation moves focus: Shift+navigation in the
 * body extends it, plain navigation collapses it onto the focused cell (or clears it in the
 * header), Escape clears a block of two or more cells.
 */
export function cellRangeNavSelection(
  range: Pick<CellRangeController<unknown>, 'getBounds' | 'set'>,
  isCellSelectionOn: () => boolean,
): NavSelection {
  return {
    onExtendSelection: (from, to) => {
      if (!isCellSelectionOn()) return false;
      const anchor = range.getBounds()?.anchor ?? from;
      range.set(anchor, to);
      return true;
    },
    onMoveSelection: (to) => {
      if (!isCellSelectionOn()) return;
      if (to.rowIndex >= 0) range.set(to, to);
      else range.set(null);
    },
    onClearSelection: () => {
      const b = range.getBounds();
      if (!b || (b.top === b.bottom && b.left === b.right)) return false;
      return range.set(null);
    },
  };
}

/**
 * The range keys as a step of the keydown chain: for the keys a cell selection takes part in,
 * it runs the grid's own navigation with the block's part in it and takes the key, so the
 * navigation runs once, as it would without the step. It comes last in the chain (its id is
 * not in KEY_HANDLER_ORDER), right before the navigation it runs.
 */
export function cellRangeKeyHandler(
  navigate: (event: KeyboardEvent, selection: NavSelection) => void,
  selection: NavSelection,
): KeyHandler {
  return {
    id: 'cell-range',
    handle: (event) => {
      if (!NAV_SELECTION_KEYS.has(event.key)) return false;
      navigate(event, selection);
      return true;
    },
  };
}

/**
 * What the module's core half gives: the block the core reads (CoreFeature.cellRange) and what
 * its renderer half reads. Written once for every row type, like the module (see
 * AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface CellSelectionCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, CellSelectionApiKey>;
  cellRange: CellRangeController<unknown>;
  grid: CellSelectionGridPort<unknown>;
}

/**
 * Cell selection: pass it to `createGridCore` to get `cellSelection` (blocks of cells, their
 * paste and the `cellSelectionSummary` strip) and the cell range api methods. Add
 * `fillHandleModule` for the fill handle. `createGrid` always has it.
 */
export const cellSelectionModule: AnyRowGridModule<CellSelectionCore> = {
  id: 'cellSelection',
  optionKeys: ['cellSelection', 'cellSelectionSummary'],
  core: (host) => {
    const range = new CellRangeController({
      options: () => host.options,
      getApi: () => host.api,
      getView: () => host.renderer,
      t: host.t,
      getDisplayedRows: () => host.rowModel.getDisplayedNodes(),
      getDisplayedColumns: () => host.columnController.getDisplayedColumnsFlat(),
      emitCellSelectionChanged: (payload) => host.emit('cellSelectionChanged', payload),
    });
    return {
      api: cellSelectionApi({
        columnController: host.columnController,
        rowModel: host.rowModel,
        range,
      }),
      cellRange: range,
      grid: cellSelectionGridPort(host, range),
    };
  },
  renderer: (host, core) => {
    const range = core.cellRange;
    // Strip below the rows (above the pagination footer) that holds the selection summary, so
    // it never covers a cell. Shown while the summary is on, empty or not, so the body does
    // not change height when a block is selected. Outside the grid surface, whose children
    // are rows.
    const statusStripEl = document.createElement('div');
    statusStripEl.className = 'st-status-strip';
    statusStripEl.hidden = true;
    const view = new CellRangeView<unknown>(host, {
      isCellSelectionEnabled: () => core.grid.isEnabled(),
      getCellRangeBounds: () => range.getBounds(),
      onSetCellRange: (anchor, focus) => range.set(anchor, focus),
      isRowNumberCellSelection: () => core.grid.isRowNumberCellSelection(),
      getDisplayedColumnsFlat: () => core.grid.getDisplayedColumnsFlat(),
      getCellRangeSummary: () => core.grid.getCellRangeSummary(),
      onPasteCells: (text, focused) => core.grid.pasteCells(text, focused),
      bodyViewportEl: host.bodyViewportEl,
      statusStripEl,
      rowPool: host.rowPool,
      isCardMode: () => host.isCardMode(),
      bodyCellPosition: (target) => host.bodyCellPosition(target),
      suppressNextRowClick: () => host.suppressNextRowClick(),
    });
    // No other listener of the grid shares the targets and events of these (mousedown and
    // mouseover on the body, mouseup on the document, paste on the root), so attaching them
    // here, before the body's views exist, keeps the order events reach listeners in
    view.attachListeners();
    const selection = cellRangeNavSelection(range, () => view.isCellSelectionOn());
    return {
      keyHandlers: [cellRangeKeyHandler((event, sel) => host.navigate(event, sel), selection)],
      footerSlot: {
        el: statusStripEl,
        // Shows the status strip while it can hold a selection summary
        render: () => {
          const on = view.isCellSelectionOn() && range.isSummaryEnabled();
          if (statusStripEl.hidden === !on) return;
          statusStripEl.hidden = !on;
          if (on) view.scheduleRangeSummary();
        },
      },
      syncCellRange: () => view.syncCellRange(),
      isMultiselectable: () => view.isCellSelectionOn(),
      destroy: () => view.cancelRangeSummary(),
    };
  },
};
