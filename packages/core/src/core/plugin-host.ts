import type {
  ContextMenuItemDef,
  ContextMenuParams,
  GridApi,
  GridPlugin,
  GridPluginHost,
  GridPluginInstance,
  GridPluginToolbarItem,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { getRawCellValue } from '../pipeline/filter-engine.js';
import { optionValidationEnabled } from './validate-options.js';

/** What plugins see of the renderer: the grid's elements and the toolbar refresh. */
export interface PluginViewPort {
  getRootElement(): HTMLElement;
  getMainElement(): HTMLElement;
  refreshToolbar(): void;
}

/** What the plugin host needs from the grid. */
export interface PluginHostDeps<TData> {
  getApi(): GridApi<TData>;
  /** The renderer (read on every call). */
  getView(): PluginViewPort;
  /**
   * Whether the grid runs the module with this id: a plugin's `getContextMenuItems` needs the
   * context menu module (`contextMenu`).
   */
  hasModule(id: string): boolean;
  isDestroyed(): boolean;
}

/**
 * The grid's plugins (from the `plugins` option and `api.registerPlugin`) and the items they
 * add to the toolbar and the context menu. The context menu module (features/context-menu.ts)
 * puts a cell's menu together, with the plugins' items.
 */
export class PluginHostController<TData> {
  private pluginEntries = new Map<
    string,
    {
      plugin: GridPlugin<TData>;
      instance: GridPluginInstance<TData>;
      imperative: boolean;
      /** The `registerPlugin` call that owns the entry; its unregister function checks it. */
      registration: object | null;
    }
  >();

  /**
   * Plugins warned about a `getContextMenuItems` that shows nowhere (no context menu module):
   * one warning per plugin id and grid.
   */
  private readonly menuWarned = new Set<string>();

  constructor(private readonly deps: PluginHostDeps<TData>) {}

  private createPluginHost(): GridPluginHost<TData> {
    const view = this.deps.getView();
    return {
      api: this.deps.getApi(),
      rootEl: view.getRootElement(),
      mainEl: view.getMainElement(),
      refreshToolbar: () => {
        if (!this.deps.isDestroyed()) this.deps.getView().refreshToolbar();
      },
    };
  }

  collectPluginToolbarItems(): GridPluginToolbarItem[] {
    if (this.pluginEntries.size === 0) return [];
    const items: GridPluginToolbarItem[] = [];
    for (const entry of this.pluginEntries.values()) {
      const contributed = this.callPlugin(entry.plugin, 'getToolbarItems', () =>
        entry.instance.getToolbarItems?.(),
      );
      if (contributed && contributed.length > 0) items.push(...contributed);
    }
    return items;
  }

  /** The items every plugin adds to the context menu of a cell, in registration order. */
  collectPluginContextMenuItems(
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
  ): ContextMenuItemDef<TData>[] {
    if (this.pluginEntries.size === 0) return [];
    const api = this.deps.getApi();
    const params: ContextMenuParams<TData> = {
      api,
      node,
      data: node.data,
      colDef,
      value: getRawCellValue(node, colDef, api),
      rowIndex,
    };
    const items: ContextMenuItemDef<TData>[] = [];
    for (const entry of this.pluginEntries.values()) {
      const contributed = this.callPlugin(entry.plugin, 'getContextMenuItems', () =>
        entry.instance.getContextMenuItems?.(params),
      );
      if (contributed && contributed.length > 0) items.push(...contributed);
    }
    return items;
  }

  syncOptionPlugins(nextPlugins: GridPlugin<TData>[] = []): void {
    // A late update from a framework after destroy must not set plugins up again
    if (this.deps.isDestroyed()) return;
    const nextById = new Map<string, GridPlugin<TData>>();
    for (const plugin of nextPlugins) {
      if (plugin) nextById.set(plugin.id, plugin);
    }
    let toolbarMayHaveChanged = false;
    for (const [id, entry] of [...this.pluginEntries]) {
      if (entry.imperative) continue;
      if (!nextById.has(id)) {
        this.pluginEntries.delete(id);
        this.callPlugin(entry.plugin, 'destroy', () => entry.instance.destroy?.());
        toolbarMayHaveChanged = true;
      }
    }
    const host = this.createPluginHost();
    for (const [id, plugin] of nextById) {
      const existing = this.pluginEntries.get(id);
      if (existing) {
        existing.plugin = plugin;
        this.callPlugin(plugin, 'update', () => existing.instance.update?.(plugin));
        toolbarMayHaveChanged = true;
        continue;
      }
      const instance = this.setupPlugin(plugin, host);
      if (!instance) continue;
      this.pluginEntries.set(id, { plugin, instance, imperative: false, registration: null });
      toolbarMayHaveChanged = true;
    }
    if (toolbarMayHaveChanged && !this.deps.isDestroyed()) {
      this.deps.getView().refreshToolbar();
    }
  }

  /**
   * Runs a hook of a plugin. A plugin that throws is reported, and the grid goes on without
   * what the hook would have given.
   */
  private callPlugin<R>(plugin: GridPlugin<TData>, hook: string, run: () => R): R | undefined {
    try {
      return run();
    } catch (err) {
      console.error(`[stramien] plugin "${plugin.id}" failed in ${hook}.`, err);
      return undefined;
    }
  }

  /**
   * Runs `plugin.setup`. A plugin that throws is reported and left out, so that it cannot
   * take the grid down with it.
   */
  private setupPlugin(
    plugin: GridPlugin<TData>,
    host: GridPluginHost<TData>,
  ): GridPluginInstance<TData> | null {
    let instance: GridPluginInstance<TData>;
    try {
      instance = plugin.setup(host) ?? {};
    } catch (err) {
      console.error(`[stramien] plugin "${plugin.id}" failed in setup and was skipped.`, err);
      return null;
    }
    this.warnMenuWithoutModule(plugin, instance);
    return instance;
  }

  /**
   * Development only: a plugin that adds context menu items to a grid without the context menu
   * module would do nothing, silently. Warns once per plugin id and grid; never calls the hook.
   */
  private warnMenuWithoutModule(
    plugin: GridPlugin<TData>,
    instance: GridPluginInstance<TData>,
  ): void {
    if (typeof instance.getContextMenuItems !== 'function' || this.menuWarned.has(plugin.id)) {
      return;
    }
    if (this.deps.hasModule('contextMenu') || !optionValidationEnabled()) return;
    this.menuWarned.add(plugin.id);
    console.warn(
      `[stramien] plugin "${plugin.id}": getContextMenuItems needs the "contextMenu" module, which this grid was created without: add it to the modules list (createGridCore, or the modules prop of the framework component). Its items are not shown.`,
    );
  }

  registerPluginInternal(plugin: GridPlugin<TData>): () => void {
    if (this.deps.isDestroyed()) return () => {};
    // The unregister function below removes the entry only while this call still owns it:
    // a later `registerPlugin` with the same id takes it over, an option sync does not
    const registration = {};
    const existing = this.pluginEntries.get(plugin.id);
    if (existing) {
      existing.plugin = plugin;
      existing.imperative = true;
      existing.registration = registration;
      this.callPlugin(plugin, 'update', () => existing.instance.update?.(plugin));
      this.deps.getView().refreshToolbar();
    } else {
      const instance = this.setupPlugin(plugin, this.createPluginHost());
      if (!instance) return () => {};
      this.pluginEntries.set(plugin.id, { plugin, instance, imperative: true, registration });
      this.deps.getView().refreshToolbar();
    }
    return () => {
      const current = this.pluginEntries.get(plugin.id);
      if (!current || current.registration !== registration) return;
      this.pluginEntries.delete(plugin.id);
      this.callPlugin(current.plugin, 'destroy', () => current.instance.destroy?.());
      if (!this.deps.isDestroyed()) this.deps.getView().refreshToolbar();
    };
  }

  /** Destroys every plugin (on grid destroy). */
  destroyAll(): void {
    for (const entry of this.pluginEntries.values()) {
      this.callPlugin(entry.plugin, 'destroy', () => entry.instance.destroy?.());
    }
    this.pluginEntries.clear();
  }
}
