import type {
  ColumnDefItem,
  GridApi,
  GridDensity,
  GridEventMap,
  GridLayout,
  GridOptions,
  GridThemeMode,
  RowNode,
} from '../api/types.js';
import type { ColumnController } from '../columns/column-controller.js';
import type { UndoRedoStack } from '../editing/undo-redo-stack.js';
import type { RowModel } from '../pipeline/row-model.js';
import type { CellChangePatch, DomRenderer, RenderBodyMode } from '../renderer/dom-renderer.js';
import type { SelectionController } from '../selection/selection-controller.js';
import type { CellRangeController } from './cell-range-controller.js';
import type { EditController } from './edit-controller.js';
import type { FindController } from './find-controller.js';
import type { HierarchyController } from './hierarchy-controller.js';
import type { PivotController } from './pivot-controller.js';
import type { PluginHostController } from './plugin-host.js';
import type { ServerSideLoader } from './server-side-loader.js';
import type { TransactionQueue } from './transactions.js';

/**
 * The grid core's state and helpers that code split out of `StramienGridCore` works on:
 * updateOptions, the api builders and the renderer callbacks. The core implements it with
 * `@internal` public members (the class is only exported from the unstable `/internal`
 * entry). Nothing takes this interface whole: each consumer declares its own host as a
 * `Pick<GridCoreInternals<TData>, ...>` of the members it uses, so its port stays visible and
 * type-checked. A consumer that needs another member adds it here first.
 */
export interface GridCoreInternals<TData> {
  // ---------------------------------------------------------------- State
  /** The current options; updateOptions replaces the object with a merged copy. */
  options: GridOptions<TData>;
  /** `layout`, or the user's choice from `layoutToggle`. */
  layout: GridLayout;
  quickFilterText: string;
  theme: GridThemeMode;
  density: GridDensity;
  loading: boolean;
  errorMessage: string | null;
  pinnedTopRows: TData[];
  pinnedBottomRows: TData[];
  /** Whether the last filtering applied the external filter. */
  readonly externalFilterOn: boolean;
  readonly api: GridApi<TData>;

  // ---------------------------------------------------------------- Collaborators
  readonly columnController: ColumnController<TData>;
  readonly rowModel: RowModel<TData>;
  readonly selectionController: SelectionController<TData>;
  readonly undoRedoStack: UndoRedoStack;
  readonly edit: EditController<TData>;
  readonly renderer: DomRenderer<TData>;
  readonly pivot: PivotController<TData>;
  readonly hierarchy: HierarchyController<TData>;
  readonly transactions: TransactionQueue<TData>;
  readonly find: FindController<TData>;
  readonly cellRange: CellRangeController<TData>;
  readonly plugins: PluginHostController<TData>;
  readonly serverSide: ServerSideLoader<TData>;

  // ---------------------------------------------------------------- Helpers
  /** Back to the first page, dropping a restored page that is still waiting for rows. */
  resetPage(): void;
  /**
   * The page size to keep when pagination is configured again: the current one, unless
   * `paginationPageSize` itself changed.
   */
  currentPageSize(pageSizeOptionChanged?: boolean): number;
  /** The column definitions in use: `columnDefs`, or the columns inferred from the data. */
  resolveColumnDefs(): ColumnDefItem<TData>[];
  /** The app's external filter while it says it is present, for the next filtering. */
  getExternalFilter(): ((node: RowNode<TData>) => boolean) | null;
  /** Pivot mode in effect: `pivotMode` on, client-side rows, no tree data. */
  isPivotActive(): boolean;
  applyAppearance(): void;
  /** Recomputes the rows and renders everything again. */
  recomputeAndRender(keepRows?: boolean): void;
  /** Recomputes the rows for a data change and patches the rendered cells. */
  recomputeDataOnly(cellChanges?: Map<string, CellChangePatch>, bodyMode?: RenderBodyMode): void;
  /** Fires a grid event to its option handler and the `api.on` listeners. */
  emit<K extends keyof GridEventMap<TData>>(event: K, payload: GridEventMap<TData>[K]): void;
  emitThemeChanged(theme: GridThemeMode): void;
  emitLocaleTextChanged(): void;
}
