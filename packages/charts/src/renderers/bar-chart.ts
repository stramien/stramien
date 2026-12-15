import type { ExtractedSeries } from '../data/extract.js';
import { seriesColorVar, svgEl, truncateLabel } from '../svg-utils.js';
import {
  bindDatumInteraction,
  drawVerticalGridlines,
  type PlotFrame,
  type RendererContext,
} from './render-context.js';
import {
  axisMapper,
  axisOfSeries,
  buildValueAxes,
  drawValueAxes,
  frameValueAccess,
  hasSecondaryAxis,
  SECONDARY_AXIS_ROOM,
  type ValueAxes,
} from './value-axes.js';

/**
 * Thickness of a bar and the gap between the bars of one category, for a band of `band` px
 * holding `count` bars side by side. With many categories the bars get thinner than a pixel
 * rather than overlap their neighbours.
 */
function layoutBand(
  band: number,
  count: number,
  stacked: boolean,
  maxThickness: number,
  maxGap: number,
): { thickness: number; gap: number } {
  const group = band * 0.72;
  if (stacked || count <= 1) return { thickness: Math.min(maxThickness, group), gap: 0 };
  const gap = Math.min(maxGap, group * 0.12, group / (count * 4));
  return { thickness: Math.min(maxThickness, (group - gap * (count - 1)) / count), gap };
}

function computeValueExtents<TData>(
  series: ExtractedSeries<TData>[],
  categoryCount: number,
  stacked: boolean,
): { min: number; max: number } {
  let min = 0;
  let max = 0;
  if (stacked) {
    for (let i = 0; i < categoryCount; i++) {
      let pos = 0;
      let neg = 0;
      for (const s of series) {
        const v = s.datums[i]?.value ?? 0;
        if (v >= 0) pos += v;
        else neg += v;
      }
      if (pos > max) max = pos;
      if (neg < min) min = neg;
    }
  } else {
    for (const s of series) {
      for (const d of s.datums) {
        if (!d) continue;
        if (d.value > max) max = d.value;
        if (d.value < min) min = d.value;
      }
    }
  }
  return { min, max };
}

export function renderBarChart<TData>(ctx: RendererContext<TData>): PlotFrame | undefined {
  const isHorizontal = ctx.model.type === 'bar';
  const categories = ctx.model.categories;
  const series = ctx.visibleSeries;
  if (categories.length === 0 || series.length === 0) return undefined;

  // A bar chart has no secondary axis (`extractChartModel` puts no series on it)
  const axes = buildValueAxes(
    series,
    (list) => computeValueExtents(list, categories.length, ctx.model.stacked),
    true,
  );
  return isHorizontal ? renderHorizontalBars(ctx, axes) : renderVerticalColumns(ctx, axes);
}

function renderVerticalColumns<TData>(
  ctx: RendererContext<TData>,
  axes: ValueAxes<TData>,
): PlotFrame {
  const { svg, width, height, model, visibleSeries } = ctx;
  const categories = model.categories;
  const pad = {
    top: 14,
    right: hasSecondaryAxis(model) ? SECONDARY_AXIS_ROOM : 14,
    bottom: 32,
    left: 54,
  };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const toY = axisMapper(axes, pad.top, plotH, true);

  const gridG = svgEl('g', { class: 'st-chart-grid' });
  drawValueAxes(gridG, pad.left, plotW, axes, toY, ctx.gridlines);
  svg.appendChild(gridG);

  const bandW = plotW / categories.length;
  const stacked = model.stacked;
  const seriesCount = visibleSeries.length;
  const { thickness: barW, gap } = layoutBand(bandW, seriesCount, stacked, stacked ? 48 : 44, 4);
  const radius = Math.min(stacked ? 1.5 : 3, barW / 2);

  const barsG = svgEl('g', { class: 'st-chart-bars' });
  const labelsG = svgEl('g', { class: 'st-chart-axis-labels' });
  const maxTickLabels = Math.max(2, Math.floor(plotW / 68));
  const labelStride = Math.max(1, Math.ceil(categories.length / maxTickLabels));
  const maxChars = Math.max(4, Math.floor((bandW * labelStride) / 7));

  for (let i = 0; i < categories.length; i++) {
    const cat = categories[i]!;
    const bandX = pad.left + i * bandW;
    let posAcc = 0;
    let negAcc = 0;

    for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
      const ser = visibleSeries[sIdx]!;
      const datum = ser.datums[i];
      if (!datum) continue;
      const color = seriesColorVar(ser.colorIndex, ser.colorOverride);
      const axis = axisOfSeries(ser);
      const valToY = (v: number) => toY(v, axis);
      const zeroY = valToY(0);

      let yTop: number;
      let yBottom: number;
      if (stacked) {
        if (datum.value >= 0) {
          yBottom = valToY(posAcc);
          posAcc += datum.value;
          yTop = valToY(posAcc);
        } else {
          yTop = valToY(negAcc);
          negAcc += datum.value;
          yBottom = valToY(negAcc);
        }
      } else {
        const vY = valToY(datum.value);
        yTop = Math.min(vY, zeroY);
        yBottom = Math.max(vY, zeroY);
      }

      const barH = Math.max(datum.value === 0 ? 1 : 2, yBottom - yTop);
      const totalBarsW = stacked ? barW : seriesCount * barW + (seriesCount - 1) * gap;
      const startX = bandX + (bandW - totalBarsW) / 2;
      const x = stacked ? startX : startX + sIdx * (barW + gap);

      const rect = svgEl('rect', {
        x: x.toFixed(2),
        y: yTop.toFixed(1),
        width: barW.toFixed(2),
        height: barH.toFixed(1),
        rx: Number(radius.toFixed(2)),
        fill: color,
      });
      bindDatumInteraction(rect, datum, `${cat}, ${ser.label}: ${datum.formattedValue}`, ctx);
      barsG.appendChild(rect);

      if (ctx.dataLabels && !stacked && barW >= 18) {
        const lbl = svgEl('text', {
          x: (x + barW / 2).toFixed(1),
          y: (datum.value >= 0 ? yTop - 4 : yBottom + 11).toFixed(1),
          'text-anchor': 'middle',
          class: 'st-chart-data-label',
        });
        lbl.textContent = datum.formattedValue;
        barsG.appendChild(lbl);
      }
    }

    if (i % labelStride === 0) {
      const xLbl = svgEl('text', {
        x: (bandX + bandW / 2).toFixed(1),
        y: pad.top + plotH + 17,
        'text-anchor': 'middle',
        class: 'st-chart-tick-label',
      });
      xLbl.textContent = truncateLabel(cat, maxChars);
      labelsG.appendChild(xLbl);
    }
  }

  svg.append(barsG, labelsG);

  return {
    left: pad.left,
    top: pad.top,
    width: plotW,
    height: plotH,
    orientation: 'columns',
    categoryPos: (i) => pad.left + (i + 0.5) * bandW,
    ...frameValueAccess(axes, toY),
  };
}

function renderHorizontalBars<TData>(
  ctx: RendererContext<TData>,
  axes: ValueAxes<TData>,
): PlotFrame {
  const { scale, format: tickFmt } = axes.primary!;
  const { svg, width, height, model, visibleSeries } = ctx;
  const categories = model.categories;
  const maxCatChars = Math.min(18, Math.max(6, Math.floor((width * 0.25) / 6.8)));
  const longestCat = categories.reduce((m, c) => Math.max(m, Math.min(maxCatChars, c.length)), 4);
  const pad = {
    top: 10,
    right: 18,
    bottom: 28,
    left: Math.min(148, Math.max(58, Math.round(longestCat * 7 + 16))),
  };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const toX = axisMapper(axes, pad.left, plotW, false);
  const valToX = (v: number) => toX(v, 'primary');
  const zeroX = valToX(0);

  const gridG = svgEl('g', { class: 'st-chart-grid' });
  drawVerticalGridlines(gridG, pad.top, plotH, scale.ticks, valToX, ctx.gridlines, tickFmt);
  svg.appendChild(gridG);

  const bandH = plotH / categories.length;
  const stacked = model.stacked;
  const seriesCount = visibleSeries.length;
  const { thickness: barH, gap } = layoutBand(bandH, seriesCount, stacked, stacked ? 32 : 28, 3);
  const radius = Math.min(stacked ? 1.5 : 3, barH / 2);

  const barsG = svgEl('g', { class: 'st-chart-bars' });
  const labelsG = svgEl('g', { class: 'st-chart-axis-labels' });
  const maxLabelRows = Math.max(2, Math.floor(plotH / 16));
  const labelStride = Math.max(1, Math.ceil(categories.length / maxLabelRows));

  for (let i = 0; i < categories.length; i++) {
    const cat = categories[i]!;
    const bandY = pad.top + i * bandH;
    let posAcc = 0;
    let negAcc = 0;

    for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
      const ser = visibleSeries[sIdx]!;
      const datum = ser.datums[i];
      if (!datum) continue;
      const color = seriesColorVar(ser.colorIndex, ser.colorOverride);

      let xLeft: number;
      let xRight: number;
      if (stacked) {
        if (datum.value >= 0) {
          xLeft = valToX(posAcc);
          posAcc += datum.value;
          xRight = valToX(posAcc);
        } else {
          xRight = valToX(negAcc);
          negAcc += datum.value;
          xLeft = valToX(negAcc);
        }
      } else {
        const vX = valToX(datum.value);
        xLeft = Math.min(vX, zeroX);
        xRight = Math.max(vX, zeroX);
      }

      const barW = Math.max(datum.value === 0 ? 1 : 2, xRight - xLeft);
      const totalBarsH = stacked ? barH : seriesCount * barH + (seriesCount - 1) * gap;
      const startY = bandY + (bandH - totalBarsH) / 2;
      const y = stacked ? startY : startY + sIdx * (barH + gap);

      const rect = svgEl('rect', {
        x: xLeft.toFixed(1),
        y: y.toFixed(2),
        width: barW.toFixed(1),
        height: barH.toFixed(2),
        rx: Number(radius.toFixed(2)),
        fill: color,
      });
      bindDatumInteraction(rect, datum, `${cat}, ${ser.label}: ${datum.formattedValue}`, ctx);
      barsG.appendChild(rect);

      if (ctx.dataLabels && !stacked && barH >= 12) {
        const lbl = svgEl('text', {
          x: (datum.value >= 0 ? xRight + 5 : xLeft - 5).toFixed(1),
          y: (y + barH / 2 + 3.5).toFixed(1),
          'text-anchor': datum.value >= 0 ? 'start' : 'end',
          class: 'st-chart-data-label',
        });
        lbl.textContent = datum.formattedValue;
        barsG.appendChild(lbl);
      }
    }

    if (i % labelStride === 0) {
      const yLbl = svgEl('text', {
        x: pad.left - 8,
        y: (bandY + bandH / 2 + 3.5).toFixed(1),
        'text-anchor': 'end',
        class: 'st-chart-tick-label',
      });
      yLbl.textContent = truncateLabel(cat, maxCatChars);
      labelsG.appendChild(yLbl);
    }
  }

  svg.append(barsG, labelsG);

  return {
    left: pad.left,
    top: pad.top,
    width: plotW,
    height: plotH,
    orientation: 'rows',
    categoryPos: (i) => pad.top + (i + 0.5) * bandH,
    ...frameValueAccess(axes, toX),
  };
}
