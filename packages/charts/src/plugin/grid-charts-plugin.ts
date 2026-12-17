import type {
  ContextMenuItemDef,
  ContextMenuParams,
  GridApi,
  GridPlugin,
  GridPluginHost,
  GridPluginInstance,
  GridPluginToolbarItem,
} from '@stramien/core';
import { getChartInternals, type PlottedColumns, StramienChartCore } from '../chart.js';
import { listChartableColumns } from '../data/extract.js';
import { resolveChartLocale } from '../i18n.js';
import type {
  ChartAggFunc,
  ChartDatumClickEvent,
  ChartLocaleText,
  ChartOptions,
  ChartScope,
  ChartSeriesDef,
  ChartType,
  GridChartsHandle,
  GridChartsOptions,
} from '../types.js';

const ALL_CHART_TYPES: ChartType[] = ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter'];

const TYPE_LABEL_KEYS: Record<ChartType, keyof ChartLocaleText> = {
  column: 'chartTypeColumn',
  bar: 'chartTypeBar',
  line: 'chartTypeLine',
  area: 'chartTypeArea',
  pie: 'chartTypePie',
  donut: 'chartTypeDonut',
  scatter: 'chartTypeScatter',
};

const SCOPE_LABEL_KEYS: Record<ChartScope, keyof ChartLocaleText> = {
  cellRange: 'chartScopeCells',
  selected: 'chartScopeSelected',
  filtered: 'chartScopeFiltered',
  displayed: 'chartScopeDisplayed',
  all: 'chartScopeAll',
};

const MIN_BOTTOM_HEIGHT = 170;
const MAX_BOTTOM_HEIGHT = 540;
const MIN_RIGHT_WIDTH = 260;
const MAX_RIGHT_WIDTH = 700;
/** Default height of a bottom panel, at most this share of the grid's height. */
const DEFAULT_BOTTOM_HEIGHT = 260;
const MAX_DEFAULT_BOTTOM_SHARE = 0.45;
const DEFAULT_RIGHT_WIDTH = 380;
const DRAWER_WIDTH_BREAKPOINT = 760;
const DRAWER_HEIGHT_BREAKPOINT = 380;
const TOOLBAR_ITEM_ID = 'stramien-charts-toggle';

const AGG_FUNCS: readonly string[] = ['sum', 'avg', 'min', 'max', 'count'];
const isAggFunc = (value: string): value is Exclude<ChartAggFunc, 'none'> =>
  AGG_FUNCS.includes(value);

class GridChartsController<TData> implements GridPluginInstance<TData> {
  private readonly host: GridPluginHost<TData>;
  /**
   * The options in effect: those of `gridCharts()` as last passed (`declared`), with on top
   * what `attachGridCharts()` and `handle.update()` set (`overrides`). A declared option that
   * is no longer passed stops applying; an override stays until it is overridden again.
   */
  private options: GridChartsOptions<TData>;
  private declared: GridChartsOptions<TData>;
  private overrides: Partial<GridChartsOptions<TData>>;
  private panelEl: HTMLElement | null = null;
  private splitterEl: HTMLDivElement | null = null;
  private scopeBadgeEl: HTMLSpanElement | null = null;
  private typeGroupEl: HTMLDivElement | null = null;
  private typeButtons = new Map<ChartType, HTMLButtonElement>();
  private stackedBtn: HTMLButtonElement | null = null;
  private svgBtn: HTMLButtonElement | null = null;
  private pngBtn: HTMLButtonElement | null = null;
  private closeBtn: HTMLButtonElement | null = null;
  private chart: StramienChartCore<TData> | null = null;
  /**
   * The chart options last built, with the developer's own callbacks in them. The chart gets
   * stable forwarders to those callbacks instead (`chartOptionsToSend()`), so that a new
   * inline callback is used at once without counting as a change that draws the chart anew.
   */
  private builtOptions: ChartOptions<TData> | null = null;
  /** The options the chart was last given. */
  private sentOptions: ChartOptions<TData> | null = null;
  private readonly forwardDatumClick = (e: ChartDatumClickEvent<TData>): void => {
    this.builtOptions?.onDatumClick?.(e);
  };
  private seriesForwarders = new Map<string, (arg: never) => unknown>();
  /** Where focus was when the user opened the panel, to give it back on close. */
  private opener: HTMLElement | null = null;

  // Column pickers: what the user chose, or null to leave it to the chart
  private fieldsEl: HTMLDivElement | null = null;
  private categorySelect: HTMLSelectElement | null = null;
  private valuesBtn: HTMLButtonElement | null = null;
  private valuesListEl: HTMLDivElement | null = null;
  private valueBoxes = new Map<string, HTMLInputElement>();
  private pickedCategory: string | null = null;
  private pickedValues: string[] | null = null;
  private aggSelect: HTMLSelectElement | null = null;
  /** How the user chose to combine rows that share a category, for all values. */
  private pickedAgg: ChartAggFunc | null = null;
  private pickerState = '';
  private closeValuesOnOutside: ((e: Event) => void) | null = null;

  private openState = false;
  private currentType: ChartType;
  private currentStacked: boolean;
  private currentScope: ChartScope;
  /** The scope the chart was last given. */
  private appliedScope: ChartScope | null = null;
  private panelSize: number;
  /** No size was asked for or dragged to: a bottom panel keeps to a share of the grid. */
  private panelSizeIsDefault: boolean;
  private unsubscribes: Array<() => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private dragCleanup: (() => void) | null = null;

  constructor(host: GridPluginHost<TData>, options: GridChartsOptions<TData>, explicit = false) {
    this.host = host;
    this.declared = explicit ? {} : { ...options };
    this.overrides = explicit ? { ...options } : {};
    this.options = { ...options };
    this.currentType = this.allowedType(options.defaultType ?? 'column');
    this.currentStacked = Boolean(options.chartOptions?.stacked);
    this.currentScope = options.fallbackScope ?? 'filtered';
    this.panelSizeIsDefault = options.panelSize === undefined;
    this.panelSize = this.clampPanelSize(
      options.panelSize ??
        (this.getPosition() === 'right' ? DEFAULT_RIGHT_WIDTH : DEFAULT_BOTTOM_HEIGHT),
    );
    if (options.open) {
      this.open(this.currentScope);
    }
  }

  private getPosition(): 'bottom' | 'right' {
    return this.options.position === 'right' ? 'right' : 'bottom';
  }

  private getLocale(): ChartLocaleText {
    return resolveChartLocale(this.host.api, this.options.localeText);
  }

  private allowedTypes(): ChartType[] {
    const allowed = this.options.allowedTypes;
    return allowed && allowed.length > 0 ? [...new Set(allowed)] : ALL_CHART_TYPES;
  }

  /** `type` when the panel offers it, else the first type it offers. */
  private allowedType(type: ChartType): ChartType {
    const allowed = this.allowedTypes();
    return allowed.includes(type) ? type : allowed[0]!;
  }

  getToolbarItems(): GridPluginToolbarItem[] {
    if (!this.options.toolbarButton) return [];
    const locale = this.getLocale();
    return [
      {
        id: TOOLBAR_ITEM_ID,
        label: locale.chartToolbarToggle,
        active: this.openState,
        onClick: () => {
          if (this.openState) this.close();
          else this.openByUser(this.focusedElement());
        },
      },
    ];
  }

  getContextMenuItems(params: ContextMenuParams<TData>): ContextMenuItemDef<TData>[] {
    if (this.options.contextMenu === false) return [];
    // The menu takes focus while it is open: remember the cell it was opened from, also by
    // row and column, as the grid may show another row in that element by the time it closes
    const opener = this.focusedElement();
    const cell = { rowId: params.node.id, colId: params.colDef.colId };
    const locale = this.getLocale();
    return [
      {
        label: this.options.contextMenuLabel ?? locale.chartSelection,
        action: () => this.openByUser(opener, cell),
      },
    ];
  }

  /** The cell the panel was opened from, by row and column. */
  private openerCell: { rowId: string; colId: string } | null = null;

  private focusedElement(): HTMLElement | null {
    const root = this.host.rootEl.getRootNode() as Document | ShadowRoot;
    return root.activeElement instanceof HTMLElement ? root.activeElement : null;
  }

  update(plugin: GridPlugin<TData>): void {
    const next = plugin as GridChartsPluginInternal<TData>;
    // `attachGridCharts()` on a grid that already has a chart panel takes that panel over
    next.adopt?.(this);
    // The options of `attachGridCharts()` are a call the user made. Those of `gridCharts()`
    // come in again on every option sync of the grid, changed or not.
    if (next.options) this.updateOptions(next.options, Boolean(next.adopt));
  }

  /**
   * `explicit` is a call the user made (`handle.update()`, `attachGridCharts()`): what it
   * passes is applied. Otherwise the options are the declared ones coming in again, and only
   * those that changed are applied.
   */
  updateOptions(next: Partial<GridChartsOptions<TData>>, explicit = true): void {
    // The same declared options again, as a framework passes on every render: nothing to do,
    // and above all no new drawing of the chart
    if (!explicit && sameOptions(next, this.declared, true)) {
      // Only callbacks can differ (a framework passes new inline ones on every render): they
      // apply from now on, through forwarders that read the latest options
      this.declared = { ...next };
      this.options = { ...this.declared, ...this.overrides };
      this.syncChartOptions();
      return;
    }
    // What the declared options had before: a declared value is compared with that
    const prev = explicit ? this.options : this.declared;
    const prevFallback = this.options.fallbackScope ?? 'filtered';
    const prevPos = this.getPosition();
    const prevSize = this.shownPanelSize();
    if (explicit) this.overrides = { ...this.overrides, ...next };
    else this.declared = { ...next };
    this.options = { ...this.declared, ...this.overrides };
    const posChanged = this.getPosition() !== prevPos;
    this.currentType = this.allowedType(this.currentType);

    // A declared option that comes in again with the value it already had is not a new
    // command (a framework passes a fresh `gridCharts()` on every render): what the user did
    // since then (resizing, the Stacked button, closing the panel) stays as it is.
    if (next.panelSize !== undefined && (explicit || next.panelSize !== prev.panelSize)) {
      this.panelSize = next.panelSize;
      this.panelSizeIsDefault = false;
    }
    this.panelSize = this.clampPanelSize(this.panelSize);
    const nextStacked = next.chartOptions?.stacked;
    const stackedIsNew = explicit
      ? nextStacked !== undefined
      : next.chartOptions !== undefined &&
        Boolean(nextStacked) !== Boolean(prev.chartOptions?.stacked);
    if (stackedIsNew) this.currentStacked = Boolean(nextStacked);
    const fallback = this.options.fallbackScope ?? 'filtered';
    if (fallback !== prevFallback && (!this.openState || this.currentScope === prevFallback)) {
      this.currentScope = fallback;
    }

    if (this.panelEl && (posChanged || this.shownPanelSize() !== prevSize)) {
      if (posChanged) {
        this.panelEl.remove();
        this.mountPanelEl();
      }
      this.syncResponsiveDrawer();
    }
    if (next.open !== undefined && (explicit || next.open !== Boolean(prev.open))) {
      if (next.open) this.open();
      else this.close();
    }
    this.syncPanelChrome();
    // A call the user made draws the chart anew, as it always did; declared options only
    // when the chart's options changed
    this.syncChartOptions(explicit);
    this.host.refreshToolbar();
  }

  isOpen(): boolean {
    return this.openState;
  }

  setType(type: ChartType): void {
    // Only a type the panel has a button for
    this.currentType = this.allowedType(type);
    this.syncPanelChrome();
    this.syncChartOptions();
  }

  /** Opens the panel on what is selected: a cell range, else the selected rows, else the fallback. */
  private openForSelection(): void {
    const range = this.host.api.getCellRange();
    const hasMultiCellRange =
      Boolean(range) && (range!.endRowIndex > range!.startRowIndex || range!.colIds.length > 1);
    if (hasMultiCellRange) this.open('cellRange');
    else if (this.host.api.getSelectedNodes().length > 1) this.open('selected');
    else this.open(this.options.fallbackScope ?? 'filtered');
  }

  /** The user opens the panel, from the context menu or the toolbar button. */
  private openByUser(
    opener: HTMLElement | null,
    cell: { rowId: string; colId: string } | null = null,
  ): void {
    this.opener = opener && !this.panelEl?.contains(opener) ? opener : null;
    this.openerCell = cell;
    this.openForSelection();
    // In a grid that grows with its rows the panel may open below the fold
    const panel = this.panelEl;
    if (panel && typeof panel.scrollIntoView === 'function') {
      panel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  open(scope?: ChartScope): void {
    if (scope) this.currentScope = scope;
    const wasOpen = this.openState;
    this.openState = true;
    this.ensurePanelBuilt();
    this.mountPanelEl();
    this.panelEl!.hidden = false;
    this.applyPanelSize();
    this.syncResponsiveDrawer();
    this.syncPanelChrome();
    this.chart?.resume();
    this.syncChartOptions();
    this.chart?.refresh();
    this.host.refreshToolbar();
    if (!wasOpen) this.options.onOpenChange?.(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    const focused = this.focusedElement();
    const hadFocus = Boolean(focused && this.panelEl?.contains(focused));
    this.setValuesListOpen(false);
    if (this.panelEl) this.panelEl.hidden = true;
    // A closed panel does no work: the chart stops following the grid until it opens again
    this.chart?.suspend();
    this.host.refreshToolbar();
    // Focus that was in the panel goes back to where the user came from, not to nowhere
    if (hadFocus) this.returnFocus();
    this.opener = null;
    this.openerCell = null;
    this.options.onOpenChange?.(false);
  }

  toggle(): void {
    if (this.openState) this.close();
    else this.openForSelection();
  }

  /**
   * After the panel closed with focus in it: to the toolbar button, else the cell the panel
   * was opened from, else the element that opened it, else the grid's own tab stop.
   */
  private returnFocus(toToggle = true): void {
    const root = this.host.rootEl;
    const toggle = toToggle
      ? root.querySelector<HTMLElement>(`[data-st-plugin-item="${TOOLBAR_ITEM_ID}"]`)
      : null;
    // The cell only if the grid shows it now: closing the panel does not scroll the grid or
    // change its page
    const cellEl = () => {
      const cell = this.openerCell;
      if (!cell || !this.host.api.getRowNode(cell.rowId)) return null;
      const esc = (v: string) =>
        typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, '\\$&');
      return root.querySelector<HTMLElement>(
        `.st-row[data-st-row-id="${esc(cell.rowId)}"] .st-cell[data-st-col-id="${esc(cell.colId)}"]`,
      );
    };
    const target =
      toggle ??
      cellEl() ??
      (this.opener?.isConnected && !this.opener.closest('.st-cell') ? this.opener : null) ??
      root.querySelector<HTMLElement>('.st-body-viewport [tabindex="0"]') ??
      root.querySelector<HTMLElement>('.st-body-viewport .st-cell');
    target?.focus();
  }

  destroy(): void {
    // The plugin goes while the panel is open: the app hears that it closed, and focus that was
    // in it goes to the grid (the toolbar button goes with the plugin)
    const wasOpen = this.openState;
    const focused = this.focusedElement();
    const hadFocus = Boolean(focused && this.panelEl?.contains(focused));
    this.openState = false;
    this.setValuesListOpen(false);
    this.dragCleanup?.();
    this.dragCleanup = null;
    for (const off of this.unsubscribes) off();
    this.unsubscribes = [];
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.chart?.destroy();
    this.chart = null;
    this.sentOptions = null;
    this.builtOptions = null;
    this.panelEl?.remove();
    this.panelEl = null;
    if (hadFocus && this.host.rootEl.isConnected) this.returnFocus(false);
    if (wasOpen) this.options.onOpenChange?.(false);
  }

  private ensurePanelBuilt(): void {
    if (this.panelEl) return;

    const panel = document.createElement('section');
    panel.className = 'st-chart-panel';
    panel.hidden = true;
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    });

    const splitter = document.createElement('div');
    splitter.className = 'st-chart-splitter';
    splitter.setAttribute('role', 'separator');
    splitter.setAttribute('tabindex', '0');
    this.bindSplitterEvents(splitter);

    const head = document.createElement('div');
    head.className = 'st-chart-panel-head';

    const left = document.createElement('div');
    left.className = 'st-chart-panel-meta';
    const scopeBadge = document.createElement('span');
    scopeBadge.className = 'st-chart-panel-scope';
    left.append(scopeBadge, this.buildColumnPickers());

    const controls = document.createElement('div');
    controls.className = 'st-chart-panel-controls';

    const typeGroup = document.createElement('div');
    typeGroup.className = 'st-chart-type-group';
    typeGroup.setAttribute('role', 'group');

    // Texts, the type buttons and pressed states are set by syncPanelChrome()
    const stackedBtn = document.createElement('button');
    stackedBtn.type = 'button';
    stackedBtn.className = 'st-chart-panel-btn';
    stackedBtn.addEventListener('click', () => {
      this.currentStacked = !this.currentStacked;
      this.syncPanelChrome();
      this.syncChartOptions();
    });

    const svgBtn = document.createElement('button');
    svgBtn.type = 'button';
    svgBtn.className = 'st-chart-panel-btn';
    svgBtn.textContent = 'SVG';
    svgBtn.addEventListener('click', () => this.chart?.exportSvg('stramien-chart.svg'));

    const pngBtn = document.createElement('button');
    pngBtn.type = 'button';
    pngBtn.className = 'st-chart-panel-btn';
    pngBtn.textContent = 'PNG';
    pngBtn.addEventListener('click', () => void this.chart?.exportPng('stramien-chart.png'));

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'st-chart-panel-close';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.close());

    controls.append(typeGroup, stackedBtn, svgBtn, pngBtn, closeBtn);
    head.append(left, controls);

    const chartBody = document.createElement('div');
    chartBody.className = 'st-chart-panel-body';

    panel.append(splitter, head, chartBody);

    this.panelEl = panel;
    this.splitterEl = splitter;
    this.scopeBadgeEl = scopeBadge;
    this.typeGroupEl = typeGroup;
    this.stackedBtn = stackedBtn;
    this.svgBtn = svgBtn;
    this.pngBtn = pngBtn;
    this.closeBtn = closeBtn;
    this.syncPanelChrome();

    this.sentOptions = this.chartOptionsToSend();
    this.chart = new StramienChartCore<TData>(chartBody, this.sentOptions);
    getChartInternals(this.chart)?.setOnRendered(() => this.syncColumnPickers());
    this.syncColumnPickers();

    // The chart follows the grid by itself, one drawing a frame. The panel only steps in
    // when what the chart shows changes: a cell range that appears or goes away.
    const syncLive = () => {
      if (!this.openState) return;
      this.syncPanelChrome();
      if (this.resolveEffectiveScope() !== this.appliedScope) this.syncChartOptions();
    };
    this.unsubscribes.push(
      this.host.api.on('cellSelectionChanged', syncLive),
      this.host.api.on('selectionChanged', syncLive),
      this.host.api.on('modelUpdated', syncLive),
      this.host.api.on('localeTextChanged', () => {
        this.syncPanelChrome();
        this.host.refreshToolbar();
      }),
    );

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncResponsiveDrawer());
      this.resizeObserver.observe(this.host.rootEl);
    }
  }

  /** The Category select and the Values list, which choose the columns of the chart. */
  private buildColumnPickers(): HTMLDivElement {
    const fields = document.createElement('div');
    fields.className = 'st-chart-panel-fields';

    const select = document.createElement('select');
    select.className = 'st-chart-panel-select';
    select.addEventListener('change', () => {
      this.pickedCategory = select.value;
      // A column is the category or a value, not both
      if (this.pickedValues) {
        const rest = this.pickedValues.filter((id) => id !== select.value);
        this.pickedValues = rest.length > 0 ? rest : null;
      }
      this.syncChartOptions();
    });

    const wrap = document.createElement('div');
    wrap.className = 'st-chart-values';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-chart-panel-btn st-chart-values-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', () => this.setValuesListOpen(Boolean(this.valuesListEl?.hidden)));
    const list = document.createElement('div');
    list.className = 'st-chart-values-list';
    list.setAttribute('role', 'group');
    list.hidden = true;
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || list.hidden) return;
      // Escape closes the list; the next one closes the panel
      e.stopPropagation();
      this.setValuesListOpen(false);
      btn.focus();
    });
    wrap.append(btn, list);

    const agg = document.createElement('select');
    agg.className = 'st-chart-panel-select st-chart-agg-select';
    agg.addEventListener('change', () => {
      if (!isAggFunc(agg.value)) return;
      this.pickedAgg = agg.value;
      this.syncChartOptions();
    });
    fields.append(select, wrap, agg);

    this.aggSelect = agg;
    this.fieldsEl = fields;
    this.categorySelect = select;
    this.valuesBtn = btn;
    this.valuesListEl = list;
    return fields;
  }

  private setValuesListOpen(open: boolean): void {
    const list = this.valuesListEl;
    if (!list || list.hidden === !open) return;
    list.hidden = !open;
    this.valuesBtn?.setAttribute('aria-expanded', String(open));
    if (this.closeValuesOnOutside) {
      document.removeEventListener('pointerdown', this.closeValuesOnOutside, true);
      this.closeValuesOnOutside = null;
    }
    if (!open) return;
    // The list hangs over the chart, inside the panel: no taller than the room below its
    // button, and hung from the button's other side where it would stick out of a narrow panel
    list.classList.remove('st-chart-values-list-end');
    const panelRect = this.panelEl?.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();
    if (panelRect && panelRect.height > 0) {
      list.style.maxHeight = `${Math.max(96, panelRect.bottom - listRect.top - 8)}px`;
      if (listRect.right > panelRect.right - 4) list.classList.add('st-chart-values-list-end');
    }
    this.closeValuesOnOutside = (e) => {
      if (!(e.target instanceof Node) || !list.parentElement?.contains(e.target)) {
        this.setValuesListOpen(false);
      }
    };
    document.addEventListener('pointerdown', this.closeValuesOnOutside, true);
  }

  private plotted(): PlottedColumns {
    const internals = this.chart ? getChartInternals(this.chart) : undefined;
    return (
      internals?.getPlotted() ?? {
        categoryColId: undefined,
        valueIds: [],
        groupsRows: false,
        aggFuncs: [],
      }
    );
  }

  /** How many values the chart type on screen plots: `[fewest, most]`. */
  private valueLimits(): [number, number] {
    if (this.currentType === 'pie' || this.currentType === 'donut') return [1, 1];
    if (this.currentType === 'scatter') return [2, 2];
    return [1, Number.POSITIVE_INFINITY];
  }

  private toggleValue(colId: string, columnOrder: string[]): void {
    const plotted = this.plotted().valueIds;
    const [min, max] = this.valueLimits();
    let next: string[];
    if (plotted.includes(colId)) {
      if (plotted.length <= min) return;
      next = plotted.filter((id) => id !== colId);
    } else {
      // A type that plots one or two values swaps the oldest pick for the new one
      next = [...plotted, colId].slice(-max);
    }
    // In the order of the grid's columns, where the type has no order of its own
    if (max === Number.POSITIVE_INFINITY) {
      next.sort((a, b) => columnOrder.indexOf(a) - columnOrder.indexOf(b));
    }
    this.pickedValues = next;
    this.syncChartOptions();
  }

  /** Brings the pickers in step with the grid's columns and with what the chart plots. */
  private syncColumnPickers(): void {
    const fields = this.fieldsEl;
    const select = this.categorySelect;
    const btn = this.valuesBtn;
    const list = this.valuesListEl;
    const agg = this.aggSelect;
    if (!fields || !select || !btn || !list || !agg) return;
    const show = this.options.columnPicker !== false;
    fields.hidden = !show;
    if (!show || !this.openState) {
      this.setValuesListOpen(false);
      return;
    }

    const locale = this.getLocale();
    const columns = listChartableColumns(this.host.api);
    const ids = new Set(columns.map((c) => c.colId));

    // A picked column that left the grid is no longer a pick
    let stale = false;
    if (this.pickedCategory !== null && !ids.has(this.pickedCategory)) {
      this.pickedCategory = null;
      stale = true;
    }
    if (this.pickedValues?.some((id) => !ids.has(id))) {
      const rest = this.pickedValues.filter((id) => ids.has(id));
      this.pickedValues = rest.length > 0 ? rest : null;
      stale = true;
    }
    // Draws again when the chart's options changed, which comes back here with the picks in
    // order. Without the pick the chart may plot the same (the pick was what the developer
    // declared): then nothing is drawn and the pickers are brought in step right here
    if (stale && this.syncChartOptions()) return;

    const plotted = this.plotted();
    // The cell range the chart plots is the pick: the pickers show it and stand by
    const byRange = this.appliedScope === 'cellRange';
    const [min] = this.valueLimits();
    const aggLabels: Record<Exclude<ChartAggFunc, 'none'>, string> = {
      sum: locale.chartAggSum,
      avg: locale.chartAggAvg,
      min: locale.chartAggMin,
      max: locale.chartAggMax,
      count: locale.chartAggCount,
    };
    const state = JSON.stringify([
      columns,
      plotted,
      byRange,
      min,
      locale.chartCategory,
      aggLabels,
      locale.chartAggMixed,
      this.pickedAgg,
    ]);
    select.setAttribute('aria-label', locale.chartCategory);
    select.title = locale.chartCategory;
    btn.textContent = locale.chartValues;
    list.setAttribute('aria-label', locale.chartValues);
    agg.setAttribute('aria-label', locale.chartAggregation);
    agg.title = locale.chartAggregation;
    if (state === this.pickerState) return;
    this.pickerState = state;

    // How rows that share a category are combined: the same for all values once the user
    // picks, else as each column says (its `aggFunc`, else a sum)
    const aggs = plotted.aggFuncs.filter((a) => a !== 'none');
    const mixed = this.pickedAgg === null && new Set(aggs).size > 1;
    const current = this.pickedAgg ?? (mixed ? '' : (aggs[0] ?? 'sum'));
    const aggOptions = (Object.keys(aggLabels) as Array<keyof typeof aggLabels>).map((key) => {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = aggLabels[key];
      return option;
    });
    if (mixed) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = locale.chartAggMixed;
      option.disabled = true;
      aggOptions.unshift(option);
    }
    agg.replaceChildren(...aggOptions);
    agg.value = current;
    // With one row a category there is nothing to combine, unless the user picked a way to,
    // which then still applies (Count makes every bar 1) and must stay possible to undo
    // A scatter chart draws each row
    agg.disabled =
      this.currentType === 'scatter' || (!plotted.groupsRows && this.pickedAgg === null);

    select.replaceChildren(
      ...columns.map((col) => {
        const option = document.createElement('option');
        option.value = col.colId;
        option.textContent = col.label;
        return option;
      }),
    );
    select.value = plotted.categoryColId ?? '';
    select.disabled = byRange;
    btn.disabled = byRange;
    if (byRange) this.setValuesListOpen(false);

    // A box that stays is left where it is, so that it keeps focus
    const valueColumns = columns.filter((c) => c.numeric && c.colId !== plotted.categoryColId);
    const order = valueColumns.map((c) => c.colId);
    for (const [colId, box] of [...this.valueBoxes]) {
      if (order.includes(colId)) continue;
      box.parentElement?.remove();
      this.valueBoxes.delete(colId);
    }
    valueColumns.forEach((col, i) => {
      let box = this.valueBoxes.get(col.colId);
      if (!box) {
        box = document.createElement('input');
        box.type = 'checkbox';
        box.value = col.colId;
        box.addEventListener('change', () => {
          this.toggleValue(
            col.colId,
            listChartableColumns(this.host.api).map((c) => c.colId),
          );
        });
        const label = document.createElement('label');
        label.className = 'st-chart-values-item';
        label.append(box, document.createElement('span'));
        this.valueBoxes.set(col.colId, box);
      }
      const label = box.parentElement!;
      label.lastElementChild!.textContent = col.label;
      const isPlotted = plotted.valueIds.includes(col.colId);
      box.checked = isPlotted;
      box.disabled = isPlotted && plotted.valueIds.length <= min;
      if (list.children[i] !== label) list.insertBefore(label, list.children[i] ?? null);
    });
  }

  /** The user's picks as chart options: none while a cell range decides the columns. */
  private pickedChartOptions(): Pick<ChartOptions<TData>, 'category' | 'values'> {
    if (this.appliedScope === 'cellRange' || this.options.columnPicker === false) return {};
    const picked: Pick<ChartOptions<TData>, 'category' | 'values'> = {};
    if (this.pickedCategory !== null) picked.category = this.pickedCategory;
    if (this.pickedValues) {
      // A value the developer described (label, format, aggregation) keeps that description
      const described = new Map<string, ChartSeriesDef<TData>>();
      for (const def of this.options.chartOptions?.values ?? []) {
        if (typeof def !== 'string') described.set(def.field, def);
      }
      picked.values = this.pickedValues.map((id) => described.get(id) ?? id);
    }
    return picked;
  }

  private mountPanelEl(): void {
    if (!this.panelEl) return;
    const pos = this.getPosition();
    this.panelEl.classList.toggle('st-chart-panel-right', pos === 'right');
    this.panelEl.classList.toggle('st-chart-panel-bottom', pos === 'bottom');
    if (pos === 'right') {
      if (this.panelEl.parentElement !== this.host.mainEl) {
        this.host.mainEl.appendChild(this.panelEl);
      }
    } else if (this.panelEl.parentElement !== this.host.rootEl) {
      this.host.rootEl.appendChild(this.panelEl);
    }
  }

  private resolveEffectiveScope(): ChartScope {
    if (this.currentScope === 'cellRange') {
      const range = this.host.api.getCellRange();
      const hasMulti =
        Boolean(range) && (range!.endRowIndex > range!.startRowIndex || range!.colIds.length > 1);
      if (hasMulti) return 'cellRange';
      return this.options.fallbackScope ?? 'filtered';
    }
    return this.currentScope;
  }

  private syncPanelChrome(): void {
    if (!this.panelEl) return;
    const locale = this.getLocale();
    const effectiveScope = this.resolveEffectiveScope();
    if (this.scopeBadgeEl) {
      // In the server-side row model the grid holds the rows it loaded, not all that match
      const partial =
        (effectiveScope === 'filtered' || effectiveScope === 'all') && this.host.api.hasMoreRows();
      this.scopeBadgeEl.textContent = partial
        ? locale.chartScopeLoaded
        : locale[SCOPE_LABEL_KEYS[effectiveScope]];
    }
    const label = (el: Element | null, text: string, title = false) => {
      el?.setAttribute('aria-label', text);
      if (title) (el as HTMLElement | null)?.setAttribute('title', text);
    };
    label(this.panelEl, locale.chartTitleDefault);
    label(this.splitterEl, locale.chartResizePanel);
    label(this.svgBtn, locale.chartDownloadSvg, true);
    label(this.pngBtn, locale.chartDownloadPng, true);
    label(this.closeBtn, locale.chartClose, true);

    // The buttons of the types on offer, in that order. A button that stays is left where it
    // is, so that it keeps focus.
    const group = this.typeGroupEl;
    if (group) {
      const allowed = this.allowedTypes();
      for (const [t, btn] of [...this.typeButtons]) {
        if (allowed.includes(t)) continue;
        btn.remove();
        this.typeButtons.delete(t);
      }
      allowed.forEach((t, i) => {
        let btn = this.typeButtons.get(t);
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'st-chart-panel-btn';
          btn.dataset.chartType = t;
          btn.addEventListener('click', () => this.setType(t));
          this.typeButtons.set(t, btn);
        }
        if (group.children[i] !== btn) group.insertBefore(btn, group.children[i] ?? null);
      });
    }
    for (const [t, btn] of this.typeButtons.entries()) {
      const active = t === this.currentType;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.textContent = locale[TYPE_LABEL_KEYS[t]];
    }
    if (this.stackedBtn) {
      const canStack =
        this.currentType === 'column' || this.currentType === 'bar' || this.currentType === 'area';
      // Disabled, not hidden, for a type that cannot stack: the buttons beside it stay put
      this.stackedBtn.disabled = !canStack;
      this.stackedBtn.classList.toggle('is-active', canStack && this.currentStacked);
      this.stackedBtn.setAttribute('aria-pressed', String(canStack && this.currentStacked));
      this.stackedBtn.textContent = locale.chartStacked;
    }
  }

  /**
   * Options of the docked chart. What the panel's own controls set (type, Stacked) comes after
   * `chartOptions`, which only gives their starting values.
   */
  private buildChartOptions(): ChartOptions<TData> {
    this.appliedScope = this.resolveEffectiveScope();
    const { category, values, ...chartOptions } = this.options.chartOptions ?? {};
    const options: ChartOptions<TData> = {
      ...chartOptions,
      // The cells of a range are the columns to plot: neither the configured columns nor the
      // user's picks apply to it
      ...(this.appliedScope === 'cellRange' ? null : { category, values }),
      ...this.pickedChartOptions(),
    };
    if (this.pickedAgg !== null && this.options.columnPicker !== false) {
      // The user's choice is for all values, also those described with an aggregation
      options.aggFunc = this.pickedAgg;
      options.values = options.values?.map((v) =>
        typeof v === 'string' ? v : { ...v, aggFunc: undefined },
      );
    }
    return {
      ...options,
      api: this.host.api,
      type: this.currentType,
      scope: this.appliedScope,
      stacked: this.currentStacked,
      clickAction: this.options.clickAction ?? 'none',
      localeText: this.options.localeText,
    };
  }

  /**
   * `buildChartOptions()`, with the callbacks in it replaced by forwarders that stay the same
   * function from one build to the next and call the callback of the latest build.
   */
  private chartOptionsToSend(): ChartOptions<TData> {
    const built = this.buildChartOptions();
    this.builtOptions = built;
    const options: ChartOptions<TData> = { ...built };
    if (built.onDatumClick) options.onDatumClick = this.forwardDatumClick;
    if (built.values)
      options.values = built.values.map((def, i) => {
        if (typeof def === 'string') return def;
        const forwarded: ChartSeriesDef<TData> = { ...def };
        if (def.valueFormatter) {
          forwarded.valueFormatter = this.seriesForwarder(i, 'valueFormatter') as (
            value: number,
          ) => string;
        }
        if (def.valueGetter) {
          forwarded.valueGetter = this.seriesForwarder(i, 'valueGetter') as (row: TData) => unknown;
        }
        return forwarded;
      });
    return options;
  }

  /** A forwarder to the `key` callback of the value at `index`, in the latest build. */
  private seriesForwarder(
    index: number,
    key: 'valueFormatter' | 'valueGetter',
  ): (arg: never) => unknown {
    const id = `${index}:${key}`;
    let fn = this.seriesForwarders.get(id);
    if (!fn) {
      fn = (arg: never) => {
        const def = this.builtOptions?.values?.[index];
        const callback = typeof def === 'object' ? def[key] : undefined;
        return (callback as ((arg: never) => unknown) | undefined)?.(arg);
      };
      this.seriesForwarders.set(id, fn);
    }
    return fn;
  }

  /**
   * Gives the chart its options again, when they changed. A new callback alone is no change
   * (the chart calls it through a forwarder): each `update()` reads the data again and draws
   * the whole chart anew, and drops hover, tooltip and focus on a point. `force` updates the
   * chart also when nothing changed. Returns whether the chart was updated.
   */
  private syncChartOptions(force = false): boolean {
    if (!this.chart) return false;
    const next = this.chartOptionsToSend();
    if (!force && this.sentOptions && sameOptions(next, this.sentOptions)) return false;
    this.sentOptions = next;
    this.chart.update(next);
    return true;
  }

  /** The panel size within the limits of its dock position, so state and screen agree. */
  private clampPanelSize(size: number): number {
    return this.getPosition() === 'right'
      ? Math.max(MIN_RIGHT_WIDTH, Math.min(MAX_RIGHT_WIDTH, size))
      : Math.max(MIN_BOTTOM_HEIGHT, Math.min(MAX_BOTTOM_HEIGHT, size));
  }

  /**
   * The size the panel shows: its size within the limits of its dock position. A bottom panel
   * at its default height takes at most 45% of the grid's height, so that the rows stay in
   * sight; a grid whose height follows its content has no height to take a share of.
   */
  private shownPanelSize(): number {
    const size = this.clampPanelSize(this.panelSize);
    if (!this.panelSizeIsDefault || this.getPosition() !== 'bottom') return size;
    const h = this.host.rootEl.clientHeight;
    if (h <= 0 || this.isContentHeight()) return size;
    const cap = Math.max(MIN_BOTTOM_HEIGHT, Math.floor(h * MAX_DEFAULT_BOTTOM_SHARE));
    return Math.min(size, cap);
  }

  /** Whether the grid's height follows its rows (`heightMode: 'content'`), panel included. */
  private isContentHeight(): boolean {
    return this.host.rootEl.dataset.stHeight === 'content';
  }

  /** Resizes the panel by hand: from the size it shows, which is no longer the default. */
  private resizePanel(size: number): void {
    this.panelSizeIsDefault = false;
    this.panelSize = this.clampPanelSize(size);
    this.applyPanelSize();
  }

  private applyPanelSize(): void {
    if (!this.panelEl) return;
    if (this.panelEl.classList.contains('st-chart-panel-drawer')) {
      this.panelEl.style.removeProperty('height');
      this.panelEl.style.removeProperty('width');
      return;
    }
    const size = this.shownPanelSize();
    if (this.getPosition() === 'right') {
      this.panelEl.style.width = `${size}px`;
      this.panelEl.style.removeProperty('height');
    } else {
      this.panelEl.style.height = `${size}px`;
      this.panelEl.style.removeProperty('width');
    }
    const right = this.getPosition() === 'right';
    const splitter = this.splitterEl;
    if (splitter) {
      splitter.setAttribute('aria-orientation', right ? 'vertical' : 'horizontal');
      splitter.setAttribute('aria-valuenow', String(size));
      splitter.setAttribute('aria-valuemin', String(right ? MIN_RIGHT_WIDTH : MIN_BOTTOM_HEIGHT));
      splitter.setAttribute('aria-valuemax', String(right ? MAX_RIGHT_WIDTH : MAX_BOTTOM_HEIGHT));
    }
  }

  private syncResponsiveDrawer(): void {
    if (!this.panelEl) return;
    const w = this.host.rootEl.clientWidth;
    const h = this.host.rootEl.clientHeight;
    const contentMode = this.isContentHeight();
    const isDrawer =
      (this.getPosition() === 'right' && w > 0 && w < DRAWER_WIDTH_BREAKPOINT) ||
      (this.getPosition() === 'bottom' && !contentMode && h > 0 && h < DRAWER_HEIGHT_BREAKPOINT);
    this.panelEl.classList.toggle('st-chart-panel-drawer', isDrawer);
    this.applyPanelSize();
  }

  private bindSplitterEvents(splitter: HTMLDivElement): void {
    splitter.addEventListener('pointerdown', (e) => {
      if (this.panelEl?.classList.contains('st-chart-panel-drawer')) return;
      e.preventDefault();
      const startPos = this.getPosition() === 'right' ? e.clientX : e.clientY;
      const startSize = this.shownPanelSize();
      const isRight = this.getPosition() === 'right';

      const onMove = (moveEvent: PointerEvent) => {
        const currentPos = isRight ? moveEvent.clientX : moveEvent.clientY;
        this.resizePanel(startSize + startPos - currentPos);
      };
      const onUp = () => {
        cleanup();
        this.chart?.refresh();
      };
      const cleanup = () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
        this.dragCleanup = null;
      };
      this.dragCleanup?.();
      this.dragCleanup = cleanup;
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    });

    splitter.addEventListener('keydown', (e) => {
      const isRight = this.getPosition() === 'right';
      const growKey = isRight ? 'ArrowLeft' : 'ArrowUp';
      const shrinkKey = isRight ? 'ArrowRight' : 'ArrowDown';
      if (e.key === growKey) {
        e.preventDefault();
        this.resizePanel(this.shownPanelSize() + 20);
        this.chart?.refresh();
      } else if (e.key === shrinkKey) {
        e.preventDefault();
        this.resizePanel(this.shownPanelSize() - 20);
        this.chart?.refresh();
      }
    });
  }
}

interface GridChartsPluginInternal<TData> extends GridPlugin<TData> {
  options?: GridChartsOptions<TData>;
  /** Hands the running controller to an `attachGridCharts()` handle that joined later. */
  adopt?: (controller: GridChartsController<TData>) => void;
}

/**
 * Declarative Stramien plugin (`plugins: [gridCharts()]`) that adds "Chart Selection" to the
 * grid's context menu, optional toolbar button, and a live resizable docked chart panel.
 * Given inline in `plugins`, it takes the grid's row type. Made beforehand, its row type is
 * `any` unless given (`gridCharts<Row>()`), so it still fits a typed `createGrid<Row>`.
 * Every option is in docs/charts.md of @stramien/charts (shipped in the package).
 */
// biome-ignore lint/suspicious/noExplicitAny: as GridPlugin's own default, so it fits any grid
export function gridCharts<TData = any>(options: GridChartsOptions<TData> = {}): GridPlugin<TData> {
  const plugin: GridChartsPluginInternal<TData> = {
    id: 'stramien-charts',
    options,
    setup: (host) => new GridChartsController(host, options),
  };
  return plugin;
}

/**
 * Imperatively attaches Stramien charts to an existing `GridApi` and returns a handle to
 * open, close, switch chart types, or detach it.
 */
export function attachGridCharts<TData = Record<string, unknown>>(
  api: GridApi<TData>,
  options: GridChartsOptions<TData> = {},
): GridChartsHandle<TData> {
  let controller: GridChartsController<TData> | null = null;
  const plugin: GridChartsPluginInternal<TData> = {
    id: 'stramien-charts',
    options,
    setup: (host) => {
      controller = new GridChartsController(host, options, true);
      return controller;
    },
    // A grid has one chart panel. When it already has one (from `gridCharts()` or an earlier
    // call), the grid updates that one instead of running `setup`: this handle then controls it.
    adopt: (existing) => {
      controller = existing;
    },
  };
  const unregister = api.registerPlugin(plugin);

  return {
    open: (scope) => controller?.open(scope),
    close: () => controller?.close(),
    toggle: () => controller?.toggle(),
    isOpen: () => controller?.isOpen() ?? false,
    setType: (type) => controller?.setType(type),
    update: (next) => controller?.updateOptions(next),
    destroy: () => {
      unregister();
      controller = null;
    },
  };
}

/**
 * Whether two option objects are the same, value for value: plain objects and arrays by
 * their contents (to a few levels, as `gridCharts({ chartOptions: { values: [...] } })`
 * nests them), dates by their time, anything else by identity. With `anyFunction`, two functions count as the
 * same: an inline callback is a new function on every render of a framework.
 */
function sameOptions(a: unknown, b: unknown, anyFunction = false, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (anyFunction && typeof a === 'function' && typeof b === 'function') return true;
  if (a instanceof Date && b instanceof Date) return Object.is(a.getTime(), b.getTime());
  if (depth > 4 || typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => sameOptions(item, b[i], anyFunction, depth + 1))
    );
  }
  const plain = (o: object) => {
    const proto = Object.getPrototypeOf(o);
    return proto === Object.prototype || proto === null;
  };
  if (Array.isArray(b) || !plain(a) || !plain(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every(
      (k) =>
        Object.hasOwn(b, k) &&
        sameOptions(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
          anyFunction,
          depth + 1,
        ),
    )
  );
}
