import type { ContextMenuBuiltInItem, GridApi, GridOptions, RowNode } from '../api/types.js';
import type { ContextMenuBuiltIn } from '../renderer/context-menu-view.js';
import type { ExportControl, ExportStatusPort } from '../renderer/export-controls.js';
import { type KeyHandler, orderKeyHandlers } from '../renderer/keyboard-controller.js';
import type { PopoverHost } from '../renderer/popover-host.js';
import type { RendererContext } from '../renderer/renderer-context.js';
import type { ToolbarSlot } from '../renderer/toolbar-view.js';
import type { GridCoreInternals } from './grid-core-internals.js';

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
 * What a module's core half may use of the grid core. The core passes itself, so the members
 * are live: `options` is the current options object after an `updateOptions`. The core half is
 * set up before the api is built, so read `api` when a hook runs, not during setup. `exporter`
 * gives the rows and columns every export writes, and saves a file. `pivot` is the core's
 * pivot state (whether pivot mode is in effect, and the flag that a recompute changed the
 * columns); `hierarchy` brings row grouping up to date after a change of pivot mode.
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
  | 'recomputeAndRender'
  | 'emitStateChanged'
>;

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

/** The stages of the client-side row pipeline a module's core half adds. */
export interface CorePipelineStages<TData> {
  /** Generates pivot mode's columns during the tree build (see ResolveColumnsStage). */
  resolveColumns?: ResolveColumnsStage<TData>;
}

/**
 * What a module's core half gives the grid core.
 *
 * Wired so far: api methods, the `resolveColumns` pipeline stage, default context menu items
 * and `destroy`. The other hook kinds (pipeline stages such as `afterRecompute`) are each added
 * here by the first step that moves a feature needing them, together with the code that runs
 * them, so no field exists that the core would silently ignore.
 */
export interface CoreFeature<TData> {
  /**
   * `GridApi` methods this module builds. Each must be listed in MODULE_METHODS
   * (missing-features.ts), so a grid without the module answers it with a stub. They are
   * guarded like the core's own methods (see guardApi).
   */
  api?: Partial<GridApi<TData>>;
  /** Stages of the client-side row pipeline. Of each kind the first module's stage runs. */
  pipeline?: CorePipelineStages<TData>;
  /**
   * Built-in items this module adds to the context menu's default items, after the core's own
   * (read each time the menu opens). The renderer half renders them (see
   * RendererFeature.contextMenuBuiltIns).
   */
  defaultContextMenuItems?(): readonly ContextMenuBuiltInItem[];
  /** Runs when the grid is destroyed, in the reverse of setup order. */
  destroy?(): void;
}

/**
 * What a module's renderer half may use of the renderer: the grid's root element, its text,
 * its live region, its lifetime and the ownership checks that keep it out of nested grids,
 * the anchor name its popovers position by, the shared popover, whether rows show as cards,
 * and the toolbar's export status that an export control reports to.
 */
export type RendererModuleHost<TData> = Pick<
  RendererContext<TData>,
  'rootEl' | 't' | 'announce' | 'signal' | 'isDestroyed' | 'ownsCell' | 'ownQuery' | 'anchorName'
> & {
  /** The toolbar text confirming the last export (see ExportControls). */
  exportStatus: ExportStatusPort;
  /** The shared popover of the column menu, the filter and the column chooser. */
  popoverHost: Pick<PopoverHost, 'open' | 'close'>;
  /** Whether rows show as cards (read when a hook runs: the layout is set up later). */
  isCardMode(): boolean;
};

/**
 * What a module's renderer half gives the renderer.
 *
 * Wired so far: key handlers, an export control, a toolbar slot, context menu built-ins and
 * `destroy`. The other hook kinds (cell and row decorators, after-render hooks, header and
 * footer slots) are each added here by the first step that moves a feature needing them.
 */
// biome-ignore lint/correctness/noUnusedVariables: hooks added later take the row type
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
  /**
   * Context menu items this module renders, by built-in item name (such as `'exportExcel'`).
   * Without the module, the menu leaves such an item out.
   */
  contextMenuBuiltIns?: Readonly<Partial<Record<ContextMenuBuiltInItem, ContextMenuBuiltIn>>>;
  /** Runs when the renderer is destroyed, in the reverse of setup order. */
  destroy?(): void;
}

/**
 * One optional feature of the grid (see the top of this file). `TCore` is what its core half
 * gives; its renderer half receives that same object, so the two halves of one grid can talk
 * without any state on the module object, which every grid shares.
 */
export interface GridModule<
  TData = unknown,
  TCore extends CoreFeature<TData> = CoreFeature<TData>,
> {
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
  | 'contextMenuBuiltIn'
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
 * is logged, and a module whose setup failed is left out of the rest.
 */
export class ModuleRegistry<TData> {
  /** The modules in setup order (see resolveModuleOrder). */
  readonly modules: readonly GridModule<TData>[];
  /** Modules whose setup threw: their other half is not set up. */
  private readonly failed = new Set<string>();
  private coreFeatures: { id: string; feature: CoreFeature<TData> }[] = [];
  private rendererFeatures: { id: string; feature: RendererFeature<TData> }[] = [];

  constructor(modules: readonly GridModule<TData>[]) {
    this.modules = resolveModuleOrder(modules);
  }

  /** Whether a module with this id is set up (and its setup has not failed). */
  has(id: string): boolean {
    return !this.failed.has(id) && this.modules.some((module) => module.id === id);
  }

  /** Sets up the core half of every module, in order. */
  setupCore(host: CoreModuleHost<TData>): void {
    for (const module of this.modules) {
      if (!module.core || this.failed.has(module.id)) continue;
      const feature = this.setup(module.id, 'core', () => module.core!(host));
      if (feature) this.coreFeatures.push({ id: module.id, feature });
    }
  }

  /** Sets up the renderer half of every module, in order. */
  setupRenderer(host: RendererModuleHost<TData>): void {
    for (const module of this.modules) {
      if (!module.renderer || this.failed.has(module.id)) continue;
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
      this.failed.add(id);
      console.error(`[stramien] module "${id}" failed in ${half} setup and was left out.`, err);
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
