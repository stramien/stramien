import {
  type CellEditorComponentParams,
  type CellRendererParams,
  type ComponentMountAdapter,
  type DetailCellRendererParams,
  type GridApi,
  type GridModule,
  type GridOptions,
  markVanillaRenderer,
  VANILLA_RENDERER_SYMBOL,
  type VanillaCellRendererFn,
} from '@stramien/core/modular';
import {
  Component,
  type ComponentType,
  type CSSProperties,
  type ErrorInfo,
  memo,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { createPortal, flushSync } from 'react-dom';

const VANILLA_RENDERER_BRAND = VANILLA_RENDERER_SYMBOL;

/**
 * Marks a function as a plain DOM cell renderer (returns an HTMLElement or string), so the
 * grid core renders it directly instead of mounting it as a React component.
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

function isReactCellRenderer(renderer: unknown): boolean {
  if (!renderer) return false;
  if (typeof renderer === 'function') {
    return !(VANILLA_RENDERER_BRAND in renderer);
  }
  // React.memo / React.forwardRef / React.lazy are objects with $$typeof
  return typeof renderer === 'object' && '$$typeof' in (renderer as object);
}

function isClassComponent(renderer: unknown): boolean {
  return (
    typeof renderer === 'function' &&
    Boolean(
      (renderer as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent,
    )
  );
}

/** Appends a DOM node produced by a plain (unbranded) renderer function. */
function DomNodeHost({ node }: { node: Node }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.appendChild(node);
    return () => {
      if (node.parentNode === host) host.removeChild(node);
    };
  }, [node]);
  return <span ref={ref} style={{ display: 'contents' }} />;
}

/**
 * Renders a plain function renderer. It is called like a function component (its hooks
 * belong to this host, which is created once per renderer), so React components work as
 * before, and a function that returns a DOM node — a vanilla renderer that was not wrapped
 * in vanillaRenderer() — is mounted as DOM instead of crashing React.
 */
function FunctionRendererHost({
  renderer,
  params,
}: {
  renderer: (p: AnyParams) => unknown;
  params: AnyParams;
}) {
  const result = renderer(params);
  if (typeof Node !== 'undefined' && result instanceof Node) {
    return <DomNodeHost node={result} />;
  }
  return result as ReactNode;
}

interface CellBoundaryProps {
  children: ReactNode;
  /** The cell's current params: a new object resets a failed boundary. */
  params: AnyParams;
}

/**
 * Keeps an error in one cell renderer from unmounting the whole React tree. The failed cell
 * renders empty until its params change (for example after a transaction fixes the value),
 * then it tries to render again.
 */
class CellErrorBoundary extends Component<CellBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidUpdate(prev: CellBoundaryProps, prevState: { failed: boolean }): void {
    // prevState.failed: the commit that caught the error (often from a params update) also
    // sees new params, and resetting then would run the renderer and log the error twice
    if (prevState.failed && this.state.failed && prev.params !== this.props.params) {
      this.setState({ failed: false });
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[stramien] A cell renderer threw an error', error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

function renderCellContent(renderer: unknown, params: AnyParams): ReactNode {
  if (typeof renderer === 'function' && !isClassComponent(renderer)) {
    return (
      <FunctionRendererHost renderer={renderer as (p: AnyParams) => unknown} params={params} />
    );
  }
  const Comp = renderer as ComponentType<any>;
  return <Comp {...params} />;
}

interface PortalEntry {
  id: string;
  container: HTMLElement;
  renderer: unknown;
  params: AnyParams;
  /**
   * The renderer is the stable detailCellRenderer wrapper, which calls the latest prop: the
   * portal also re-renders when that prop changes (an inline renderer reading parent state).
   */
  followsDetailProp: boolean;
}

/**
 * The mounted portals, kept outside StramienGrid's state so a portal change re-renders only
 * the PortalLayer, not the grid component (and not its options-diff effect).
 */
interface PortalStore {
  /** Current entries; replaced (never mutated) on every change, so it is a stable snapshot. */
  entries: PortalEntry[];
  listeners: Set<() => void>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => PortalEntry[];
  /** Publishes new entries and notifies the PortalLayer. */
  set: (entries: PortalEntry[]) => void;
}

const NO_PORTALS: PortalEntry[] = [];

function createPortalStore(): PortalStore {
  const store: PortalStore = {
    entries: NO_PORTALS,
    listeners: new Set(),
    subscribe: (listener) => {
      store.listeners.add(listener);
      return () => store.listeners.delete(listener);
    },
    getSnapshot: () => store.entries,
    set: (entries) => {
      store.entries = entries;
      for (const listener of store.listeners) listener();
    },
  };
  return store;
}

/**
 * One cell's portal. Memoised on the entry object: update() replaces the entry when the
 * params change, so an unchanged cell is skipped when other cells mount, update or unmount.
 */
const PortalCell = memo(
  function PortalCell({ entry }: { entry: PortalEntry; detailRenderer: unknown }) {
    return createPortal(
      <CellErrorBoundary params={entry.params}>
        {renderCellContent(entry.renderer, entry.params)}
      </CellErrorBoundary>,
      entry.container,
    );
  },
  (prev, next) => prev.entry === next.entry && prev.detailRenderer === next.detailRenderer,
);

/**
 * Renders all cell portals. Memoised on a stable store and the detailCellRenderer prop, so a
 * render of StramienGrid (for example a parent state change) does not reach the cells.
 */
const PortalLayer = memo(function PortalLayer({
  store,
  detailRenderer,
}: {
  store: PortalStore;
  detailRenderer: unknown;
}) {
  const entries = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return (
    <>
      {entries.map((entry) => (
        <PortalCell
          key={entry.id}
          entry={entry}
          detailRenderer={entry.followsDetailProp ? detailRenderer : undefined}
        />
      ))}
    </>
  );
});

export interface StramienGridProps<TData = Record<string, unknown>>
  extends Omit<GridOptions<TData>, 'componentMountAdapter'> {
  className?: string;
  style?: CSSProperties;
}

/** Event props. The grid receives stable wrappers that always call the latest prop. */
const EVENT_KEYS = [
  'onGridReady',
  'onRowClicked',
  'onCellClicked',
  'onCellContextMenu',
  'onRowDragEnd',
  'onCellValueChanged',
  'onSelectionChanged',
  'onSortChanged',
  'onFilterChanged',
  'onColumnResized',
  'onColumnMoved',
  'onColumnPinned',
  'onColumnVisibilityChanged',
  'onPaginationChanged',
  'onStateChanged',
  'onRowDetailToggled',
  'onTreeNodeToggled',
  'onTreeExpansionChanged',
  'onPivotChanged',
  'onFindChanged',
  'onCellSelectionChanged',
  'onModelUpdated',
  'onThemeChanged',
  'onLocaleTextChanged',
] as const satisfies readonly (keyof GridOptions)[];

/**
 * Function props whose presence changes grid behaviour. They are wrapped too (so inline
 * arrow functions do not re-key rows or re-render on every parent render), but the wrapper
 * is only passed while the prop is set.
 */
const OPTIONAL_FN_KEYS = [
  'getRowId',
  'isRowMaster',
  'getDataPath',
  'getRowHeight',
  'getRowHref',
  // Only passed while set, so grids without it skip the scroll check
  'onRowsNearEnd',
  // Turns the context menu on while set
  'getContextMenuItems',
] as const satisfies readonly (keyof GridOptions)[];

const WRAPPED_KEYS = new Set<string>([...EVENT_KEYS, ...OPTIONAL_FN_KEYS, 'detailCellRenderer']);

type Options<TData> = Omit<StramienGridProps<TData>, 'className' | 'style'>;

/**
 * Creates the grid in `el`: `createGrid` for `@stramien/react`, `createGridCore` with the
 * component's `modules` for `@stramien/react/modular`.
 */
export type CreateGridFn = <TData>(
  el: HTMLElement,
  options: GridOptions<TData>,
  modules: readonly GridModule<TData>[] | undefined,
) => GridApi<TData>;

/** Props of the component `createStramienGrid` builds: the grid options plus `modules`. */
export interface StramienGridHostProps<TData> extends StramienGridProps<TData> {
  modules?: readonly GridModule<TData>[];
}

/** Whether two module lists hold the same modules in the same order. */
function sameModules(
  a: readonly unknown[] | undefined,
  b: readonly unknown[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((module, i) => module === b[i]);
}

/**
 * The grid component both entries of the package share. The public `StramienGrid` of each
 * entry renders it with its own `create`, so `@stramien/react/modular` never imports
 * `createGrid` and a bundler can leave the modules an app does not pass out.
 */
export function GridHost<TData = Record<string, unknown>>(
  props: StramienGridHostProps<TData> & { create: CreateGridFn },
) {
  const { className, style, modules, create, ...gridOptions } = props;
  // Modules are read once, when the grid is created, like createGridCore's
  const modulesRef = useRef(modules);
  const modulesWarnedRef = useRef(false);
  if (!modulesWarnedRef.current && !sameModules(modulesRef.current, modules)) {
    modulesWarnedRef.current = true;
    console.warn(
      '[stramien] StramienGrid: `modules` changed after the grid was created; the change is ignored. Give the component a new `key` to create the grid again with other modules.',
    );
  }
  const hostRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<GridApi<TData> | null>(null);
  const latestRef = useRef<Options<TData>>(gridOptions);
  latestRef.current = gridOptions;
  /** Options as last sent to the grid; only differences are sent on re-render. */
  const sentRef = useRef<Partial<GridOptions<TData>>>({});

  const portalMapRef = useRef(new Map<string, PortalEntry>());
  const portalCounterRef = useRef(0);
  const flushScheduledRef = useRef(false);
  const mountedRef = useRef(false);
  const portalStoreRef = useRef<PortalStore | null>(null);
  if (!portalStoreRef.current) portalStoreRef.current = createPortalStore();
  const portalStore = portalStoreRef.current;

  const wrappersRef = useRef<Record<string, (...args: never[]) => unknown> | null>(null);
  if (!wrappersRef.current) {
    const wrappers: Record<string, (...args: never[]) => unknown> = {};
    for (const key of WRAPPED_KEYS) {
      wrappers[key] = (...args: never[]) => {
        const fn = (latestRef.current as Record<string, unknown>)[key];
        if (typeof fn === 'function') return fn(...args);
        // isRowMaster wrapper is only installed while the prop exists; default to "master"
        return key === 'isRowMaster' ? true : undefined;
      };
    }
    // detailCellRenderer: an inline function would change identity on every render and make
    // the grid re-render all rows. Pass a stable wrapper that calls the latest function; a
    // vanillaRenderer() function gets a branded wrapper so the core still renders it as DOM.
    const callDetail = (params: never) =>
      (latestRef.current.detailCellRenderer as unknown as (p: never) => unknown)(params);
    wrappers.detailCellRenderer = callDetail;
    wrappers.detailCellRendererVanilla = vanillaRenderer(((params: never) =>
      callDetail(params)) as unknown as VanillaCellRendererFn) as unknown as (
      ...args: never[]
    ) => unknown;
    wrappersRef.current = wrappers;
  }

  /** Grid options for the current props: plain values plus wrappers for function props. */
  const toGridOptions = (options: Options<TData>): Partial<GridOptions<TData>> => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(options)) {
      if (!WRAPPED_KEYS.has(key)) out[key] = value;
    }
    for (const key of EVENT_KEYS) out[key] = wrappersRef.current![key];
    for (const key of OPTIONAL_FN_KEYS) {
      out[key] = typeof options[key] === 'function' ? wrappersRef.current![key] : undefined;
    }
    const detail = options.detailCellRenderer;
    out.detailCellRenderer =
      typeof detail === 'function' && !isClassComponent(detail)
        ? VANILLA_RENDERER_BRAND in detail
          ? wrappersRef.current!.detailCellRendererVanilla
          : wrappersRef.current!.detailCellRenderer
        : detail;
    return out as Partial<GridOptions<TData>>;
  };

  const schedulePortalSync = () => {
    if (flushScheduledRef.current) return;
    flushScheduledRef.current = true;
    queueMicrotask(() => {
      flushScheduledRef.current = false;
      if (!mountedRef.current) return;
      // Commit portal changes before the browser paints, so recycled cells never show
      // a blank frame (a plain state update could be rendered in a later task)
      flushSync(() => portalStore.set([...portalMapRef.current.values()]));
    });
  };

  const mountPortal = (
    prefix: string,
    container: HTMLElement,
    renderer: unknown,
    params: AnyParams,
  ) => {
    const id = `${prefix}-${++portalCounterRef.current}`;
    // Render into an element this adapter owns. The core may clear or replace the cell's
    // children at any time (live patches, editing); React must only ever remove nodes from
    // a parent it controls, otherwise its deferred unmount throws "removeChild" errors.
    const portalHost = document.createElement('div');
    portalHost.className = 'st-react-cell';
    portalHost.style.display = 'contents';
    container.appendChild(portalHost);
    const followsDetailProp = renderer === wrappersRef.current!.detailCellRenderer;
    portalMapRef.current.set(id, {
      id,
      container: portalHost,
      renderer,
      params,
      followsDetailProp,
    });
    schedulePortalSync();
    return {
      // New params for the same component (another field of the row changed): re-render
      // the portal with them, keeping the component's state
      update: (nextParams: AnyParams) => {
        const entry = portalMapRef.current.get(id);
        if (!entry) return;
        portalMapRef.current.set(id, { ...entry, params: nextParams });
        schedulePortalSync();
      },
      destroy: () => {
        // Detach right away so stale content never shows next to its replacement; React
        // unmounts the portal from the detached host on the next sync.
        portalHost.remove();
        if (portalMapRef.current.delete(id)) {
          schedulePortalSync();
        }
      },
    };
  };

  const mountAdapterRef = useRef<ComponentMountAdapter>({
    canMount: (renderer) => isReactCellRenderer(renderer),
    mount: (container, renderer, params) =>
      mountPortal('st-react-portal', container, renderer, params),
    // Custom editors: React components given in cellEditors or as { component }
    canMountEditor: (editor) => isReactCellRenderer(editor),
    mountEditor: (container, editor, params) =>
      mountPortal('st-react-editor-portal', container, editor, params),
    canMountDetail: (renderer) => isReactCellRenderer(renderer),
    mountDetail: (container, renderer, params) =>
      mountPortal('st-react-detail-portal', container, renderer, params),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: the grid is created once per mount; later prop changes go through updateOptions below.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    mountedRef.current = true;

    const initial = toGridOptions(latestRef.current);
    sentRef.current = initial;
    const api = create<TData>(
      el,
      { ...(initial as GridOptions<TData>), componentMountAdapter: mountAdapterRef.current },
      modulesRef.current,
    );
    apiRef.current = api;

    return () => {
      mountedRef.current = false;
      api.destroy();
      apiRef.current = null;
      portalMapRef.current.clear();
      portalStore.set(NO_PORTALS);
    };
  }, []);

  // After every render, send only the options whose values changed since the last update.
  // Re-sending unchanged props would overwrite state the grid changed itself (rows from
  // applyTransaction, the user's search text, theme set through the API, ...).
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    const next = toGridOptions(latestRef.current);
    const prev = sentRef.current;
    const changed: Record<string, unknown> = {};
    let hasChanges = false;
    for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
      const value = (next as Record<string, unknown>)[key];
      if (!Object.is((prev as Record<string, unknown>)[key], value)) {
        changed[key] = value;
        hasChanges = true;
      }
    }
    sentRef.current = next;
    if (hasChanges) api.updateOptions(changed as Partial<GridOptions<TData>>);
  });

  return (
    <>
      <div
        ref={hostRef}
        className={className}
        style={{
          width: '100%',
          // Content height: the host follows the grid instead of filling its container
          height: gridOptions.heightMode === 'content' ? 'auto' : '100%',
          ...style,
        }}
      />
      <PortalLayer store={portalStore} detailRenderer={gridOptions.detailCellRenderer} />
    </>
  );
}
