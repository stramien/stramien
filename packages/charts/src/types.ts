import type { GridApi, GridThemeMode, ResolvedColDef, RowNode } from '@stramien/core';

/** Supported chart families / variants in `@stramien/charts`. */
export type ChartType = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter';

/** Which rows from a linked `GridApi` a chart reads. */
export type ChartScope = 'filtered' | 'displayed' | 'all' | 'selected' | 'cellRange';

/** What clicking a bar, slice, or point does on a `GridApi`-linked chart. */
export type ChartClickAction = 'none' | 'filter' | 'select';

/** Aggregation applied when multiple rows share the same category value. */
export type ChartAggFunc = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'none';

/**
 * The value axis a series is plotted on. `'primary'` is the axis beside the category labels'
 * start (the left), `'secondary'` the one on the far side of the plot (the right).
 */
export type ChartValueAxis = 'primary' | 'secondary';

/** Colour of a reference line, from the grid's status colours (`'neutral'`: the axis text colour). */
export type ChartReferenceLineTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

/** A dashed marker line across the plot, at a category or at a value. */
export interface ChartReferenceLine {
  /**
   * `'category'`: a line across the category axis at the category `value` names (vertical on
   * column, line and area charts). `'value'`: a line at the number `value` on the value axis.
   */
  axis: 'category' | 'value';
  /**
   * For a category line, the category: its label, its value, or a date (a `Date`, a timestamp
   * or a `YYYY-MM-DD` text), which on a date category falls on that day, in the category whose
   * days hold it, or between the two dates around it. For a value line, a number.
   */
  value: string | number | Date;
  /** Text beside the line, inside the plot. Shortened with … when it does not fit. */
  label?: string;
  /** Colour of the line and its label (default `'neutral'`). */
  tone?: ChartReferenceLineTone;
  /** For a value line on a chart with a secondary axis: the axis `value` is on (default `'primary'`). */
  valueAxis?: ChartValueAxis;
}

/** Explicit series configuration (or pass column id / field strings directly). */
export interface ChartSeriesDef<TData = Record<string, unknown>> {
  /** Column id (or property path) providing numeric values for this series. */
  field: string;
  /** Legend and tooltip label (defaults to the grid column's `headerName` or formatted `field`). */
  label?: string;
  /** CSS color override (defaults to `--st-chart-1..8`). */
  color?: string;
  /** Per-series aggregation override. */
  aggFunc?: ChartAggFunc;
  /** Optional custom value formatter for tooltips and axis labels. */
  valueFormatter?: (value: number) => string;
  /** Optional value extractor when plotting plain `data` without grid columns. */
  valueGetter?: (row: TData) => unknown;
  /**
   * The value axis of this series on `line`, `area` and `column` charts (default `'primary'`).
   * Series on the `'secondary'` axis get a scale of their own, labelled on the right of the plot.
   * Ignored on stacked charts and on `bar`, `pie`, `donut` and `scatter` charts.
   */
  valueAxis?: ChartValueAxis;
}

export type ChartSeriesInput<TData = Record<string, unknown>> = string | ChartSeriesDef<TData>;

/** Normalized data point passed to `onDatumClick` and tooltips. */
export interface ChartDatum<TData = Record<string, unknown>> {
  seriesId: string;
  seriesLabel: string;
  category: string;
  rawCategory: unknown;
  value: number;
  formattedValue: string;
  xValue?: number;
  yValue?: number;
  sizeValue?: number;
  /** Percentage of total (populated for pie / donut and stacked charts). */
  percentage?: number;
  /** Source rows represented by this point / bar / slice. */
  rows: TData[];
  /** Grid row ids represented by this datum (empty for plain `data` arrays). */
  rowIds: string[];
  /**
   * `true` on the slice of a pie or donut that adds up the categories beyond `maxSlices`
   * (labelled with the locale's `chartOther`). Not set on a real category, even one whose
   * text is the same. Clicking this slice does not filter the grid.
   */
  isOther?: boolean;
}

export interface ChartDatumClickEvent<TData = Record<string, unknown>> {
  datum: ChartDatum<TData>;
  chart: ChartInstance<TData>;
  event: MouseEvent | KeyboardEvent;
}

export interface ChartLocaleText {
  chartSelection: string;
  chartToolbarToggle: string;
  chartTitleDefault: string;
  chartTypeColumn: string;
  chartTypeBar: string;
  chartTypeLine: string;
  chartTypeArea: string;
  chartTypePie: string;
  chartTypeDonut: string;
  chartTypeScatter: string;
  chartStacked: string;
  chartDownloadSvg: string;
  chartDownloadPng: string;
  chartClose: string;
  chartNoData: string;
  chartOther: string;
  chartTotal: string;
  chartScopeCells: string;
  chartScopeFiltered: string;
  chartScopeSelected: string;
  chartScopeAll: string;
  chartScopeDisplayed: string;
  /** Label of the picker for the column a docked chart plots by. */
  chartCategory: string;
  /** Label of the picker for the columns a docked chart plots. */
  chartValues: string;
  /** Label of the picker for how a docked chart combines rows that share a category. */
  chartAggregation: string;
  chartAggSum: string;
  chartAggAvg: string;
  chartAggMin: string;
  chartAggMax: string;
  chartAggCount: string;
  /** Shown in that picker while the values are combined in different ways. */
  chartAggMixed: string;
  /** Scope label in the server-side row model, where the grid holds only the rows it loaded. */
  chartScopeLoaded: string;
  /** Shown when a chart draws a sample; `{shown}` and `{total}` are replaced by the counts. */
  chartSampled: string;
  chartResizePanel: string;
  /** A series on the secondary value axis, in the legend and for screen readers; `{series}` is its name. */
  chartSeriesSecondaryAxis: string;
  /** A reference line without a label, for screen readers; `{value}` is where it is. */
  chartReferenceLine: string;
  /** A reference line with a label, for screen readers; `{label}` and `{value}` are replaced. */
  chartReferenceLineLabelled: string;
}

export interface ChartOptions<TData = Record<string, unknown>> {
  /** Linked Stramien grid API (reacts automatically to filtering, sorting, edits, and themes). */
  api?: GridApi<TData>;
  /** Plain array of row objects for standalone charts or Master–Detail panels. */
  data?: TData[];
  /** Chart type (default `'column'`). */
  type?: ChartType;
  /** Which grid rows to plot when `api` is provided (default `'filtered'`). */
  scope?: ChartScope;
  /** Category / X-axis column id or field (auto-detected from data or range when omitted). */
  category?: string;
  /**
   * Value series column id(s), field(s), or `ChartSeriesDef` objects.
   * For `scatter`: first is X, second is Y (or use `xField` / `yField`).
   * When omitted, the chart picks numeric columns on one scale; when it combines rows, only
   * the columns whose `aggFunc` adds up (`sum`, `count`) if there are any.
   */
  values?: Array<ChartSeriesInput<TData>>;
  /** Explicit X numeric column id/field for `scatter` charts. */
  xField?: string;
  /** Explicit Y numeric column id/field for `scatter` charts. */
  yField?: string;
  /** Optional 3rd numeric column id/field controlling point radius in `scatter` charts. */
  sizeField?: string;
  /** Stack multiple series on `column`, `bar`, or `area` charts. */
  stacked?: boolean;
  /** Aggregation when grouping duplicate category values (default `'sum'`, or column `aggFunc`). */
  aggFunc?: ChartAggFunc;
  /**
   * Max slices shown in `pie` / `donut` before rolling the rest into `"Other"` (default `8`, at
   * most `8`: the size of the palette, so no two slices share a colour). "Other" is drawn in the
   * neutral `--st-chart-other`.
   */
  maxSlices?: number;
  /** Chart header title. */
  title?: string;
  /** Optional subtitle below the title. */
  subtitle?: string;
  /** Show interactive legend pills (default `true` when multiple series or pie/donut). */
  legend?: boolean;
  /** Show subtle horizontal/vertical axis gridlines (default `true`). */
  gridlines?: boolean;
  /** Show numeric value labels on bars/points when space permits (default `false`). */
  dataLabels?: boolean;
  /**
   * Dashed marker lines at a category (a launch date) or at a value (a target) on `column`,
   * `bar`, `line` and `area` charts. A line whose category the chart does not have, or whose
   * value is outside its axis, is left out. Ignored on `pie`, `donut` and `scatter` charts.
   */
  referenceLines?: ChartReferenceLine[];
  /** Explicit chart height in px (defaults to container height or `240`). */
  height?: number;
  /** Theme mode when used without a parent `.st-grid` (`'auto' | 'light' | 'dark' | 'inherit'`). */
  theme?: GridThemeMode;
  /** What clicking a datum does on a `GridApi`-bound chart (default `'none'`). */
  clickAction?: ChartClickAction;
  /** Accessible `aria-label` for the chart region. */
  ariaLabel?: string;
  /** Text shown when no chartable values are available. */
  emptyMessage?: string;
  /** Override UI strings used by tooltips and labels. */
  localeText?: Partial<ChartLocaleText>;
  /** Fired when a user clicks or activates (Enter/Space) a bar, slice, or point. */
  onDatumClick?: (event: ChartDatumClickEvent<TData>) => void;
}

export interface ChartInstance<TData = Record<string, unknown>> {
  update: (options: Partial<ChartOptions<TData>>) => void;
  refresh: () => void;
  exportSvg: (fileName?: string) => string;
  exportPng: (fileName?: string) => Promise<void>;
  getElement: () => HTMLElement;
  destroy: () => void;
}

/** Configuration for `gridCharts()` / `attachGridCharts()`. */
export interface GridChartsOptions<TData = Record<string, unknown>> {
  /** Dock position inside the grid (default `'bottom'`). */
  position?: 'bottom' | 'right';
  /** Open the docked chart panel immediately on mount (default `false`). */
  open?: boolean;
  /** Default chart type when opened (default `'column'`). */
  defaultType?: ChartType;
  /** Scope used when opened without a multi-cell range selected (default `'filtered'`). */
  fallbackScope?: Exclude<ChartScope, 'cellRange'>;
  /**
   * Initial panel size in px (height for `'bottom'`, default `260`; width for `'right'`, default
   * `380`). Without it, a bottom panel takes at most 45% of the grid's height.
   */
  panelSize?: number;
  /** Add a "Chart" toggle button to the grid toolbar (default `false`). */
  toolbarButton?: boolean;
  /** Allowed chart types in the switcher (defaults to all 7). */
  allowedTypes?: ChartType[];
  /**
   * Add "Chart Selection" to the context menu of the grid's cells (default `true`). This turns
   * the grid's context menu on, also when the grid has `contextMenu` unset; `false` leaves the
   * menu as the grid has it, and the panel then opens from `toolbarButton` or the handle of
   * `attachGridCharts()`.
   */
  contextMenu?: boolean;
  /** Custom context menu label (defaults to localized "Chart Selection"). */
  contextMenuLabel?: string;
  /**
   * Show the Category and Values pickers in the panel, with which the user chooses the
   * columns of the chart (default `true`). They are off while the chart plots a cell range.
   */
  columnPicker?: boolean;
  /** Chart interaction mode inside the docked panel (default `'none'`). */
  clickAction?: ChartClickAction;
  /** Localized chart panel strings. */
  localeText?: Partial<ChartLocaleText>;
  /** Called whenever the docked chart panel opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /**
   * Options for the docked chart. `category` and `values` are the columns it starts with,
   * until the user picks others in the panel; `stacked` is the starting state of that button.
   * `title` and `subtitle` head the chart.
   */
  chartOptions?: Partial<
    Pick<
      ChartOptions<TData>,
      | 'category'
      | 'values'
      | 'aggFunc'
      | 'stacked'
      | 'maxSlices'
      | 'title'
      | 'subtitle'
      | 'gridlines'
      | 'dataLabels'
      | 'referenceLines'
      | 'onDatumClick'
    >
  >;
}

export interface GridChartsHandle<TData = Record<string, unknown>> {
  open: (scope?: ChartScope) => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
  setType: (type: ChartType) => void;
  update: (options: Partial<GridChartsOptions<TData>>) => void;
  destroy: () => void;
}

/** Internal resolved column metadata used by extraction & formatting. */
export interface ChartColumnMeta<TData = Record<string, unknown>> {
  colId: string;
  headerName: string;
  dataType?: 'text' | 'number' | 'date' | 'boolean';
  colDef?: ResolvedColDef<TData, unknown>;
  nodeToRaw: (node: RowNode<TData>) => unknown;
  nodeToFormatted: (node: RowNode<TData>, raw: unknown) => string;
  /**
   * The text the grid's set filter keys a cell by (the raw number of a number column without a
   * `valueFormatter`, not its display format). Default: `nodeToFormatted`.
   */
  nodeToKeyText?: (node: RowNode<TData>, raw: unknown) => string;
}
