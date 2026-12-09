import {
  BLANK_SET_KEY,
  type GridApi,
  type GridThemeMode,
  resolveColumnFilterType,
} from '@stramien/core';
import { type ExtractedChartModel, extractChartModel, toDayKey } from './data/extract.js';
import { resolveChartLocale } from './i18n.js';
import { renderBarChart } from './renderers/bar-chart.js';
import { renderLineChart } from './renderers/line-chart.js';
import { renderPieChart } from './renderers/pie-chart.js';
import {
  hideSliceFocusRing,
  type RendererContext,
  showSliceFocusRing,
} from './renderers/render-context.js';
import { renderScatterChart } from './renderers/scatter-chart.js';
import {
  buildExportSvg,
  exportSvgToPng,
  LEGEND_LINE_SAMPLE,
  SVG_NS,
  seriesColorVar,
  seriesDashArray,
  sliceColorVar,
  svgEl,
  triggerBlobDownload,
} from './svg-utils.js';
import type {
  ChartAggFunc,
  ChartDatum,
  ChartInstance,
  ChartLocaleText,
  ChartOptions,
} from './types.js';

const SYNCED_THEME_VARS = [
  '--st-bg',
  '--st-surface',
  '--st-surface-elevated',
  '--st-border-color',
  '--st-border-strong',
  '--st-text-primary',
  '--st-text-secondary',
  '--st-accent',
  '--st-accent-subtle',
  '--st-shadow-color',
] as const;

const formatCount = (n: number): string => n.toLocaleString();

/** What the docked chart panel needs from its chart, and the package does not offer as API. */
export interface ChartInternals {
  /** The columns the last drawing plots by and plots. */
  getPlotted: () => PlottedColumns;
  /** Sets the one listener that is called after every drawing. */
  setOnRendered: (listener: (() => void) | null) => void;
}

/** The columns a chart plots, and how it combines rows that share a category. */
export interface PlottedColumns {
  categoryColId: string | undefined;
  valueIds: string[];
  /** Whether some category has more than one row. */
  groupsRows: boolean;
  /** The aggregation of each value, in the order of `valueIds`. */
  aggFuncs: ChartAggFunc[];
}

const chartInternals = new WeakMap<object, ChartInternals>();

/** For code of this package only: it is not exported from the package. */
export function getChartInternals(chart: object): ChartInternals | undefined {
  return chartInternals.get(chart);
}

/** Most rows of the table for assistive technology; its caption says when there are more. */
const MAX_TABLE_ROWS = 100;

export class StramienChartCore<TData = Record<string, unknown>> implements ChartInstance<TData> {
  private readonly host: HTMLElement;
  private options: ChartOptions<TData>;
  private readonly rootEl: HTMLDivElement;
  private readonly headEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly stageEl: HTMLDivElement;
  private readonly svgEl: SVGSVGElement;
  private readonly emptyEl: HTMLDivElement;
  private readonly tooltipEl: HTMLDivElement;
  private readonly noteEl: HTMLParagraphElement;
  private readonly legendEl: HTMLDivElement;
  private readonly dataEl: HTMLDivElement;

  private readonly hiddenSeries = new Set<string>();
  private unsubscribes: Array<() => void> = [];
  private boundApi: GridApi<TData> | undefined;
  private resizeObserver: ResizeObserver | null = null;
  private renderRaf: number | null = null;
  private destroyed = false;
  private suspended = false;
  private lastModel: ExtractedChartModel<TData> | null = null;
  private lastLocale: ChartLocaleText | null = null;
  private lastWidth = 560;
  private lastHeight = 240;
  /** The point in the tab order: by key, and by position for when its key is gone. */
  private rovingKey: string | null = null;
  private rovingIndex = 0;
  /** The datum of each point on the drawing, by its element; filled by the renderers. */
  private readonly datumData = new WeakMap<Element, ChartDatum<TData>>();
  /** What a click on each legend item does, by its button; one listener on the legend runs it. */
  private readonly legendActions = new WeakMap<Element, (event: MouseEvent) => void>();

  constructor(container: HTMLElement, options: ChartOptions<TData> = {}) {
    this.host = container;
    this.options = { ...options };

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'st-chart';
    this.rootEl.setAttribute('role', 'region');

    this.headEl = document.createElement('div');
    this.headEl.className = 'st-chart-head';
    this.headEl.hidden = true;

    this.titleEl = document.createElement('h3');
    this.titleEl.className = 'st-chart-title';
    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'st-chart-subtitle';
    this.subtitleEl.hidden = true;
    this.headEl.append(this.titleEl, this.subtitleEl);

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'st-chart-stage';

    this.svgEl = document.createElementNS(SVG_NS, 'svg');
    this.svgEl.setAttribute('class', 'st-chart-svg');
    // Not `img`: that would hide the points, which are focusable, from assistive technology
    this.svgEl.setAttribute('role', 'graphics-document');
    // On the stage and not the svg: Chromium makes an SVG element with a focus listener a tab
    // stop of its own, in front of the points
    // One listener of each kind for all points, which find the datum of the target: not seven
    // on each point, made again at every drawing
    this.stageEl.addEventListener('keydown', (e) => this.handleDatumKeydown(e));
    this.stageEl.addEventListener('focusin', (e) => {
      const el = this.datumOf(e.target);
      if (!el) return;
      this.setRovingDatum(el);
      const datum = this.datumData.get(el);
      if (datum) this.showTooltip(datum, undefined, undefined, el);
      if (el.classList.contains('st-chart-slice')) showSliceFocusRing(el);
    });
    this.stageEl.addEventListener('focusout', (e) => {
      const el = this.datumOf(e.target);
      if (!el) return;
      this.hideTooltip();
      hideSliceFocusRing(el);
    });
    const hover = (e: PointerEvent) => {
      const el = this.datumOf(e.target);
      const datum = el && this.datumData.get(el);
      if (datum) this.showTooltip(datum, e.clientX, e.clientY, el);
    };
    this.stageEl.addEventListener('pointerover', hover);
    this.stageEl.addEventListener('pointermove', hover);
    this.stageEl.addEventListener('pointerout', (e) => {
      const el = this.datumOf(e.target);
      if (!el) return;
      // Still on the point (a part of it): the tooltip stays
      if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
      this.hideTooltip();
    });
    this.stageEl.addEventListener('click', (e) => {
      const el = this.datumOf(e.target);
      const datum = el && this.datumData.get(el);
      if (datum) this.handleActivateDatum(datum, e);
    });

    this.emptyEl = document.createElement('div');
    this.emptyEl.className = 'st-chart-empty';
    this.emptyEl.hidden = true;

    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'st-chart-tooltip';
    // For the eye only: the point it belongs to carries the same text as its label
    this.tooltipEl.setAttribute('aria-hidden', 'true');
    this.tooltipEl.hidden = true;

    this.stageEl.append(this.svgEl, this.emptyEl, this.tooltipEl);

    // Says so when the chart shows a sample of the data
    this.noteEl = document.createElement('p');
    this.noteEl.className = 'st-chart-note';
    this.noteEl.hidden = true;

    this.legendEl = document.createElement('div');
    this.legendEl.className = 'st-chart-legend';
    this.legendEl.hidden = true;
    this.legendEl.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('.st-chart-legend-item') : null;
      if (btn && !(btn as HTMLButtonElement).disabled) this.legendActions.get(btn)?.(e);
    });

    // The values as a table, for readers who do not see the drawing (charts of plain data)
    this.dataEl = document.createElement('div');
    this.dataEl.className = 'st-chart-data';
    this.dataEl.hidden = true;

    this.rootEl.append(this.headEl, this.stageEl, this.noteEl, this.legendEl, this.dataEl);
    chartInternals.set(this, {
      getPlotted: () => this.getPlotted(),
      setOnRendered: (listener) => {
        this.onRendered = listener;
      },
    });
    this.host.appendChild(this.rootEl);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        // An observer reports once when it starts, with the size the chart was just drawn at
        const { width, height } = this.measure();
        if (width === this.lastWidth && height === this.lastHeight) return;
        this.scheduleRender();
      });
      this.resizeObserver.observe(this.stageEl);
    }

    this.bindToApi(this.options.api);
    this.renderNow();
  }

  getElement(): HTMLElement {
    return this.rootEl;
  }

  update(next: Partial<ChartOptions<TData>>): void {
    if (this.destroyed) return;
    const prevApi = this.options.api;
    const prevType = this.options.type;
    this.options = { ...this.options, ...next };
    this.dataStale = true;
    if (this.options.type !== prevType) {
      this.hiddenSeries.clear();
    }
    if (this.options.api !== prevApi && !this.suspended) {
      this.bindToApi(this.options.api);
    }
    this.renderNow();
  }

  refresh(): void {
    if (this.destroyed) return;
    this.dataStale = true;
    this.renderNow();
  }

  /**
   * Stops following the grid and drawing, for a chart nobody can see (a closed panel).
   * `update()` still stores options; `resume()` picks up where the grid is by then.
   */
  suspend(): void {
    if (this.destroyed || this.suspended) return;
    this.suspended = true;
    if (this.renderRaf !== null) {
      cancelAnimationFrame(this.renderRaf);
      this.renderRaf = null;
    }
    this.unbindApi();
  }

  /** Follows the grid again after `suspend()`. The caller draws, with `update()` or `refresh()`. */
  resume(): void {
    if (this.destroyed || !this.suspended) return;
    this.suspended = false;
    // The grid went on while the chart was not following it
    this.dataStale = true;
    this.bindToApi(this.options.api);
  }

  exportSvg(fileName?: string): string {
    const { markup } = this.buildExport();
    if (fileName) {
      triggerBlobDownload(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }), fileName);
    }
    return markup;
  }

  async exportPng(fileName = 'chart.png'): Promise<void> {
    const { markup, width, height } = this.buildExport();
    await exportSvgToPng(markup, width, height, fileName);
  }

  /** The image to export: the plot with the title, subtitle, note and legend on screen. */
  private buildExport(): { markup: string; width: number; height: number } {
    const line = (el: HTMLElement, fontSize: number, fontWeight: number) =>
      el.hidden || !el.textContent ? undefined : { text: el.textContent, el, fontSize, fontWeight };
    const legendItems = this.legendEl.hidden
      ? []
      : [...this.legendEl.querySelectorAll<HTMLElement>('.st-chart-legend-item')]
          // A series switched off in the legend is not in the plot either
          .filter((el) => !el.classList.contains('is-muted'))
          .map((el) => ({
            label: el.textContent ?? '',
            color: el.dataset.stColor ?? '',
            dash: el.dataset.stDash,
            el,
          }));
    return buildExportSvg(this.svgEl, this.rootEl, {
      title: line(this.titleEl, 13.5, 700),
      subtitle: line(this.subtitleEl, 12, 400),
      note: line(this.noteEl, 11.5, 400),
      legend: { items: legendItems, fontSize: 11.5 },
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.renderRaf !== null) {
      cancelAnimationFrame(this.renderRaf);
      this.renderRaf = null;
    }
    this.unbindApi();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.rootEl.remove();
  }

  private bindToApi(api: GridApi<TData> | undefined): void {
    if (this.boundApi === api) return;
    this.unbindApi();
    this.boundApi = api;
    if (!api) return;
    const schedule = () => {
      this.dataStale = true;
      this.scheduleRender();
    };
    // The selection and the cell range change what a chart shows only in the scope that
    // plots them: not while the user drags a range over a chart of the filtered rows
    const scheduleFor = (scope: 'selected' | 'cellRange') => () => {
      if (this.options.scope === scope) schedule();
    };
    this.unsubscribes.push(
      api.on('modelUpdated', schedule),
      api.on('filterChanged', schedule),
      api.on('sortChanged', schedule),
      api.on('selectionChanged', scheduleFor('selected')),
      api.on('cellSelectionChanged', scheduleFor('cellRange')),
      api.on('columnVisibilityChanged', schedule),
      api.on('themeChanged', schedule),
      api.on('localeTextChanged', schedule),
      // Another page or page size shows other rows (`scope: 'displayed'`) without a new model
      api.on('paginationChanged', schedule),
    );
  }

  private unbindApi(): void {
    for (const off of this.unsubscribes) off();
    this.unsubscribes = [];
    this.boundApi = undefined;
  }

  private scheduleRender(): void {
    if (this.destroyed || this.suspended || this.renderRaf !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      this.renderRaf = requestAnimationFrame(() => {
        this.renderRaf = null;
        if (!this.destroyed) this.renderNow();
      });
    } else {
      this.renderNow();
    }
  }

  private syncTheme(): void {
    const explicitTheme = this.options.theme;
    const api = this.options.api;
    const gridRoot = api?.getRootElement();
    const theme: GridThemeMode | undefined = explicitTheme ?? api?.getTheme();

    if (theme) {
      this.rootEl.dataset.stTheme = theme;
    } else {
      delete this.rootEl.dataset.stTheme;
    }

    // Companion charts placed outside .st-grid inherit custom theme palettes (e.g. .st-theme-nordic)
    if (
      !explicitTheme &&
      gridRoot &&
      !gridRoot.contains(this.rootEl) &&
      typeof getComputedStyle === 'function'
    ) {
      const cs = getComputedStyle(gridRoot);
      for (const prop of SYNCED_THEME_VARS) {
        const val = cs.getPropertyValue(prop).trim();
        if (val) this.rootEl.style.setProperty(prop, val);
      }
      const scheme = cs.colorScheme;
      if (scheme) this.rootEl.style.colorScheme = scheme;
    } else {
      for (const prop of SYNCED_THEME_VARS) {
        this.rootEl.style.removeProperty(prop);
      }
      this.rootEl.style.removeProperty('color-scheme');
    }
  }

  /** The size to draw at: that of the stage, or the `height` option. */
  private measure(): { width: number; height: number } {
    const fixedHeight = typeof this.options.height === 'number' && this.options.height > 0;
    return {
      width: Math.max(160, Math.floor(this.stageEl.clientWidth || this.rootEl.clientWidth || 560)),
      height: Math.max(
        120,
        Math.floor(fixedHeight ? this.options.height! : this.stageEl.clientHeight || 240),
      ),
    };
  }

  private onRendered: (() => void) | null = null;
  /**
   * Whether the data may have changed since the last drawing. A drawing for another reason (a
   * new size, a series switched off in the legend) reuses the rows read last time.
   */
  private dataStale = true;

  private getPlotted(): PlottedColumns {
    const model = this.lastModel;
    if (!model) return { categoryColId: undefined, valueIds: [], groupsRows: false, aggFuncs: [] };
    if (model.type === 'scatter') {
      // A point for each row: nothing is combined
      const valueIds = [model.scatterXColId, model.scatterYColId].filter((id): id is string =>
        Boolean(id),
      );
      return { categoryColId: model.categoryColId, valueIds, groupsRows: false, aggFuncs: [] };
    }
    return {
      categoryColId: model.categoryColId,
      valueIds: model.series.map((s) => s.id),
      groupsRows: Boolean(model.groupsRows),
      aggFuncs: model.series.map((s) => s.aggFunc ?? 'sum'),
    };
  }

  private renderNow(): void {
    if (this.destroyed || this.suspended) return;
    this.draw();
    this.onRendered?.();
  }

  private draw(): void {
    // This draws the grid as it is now: a frame that was still waiting has nothing to add
    if (this.renderRaf !== null) {
      cancelAnimationFrame(this.renderRaf);
      this.renderRaf = null;
    }
    this.syncTheme();
    // Drawing replaces every point: remember whether one had focus, to give it back
    const focused = this.focusedDatum();
    if (focused) this.setRovingDatum(focused);

    const reuse = !this.dataStale && this.lastModel !== null && this.lastLocale !== null;
    const locale = reuse
      ? this.lastLocale!
      : resolveChartLocale(this.options.api, this.options.localeText);
    const model = reuse ? this.lastModel! : extractChartModel(this.options, locale);
    this.dataStale = false;
    this.lastModel = model;
    this.lastLocale = locale;
    this.pruneHiddenSeries(model);

    const titleText = this.options.title?.trim() ?? '';
    const subtitleText = this.options.subtitle?.trim() ?? '';
    this.headEl.hidden = !titleText && !subtitleText;
    this.titleEl.textContent = titleText;
    this.titleEl.hidden = !titleText;
    this.subtitleEl.textContent = subtitleText;
    this.subtitleEl.hidden = !subtitleText;

    const ariaLabel =
      this.options.ariaLabel ?? (titleText || model.categoryHeaderName || locale.chartTitleDefault);
    this.rootEl.setAttribute('aria-label', ariaLabel);
    this.svgEl.setAttribute('aria-label', ariaLabel);

    const hasHeightOption = typeof this.options.height === 'number' && this.options.height > 0;
    if (hasHeightOption) {
      this.stageEl.style.height = `${this.options.height}px`;
    } else {
      this.stageEl.style.removeProperty('height');
    }

    const { width, height } = this.measure();
    this.lastWidth = width;
    this.lastHeight = height;

    this.svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.svgEl.setAttribute('width', String(width));
    this.svgEl.setAttribute('height', String(height));
    this.svgEl.replaceChildren();
    this.hideTooltip();

    this.renderLegend(model);
    this.renderDataTable(model, ariaLabel, locale);

    const sampled = model.isEmpty ? undefined : model.sampled;
    this.noteEl.hidden = !sampled;
    this.noteEl.textContent = sampled
      ? locale.chartSampled
          .replace('{shown}', formatCount(sampled.shown))
          .replace('{total}', formatCount(sampled.total))
      : '';

    if (model.isEmpty) {
      this.svgEl.style.display = 'none';
      this.emptyEl.hidden = false;
      this.emptyEl.textContent = this.options.emptyMessage ?? locale.chartNoData;
      return;
    }

    this.svgEl.style.display = '';
    this.emptyEl.hidden = true;

    const isPie = model.type === 'pie' || model.type === 'donut';
    const visibleSeries = isPie
      ? model.series
      : model.series.filter((s) => !this.hiddenSeries.has(s.id));

    if (visibleSeries.length === 0 && model.series.length > 0) {
      this.svgEl.style.display = 'none';
      this.emptyEl.hidden = false;
      this.emptyEl.textContent = this.options.emptyMessage ?? locale.chartNoData;
      return;
    }

    const interactive = Boolean(
      this.options.onDatumClick ||
        (this.options.api && (this.options.clickAction ?? 'none') !== 'none'),
    );

    const ctx: RendererContext<TData> = {
      svg: this.svgEl,
      width,
      height,
      model,
      visibleSeries,
      locale,
      gridlines: this.options.gridlines !== false,
      dataLabels: Boolean(this.options.dataLabels),
      interactive,
      datums: this.datumData,
    };

    if (model.type === 'column' || model.type === 'bar') {
      renderBarChart(ctx);
    } else if (model.type === 'line' || model.type === 'area') {
      renderLineChart(ctx);
    } else if (isPie) {
      renderPieChart(ctx);
    } else if (model.type === 'scatter') {
      renderScatterChart(ctx);
    }
    this.applyRovingTabStop(focused !== null);
  }

  private datumEls(): SVGElement[] {
    return [...this.svgEl.querySelectorAll<SVGElement>('.st-chart-datum')];
  }

  private datumOf(target: EventTarget | null): SVGElement | null {
    return target instanceof Element && target.classList.contains('st-chart-datum')
      ? (target as SVGElement)
      : null;
  }

  private focusedDatum(): SVGElement | null {
    const root = this.svgEl.getRootNode() as Document | ShadowRoot;
    const active = this.datumOf(root.activeElement ?? null);
    return active && this.svgEl.contains(active) ? active : null;
  }

  /** Makes `datum` the one point in the tab order. */
  private setRovingDatum(datum: SVGElement): void {
    const els = this.datumEls();
    for (const el of els) {
      if (el !== datum && el.getAttribute('tabindex') === '0') el.setAttribute('tabindex', '-1');
    }
    datum.setAttribute('tabindex', '0');
    this.rovingKey = datum.dataset.stKey ?? null;
    this.rovingIndex = Math.max(0, els.indexOf(datum));
  }

  /**
   * After drawing: puts the point the user was on back in the tab order (the first point
   * when there was none), and gives it focus again when a point had it before the drawing.
   */
  private applyRovingTabStop(restoreFocus: boolean): void {
    const els = this.datumEls();
    if (els.length === 0) return;
    const target =
      (this.rovingKey !== null && els.find((el) => el.dataset.stKey === this.rovingKey)) ||
      els[Math.min(this.rovingIndex, els.length - 1)]!;
    target.setAttribute('tabindex', '0');
    if (restoreFocus) target.focus({ preventScroll: true });
  }

  /**
   * Enter and Space activate a point, as a click does. Arrow keys, Home and End move between
   * the points; Tab leaves the chart.
   */
  private handleDatumKeydown(e: KeyboardEvent): void {
    const current = this.datumOf(e.target);
    if (!current) return;
    if (e.key === 'Enter' || e.key === ' ') {
      const datum = this.datumData.get(current);
      if (!datum) return;
      e.preventDefault();
      this.handleActivateDatum(datum, e);
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const els = this.datumEls();
    const index = els.indexOf(current);
    let next: number;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = index + 1;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = index - 1;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = els.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    els[Math.max(0, Math.min(els.length - 1, next))]?.focus();
  }

  /**
   * The values of a chart of plain `data` as a table that only assistive technology reads.
   * A chart of a grid has none: the grid is that table.
   */
  private renderDataTable(
    model: ExtractedChartModel<TData>,
    label: string,
    locale: ChartLocaleText,
  ): void {
    this.dataEl.replaceChildren();
    const show = !this.options.api && !model.isEmpty;
    this.dataEl.hidden = !show;
    if (!show) return;

    const isScatter = model.type === 'scatter';
    const head = [
      model.categoryHeaderName ?? '',
      ...(isScatter
        ? [model.scatterXLabel ?? 'X', model.scatterYLabel ?? 'Y']
        : model.series.map((s) => s.label)),
    ];
    const total = isScatter ? model.scatterPoints.length : model.categories.length;
    const shown = Math.min(total, MAX_TABLE_ROWS);

    // st- classes put the table in reset-guard.css's reach, with the legend and tooltip parts
    const table = document.createElement('table');
    table.className = 'st-chart-data-table';
    const caption = table.createCaption();
    caption.textContent =
      shown < total
        ? `${label}. ${locale.chartSampled
            .replace('{shown}', formatCount(shown))
            .replace('{total}', formatCount(total))}`
        : label;
    const headRow = table.createTHead().insertRow();
    for (const text of head) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = text;
      headRow.appendChild(th);
    }
    const body = table.createTBody();
    for (let i = 0; i < shown; i++) {
      const point = isScatter ? model.scatterPoints[i]! : undefined;
      const row = body.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = point ? point.category : model.categories[i]!;
      row.appendChild(th);
      const cells = point
        ? [point.formattedX, point.formattedY]
        : model.series.map((s) => s.datums[i]?.formattedValue ?? '');
      for (const text of cells) row.insertCell().textContent = text;
    }
    this.dataEl.appendChild(table);
  }

  /**
   * Forgets hidden series the chart no longer has, and shows every series again when none
   * would be left to draw: with one series there is no legend to bring a hidden one back.
   */
  private pruneHiddenSeries(model: ExtractedChartModel<TData>): void {
    if (this.hiddenSeries.size === 0 || model.series.length === 0) return;
    const present = new Set(model.series.map((s) => s.id));
    for (const id of [...this.hiddenSeries]) {
      if (!present.has(id)) this.hiddenSeries.delete(id);
    }
    if (model.series.length < 2 || this.hiddenSeries.size >= model.series.length) {
      this.hiddenSeries.clear();
    }
  }

  private renderLegend(model: ExtractedChartModel<TData>): void {
    const isPie = model.type === 'pie' || model.type === 'donut';
    const items = isPie
      ? model.categories.map((cat, i) => ({
          // By position: a real category can have the same text as the "Other" slice
          id: String(i),
          label: cat,
          color: sliceColorVar(i, model.series[0]?.datums[i]?.isOther),
          dash: undefined as string | undefined,
          toggleable: false,
          datum: model.series[0]?.datums[i] ?? undefined,
          active:
            model.hasFilterSelection &&
            !model.series[0]?.datums[i]?.isOther &&
            model.activeCategories.has(cat),
        }))
      : model.series.map((s) => ({
          id: s.id,
          label: s.label,
          color: seriesColorVar(s.colorIndex, s.colorOverride),
          // A line sample with the series' dash pattern, so the legend matches lines by more than colour
          dash: model.type === 'line' ? (seriesDashArray(s.colorIndex) ?? '') : undefined,
          toggleable: model.series.length > 1,
          datum: undefined,
          active: false,
        }));

    const showLegend =
      this.options.legend !== undefined ? this.options.legend : items.length > 1 || isPie;

    if (!showLegend || items.length === 0 || model.isEmpty) {
      this.legendEl.hidden = true;
      this.legendEl.replaceChildren();
      return;
    }

    // The items are made again: the one that has focus (a series just switched off or on
    // from the keyboard) gets it back
    const root = this.legendEl.getRootNode() as Document | ShadowRoot;
    const active = root.activeElement;
    const focusedId =
      active instanceof HTMLElement && this.legendEl.contains(active)
        ? active.dataset.stItem
        : undefined;

    this.legendEl.hidden = false;
    this.legendEl.replaceChildren();

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-chart-legend-item';
      btn.dataset.stColor = item.color;
      btn.dataset.stItem = item.id;
      if (item.toggleable && this.hiddenSeries.has(item.id)) {
        btn.classList.add('is-muted');
        btn.setAttribute('aria-pressed', 'false');
      } else if (item.toggleable) {
        btn.setAttribute('aria-pressed', 'true');
      }
      if (item.active) btn.classList.add('is-active');

      const swatch = document.createElement('span');
      swatch.className = 'st-chart-legend-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      if (item.dash === undefined) {
        swatch.style.backgroundColor = item.color;
      } else {
        swatch.classList.add('st-chart-legend-swatch-line');
        swatch.style.color = item.color;
        btn.dataset.stDash = item.dash;
        const sample = svgEl('svg', {
          width: LEGEND_LINE_SAMPLE,
          height: 9,
          viewBox: `0 0 ${LEGEND_LINE_SAMPLE} 9`,
        });
        const line = svgEl('line', {
          x1: 1,
          y1: 4.5,
          x2: LEGEND_LINE_SAMPLE - 1,
          y2: 4.5,
          stroke: 'currentColor',
          'stroke-width': 2,
          'stroke-linecap': 'round',
        });
        if (item.dash) line.setAttribute('stroke-dasharray', item.dash);
        sample.appendChild(line);
        swatch.appendChild(sample);
      }

      const lbl = document.createElement('span');
      lbl.className = 'st-chart-legend-label';
      lbl.textContent = item.label;

      btn.append(swatch, lbl);

      if (item.toggleable) {
        this.legendActions.set(btn, () => {
          if (this.hiddenSeries.has(item.id)) this.hiddenSeries.delete(item.id);
          else if (items.length - this.hiddenSeries.size > 1) this.hiddenSeries.add(item.id);
          this.renderNow();
        });
      } else {
        btn.disabled =
          !isPie || !this.options.api || (this.options.clickAction ?? 'none') === 'none';
        if (!btn.disabled) {
          this.legendActions.set(btn, (e) => {
            if (item.datum) this.handleActivateDatum(item.datum, e);
          });
        }
      }

      this.legendEl.appendChild(btn);
      if (item.id === focusedId) btn.focus({ preventScroll: true });
    }
  }

  private showTooltip(
    datum: ChartDatum<TData>,
    clientX?: number,
    clientY?: number,
    anchorEl?: Element,
  ): void {
    const model = this.lastModel;
    this.tooltipEl.replaceChildren();

    const head = document.createElement('div');
    head.className = 'st-chart-tooltip-cat';
    head.textContent = datum.category;
    this.tooltipEl.appendChild(head);

    if (model?.type === 'scatter' && datum.xValue !== undefined && datum.yValue !== undefined) {
      const row = document.createElement('div');
      row.className = 'st-chart-tooltip-row';
      row.textContent = `${model.scatterXLabel ?? 'X'}: ${model.scatterXFormatter(datum.xValue)} · ${model.scatterYLabel ?? 'Y'}: ${model.scatterYFormatter(datum.yValue)}`;
      this.tooltipEl.appendChild(row);
    } else {
      const row = document.createElement('div');
      row.className = 'st-chart-tooltip-row';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'st-chart-tooltip-name';
      nameSpan.textContent = datum.seriesLabel;
      const valSpan = document.createElement('strong');
      valSpan.className = 'st-chart-tooltip-value';
      valSpan.textContent =
        datum.percentage !== undefined
          ? `${datum.formattedValue} (${datum.percentage.toFixed(1)}%)`
          : datum.formattedValue;
      row.append(nameSpan, valSpan);
      this.tooltipEl.appendChild(row);
    }

    this.tooltipEl.hidden = false;

    const stageRect = this.stageEl.getBoundingClientRect();
    const tipW = this.tooltipEl.offsetWidth || 140;
    const tipH = this.tooltipEl.offsetHeight || 44;
    let x = 12;
    let y = 12;
    if (clientX !== undefined && clientY !== undefined && stageRect.width > 0) {
      x = clientX - stageRect.left + 12;
      y = clientY - stageRect.top - 14;
    } else if (anchorEl && stageRect.width > 0) {
      // A point with keyboard focus: beside it, so that the tooltip does not hide the point
      // and its focus ring. To the right, else the left, else above, else below.
      const r = anchorEl.getBoundingClientRect();
      const left = r.left - stageRect.left;
      const top = r.top - stageRect.top;
      const gap = 8;
      if (left + r.width + gap + tipW <= this.lastWidth - 6) {
        x = left + r.width + gap;
        y = top + r.height / 2 - tipH / 2;
      } else if (left - gap - tipW >= 6) {
        x = left - gap - tipW;
        y = top + r.height / 2 - tipH / 2;
      } else {
        x = left + r.width / 2 - tipW / 2;
        y = top - gap - tipH >= 6 ? top - gap - tipH : top + r.height + gap;
      }
    }

    const clampedX = Math.max(6, Math.min(Math.max(6, this.lastWidth - tipW - 6), x));
    const clampedY = Math.max(6, Math.min(Math.max(6, this.lastHeight - tipH - 6), y));
    this.tooltipEl.style.left = `${Math.round(clampedX)}px`;
    this.tooltipEl.style.top = `${Math.round(clampedY)}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.hidden = true;
  }

  private handleActivateDatum(datum: ChartDatum<TData>, event: MouseEvent | KeyboardEvent): void {
    this.options.onDatumClick?.({ datum, chart: this, event });
    const api = this.options.api;
    const action = this.options.clickAction ?? 'none';
    if (!api || action === 'none') return;

    if (action === 'filter') {
      const colId = this.lastModel?.categoryColId;
      if (!colId) return;
      // The rest of a pie: many categories, so no one category to filter to
      if (datum.isOther) return;
      const current = api.getFilterModel()[colId];
      const alreadyActive =
        this.lastModel?.hasFilterSelection && this.lastModel.activeCategories.has(datum.category);
      if (alreadyActive && current) {
        api.setColumnFilter(colId, null);
        return;
      }
      const colDef = api.getColumns().find((c) => c.colId === colId);
      const filterType = colDef ? resolveColumnFilterType(colDef) : null;
      // The set filter keys of the rows of this bar: its text, or `(Blank)` for empty cells.
      // More than one when texts differ only in spaces around them, which the label trims
      const keys = this.lastModel?.categoryFilterKeys?.get(datum.category) ?? [datum.category];
      const bySet = () => api.setColumnFilter(colId, { filterType: 'set', values: keys });
      const blank = keys.length === 1 && keys[0] === BLANK_SET_KEY;
      if (filterType === 'date' || colDef?.dataType === 'date') {
        const days = this.lastModel?.categoryDays;
        const range = days?.get(datum.category);
        const day = toDayKey(datum.rawCategory);
        if (blank) {
          // The bar of the rows without a date
          api.setColumnFilter(colId, { filterType: 'date', operator: 'blank' });
        } else if (days === null || keys.length > 1) {
          // Labels that do not follow the calendar (weekdays, hours): by the label
          bySet();
        } else if (range || day) {
          // From the first to the last day of the category: one day, or a month or year bucket
          api.setColumnFilter(colId, {
            filterType: 'date',
            operator: 'inRange',
            value: range?.from ?? day,
            valueTo: range?.to ?? day,
          });
        } else {
          // A value that is not a date: by its text
          bySet();
        }
      } else if (filterType === 'text' && blank) {
        api.setColumnFilter(colId, { filterType: 'text', operator: 'blank' });
      } else if (filterType === 'text' && keys.length === 1) {
        api.setColumnFilter(colId, { filterType: 'text', operator: 'equals', value: keys[0] });
      } else {
        bySet();
      }
      return;
    }

    if (action === 'select' && datum.rowIds.length > 0) {
      // One call and one `selectionChanged` event, however many rows the bar stands for
      const before = api.getSelectedNodes().map((n) => n.id);
      api.setSelectedRows(datum.rowIds);
      const after = api.getSelectedNodes();
      const unchanged =
        before.length > 0 &&
        after.length === before.length &&
        after.every((n, i) => n.id === before[i]);
      // The bar's rows were the selection already: a second click clears it
      if (unchanged) api.setSelectedRows([]);
    }
  }
}

export function createChart<TData = Record<string, unknown>>(
  container: HTMLElement,
  options: ChartOptions<TData> = {},
): ChartInstance<TData> {
  return new StramienChartCore<TData>(container, options);
}
