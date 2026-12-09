import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type {
  ColumnDefItem,
  ContextMenuBuiltInItem,
  GridApi,
  GridOptions,
  MountedComponentHandle,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import type { ColumnZones } from '../columns/column-controller.js';
import type { CheckboxCellPort } from '../renderer/checkbox-cells.js';
import type { ExportControl, ExportStatusPort } from '../renderer/export-controls.js';
import type { HeaderControlRole } from '../renderer/header-controls.js';
import type { HeaderFilterSlot, HeaderMenuSlot } from '../renderer/header-view.js';
import {
  type KeyHandler,
  type NavSelection,
  orderKeyHandlers,
} from '../renderer/keyboard-controller.js';
import type { PopoverHost } from '../renderer/popover-host.js';
import type {
  CellEditorSlot,
  DetailRowEntry,
  RowDecorator,
  RowDetailHook,
  RowLayoutHook,
} from '../renderer/render-types.js';
import type { RendererContext } from '../renderer/renderer-context.js';
import type {
  ColumnChooserSlot,
  FilterPanelToggleSlot,
  FindBoxSlot,
  LayoutToggleSlot,
  ToolbarSlot,
} from '../renderer/toolbar-view.js';
import type { VirtualHeightIndex } from '../renderer/virtual-height-index.js';
import type { CellRangePort } from './cell-range-port.js';
import type { FindPort } from './find-port.js';
import type { GridCoreInternals } from './grid-core-internals.js';
import type { PluginHostController } from './plugin-host.js';
import type { ServerSidePort } from './server-side-port.js';

/**
 * The internal module system that makes optional features opt-in (finding C77).
 *
 * A module is one optional feature: a plain object with an id, the modules it needs, the
 * options that are its own, and a factory for each half of the grid it touches. The core half
 * runs on the grid core (`GridCore`), the renderer half on its `DomRenderer`. Neither the core
 * nor the renderer imports a feature: `GridCore` gets its modules as an explicit constructor
 * argument, and `createGrid` (core/create-grid.ts) passes every module there is
 * (features/all.ts). Registration is never a side effect of importing a file, because the
 * package declares only its CSS as having side effects and bundlers drop bare imports.
 *
 * Modules are internal and separate from the public `GridPlugin`: a plugin sees the public
 * api only, while a module plugs into the grid's own hook lists. Their setup and destroy are
 * isolated the way the plugin host isolates a plugin's hooks: a module that throws is logged
 * and the grid goes on without it.
 */

/** A `GridOptions` key. A module lists the options that are its own (see GridModule.optionKeys). */
export type OptionKey = keyof GridOptions<unknown>;

/**
 * A built-in context menu item that a module renders (the Excel export's `'exportExcel'`, see
 * RendererFeature.contextMenuBuiltIns). Without the module the menu leaves the item out.
 */
export interface ContextMenuBuiltIn {
  /** The item's text, read each time the menu opens. */
  label(): string;
  /** Runs the item; the menu has closed. */
  run(): void;
}

/**
 * What a module's core half may use of the grid core. The core passes itself, so the members
 * are live: `options` is the current options object after an `updateOptions`. The core half is
 * set up before the api is built, so read `api` when a hook runs, not during setup. `exporter`
 * gives the rows and columns every export writes, and saves a file. `pivot` is the core's
 * pivot state (whether pivot mode is in effect, and the flag that a recompute changed the
 * columns); `hierarchy` brings row grouping up to date after a change of pivot mode.
 * `renderer` draws a change of the cell range and announces it; `clipboard` pastes and `edit`
 * writes cell values (one undo step each). `cellRange` is the selected block of cells that a
 * module gives (see CoreFeature.cellRange), null without one; it is set once every core half
 * is set up, so read it when a hook runs. `sortModel` and `filterModel` are the current models,
 * `withSource` gives the events of a change made from the grid's own controls the `'ui'`
 * source, and `computeColumnInsights` is `api.getColumnInsights`. `plugins` gives the items
 * the plugins add to the context menu, and `modules` the built-in items the modules add to its
 * default items (see CoreFeature.defaultContextMenuItems). `layout` is the grid's layout
 * (`layout`, or the user's choice), which the card layout module reads and sets; `renderer`
 * also renders the whole grid after it changed. `hasActiveFilter` and `externalFilterOn` say
 * whether a filter hides rows now (the row drag module blocks managed dragging then).
 * `expandedRowIds` are the master rows whose detail panel is open, which the master-detail
 * module reads and changes (the core forgets the rows that left the data); `renderer` renders
 * the body after they changed. The server-side module asks its datasource for rows with the
 * current `sortModel`, `filterModel` and `quickFilterText`, takes them into `rowModel` with the
 * selected ids (`selectionController`), sets `loading` and `errorMessage` and shows them
 * through `renderer` (the loading states, the load-more row, the rows), clears `undoRedoStack`
 * for rows it replaced, syncs the selection, the inferred columns and the row number width
 * after rows came in, lets `rowsNearEnd` fire again, and stops once the grid is `destroyed`;
 * its `setServerSideDatasource` also resets the page (`resetPage`, `currentPageSize`). Its api
 * methods reach its rows through `serverSide`, the grid's port, which it gives (see
 * CoreFeature.serverSide; set once every core half is set up, so read it when a hook runs).
 * The pagination module's pager reads the page from `rowModel` and its page sizes from
 * `options`, and turns the page through `api`. The filter panel module counts the rows of each
 * checkbox value with the app's external filter (`getExternalFilter`), the `filterModel` and
 * the `quickFilterText`. The column inference module samples the rows (`rowModel`, else the
 * `options`' `rowData`).
 */
export type CoreModuleHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'options'
  | 'api'
  | 't'
  | 'exporter'
  | 'columnController'
  | 'rowModel'
  | 'hierarchy'
  | 'pivot'
  | 'clipboard'
  | 'edit'
  | 'cellRange'
  | 'layout'
  | 'sortModel'
  | 'filterModel'
  | 'hasActiveFilter'
  | 'externalFilterOn'
  | 'expandedRowIds'
  | 'quickFilterText'
  | 'selectionController'
  | 'undoRedoStack'
  | 'loading'
  | 'errorMessage'
  | 'destroyed'
  | 'rowsNearEnd'
  | 'serverSide'
  | 'withSource'
  | 'computeColumnInsights'
  | 'resetPage'
  | 'currentPageSize'
  | 'getExternalFilter'
  | 'syncSelectionAndExpansion'
  | 'syncInferredColumns'
  | 'syncRowNumberWidth'
  | 'recomputeAndRender'
  | 'emit'
  | 'emitStateChanged'
  | 'emitModelUpdated'
> & {
  readonly renderer: Pick<
    GridCoreInternals<TData>['renderer'],
    | 'syncCellRange'
    | 'announce'
    | 'renderAll'
    | 'renderBody'
    | 'renderDataUpdate'
    | 'setLoadingState'
    | 'setLoadingMore'
    | 'setLoadMoreError'
    | 'resetBodyScroll'
    | 'scheduleVisibleEndCheck'
  >;
  readonly plugins: Pick<PluginHostController<TData>, 'collectPluginContextMenuItems'>;
  readonly modules: Pick<ModuleRegistry<TData>, 'defaultContextMenuItems'>;
};

/**
 * A pipeline stage that generates columns from the rows, during the tree build: pivot mode's
 * columns. The core runs it only while pivot mode is in effect; a grid whose modules give no
 * such stage never pivots.
 */
export interface ResolveColumnsStage<TData> {
  /** Generates the columns from the filtered rows and puts them in the column controller. */
  resolve(rows: RowNode<TData>[]): void;
  /** Forgets the generated columns: the next build starts from fresh ones. */
  reset(): void;
  /** What the last build made (null after a reset or destroy). Tests read it. */
  readonly build: unknown;
}

/**
 * A pipeline stage that runs after the rows were recomputed and selection and the cell range
 * brought up to date, right before they render: find counts its matches again. Both modes of
 * the pipeline run it at that place; the expansion shortcut (reflattenExpansion) does not, as
 * it leaves every row and column as it was.
 */
export interface AfterRecomputeStage {
  /**
   * The rows were recomputed. `'full'`: the columns or formats may have changed too, so every
   * row is looked at again; `'data'`: only the rows a transaction marked dirty, when one did.
   */
  run(mode: 'full' | 'data'): void;
  /**
   * A transaction is about to recompute: the next data run looks at only these rows again and
   * keeps what it knew of the others.
   */
  markDirty(ids: ReadonlySet<string>): void;
  /**
   * The transaction's recompute is over (it may have thrown): when no run looked at its rows,
   * what the stage knew of them is stale.
   */
  settleDirty(): void;
}

/**
 * Columns picked from the data for a grid without `columnDefs` (the column inference module).
 * The core applies them (GridCore.resolveColumnDefs and syncInferredColumns); without a
 * module that gives this, such a grid shows no columns.
 */
export interface ColumnInferencePort<TData> {
  /**
   * The column definitions picked from the current data. While the data has the same fields
   * and types, the same array as `current`, so the user's widths and order stay.
   */
  resolve(): ColumnDefItem<TData>[];
  /** What `resolve` returned last (null before the first call and after a reset). */
  readonly current: ColumnDefItem<TData>[] | null;
  /** The grid has `columnDefs`: the next `resolve` picks the columns afresh. */
  reset(): void;
}

/** The stages of the client-side row pipeline a module's core half adds. */
export interface CorePipelineStages<TData> {
  /** Generates pivot mode's columns during the tree build (see ResolveColumnsStage). */
  resolveColumns?: ResolveColumnsStage<TData>;
  /** Runs after each recompute, before the rows render (see AfterRecomputeStage). */
  afterRecompute?: AfterRecomputeStage;
}

/**
 * What a module's core half gives the grid core.
 *
 * Wired so far: api methods, the `resolveColumns` and `afterRecompute` pipeline stages, the
 * selected block of cells, find, the server-side rows, the column inference, default context
 * menu items and `destroy`. Other hook kinds
 * are each added here by the first step that moves a feature needing them, together with the
 * code that runs them, so no field exists that the core would silently ignore.
 */
export interface CoreFeature<TData> {
  /**
   * `GridApi` methods this module builds. Each must be listed in MODULE_METHODS
   * (missing-features.ts), so a grid without the module answers it with a stub. They are
   * guarded like the core's own methods (see guardApi).
   */
  api?: Partial<GridApi<TData>>;
  /**
   * Stages of the client-side row pipeline. Of `resolveColumns` the first module's stage runs;
   * every module's `afterRecompute` stage runs, in setup order.
   */
  pipeline?: CorePipelineStages<TData>;
  /**
   * The selected block of body cells (`cellSelection`), which the core's copy, paste, context
   * menu, paging, recompute and `updateOptions` read and clear (see GridCore.cellRange). The
   * first module's block is the grid's.
   */
  cellRange?: CellRangePort;
  /**
   * Find (`find`, `findSearchValue`), which the core's option handling, `refreshCells` and the
   * ticking columns call (see GridCore.find). The first module's find is the grid's.
   */
  find?: FindPort;
  /**
   * The server-side rows (`rowModelType: 'serverSide'`, `serverSideDatasource`), which the
   * core's option handling, api methods, near-end check and destroy call (see
   * GridCore.serverSide). The first module's rows are the grid's.
   */
  serverSide?: ServerSidePort;
  /**
   * The columns of a grid without `columnDefs`, picked from the data (`inferColumns`), which
   * the core's column definitions, recompute, `updateOptions` and `resetState` read (see
   * GridCore.resolveColumnDefs). The first module's inference is the grid's.
   */
  columnInference?: ColumnInferencePort<TData>;
  /**
   * Built-in items this module adds to the context menu's default items, after the core's own
   * (read each time the menu opens). The renderer half renders them (see
   * RendererFeature.contextMenuBuiltIns). Only the context menu module reads them, so without
   * it they show nowhere.
   */
  defaultContextMenuItems?(): readonly ContextMenuBuiltInItem[];
  /** Runs when the grid is destroyed, in the reverse of setup order. */
  destroy?(): void;
}

/**
 * What a module's renderer half may use of the renderer: the grid's root element, its text,
 * its live region, its lifetime and the ownership checks that keep it out of nested grids,
 * the anchor name its popovers position by, the shared popover, whether rows show as cards,
 * the toolbar's export status that an export control reports to, the grid's surface, the body:
 * its element, its rendered rows and cells, its row offsets and scroll, the height index fed
 * again after a detail panel changed size, the guarded destroy of a mounted component, the
 * rebuild after a layout switch, the cell under a pointer, the row click a gesture swallows, the pointer
 * gestures that destroy cancels, focus, the body's tab stop and the grid's own keyboard
 * navigation, scrolling a column into view, and what the menus open or run: the header cells, the filter, the CSV
 * export, the modules' context menu items and the bar that takes over column menu items. The
 * filter modules also get the element the grid was created in, the set filter value labels,
 * the live region and the element beside the surface (the filter panel's), the whole grid's
 * render and its width change, the header rows' count and focus, and the other filter
 * modules' controls (the filter popover, the floating filter of a column). The cell editing
 * module also gets the body's center zone, a cell's content rendered again, a row rendered
 * outside the virtual window, spanned cells, the cells' mounted components and the checkbox
 * cells. The renderer half is set up before the body's views, so call the functions when a
 * hook or listener runs, not during setup.
 */
export type RendererModuleHost<TData> = Pick<
  RendererContext<TData>,
  | 'host'
  | 'rootEl'
  | 't'
  | 'announce'
  | 'setValueLabel'
  | 'signal'
  | 'isDestroyed'
  | 'ownsCell'
  | 'ownQuery'
  | 'anchorName'
  | 'setNavPosition'
  | 'trackGesture'
  | 'safeDestroy'
> & {
  /** The toolbar text confirming the last export (see ExportControls). */
  exportStatus: ExportStatusPort;
  /** The shared popover of the column menu, the filter and the column chooser. */
  popoverHost: Pick<PopoverHost, 'open' | 'close' | 'focusInside'>;
  /**
   * Whether rows show as cards (see RendererFeature.rowLayout; read when a hook runs: the
   * layout is known once every renderer half is set up).
   */
  isCardMode(): boolean;
  /** The grid's surface (`role="grid"`), which holds the header, the body and their bars. */
  surfaceEl: HTMLElement;
  /** The body's scrolling element, which holds the body rows. */
  bodyViewportEl: HTMLElement;
  /** The body's center zone, which scrolls sideways. */
  bodyCenterEl: HTMLElement;
  /** The body's row offsets (the height index; call its functions when a hook runs). */
  heightIndex: Pick<VirtualHeightIndex, 'getCount' | 'findRowAtOffset'>;
  /** How far the rows have scrolled (content offset). */
  getBodyScrollTop(): number;
  /** Whether the page (or a scrolling ancestor) scrolls the rows, not the body. */
  isPageScroll(): boolean;
  /**
   * The rows' layout switched (cards on or off, another variant or number per line): the
   * next render rebuilds the rows for it (their height, their cells).
   */
  onLayoutSwitched(): void;
  /**
   * The rendered body rows, by row id: their index, their elements and their cells, and their
   * detail panel (which the master-detail module mounts and removes).
   */
  rowPool: Pick<ReadonlyMap<string, ModuleRowEntry & DetailRowEntry<TData>>, 'get' | 'values'>;
  /**
   * Feeds the measured row and detail heights into the height index again, anchored at the
   * current scroll position (see RowHeights.syncMeasuredHeightsToIndex).
   */
  syncMeasuredHeightsToIndex(): void;
  /** The rendered body cell of `rowId` and `colId`, or null when it is not rendered. */
  findBodyCell(rowId: string, colId: string): HTMLDivElement | null;
  /**
   * Renders a body cell's content (value, renderer, the modules' cell decorators) again; see
   * BodyCells.populateBodyCellContent.
   */
  populateBodyCellContent(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
  ): void;
  /** Renders the displayed row at `rowIndex` when it is outside the virtual window. */
  ensureRowRendered(rowIndex: number): void;
  /** Whether the cell of `node` at flat column `flatIndex` is covered by a spanning cell. */
  isCellCovered(node: RowNode<TData>, flatIndex: number): boolean;
  /** The components mounted in body cells, by handle key (`rowId` U+0001 `colId`). */
  mountedHandles: Pick<Map<string, MountedComponentHandle>, 'get' | 'delete'>;
  /** Editable boolean cells, which toggle in place (see CheckboxCells). */
  checkboxCells: CheckboxCellPort<TData>;
  /** Makes `target` the body's tab stop (roving tabindex). */
  setOwnTabStop(target: HTMLElement): void;
  /** The display position of this grid's body cell under `target`, or null. */
  bodyCellPosition(target: EventTarget | null): GridFocusPosition | null;
  /** The click that ends this gesture must not select or expand a row. */
  suppressNextRowClick(): void;
  /**
   * The grid's own navigation of a key (arrows, Home/End, Page keys, Enter/F2, Escape),
   * telling `selection` what it does on the way (see KeyboardController.navigate).
   */
  navigate(event: KeyboardEvent, selection: NavSelection): void;
  /** Focuses the body cell at `pos` (`preventScroll`: without scrolling it into view). */
  focusGridCell(pos: GridFocusPosition, preventScroll: boolean): void;
  /**
   * Scrolls the unpinned columns so the column is in view (nothing for a pinned or hidden
   * column). The row is not scrolled.
   */
  scrollColumnIntoView(colId: string): void;
  /** This grid's header cell for a column, if the column is displayed. */
  headerCellFor(colId: string): HTMLElement | null;
  /**
   * Opens the filter of `col` from `trigger`; with `returnTo` focus goes back there when it
   * closes (see FilterPopover.open). Does nothing without the filter popover module (see
   * hasFilterPopover).
   */
  openFilterPopover(
    col: ResolvedColDef<TData, unknown>,
    trigger: HTMLElement,
    returnTo?: HeaderControlRole,
  ): void;
  /** Whether a module gives the column filter that openFilterPopover opens (see filterButton). */
  hasFilterPopover(): boolean;
  /**
   * The modules' header row control of a column (the floating filter's input or select), for
   * focus to return to when the column's filter closes; undefined without one.
   */
  headerRowControlFor(colId: string): HTMLInputElement | HTMLSelectElement | undefined;
  /**
   * Focuses the current `role` control of the header cell of `colId` ('cell': the cell
   * itself); false when the column has no header cell.
   */
  restoreHeaderFocus(colId: string, role: HeaderControlRole): boolean;
  /** Header group rows above the header row (for a header row's aria-rowindex). */
  headerGroupRowCount(): number;
  /** Writes the grid's aria-rowcount again (it counts the header rows that show). */
  updateAriaRowCount(): void;
  /** The grid's live region (the filter drawer leaves it live while the rest is inert). */
  liveRegionEl: HTMLElement;
  /** The row that holds the grid surface and the panel beside it (see MainAreaSlot). */
  mainEl: HTMLElement;
  /** Renders the whole grid (DomRenderer.renderAll). */
  renderAll(): void;
  /** The room the grid surface has changed: the columns' widths follow it. */
  onViewportResize(width: number): void;
  /** Runs the CSV export, as the toolbar button does (see ExportControls.runCsv). */
  runCsvExport(): void;
  /** The modules' rendering of a built-in context menu item, such as `'exportExcel'`. */
  contextMenuBuiltIn(item: string): ContextMenuBuiltIn | undefined;
  /**
   * The modules' bar under the toolbar that takes over column menu items while it shows (the
   * group bar, see ToolbarSlot.columnMenuTakeover), if any.
   */
  columnMenuTakeoverSlot(): ToolbarSlot | undefined;
};

/** A rendered body row as a module's renderer half reads it (see RendererModuleHost.rowPool). */
export interface ModuleRowEntry {
  /** The row's index in the displayed rows. */
  readonly rowIdx: number;
  readonly leftEl: HTMLElement | null;
  readonly centerEl: HTMLElement | null;
  readonly rightEl: HTMLElement | null;
  /** The row's elements in every zone (left, center, right). */
  readonly linkedRows: HTMLElement[];
  readonly cellElsByColId: Map<string, HTMLDivElement>;
}

/**
 * A strip under the rows, above the pagination footer (the status strip of the cell selection
 * summary): its element goes at the end of the grid's root element, outside the grid surface,
 * in module order and before the footer's, and renders after the body when the whole grid
 * renders.
 */
export interface FooterSlot {
  /** The strip's element, created by the module. */
  readonly el: HTMLElement;
  render(): void;
}

/**
 * The pagination footer (the pagination module's pager): the row range, the page-size selector
 * and the page buttons. Its element goes after the modules' footer strips, whichever module
 * gives them, as the last strip of the grid's root element before its popups. It renders after
 * those strips when the whole grid renders, and on its own after a data update and whenever
 * the page or the page size changes (DomRenderer.renderPagination).
 */
export interface PagerSlot extends FooterSlot {
  /**
   * Builds the footer again on the next render (its labels are built once), e.g. after the
   * `localeText` changed (DomRenderer.resetStaticChrome).
   */
  reset(): void;
}

/**
 * A row of the header under the header row (the floating filters): its element goes right
 * after the header row, in the header stack above the pinned top rows. It renders after the
 * header when the whole grid renders and on every data update (DomRenderer.renderFloatingFilters).
 */
export interface HeaderRowSlot<TData> {
  /** The row's element, created by the module. */
  readonly el: HTMLElement;
  /**
   * Its center zone, which scrolls sideways with the body; when the browser scrolls it by
   * itself (a focused input), the body follows (see ColumnWindowController).
   */
  readonly centerEl: HTMLElement;
  /** Rows it adds to aria-rowcount: 1 while it shows, else 0. */
  readonly rowCount: number;
  render(): void;
  /**
   * The columns' widths changed without a render (a resize): its cells and its center zone
   * (`centerWidth` wide) follow them (DomRenderer.updateColumnWidthsOnly).
   */
  syncColumnWidths(zones: ColumnZones<TData>, centerWidth: number): void;
  /** Its control of a column (the floating filter's input or select), if it has one. */
  controlFor(colId: string): HTMLInputElement | HTMLSelectElement | undefined;
}

/**
 * A panel beside the grid surface (the filter panel), in the row that holds the surface
 * (RendererModuleHost.mainEl); the module places its element itself. `sync` runs at the start
 * of every render of the whole grid and of every data update, and when the grid's width
 * changes; `relabel` after the `localeText` changed (DomRenderer.resetStaticChrome).
 */
export interface MainAreaSlot {
  sync(): void;
  relabel(): void;
}

/**
 * What a module's renderer half gives the renderer.
 *
 * Wired so far: key handlers, an export control, toolbar and footer slots, the pagination
 * footer, the cell range sync, a cell decorator, whether cells are multiselectable, context
 * menu built-ins, the body's context menu listener, a popup element and its close, the
 * header's column menu button and filter button, a header row, a panel beside the surface, the
 * toolbar's column chooser button and Filters button, the rows' layout, the toolbar's layout toggle, a row
 * decorator, the rows' detail panels, the toolbar's find box, before- and after-render hooks,
 * the cell editor and `destroy`. Other hook kinds are each added here by the first step that moves a feature
 * needing them.
 */
export interface RendererFeature<TData> {
  /**
   * Steps of the grid's keydown chain. They run with the core's own steps in the fixed order
   * of KEY_HANDLER_ORDER (by id), whichever module gives them.
   */
  keyHandlers?: readonly KeyHandler[];
  /**
   * An export the toolbar offers: its button goes after the CSV button, in module order (see
   * ExportControls).
   */
  exportControl?: ExportControl;
  /**
   * A bar under the toolbar: its element goes right after the toolbar's, in module order, and
   * it renders with the toolbar (see ToolbarSlot).
   */
  toolbarSlot?: ToolbarSlot;
  /** A strip under the rows (see FooterSlot). */
  footerSlot?: FooterSlot;
  /** The pagination footer under the rows and their strips (see PagerSlot). */
  pager?: PagerSlot;
  /**
   * Draws the selected block of cells on the rendered body cells (the block, the fill handle
   * on its corner). Runs after the body renders, after the column window changes and whenever
   * the block or `cellSelection` changes (DomRenderer.syncCellRange), in module order.
   */
  syncCellRange?(): void;
  /**
   * Runs after a body cell's content was built or rebuilt, in module order: marks what the
   * module shows in the cell (find's highlights) or puts back what it keeps there (the fill
   * handle). `rowId` and `colId` name the cell, which may not be in its row yet.
   */
  decorateCell?(cell: HTMLElement, rowId: string, colId: string): void;
  /**
   * Whether more than one cell can be selected at once now (a `cellSelection` block): the
   * grid is then `aria-multiselectable`, as with `rowSelection` `'multiple'`.
   */
  isMultiselectable?(): boolean;
  /**
   * Context menu items this module renders, by built-in item name (such as `'exportExcel'`).
   * Without the module, the menu leaves such an item out; without the context menu module,
   * no menu shows them.
   */
  contextMenuBuiltIns?: Readonly<Partial<Record<ContextMenuBuiltInItem, ContextMenuBuiltIn>>>;
  /**
   * A `contextmenu` event in the body (a right-click, the context menu key). The renderer's
   * listener on the body runs it, in module order, at the place in its listener order where
   * the grid's own context menu listener was.
   */
  bodyContextMenu?(event: MouseEvent): void;
  /**
   * An element the module shows over the grid (the context menu): it goes right after the
   * shared popover's element, at the end of the grid's root element, in module order.
   */
  popupEl?: HTMLElement;
  /**
   * Closes the context menu without moving focus (unless focus was in it): the rows it was
   * opened on scrolled, or the renderer is being destroyed. Runs in module order.
   */
  closeContextMenu?(): void;
  /** The column menu button of the header cells (see HeaderMenuSlot). */
  columnMenu?: HeaderMenuSlot<TData>;
  /**
   * The filter button of the header cells and the column filter it opens, which the column
   * menu and the floating filters open too (see HeaderFilterSlot).
   */
  filterButton?: HeaderFilterSlot<TData>;
  /** A row under the header row (the floating filters; see HeaderRowSlot). */
  headerRow?: HeaderRowSlot<TData>;
  /** A panel beside the grid surface (the filter panel; see MainAreaSlot). */
  mainArea?: MainAreaSlot;
  /** The toolbar's Filters button (see FilterPanelToggleSlot). */
  filterPanelToggle?: FilterPanelToggleSlot;
  /** The toolbar's column chooser button (see ColumnChooserSlot). */
  columnChooser?: ColumnChooserSlot;
  /**
   * How the rows are laid out (cards, the gallery; see RowLayoutHook). The renderer turns it
   * on or off with the grid's width when the whole grid renders, and the body, the row
   * heights, the column window and the keyboard read it. Without one, rows are a table.
   */
  rowLayout?: RowLayoutHook<TData>;
  /** The toolbar's layout toggle (see LayoutToggleSlot). */
  layoutToggle?: LayoutToggleSlot;
  /** The toolbar's find box (see FindBoxSlot). */
  findBox?: FindBoxSlot;
  /**
   * Runs at the start of every render of the whole grid or of its body, in module order:
   * brings what the module derives from the rows and columns up to date with changes that
   * render without a recompute (columns hidden, moved or pinned; server-side rows loaded).
   */
  beforeRender?(): void;
  /**
   * Runs after the body rendered its rows and after the column window changed the rendered
   * cells, after the cell range and the active-cell mark, in module order: draws what the
   * module shows on the rendered cells again (find's highlights).
   */
  afterRender?(): void;
  /**
   * What the module puts in the body rows (`ColDef.rowDrag`'s grip, see RowDecorator): the
   * body cells and the body view run it, in module order.
   */
  rowDecorator?: RowDecorator<TData>;
  /**
   * The detail panels under expanded master rows (see RowDetailHook). The renderer's views run
   * it, and DomRenderer destroys it where it destroyed the master-detail view (after the body's
   * components, so its panels and their observer go first), not with the module's `destroy`.
   */
  rowDetail?: RowDetailHook<TData>;
  /**
   * The cell editor (see CellEditorSlot): the body, the column window, the checkbox cells, the
   * row animation and the keyboard (Enter / F2) use it, and DomRenderer suspends the edit in
   * progress where it is destroyed (after the modules' `destroy`), not with the module's
   * `destroy`. Without one, no cell opens an editor.
   */
  cellEditor?: CellEditorSlot;
  /** Runs when the renderer is destroyed, in the reverse of setup order. */
  destroy?(): void;
}

/**
 * One optional feature of the grid (see the top of this file). `TCore` is what its core half
 * gives; its renderer half receives that same object, so the two halves of one grid can talk
 * without any state on the module object, which every grid shares. Without a row type it fits
 * grids of every row type, so apps can share a list: `const modules: GridModule[] = [...]`.
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type (see AnyRowGridModule)
export interface GridModule<TData = any, TCore extends CoreFeature<TData> = CoreFeature<TData>> {
  /** Unique among the grid's modules; names the module in errors and in `requires`. */
  readonly id: string;
  /**
   * Ids of the modules this one needs. They are set up before it; a module whose requirement
   * is missing is logged and left out.
   */
  readonly requires?: readonly string[];
  /** The `GridOptions` keys that only take effect with this module. */
  readonly optionKeys?: readonly OptionKey[];
  core?(host: CoreModuleHost<TData>): TCore;
  /**
   * @param core What this module's core half gave on this grid (an empty object for a module
   *   without a core half).
   */
  renderer?(host: RendererModuleHost<TData>, core: TCore): RendererFeature<TData>;
}

/**
 * A module as a feature file declares it: written once for every row type, so that it fits the
 * module list of a grid of any row type (`createGridCore<Row>(el, options, [module])`).
 * `GridApi` and `GridOptions` take the row type both in and out, so a module typed for one row
 * type would fit no other.
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
export type AnyRowGridModule<TCore extends CoreFeature<any> = CoreFeature<any>> = GridModule<
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  any,
  TCore
>;

/** What the renderer takes of the registry: the renderer halves and their hooks. */
export type RendererModulePort<TData> = Pick<
  ModuleRegistry<TData>,
  | 'setupRenderer'
  | 'keyHandlers'
  | 'exportControls'
  | 'toolbarSlots'
  | 'footerSlots'
  | 'pager'
  | 'cellRangeSyncs'
  | 'cellDecorators'
  | 'isMultiselectable'
  | 'contextMenuBuiltIn'
  | 'bodyContextMenuHandlers'
  | 'popupEls'
  | 'contextMenuClosers'
  | 'columnMenu'
  | 'filterButton'
  | 'headerRow'
  | 'mainArea'
  | 'filterPanelToggle'
  | 'columnChooser'
  | 'rowLayout'
  | 'layoutToggle'
  | 'findBox'
  | 'beforeRenders'
  | 'afterRenders'
  | 'rowDecorators'
  | 'rowDetail'
  | 'cellEditor'
  | 'destroyRenderer'
>;

/**
 * The modules of one grid, in setup order: the order they were given in, except that a module
 * comes after the modules it requires. A module listed twice is set up once (the first); one
 * whose requirement is missing, or part of a cycle, is logged and left out.
 */
export function resolveModuleOrder<TData>(
  modules: readonly GridModule<TData>[],
): GridModule<TData>[] {
  const byId = new Map<string, GridModule<TData>>();
  for (const module of modules) {
    if (byId.has(module.id)) {
      console.error(`[stramien] module "${module.id}" is listed twice; the second is ignored.`);
      continue;
    }
    byId.set(module.id, module);
  }
  const ordered: GridModule<TData>[] = [];
  const state = new Map<string, 'visiting' | 'done' | 'skipped'>();
  const visit = (module: GridModule<TData>): boolean => {
    const seen = state.get(module.id);
    if (seen === 'done') return true;
    // 'visiting' here means a cycle: the module that closes it is left out below
    if (seen === 'skipped' || seen === 'visiting') return false;
    state.set(module.id, 'visiting');
    for (const id of module.requires ?? []) {
      const required = byId.get(id);
      if (!required || !visit(required)) {
        console.error(
          `[stramien] module "${module.id}" requires module "${id}", which is ${
            required ? 'not available (left out or circular)' : 'not registered'
          }; "${module.id}" was left out.`,
        );
        state.set(module.id, 'skipped');
        return false;
      }
    }
    state.set(module.id, 'done');
    ordered.push(module);
    return true;
  };
  for (const module of byId.values()) visit(module);
  return ordered;
}

/**
 * Runs the modules of one grid: sets up their core and renderer halves in a fixed order,
 * collects the hooks they give, and destroys them in reverse. Each setup and destroy is
 * isolated like a plugin's hooks (see PluginHostController.callPlugin): a module that throws
 * is logged. One whose core setup throws is left out entirely, and so is every module that
 * requires it. One whose renderer setup throws keeps its core half, which the grid has already
 * wired in (api methods, ports); the modules that require it lose their renderer halves too.
 */
export class ModuleRegistry<TData> {
  /** The modules in setup order (see resolveModuleOrder). */
  readonly modules: readonly GridModule<TData>[];
  /** Modules left out entirely: their core setup threw, or a module they require was left out. */
  private readonly failed = new Set<string>();
  /** Modules whose renderer half is left out: its setup threw, or that of a module they require. */
  private readonly failedRenderer = new Set<string>();
  private coreFeatures: { id: string; feature: CoreFeature<TData> }[] = [];
  private rendererFeatures: { id: string; feature: RendererFeature<TData> }[] = [];

  constructor(modules: readonly GridModule<TData>[]) {
    this.modules = resolveModuleOrder(modules);
  }

  /** Whether a module with this id is set up (and was not left out; see `failed`). */
  has(id: string): boolean {
    return !this.failed.has(id) && this.modules.some((module) => module.id === id);
  }

  /** Sets up the core half of every module, in order. */
  setupCore(host: CoreModuleHost<TData>): void {
    for (const module of this.modules) {
      const broken = module.requires?.find((id) => this.failed.has(id));
      if (broken) {
        this.failed.add(module.id);
        console.error(
          `[stramien] module "${module.id}" requires module "${broken}", which failed in core setup; "${module.id}" was left out.`,
        );
        continue;
      }
      if (!module.core) continue;
      const feature = this.setup(module.id, 'core', () => module.core!(host));
      if (feature) this.coreFeatures.push({ id: module.id, feature });
    }
  }

  /** Sets up the renderer half of every module, in order. */
  setupRenderer(host: RendererModuleHost<TData>): void {
    for (const module of this.modules) {
      if (this.failed.has(module.id)) continue;
      const broken = module.requires?.find((id) => this.failedRenderer.has(id));
      if (broken) {
        this.failedRenderer.add(module.id);
        console.error(
          `[stramien] module "${module.id}" requires module "${broken}", which failed in renderer setup; the renderer half of "${module.id}" was left out.`,
        );
        continue;
      }
      if (!module.renderer) continue;
      const core = this.coreFeatures.find((entry) => entry.id === module.id)?.feature ?? {};
      const feature = this.setup(module.id, 'renderer', () => module.renderer!(host, core));
      if (feature) this.rendererFeatures.push({ id: module.id, feature });
    }
  }

  /** The api methods the modules' core halves build, in setup order (a later one wins). */
  apiMethods(): Partial<GridApi<TData>> {
    const methods: Partial<GridApi<TData>> = {};
    for (const { feature } of this.coreFeatures) Object.assign(methods, feature.api);
    return methods;
  }

  /** The first module's `resolveColumns` stage (pivot mode's columns), or null without one. */
  resolveColumnsStage(): ResolveColumnsStage<TData> | null {
    for (const { feature } of this.coreFeatures) {
      const stage = feature.pipeline?.resolveColumns;
      if (stage) return stage;
    }
    return null;
  }

  /** The modules' `afterRecompute` stages, in setup order (see AfterRecomputeStage). */
  afterRecomputeStages(): AfterRecomputeStage[] {
    const stages: AfterRecomputeStage[] = [];
    for (const { feature } of this.coreFeatures) {
      const stage = feature.pipeline?.afterRecompute;
      if (stage) stages.push(stage);
    }
    return stages;
  }

  /** The first module's find, or null without one (see GridCore.find). */
  find(): FindPort | null {
    for (const { feature } of this.coreFeatures) {
      if (feature.find) return feature.find;
    }
    return null;
  }

  /** The first module's server-side rows, or null without them (see GridCore.serverSide). */
  serverSide(): ServerSidePort | null {
    for (const { feature } of this.coreFeatures) {
      if (feature.serverSide) return feature.serverSide;
    }
    return null;
  }

  /** The first module's column inference, or null without one (see GridCore.resolveColumnDefs). */
  columnInference(): ColumnInferencePort<TData> | null {
    for (const { feature } of this.coreFeatures) {
      if (feature.columnInference) return feature.columnInference;
    }
    return null;
  }

  /** The first module's selected block of cells, or null without one (see GridCore.cellRange). */
  cellRange(): CellRangePort | null {
    for (const { feature } of this.coreFeatures) {
      if (feature.cellRange) return feature.cellRange;
    }
    return null;
  }

  /** The built-in items the modules add to the context menu's default items, in setup order. */
  defaultContextMenuItems(): ContextMenuBuiltInItem[] {
    const items: ContextMenuBuiltInItem[] = [];
    for (const { feature } of this.coreFeatures) {
      if (feature.defaultContextMenuItems) items.push(...feature.defaultContextMenuItems());
    }
    return items;
  }

  /** The modules' export controls, in setup order (see ExportControls). */
  exportControls(): ExportControl[] {
    const controls: ExportControl[] = [];
    for (const { feature } of this.rendererFeatures) {
      if (feature.exportControl) controls.push(feature.exportControl);
    }
    return controls;
  }

  /** The modules' toolbar slots, in setup order (see ToolbarSlot). */
  toolbarSlots(): ToolbarSlot[] {
    const slots: ToolbarSlot[] = [];
    for (const { feature } of this.rendererFeatures) {
      if (feature.toolbarSlot) slots.push(feature.toolbarSlot);
    }
    return slots;
  }

  /** The modules' footer slots, in setup order (see FooterSlot). */
  footerSlots(): FooterSlot[] {
    const slots: FooterSlot[] = [];
    for (const { feature } of this.rendererFeatures) {
      if (feature.footerSlot) slots.push(feature.footerSlot);
    }
    return slots;
  }

  /** The first module's pagination footer, or null without one (see PagerSlot). */
  pager(): PagerSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.pager) return feature.pager;
    }
    return null;
  }

  /** The modules' cell range syncs, in setup order (see RendererFeature.syncCellRange). */
  cellRangeSyncs(): (() => void)[] {
    const syncs: (() => void)[] = [];
    for (const { feature } of this.rendererFeatures) {
      const sync = feature.syncCellRange;
      if (sync) syncs.push(() => sync.call(feature));
    }
    return syncs;
  }

  /** The modules' cell decorators, in setup order (see RendererFeature.decorateCell). */
  cellDecorators(): ((cell: HTMLElement, rowId: string, colId: string) => void)[] {
    const decorators: ((cell: HTMLElement, rowId: string, colId: string) => void)[] = [];
    for (const { feature } of this.rendererFeatures) {
      const decorate = feature.decorateCell;
      if (decorate) {
        decorators.push((cell, rowId, colId) => decorate.call(feature, cell, rowId, colId));
      }
    }
    return decorators;
  }

  /** Whether a module lets more than one cell be selected now (aria-multiselectable). */
  isMultiselectable(): boolean {
    return this.rendererFeatures.some(({ feature }) => feature.isMultiselectable?.() === true);
  }

  /** The module's rendering of a built-in context menu item, or undefined without one. */
  contextMenuBuiltIn(item: string): ContextMenuBuiltIn | undefined {
    for (const { feature } of this.rendererFeatures) {
      const builtIns = feature.contextMenuBuiltIns;
      // Own keys only: an item named like an Object.prototype member is no built-in
      if (builtIns && Object.hasOwn(builtIns, item)) {
        const builtIn = builtIns[item as ContextMenuBuiltInItem];
        if (builtIn) return builtIn;
      }
    }
    return undefined;
  }

  /** The modules' body context menu listeners, in setup order (see bodyContextMenu). */
  bodyContextMenuHandlers(): ((event: MouseEvent) => void)[] {
    const handlers: ((event: MouseEvent) => void)[] = [];
    for (const { feature } of this.rendererFeatures) {
      const handle = feature.bodyContextMenu;
      if (handle) handlers.push((event) => handle.call(feature, event));
    }
    return handlers;
  }

  /** The modules' popup elements, in setup order (see RendererFeature.popupEl). */
  popupEls(): HTMLElement[] {
    const els: HTMLElement[] = [];
    for (const { feature } of this.rendererFeatures) {
      if (feature.popupEl) els.push(feature.popupEl);
    }
    return els;
  }

  /** The modules' context menu closes, in setup order (see RendererFeature.closeContextMenu). */
  contextMenuClosers(): (() => void)[] {
    const closers: (() => void)[] = [];
    for (const { feature } of this.rendererFeatures) {
      const close = feature.closeContextMenu;
      if (close) closers.push(() => close.call(feature));
    }
    return closers;
  }

  /** The first module's header column menu button, or null without one. */
  columnMenu(): HeaderMenuSlot<TData> | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.columnMenu) return feature.columnMenu;
    }
    return null;
  }

  /** The first module's header filter button and column filter, or null without one. */
  filterButton(): HeaderFilterSlot<TData> | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.filterButton) return feature.filterButton;
    }
    return null;
  }

  /** The first module's header row (the floating filters), or null without one. */
  headerRow(): HeaderRowSlot<TData> | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.headerRow) return feature.headerRow;
    }
    return null;
  }

  /** The first module's panel beside the grid surface (the filter panel), or null. */
  mainArea(): MainAreaSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.mainArea) return feature.mainArea;
    }
    return null;
  }

  /** The first module's toolbar Filters button, or null without one. */
  filterPanelToggle(): FilterPanelToggleSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.filterPanelToggle) return feature.filterPanelToggle;
    }
    return null;
  }

  /** The first module's toolbar column chooser button, or null without one. */
  columnChooser(): ColumnChooserSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.columnChooser) return feature.columnChooser;
    }
    return null;
  }

  /** The first module's layout of the rows, or null without one (rows are a table). */
  rowLayout(): RowLayoutHook<TData> | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.rowLayout) return feature.rowLayout;
    }
    return null;
  }

  /** The first module's toolbar layout toggle, or null without one. */
  layoutToggle(): LayoutToggleSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.layoutToggle) return feature.layoutToggle;
    }
    return null;
  }

  /** The first module's toolbar find box, or null without one. */
  findBox(): FindBoxSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.findBox) return feature.findBox;
    }
    return null;
  }

  /** The modules' before-render hooks, in setup order (see RendererFeature.beforeRender). */
  beforeRenders(): (() => void)[] {
    const hooks: (() => void)[] = [];
    for (const { feature } of this.rendererFeatures) {
      const before = feature.beforeRender;
      if (before) hooks.push(() => before.call(feature));
    }
    return hooks;
  }

  /** The modules' after-render hooks, in setup order (see RendererFeature.afterRender). */
  afterRenders(): (() => void)[] {
    const hooks: (() => void)[] = [];
    for (const { feature } of this.rendererFeatures) {
      const after = feature.afterRender;
      if (after) hooks.push(() => after.call(feature));
    }
    return hooks;
  }

  /** The modules' row decorators, in setup order (see RendererFeature.rowDecorator). */
  rowDecorators(): RowDecorator<TData>[] {
    const decorators: RowDecorator<TData>[] = [];
    for (const { feature } of this.rendererFeatures) {
      if (feature.rowDecorator) decorators.push(feature.rowDecorator);
    }
    return decorators;
  }

  /** The first module's detail panels, or null without one (no detail panels). */
  rowDetail(): RowDetailHook<TData> | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.rowDetail) return feature.rowDetail;
    }
    return null;
  }

  /** The first module's cell editor, or null without one (no cell opens an editor). */
  cellEditor(): CellEditorSlot | null {
    for (const { feature } of this.rendererFeatures) {
      if (feature.cellEditor) return feature.cellEditor;
    }
    return null;
  }

  /**
   * The keydown chain: the core's own steps (`defaults`) and those of the modules, in the
   * fixed order of KEY_HANDLER_ORDER.
   */
  keyHandlers(defaults: readonly KeyHandler[]): KeyHandler[] {
    const handlers = [...defaults];
    for (const { feature } of this.rendererFeatures) {
      if (feature.keyHandlers) handlers.push(...feature.keyHandlers);
    }
    return orderKeyHandlers(handlers);
  }

  /** Destroys the renderer halves, in the reverse of setup order. */
  destroyRenderer(): void {
    const features = this.rendererFeatures;
    this.rendererFeatures = [];
    this.destroyAll(features);
  }

  /** Destroys the core halves, in the reverse of setup order. */
  destroyCore(): void {
    const features = this.coreFeatures;
    this.coreFeatures = [];
    this.destroyAll(features);
  }

  private setup<F>(id: string, half: 'core' | 'renderer', run: () => F): F | null {
    try {
      return run() ?? ({} as F);
    } catch (err) {
      if (half === 'core') {
        this.failed.add(id);
        console.error(`[stramien] module "${id}" failed in core setup and was left out.`, err);
      } else {
        this.failedRenderer.add(id);
        console.error(
          `[stramien] module "${id}" failed in renderer setup; its renderer half was left out.`,
          err,
        );
      }
      return null;
    }
  }

  private destroyAll(features: readonly { id: string; feature: { destroy?(): void } }[]): void {
    for (let i = features.length - 1; i >= 0; i--) {
      const { id, feature } = features[i]!;
      try {
        feature.destroy?.();
      } catch (err) {
        console.error(`[stramien] module "${id}" failed in destroy.`, err);
      }
    }
  }
}
