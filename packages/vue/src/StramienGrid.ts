import {
  type CellClickedEvent,
  type CellContextMenuEvent,
  type CellEditorComponentParams,
  type CellRendererParams,
  type CellSelectionChangedEvent,
  type CellValueChangedEvent,
  type ColDef,
  type ColumnDefItem,
  type ColumnMovedEvent,
  type ColumnPinnedEvent,
  type ColumnResizedEvent,
  type ColumnTypeDef,
  type ColumnVisibilityChangedEvent,
  type ComponentMountAdapter,
  type CsvExportParams,
  type CursorDatasource,
  createGrid,
  type DetailCellRenderer,
  type DetailCellRendererParams,
  type ExcelExportParams,
  type FilterChangedEvent,
  type FilterModel,
  type FindChangedEvent,
  type GlobalSearchConfig,
  type GridApi,
  type GridDensity,
  type GridOptions,
  type GridPlugin,
  type GridReadyEvent,
  type GridThemeMode,
  type LocaleTextChangedEvent,
  type ModelUpdatedEvent,
  markVanillaRenderer,
  type PaginationChangedEvent,
  type PartialGridState,
  type PinnedSummaryConfig,
  type PivotChangedEvent,
  type ResponsivePinningConfig,
  type RowClickedEvent,
  type RowDetailToggledEvent,
  type RowDragEndEvent,
  type RowHeightParams,
  type RowHrefParams,
  type RowModelType,
  type RowNode,
  type RowSelectionConfig,
  type RowsNearEndEvent,
  type SelectionChangedEvent,
  type ServerSideDatasource,
  type SortChangedEvent,
  type SortModelItem,
  type StateChangedEvent,
  type ThemeChangedEvent,
  type TreeExpandAllControl,
  type TreeExpansionChangedEvent,
  type TreeNodeToggledEvent,
  VANILLA_RENDERER_SYMBOL,
  type VanillaCellRendererFn,
  type VirtualizationConfig,
} from '@stramien/core';
import {
  type AllowedComponentProps,
  type Component,
  type ComponentCustomProps,
  type ComponentOptionsMixin,
  type CreateComponentPublicInstance,
  camelize,
  defineComponent,
  Fragment,
  h,
  isProxy,
  mergeProps,
  onBeforeUnmount,
  onErrorCaptured,
  onMounted,
  type PropType,
  ref,
  type Slot,
  type SlotsType,
  shallowRef,
  Teleport,
  toRaw,
  type VNodeChild,
  type VNodeProps,
  watch,
} from 'vue';

const VANILLA_RENDERER_BRAND = VANILLA_RENDERER_SYMBOL;

/**
 * Marks a function as a plain DOM cell renderer (returns an HTMLElement or string), so the
 * grid core renders it directly instead of mounting it as a Vue component.
 */
export function vanillaRenderer<TData = Record<string, unknown>, TValue = unknown>(
  fn: VanillaCellRendererFn<TData, TValue>,
): VanillaCellRendererFn<TData, TValue> {
  return markVanillaRenderer(fn);
}

type AnyParams =
  | CellRendererParams<any, any>
  | DetailCellRendererParams<any>
  | CellEditorComponentParams<any, any>;

/** Props passed to a renderer: every params key plus the whole object as `params`. */
type RendererProps = Record<string, unknown>;

/** A plain function renderer, called like a Vue functional component: `(props, ctx)`. */
type FunctionRenderer = (
  props: RendererProps,
  ctx: { attrs: RendererProps; slots: Record<string, Slot | undefined>; emit: () => void },
) => unknown;

function isVueComponentObject(renderer: unknown): renderer is Component {
  if (!renderer || typeof renderer !== 'object') return false;
  const obj = renderer as Record<string, unknown>;
  return (
    typeof obj.render === 'function' ||
    typeof obj.setup === 'function' ||
    typeof obj.template === 'string' ||
    typeof obj.__vccOpts === 'object' ||
    typeof obj.__asyncLoader === 'function'
  );
}

function isVueRenderer(renderer: unknown): boolean {
  if (!renderer) return false;
  if (typeof renderer === 'function') {
    return !(VANILLA_RENDERER_BRAND in renderer);
  }
  return isVueComponentObject(renderer);
}

interface ComponentOptionsLike {
  props?: unknown;
  mixins?: unknown[];
  extends?: unknown;
  inheritAttrs?: boolean;
  __vccOpts?: unknown;
  __asyncLoader?: unknown;
  __asyncResolved?: unknown;
}

const declaredPropsCache = new WeakMap<object, Set<string> | null>();

/**
 * Prop names a component declares (array or object form, including `extends`, `mixins`
 * and class-component `__vccOpts`), camelized. `null` when it declares no props at all.
 */
function declaredPropKeys(comp: object): Set<string> | null {
  if (declaredPropsCache.has(comp)) return declaredPropsCache.get(comp)!;
  const keys = new Set<string>();
  let found = false;
  const seen = new Set<unknown>();
  const visit = (c: unknown) => {
    if (!c || typeof c !== 'object' || seen.has(c)) return;
    seen.add(c);
    const o = c as ComponentOptionsLike;
    const p = o.props;
    if (Array.isArray(p)) {
      found = true;
      for (const k of p) if (typeof k === 'string') keys.add(camelize(k));
    } else if (p && typeof p === 'object') {
      found = true;
      for (const k of Object.keys(p)) keys.add(camelize(k));
    }
    visit(o.__vccOpts);
    visit(o.extends);
    if (Array.isArray(o.mixins)) for (const m of o.mixins) visit(m);
  };
  visit(comp);
  const result = found ? keys : null;
  declaredPropsCache.set(comp, result);
  return result;
}

const asyncResolveTicks = new WeakMap<object, { value: number }>();

/**
 * Tracks an unresolved `defineAsyncComponent` wrapper so `RendererHost` reactively re-renders
 * with the component's actual declared props as soon as `__asyncLoader()` settles.
 */
function trackAsyncComponent(comp: ComponentOptionsLike): void {
  if (typeof comp.__asyncLoader !== 'function' || comp.__asyncResolved) return;
  let tick = asyncResolveTicks.get(comp);
  if (!tick) {
    const created = ref(0);
    tick = created;
    asyncResolveTicks.set(comp, created);
    try {
      Promise.resolve((comp.__asyncLoader as () => unknown)()).then(
        () => {
          created.value += 1;
        },
        () => {},
      );
    } catch {
      // Let Vue's async wrapper handle synchronous loader failures
    }
  }
  // Establish reactive dependency so RendererHost re-renders once resolved
  void tick.value;
}

/**
 * Props for a Vue component renderer. Only the keys the component declares as props are
 * passed (`params` and/or individual keys such as `value`, `data`), so nothing falls through
 * as DOM attributes on its root element. A component with `inheritAttrs: false` gets every
 * key (it reads what it needs from `attrs`). While an async component is still loading, only
 * `params` is passed so undeclared keys (such as `api`, `eGridCell`, or `value` on a root
 * `<input>`) do not fall through as DOM attributes; once it resolves, `RendererHost` re-renders
 * with its exact declared props.
 */
function componentProps(comp: Component, params: AnyParams): RendererProps {
  const all: RendererProps = { ...params, params };
  let target = comp as ComponentOptionsLike;
  if (typeof target.__asyncLoader === 'function') {
    if (!target.__asyncResolved) {
      trackAsyncComponent(target);
      return { params };
    }
    target = target.__asyncResolved as ComponentOptionsLike;
  }
  const vcc = target.__vccOpts as ComponentOptionsLike | undefined;
  if (target.inheritAttrs === false || vcc?.inheritAttrs === false) return all;
  const keys = declaredPropKeys(target as object);
  const out: RendererProps = {};
  if (!keys) return out;
  for (const key of keys) {
    if (key in all) out[key] = all[key];
  }
  return out;
}

const noop = () => {};

/** Renders the result of a plain function renderer: a DOM node, a VNode, text or nothing. */
function renderFunctionResult(result: unknown): VNodeChild {
  if (typeof Node !== 'undefined' && result instanceof Node) {
    return h(DomNodeHost, { node: result });
  }
  return result as VNodeChild;
}

/** Appends a DOM node produced by an unbranded vanilla renderer function. */
const DomNodeHost = defineComponent({
  name: 'StDomNodeHost',
  props: {
    node: { type: Object as PropType<Node>, required: true },
  },
  setup(props) {
    const hostRef = ref<HTMLSpanElement | null>(null);
    const detach = (node: Node | undefined) => {
      const host = hostRef.value;
      if (host && node && node.parentNode === host) host.removeChild(node);
    };
    onMounted(() => {
      const host = hostRef.value;
      if (host && props.node) host.appendChild(props.node);
    });
    // A re-render of the function returns a new node: swap it in
    watch(
      () => props.node,
      (node, prev) => {
        detach(prev);
        if (node) hostRef.value?.appendChild(node);
      },
      { flush: 'post' },
    );
    onBeforeUnmount(() => detach(props.node));
    return () => h('span', { ref: hostRef, style: { display: 'contents' } });
  },
});

const rendererPropsDef = {
  slotFn: { type: Function as PropType<Slot | undefined>, required: false as const },
  renderer: {
    type: [Object, Function, String] as PropType<object | ((...args: never[]) => unknown) | string>,
    required: false as const,
  },
  params: { type: Object as PropType<AnyParams>, required: true as const },
};

/**
 * Renders one cell or detail panel: calls the scoped slot or plain function, or mounts the
 * component. It is a child of the error boundary, so an error in a slot or function (which
 * run in this component's render) is caught by the boundary's onErrorCaptured.
 */
const RendererHost = defineComponent({
  name: 'StRendererHost',
  props: rendererPropsDef,
  setup(props) {
    return (): VNodeChild => {
      const { slotFn, renderer, params } = props;
      if (slotFn) return slotFn(params);
      if (isVueComponentObject(renderer)) {
        return h(renderer, componentProps(renderer, params));
      }
      if (typeof renderer === 'function') {
        // Called like a Vue functional component, so `(props, { attrs, slots, emit })`
        // signatures work; the first argument is the params object plus `params`.
        const all: RendererProps = { ...params, params };
        return renderFunctionResult(
          (renderer as FunctionRenderer)(all, { attrs: all, slots: {}, emit: noop }),
        );
      }
      return null;
    };
  },
});

/**
 * Keeps an error thrown by one cell or detail renderer from breaking the other cells: the
 * failed cell renders empty until its params change (for example after a transaction fixes
 * the value), then it tries to render again. Props are compared by Vue, so unchanged cells
 * skip re-rendering when other portals change.
 */
const CellErrorBoundary = defineComponent({
  name: 'StCellErrorBoundary',
  props: rendererPropsDef,
  setup(props) {
    const failed = ref(false);
    onErrorCaptured((err, _instance, info) => {
      failed.value = true;
      console.error('[stramien] A cell renderer threw an error', err, info);
      return false;
    });
    // New params (the core's update-in-place keeps this instance) give the renderer another try
    watch(
      () => props.params,
      () => {
        failed.value = false;
      },
    );
    return () =>
      failed.value
        ? null
        : h(RendererHost, {
            slotFn: props.slotFn,
            renderer: props.renderer,
            params: props.params,
          });
  },
});

interface PortalEntry {
  id: string;
  container: HTMLElement;
  kind: 'slot' | 'component';
  slotName?: string;
  renderer?: unknown;
  params: AnyParams;
}

/** Returns `rows` with raw (non-proxy) elements; the array itself is reused when possible. */
function toRawRows<T>(rows: T[]): T[] {
  const raw = toRaw(rows);
  for (let i = 0; i < raw.length; i++) {
    if (isProxy(raw[i])) return raw.map((row) => toRaw(row));
  }
  return raw;
}

/** toRawRows, memoized on the input array so an unchanged prop keeps its identity. */
function createRawRowsMemo() {
  let lastInput: unknown[] | undefined;
  let lastOutput: unknown[] | undefined;
  return <T>(rows: T[] | undefined): T[] | undefined => {
    if (!rows) return rows;
    if (rows !== lastInput) {
      lastInput = rows;
      lastOutput = toRawRows(rows);
    }
    return lastOutput as T[];
  };
}

/**
 * Lets the api accept reactive proxies: rows are stored raw in the core (row identity uses
 * object identity), so items passed to applyTransaction / setRowData are unwrapped too.
 */
function unwrapApiInputs(api: GridApi<any>): void {
  const { applyTransaction, setRowData, setPinnedTopRowData, setPinnedBottomRowData } = api;
  api.applyTransaction = (tx) => {
    const next = { ...tx };
    if (tx.add) next.add = toRawRows(tx.add);
    if (tx.update) next.update = toRawRows(tx.update);
    if (tx.remove) next.remove = toRawRows(tx.remove);
    return applyTransaction(next);
  };
  api.setRowData = (rows) => setRowData(toRawRows(rows));
  api.setPinnedTopRowData = (rows) => setPinnedTopRowData(toRawRows(rows));
  api.setPinnedBottomRowData = (rows) => setPinnedBottomRowData(toRawRows(rows));
}

export interface StramienGridExpose<TData = Record<string, unknown>> {
  getApi: () => GridApi<TData> | null;
}

const OPTION_KEYS = [
  'rowData',
  'columnDefs',
  'defaultColDef',
  'columnTypes',
  'rowModelType',
  'serverSideDatasource',
  'masterDetail',
  'rowNumbers',
  'findSearchValue',
  'find',
  'detailRowHeight',
  'detailCellRenderer',
  'expandOnRowClick',
  'treeData',
  'treeColumnId',
  'autoGroupColumn',
  'groupDefaultExpanded',
  'treeShowChildCount',
  'treeIndentPx',
  'treeToggleLabel',
  'treeExpandAllControl',
  'groupHideGroupedColumns',
  'rowGroupPanelShow',
  'pivotMode',
  'pivotRowTotals',
  'pivotMaxColumns',
  'pivotPanelShow',
  'pinnedTopRowData',
  'pinnedBottomRowData',
  'pinnedBottomSummary',
  'globalSearch',
  'quickFilterText',
  'columnChooser',
  'csvExport',
  'excelExport',
  'rowSelection',
  'pagination',
  'paginationPageSize',
  'paginationPageSizeSelector',
  'virtualization',
  'responsivePinning',
  'cellEditors',
  'singleClickEdit',
  'undoRedoCellEditing',
  'undoRedoCellEditingLimit',
  'initialState',
  'initialSortModel',
  'initialFilterModel',
  'heightMode',
  'maxHeight',
  'stickyHeader',
  'rowHeight',
  'fitColumns',
  'getRowHeight',
  'getRowHref',
  'allowedUrlSchemes',
  'getRowClass',
  'isExternalFilterPresent',
  'doesExternalFilterPass',
  'rowClassRules',
  'truncatedTextTooltip',
  'columnMenuInsights',
  'copyHtml',
  'clipboardSanitizeFormulas',
  'searchSyntax',
  'locale',
  'cellSelectionSummary',
  'loadingSkeleton',
  'animateRows',
  'rowDragManaged',
  'cardLayout',
  'layout',
  'galleryLayout',
  'layoutToggle',
  'filterPanel',
  'contextMenu',
  'getContextMenuItems',
  'asyncTransactionWaitMillis',
  'rowsNearEndThreshold',
  'headerHeight',
  'theme',
  'density',
  'enableCellChangeFlash',
  'ariaLabel',
  'noRowsMessage',
  'noMatchingRowsMessage',
  'localeText',
  'cellSelection',
  'loading',
  'plugins',
] as const;

/**
 * Props of the runtime component. The public prop types ({@link StramienGridProps}) take their
 * names from this table, not from the `defineComponent` result, so the published `.d.ts` does
 * not depend on the shape of Vue's `DefineComponent` type, which changes between minor releases.
 */
const gridProps = {
  rowData: { type: Array as PropType<any[]>, default: () => [] },
  // Left out (undefined): the grid picks columns from the data
  columnDefs: { type: Array as PropType<ColumnDefItem<any>[]>, default: undefined },
  defaultColDef: { type: Object as PropType<Partial<ColDef<any, any>>>, default: undefined },
  columnTypes: {
    type: Object as PropType<Record<string, ColumnTypeDef<any>>>,
    default: undefined,
  },
  getRowId: {
    type: Function as PropType<(params: { data: any; index: number }) => string>,
    default: undefined,
  },
  rowModelType: { type: String as PropType<RowModelType>, default: undefined },
  serverSideDatasource: {
    type: Object as PropType<ServerSideDatasource<any> | CursorDatasource<any> | null>,
    default: undefined,
  },
  masterDetail: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  rowNumbers: {
    type: [Boolean, Object] as PropType<GridOptions<any>['rowNumbers']>,
    default: undefined,
  },
  findSearchValue: { type: String as PropType<string | undefined>, default: undefined },
  find: {
    type: [Boolean, Object] as PropType<GridOptions<any>['find']>,
    default: undefined,
  },
  isRowMaster: {
    type: Function as PropType<(data: any, node: RowNode<any>) => boolean>,
    default: undefined,
  },
  detailRowHeight: { type: Number, default: undefined },
  detailCellRenderer: {
    type: [Function, Object] as PropType<DetailCellRenderer<any>>,
    default: undefined,
  },
  expandOnRowClick: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  treeData: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  getDataPath: {
    type: Function as PropType<(data: any) => string[]>,
    default: undefined,
  },
  treeColumnId: { type: String, default: undefined },
  // An explicit undefined default: Vue would cast an absent Boolean prop to false (off)
  autoGroupColumn: {
    type: [Boolean, Object] as PropType<GridOptions<any>['autoGroupColumn']>,
    default: undefined,
  },
  groupDefaultExpanded: { type: Number, default: undefined },
  treeShowChildCount: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  treeIndentPx: { type: Number, default: undefined },
  treeToggleLabel: {
    type: Function as PropType<GridOptions<any>['treeToggleLabel']>,
    default: undefined,
  },
  treeExpandAllControl: {
    type: [Boolean, String] as PropType<TreeExpandAllControl | undefined>,
    default: undefined,
  },
  groupHideGroupedColumns: {
    type: Boolean as PropType<boolean | undefined>,
    default: undefined,
  },
  pivotMode: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  pivotRowTotals: {
    type: String as PropType<'before' | 'after' | undefined>,
    default: undefined,
  },
  pivotMaxColumns: { type: Number as PropType<number | undefined>, default: undefined },
  rowGroupPanelShow: {
    type: String as PropType<'always' | 'onlyWhenGrouping' | 'never' | undefined>,
    default: undefined,
  },
  pivotPanelShow: {
    type: String as PropType<'always' | 'onlyWhenPivoting' | 'never' | undefined>,
    default: undefined,
  },
  pinnedTopRowData: { type: Array as PropType<any[]>, default: undefined },
  pinnedBottomRowData: { type: Array as PropType<any[]>, default: undefined },
  pinnedBottomSummary: {
    type: [Boolean, Object] as PropType<boolean | PinnedSummaryConfig>,
    default: undefined,
  },
  globalSearch: {
    type: [Boolean, Object] as PropType<boolean | GlobalSearchConfig>,
    default: undefined,
  },
  quickFilterText: { type: String, default: undefined },
  columnChooser: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  csvExport: {
    type: [Boolean, Object] as PropType<boolean | CsvExportParams>,
    default: undefined,
  },
  excelExport: {
    type: [Boolean, Object] as PropType<boolean | ExcelExportParams>,
    default: undefined,
  },
  rowSelection: {
    type: [String, Object, Boolean] as PropType<
      'single' | 'multiple' | RowSelectionConfig<any> | false
    >,
    default: undefined,
  },
  pagination: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  paginationPageSize: { type: Number, default: undefined },
  paginationPageSizeSelector: {
    type: [Array, Boolean] as PropType<number[] | false>,
    default: undefined,
  },
  virtualization: {
    type: [Boolean, Object] as PropType<boolean | VirtualizationConfig>,
    default: undefined,
  },
  responsivePinning: {
    type: [Boolean, Object] as PropType<boolean | ResponsivePinningConfig>,
    default: undefined,
  },
  cellEditors: {
    type: Object as PropType<Record<string, unknown> | undefined>,
    default: undefined,
  },
  singleClickEdit: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  undoRedoCellEditing: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  undoRedoCellEditingLimit: { type: Number, default: undefined },
  initialState: { type: Object as PropType<PartialGridState>, default: undefined },
  initialSortModel: { type: Array as PropType<SortModelItem[]>, default: undefined },
  initialFilterModel: { type: Object as PropType<FilterModel>, default: undefined },
  heightMode: {
    type: String as PropType<'fill' | 'content' | undefined>,
    default: undefined,
  },
  maxHeight: { type: String, default: undefined },
  stickyHeader: {
    type: [Boolean, Object] as PropType<boolean | { top?: string } | undefined>,
    default: undefined,
  },
  rowHeight: { type: Number, default: undefined },
  fitColumns: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  getRowHeight: {
    type: Function as PropType<GridOptions<any>['getRowHeight']>,
    default: undefined,
  },
  getRowHref: {
    type: Function as PropType<GridOptions<any>['getRowHref']>,
    default: undefined,
  },
  allowedUrlSchemes: { type: Array as PropType<string[]>, default: undefined },
  getRowClass: {
    type: Function as PropType<GridOptions<any>['getRowClass']>,
    default: undefined,
  },
  isExternalFilterPresent: {
    type: Function as PropType<GridOptions<any>['isExternalFilterPresent']>,
    default: undefined,
  },
  doesExternalFilterPass: {
    type: Function as PropType<GridOptions<any>['doesExternalFilterPass']>,
    default: undefined,
  },
  rowClassRules: {
    type: Object as PropType<GridOptions<any>['rowClassRules']>,
    default: undefined,
  },
  truncatedTextTooltip: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  contextMenu: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  columnMenuInsights: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  copyHtml: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  clipboardSanitizeFormulas: {
    type: Boolean as PropType<boolean | undefined>,
    default: undefined,
  },
  searchSyntax: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  locale: { type: String as PropType<string | undefined>, default: undefined },
  cellSelectionSummary: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  loadingSkeleton: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  animateRows: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  rowDragManaged: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  cardLayout: {
    type: [Boolean, Object] as PropType<GridOptions<any>['cardLayout']>,
    default: undefined,
  },
  layout: { type: String as PropType<GridOptions<any>['layout']>, default: undefined },
  galleryLayout: {
    type: Object as PropType<GridOptions<any>['galleryLayout']>,
    default: undefined,
  },
  layoutToggle: {
    type: [Boolean, Array] as PropType<GridOptions<any>['layoutToggle']>,
    default: undefined,
  },
  filterPanel: {
    type: [Boolean, Object] as PropType<GridOptions<any>['filterPanel']>,
    default: undefined,
  },
  getContextMenuItems: {
    type: Function as PropType<GridOptions<any>['getContextMenuItems']>,
    default: undefined,
  },
  asyncTransactionWaitMillis: { type: Number, default: undefined },
  rowsNearEndThreshold: { type: Number, default: undefined },
  headerHeight: { type: Number, default: undefined },
  theme: { type: String as PropType<GridThemeMode>, default: undefined },
  density: { type: String as PropType<GridDensity>, default: undefined },
  enableCellChangeFlash: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  ariaLabel: { type: String, default: undefined },
  noRowsMessage: { type: String, default: undefined },
  noMatchingRowsMessage: { type: String, default: undefined },
  localeText: { type: Object as PropType<GridOptions<any>['localeText']>, default: undefined },
  cellSelection: {
    type: [Boolean, Object] as PropType<GridOptions<any>['cellSelection']>,
    default: undefined,
  },
  loading: { type: Boolean as PropType<boolean | undefined>, default: undefined },
  plugins: { type: Array as PropType<GridPlugin<any>[]>, default: undefined },
};

/** Emits of the runtime component; {@link StramienGridEmits} takes its event names from here. */
const gridEmits = {
  gridReady: (_e: GridReadyEvent<any>) => true,
  rowClicked: (_e: RowClickedEvent<any>) => true,
  cellClicked: (_e: CellClickedEvent<any>) => true,
  cellContextMenu: (_e: CellContextMenuEvent<any>) => true,
  cellValueChanged: (_e: CellValueChangedEvent<any, any>) => true,
  selectionChanged: (_e: SelectionChangedEvent<any>) => true,
  sortChanged: (_e: SortChangedEvent<any>) => true,
  filterChanged: (_e: FilterChangedEvent<any>) => true,
  columnResized: (_e: ColumnResizedEvent<any>) => true,
  columnMoved: (_e: ColumnMovedEvent<any>) => true,
  columnPinned: (_e: ColumnPinnedEvent<any>) => true,
  columnVisibilityChanged: (_e: ColumnVisibilityChangedEvent<any>) => true,
  paginationChanged: (_e: PaginationChangedEvent<any>) => true,
  stateChanged: (_e: StateChangedEvent<any>) => true,
  rowDetailToggled: (_e: RowDetailToggledEvent<any>) => true,
  treeNodeToggled: (_e: TreeNodeToggledEvent<any>) => true,
  treeExpansionChanged: (_e: TreeExpansionChangedEvent<any>) => true,
  pivotChanged: (_e: PivotChangedEvent<any>) => true,
  findChanged: (_e: FindChangedEvent<any>) => true,
  cellSelectionChanged: (_e: CellSelectionChangedEvent<any>) => true,
  rowsNearEnd: (_e: RowsNearEndEvent<any>) => true,
  rowDragEnd: (_e: RowDragEndEvent<any>) => true,
  modelUpdated: (_e: ModelUpdatedEvent<any>) => true,
  themeChanged: (_e: ThemeChangedEvent<any>) => true,
  localeTextChanged: (_e: LocaleTextChangedEvent<any>) => true,
};

/**
 * The runtime component. Its props and emits are typed with `any` rows; the generic public type
 * is {@link StramienGridComponent} (see `StramienGrid` below).
 */
const StramienGridImpl = defineComponent({
  name: 'StramienGrid',
  // class/style/id/data-* go to the host element (see the render function)
  inheritAttrs: false,
  props: gridProps,
  emits: gridEmits,
  setup(props, { emit, slots, expose, attrs }) {
    const hostRef = ref<HTMLDivElement | null>(null);
    let api: GridApi<any> | null = null;
    let sentOptions: Record<string, unknown> = {};
    let mounted = false;

    const portalMap = new Map<string, PortalEntry>();
    let portalCounter = 0;
    const portals = shallowRef<PortalEntry[]>([]);
    let syncScheduled = false;

    const schedulePortalSync = () => {
      if (syncScheduled) return;
      syncScheduled = true;
      queueMicrotask(() => {
        syncScheduled = false;
        if (!mounted) return;
        portals.value = [...portalMap.values()];
      });
    };

    const mountPortal = (
      prefix: string,
      container: HTMLElement,
      kind: 'slot' | 'component',
      params: AnyParams,
      slotName?: string,
      renderer?: unknown,
    ) => {
      const id = `${prefix}-${++portalCounter}`;
      // Adapter-owned host element so the core can clear cell children without breaking
      // Vue's deferred Teleport cleanup.
      const portalHost = document.createElement('div');
      portalHost.className = 'st-vue-cell';
      portalHost.style.display = 'contents';
      container.appendChild(portalHost);
      portalMap.set(id, { id, container: portalHost, kind, slotName, renderer, params });
      schedulePortalSync();
      return {
        // New params for the same renderer (another field of the row changed): re-render
        // with them, keeping the component instance and its state
        update: (nextParams: AnyParams) => {
          const entry = portalMap.get(id);
          if (!entry) return;
          portalMap.set(id, { ...entry, params: nextParams });
          schedulePortalSync();
        },
        destroy: () => {
          portalHost.remove();
          if (portalMap.delete(id)) {
            schedulePortalSync();
          }
        },
      };
    };

    const mountAdapter: ComponentMountAdapter = {
      canMount: (renderer, colId) => {
        if (typeof slots[`cell-${colId}`] === 'function') return true;
        return isVueRenderer(renderer);
      },
      mount: (container, renderer, params) => {
        const slotName = `cell-${params.colDef.colId}`;
        if (typeof slots[slotName] === 'function') {
          return mountPortal('st-vue-slot', container, 'slot', params, slotName);
        }
        return mountPortal('st-vue-comp', container, 'component', params, undefined, renderer);
      },
      // Custom editors: an #editor-<name> slot, or a Vue component from cellEditors /
      // { component }
      canMountEditor: (editor, name) => {
        if (name && typeof slots[`editor-${name}`] === 'function') return true;
        return isVueRenderer(editor);
      },
      mountEditor: (container, editor, params) => {
        const slotName = params.editorName ? `editor-${params.editorName}` : '';
        if (slotName && typeof slots[slotName] === 'function') {
          return mountPortal('st-vue-editor-slot', container, 'slot', params, slotName);
        }
        return mountPortal('st-vue-editor', container, 'component', params, undefined, editor);
      },
      canMountDetail: (renderer) => {
        if (typeof slots.detail === 'function') return true;
        return isVueRenderer(renderer);
      },
      mountDetail: (container, renderer, params) => {
        if (typeof slots.detail === 'function') {
          return mountPortal('st-vue-detail-slot', container, 'slot', params, 'detail');
        }
        return mountPortal(
          'st-vue-detail-comp',
          container,
          'component',
          params,
          undefined,
          renderer,
        );
      },
    };

    // Stable wrappers so inline arrow props do not re-key rows or trigger full re-renders
    const getRowIdWrapper = (p: { data: any; index: number }) =>
      props.getRowId ? props.getRowId(p) : String(p.index);
    const isRowMasterWrapper = (data: any, node: RowNode<any>) =>
      props.isRowMaster ? props.isRowMaster(data, node) : true;
    const getDataPathWrapper = (data: any) => (props.getDataPath ? props.getDataPath(data) : []);
    const getRowHeightWrapper = (p: RowHeightParams<any>) => props.getRowHeight?.(p);
    const getRowHrefWrapper = (p: RowHrefParams<any>) => props.getRowHref?.(p);

    // detailCellRenderer: an inline function changes identity on every parent render, and
    // sending it would make the grid re-render (and remount) every row. The grid gets a
    // stable wrapper instead; the render function below resolves it to the latest prop. A
    // vanillaRenderer() function gets a branded wrapper so the core still renders it as DOM.
    const callLatestDetail = (p: DetailCellRendererParams<any>) =>
      (props.detailCellRenderer as unknown as (p: DetailCellRendererParams<any>) => unknown)(p);
    const detailWrapper = (p: DetailCellRendererParams<any>) => callLatestDetail(p);
    const detailWrapperVanilla = markVanillaRenderer(((p: DetailCellRendererParams<any>) =>
      callLatestDetail(p)) as unknown as VanillaCellRendererFn);
    const detailOption = (): unknown => {
      const detail = props.detailCellRenderer;
      if (typeof detail !== 'function') return detail;
      return VANILLA_RENDERER_BRAND in detail ? detailWrapperVanilla : detailWrapper;
    };

    const rawRowData = createRawRowsMemo();
    const rawPinnedTop = createRawRowsMemo();
    const rawPinnedBottom = createRawRowsMemo();

    const eventOptions: Partial<GridOptions<any>> = {
      componentMountAdapter: mountAdapter,
      onGridReady: (e) => {
        api = e.api;
        unwrapApiInputs(e.api);
        emit('gridReady', e);
      },
      onRowClicked: (e) => emit('rowClicked', e),
      onCellClicked: (e) => emit('cellClicked', e),
      onCellContextMenu: (e) => emit('cellContextMenu', e),
      onCellValueChanged: (e) => emit('cellValueChanged', e),
      onSelectionChanged: (e) => emit('selectionChanged', e),
      onSortChanged: (e) => emit('sortChanged', e),
      onFilterChanged: (e) => emit('filterChanged', e),
      onColumnResized: (e) => emit('columnResized', e),
      onColumnMoved: (e) => emit('columnMoved', e),
      onColumnPinned: (e) => emit('columnPinned', e),
      onColumnVisibilityChanged: (e) => emit('columnVisibilityChanged', e),
      onPaginationChanged: (e) => emit('paginationChanged', e),
      onStateChanged: (e) => emit('stateChanged', e),
      onRowDetailToggled: (e) => emit('rowDetailToggled', e),
      onTreeNodeToggled: (e) => emit('treeNodeToggled', e),
      onTreeExpansionChanged: (e) => emit('treeExpansionChanged', e),
      onPivotChanged: (e) => emit('pivotChanged', e),
      onFindChanged: (e) => emit('findChanged', e),
      onCellSelectionChanged: (e) => emit('cellSelectionChanged', e),
      onRowsNearEnd: (e) => emit('rowsNearEnd', e),
      onRowDragEnd: (e) => emit('rowDragEnd', e),
      onModelUpdated: (e) => emit('modelUpdated', e),
      onThemeChanged: (e) => emit('themeChanged', e),
      onLocaleTextChanged: (e) => emit('localeTextChanged', e),
    };

    /** Grid options for the current props. Reads props shallowly (tracked by the watcher). */
    const snapshotProps = (): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const key of OPTION_KEYS) {
        out[key] = props[key];
      }
      // Row objects reach the core raw: its row identity (auto ids, remove by object) relies
      // on object identity, and reading through proxies is slower
      out.rowData = rawRowData(props.rowData);
      out.pinnedTopRowData = rawPinnedTop(props.pinnedTopRowData);
      out.pinnedBottomRowData = rawPinnedBottom(props.pinnedBottomRowData);
      out.detailCellRenderer = detailOption();
      out.getRowId = typeof props.getRowId === 'function' ? getRowIdWrapper : undefined;
      out.isRowMaster = typeof props.isRowMaster === 'function' ? isRowMasterWrapper : undefined;
      out.getDataPath = typeof props.getDataPath === 'function' ? getDataPathWrapper : undefined;
      out.getRowHeight = typeof props.getRowHeight === 'function' ? getRowHeightWrapper : undefined;
      out.getRowHref = typeof props.getRowHref === 'function' ? getRowHrefWrapper : undefined;
      return out;
    };

    onMounted(() => {
      const el = hostRef.value;
      if (!el) return;
      mounted = true;
      const initial = snapshotProps();
      sentOptions = initial;
      api = createGrid(el, {
        ...(initial as unknown as GridOptions<any>),
        ...eventOptions,
      });
    });

    // Diff bound props and forward only changed options to the grid. The getter only reads
    // props; the grid is called from the callback, which runs untracked, so whatever the core
    // reads during updateOptions (row objects, user callbacks) never becomes a dependency.
    watch(snapshotProps, (next) => {
      if (!api) return;
      const changed: Record<string, unknown> = {};
      let hasChanges = false;
      for (const key of Object.keys(next)) {
        if (!Object.is(sentOptions[key], next[key])) {
          changed[key] = next[key];
          hasChanges = true;
        }
      }
      sentOptions = next;
      if (hasChanges) {
        api.updateOptions(changed as Partial<GridOptions<any>>);
      }
    });

    onBeforeUnmount(() => {
      mounted = false;
      api?.destroy();
      api = null;
      portalMap.clear();
      portals.value = [];
    });

    expose<StramienGridExpose>({
      getApi: () => api,
    });

    return () =>
      h(Fragment, null, [
        h(
          'div',
          mergeProps(
            {
              ref: hostRef,
              class: 'st-grid-vue-host',
              // Content height: the host follows the grid instead of filling its container
              style: { width: '100%', height: props.heightMode === 'content' ? 'auto' : '100%' },
            },
            attrs,
          ),
        ),
        ...portals.value.map((entry) =>
          h(Teleport, { key: entry.id, to: entry.container }, [
            h(CellErrorBoundary, {
              slotFn: entry.slotName ? slots[entry.slotName] : undefined,
              renderer: (entry.renderer === detailWrapper
                ? props.detailCellRenderer
                : entry.renderer) as object | undefined,
              params: entry.params,
            }),
          ]),
        ),
      ]);
  },
});

/** Names of the grid option props (`rowData`, `columnDefs`, ...), taken from the props table. */
type GridPropKey = keyof typeof gridProps;

/** Event handler props (`onGridReady`, `onCellClicked`, ...), taken from the emits table. */
type GridEventPropKey = `on${Capitalize<keyof typeof gridEmits>}`;

/**
 * The props every component takes (`key`, `ref`, `class`, `style`, ...). Built from its parts
 * because Vue only exports `PublicProps` itself from 3.4.
 */
type PublicProps = VNodeProps & AllowedComponentProps & ComponentCustomProps;

/**
 * The `onXxx` handler props for an emits table of handler signatures. Vue's own `EmitsToProps` is
 * only exported from 3.5; the peer range starts at 3.3.
 */
type EmitsToProps<E extends Record<string, (...args: any[]) => void>> = {
  [K in string & keyof E as `on${Capitalize<K>}`]?: (...args: Parameters<E[K]>) => any;
};

/**
 * Props of {@link StramienGrid} for rows of type `TData`: the grid options it binds, typed like
 * {@link GridOptions}. All of them are optional (`rowData` defaults to `[]`).
 */
export type StramienGridProps<TData = Record<string, unknown>> = Partial<
  Pick<GridOptions<TData>, GridPropKey>
>;

/**
 * Events of {@link StramienGrid}, keyed by emit name (`gridReady`, `cellClicked`, ...). Each
 * payload is the matching {@link GridOptions} event for rows of type `TData`, so
 * `@cell-clicked="(e) => e.data.name"` is checked against the row type.
 */
export type StramienGridEmits<TData = Record<string, unknown>> = {
  [K in GridEventPropKey as K extends `on${infer Name}` ? Uncapitalize<Name> : never]: (
    event: Parameters<NonNullable<GridOptions<TData>[K & keyof GridOptions<TData>]>>[0],
  ) => void;
};

/**
 * Scoped slots of {@link StramienGrid} for rows of type `TData`:
 * - `#cell-<colId>`: renders the cells of that column, with the cell renderer params.
 * - `#editor-<name>`: a custom cell editor (a `cellEditors` name or `cellEditor` string), with
 *   the editor params (`value`, `setValue`, `stopEditing`, ...).
 * - `#detail`: the master/detail panel, with the detail renderer params.
 *
 * The cell value is typed `any`, because a column id does not tell the value's type.
 */
export type StramienGridSlots<TData = Record<string, unknown>> = {
  [K in `cell-${string}`]?: (params: CellRendererParams<TData, any>) => VNodeChild;
} & {
  [K in `editor-${string}`]?: (params: CellEditorComponentParams<TData, any>) => VNodeChild;
} & {
  detail?: (params: DetailCellRendererParams<TData>) => VNodeChild;
};

/**
 * A mounted {@link StramienGrid} for rows of type `TData`, as a template ref gives it: typed
 * `$props`, `$emit` and `$slots`, plus `getApi()`. For a ref, name the row type with an
 * instantiation expression: `ref<InstanceType<typeof StramienGrid<Row>>>()`.
 */
export type StramienGridInstance<TData = Record<string, unknown>> = CreateComponentPublicInstance<
  StramienGridProps<TData> & EmitsToProps<StramienGridEmits<TData>>,
  StramienGridExpose<TData>,
  EmptyObject,
  EmptyObject,
  EmptyObject,
  ComponentOptionsMixin,
  ComponentOptionsMixin,
  StramienGridEmits<TData>,
  PublicProps,
  EmptyObject,
  false,
  EmptyObject,
  SlotsType<StramienGridSlots<TData>>
>;

// biome-ignore lint/complexity/noBannedTypes: the "nothing" value Vue's instance type expects
type EmptyObject = {};

/**
 * The type of {@link StramienGrid}: a component generic over the row type. `TData` is inferred
 * from the bound props (usually `rowData` or `columnDefs`), in templates (vue-tsc / Volar) as
 * well as in `new`-style type checks.
 *
 * The second signature cannot be called (its props are `never`); it is what `h()` and a bare
 * `InstanceType<typeof StramienGrid>` resolve to, so render functions and untyped refs keep
 * the loose `any` row type. A mistake in template props still fails the first signature and
 * is reported.
 */
export interface StramienGridComponent {
  new <TData = Record<string, unknown>>(
    props: StramienGridProps<TData> & EmitsToProps<StramienGridEmits<TData>> & PublicProps,
  ): StramienGridInstance<TData>;
  new (props: never): StramienGridInstance<any>;
}

/**
 * The Stramien data grid as a Vue 3 component, generic over the row type: with
 * `:row-data="rows"` (a `Row[]`), the column definitions, callbacks such as `getRowId`, the
 * event payloads and the `#cell-*`, `#editor-*` and `#detail` slot params are typed for `Row`.
 */
export const StramienGrid = StramienGridImpl as unknown as StramienGridComponent;
