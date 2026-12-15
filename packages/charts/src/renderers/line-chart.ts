import type { ExtractedSeries } from '../data/extract.js';
import { seriesColorVar, seriesDashArray, svgEl, truncateLabel } from '../svg-utils.js';
import { bindDatumInteraction, type PlotFrame, type RendererContext } from './render-context.js';
import {
  axisMapper,
  axisOfSeries,
  buildValueAxes,
  drawValueAxes,
  frameValueAccess,
  hasSecondaryAxis,
  SECONDARY_AXIS_ROOM,
} from './value-axes.js';

/**
 * Lowest and highest value of `series`. Stacked, the tops of the positive stacks and the
 * bottoms of the negative ones, as in a stacked column.
 */
function lineExtents<TData>(
  series: ExtractedSeries<TData>[],
  categoryCount: number,
  stacked: boolean,
): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  if (stacked) {
    min = 0;
    max = 0;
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
    return { min, max };
  }
  for (const s of series) {
    for (const d of s.datums) {
      if (!d) continue;
      if (d.value < min) min = d.value;
      if (d.value > max) max = d.value;
    }
  }
  return { min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 0 };
}

export function renderLineChart<TData>(ctx: RendererContext<TData>): PlotFrame | undefined {
  const { svg, width, height, model, visibleSeries } = ctx;
  const categories = model.categories;
  if (categories.length === 0 || visibleSeries.length === 0) return undefined;

  const isArea = model.type === 'area';
  const stacked = model.stacked && isArea;

  const axes = buildValueAxes(
    visibleSeries,
    (list) => lineExtents(list, categories.length, stacked),
    isArea,
  );

  const pad = {
    top: 14,
    right: hasSecondaryAxis(model) ? SECONDARY_AXIS_ROOM : 16,
    bottom: 32,
    left: 54,
  };
  const plotW = Math.max(40, width - pad.left - pad.right);
  const plotH = Math.max(40, height - pad.top - pad.bottom);

  const toY = axisMapper(axes, pad.top, plotH, true);
  /** Where an area of a series on `axis` closes: at zero, or the axis's end nearest to it. */
  const baselineOf = (axis: 'primary' | 'secondary') => {
    const scale = (axes[axis] ?? axes.primary ?? axes.secondary)!.scale;
    return toY(Math.max(scale.min, Math.min(scale.max, 0)), axis);
  };
  const stepX = categories.length > 1 ? plotW / (categories.length - 1) : 0;
  const idxToX = (i: number) =>
    categories.length > 1 ? pad.left + i * stepX : pad.left + plotW / 2;

  const gridG = svgEl('g', { class: 'st-chart-grid' });
  drawValueAxes(gridG, pad.left, plotW, axes, toY, ctx.gridlines);
  svg.appendChild(gridG);

  const areasG = svgEl('g', { class: 'st-chart-areas' });
  const linesG = svgEl('g', { class: 'st-chart-lines' });
  const pointsG = svgEl('g', { class: 'st-chart-points' });

  // The top of the positive stack and the bottom of the negative stack of each category
  const posAcc = new Array<number>(categories.length).fill(0);
  const negAcc = new Array<number>(categories.length).fill(0);
  const showAllDots = categories.length <= 45;

  for (const ser of visibleSeries) {
    const axis = axisOfSeries(ser);
    const valToY = (v: number) => toY(v, axis);
    const baselineY = baselineOf(axis);
    const color = seriesColorVar(ser.colorIndex, ser.colorOverride);
    // Line series 2 on are dashed, by colour slot so that hiding a series keeps the others' patterns
    const dash = isArea ? undefined : seriesDashArray(ser.colorIndex);
    const segments: Array<Array<{ x: number; y: number; lowerY: number; datumIdx: number }>> = [];
    let current: Array<{ x: number; y: number; lowerY: number; datumIdx: number }> = [];

    for (let i = 0; i < categories.length; i++) {
      const datum = ser.datums[i];
      if (!datum) {
        if (current.length > 0) {
          segments.push(current);
          current = [];
        }
        continue;
      }
      const x = idxToX(i);
      let val = datum.value;
      let lowerY = baselineY;
      if (stacked) {
        const acc = datum.value >= 0 ? posAcc : negAcc;
        lowerY = valToY(acc[i]!);
        val = acc[i]! + datum.value;
        acc[i] = val;
      }
      current.push({ x, y: valToY(val), lowerY, datumIdx: i });
    }
    if (current.length > 0) segments.push(current);

    for (const seg of segments) {
      if (isArea && seg.length > 1) {
        const topLine = seg
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ');
        const bottomLine = [...seg]
          .reverse()
          .map((p) => `L${p.x.toFixed(1)} ${p.lowerY.toFixed(1)}`)
          .join(' ');
        areasG.appendChild(
          svgEl('path', {
            d: `${topLine} ${bottomLine} Z`,
            fill: color,
            'fill-opacity': stacked ? '0.28' : '0.16',
          }),
        );
      }

      if (seg.length > 1) {
        const lineD = seg
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ');
        const path = svgEl('path', {
          d: lineD,
          fill: 'none',
          stroke: color,
          'stroke-width': '2',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        });
        if (dash) path.setAttribute('stroke-dasharray', dash);
        linesG.appendChild(path);
      }

      for (const pt of seg) {
        const datum = ser.datums[pt.datumIdx]!;
        const cat = categories[pt.datumIdx]!;
        const dot = svgEl('circle', {
          cx: pt.x.toFixed(1),
          cy: pt.y.toFixed(1),
          r: showAllDots || seg.length === 1 ? '3.5' : '4',
          fill: color,
          class:
            showAllDots || seg.length === 1
              ? 'st-chart-point'
              : 'st-chart-point st-chart-point-hover',
        });
        bindDatumInteraction(dot, datum, `${cat}, ${ser.label}: ${datum.formattedValue}`, ctx);
        pointsG.appendChild(dot);
      }
    }
  }

  const labelsG = svgEl('g', { class: 'st-chart-axis-labels' });
  const maxTickLabels = Math.max(2, Math.floor(plotW / 72));
  const labelStride = Math.max(1, Math.ceil(categories.length / maxTickLabels));
  const maxChars = Math.max(5, Math.floor(plotW / Math.min(categories.length, maxTickLabels) / 7));

  for (let i = 0; i < categories.length; i++) {
    if (i % labelStride !== 0 && i !== categories.length - 1) continue;
    // Avoid overlapping the last label with the previous strided label
    if (
      i === categories.length - 1 &&
      i % labelStride !== 0 &&
      (categories.length - 1) % labelStride < labelStride * 0.45
    ) {
      continue;
    }
    const lbl = svgEl('text', {
      x: idxToX(i).toFixed(1),
      y: pad.top + plotH + 17,
      'text-anchor': i === 0 ? 'start' : i === categories.length - 1 ? 'end' : 'middle',
      class: 'st-chart-tick-label',
    });
    lbl.textContent = truncateLabel(categories[i]!, maxChars);
    labelsG.appendChild(lbl);
  }

  svg.append(areasG, linesG, pointsG, labelsG);

  return {
    left: pad.left,
    top: pad.top,
    width: plotW,
    height: plotH,
    orientation: 'columns',
    categoryPos: idxToX,
    ...frameValueAccess(axes, toY),
  };
}
