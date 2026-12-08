import { sliceColorVar, svgEl } from '../svg-utils.js';
import { bindDatumInteraction, type RendererContext } from './render-context.js';

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number): [number, number] {
  return [cx + r * Math.cos(angleRad), cy + r * Math.sin(angleRad)];
}

function buildArcPath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const [x1, y1] = polarToCartesian(cx, cy, outerR, startAngle);
  const [x2, y2] = polarToCartesian(cx, cy, outerR, endAngle);
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0;
  if (innerR <= 0) {
    return [
      `M ${cx.toFixed(2)} ${cy.toFixed(2)}`,
      `L ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      `A ${outerR.toFixed(2)} ${outerR.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      'Z',
    ].join(' ');
  }
  const [ix1, iy1] = polarToCartesian(cx, cy, innerR, endAngle);
  const [ix2, iy2] = polarToCartesian(cx, cy, innerR, startAngle);
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR.toFixed(2)} ${outerR.toFixed(2)} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${innerR.toFixed(2)} ${innerR.toFixed(2)} 0 ${largeArc} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function renderPieChart<TData>(ctx: RendererContext<TData>): void {
  const { svg, width, height, model, visibleSeries, locale } = ctx;
  const ser = visibleSeries[0];
  if (!ser) return;
  const datums = ser.datums.filter((d): d is NonNullable<typeof d> => Boolean(d && d.value > 0));
  if (datums.length === 0) return;

  const isDonut = model.type === 'donut';
  const cx = width / 2;
  const cy = height / 2;
  const outerR = Math.max(24, Math.min(width, height) / 2 - 14);
  const innerR = isDonut ? outerR * 0.58 : 0;

  const total = datums.reduce((acc, d) => acc + d.value, 0);
  if (total <= 0) return;

  const group = svgEl('g', { class: 'st-chart-slices' });
  let angle = -Math.PI / 2;

  for (let i = 0; i < datums.length; i++) {
    const datum = datums[i]!;
    const share = datum.value / total;
    const sweep = share * Math.PI * 2;
    const color = sliceColorVar(i, datum.isOther);
    const pctText = `${(share * 100).toFixed(1)}%`;
    const aria = `${datum.category}: ${datum.formattedValue} (${pctText})`;

    let shape: SVGElement;
    // An SVG A arc from 0 to 2*PI has identical start/end points and draws nothing; draw a ring/circle instead
    if (sweep >= Math.PI * 2 - 1e-4) {
      if (isDonut) {
        const ringR = (outerR + innerR) / 2;
        shape = svgEl('circle', {
          cx: cx.toFixed(2),
          cy: cy.toFixed(2),
          r: ringR.toFixed(2),
          fill: 'none',
          stroke: color,
          'stroke-width': (outerR - innerR).toFixed(2),
        });
      } else {
        shape = svgEl('circle', {
          class: 'st-chart-slice',
          cx: cx.toFixed(2),
          cy: cy.toFixed(2),
          r: outerR.toFixed(2),
          fill: color,
        });
      }
    } else {
      shape = svgEl('path', {
        d: buildArcPath(cx, cy, outerR, innerR, angle, angle + sweep),
        fill: color,
        class: 'st-chart-slice',
      });
    }

    bindDatumInteraction(shape, datum, aria, ctx);
    group.appendChild(shape);
    angle += sweep;
  }

  svg.appendChild(group);

  if (isDonut && innerR >= 30) {
    const centerG = svgEl('g', { class: 'st-chart-donut-center', 'pointer-events': 'none' });
    const valueEl = svgEl('text', {
      x: cx.toFixed(1),
      y: (cy - 2).toFixed(1),
      'text-anchor': 'middle',
      class: 'st-chart-donut-total',
    });
    valueEl.textContent = ser.formatter(total);
    const labelEl = svgEl('text', {
      x: cx.toFixed(1),
      y: (cy + 14).toFixed(1),
      'text-anchor': 'middle',
      class: 'st-chart-donut-label',
    });
    labelEl.textContent = locale.chartTotal;
    centerG.append(valueEl, labelEl);
    svg.appendChild(centerG);
  }
}
