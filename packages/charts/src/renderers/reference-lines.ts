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

/** The room a label takes, for keeping labels apart. */
interface LabelBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A label to draw at `x` (its anchor), with the room it takes. */
interface PlacedLabel {
  text: string;
  x: number;
  top: number;
  anchor: 'start' | 'end';
  box: LabelBox;
}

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
  // (a column's valueFormatter may write it otherwise)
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
  // The labels drawn so far: a later label goes where it overlaps none of them
  const taken: LabelBox[] = [];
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
        ? labelBesideUpright(frame, pos, label, taken)
        : labelAboveLevel(frame, pos, label, taken);
      if (placed) {
        taken.push(placed.box);
        g.append(...labelParts(placed));
      }
    }
    group.appendChild(g);
    drawn.push({ label: label || undefined, where });
  }
  if (drawn.length > 0) svg.appendChild(group);
  return drawn;
}

/** `text` placed at `x` and `top`, with the room its backdrop takes. */
function placeLabel(text: string, x: number, top: number, anchor: 'start' | 'end'): PlacedLabel {
  const width = text.length * LABEL_CHAR_WIDTH;
  const left = anchor === 'start' ? x - 2 : x - width - 2;
  return {
    text,
    x,
    top,
    anchor,
    box: { left, top, right: left + width + 4, bottom: top + LABEL_HEIGHT },
  };
}

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The first of `candidates` that overlaps no label in `taken`; null when each does. */
function firstFree(candidates: PlacedLabel[], taken: LabelBox[]): PlacedLabel | null {
  return candidates.find((c) => !taken.some((t) => overlaps(c.box, t))) ?? null;
}

/** A label and the backdrop that keeps it legible over the series. */
function labelParts({ text, x, top, anchor, box }: PlacedLabel): SVGElement[] {
  const bg = svgEl('rect', {
    x: box.left.toFixed(1),
    y: top.toFixed(1),
    width: (box.right - box.left).toFixed(1),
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
 * The label of an upright line, near the top of the plot: right of the line when it fits
 * there, else left of it, else on the roomier side, shortened. Where another label is, a row
 * lower; null when every row down the plot is taken.
 */
function labelBesideUpright(
  frame: PlotFrame,
  x: number,
  text: string,
  taken: LabelBox[],
): PlacedLabel | null {
  const roomRight = frame.left + frame.width - LABEL_GAP - (x + LABEL_GAP);
  const roomLeft = x - LABEL_GAP - (frame.left + LABEL_GAP);
  const need = text.length * LABEL_CHAR_WIDTH;
  const sides: Array<{ text: string; x: number; anchor: 'start' | 'end' }> = [];
  if (need <= roomRight) sides.push({ text, x: x + LABEL_GAP, anchor: 'start' });
  if (need <= roomLeft) sides.push({ text, x: x - LABEL_GAP, anchor: 'end' });
  if (sides.length === 0) {
    const toRight = roomRight >= roomLeft;
    const chars = charsThatFit(toRight ? roomRight : roomLeft);
    if (chars < 2) return null;
    const short = truncateLabel(text, chars);
    sides.push(
      toRight
        ? { text: short, x: x + LABEL_GAP, anchor: 'start' }
        : { text: short, x: x - LABEL_GAP, anchor: 'end' },
    );
  }
  const candidates: PlacedLabel[] = [];
  const lastTop = frame.top + frame.height - LABEL_HEIGHT;
  for (let top = frame.top + 2; top <= lastTop; top += LABEL_HEIGHT + 2) {
    for (const side of sides) candidates.push(placeLabel(side.text, side.x, top, side.anchor));
  }
  return firstFree(candidates, taken);
}

/**
 * The label of a level line, at the end of the plot: above the line, or below it when the
 * line is too near the top or another label is above it; a row or two further off when both
 * are taken, else null. Shortened to the plot's width.
 */
function labelAboveLevel(
  frame: PlotFrame,
  y: number,
  text: string,
  taken: LabelBox[],
): PlacedLabel | null {
  const chars = charsThatFit(frame.width - 2 * LABEL_GAP);
  if (chars < 2) return null;
  const short = truncateLabel(text, chars);
  const x = frame.left + frame.width - LABEL_GAP;
  const above = y - 2 - LABEL_HEIGHT;
  const below = y + 2;
  const bottom = frame.top + frame.height;
  const candidates: PlacedLabel[] = [];
  // Next to the line first, then up to two rows further off, so it still reads as its label
  for (let row = 0; row < 3; row++) {
    const off = row * (LABEL_HEIGHT + 2);
    if (above - off >= frame.top) candidates.push(placeLabel(short, x, above - off, 'end'));
    if (below + off + LABEL_HEIGHT <= bottom) {
      candidates.push(placeLabel(short, x, below + off, 'end'));
    }
  }
  // A line at the very top or bottom: the label as close to it as the plot allows
  if (candidates.length === 0) {
    const top = Math.max(frame.top, Math.min(below, bottom - LABEL_HEIGHT));
    candidates.push(placeLabel(short, x, top, 'end'));
  }
  return firstFree(candidates, taken);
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
