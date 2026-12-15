import { type ExtractedChartModel, toDayKey } from '../data/extract.js';
import { svgEl, truncateLabel } from '../svg-utils.js';
import type { ChartLocaleText, ChartReferenceLine, ChartReferenceLineTone } from '../types.js';
import type { PlotFrame } from './render-context.js';

/**
 * Reference lines: dashed markers across the plot at a category or at a value, drawn over the
 * series. They are not points of the chart: no focus, no tooltip, and the pointer goes through
 * them to the bars and points below. Screen readers get them from the chart's description.
 */

const TONES: ReadonlySet<ChartReferenceLineTone> = new Set([
  'neutral',
  'info',
  'success',
  'warning',
  'danger',
]);

/** Width of a character of a label (11px), on the wide side so that the estimate fits. */
const LABEL_CHAR_WIDTH = 6.6;
/** Gap between a line and its label, and between a label and the plot's edge. */
const LABEL_GAP = 4;
/** Height of a label line, and how far its baseline sits below its top. */
const LABEL_HEIGHT = 14;
const LABEL_BASELINE = 10.5;

/** What a drawn reference line says to a screen reader. */
export interface DrawnReferenceLine {
  label?: string;
  where: string;
}

const dayNumber = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
};

/**
 * The position of `value` among the categories: the index of the category it names, or a
 * fraction between two dates for a date that falls between them. `null` when it has none.
 */
export function categoryPosition<TData>(
  model: ExtractedChartModel<TData>,
  value: ChartReferenceLine['value'],
): { index: number; text: string } | null {
  const { categories, rawCategories } = model;
  // A date category (`categoryDays` is set) also takes a timestamp; any chart takes a `Date`
  // or a date text, which may match a label written `YYYY-MM-DD`
  const dateCategory = model.categoryDays !== undefined;
  const day =
    typeof value === 'number' && !dateCategory
      ? null
      : toDayKey(typeof value === 'string' ? value.trim() : value);
  const at = (i: number) => ({ index: i, text: categories[i]! });
  // On a date category by the day first: a label need not be written the way the day is
  // (a label of plain data is the UTC day, the category's day the local one)
  const days = rawCategories.map((raw) => (dateCategory ? toDayKey(raw) : null));
  if (day !== null && dateCategory) {
    const exact = days.indexOf(day);
    if (exact >= 0) return at(exact);
    // A category of several days (a month, when the column's formatter groups by month)
    const ranges = model.categoryDays;
    for (let i = 0; ranges && i < categories.length; i++) {
      const range = ranges.get(categories[i]!);
      if (range && range.from <= day && day <= range.to) return at(i);
    }
  }
  if (!(value instanceof Date)) {
    const text = String(value).trim();
    for (let i = 0; i < categories.length; i++) {
      if (Object.is(rawCategories[i], value) || categories[i] === text) return at(i);
    }
  }
  if (day === null) return null;
  if (!dateCategory) {
    const labelled = categories.indexOf(day);
    return labelled >= 0 ? at(labelled) : null;
  }
  // Between the two dates around it, as far along as the days say
  const target = dayNumber(day);
  for (let i = 0; i + 1 < categories.length; i++) {
    const a = days[i];
    const b = days[i + 1];
    if (!a || !b) continue;
    const from = dayNumber(a);
    const to = dayNumber(b);
    if (from < target && target < to)
      return { index: i + (target - from) / (to - from), text: day };
  }
  return null;
}

/**
 * Draws `lines` over the plot of `frame` and returns what each line it drew says, for the
 * chart's description. Lines it cannot place are left out.
 */
export function drawReferenceLines<TData>(
  svg: SVGSVGElement,
  frame: PlotFrame,
  model: ExtractedChartModel<TData>,
  lines: ChartReferenceLine[] | undefined,
): DrawnReferenceLine[] {
  if (!lines?.length) return [];
  const group = svgEl('g', {
    class: 'st-chart-ref',
    'aria-hidden': 'true',
    'pointer-events': 'none',
  });
  const drawn: DrawnReferenceLine[] = [];
  const right = frame.left + frame.width;
  const bottom = frame.top + frame.height;

  for (const line of lines) {
    if (!line || typeof line !== 'object') continue;
    let pos: number | null = null;
    let where = '';
    if (line.axis === 'category') {
      const found = categoryPosition(model, line.value);
      if (found) {
        pos = frame.categoryPos(found.index);
        where = found.text;
      }
    } else if (line.axis === 'value' && typeof line.value === 'number') {
      const axis = line.valueAxis === 'secondary' ? 'secondary' : 'primary';
      pos = frame.valuePos(line.value, axis);
      where = frame.valueText(line.value, axis);
    }
    if (pos === null || !Number.isFinite(pos)) continue;

    // A category line crosses the category axis: upright when the categories run left to right
    const upright = (line.axis === 'category') === (frame.orientation === 'columns');
    const tone = line.tone && TONES.has(line.tone) ? line.tone : 'neutral';
    const g = svgEl('g', { class: `st-chart-ref-item st-chart-ref-${tone}` });
    const p = pos.toFixed(1);
    g.appendChild(
      svgEl('line', {
        ...(upright
          ? { x1: p, y1: frame.top, x2: p, y2: bottom }
          : { x1: frame.left, y1: p, x2: right, y2: p }),
        class: 'st-chart-ref-line',
        'stroke-dasharray': '5 4',
      }),
    );
    const label = line.label?.trim();
    if (label) {
      const placed = upright
        ? labelBesideUpright(frame, pos, label)
        : labelAboveLevel(frame, pos, label);
      if (placed) g.append(...placed);
    }
    group.appendChild(g);
    drawn.push({ label: label || undefined, where });
  }
  if (drawn.length > 0) svg.appendChild(group);
  return drawn;
}

/** A label and the backdrop that keeps it legible over the series. */
function labelParts(text: string, x: number, top: number, anchor: 'start' | 'end'): SVGElement[] {
  const width = text.length * LABEL_CHAR_WIDTH;
  const bgX = anchor === 'start' ? x - 2 : x - width - 2;
  const bg = svgEl('rect', {
    x: bgX.toFixed(1),
    y: top.toFixed(1),
    width: (width + 4).toFixed(1),
    height: LABEL_HEIGHT,
    rx: 2,
    class: 'st-chart-ref-label-bg',
  });
  const label = svgEl('text', {
    x: x.toFixed(1),
    y: (top + LABEL_BASELINE).toFixed(1),
    'text-anchor': anchor,
    class: 'st-chart-ref-label',
  });
  label.textContent = text;
  return [bg, label];
}

/** How many characters of a label fit in `room` px; 0 when not even a letter and … do. */
const charsThatFit = (room: number): number => Math.floor(room / LABEL_CHAR_WIDTH);

/**
 * The label of an upright line, at the top of the plot: right of the line when it fits there,
 * else left of it, else on the roomier side, shortened.
 */
function labelBesideUpright(frame: PlotFrame, x: number, text: string): SVGElement[] | null {
  const roomRight = frame.left + frame.width - LABEL_GAP - (x + LABEL_GAP);
  const roomLeft = x - LABEL_GAP - (frame.left + LABEL_GAP);
  const need = text.length * LABEL_CHAR_WIDTH;
  const top = frame.top + 2;
  if (need <= roomRight) return labelParts(text, x + LABEL_GAP, top, 'start');
  if (need <= roomLeft) return labelParts(text, x - LABEL_GAP, top, 'end');
  const toRight = roomRight >= roomLeft;
  const chars = charsThatFit(toRight ? roomRight : roomLeft);
  if (chars < 2) return null;
  const short = truncateLabel(text, chars);
  return toRight
    ? labelParts(short, x + LABEL_GAP, top, 'start')
    : labelParts(short, x - LABEL_GAP, top, 'end');
}

/**
 * The label of a level line, at the end of the plot: above the line, or below it when the
 * line is too near the top. Shortened to the plot's width.
 */
function labelAboveLevel(frame: PlotFrame, y: number, text: string): SVGElement[] | null {
  const chars = charsThatFit(frame.width - 2 * LABEL_GAP);
  if (chars < 2) return null;
  const short = truncateLabel(text, chars);
  const above = y - 2 - LABEL_HEIGHT;
  const top = above >= frame.top ? above : Math.min(y + 2, frame.top + frame.height - LABEL_HEIGHT);
  return labelParts(short, frame.left + frame.width - LABEL_GAP, top, 'end');
}

/** The sentences of the chart's description for the reference lines drawn. */
export function describeReferenceLines(
  drawn: DrawnReferenceLine[],
  locale: ChartLocaleText,
): string[] {
  return drawn.map((line) =>
    line.label
      ? locale.chartReferenceLineLabelled
          // Functions, so that a `$` in the text is not read as a replacement pattern
          .replace('{label}', () => line.label!)
          .replace('{value}', () => line.where)
      : locale.chartReferenceLine.replace('{value}', () => line.where),
  );
}
