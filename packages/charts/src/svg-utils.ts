export const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

export function truncateLabel(text: string, maxChars: number): string {
  if (maxChars <= 1) return text.slice(0, 1);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}

/** The number of series colours, `--st-chart-1` to `--st-chart-8`. */
export const CHART_PALETTE_SIZE = 8;

/** The neutral colour of the pie's "Other" slice. No fallback value: the export legend reads the name. */
export const OTHER_COLOR_VAR = 'var(--st-chart-other)';

export function seriesColorVar(index: number, override?: string): string {
  if (override) return override;
  const slot = (index % CHART_PALETTE_SIZE) + 1;
  return `var(--st-chart-${slot})`;
}

/** The colour of a pie or donut slice: by position, and neutral for "Other". */
export function sliceColorVar(index: number, isOther: boolean | undefined): string {
  return isOther ? OTHER_COLOR_VAR : seriesColorVar(index);
}

/**
 * Dash patterns of line series, by colour slot, so that lines differ in more than colour.
 * Series 1 is solid. The gaps allow for the round line caps, which reach 1px into each gap.
 */
const LINE_DASH_PATTERNS = [
  '',
  '7 5',
  '1 5',
  '9 5 1 5',
  '14 6',
  '1 5 1 5 7 5',
  '4 4',
  '12 4 4 4',
] as const;

/**
 * Width of the line sample in the legend of a line chart. Its line is 2px shorter, and every dash
 * pattern repeats within that length, so the sample shows the whole pattern.
 */
export const LEGEND_LINE_SAMPLE = 26;

/** The `stroke-dasharray` of a line series, or `undefined` for a solid line. */
export function seriesDashArray(index: number): string | undefined {
  return LINE_DASH_PATTERNS[index % LINE_DASH_PATTERNS.length] || undefined;
}

/** Paint of shapes and text that the page's CSS (classes, theme tokens) decides. */
const EXPORTED_PAINT_PROPS = ['fill', 'fill-opacity', 'opacity'] as const;
const EXPORTED_STROKE_PROPS = [
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
] as const;
const EXPORTED_TEXT_PROPS = [
  'font-family',
  'font-size',
  'font-weight',
  'font-variant-numeric',
] as const;
/** Values a standalone SVG has anyway: writing them out would only make the file bigger. */
const EXPORT_DEFAULTS: Record<string, string> = {
  'fill-opacity': '1',
  opacity: '1',
  'stroke-width': '1px',
  'stroke-dasharray': 'none',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-opacity': '1',
  'font-weight': '400',
  'font-variant-numeric': 'normal',
};

/** The colour actually painted behind `el`: its own background or the nearest ancestor's. */
function resolveBackgroundColor(el: Element | null): string {
  for (let cur = el; cur; cur = cur.parentElement) {
    const bg = getComputedStyle(cur).backgroundColor;
    if (bg && bg !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return '#ffffff';
}

/**
 * Copies the chart's SVG with its look written into the copy, so that the exported `.svg`
 * (or the `.png` drawn from it) looks the same outside the page: the styles that come from
 * CSS classes, `var(--...)` references and `light-dark()` colours, all as the browser
 * computed them for the theme on screen, and the background the chart sits on.
 */
export function serializeInlinedSvg(svg: SVGSVGElement, styleSource: HTMLElement): string {
  return new XMLSerializer().serializeToString(inlineSvgClone(svg, styleSource));
}

/** A line of text of the chart that sits outside its SVG on the page. */
export interface ExportText {
  text: string;
  /** The element that shows it on the page: the export takes its font and colour. */
  el: HTMLElement;
  fontSize: number;
  fontWeight: number;
}

export interface ExportLegendItem {
  label: string;
  /** The colour as the chart has it, which may be a `var(--...)`. */
  color: string;
  /** Set for a line series: its `stroke-dasharray`, `''` when solid. The swatch is then a line. */
  dash?: string;
  /** The item on the page, for its measured width and the colour as computed. */
  el: HTMLElement | null;
}

export interface ExportParts {
  title?: ExportText;
  subtitle?: ExportText;
  note?: ExportText;
  legend?: { items: ExportLegendItem[]; fontSize: number };
}

const EXPORT_PAD_X = 12;
const LEGEND_SWATCH = 9;
const LEGEND_ROW = 18;

/**
 * The chart as one image: the plot with what the page shows around it (title, subtitle, the
 * note of a sampled chart and the legend), so that an exported chart still says what it shows.
 * Without any of those the image is the plot alone.
 */
export function buildExportSvg(
  svg: SVGSVGElement,
  styleSource: HTMLElement,
  parts: ExportParts,
): { markup: string; width: number; height: number } {
  const plot = inlineSvgClone(svg, styleSource);
  const width = Number(svg.getAttribute('width')) || 560;
  const plotHeight = Number(svg.getAttribute('height')) || 240;
  const legendItems = parts.legend?.items ?? [];
  if (!parts.title && !parts.subtitle && !parts.note && legendItems.length === 0) {
    return { markup: new XMLSerializer().serializeToString(plot), width, height: plotHeight };
  }

  const canCompute = typeof getComputedStyle === 'function';
  const rootStyle = canCompute ? getComputedStyle(styleSource) : null;
  const colorOf = (el: Element | null, prop: string, fallback: string): string => {
    const val = el && canCompute ? getComputedStyle(el).getPropertyValue(prop).trim() : '';
    return val && !val.includes('var(') && !val.includes('light-dark(') ? val : fallback;
  };
  const textColor = colorOf(styleSource, 'color', '#1f2937');

  // The plot keeps its own coordinates, in a group below the head
  const background = plot.firstElementChild!;
  const plotGroup = svgEl('g');
  while (background.nextSibling) plotGroup.appendChild(background.nextSibling);
  const above: SVGElement[] = [];
  const below: SVGElement[] = [];

  let y = 0;
  const addLine = (line: ExportText, into: SVGElement[], gapBefore: number) => {
    y += gapBefore;
    const text = svgEl('text', { x: EXPORT_PAD_X, y: (y + line.fontSize).toFixed(1) });
    text.textContent = line.text;
    text.style.setProperty('font-size', `${line.fontSize}px`);
    if (line.fontWeight !== 400) text.style.setProperty('font-weight', String(line.fontWeight));
    text.style.setProperty('fill', colorOf(line.el, 'color', textColor));
    into.push(text);
    y += line.fontSize * 1.35;
  };
  if (parts.title) addLine(parts.title, above, 10);
  if (parts.subtitle) addLine(parts.subtitle, above, parts.title ? 2 : 10);
  if (above.length > 0) y += 8;
  plotGroup.setAttribute('transform', `translate(0 ${y.toFixed(1)})`);
  y += plotHeight;
  if (parts.note) addLine(parts.note, below, 4);

  if (parts.legend && legendItems.length > 0) {
    const fontSize = parts.legend.fontSize;
    y += 8;
    let x = EXPORT_PAD_X;
    for (const item of legendItems) {
      // The width as the page drew it; an estimate where nothing is laid out
      const measured = item.el?.getBoundingClientRect().width ?? 0;
      const swatchWidth = item.dash === undefined ? LEGEND_SWATCH : LEGEND_LINE_SAMPLE;
      const itemWidth =
        measured > 0 ? measured : swatchWidth + 6 + item.label.length * fontSize * 0.58 + 16;
      if (x > EXPORT_PAD_X && x + itemWidth > width - EXPORT_PAD_X) {
        x = EXPORT_PAD_X;
        y += LEGEND_ROW;
      }
      const swatchEl = item.el?.querySelector('.st-chart-legend-swatch') ?? null;
      const rawColor = item.color.includes('var(')
        ? (rootStyle?.getPropertyValue(item.color.replace(/^var\(|\)$/g, '').trim()).trim() ?? '')
        : item.color;
      let swatch: SVGElement;
      if (item.dash === undefined) {
        swatch = svgEl('rect', {
          x: x.toFixed(1),
          y: (y + (LEGEND_ROW - LEGEND_SWATCH) / 2).toFixed(1),
          width: LEGEND_SWATCH,
          height: LEGEND_SWATCH,
          rx: 2,
        });
        swatch.style.setProperty('fill', colorOf(swatchEl, 'background-color', rawColor || '#888'));
      } else {
        // A line series: the same dashed line sample as the legend on the page
        swatch = svgEl('line', {
          x1: (x + 1).toFixed(1),
          y1: (y + LEGEND_ROW / 2).toFixed(1),
          x2: (x + LEGEND_LINE_SAMPLE - 1).toFixed(1),
          y2: (y + LEGEND_ROW / 2).toFixed(1),
          'stroke-width': 2,
          'stroke-linecap': 'round',
        });
        if (item.dash) swatch.setAttribute('stroke-dasharray', item.dash);
        swatch.style.setProperty('stroke', colorOf(swatchEl, 'color', rawColor || '#888'));
      }
      const text = svgEl('text', {
        x: (x + swatchWidth + 6).toFixed(1),
        y: (y + LEGEND_ROW / 2 + fontSize * 0.36).toFixed(1),
      });
      text.textContent = item.label;
      text.style.setProperty('font-size', `${fontSize}px`);
      text.style.setProperty('fill', colorOf(item.el, 'color', textColor));
      below.push(swatch, text);
      x += itemWidth + 6;
    }
    y += LEGEND_ROW;
  }
  y += 10;

  const height = Math.ceil(y);
  plot.setAttribute('viewBox', `0 0 ${width} ${height}`);
  plot.setAttribute('height', String(height));
  plot.append(...above, plotGroup, ...below);
  return { markup: new XMLSerializer().serializeToString(plot), width, height };
}

function inlineSvgClone(svg: SVGSVGElement, styleSource: HTMLElement): SVGSVGElement {
  // No `xmlns` attribute by hand: XMLSerializer writes the namespace of the root itself, and
  // a second one makes the file invalid XML in serializers that follow the spec to the letter
  const clone = svg.cloneNode(true) as SVGSVGElement;

  const canCompute = typeof getComputedStyle === 'function';
  const computed = canCompute ? getComputedStyle(styleSource) : null;
  const resolveCssValue = (raw: string): string => {
    if (!computed || !raw.includes('var(')) return raw;
    return raw.replace(/var\((--[a-zA-Z0-9_-]+)(?:,\s*([^)]+))?\)/g, (_m, name: string, fb) => {
      const val = computed.getPropertyValue(name).trim();
      if (val) return resolveCssValue(val);
      return fb ? resolveCssValue(fb.trim()) : '';
    });
  };

  const font = computed?.fontFamily || 'system-ui, -apple-system, sans-serif';
  clone.style.fontFamily = font;

  const props = ['fill', 'stroke', 'color', 'stop-color'];
  // The copy has the same tree as the chart on screen: the two lists pair up node by node
  const liveNodes: Element[] = [svg, ...svg.querySelectorAll('*')];
  const cloneNodes: Element[] = [clone, ...clone.querySelectorAll('*')];
  for (let i = 0; i < cloneNodes.length; i++) {
    const node = cloneNodes[i] as SVGElement;
    for (const prop of props) {
      const attr = node.getAttribute(prop);
      if (attr?.includes('var(')) {
        node.setAttribute(prop, resolveCssValue(attr));
      }
    }
    const styleAttr = node.getAttribute('style');
    if (styleAttr?.includes('var(')) {
      node.setAttribute('style', resolveCssValue(styleAttr));
    }

    // What only the chart on the page needs
    node.removeAttribute('tabindex');
    node.removeAttribute('data-st-key');

    const live = liveNodes[i];
    const tag = node.tagName.toLowerCase();
    // Groups and the root only pass styles down, and every shape below gets its own
    if (!canCompute || !live || i === 0 || tag === 'g') continue;
    const cs = getComputedStyle(live);
    const inline = (prop: string) => {
      const val = cs.getPropertyValue(prop).trim();
      if (!val || EXPORT_DEFAULTS[prop] === val) return;
      node.style.setProperty(prop, val);
      // The computed colour replaces the attribute, which may still hold `light-dark(...)`
      if (prop === 'fill' || prop === 'stroke') node.removeAttribute(prop);
    };
    for (const prop of EXPORTED_PAINT_PROPS) inline(prop);
    inline('stroke');
    const stroke = cs.getPropertyValue('stroke').trim();
    if (stroke && stroke !== 'none') {
      for (const prop of EXPORTED_STROKE_PROPS) inline(prop);
    }
    if (tag === 'text' || tag === 'tspan') {
      for (const prop of EXPORTED_TEXT_PROPS) inline(prop);
    }
  }

  // A background of its own: a transparent image would show the viewer's page behind it,
  // which is unreadable when that is light and the chart was exported from a dark theme
  const background = svgEl('rect', {
    width: '100%',
    height: '100%',
    fill: canCompute ? resolveBackgroundColor(styleSource) : '#ffffff',
  });
  clone.insertBefore(background, clone.firstChild);
  // The focus ring of a slice is for the chart on the page
  for (const ring of clone.querySelectorAll('.st-chart-focus-ring')) ring.remove();

  return clone;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportSvgToPng(
  svgMarkup: string,
  width: number,
  height: number,
  fileName: string,
): Promise<void> {
  // At least twice the size on screen, so that the image stays sharp on a high-density screen
  // or in a slide; at most three times, to keep the file small
  const screenDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const dpr = Math.min(3, Math.max(2, screenDpr));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = (err) => reject(err);
      image.src = url;
    });
    ctx.scale(dpr, dpr);
    ctx.drawImage(img, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png'),
    );
    if (pngBlob) triggerBlobDownload(pngBlob, fileName);
  } finally {
    URL.revokeObjectURL(url);
  }
}
