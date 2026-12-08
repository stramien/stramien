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
  onHoverDatum: (
    datum: ChartDatum<TData> | null,
    clientX?: number,
    clientY?: number,
    anchorEl?: Element,
  ) => void;
  onActivateDatum: (datum: ChartDatum<TData>, event: MouseEvent | KeyboardEvent) => void;
}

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

  el.addEventListener('pointerenter', (e) => {
    ctx.onHoverDatum(datum, e.clientX, e.clientY, el);
  });
  el.addEventListener('pointermove', (e) => {
    ctx.onHoverDatum(datum, e.clientX, e.clientY, el);
  });
  el.addEventListener('pointerleave', () => {
    ctx.onHoverDatum(null);
  });
  el.addEventListener('focus', () => {
    ctx.onHoverDatum(datum, undefined, undefined, el);
    if (el.classList.contains('st-chart-slice')) showSliceFocusRing(el);
  });
  el.addEventListener('blur', () => {
    ctx.onHoverDatum(null);
    el.parentNode?.querySelector('.st-chart-focus-ring')?.remove();
  });
  el.addEventListener('click', (e) => {
    ctx.onActivateDatum(datum, e);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      ctx.onActivateDatum(datum, e);
    }
  });
}

/**
 * The slices after a slice are drawn over its edge, so an outline on the slice itself is half
 * hidden. A copy of its shape on top of them, for the eye only, shows focus all round.
 */
function showSliceFocusRing(slice: SVGElement): void {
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
  for (const t of ticks) {
    const y = valueToY(t);
    const isZero = t === 0;
    if (showGridlines || isZero) {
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
    const label = svgEl('text', {
      x: plotLeft - 8,
      y: y + 3.5,
      'text-anchor': 'end',
      class: 'st-chart-tick-label',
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
