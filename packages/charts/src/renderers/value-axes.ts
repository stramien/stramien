import type { ExtractedChartModel, ExtractedSeries } from '../data/extract.js';
import { alignedLinearScale, type LinearScale, niceLinearScale } from '../scales/nice-scale.js';
import type { ChartLocaleText, ChartValueAxis } from '../types.js';
import {
  drawHorizontalGridlineRows,
  drawValueTickLabels,
  makeAxisTickFormatter,
  type PlotFrame,
} from './render-context.js';

/**
 * The value axes of a column, line or area chart: the primary one left of the plot and, for
 * series that ask for it (`valueAxis: 'secondary'`), a second one right of it. Which series
 * may use the second axis is decided once, when the data is read (`extractChartModel`).
 */

/** Room right of the plot for the labels of the secondary axis, as much as left of it. */
export const SECONDARY_AXIS_ROOM = 54;

export function isSecondarySeries<TData>(series: ExtractedSeries<TData>): boolean {
  return series.valueAxis === 'secondary';
}

export function axisOfSeries<TData>(series: ExtractedSeries<TData>): ChartValueAxis {
  return isSecondarySeries(series) ? 'secondary' : 'primary';
}

/**
 * Whether the chart has series on the secondary axis, shown or switched off in the legend.
 * The room for that axis stays while it has them, so the plot does not jump when the legend
 * switches the last one off and on.
 */
export function hasSecondaryAxis<TData>(model: ExtractedChartModel<TData>): boolean {
  return model.series.some(isSecondarySeries);
}

/** The name of a series, with its axis when that is the secondary one. */
export function seriesAxisLabel<TData>(
  series: ExtractedSeries<TData>,
  locale: ChartLocaleText,
): string {
  return isSecondarySeries(series)
    ? locale.chartSeriesSecondaryAxis.replace('{series}', () => series.label)
    : series.label;
}

export interface ValueAxis<TData = Record<string, unknown>> {
  scale: LinearScale;
  format: (value: number) => string;
  series: ExtractedSeries<TData>[];
}

/** The axes of the series on screen; an axis none of them is on is `null`. */
export interface ValueAxes<TData = Record<string, unknown>> {
  primary: ValueAxis<TData> | null;
  secondary: ValueAxis<TData> | null;
}

/**
 * The scales of the series on screen. The secondary scale has as many ticks as the primary
 * one, so that its labels sit on the primary gridlines; with only secondary series on screen
 * it is the one scale.
 */
export function buildValueAxes<TData>(
  series: ExtractedSeries<TData>[],
  extentOf: (series: ExtractedSeries<TData>[]) => { min: number; max: number },
  anchorZero: boolean,
): ValueAxes<TData> {
  const primaryList = series.filter((s) => !isSecondarySeries(s));
  const secondaryList = series.filter(isSecondarySeries);
  const extent = (list: ExtractedSeries<TData>[]) => {
    if (list.length === 0) return null;
    const { min, max } = extentOf(list);
    return anchorZero ? { min: Math.min(min, 0), max: Math.max(max, 0) } : { min, max };
  };
  const p = extent(primaryList);
  const s = extent(secondaryList);
  if (p && s) shareZero(p, s);

  const axis = (list: ExtractedSeries<TData>[], scale: LinearScale): ValueAxis<TData> => ({
    scale,
    format: makeAxisTickFormatter(list, scale.ticks),
    series: list,
  });
  const primary = p && axis(primaryList, niceLinearScale(p.min, p.max, 5, anchorZero));
  const secondary =
    s &&
    axis(
      secondaryList,
      primary
        ? alignedLinearScale(s.min, s.max, primary.scale, anchorZero)
        : niceLinearScale(s.min, s.max, 5, anchorZero),
    );
  return { primary, secondary };
}

/**
 * When both ranges hold zero, widens the primary one so that zero is at least as far up it as
 * on the secondary one: the secondary scale can then put zero on the primary zero's gridline
 * (`alignedLinearScale`), also when only the secondary values go below zero.
 */
function shareZero(p: { min: number; max: number }, s: { min: number; max: number }): void {
  if (p.min > 0 || p.max < 0 || s.min > 0 || s.max < 0) return;
  const below = (r: { min: number; max: number }) => (r.max > r.min ? -r.min / (r.max - r.min) : 0);
  const share = below(s);
  // A secondary axis all below zero and a primary one above it cannot share a zero
  if (share <= below(p) || share >= 1 || p.max <= 0) return;
  p.min = (-share * p.max) / (1 - share);
}

/** The value-to-pixel mapping of each axis, over a plot from `start` that is `length` long. */
export function axisMapper<TData>(
  axes: ValueAxes<TData>,
  start: number,
  length: number,
  vertical: boolean,
): (value: number, axis: ChartValueAxis) => number {
  return (value, axis) => {
    const scale = (axes[axis] ?? axes.primary ?? axes.secondary)!.scale;
    const span = Math.max(1e-9, scale.max - scale.min);
    return vertical
      ? start + ((scale.max - value) / span) * length
      : start + ((value - scale.min) / span) * length;
  };
}

/**
 * Gridlines and the labels of the value axes of a column, line or area chart. The gridlines
 * follow the primary axis, or the secondary one when no primary series is on screen.
 */
export function drawValueAxes<TData>(
  parent: SVGGElement,
  plotLeft: number,
  plotWidth: number,
  axes: ValueAxes<TData>,
  toY: (value: number, axis: ChartValueAxis) => number,
  showGridlines: boolean,
): void {
  const grid: ChartValueAxis = axes.primary ? 'primary' : 'secondary';
  const gridTicks = axes[grid]?.scale.ticks ?? [];
  drawHorizontalGridlineRows(
    parent,
    plotLeft,
    plotWidth,
    gridTicks,
    (v) => toY(v, grid),
    showGridlines,
  );
  if (axes.primary) {
    const { scale, format } = axes.primary;
    const y = (v: number) => toY(v, 'primary');
    drawValueTickLabels(
      parent,
      plotLeft - 8,
      'end',
      scale.ticks,
      y,
      format,
      'st-chart-tick-label-primary',
    );
  }
  if (axes.secondary) {
    const { scale, format } = axes.secondary;
    const y = (v: number) => toY(v, 'secondary');
    const x = plotLeft + plotWidth + 8;
    drawValueTickLabels(
      parent,
      x,
      'start',
      scale.ticks,
      y,
      format,
      'st-chart-tick-label-secondary',
    );
  }
}

/** The `valuePos` and `valueText` of a `PlotFrame` for these axes. */
export function frameValueAccess<TData>(
  axes: ValueAxes<TData>,
  toPos: (value: number, axis: ChartValueAxis) => number,
): Pick<PlotFrame, 'valuePos' | 'valueText'> {
  return {
    valuePos: (value, axis) => {
      const scale = axes[axis]?.scale;
      if (!scale || !Number.isFinite(value) || value < scale.min || value > scale.max) return null;
      return toPos(value, axis);
    },
    valueText: (value, axis) => {
      const formatter = axes[axis]?.series[0]?.formatter;
      return formatter ? formatter(value) : String(value);
    },
  };
}
