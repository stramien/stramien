import type {
  CellRendererParams,
  ComponentMountAdapter,
  DetailCellRenderer,
  DetailCellRendererParams,
  GridApi,
  MountedComponentHandle,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import { escapeAttr } from './dom-utils.js';
import type { DetailRowEntry, RowDetailHook } from './render-types.js';
import type { RendererContext } from './renderer-context.js';
import { CHEVRON_ICON, svgIcon } from './svg-icon.js';

/** What the master-detail view reads and changes of the grid. */
export interface MasterDetailGridPort<TData> {
  /** `detailRowHeight`: a fixed panel height, or undefined to measure the panels. */
  getDetailRowHeight(): number | undefined;
  getDetailCellRenderer(): DetailCellRenderer<TData> | undefined;
  /** Whether a row can show a detail panel (`isRowMaster`; never a group row). */
  isRowMaster(node: RowNode<TData>): boolean;
  isRowExpanded(rowId: string): boolean;
  /** Whether any row is expanded. */
  hasExpandedRows(): boolean;
  /** `masterDetail` with `expandOnRowClick`. */
  isExpandOnRowClick(): boolean;
  onToggleRowExpanded(rowId: string): void;
  getMountAdapter(): ComponentMountAdapter | undefined;
  getAllColumns(): ResolvedColDef<TData, unknown>[];
  getApi(): GridApi<TData>;
}

/** What the master-detail view needs from the grid. */
export interface MasterDetailViewDeps<TData> extends MasterDetailGridPort<TData> {
  /** The body viewport: the detail panels are positioned in it, over their rows' spacers. */
  bodyViewportEl: HTMLElement;
  /** The rendered body rows, by row id. */
  rowPool: Pick<ReadonlyMap<string, DetailRowEntry<TData>>, 'get' | 'values'>;
  /** The row heights, fed again when a panel changes size. */
  heights: {
    /** See RowHeights.syncMeasuredHeightsToIndex (anchored at the current scroll position). */
    syncMeasuredHeightsToIndex(): void;
  };
}

/**
 * Master-detail (`masterDetail`): the detail panel under an expanded master row (a row with
 * one cell), the spacer that makes room for it, its height, the observer of its size, and the
 * detail-toggle cell: its button and its Enter / Space keys. Only the master-detail module
 * (features/master-detail.ts) creates it; the renderer runs it as its RowDetailHook.
 */
export class MasterDetailView<TData> implements RowDetailHook<TData> {
  /**
   * Observes the open detail panels (`mount` / `teardown`); created once, on the first panel.
   */
  private detailResizeObserver: ResizeObserver | null = null;
  private mountedDetailHandles = new Set<MountedComponentHandle>();
  private renderedDetailEls: HTMLDivElement[] = [];
  private readonly measuredDetailHeights = new Map<string, number>();

  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      't' | 'isDestroyed' | 'safeDestroy' | 'ownsCell' | 'ownQuery'
    >,
    private readonly deps: MasterDetailViewDeps<TData>,
  ) {}

  /** Whether a displayed row shows its detail panel: expanded and a master row. */
  shouldBeExpanded(node: RowNode<TData>): boolean {
    return this.deps.isRowExpanded(node.id) && this.deps.isRowMaster(node);
  }

  hasExpandedRows(): boolean {
    return this.deps.hasExpandedRows();
  }

  isExpandOnRowClick(): boolean {
    return this.deps.isExpandOnRowClick();
  }

  /** The detail column's cell of a new row: a master row gets the toggle button. */
  fillToggleCell(cell: HTMLDivElement, entry: Pick<DetailRowEntry<TData>, 'rowId' | 'node'>): void {
    const node = entry.node;
    if (this.deps.isRowMaster(node)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-detail-toggle-btn';
      // Not a tab stop (roving tabindex): Enter or Space on the cell toggles it
      btn.tabIndex = -1;
      const expanded = this.deps.isRowExpanded(node.id);
      btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      btn.setAttribute(
        'aria-label',
        this.ctx.t(expanded ? 'collapseRowDetails' : 'expandRowDetails'),
      );
      btn.replaceChildren(svgIcon(CHEVRON_ICON));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deps.onToggleRowExpanded(entry.rowId);
      });
      cell.appendChild(btn);
    }
  }

  /** A reused row element's toggle button (if it has one) follows the row's expansion. */
  syncToggle(rowEl: HTMLElement, expanded: boolean): void {
    const toggleBtn = rowEl.querySelector<HTMLButtonElement>('.st-detail-toggle-btn');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      toggleBtn.setAttribute(
        'aria-label',
        this.ctx.t(expanded ? 'collapseRowDetails' : 'expandRowDetails'),
      );
    }
  }

  get measuredCount(): number {
    return this.measuredDetailHeights.size;
  }

  forgetRowsExcept(ids: ReadonlySet<string>): void {
    for (const id of this.measuredDetailHeights.keys()) {
      if (!ids.has(id)) this.measuredDetailHeights.delete(id);
    }
  }

  expandedDetailHeight(rowId: string): number {
    return this.deps.isRowExpanded(rowId) ? this.detailHeight(rowId) : 0;
  }

  detailHeight(rowId: string): number {
    return this.measuredDetailHeights.get(rowId) ?? this.getEstimatedDetailHeight();
  }

  private getEstimatedDetailHeight(): number {
    const configured = this.deps.getDetailRowHeight();
    return configured && configured > 0 ? configured : 110;
  }

  /** A body render starts: no detail panel is rendered until `trackRendered` adds it. */
  beginRender(): void {
    this.renderedDetailEls = [];
  }

  /** The row was rendered: its open detail panel (if any) is one of the rendered panels. */
  trackRendered(entry: DetailRowEntry<TData>): void {
    if (entry.detailEl) this.renderedDetailEls.push(entry.detailEl);
  }

  /**
   * Reconciles the detail panel of a pooled row that stays rendered. An open panel of a row
   * whose data changed (`rowPatched`) gets the new data (in place when its component supports
   * it). Returns a panel that was mounted and still has to be added to the body viewport.
   */
  syncReusedRow(
    entry: DetailRowEntry<TData>,
    shouldBeExpanded: boolean,
    rowPatched: boolean,
  ): HTMLDivElement | null {
    const node = entry.node;
    if (shouldBeExpanded && entry.expanded && rowPatched) {
      if (entry.detailHandle?.update) {
        const detailParams: DetailCellRendererParams<TData> = {
          data: node.data,
          node,
          api: this.deps.getApi(),
          eDetailPanel:
            entry.detailEl!.querySelector<HTMLElement>(':scope > * > .st-detail-panel') ??
            entry.detailEl!,
        };
        // Adapters receive the same params object they were mounted with
        entry.detailHandle.update(detailParams as unknown as CellRendererParams<TData>);
      } else {
        this.teardown(entry, false);
        return this.mount(entry);
      }
    } else if (shouldBeExpanded && !entry.expanded) {
      return this.mount(entry);
    } else if (!shouldBeExpanded && entry.expanded) {
      this.teardown(entry, true);
    }
    return null;
  }

  teardown(entry: DetailRowEntry<TData>, clearMeasuredHeight: boolean): void {
    if (entry.detailHandle) {
      this.ctx.safeDestroy(entry.detailHandle, 'detail', entry.rowId);
      this.mountedDetailHandles.delete(entry.detailHandle);
      entry.detailHandle = null;
    }
    if (entry.detailEl) {
      this.detailResizeObserver?.unobserve(entry.detailEl);
      entry.detailEl.remove();
    }
    entry.detailEl = null;
    entry.centerSpacerEl?.remove();
    entry.centerSpacerEl = null;
    entry.expanded = false;
    if (clearMeasuredHeight) {
      this.measuredDetailHeights.delete(entry.rowId);
    }
  }

  mount(entry: DetailRowEntry<TData>): HTMLDivElement {
    // Room under the row, among the rows (aria-hidden: it only takes the panel's height)
    const spacer = document.createElement('div');
    spacer.className = 'st-detail-spacer';
    spacer.dataset.stDetailFor = entry.rowId;
    spacer.setAttribute('aria-hidden', 'true');
    entry.centerSpacerEl = spacer;
    const { detailEl, handle } = this.createDetailPanel(entry.node);
    entry.detailEl = detailEl;
    entry.detailHandle = handle;
    entry.expanded = true;
    this.getDetailResizeObserver()?.observe(detailEl);
    return detailEl;
  }

  /**
   * The observer that positions the detail panels again when one changes size (content that
   * loads later), created on first use. Sizes that match the last measurement, such as the
   * first notification after `observe`, do nothing.
   */
  private getDetailResizeObserver(): ResizeObserver | null {
    if (this.detailResizeObserver || typeof ResizeObserver === 'undefined') {
      return this.detailResizeObserver;
    }
    this.detailResizeObserver = new ResizeObserver((entries) => {
      // A fixed detailRowHeight does not follow the content
      if (this.ctx.isDestroyed() || this.deps.getDetailRowHeight()) return;
      const changed = entries.some(({ target }) => {
        const rowId = target instanceof HTMLElement ? target.dataset.stDetailFor : undefined;
        if (!rowId || !target.isConnected) return false;
        return (
          this.measureDetailPanel(target as HTMLElement) !== this.measuredDetailHeights.get(rowId)
        );
      });
      if (!changed) return;
      this.positionPanels();
      this.deps.heights.syncMeasuredHeightsToIndex();
    });
    return this.detailResizeObserver;
  }

  /** Height a detail panel takes, as `positionPanels` stores it. */
  private measureDetailPanel(detailEl: HTMLElement): number {
    return Math.max(64, Math.ceil(detailEl.offsetHeight || detailEl.scrollHeight || 110));
  }

  private createDetailPanel(node: RowNode<TData>): {
    detailEl: HTMLDivElement;
    handle: MountedComponentHandle | null;
  } {
    // A row with one cell, as the grid may hold only rows: the panel (a named region, with
    // the content) is in the cell
    const detailEl = document.createElement('div');
    detailEl.className = 'st-detail-row';
    detailEl.dataset.stDetailFor = node.id;
    detailEl.setAttribute('role', 'row');
    const cellEl = document.createElement('div');
    cellEl.className = 'st-detail-cell';
    cellEl.setAttribute('role', 'gridcell');
    const panelEl = document.createElement('div');
    panelEl.className = 'st-detail-panel';
    panelEl.setAttribute('role', 'region');
    panelEl.setAttribute('aria-label', this.ctx.t('rowDetails', { id: node.id }));
    cellEl.appendChild(panelEl);
    detailEl.appendChild(cellEl);

    const fixedHeight = this.deps.getDetailRowHeight();
    if (fixedHeight && fixedHeight > 0) {
      detailEl.style.height = `${fixedHeight}px`;
      detailEl.style.overflowY = 'auto';
    }

    const api = this.deps.getApi();
    const params: DetailCellRendererParams<TData> = {
      data: node.data,
      node,
      api,
      eDetailPanel: panelEl,
    };

    const renderer = this.deps.getDetailCellRenderer();
    const mountAdapter = this.deps.getMountAdapter();

    if (
      mountAdapter?.canMountDetail &&
      mountAdapter.mountDetail &&
      mountAdapter.canMountDetail(renderer)
    ) {
      const handle = mountAdapter.mountDetail(panelEl, renderer, params);
      this.mountedDetailHandles.add(handle);
      return { detailEl, handle };
    }

    if (typeof renderer === 'function') {
      const result = (renderer as (p: DetailCellRendererParams<TData>) => unknown)(params);
      if (result instanceof HTMLElement) {
        panelEl.appendChild(result);
      } else if (typeof result === 'string') {
        panelEl.textContent = result;
      }
      return { detailEl, handle: null };
    }

    // Clean default detail summary grid when no custom detailCellRenderer is provided
    const grid = document.createElement('div');
    grid.className = 'st-detail-default-grid';
    for (const col of this.deps.getAllColumns()) {
      if (isUtilityColumn(col)) continue;
      const item = document.createElement('div');
      item.className = 'st-detail-default-item';
      const lbl = document.createElement('span');
      lbl.className = 'st-detail-default-label';
      lbl.textContent = col.headerName;
      const val = document.createElement('span');
      val.className = 'st-detail-default-value';
      const raw = getRawCellValue(node, col, api);
      val.textContent = getFormattedCellValue(node, col, raw, api) || '—';
      item.append(lbl, val);
      grid.appendChild(item);
    }
    panelEl.appendChild(grid);
    return { detailEl, handle: null };
  }

  positionPanels(): void {
    if (this.renderedDetailEls.length === 0) return;
    const configuredHeight = this.deps.getDetailRowHeight();
    for (const detailEl of this.renderedDetailEls) {
      const rowId = detailEl.dataset.stDetailFor;
      if (!rowId) continue;
      const measured =
        configuredHeight && configuredHeight > 0
          ? configuredHeight
          : this.measureDetailPanel(detailEl);
      this.measuredDetailHeights.set(rowId, measured);
      const entry = this.deps.rowPool.get(rowId);
      const spacers = entry
        ? [entry.centerSpacerEl].filter((sp): sp is HTMLDivElement => sp !== null)
        : // This grid's own spacers: a grid nested in a panel has its own, maybe for the same id
          Array.from(
            this.deps.bodyViewportEl.querySelectorAll<HTMLElement>(
              `.st-detail-spacer[data-st-detail-for="${escapeAttr(rowId)}"]`,
            ),
          ).filter((sp) => this.ctx.ownsCell(sp));
      for (const sp of spacers) {
        if (sp.style.height !== `${measured}px`) {
          sp.style.height = `${measured}px`;
        }
      }
    }
    this.syncOffsets();
  }

  syncOffsets(): void {
    if (this.renderedDetailEls.length === 0) return;
    for (const detailEl of this.renderedDetailEls) {
      const rowId = detailEl.dataset.stDetailFor;
      if (!rowId) continue;
      const entry = this.deps.rowPool.get(rowId);
      const refSpacer =
        entry?.centerSpacerEl ??
        this.ctx.ownQuery<HTMLElement>(
          this.deps.bodyViewportEl,
          `.st-detail-spacer[data-st-detail-for="${escapeAttr(rowId)}"]`,
        );
      if (refSpacer) {
        const nextTop = `${refSpacer.offsetTop}px`;
        if (detailEl.style.top !== nextTop) {
          detailEl.style.top = nextTop;
        }
      }
    }
  }

  /**
   * Enter or Space on a master row's detail-toggle cell opens or closes its detail panel
   * (the toggle button is not a tab stop). Returns true if handled.
   */
  handleDetailToggleKeys(event: KeyboardEvent): boolean {
    if (event.key !== 'Enter' && event.key !== ' ') return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    const cell = event.target instanceof HTMLElement ? event.target : null;
    if (!cell?.classList.contains('st-cell') || !cell.querySelector('.st-detail-toggle-btn')) {
      return false;
    }
    const rowId = cell.closest<HTMLElement>('.st-row')?.dataset.stRowId;
    if (rowId === undefined) return false;
    event.preventDefault();
    this.deps.onToggleRowExpanded(rowId);
    return true;
  }

  /**
   * Destroys every detail panel's component (through its row first, so a failing destroy is
   * logged with its row id) and removes the rendered panels. The rows themselves are the
   * renderer's: it clears its pool afterwards.
   */
  destroyPanels(): void {
    // Details through their rows first, so a failing destroy is logged with its row id
    for (const entry of this.deps.rowPool.values()) {
      if (!entry.detailHandle) continue;
      this.ctx.safeDestroy(entry.detailHandle, 'detail', entry.rowId);
      this.mountedDetailHandles.delete(entry.detailHandle);
      entry.detailHandle = null;
    }
    for (const handle of this.mountedDetailHandles) this.ctx.safeDestroy(handle, 'detail');
    this.mountedDetailHandles.clear();

    // Kept for the panels of the next render
    this.detailResizeObserver?.disconnect();
    for (const el of this.renderedDetailEls) {
      el.remove();
    }
    this.renderedDetailEls = [];
  }

  /** The grid is destroyed: drops the (disconnected) resize observer. */
  destroy(): void {
    this.detailResizeObserver = null;
  }
}
