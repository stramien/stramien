import type { GridOptions } from '../api/types.js';
import { type KeyHandler, orderKeyHandlers } from '../renderer/keyboard-controller.js';
import type { RendererContext } from '../renderer/renderer-context.js';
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
 * set up before the api is built, so read `api` when a hook runs, not during setup.
 */
export type CoreModuleHost<TData> = Pick<GridCoreInternals<TData>, 'options' | 'api' | 't'>;

/**
 * What a module's core half gives the grid core.
 *
 * Only `destroy` is wired so far. The other hook kinds (api methods, pipeline stages such as
 * `resolveColumns` and `afterRecompute`, context menu items) are each added here by the first
 * step that moves a feature needing them, together with the code that runs them, so no field
 * exists that the core would silently ignore.
 */
// biome-ignore lint/correctness/noUnusedVariables: hooks added later take the row type
export interface CoreFeature<TData> {
  /** Runs when the grid is destroyed, in the reverse of setup order. */
  destroy?(): void;
}

/**
 * What a module's renderer half may use of the renderer: the grid's root element, its text,
 * its live region, its lifetime and the ownership checks that keep it out of nested grids.
 */
export type RendererModuleHost<TData> = Pick<
  RendererContext<TData>,
  'rootEl' | 't' | 'announce' | 'signal' | 'isDestroyed' | 'ownsCell' | 'ownQuery'
>;

/**
 * What a module's renderer half gives the renderer.
 *
 * Only `keyHandlers` and `destroy` are wired so far. The other hook kinds (cell and row
 * decorators, after-render hooks, toolbar, header and footer slots, context menu built-ins)
 * are each added here by the first step that moves a feature needing them.
 */
// biome-ignore lint/correctness/noUnusedVariables: hooks added later take the row type
export interface RendererFeature<TData> {
  /**
   * Steps of the grid's keydown chain. They run with the core's own steps in the fixed order
   * of KEY_HANDLER_ORDER (by id), whichever module gives them.
   */
  keyHandlers?: readonly KeyHandler[];
  /** Runs when the renderer is destroyed, in the reverse of setup order. */
  destroy?(): void;
}

/** One optional feature of the grid (see the top of this file). */
export interface GridModule<TData = unknown> {
  /** Unique among the grid's modules; names the module in errors and in `requires`. */
  readonly id: string;
  /**
   * Ids of the modules this one needs. They are set up before it; a module whose requirement
   * is missing is logged and left out.
   */
  readonly requires?: readonly string[];
  /** The `GridOptions` keys that only take effect with this module. */
  readonly optionKeys?: readonly OptionKey[];
  core?(host: CoreModuleHost<TData>): CoreFeature<TData>;
  renderer?(host: RendererModuleHost<TData>): RendererFeature<TData>;
}

/** What the renderer takes of the registry: the renderer halves and their hooks. */
export type RendererModulePort<TData> = Pick<
  ModuleRegistry<TData>,
  'setupRenderer' | 'keyHandlers' | 'destroyRenderer'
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
      const feature = this.setup(module.id, 'renderer', () => module.renderer!(host));
      if (feature) this.rendererFeatures.push({ id: module.id, feature });
    }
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
