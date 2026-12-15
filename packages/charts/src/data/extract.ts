import {
  filterRowNodes,
  type GridApi,
  getFormattedCellValue,
  getRawCellValue,
  matchesColumnFilter,
  type ResolvedColDef,
  type RowNode,
  resolveColumnFilterType,
  setFilterKey,
} from '@stramien/core';
import { formatChartValue } from '../scales/nice-scale.js';
import { CHART_PALETTE_SIZE } from '../svg-utils.js';
import type {
  ChartAggFunc,
  ChartColumnMeta,
  ChartDatum,
  ChartLocaleText,
  ChartOptions,
  ChartSeriesDef,
  ChartType,
} from '../types.js';

export interface ExtractedSeries<TData = Record<string, unknown>> {
  id: string;
  label: string;
  colorIndex: number;
  colorOverride?: string;
  formatter: (value: number) => string;
  datums: Array<ChartDatum<TData> | null>;
  /** How the rows of a category are combined, when several rows share one. */
  aggFunc?: ChartAggFunc;
  /** Set on a series of an unstacked line, area or column chart that asked for the right axis. */
  valueAxis?: 'secondary';
}

export interface ExtractedScatterPoint<TData = Record<string, unknown>> {
  seriesId: string;
  seriesLabel: string;
  colorIndex: number;
  colorOverride?: string;
  category: string;
  rawCategory: unknown;
  x: number;
  y: number;
  size?: number;
  formattedX: string;
  formattedY: string;
  formattedSize?: string;
  datum: ChartDatum<TData>;
}

export interface ExtractedChartModel<TData = Record<string, unknown>> {
  type: ChartType;
  stacked: boolean;
  categories: string[];
  rawCategories: unknown[];
  categoryColId?: string;
  categoryHeaderName?: string;
  series: ExtractedSeries<TData>[];
  scatterPoints: ExtractedScatterPoint<TData>[];
  scatterXColId?: string;
  scatterYColId?: string;
  scatterXLabel?: string;
  scatterYLabel?: string;
  scatterSizeLabel?: string;
  scatterXFormatter: (value: number) => string;
  scatterYFormatter: (value: number) => string;
  activeCategories: Set<string>;
  hasFilterSelection: boolean;
  totalValue: number;
  isEmpty: boolean;
  /** Set when the chart draws a sample: `shown` of the `total` points the data has. */
  sampled?: { shown: number; total: number };
  /**
   * For a date category: the first and last calendar day (`YYYY-MM-DD`) of the rows of each
   * category, which a click filters to. `null` when the categories share days (a label per
   * weekday or per hour), so that a range of days would also catch other categories.
   */
  categoryDays?: Map<string, { from: string; to: string }> | null;
  /**
   * The set filter keys (as the grid's set filter writes them, `(Blank)` for empty cells) of
   * the rows of each category, which a click filters to.
   */
  categoryFilterKeys?: Map<string, string[]>;
  /** Whether some category has more than one row, whose values are then combined. */
  groupsRows?: boolean;
}

/** Most points of a line, area or scatter chart; more are sampled, keeping the extremes. */
const MAX_UNAGGREGATED_POINTS = 1200;
/** Most categories of a column or bar chart: beyond this the bars are thinner than a pixel. */
const MAX_BAR_CATEGORIES = 300;
/** A column the chart picks itself is left out below this share of the yardstick's scale. */
const DEFAULT_SERIES_MIN_SCALE = 0.05;
/** Most rows read to judge the scale of the columns the chart picks itself. */
const DEFAULT_SERIES_SAMPLE = 2000;

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function resolveProperty(obj: unknown, path: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const record = obj as Record<string, unknown>;
  if (path in record) return record[path];
  if (!path.includes('.')) return undefined;
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function formatFieldTitle(field: string): string {
  const leaf = field.split('.').pop() ?? field;
  return leaf
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}

function isNumericMeta<TData>(col: ChartColumnMeta<TData>, nodes: RowNode<TData>[]): boolean {
  if (col.dataType === 'number') return true;
  if (col.dataType === 'text' || col.dataType === 'date' || col.dataType === 'boolean') {
    return false;
  }
  let numeric = 0;
  let seen = 0;
  for (let i = 0; i < Math.min(nodes.length, 40); i++) {
    const raw = col.nodeToRaw(nodes[i]!);
    if (raw === null || raw === undefined || raw === '') continue;
    seen++;
    if (toFiniteNumber(raw) !== null) numeric++;
  }
  return seen > 0 && numeric / seen >= 0.8;
}

function buildGridColumnMetas<TData>(api: GridApi<TData>): ChartColumnMeta<TData>[] {
  // The automatic group column of row grouping (a 'group' column outside pivot mode) repeats
  // the grouped columns and is blank on data rows: a chart plots by the grouped columns instead
  const pivot = api.isPivotMode();
  return api
    .getColumns()
    .filter((c) => !c.isSelectionColumn && !c.isDetailColumn && (pivot || c.pivotRole !== 'group'))
    .map((colDef) => ({
      colId: colDef.colId,
      headerName: colDef.headerName || formatFieldTitle(colDef.colId),
      dataType: colDef.dataType,
      colDef,
      nodeToRaw: (node) => getRawCellValue(node, colDef, api),
      nodeToFormatted: (node, raw) => getFormattedCellValue(node, colDef, raw, api),
      nodeToKeyText: (node, raw) => getFormattedCellValue(node, colDef, raw, api, { key: true }),
    }));
}

/** A grid column a chart can plot by (any) or plot (the numeric ones). */
export interface ChartableColumn {
  colId: string;
  label: string;
  numeric: boolean;
}

/** The visible columns of a grid, for the column pickers of the docked chart panel. */
export function listChartableColumns<TData>(api: GridApi<TData>): ChartableColumn[] {
  const nodes = api.getAllRows();
  return buildGridColumnMetas(api)
    .filter((meta) => !meta.colDef?.hide)
    .map((meta) => ({
      colId: meta.colId,
      label: meta.headerName,
      numeric: isNumericMeta(meta, nodes),
    }));
}

function buildPlainColumnMetas<TData>(rows: TData[]): ChartColumnMeta<TData>[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const row = rows[i];
    if (!row || typeof row !== 'object') continue;
    for (const key of Object.keys(row as Record<string, unknown>)) {
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return keys.map((key) => {
    let dataType: ChartColumnMeta<TData>['dataType'];
    for (const row of rows.slice(0, 25)) {
      const val = resolveProperty(row, key);
      if (val === null || val === undefined || val === '') continue;
      if (typeof val === 'number') dataType = 'number';
      else if (val instanceof Date) dataType = 'date';
      else if (typeof val === 'boolean') dataType = 'boolean';
      else dataType = 'text';
      break;
    }
    return {
      colId: key,
      headerName: formatFieldTitle(key),
      dataType,
      nodeToRaw: (node) => resolveProperty(node.data, key),
      nodeToFormatted: (_node, raw) => {
        if (raw === null || raw === undefined) return '';
        // The local day, as the grid writes a Date (its UTC day is a day early east of UTC)
        if (raw instanceof Date) return toDayKey(raw) ?? '';
        return String(raw);
      },
    };
  });
}

function makeSyntheticNodes<TData>(rows: TData[]): RowNode<TData>[] {
  return rows.map((data, idx) => ({
    id: String(idx),
    data,
    sourceIndex: idx,
    rowIndex: idx,
    selected: false,
  }));
}

function makeFormatter<TData>(
  col: ChartColumnMeta<TData> | undefined,
  api: GridApi<TData> | undefined,
  seriesFormatter?: (value: number) => string,
): (value: number) => string {
  if (seriesFormatter) return seriesFormatter;
  if (col?.colDef?.valueFormatter && api) {
    const vf = col.colDef.valueFormatter;
    const colDef = col.colDef;
    const dummyNode: RowNode<TData> = {
      id: '__st_chart_fmt__',
      data: {} as TData,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };
    return (value: number) => {
      try {
        const out = vf({
          value,
          data: dummyNode.data,
          node: dummyNode,
          colDef,
          api,
        });
        if (typeof out === 'string' && out.length > 0) return out;
      } catch {
        // Column valueFormatter may read row fields; fall back to standard number formatting
      }
      return formatChartValue(value);
    };
  }
  return formatChartValue;
}

function aggregateValues(values: number[], agg: ChartAggFunc, rowCount: number): number {
  if (agg === 'count') return rowCount;
  if (values.length === 0) return 0;
  switch (agg) {
    case 'avg': {
      let total = 0;
      for (const v of values) total += v;
      return total / values.length;
    }
    case 'min': {
      let min = values[0]!;
      for (let i = 1; i < values.length; i++) if (values[i]! < min) min = values[i]!;
      return min;
    }
    case 'max': {
      let max = values[0]!;
      for (let i = 1; i < values.length; i++) if (values[i]! > max) max = values[i]!;
      return max;
    }
    default: {
      let sum = 0;
      for (const v of values) sum += v;
      return sum;
    }
  }
}

/** A date value (`Date`, timestamp, or a string `Date.parse` reads) as a time, else `null`. */
/**
 * The calendar day of a date value as the grid's date filter reads it, written `YYYY-MM-DD`:
 * the local day of a `Date` or timestamp, the literal day of a `YYYY-MM-DD…` string.
 */
export function toDayKey(raw: unknown): string | null {
  const pad = (n: number) => String(n).padStart(2, '0');
  const ofDate = (d: Date) =>
    Number.isNaN(d.getTime())
      ? null
      : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (raw instanceof Date) return ofDate(raw);
  if (typeof raw === 'number') return Number.isFinite(raw) ? ofDate(new Date(raw)) : null;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  if (iso) return iso[1]!;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : ofDate(new Date(parsed));
}

/**
 * First and last day of each category, or `null` when categories share days. A category
 * without a date (the blank one) has no range.
 */
function categoryDayRanges(
  buckets: Array<{ label: string; firstDay: string | null; lastDay: string | null }>,
): Map<string, { from: string; to: string }> | null {
  const ranges = new Map<string, { from: string; to: string }>();
  for (const b of buckets) {
    if (b.firstDay !== null && b.lastDay !== null) {
      ranges.set(b.label, { from: b.firstDay, to: b.lastDay });
    }
  }
  const sorted = [...ranges.values()].sort((a, b) => a.from.localeCompare(b.from));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.from <= sorted[i - 1]!.to) return null;
  }
  return ranges;
}

function toTimeValue(raw: unknown): number | null {
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isNaN(t) ? null : t;
  }
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string' && raw.trim()) {
    const t = Date.parse(raw);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

function downsampleIndices(length: number, maxPoints: number): number[] {
  if (length <= maxPoints) {
    return Array.from({ length }, (_, i) => i);
  }
  const indices: number[] = [];
  const step = (length - 1) / (maxPoints - 1);
  let last = -1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round(i * step);
    if (idx !== last && idx < length) {
      indices.push(idx);
      last = idx;
    }
  }
  return indices;
}

interface ScatterCandidate {
  /** Index of the row in the nodes the chart reads. */
  idx: number;
  x: number;
  y: number;
}

/**
 * Samples the points of a scatter chart: an even spread over the rows, plus the points with
 * the lowest and highest x and y, so that outliers and the range of both axes stay. Returns
 * them in row order, at most `maxPoints`.
 */
function sampleScatterCandidates(
  points: ScatterCandidate[],
  maxPoints: number,
): ScatterCandidate[] {
  if (points.length <= maxPoints) return points;
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!;
    if (p.x < points[minX]!.x) minX = i;
    if (p.x > points[maxX]!.x) maxX = i;
    if (p.y < points[minY]!.y) minY = i;
    if (p.y > points[maxY]!.y) maxY = i;
  }
  const extremes = new Set([minX, maxX, minY, maxY]);
  const keep = new Set(downsampleIndices(points.length, maxPoints - extremes.size));
  for (const i of extremes) keep.add(i);
  return [...keep].sort((a, b) => a - b).map((i) => points[i]!);
}

function downsampleMinMaxIndices(values: Array<number | null>, maxPoints: number): number[] {
  const n = values.length;
  if (n <= maxPoints) return Array.from({ length: n }, (_, i) => i);
  // Two points a bucket (its lowest and highest) plus the first and last: at most `maxPoints`
  const buckets = Math.max(1, Math.floor((maxPoints - 2) / 2));
  const bucketSize = n / buckets;
  const out = new Set<number>([0, n - 1]);
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * bucketSize);
    const end = Math.min(n, Math.floor((b + 1) * bucketSize));
    let minIdx = -1;
    let maxIdx = -1;
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = start; i < end; i++) {
      const v = values[i];
      if (v === null || v === undefined) continue;
      if (v < minVal) {
        minVal = v;
        minIdx = i;
      }
      if (v > maxVal) {
        maxVal = v;
        maxIdx = i;
      }
    }
    if (minIdx >= 0) out.add(minIdx);
    if (maxIdx >= 0) out.add(maxIdx);
  }
  return [...out].sort((a, b) => a - b);
}

function resolveFieldMeta<TData>(
  fieldOrId: string | undefined,
  metas: ChartColumnMeta<TData>[],
): ChartColumnMeta<TData> | undefined {
  if (!fieldOrId) return undefined;
  const direct = metas.find((m) => m.colId === fieldOrId);
  if (direct) return direct;
  const byField = metas.find((m) => m.colDef?.field === fieldOrId);
  if (byField) return byField;
  return {
    colId: fieldOrId,
    headerName: formatFieldTitle(fieldOrId),
    nodeToRaw: (node) => resolveProperty(node.data, fieldOrId),
    nodeToFormatted: (_node, raw) => (raw == null ? '' : String(raw)),
  };
}

function pickDefaultCategory<TData>(
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  excludeIds: Set<string>,
  api: GridApi<TData> | undefined,
): ChartColumnMeta<TData> | undefined {
  const visible = metas.filter((m) => !m.colDef?.hide && !excludeIds.has(m.colId));
  // Prefer active row-group / tree column when available
  if (api) {
    const groupIds = api.getRowGroupColumns();
    for (const gid of groupIds) {
      const match = metas.find((m) => m.colId === gid && !excludeIds.has(m.colId));
      if (match) return match;
    }
  }
  const nonNumeric = visible.find((m) => !isNumericMeta(m, nodes) && m.dataType !== 'boolean');
  if (nonNumeric) return nonNumeric;
  return visible[0] ?? metas.find((m) => !excludeIds.has(m.colId));
}

/** The category: the one the options name, else a column that is not one of the series. */
function pickCategory<TData>(
  options: ChartOptions<TData>,
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  api: GridApi<TData> | undefined,
): ChartColumnMeta<TData> | undefined {
  if (options.category) return resolveFieldMeta(options.category, metas);
  const tentativeSeries = resolveNormalizedSeries(
    options,
    metas,
    nodes,
    null,
    undefined,
    undefined,
  );
  return pickDefaultCategory(metas, nodes, new Set(tentativeSeries.map((s) => s.field)), api);
}

/**
 * The series of the chart: those the options name, else the numeric columns of a cell range,
 * else numeric columns the chart picks itself. `groupBy` is the category the chart combines
 * rows by; without it the chart plots a value a row (a scatter chart, or before a category is
 * known).
 */
function resolveNormalizedSeries<TData>(
  options: ChartOptions<TData>,
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  rangeColIds: string[] | null,
  categoryId: string | undefined,
  groupBy: ChartColumnMeta<TData> | undefined,
): ChartSeriesDef<TData>[] {
  if (options.values && options.values.length > 0) {
    return options.values.map((v) => (typeof v === 'string' ? { field: v } : v));
  }
  const candidateIds = rangeColIds ?? metas.filter((m) => !m.colDef?.hide).map((m) => m.colId);
  const numericMetas = candidateIds
    .map((id) => metas.find((m) => m.colId === id))
    .filter((m): m is ChartColumnMeta<TData> => Boolean(m && m.colId !== categoryId))
    .filter((m) => isNumericMeta(m, nodes));

  if (numericMetas.length > 0) {
    const nonId = numericMetas.filter((m) => !/^(id|_id)$/i.test(m.colId));
    const preferred = nonId.length > 0 ? nonId : numericMetas;
    // A cell range is the user's own pick of columns. Left to itself, the chart keeps to
    // columns that add up and to columns on one scale: revenue next to a score of 1 to 10 on
    // one axis shows the score as a flat line.
    const comparable = rangeColIds
      ? preferred
      : pickDefaultSeries(preferred, nodes, groupBy, options.aggFunc);
    return comparable.slice(0, 6).map((m) => ({
      field: m.colId,
      label: m.headerName,
    }));
  }
  return [];
}

/** Whether a scale is within sight of the yardstick's: at most twenty times apart. */
function isComparableScale(scale: number, base: number): boolean {
  return scale >= base * DEFAULT_SERIES_MIN_SCALE && scale * DEFAULT_SERIES_MIN_SCALE <= base;
}

/**
 * The columns a chart plots when it picks them itself. When a category holds several rows,
 * the chart draws one combined value a category, so the pick follows how each column
 * combines (its `aggFunc`):
 *
 * - When some columns add up (`aggFunc` `sum` or `count`), only those are plotted: a total of
 *   unit prices (a column without an `aggFunc`, which the chart would sum) means nothing, and
 *   an average sits as a flat line next to totals.
 * - Else the columns with an `aggFunc`, if any; else all of them, summed.
 * - The yardstick is the largest column that adds up (else the first one), judged on the
 *   values the chart draws, such as the per-category totals; columns more than twenty times
 *   larger or smaller are left out.
 *
 * A chart-wide `aggFunc` changes the values drawn, not which columns are measures. With a row
 * a category the values are plotted as they are, and the first column is the yardstick.
 */
function pickDefaultSeries<TData>(
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  groupBy: ChartColumnMeta<TData> | undefined,
  chartAgg: ChartAggFunc | undefined,
): ChartColumnMeta<TData>[] {
  if (metas.length < 2 || !groupBy || chartAgg === 'none') return keepComparableScale(metas, nodes);
  // An even spread of the rows; a total over the spread is scaled up to all rows
  const stride = Math.max(1, Math.ceil(nodes.length / DEFAULT_SERIES_SAMPLE));
  const groups = new Map<string, RowNode<TData>[]>();
  let sampled = 0;
  for (let i = 0; i < nodes.length; i += stride) {
    const node = nodes[i]!;
    // The label the chart buckets the rows on
    const { label } = getCategoryDisplay(node, i, groupBy);
    const rows = groups.get(label);
    if (rows) rows.push(node);
    else groups.set(label, [node]);
    sampled++;
  }
  // A row a category: nothing is combined
  if (groups.size === sampled) return keepComparableScale(metas, nodes);

  const declaredAgg = (meta: ChartColumnMeta<TData>) => meta.colDef?.aggFunc ?? undefined;
  const addsUp = (agg: unknown) => agg === 'sum' || agg === 'count';
  // Which columns are measures follows their own aggFunc, also when the user combines all
  // values alike (the panel's aggregation): picking Average does not swap the columns
  const declared = metas.filter((m) => declaredAgg(m) !== undefined);
  const yardsticks = declared.filter((m) => addsUp(declaredAgg(m)));
  const candidates = yardsticks.length > 0 ? yardsticks : declared.length > 0 ? declared : metas;
  if (candidates.length < 2) return candidates;

  // How the chart combines the rows of a category (see the series models below)
  const aggOf = (meta: ChartColumnMeta<TData>): ChartAggFunc => {
    const agg = declaredAgg(meta);
    return chartAgg ?? (typeof agg === 'string' ? agg : 'sum');
  };
  const scales = new Map<ChartColumnMeta<TData>, number>();
  for (const meta of candidates) {
    const agg = aggOf(meta);
    let max = 0;
    for (const rows of groups.values()) {
      const nums: number[] = [];
      for (const node of rows) {
        const n = toFiniteNumber(meta.nodeToRaw(node));
        if (n !== null) nums.push(n);
      }
      if (agg !== 'count' && nums.length === 0) continue;
      let value = aggregateValues(nums, agg, rows.length);
      if (addsUp(agg)) value *= stride;
      if (Math.abs(value) > max) max = Math.abs(value);
    }
    scales.set(meta, max);
  }
  // The yardstick: the largest column that adds up, else the first one
  const pool = yardsticks.length > 0 ? yardsticks : [candidates[0]!];
  let anchor = pool[0]!;
  for (const meta of pool) if (scales.get(meta)! > scales.get(anchor)!) anchor = meta;
  const base = scales.get(anchor)!;
  if (base === 0) return candidates;
  return candidates.filter((m) => m === anchor || isComparableScale(scales.get(m)!, base));
}

/** The first column, and the ones whose largest value is within sight of the first one's. */
function keepComparableScale<TData>(
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
): ChartColumnMeta<TData>[] {
  if (metas.length < 2) return metas;
  const sample = Math.min(nodes.length, 200);
  const scaleOf = (meta: ChartColumnMeta<TData>): number => {
    let max = 0;
    for (let i = 0; i < sample; i++) {
      const n = toFiniteNumber(meta.nodeToRaw(nodes[i]!));
      if (n !== null && Math.abs(n) > max) max = Math.abs(n);
    }
    return max;
  };
  const base = scaleOf(metas[0]!);
  if (base === 0) return metas;
  return metas.filter((meta, i) => {
    if (i === 0) return true;
    return isComparableScale(scaleOf(meta), base);
  });
}

function resolveCategoryAndSeriesFromRange<TData>(
  options: ChartOptions<TData>,
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  rangeColIds: string[],
  api: GridApi<TData>,
): { categoryMeta: ChartColumnMeta<TData> | undefined; seriesDefs: ChartSeriesDef<TData>[] } {
  const rangeMetas = rangeColIds
    .map((id) => metas.find((m) => m.colId === id))
    .filter((m): m is ChartColumnMeta<TData> => Boolean(m));

  const nonNumeric = rangeMetas.filter((m) => !isNumericMeta(m, nodes));
  const numeric = rangeMetas.filter((m) => isNumericMeta(m, nodes));

  let categoryMeta = options.category ? resolveFieldMeta(options.category, metas) : nonNumeric[0];
  if (!categoryMeta) {
    const exclude = new Set(numeric.map((m) => m.colId));
    categoryMeta = pickDefaultCategory(metas, nodes, exclude, api);
  }

  const seriesDefs =
    options.values && options.values.length > 0
      ? options.values.map((v) => (typeof v === 'string' ? { field: v } : v))
      : numeric
          .filter((m) => m.colId !== categoryMeta?.colId)
          .slice(0, 6)
          .map((m) => ({ field: m.colId, label: m.headerName }));

  return { categoryMeta, seriesDefs };
}

function getCategoryDisplay<TData>(
  node: RowNode<TData>,
  index: number,
  categoryMeta: ChartColumnMeta<TData> | undefined,
): { label: string; raw: unknown; key: string } {
  if (node.isGroupRow && node.treeGroupKey && !categoryMeta) {
    return { label: node.treeGroupKey, raw: node.treeGroupKey, key: node.treeGroupKey };
  }
  if (!categoryMeta) {
    const fallback = String(index + 1);
    return { label: fallback, raw: fallback, key: fallback };
  }
  const raw = categoryMeta.nodeToRaw(node);
  const text = categoryMeta.nodeToFormatted(node, raw);
  const formatted = text.trim();
  if (!formatted && node.isGroupRow && node.treeGroupKey) {
    return { label: node.treeGroupKey, raw, key: node.treeGroupKey };
  }
  // The key the grid's set filter gives the cell: the text as formatted (a number column
  // without a formatter: the raw number), `(Blank)` when empty
  const keyText = categoryMeta.nodeToKeyText ? categoryMeta.nodeToKeyText(node, raw) : text;
  return { label: formatted || '—', raw, key: setFilterKey(raw, keyText) };
}

export function extractChartModel<TData = Record<string, unknown>>(
  options: ChartOptions<TData>,
  locale: ChartLocaleText,
): ExtractedChartModel<TData> {
  const type: ChartType = options.type ?? 'column';
  const stacked = Boolean(
    options.stacked && (type === 'column' || type === 'bar' || type === 'area'),
  );
  const api = options.api;
  const scope = options.scope ?? 'filtered';

  const emptyModel = (catMeta?: ChartColumnMeta<TData>): ExtractedChartModel<TData> => ({
    type,
    stacked,
    categories: [],
    rawCategories: [],
    categoryColId: catMeta?.colId,
    categoryHeaderName: catMeta?.headerName,
    series: [],
    scatterPoints: [],
    scatterXFormatter: formatChartValue,
    scatterYFormatter: formatChartValue,
    activeCategories: new Set(),
    hasFilterSelection: false,
    totalValue: 0,
    isEmpty: true,
  });

  if (!api) {
    const plainRows = options.data ?? [];
    if (plainRows.length === 0) return emptyModel();
    const metas = buildPlainColumnMetas(plainRows);
    const nodes = makeSyntheticNodes(plainRows);
    return extractFromNodes(
      options,
      locale,
      undefined,
      metas,
      nodes,
      null,
      new Set(),
      false,
      type,
      stacked,
    );
  }

  const metas = buildGridColumnMetas(api);
  const allCols = api.getColumns();
  let nodes: RowNode<TData>[] = [];
  let rangeColIds: string[] | null = null;
  const activeCategories = new Set<string>();
  let hasFilterSelection = false;
  let plotOptions = options;

  if (scope === 'cellRange') {
    const range = api.getCellRange();
    if (range && range.colIds.length > 0) {
      const displayed = api.getDisplayedRows();
      const slice = displayed.slice(range.startRowIndex, range.endRowIndex + 1);
      const dataOnly = slice.filter((n) => !n.isGroupRow);
      nodes = dataOnly.length > 0 ? dataOnly : slice;
      rangeColIds = range.colIds.filter((id) => metas.some((m) => m.colId === id));
    }
  } else if (scope === 'selected') {
    nodes = api.getSelectedNodes().filter((n) => !n.isGroupRow);
  } else if (scope === 'displayed') {
    const displayed = api.getDisplayedRows();
    const dataOnly = displayed.filter((n) => !n.isGroupRow);
    nodes = dataOnly.length > 0 ? dataOnly : displayed;
  } else if (scope === 'all') {
    nodes = api.getAllRows().filter((n) => !n.isGroupRow);
  } else {
    // 'filtered' (default) — preserve sibling categories when cross-filtering on categoryColId
    const filterModel = api.getFilterModel();
    // The category is picked once, from all rows, and the chart plots that one: the column a
    // click filters is the column whose filter makes the cross-filter view
    const catColId = pickCategory(
      options,
      metas,
      api.getAllRows().filter((n) => !n.isGroupRow),
      api,
    )?.colId;
    if (catColId && !options.category) plotOptions = { ...options, category: catColId };

    const catFilter = catColId ? filterModel[catColId] : undefined;
    if (options.clickAction === 'filter' && catColId && catFilter) {
      hasFilterSelection = true;
      const restModel = { ...filterModel };
      delete restModel[catColId];
      const baseNodes = api.getAllRows().filter((n) => !n.isGroupRow);
      nodes = filterRowNodes(
        baseNodes,
        allCols as ResolvedColDef<TData, unknown>[],
        restModel,
        api.getQuickFilter(),
        api,
        true,
        // The app's external filter too (a core without it passes every row)
        typeof api.doesRowPassExternalFilter === 'function'
          ? (n) => api.doesRowPassExternalFilter(n)
          : null,
      );
      const catColDef = allCols.find((c) => c.colId === catColId);
      const catMeta = metas.find((m) => m.colId === catColId);
      if (catColDef && catMeta) {
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i]!;
          if (matchesColumnFilter(node, catColDef, catFilter, api)) {
            activeCategories.add(getCategoryDisplay(node, i, catMeta).label);
          }
        }
      }
    } else {
      const filtered = api.getFilteredRows();
      nodes = filtered.length > 0 ? filtered : api.getDisplayedRows().filter((n) => !n.isGroupRow);
    }
  }

  if (nodes.length === 0) return emptyModel();
  return extractFromNodes(
    plotOptions,
    locale,
    api,
    metas,
    nodes,
    rangeColIds,
    activeCategories,
    hasFilterSelection,
    type,
    stacked,
  );
}

function extractFromNodes<TData>(
  options: ChartOptions<TData>,
  locale: ChartLocaleText,
  api: GridApi<TData> | undefined,
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  rangeColIds: string[] | null,
  activeCategories: Set<string>,
  hasFilterSelection: boolean,
  type: ChartType,
  stacked: boolean,
): ExtractedChartModel<TData> {
  let categoryMeta: ChartColumnMeta<TData> | undefined;
  let seriesDefs: ChartSeriesDef<TData>[];

  if (rangeColIds && rangeColIds.length > 0 && api) {
    const resolved = resolveCategoryAndSeriesFromRange(options, metas, nodes, rangeColIds, api);
    categoryMeta = resolved.categoryMeta;
    seriesDefs = resolved.seriesDefs;
  } else {
    categoryMeta = pickCategory(options, metas, nodes, api);
    // A scatter chart plots a point a row, so it does not combine the rows of a category
    seriesDefs = resolveNormalizedSeries(
      options,
      metas,
      nodes,
      null,
      categoryMeta?.colId,
      type === 'scatter' ? undefined : categoryMeta,
    );
  }

  if (type === 'scatter') {
    return extractScatterModel(
      options,
      api,
      metas,
      nodes,
      rangeColIds,
      categoryMeta,
      seriesDefs,
      activeCategories,
      hasFilterSelection,
      stacked,
    );
  }

  if (seriesDefs.length === 0) {
    return {
      type,
      stacked,
      categories: [],
      rawCategories: [],
      categoryColId: categoryMeta?.colId,
      categoryHeaderName: categoryMeta?.headerName,
      series: [],
      scatterPoints: [],
      scatterXFormatter: formatChartValue,
      scatterYFormatter: formatChartValue,
      activeCategories,
      hasFilterSelection,
      totalValue: 0,
      isEmpty: true,
    };
  }

  const seriesMetas = seriesDefs.map((def) => {
    const meta = resolveFieldMeta(def.field, metas);
    return {
      def,
      meta,
      label: def.label ?? meta?.headerName ?? formatFieldTitle(def.field),
      formatter: makeFormatter(meta, api, def.valueFormatter),
    };
  });

  // Group rows by category key
  interface Bucket {
    label: string;
    raw: unknown;
    rows: TData[];
    rowIds: string[];
    perSeriesNums: number[][];
    firstDay: string | null;
    lastDay: string | null;
    filterKeys: Set<string>;
  }
  const isDateCategory =
    categoryMeta?.dataType === 'date' ||
    (categoryMeta?.colDef ? resolveColumnFilterType(categoryMeta.colDef) === 'date' : false);

  const buckets: Bucket[] = [];
  const bucketMap = new Map<string, Bucket>();
  let hasDuplicateCategory = false;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const { label, raw, key } = getCategoryDisplay(node, i, categoryMeta);
    let bucket = bucketMap.get(label);
    if (!bucket) {
      bucket = {
        label,
        raw,
        rows: [],
        rowIds: [],
        perSeriesNums: seriesMetas.map(() => []),
        firstDay: null,
        lastDay: null,
        filterKeys: new Set(),
      };
      bucketMap.set(label, bucket);
      buckets.push(bucket);
    } else {
      hasDuplicateCategory = true;
    }
    if (isDateCategory) {
      const day = toDayKey(raw);
      if (day !== null) {
        if (bucket.firstDay === null || day < bucket.firstDay) bucket.firstDay = day;
        if (bucket.lastDay === null || day > bucket.lastDay) bucket.lastDay = day;
      }
    }
    bucket.filterKeys.add(key);
    bucket.rows.push(node.data);
    if (api) bucket.rowIds.push(node.id);

    for (let s = 0; s < seriesMetas.length; s++) {
      const sm = seriesMetas[s]!;
      const rawVal = sm.def.valueGetter ? sm.def.valueGetter(node.data) : sm.meta?.nodeToRaw(node);
      const n = toFiniteNumber(rawVal);
      if (n !== null) bucket.perSeriesNums[s]!.push(n);
    }
  }

  // Sort chronological dates when the category column is a date
  if (categoryMeta?.dataType === 'date' && buckets.length > 1) {
    const times = new Map(buckets.map((b) => [b, toTimeValue(b.raw)]));
    buckets.sort((a, b) => {
      const ta = times.get(a) ?? null;
      const tb = times.get(b) ?? null;
      if (ta !== null && tb !== null) return ta - tb;
      // Values that are not a date go after the dates, in the order of their text
      if (ta !== null) return -1;
      if (tb !== null) return 1;
      return String(a.raw ?? a.label).localeCompare(String(b.raw ?? b.label));
    });
  }

  const effectiveSeries =
    type === 'pie' || type === 'donut' ? seriesMetas.slice(0, 1) : seriesMetas;
  const categoryDays = isDateCategory ? categoryDayRanges(buckets) : undefined;
  const categoryFilterKeys = new Map(buckets.map((b) => [b.label, [...b.filterKeys]]));

  // Pie / Donut slice bucketing (top N + Other)
  if ((type === 'pie' || type === 'donut') && effectiveSeries.length === 1) {
    const sm = effectiveSeries[0]!;
    const colAgg =
      typeof sm.meta?.colDef?.aggFunc === 'string' ? sm.meta.colDef.aggFunc : undefined;
    const groupAgg: ChartAggFunc = sm.def.aggFunc ?? options.aggFunc ?? colAgg ?? 'sum';
    const agg: ChartAggFunc =
      sm.def.aggFunc ?? options.aggFunc ?? colAgg ?? (hasDuplicateCategory ? 'sum' : 'none');

    const slices = buckets
      .map((b) => {
        const nums = b.perSeriesNums[0]!;
        const value = agg === 'none' ? (nums[0] ?? 0) : aggregateValues(nums, agg, b.rows.length);
        return {
          label: b.label,
          raw: b.raw,
          value: Math.max(0, value),
          rows: b.rows,
          rowIds: b.rowIds,
          isOther: false,
        };
      })
      .filter((s) => Number.isFinite(s.value) && s.value > 0)
      .sort((a, b) => b.value - a.value);

    // Capped at the palette size: beyond it slice colours repeat ("Other" is neutral grey)
    const maxSlices = Math.min(CHART_PALETTE_SIZE, Math.max(2, options.maxSlices ?? 8));
    let finalSlices = slices;
    if (slices.length > maxSlices) {
      const head = slices.slice(0, maxSlices - 1);
      const tail = slices.slice(maxSlices - 1);
      const otherValue = tail.reduce((acc, s) => acc + s.value, 0);
      const otherRows = tail.flatMap((s) => s.rows);
      const otherRowIds = tail.flatMap((s) => s.rowIds);
      finalSlices = [
        ...head,
        {
          label: locale.chartOther,
          raw: locale.chartOther,
          value: otherValue,
          rows: otherRows,
          rowIds: otherRowIds,
          isOther: true,
        },
      ];
    }

    const totalValue = finalSlices.reduce((acc, s) => acc + s.value, 0);
    if (totalValue <= 0 || finalSlices.length === 0) {
      return {
        type,
        stacked,
        categories: [],
        rawCategories: [],
        categoryColId: categoryMeta?.colId,
        categoryHeaderName: categoryMeta?.headerName,
        series: [],
        scatterPoints: [],
        scatterXFormatter: formatChartValue,
        scatterYFormatter: formatChartValue,
        activeCategories,
        hasFilterSelection,
        totalValue: 0,
        isEmpty: true,
      };
    }

    const datums: ChartDatum<TData>[] = finalSlices.map((s) => ({
      seriesId: sm.def.field,
      seriesLabel: sm.label,
      category: s.label,
      rawCategory: s.raw,
      value: s.value,
      formattedValue: sm.formatter(s.value),
      percentage: (s.value / totalValue) * 100,
      rows: s.rows,
      rowIds: s.rowIds,
      ...(s.isOther ? { isOther: true } : {}),
    }));

    return {
      type,
      stacked: false,
      categories: finalSlices.map((s) => s.label),
      rawCategories: finalSlices.map((s) => s.raw),
      categoryColId: categoryMeta?.colId,
      categoryHeaderName: categoryMeta?.headerName,
      series: [
        {
          id: sm.def.field,
          label: sm.label,
          colorIndex: 0,
          colorOverride: sm.def.color,
          formatter: sm.formatter,
          datums,
          aggFunc: groupAgg,
        },
      ],
      scatterPoints: [],
      scatterXFormatter: formatChartValue,
      scatterYFormatter: formatChartValue,
      activeCategories,
      hasFilterSelection,
      totalValue,
      isEmpty: false,
      categoryDays,
      categoryFilterKeys,
      groupsRows: hasDuplicateCategory,
    };
  }

  // Categorical bar / column / line / area
  const twoAxes = !stacked && (type === 'line' || type === 'area' || type === 'column');
  const seriesModels: ExtractedSeries<TData>[] = effectiveSeries.map((sm, sIdx) => {
    const colAgg =
      typeof sm.meta?.colDef?.aggFunc === 'string' ? sm.meta.colDef.aggFunc : undefined;
    const groupAgg: ChartAggFunc = sm.def.aggFunc ?? options.aggFunc ?? colAgg ?? 'sum';
    const agg: ChartAggFunc =
      sm.def.aggFunc ?? options.aggFunc ?? colAgg ?? (hasDuplicateCategory ? 'sum' : 'none');

    const datums: Array<ChartDatum<TData> | null> = buckets.map((b) => {
      const nums = b.perSeriesNums[sIdx]!;
      if (agg !== 'count' && nums.length === 0) return null;
      const val = agg === 'none' ? nums[0]! : aggregateValues(nums, agg, b.rows.length);
      if (!Number.isFinite(val)) return null;
      return {
        seriesId: sm.def.field,
        seriesLabel: sm.label,
        category: b.label,
        rawCategory: b.raw,
        value: val,
        formattedValue: sm.formatter(val),
        rows: b.rows,
        rowIds: b.rowIds,
      };
    });

    return {
      id: sm.def.field,
      label: sm.label,
      colorIndex: sIdx,
      colorOverride: sm.def.color,
      formatter: sm.formatter,
      datums,
      aggFunc: groupAgg,
      ...(twoAxes && sm.def.valueAxis === 'secondary' ? { valueAxis: 'secondary' as const } : null),
    };
  });

  // More categories than a chart can show are sampled, keeping the lowest and highest of
  // each stretch so that the shape stays. The chart says that it shows a sample.
  let categories = buckets.map((b) => b.label);
  let rawCategories = buckets.map((b) => b.raw);
  let sampled: ExtractedChartModel<TData>['sampled'];
  const maxCategories =
    type === 'line' || type === 'area' ? MAX_UNAGGREGATED_POINTS : MAX_BAR_CATEGORIES;
  if (categories.length > maxCategories) {
    const total = categories.length;
    const firstNums = seriesModels[0]?.datums.map((d) => (d ? d.value : null)) ?? [];
    const keep = downsampleMinMaxIndices(firstNums, maxCategories);
    categories = keep.map((i) => categories[i]!);
    rawCategories = keep.map((i) => rawCategories[i]);
    for (const ser of seriesModels) {
      ser.datums = keep.map((i) => ser.datums[i] ?? null);
    }
    sampled = { shown: categories.length, total };
  }

  let totalValue = 0;
  let hasAnyValue = false;
  for (const ser of seriesModels) {
    for (const d of ser.datums) {
      if (d) {
        hasAnyValue = true;
        totalValue += d.value;
      }
    }
  }

  // Compute stacked percentages for tooltip context
  if (stacked && hasAnyValue) {
    for (let i = 0; i < categories.length; i++) {
      let colSum = 0;
      for (const ser of seriesModels) {
        const d = ser.datums[i];
        if (d) colSum += Math.abs(d.value);
      }
      if (colSum > 0) {
        for (const ser of seriesModels) {
          const d = ser.datums[i];
          if (d) d.percentage = (Math.abs(d.value) / colSum) * 100;
        }
      }
    }
  }

  return {
    type,
    stacked,
    categories,
    rawCategories,
    categoryColId: categoryMeta?.colId,
    categoryHeaderName: categoryMeta?.headerName,
    series: seriesModels,
    scatterPoints: [],
    scatterXFormatter: formatChartValue,
    scatterYFormatter: formatChartValue,
    activeCategories,
    hasFilterSelection,
    totalValue,
    isEmpty: !hasAnyValue,
    sampled,
    categoryDays,
    categoryFilterKeys,
    groupsRows: hasDuplicateCategory,
  };
}

function extractScatterModel<TData>(
  options: ChartOptions<TData>,
  api: GridApi<TData> | undefined,
  metas: ChartColumnMeta<TData>[],
  nodes: RowNode<TData>[],
  rangeColIds: string[] | null,
  categoryMeta: ChartColumnMeta<TData> | undefined,
  seriesDefs: ChartSeriesDef<TData>[],
  activeCategories: Set<string>,
  hasFilterSelection: boolean,
  stacked: boolean,
): ExtractedChartModel<TData> {
  const numericCandidates = metas.filter((m) => isNumericMeta(m, nodes));
  const rangeNumeric = rangeColIds
    ? rangeColIds
        .map((id) => metas.find((m) => m.colId === id))
        .filter((m): m is ChartColumnMeta<TData> => Boolean(m && isNumericMeta(m, nodes)))
    : [];

  const xFieldName = options.xField ?? seriesDefs[0]?.field ?? rangeNumeric[0]?.colId;
  const yFieldName =
    options.yField ??
    seriesDefs[1]?.field ??
    rangeNumeric.find((m) => m.colId !== xFieldName)?.colId ??
    numericCandidates.find((m) => m.colId !== xFieldName)?.colId;

  const xMeta = resolveFieldMeta(xFieldName, metas);
  const yMeta = resolveFieldMeta(yFieldName, metas);
  const sizeMeta = options.sizeField ? resolveFieldMeta(options.sizeField, metas) : undefined;

  const xFormatter = makeFormatter(xMeta, api, seriesDefs[0]?.valueFormatter);
  const yFormatter = makeFormatter(yMeta, api, seriesDefs[1]?.valueFormatter);
  const sizeFormatter = makeFormatter(sizeMeta, api);

  const rawPoints: ExtractedScatterPoint<TData>[] = [];
  const groupColorMap = new Map<string, number>();

  // Only rows with both an x and a y can be drawn; more of them than fit are sampled
  const drawable: ScatterCandidate[] = [];
  for (let idx = 0; idx < nodes.length; idx++) {
    const node = nodes[idx]!;
    const x = toFiniteNumber(xMeta ? xMeta.nodeToRaw(node) : idx + 1);
    const y = toFiniteNumber(yMeta ? yMeta.nodeToRaw(node) : undefined);
    if (x !== null && y !== null) drawable.push({ idx, x, y });
  }
  const picked = sampleScatterCandidates(drawable, MAX_UNAGGREGATED_POINTS);

  for (const { idx, x, y } of picked) {
    const node = nodes[idx]!;
    const sizeRaw = sizeMeta ? sizeMeta.nodeToRaw(node) : undefined;
    const size = sizeRaw !== undefined ? (toFiniteNumber(sizeRaw) ?? undefined) : undefined;
    const cat = categoryMeta
      ? getCategoryDisplay(node, idx, categoryMeta)
      : { label: String(idx + 1), raw: idx + 1 };

    const groupKey = categoryMeta ? cat.label : (yMeta?.headerName ?? 'Series');
    let colorIndex = groupColorMap.get(groupKey);
    if (colorIndex === undefined) {
      colorIndex = categoryMeta ? groupColorMap.size : 0;
      groupColorMap.set(groupKey, colorIndex);
    }

    const datum: ChartDatum<TData> = {
      seriesId: groupKey,
      seriesLabel: yMeta?.headerName ?? groupKey,
      category: cat.label,
      rawCategory: cat.raw,
      value: y,
      formattedValue: yFormatter(y),
      xValue: x,
      yValue: y,
      sizeValue: size,
      rows: [node.data],
      rowIds: api ? [node.id] : [],
    };

    rawPoints.push({
      seriesId: groupKey,
      seriesLabel: categoryMeta ? cat.label : (yMeta?.headerName ?? 'Series'),
      colorIndex,
      category: cat.label,
      rawCategory: cat.raw,
      x,
      y,
      size,
      formattedX: xFormatter(x),
      formattedY: yFormatter(y),
      formattedSize: size !== undefined ? sizeFormatter(size) : undefined,
      datum,
    });
  }

  // Group into legend series when a category column has <= 8 distinct values
  const legendSeries: ExtractedSeries<TData>[] = [];
  const groupedByCategory = Boolean(categoryMeta) && groupColorMap.size <= 8;
  if (!groupedByCategory && yMeta) {
    // One series: every point belongs to it and has its colour, so the legend matches the dots
    for (const p of rawPoints) {
      p.seriesId = yMeta.colId;
      p.colorIndex = 0;
      p.datum.seriesId = yMeta.colId;
    }
  }
  if (categoryMeta && groupedByCategory) {
    for (const [label, colorIndex] of groupColorMap.entries()) {
      legendSeries.push({
        id: label,
        label,
        colorIndex,
        formatter: yFormatter,
        datums: [],
      });
    }
  } else if (yMeta) {
    legendSeries.push({
      id: yMeta.colId,
      label: yMeta.headerName,
      colorIndex: 0,
      formatter: yFormatter,
      datums: [],
    });
  }

  return {
    type: 'scatter',
    stacked,
    categories: rawPoints.map((p) => p.category),
    rawCategories: rawPoints.map((p) => p.rawCategory),
    categoryColId: categoryMeta?.colId,
    categoryHeaderName: categoryMeta?.headerName,
    series: legendSeries,
    scatterPoints: rawPoints,
    scatterXColId: xMeta?.colId,
    scatterYColId: yMeta?.colId,
    scatterXLabel: xMeta?.headerName ?? 'X',
    scatterYLabel: yMeta?.headerName ?? 'Y',
    scatterSizeLabel: sizeMeta?.headerName,
    scatterXFormatter: xFormatter,
    scatterYFormatter: yFormatter,
    activeCategories,
    hasFilterSelection,
    totalValue: rawPoints.length,
    isEmpty: rawPoints.length === 0,
    sampled:
      rawPoints.length < drawable.length
        ? { shown: rawPoints.length, total: drawable.length }
        : undefined,
  };
}
