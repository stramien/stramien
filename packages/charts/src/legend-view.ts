import type { ExtractedChartModel } from './data/extract.js';
import { seriesAxisLabel } from './renderers/value-axes.js';
import {
  LEGEND_LINE_SAMPLE,
  seriesColorVar,
  seriesDashArray,
  sliceColorVar,
  svgEl,
} from './svg-utils.js';
import type { ChartDatum, ChartLocaleText } from './types.js';

/** What the legend needs from its chart. */
export interface LegendContext<TData> {
  el: HTMLDivElement;
  /** The `legend` option: `undefined` shows it for several series and for pies. */
  show: boolean | undefined;
  /** The series switched off in the legend, by id; the legend adds and removes them. */
  hiddenSeries: Set<string>;
  /** What a click on each item does, by its button; the chart's one listener runs it. */
  actions: WeakMap<Element, (event: MouseEvent) => void>;
  /** Whether a click on a slice filters or selects rows, so that its legend item does too. */
  slicesClickable: boolean;
  locale: ChartLocaleText;
  /** Draws the chart again, after a series was switched off or on. */
  redraw: () => void;
  activate: (datum: ChartDatum<TData>, event: MouseEvent) => void;
}

/**
 * The legend of a chart: a button per series, which switches it off and on, or per slice of a
 * pie or donut, which filters or selects as a click on the slice does. A series on the
 * secondary value axis says so in its item.
 */
export function renderLegend<TData>(
  model: ExtractedChartModel<TData>,
  ctx: LegendContext<TData>,
): void {
  const { el: legendEl, hiddenSeries } = ctx;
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
        label: seriesAxisLabel(s, ctx.locale),
        color: seriesColorVar(s.colorIndex, s.colorOverride),
        // A line sample with the series' dash pattern, so the legend matches lines by more than colour
        dash: model.type === 'line' ? (seriesDashArray(s.colorIndex) ?? '') : undefined,
        toggleable: model.series.length > 1,
        datum: undefined,
        active: false,
      }));

  const showLegend = ctx.show !== undefined ? ctx.show : items.length > 1 || isPie;

  if (!showLegend || items.length === 0 || model.isEmpty) {
    legendEl.hidden = true;
    legendEl.replaceChildren();
    return;
  }

  // The items are made again: the one that has focus (a series just switched off or on
  // from the keyboard) gets it back
  const root = legendEl.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement;
  const focusedId =
    active instanceof HTMLElement && legendEl.contains(active) ? active.dataset.stItem : undefined;

  legendEl.hidden = false;
  legendEl.replaceChildren();

  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-chart-legend-item';
    btn.dataset.stColor = item.color;
    btn.dataset.stItem = item.id;
    if (item.toggleable && hiddenSeries.has(item.id)) {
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
      ctx.actions.set(btn, () => {
        if (hiddenSeries.has(item.id)) hiddenSeries.delete(item.id);
        else if (items.length - hiddenSeries.size > 1) hiddenSeries.add(item.id);
        ctx.redraw();
      });
    } else {
      btn.disabled = !isPie || !ctx.slicesClickable;
      if (!btn.disabled) {
        ctx.actions.set(btn, (e) => {
          if (item.datum) ctx.activate(item.datum, e);
        });
      }
    }

    legendEl.appendChild(btn);
    if (item.id === focusedId) btn.focus({ preventScroll: true });
  }
}
