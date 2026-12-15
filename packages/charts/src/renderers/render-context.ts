import type { ExtractedChartModel, ExtractedSeries } from '../data/extract.js';
import { formatAxisTick } from '../scales/nice-scale.js';
import { svgEl } from '../svg-utils.js';
import type { ChartDatum, ChartLocaleText } from '../types.js';

export interface RendererContext<TData = Record<string, unknown>> {
  svg: SVGSVGElement;
  width: number;
  height: number;
  model: ExtractedChartModel<TData>;
  visibleSeries: ExtractedSeries<TData>[];
  locale: ChartLocaleText;
  gridlines: boolean;
  dataLabels: boolean;
  interactive: boolean;
  /**
   * The datum of each point drawn, by its element. The chart handles pointer, focus, click and
   * key events once for all points and finds the datum of the event target here.
   */
  datums: WeakMap<Element, ChartDatum<TData>>;
}

/**
 * Where a chart of categories drew its plot, for what is drawn over it (reference lines).
 * `'columns'`: the categories run left to right (column, line, area); `'rows'`: top to
 * bottom (bar).
 */
export interface PlotFrame {
  left: number;
  top: number;
  width: number;
  height: number;
  orientation: 'columns' | 'rows';
  /** The position of category `index` along the category axis; between two for a fraction. */
  categoryPos: (index: number) => number;
  /**
   * The position of `value` along the value axis `axis`, or `null` when the chart has no such
   * axis or the value is outside it.
   */
  valuePos: (value: number, axis: 'primary' | 'secondary') => number | null;
  /** `value` as the values of axis `axis` are written, for screen readers. */
  valueText: (value: number, axis: 'primary' | 'secondary') => string;
}

/**
 * Makes `el` a point of the chart: its role, label, place in the keyboard order and filter
 * state, and its datum in `ctx.datums`. It adds no listeners: the chart has one of each for
 * all points.
 */
export function bindDatumInteraction<TData>(
  el: SVGElement,
  datum: ChartDatum<TData>,
  ariaLabel: string,
  ctx: RendererContext<TData>,
): void {
  // One point of a chart is in the tab order (the chart sets which); arrow keys reach the rest
  el.setAttribute('tabindex', '-1');
  el.setAttribute('role', 'graphics-symbol');
  el.setAttribute('aria-label', ariaLabel);
  // Tells the points apart across drawings, so that focus can return to the same one
  // (The "Other" slice of a pie apart from a real category with the same text)
  el.dataset.stKey = `${datum.seriesId}|${datum.category}|${datum.xValue ?? ''}|${datum.yValue ?? ''}${datum.isOther ? '|other' : ''}`;
  el.classList.add('st-chart-datum');
  if (ctx.interactive) el.classList.add('st-chart-datum-clickable');

  if (ctx.model.hasFilterSelection) {
    const active = !datum.isOther && ctx.model.activeCategories.has(datum.category);
    el.classList.toggle('is-active', active);
    el.classList.toggle('is-dimmed', !active);
  }

  ctx.datums.set(el, datum);
}

/**
 * The slices after a slice are drawn over its edge, so an outline on the slice itself is half
 * hidden. A copy of its shape on top of them, for the eye only, shows focus all round.
 */
export function showSliceFocusRing(slice: SVGElement): void {
  let keyboard = true;
  try {
    keyboard = slice.matches(':focus-visible');
  } catch {
    // A browser without :focus-visible shows the ring for every focus
  }
  const parent = slice.parentNode;
  if (!keyboard || !parent) return;
  parent.querySelector('.st-chart-focus-ring')?.remove();
  const ring = slice.cloneNode(false) as SVGElement;
  for (const attr of ['tabindex', 'role', 'aria-label', 'data-st-key', 'fill', 'stroke']) {
    ring.removeAttribute(attr);
  }
  ring.setAttribute('class', 'st-chart-focus-ring');
  ring.setAttribute('aria-hidden', 'true');
  parent.appendChild(ring);
}

/** Takes away the ring `showSliceFocusRing` drew for `slice`, if there is one. */
export function hideSliceFocusRing(slice: SVGElement): void {
  slice.parentNode?.querySelector('.st-chart-focus-ring')?.remove();
}

/** Longest axis label taken from a series format; a longer one would not fit beside the plot. */
const MAX_FORMATTED_TICK_CHARS = 8;

/**
 * The text of the values on an axis, one way for the whole axis. When all series format the
 * ticks the same way (one series, or several columns in the same currency or unit) the axis
 * shows that, as tooltips do, unless it is too long for the room beside the plot. Else short
 * plain numbers.
 */
export function makeAxisTickFormatter<TData>(
  series: ExtractedSeries<TData>[],
  ticks: number[],
): (value: number) => string {
  return axisFormatterOf(
    series.map((s) => s.formatter),
    ticks,
  );
}

/** As `makeAxisTickFormatter`, for the formats of the values on one axis. */
export function axisFormatterOf(
  formatters: Array<(value: number) => string>,
  ticks: number[],
): (value: number) => string {
  const first = formatters[0];
  if (!first) return formatAxisTick;
  let small = true;
  let short = true;
  for (const tick of ticks) {
    const text = first(tick);
    if (formatters.some((f) => f !== first && f(tick) !== text)) return formatAxisTick;
    if (Math.abs(tick) >= 10_000) small = false;
    if (text.length > MAX_FORMATTED_TICK_CHARS) short = false;
  }
  return small || short ? first : formatAxisTick;
}

export function drawHorizontalGridlines(
  parent: SVGGElement,
  plotLeft: number,
  plotWidth: number,
  ticks: number[],
  valueToY: (val: number) => number,
  showGridlines: boolean,
  tickFormatter: (v: number) => string = formatAxisTick,
): void {
  drawHorizontalGridlineRows(parent, plotLeft, plotWidth, ticks, valueToY, showGridlines);
  drawValueTickLabels(parent, plotLeft - 8, 'end', ticks, valueToY, tickFormatter);
}

/** The lines of `drawHorizontalGridlines`: one per tick, and the zero line always. */
export function drawHorizontalGridlineRows(
  parent: SVGGElement,
  plotLeft: number,
  plotWidth: number,
  ticks: number[],
  valueToY: (val: number) => number,
  showGridlines: boolean,
): void {
  for (const t of ticks) {
    const y = valueToY(t);
    const isZero = t === 0;
    if (!showGridlines && !isZero) continue;
    parent.appendChild(
      svgEl('line', {
        x1: plotLeft,
        y1: y,
        x2: plotLeft + plotWidth,
        y2: y,
        class: isZero ? 'st-chart-axis-line' : 'st-chart-gridline',
      }),
    );
  }
}

/** The labels of a vertical value axis, one per tick, at `x` on the side `anchor` says. */
export function drawValueTickLabels(
  parent: SVGGElement,
  x: number,
  anchor: 'start' | 'end',
  ticks: number[],
  valueToY: (val: number) => number,
  tickFormatter: (v: number) => string,
  extraClass?: string,
): void {
  for (const t of ticks) {
    const label = svgEl('text', {
      x,
      y: valueToY(t) + 3.5,
      'text-anchor': anchor,
      class: extraClass ? `st-chart-tick-label ${extraClass}` : 'st-chart-tick-label',
    });
    label.textContent = tickFormatter(t);
    parent.appendChild(label);
  }
}

export function drawVerticalGridlines(
  parent: SVGGElement,
  plotTop: number,
  plotHeight: number,
  ticks: number[],
  valueToX: (val: number) => number,
  showGridlines: boolean,
  tickFormatter: (v: number) => string = formatAxisTick,
): void {
  for (const t of ticks) {
    const x = valueToX(t);
    const isZero = t === 0;
    if (showGridlines || isZero) {
      parent.appendChild(
        svgEl('line', {
          x1: x,
          y1: plotTop,
          x2: x,
          y2: plotTop + plotHeight,
          class: isZero ? 'st-chart-axis-line' : 'st-chart-gridline',
        }),
      );
    }
    const label = svgEl('text', {
      x,
      y: plotTop + plotHeight + 16,
      'text-anchor': 'middle',
      class: 'st-chart-tick-label',
    });
    label.textContent = tickFormatter(t);
    parent.appendChild(label);
  }
}
