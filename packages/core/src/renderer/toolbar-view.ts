import type { GridLayout, GridPluginToolbarItem } from '../api/types.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { ExportControls } from './export-controls.js';
import type { RendererContext } from './renderer-context.js';
import { SEARCH_ICON, svgIcon } from './svg-icon.js';

/**
 * A bar a module places under the toolbar (the group bar). The renderer puts its element right
 * after the toolbar's, and the toolbar renders it first each time it renders itself.
 */
export interface ToolbarSlot {
  /** The bar's element, created by the module. */
  readonly el: HTMLElement;
  render(): void;
  /**
   * Which column menu items the bar takes over while it shows (its element is not hidden):
   * with `rows` the column menu leaves the row group items of the other columns to it, with
   * `pivot` the pivot items. Null when it takes over none.
   */
  columnMenuTakeover?(): { rows: boolean; pivot: boolean } | null;
}

/**
 * The toolbar's column chooser button, which a module gives (the column menu module,
 * features/column-menu.ts). The toolbar places it after the plugin items and before the
 * export buttons, and shows it while `isEnabled()`.
 */
export interface ColumnChooserSlot {
  /** Creates the button (`.st-column-chooser-btn`); a click opens the column chooser. */
  createButton(): HTMLButtonElement;
  /** `columnChooser` is set: the button shows. */
  isEnabled(): boolean;
}

/**
 * The toolbar's layout toggle (`layoutToggle`), which a module gives (the card layout module,
 * features/card-layout.ts). The toolbar places its group after the Filters button and before
 * the plugin items, and shows it while more than one layout is offered.
 */
export interface LayoutToggleSlot {
  /** The layouts offered, or null for no toggle. */
  layouts(): GridLayout[] | null;
  /** Creates the group (`.st-layout-toggle`), empty until `render` fills it. */
  createGroup(): HTMLDivElement;
  /** One pressed button per layout; null hides the group. */
  render(layouts: GridLayout[] | null): void;
}

/**
 * The toolbar's Filters button (`filterPanel`), which a module gives (the filter panel module,
 * features/filter-ui.ts). The toolbar places it after the tree Expand all / Collapse all
 * buttons and before the layout toggle, and shows it while `isEnabled()`.
 */
export interface FilterPanelToggleSlot {
  /** `filterPanel` is set: the button shows. */
  isEnabled(): boolean;
  /** Creates the button (`.st-filter-panel-btn`); a click shows or hides the filter panel. */
  createButton(): HTMLButtonElement;
  /** Shows or hides the button; while it shows, brings its label and state up to date. */
  sync(show: boolean): void;
}

/**
 * The toolbar's find box (`find`), which a module gives (the find module, features/find.ts).
 * The toolbar places it right after the global search box, and shows the toolbar for it while
 * `config()` is not null.
 */
export interface FindBoxSlot {
  /** `find`, resolved: the box's placeholder, or null for no box. */
  config(): { placeholder?: string } | null;
  /** Creates the box (hidden until `sync` shows it). */
  createBox(): HTMLElement;
  /** Shows or hides the box for `config`, with its placeholder, count and buttons. */
  sync(config: { placeholder?: string } | null): void;
}

/** What the toolbar needs from the grid. */
export type ToolbarViewDeps<TData> = Pick<
  RendererCallbacks<TData>,
  | 'getGlobalSearchConfig'
  | 'getTreeExpandAllControl'
  | 'getPluginToolbarItems'
  | 'onQuickFilterInput'
  | 'onClearAllFilters'
  | 'onExpandAllTreeNodes'
  | 'onCollapseAllTreeNodes'
  | 'getQuickFilterText'
  | 'getFilteredRowCount'
  | 'getTotalRowCount'
  | 'getFilterModel'
> & {
  /** The toolbar element, created with the shell; the toolbar fills it. */
  el: HTMLDivElement;
  /** The modules' bars under the toolbar (the group bar), rendered with the toolbar. */
  slots?: readonly ToolbarSlot[];
  /** The find box, if any. */
  findBox?: FindBoxSlot | null;
  /** The layout toggle, if any. */
  layoutToggle?: LayoutToggleSlot | null;
  /** The column chooser's button, if any. */
  columnChooser?: ColumnChooserSlot | null;
  /** The export buttons (CSV, then the modules' exports) and the export status. */
  exportControls: ExportControls<TData>;
  /** The Filters button, if any. */
  filterPanelToggle?: FilterPanelToggleSlot | null;
};

/**
 * The toolbar above the grid: the global search box, the find box, the result count, the
 * Clear filters button, the tree Expand all / Collapse all buttons, and the places of the
 * Filters button, the layout toggle, the plugin items, the column chooser button and the
 * export buttons. Built once, then shown, hidden and refreshed on each render; rebuilt after
 * reset() (a `localeText` change).
 */
export class ToolbarView<TData> {
  private readonly toolbarEl: HTMLDivElement;
  private searchBoxEl: HTMLDivElement | null = null;
  private searchInputEl: HTMLInputElement | null = null;
  private searchClearBtn: HTMLButtonElement | null = null;
  private resultCountEl: HTMLSpanElement | null = null;
  private clearFiltersBtn: HTMLButtonElement | null = null;
  private columnChooserBtn: HTMLButtonElement | null = null;
  private expandAllTreeBtn: HTMLButtonElement | null = null;
  private collapseAllTreeBtn: HTMLButtonElement | null = null;
  private pluginToolbarEl: HTMLDivElement | null = null;
  private pluginToolbarButtons = new Map<string, { btn: HTMLButtonElement; onClick: () => void }>();
  private toolbarBuilt = false;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: ToolbarViewDeps<TData>,
  ) {
    this.toolbarEl = deps.el;
  }

  /** Builds the toolbar again on the next render (after a `localeText` change). */
  reset(): void {
    this.toolbarBuilt = false;
    this.pluginToolbarEl = null;
    this.pluginToolbarButtons.clear();
  }

  destroy(): void {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
  }

  render(): void {
    for (const slot of this.deps.slots ?? []) slot.render();
    const config = this.deps.getGlobalSearchConfig();
    const showSearch = Boolean(config?.enabled);
    const showChooser = this.deps.columnChooser?.isEnabled() ?? false;
    const showExports = this.deps.exportControls.anyEnabled();
    const showTreeButtons = Boolean(this.deps.getTreeExpandAllControl()?.toolbar);
    const layouts = this.deps.layoutToggle?.layouts() ?? null;
    const showLayouts = layouts !== null && layouts.length > 1;
    const showFilterToggle = this.deps.filterPanelToggle?.isEnabled() ?? false;
    const pluginToolbarItems = this.deps.getPluginToolbarItems();
    const findBar = this.deps.findBox?.config() ?? null;

    if (
      !findBar &&
      !showSearch &&
      !showChooser &&
      !showExports &&
      !showTreeButtons &&
      !showLayouts &&
      !showFilterToggle &&
      pluginToolbarItems.length === 0
    ) {
      this.toolbarEl.hidden = true;
      this.syncPluginToolbarItems(pluginToolbarItems);
      return;
    }
    this.toolbarEl.hidden = false;

    if (!this.toolbarBuilt) {
      this.toolbarEl.replaceChildren();

      const box = document.createElement('div');
      box.className = 'st-search-box';
      box.replaceChildren(svgIcon(SEARCH_ICON));

      const input = document.createElement('input');
      input.type = 'search';
      input.className = 'st-search-input';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.addEventListener('input', () => {
        const val = input.value;
        this.updateSearchClearVisibility(val);
        if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
        const delay = this.deps.getGlobalSearchConfig()?.debounceMs ?? 150;
        if (delay <= 0) {
          this.deps.onQuickFilterInput(val);
        } else {
          this.searchDebounceTimer = setTimeout(() => {
            this.deps.onQuickFilterInput(val);
          }, delay);
        }
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && input.value) {
          e.preventDefault();
          input.value = '';
          this.updateSearchClearVisibility('');
          if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
          this.deps.onQuickFilterInput('');
        }
      });

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'st-search-clear';
      clearBtn.setAttribute('aria-label', this.ctx.t('clearSearch'));
      clearBtn.textContent = '×';
      clearBtn.hidden = true;
      clearBtn.addEventListener('click', () => {
        input.value = '';
        this.updateSearchClearVisibility('');
        if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
        this.deps.onQuickFilterInput('');
        input.focus();
      });

      box.append(input, clearBtn);

      const meta = document.createElement('div');
      meta.className = 'st-toolbar-meta';

      const countSpan = document.createElement('span');
      countSpan.className = 'st-result-count';

      const clearFiltersBtn = document.createElement('button');
      clearFiltersBtn.type = 'button';
      clearFiltersBtn.className = 'st-clear-filters-btn';
      clearFiltersBtn.textContent = this.ctx.t('clearFilters');
      clearFiltersBtn.hidden = true;
      clearFiltersBtn.addEventListener('click', () => {
        this.deps.onClearAllFilters();
      });

      const chooserBtn = this.deps.columnChooser?.createButton() ?? null;

      const exportEls = this.deps.exportControls.buttons();

      const expandAllBtn = document.createElement('button');
      expandAllBtn.type = 'button';
      expandAllBtn.className = 'st-toolbar-btn st-expand-all-btn';
      expandAllBtn.textContent = this.ctx.t('expandAll');
      expandAllBtn.addEventListener('click', () => this.deps.onExpandAllTreeNodes());

      const collapseAllBtn = document.createElement('button');
      collapseAllBtn.type = 'button';
      collapseAllBtn.className = 'st-toolbar-btn st-collapse-all-btn';
      collapseAllBtn.textContent = this.ctx.t('collapseAll');
      collapseAllBtn.addEventListener('click', () => this.deps.onCollapseAllTreeNodes());

      const layoutGroup = this.deps.layoutToggle?.createGroup();

      const filtersBtn = this.deps.filterPanelToggle?.createButton();

      const pluginToolbarEl = document.createElement('div');
      pluginToolbarEl.className = 'st-plugin-toolbar-items';
      pluginToolbarEl.style.display = 'contents';

      meta.append(
        countSpan,
        clearFiltersBtn,
        expandAllBtn,
        collapseAllBtn,
        ...(filtersBtn ? [filtersBtn] : []),
        ...(layoutGroup ? [layoutGroup] : []),
        pluginToolbarEl,
        ...(chooserBtn ? [chooserBtn] : []),
        ...exportEls,
      );
      this.pluginToolbarEl = pluginToolbarEl;
      const findBox = this.deps.findBox?.createBox();
      this.toolbarEl.append(box, ...(findBox ? [findBox] : []), meta);

      this.searchBoxEl = box;
      this.searchInputEl = input;
      this.searchClearBtn = clearBtn;
      this.resultCountEl = countSpan;
      this.clearFiltersBtn = clearFiltersBtn;
      this.columnChooserBtn = chooserBtn;
      this.expandAllTreeBtn = expandAllBtn;
      this.collapseAllTreeBtn = collapseAllBtn;
      this.toolbarBuilt = true;
    }

    if (this.searchBoxEl) {
      this.searchBoxEl.hidden = !showSearch;
    }
    this.deps.findBox?.sync(findBar);
    this.deps.layoutToggle?.render(showLayouts ? layouts : null);
    this.deps.filterPanelToggle?.sync(showFilterToggle);
    if (this.searchInputEl && config) {
      this.searchInputEl.placeholder = config.placeholder;
      this.searchInputEl.setAttribute('aria-label', config.ariaLabel);
    }

    const currentQuery = this.deps.getQuickFilterText();
    if (
      this.searchInputEl &&
      document.activeElement !== this.searchInputEl &&
      this.searchInputEl.value !== currentQuery
    ) {
      this.searchInputEl.value = currentQuery;
    }
    if (this.searchInputEl) {
      this.updateSearchClearVisibility(this.searchInputEl.value);
    }

    const filtered = this.deps.getFilteredRowCount();
    const total = this.deps.getTotalRowCount();
    const hasColumnFilters = Object.keys(this.deps.getFilterModel()).length > 0;
    const hasSearch = currentQuery.trim().length > 0;

    if (this.resultCountEl) {
      this.resultCountEl.hidden = !(config ? config.showResultCount : true);
      // Filtered wording whenever rows are hidden, by an external filter too
      this.resultCountEl.textContent =
        hasColumnFilters || hasSearch || filtered !== total
          ? this.ctx.t('rowCountFiltered', {
              filtered: filtered.toLocaleString(),
              total: total.toLocaleString(),
            })
          : this.ctx.t('rowCount', { count: total.toLocaleString() });
    }

    if (this.clearFiltersBtn) {
      this.clearFiltersBtn.hidden = !(hasColumnFilters || hasSearch);
    }
    if (this.columnChooserBtn) {
      this.columnChooserBtn.hidden = !showChooser;
    }
    this.deps.exportControls.sync();
    if (this.expandAllTreeBtn) this.expandAllTreeBtn.hidden = !showTreeButtons;
    if (this.collapseAllTreeBtn) this.collapseAllTreeBtn.hidden = !showTreeButtons;
    this.syncPluginToolbarItems(pluginToolbarItems);
  }

  private syncPluginToolbarItems(items: GridPluginToolbarItem[]): void {
    const host = this.pluginToolbarEl;
    if (!host) return;
    const nextIds = new Set(items.map((item) => item.id));
    for (const [id, entry] of [...this.pluginToolbarButtons]) {
      if (!nextIds.has(id)) {
        entry.btn.remove();
        this.pluginToolbarButtons.delete(id);
      }
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      let entry = this.pluginToolbarButtons.get(item.id);
      if (!entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-toolbar-btn st-plugin-toolbar-btn';
        btn.dataset.stPluginItem = item.id;
        const created = { btn, onClick: item.onClick };
        btn.addEventListener('click', () => created.onClick());
        this.pluginToolbarButtons.set(item.id, created);
        entry = created;
      } else {
        entry.onClick = item.onClick;
      }
      const btn = entry.btn;
      if (btn.textContent !== item.label) btn.textContent = item.label;
      btn.disabled = Boolean(item.disabled);
      if (item.active !== undefined) {
        btn.setAttribute('aria-pressed', String(Boolean(item.active)));
        btn.classList.toggle('is-active', Boolean(item.active));
      } else {
        btn.removeAttribute('aria-pressed');
        btn.classList.remove('is-active');
      }
      // Only a button that is new or out of order moves: moving one drops its keyboard focus
      if (host.children[i] !== btn) host.insertBefore(btn, host.children[i] ?? null);
    }
  }

  private updateSearchClearVisibility(val: string): void {
    if (this.searchClearBtn) {
      this.searchClearBtn.hidden = val.length === 0;
    }
  }
}
