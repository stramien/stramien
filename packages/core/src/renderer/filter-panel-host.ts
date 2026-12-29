import type { ColumnFilterModel, ResolvedColDef } from '../api/types.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { type FacetKind, FilterPanel } from './filter-panel.js';
import type { RendererContext } from './renderer-context.js';

/** What the filter panel host needs from the grid. */
export type FilterPanelHostDeps<TData> = Pick<
  RendererCallbacks<TData>,
  'getFilterModel' | 'onClearAllFilters' | 'getFilteredRowCount' | 'onViewportResize'
> & {
  /** Sets or clears a column's filter (`null`); its events have the `'ui'` source. */
  onColumnFilterChange: (colId: string, model: ColumnFilterModel | null) => void;
  /** The grid's `locale`, for the date fields. */
  getLocale: () => string | undefined;
  /** `filterPanel`, resolved; null when off. */
  getFilterPanelConfig: () => { position: 'left' | 'right'; open: boolean } | null;
  /** Columns with a section in the filter panel, and how they filter. */
  getFilterPanelColumns: () => Array<{ col: ResolvedColDef<TData, unknown>; kind: FacetKind }>;
  /** Checkbox values with counts (see `FilterPanelDeps.getFacetValues`). */
  getFacetValues: (
    colIds: string[],
  ) => Record<string, Array<{ key: string; count: number | null }>>;
  /** Holds the filter panel and the surface side by side. */
  mainEl: HTMLElement;
  surfaceEl: HTMLElement;
  /** Stays live while the drawer makes the rest of the grid inert. */
  liveRegionEl: HTMLElement;
  /** Renders the whole grid (the body is narrower or wider after the panel toggles). */
  renderAll: () => void;
};

/**
 * `filterPanel`: places the FilterPanel as a sidebar next to the surface on a wide grid, or as
 * a modal drawer over the grid on a narrow one, and runs the toolbar's Filters button.
 */
export class FilterPanelHost<TData> {
  /** Below this grid width (px) the filter panel is a drawer over the grid. */
  private static readonly FILTER_DRAWER_WIDTH = 760;

  private filterPanel: FilterPanel<TData> | null = null;
  /** The panel shows (wide grid) or the drawer is open (narrow grid). */
  private filterPanelOpen: boolean | null = null;
  /** The `filterPanel` config the panel was last placed with, to follow later changes. */
  private filterPanelCfg: { position: 'left' | 'right'; open: boolean } | null = null;
  private filterDrawerOpen = false;
  /** While the drawer is open: the scrim over the rest of the grid. */
  private filterScrimEl: HTMLDivElement | null = null;
  /** While the drawer is open: the grid parts made inert behind it. */
  private filterInertEls: HTMLElement[] = [];
  private filterOutsideListening = false;
  private filterPanelBtn: HTMLButtonElement | null = null;

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 'host' | 'rootEl' | 't' | 'signal'>,
    private readonly deps: FilterPanelHostDeps<TData>,
  ) {}

  /**
   * Builds the toolbar's Filters button for the toolbar to place. Each call builds it anew
   * (the toolbar is rebuilt after a `localeText` change).
   */
  createToggleButton(): HTMLButtonElement {
    const filtersBtn = document.createElement('button');
    filtersBtn.type = 'button';
    filtersBtn.className = 'st-toolbar-btn st-filter-panel-btn';
    filtersBtn.addEventListener('click', () => this.toggleFilterPanel());
    this.filterPanelBtn = filtersBtn;
    return filtersBtn;
  }

  /** Relabels the panel's own text (after a `localeText` change). */
  relabel(): void {
    this.filterPanel?.relabel();
  }

  destroy(): void {
    this.syncFilterDrawerModal(false);
    this.filterPanel?.destroy();
  }

  /** `filterPanel`: creates, places and refreshes the panel (or removes it when off). */
  syncFilterPanel(): void {
    const cfg = this.deps.getFilterPanelConfig();
    const rootEl = this.ctx.rootEl;
    if (!cfg) {
      if (this.filterPanel) {
        this.filterDrawerOpen = false;
        this.syncFilterDrawerModal(false);
        this.filterPanel.destroy();
        this.filterPanel = null;
        this.filterPanelCfg = null;
        rootEl.classList.remove('st-has-filter-panel', 'st-filter-drawer-mode');
      }
      return;
    }
    const last = this.filterPanelCfg;
    // A new `open` in the options (updateOptions) shows or hides the panel again
    if (this.filterPanel && last && last.open !== cfg.open) this.filterPanelOpen = cfg.open;
    const moved = last !== null && last.position !== cfg.position;
    this.filterPanelCfg = cfg;
    if (!this.filterPanel) {
      this.filterPanel = new FilterPanel<TData>({
        getColumns: () => this.deps.getFilterPanelColumns(),
        getFilterModel: () => this.deps.getFilterModel(),
        setColumnFilter: (colId, model) => this.deps.onColumnFilterChange(colId, model),
        clearAll: () => this.deps.onClearAllFilters(),
        getFacetValues: (colIds) => this.deps.getFacetValues(colIds),
        getRowCount: () => this.deps.getFilteredRowCount(),
        t: (key, params) => this.ctx.t(key, params),
        getLocale: () => this.deps.getLocale(),
        signal: this.ctx.signal,
        onClose: () => this.closeFromPanel(),
      });
      this.filterPanelOpen = cfg.open;
    }
    const panel = this.filterPanel;
    const drawer =
      (rootEl.clientWidth || this.ctx.host.clientWidth) < FilterPanelHost.FILTER_DRAWER_WIDTH &&
      (rootEl.clientWidth || this.ctx.host.clientWidth) > 0;
    rootEl.classList.add('st-has-filter-panel');
    rootEl.classList.toggle('st-filter-drawer-mode', drawer);
    panel.setDrawer(drawer);
    panel.el.classList.toggle('st-filter-panel-right', cfg.position === 'right');
    // A grid that widens (a phone turned sideways) shows the sidebar and drops the drawer
    if (!drawer) this.filterDrawerOpen = false;
    const shown = drawer ? this.filterDrawerOpen : Boolean(this.filterPanelOpen);
    panel.el.hidden = !shown;
    if (drawer) {
      if (panel.el.parentElement !== rootEl) rootEl.appendChild(panel.el);
    } else if (panel.el.parentElement !== this.deps.mainEl || moved) {
      if (cfg.position === 'right') this.deps.mainEl.appendChild(panel.el);
      else this.deps.mainEl.insertBefore(panel.el, this.deps.surfaceEl);
    }
    this.syncFilterDrawerModal(drawer && shown);
    this.syncDrawerRoom(drawer && shown);
    if (shown) panel.render();
  }

  /**
   * The open drawer's room: the grid's width, and no more than the viewport has past the
   * grid's inline-start edge. A page-scrolling grid's drawer is fixed to the viewport, where
   * a percentage width is the viewport's: in a grid that starts away from the viewport's edge
   * (an app sidebar beside it) it would run off the screen.
   */
  private syncDrawerRoom(open: boolean): void {
    const el = this.filterPanel?.el;
    if (!el) return;
    if (!open) {
      el.style.removeProperty('--st-filter-drawer-room');
      return;
    }
    const rootEl = this.ctx.rootEl;
    const rect = rootEl.getBoundingClientRect();
    const viewport = rootEl.ownerDocument.documentElement.clientWidth;
    const rtl = getComputedStyle(rootEl).direction === 'rtl';
    const past = rtl ? rect.right : viewport - rect.left;
    const room = Math.max(0, Math.min(rect.width || rootEl.clientWidth, past));
    el.style.setProperty('--st-filter-drawer-room', `${Math.floor(room)}px`);
  }

  /**
   * The open drawer is modal: a scrim covers the rest of the grid, the grid's other parts are
   * inert (the live region stays live), and a tap on the scrim or outside the grid closes it.
   */
  private syncFilterDrawerModal(open: boolean): void {
    const panel = this.filterPanel;
    if (!open || !panel) {
      this.filterScrimEl?.remove();
      this.filterScrimEl = null;
      for (const el of this.filterInertEls) el.removeAttribute('inert');
      this.filterInertEls = [];
      return;
    }
    const rootEl = this.ctx.rootEl;
    if (!this.filterScrimEl) {
      const scrim = document.createElement('div');
      scrim.className = 'st-filter-scrim';
      scrim.setAttribute('aria-hidden', 'true');
      // No focus move or text selection on press. It closes on click, not on pointerdown: the
      // scrim gone at pointerdown, a touch tap's click would land on what it covered
      scrim.addEventListener('pointerdown', (e) => e.preventDefault());
      scrim.addEventListener('click', () => this.closeFilterDrawer(true));
      this.filterScrimEl = scrim;
    }
    if (panel.el.previousElementSibling !== this.filterScrimEl) {
      rootEl.insertBefore(this.filterScrimEl, panel.el);
    }
    for (const child of rootEl.children) {
      if (
        !(child instanceof HTMLElement) ||
        child === panel.el ||
        child === this.filterScrimEl ||
        child === this.deps.liveRegionEl ||
        child.hasAttribute('inert')
      ) {
        continue;
      }
      child.setAttribute('inert', '');
      this.filterInertEls.push(child);
    }
    if (!this.filterOutsideListening) {
      this.filterOutsideListening = true;
      document.addEventListener('pointerdown', (e) => this.onFilterDrawerOutsidePointer(e), {
        capture: true,
        signal: this.ctx.signal,
      });
    }
  }

  /** A pointerdown outside the grid closes the open drawer; focus goes where the user tapped. */
  private onFilterDrawerOutsidePointer(e: Event): void {
    if (!this.filterScrimEl) return;
    // Inside the grid there is only the drawer and the scrim (the rest is inert). The path,
    // not the target: in a shadow root the target is the host
    if (e.composedPath().includes(this.ctx.rootEl)) return;
    this.closeFilterDrawer(false);
  }

  /** The toolbar's Filters button: shows or hides the panel (opens the drawer when narrow). */
  private toggleFilterPanel(): void {
    if (this.ctx.rootEl.classList.contains('st-filter-drawer-mode')) {
      if (this.filterDrawerOpen) this.closeFilterDrawer(true);
      else {
        this.filterDrawerOpen = true;
        this.syncFilterPanel();
        this.syncFilterPanelButton(true);
        this.filterPanel?.focusFirst();
      }
      return;
    }
    this.setSidebarOpen(!this.filterPanelOpen);
  }

  private setSidebarOpen(open: boolean): void {
    this.filterPanelOpen = open;
    this.syncFilterPanel();
    this.syncFilterPanelButton(true);
    // The body is narrower or wider now: cards per line, column fit
    this.deps.onViewportResize(this.deps.surfaceEl.clientWidth);
    this.deps.renderAll();
  }

  /**
   * The panel's own button: collapses the sidebar or closes the drawer. Focus goes to the
   * toolbar's Filters button, which brings it back.
   */
  private closeFromPanel(): void {
    if (this.ctx.rootEl.classList.contains('st-filter-drawer-mode')) {
      this.closeFilterDrawer(true);
      return;
    }
    this.setSidebarOpen(false);
    this.filterPanelBtn?.focus();
  }

  private closeFilterDrawer(restoreFocus: boolean): void {
    this.filterDrawerOpen = false;
    this.syncFilterPanel();
    this.syncFilterPanelButton(true);
    if (restoreFocus) this.filterPanelBtn?.focus();
  }

  /** "Filters" with the number of active filters; pressed while the panel shows. */
  syncFilterPanelButton(show: boolean): void {
    const btn = this.filterPanelBtn;
    if (!btn) return;
    btn.hidden = !show;
    if (!show) return;
    const count = Object.keys(this.deps.getFilterModel()).length;
    btn.textContent =
      count > 0
        ? this.ctx.t('filterPanelToggleActive', { count })
        : this.ctx.t('filterPanelToggle');
    const drawer = this.ctx.rootEl.classList.contains('st-filter-drawer-mode');
    btn.setAttribute(
      'aria-expanded',
      String(drawer ? this.filterDrawerOpen : Boolean(this.filterPanelOpen)),
    );
  }
}
