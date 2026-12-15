import { svgEl } from '../svg-utils.js';
import type { ChartReferenceLine } from '../types.js';
import { renderBarChart } from './bar-chart.js';
import { renderLineChart } from './line-chart.js';
import { renderPieChart } from './pie-chart.js';
import { describeReferenceLines, drawReferenceLines } from './reference-lines.js';
import type { PlotFrame, RendererContext } from './render-context.js';
import { renderScatterChart } from './scatter-chart.js';
import { isSecondarySeries, seriesAxisLabel } from './value-axes.js';

/**
 * Draws the chart of `ctx.model` into `ctx.svg`: the series, the reference lines over them,
 * and a description of what the drawing shows beyond its points (which series is on the right
 * axis, where the reference lines are) for screen readers.
 */
export function drawChart<TData>(
  ctx: RendererContext<TData>,
  referenceLines: ChartReferenceLine[] | undefined,
): void {
  const { model } = ctx;
  let frame: PlotFrame | undefined;
  if (model.type === 'column' || model.type === 'bar') {
    frame = renderBarChart(ctx);
  } else if (model.type === 'line' || model.type === 'area') {
    frame = renderLineChart(ctx);
  } else if (model.type === 'pie' || model.type === 'donut') {
    renderPieChart(ctx);
  } else if (model.type === 'scatter') {
    renderScatterChart(ctx);
  }

  const drawn = frame ? drawReferenceLines(ctx.svg, frame, model, referenceLines) : [];
  const sentences = [
    ...ctx.visibleSeries.filter(isSecondarySeries).map((s) => seriesAxisLabel(s, ctx.locale)),
    ...describeReferenceLines(drawn, ctx.locale),
  ];
  if (sentences.length === 0) return;
  const desc = svgEl('desc');
  desc.textContent = sentences.map((s) => `${s}.`).join(' ');
  ctx.svg.insertBefore(desc, ctx.svg.firstChild);
}
