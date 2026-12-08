import type {
  CellClassParams,
  CellRendererParams,
  CellTone,
  ColDef,
  ColumnTypeDef,
  GridApi,
  VanillaCellRendererFn,
} from '../api/types.js';
import {
  markPasteNumberParser,
  normalizeShownText,
  parsePastedNumber,
  shiftDecimal,
} from '../editing/clipboard.js';
import {
  createTranslator,
  type LocaleTextKey,
  type LocaleTextParams,
} from '../i18n/locale-text.js';
import {
  getGridLocale,
  getNumberFormat,
  isPlainNumberText,
  markAverageInput,
  markSetKeyCodec,
} from '../values/cell-value.js';
import { isSafeImageUrl } from '../values/url-safety.js';
import { toBooleanValue } from '../values/value-semantics.js';

/**
 * Shared brand symbol recognized by framework adapters (`@stramien/react`, `@stramien/vue`, etc.)
 * so built-in and user-marked vanilla DOM cell renderers bypass framework portal/teleport overhead.
 */
export const VANILLA_RENDERER_SYMBOL = Symbol.for('stramien.vanilla-renderer');

/**
 * Marks a function as a plain DOM cell renderer so framework adapters let `@stramien/core`
 * mount its returned `HTMLElement` or string directly without framework wrapper overhead.
 */
export function markVanillaRenderer<TData = Record<string, unknown>, TValue = unknown>(
  fn: VanillaCellRendererFn<TData, TValue>,
): VanillaCellRendererFn<TData, TValue> {
  Object.defineProperty(fn, VANILLA_RENDERER_SYMBOL, { value: true, configurable: true });
  return fn;
}

/**
 * A grid text for a preset default, read when the cell renders so it follows `localeText`.
 * Reads the API defensively: formatters called without one get the English default.
 */
function presetText<TData>(
  api: GridApi<TData> | undefined,
  key: LocaleTextKey,
  params?: LocaleTextParams,
): string {
  const overrides = typeof api?.getLocaleText === 'function' ? api.getLocaleText() : undefined;
  return createTranslator(() => overrides)(key, params);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * A number preset whose formatter fixes its own decimals: averages in the summary row, the
 * selected-cells summary and column insights reach it unrounded (`0.0012` stays `0.0012`).
 */
function withExactAverages<TData>(
  col: Partial<ColDef<TData, number>>,
): Partial<ColDef<TData, number>> {
  if (col.valueFormatter) markAverageInput(col.valueFormatter, 'exact');
  return col;
}

/**
 * `Intl.NumberFormat` throws a `RangeError` when `minimumFractionDigits` exceeds
 * `maximumFractionDigits`. Raise the maximum to the minimum instead, whether the maximum is
 * the preset default or an explicit, smaller value.
 */
function resolveFractionDigits(
  minimum: number | undefined,
  maximum: number | undefined,
  defaultMaximum: number,
): { minimumFractionDigits: number; maximumFractionDigits: number } {
  const minimumFractionDigits = minimum ?? 0;
  return {
    minimumFractionDigits,
    maximumFractionDigits: Math.max(maximum ?? defaultMaximum, minimumFractionDigits),
  };
}

function signClassFor(value: unknown, colorizeSign: boolean): string[] {
  const classes = ['st-col-numeric'];
  if (!colorizeSign) return classes;
  const n = toFiniteNumber(value);
  if (n === null) return classes;
  if (n > 0) classes.push('st-num-pos');
  else if (n < 0) classes.push('st-num-neg');
  else classes.push('st-num-zero');
  return classes;
}

export interface CurrencyColumnOptions {
  /** BCP 47 locale (default `'en-US'`). */
  locale?: string;
  /** ISO 4217 currency code (default `'USD'`). */
  currency?: string;
  /** Minimum fraction digits (default `0`). */
  minimumFractionDigits?: number;
  /**
   * Maximum fraction digits (default `2`, or `1` when `compact: true`). Raised to
   * `minimumFractionDigits` when smaller.
   */
  maximumFractionDigits?: number;
  /** `'accounting'` renders negatives in parentheses, e.g. `($1,250)`. */
  currencySign?: 'standard' | 'accounting';
  /** Controls explicit `+`/`-` sign rendering. */
  signDisplay?: 'auto' | 'always' | 'exceptZero' | 'never';
  /** Compact notation (`$1.4M`, `$42K`). */
  compact?: boolean;
  /** Apply semantic positive (green) / negative (red) text coloring. */
  colorizeSign?: boolean;
  /** Horizontal alignment (default `'right'`). */
  align?: 'left' | 'center' | 'right';
}

/**
 * Decimals as an Excel number format: `0.00` for 2, `0.0#` for 1 to 2. A format with optional
 * decimals only would leave a dangling point on whole numbers (`85.`), so 0 to 1 becomes `0.0`.
 */
function excelDecimals(formatter: Intl.NumberFormat): string {
  const { minimumFractionDigits: min = 0, maximumFractionDigits: max = 0 } =
    formatter.resolvedOptions();
  if (max <= 0) return '0';
  if (min === 0) return `0.${'0'.repeat(max)}`;
  return `0.${'0'.repeat(min)}${'#'.repeat(Math.max(0, max - min))}`;
}

/** The Excel format for a currency formatter: the symbol where the locale puts it. */
function excelCurrencyFormat(formatter: Intl.NumberFormat, accounting: boolean): string {
  const parts = formatter.formatToParts(1);
  const symbolAt = parts.findIndex((part) => part.type === 'currency');
  const numberAt = parts.findIndex((part) => part.type === 'integer');
  const symbol = symbolAt >= 0 ? parts[symbolAt]!.value.replace(/"/g, '') : '';
  const spaced = parts.some((part) => part.type === 'literal' && /\s/.test(part.value));
  const gap = spaced ? ' ' : '';
  const amount = `#,##${excelDecimals(formatter)}`;
  const positive = !symbol
    ? amount
    : symbolAt < numberAt
      ? `"${symbol}"${gap}${amount}`
      : `${amount}${gap}"${symbol}"`;
  return accounting ? `${positive};(${positive})` : positive;
}

/**
 * Built-in financial / currency column preset using native `Intl.NumberFormat`
 * with tabular numerals, right alignment, numeric sorting/filtering, and optional accounting notation.
 */
export function currencyColumn<TData = Record<string, unknown>>(
  options: CurrencyColumnOptions = {},
): Partial<ColDef<TData, number>> {
  const {
    locale = 'en-US',
    currency = 'USD',
    currencySign = 'standard',
    signDisplay = 'auto',
    compact = false,
    colorizeSign = false,
    align = 'right',
  } = options;

  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    ...resolveFractionDigits(
      options.minimumFractionDigits,
      options.maximumFractionDigits,
      compact ? 1 : 2,
    ),
    currencySign,
    signDisplay,
    notation: compact ? 'compact' : 'standard',
  });

  const symbol = formatter.formatToParts(1).find((part) => part.type === 'currency')?.value ?? '';
  // Paste reads the amounts this column shows: its locale's separators, and compact amounts
  // ($1.4M) as the amount they show, or skipped when no amount shows as that text
  const parse = (text: string): number | null => {
    if (!compact) return parsePastedNumber(text, locale);
    // Abbreviations such as `Mio.` or `mln.` go, with their dot
    const n = parsePastedNumber(text.replace(/\p{L}+\.?/gu, ' '), locale);
    if (n === null) return null;
    const shown = normalizeShownText(text);
    for (const digits of [0, 3, 6, 9, 12]) {
      const amount = shiftDecimal(n, digits);
      if (normalizeShownText(formatter.format(amount)) === shown) return amount;
    }
    return /\p{L}/u.test(text.split(symbol).join('')) ? null : n;
  };

  return withExactAverages<TData>({
    dataType: 'number',
    filter: 'number',
    cellEditor: 'number',
    align,
    cellClass: ({ value }: CellClassParams<TData, number>) => signClassFor(value, colorizeSign),
    valueFormatter: markPasteNumberParser(({ value }: { value: number | null | undefined }) => {
      const n = toFiniteNumber(value);
      return n === null ? '' : formatter.format(n);
    }, parse),
    excelNumberFormat: excelCurrencyFormat(formatter, currencySign === 'accounting'),
  });
}

export interface PercentColumnOptions {
  /**
   * `'percent'` (default): `85` formats as `85%`.
   * `'unit'`: `0.85` formats as `85%`.
   */
  scale?: 'percent' | 'unit';
  /** BCP 47 locale (default `'en-US'`). */
  locale?: string;
  /** Minimum fraction digits (default `0`). */
  minimumFractionDigits?: number;
  /** Maximum fraction digits (default `1`). Raised to `minimumFractionDigits` when smaller. */
  maximumFractionDigits?: number;
  signDisplay?: 'auto' | 'always' | 'exceptZero' | 'never';
  /** Apply semantic positive (green) / negative (red) text coloring. */
  colorizeSign?: boolean;
  align?: 'left' | 'center' | 'right';
}

/** Built-in percentage column preset with tabular numerals and numeric sort/filter. */
export function percentColumn<TData = Record<string, unknown>>(
  options: PercentColumnOptions = {},
): Partial<ColDef<TData, number>> {
  const {
    scale = 'percent',
    locale = 'en-US',
    signDisplay = 'auto',
    colorizeSign = false,
    align = 'right',
  } = options;

  const formatter = new Intl.NumberFormat(locale, {
    style: 'percent',
    ...resolveFractionDigits(options.minimumFractionDigits, options.maximumFractionDigits, 1),
    signDisplay,
  });

  return withExactAverages<TData>({
    dataType: 'number',
    filter: 'number',
    cellEditor: 'number',
    align,
    cellClass: ({ value }: CellClassParams<TData, number>) => signClassFor(value, colorizeSign),
    valueFormatter: markPasteNumberParser(
      ({ value }: { value: number | null | undefined }) => {
        const n = toFiniteNumber(value);
        if (n === null) return '';
        return formatter.format(scale === 'percent' ? n / 100 : n);
      },
      // Paste: `50%` is 0.5 with scale 'unit', as in a spreadsheet; `0.5` stays 0.5
      (text) => {
        const n = parsePastedNumber(text, locale);
        return n !== null && scale === 'unit' && /[%٪]/.test(text) ? shiftDecimal(n, -2) : n;
      },
    ),
    // Excel's % multiplies by 100: a 0–100 value gets a literal percent sign instead
    excelNumberFormat:
      scale === 'percent' ? `${excelDecimals(formatter)}"%"` : `${excelDecimals(formatter)}%`,
  });
}

export interface NumberColumnOptions {
  /**
   * Exactly this many decimals (`2`: `3.10`), a whole number from 0 to 100. Default:
   * `undefined`, 0 to 2 decimals as needed (`3`, `3.1`, `3.14`).
   */
  decimals?: number;
  /**
   * BCP 47 locale. Default: `undefined`, the grid's `locale` option (else the runtime
   * locale), so the column follows the grid when its locale changes.
   */
  locale?: string;
  /**
   * Thousands separators: `'min2'` (default) from five digits on, so years stay `2024` and
   * `12345` shows as `12,345`; `true` always (`2,024`); `false` never.
   */
  grouping?: boolean | 'min2';
  /** Horizontal alignment (default `'right'`). */
  align?: 'left' | 'center' | 'right';
}

/**
 * Number column preset: right-aligned tabular numerals, numeric sort/filter/editor and a
 * locale-aware display format. Without options it shows what a `dataType: 'number'` column
 * without a `valueFormatter` shows; the options fix the decimals, the locale or the grouping.
 *
 * Like any `valueFormatter`, its format is also the text that CSV export and copy produce
 * (`12,345.00`), while plain `dataType: 'number'` columns export and copy the raw number.
 */
export function numberColumn<TData = Record<string, unknown>>(
  options: NumberColumnOptions = {},
): Partial<ColDef<TData, number>> {
  const { locale, grouping = 'min2', align = 'right' } = options;
  // Intl.NumberFormat accepts whole numbers from 0 to 100 only
  const decimals =
    options.decimals === undefined || !Number.isFinite(options.decimals)
      ? undefined
      : Math.min(100, Math.max(0, Math.round(options.decimals)));
  const fraction = decimals ? `.${'0'.repeat(decimals)}` : '';
  return withExactAverages<TData>({
    dataType: 'number',
    filter: 'number',
    cellEditor: 'number',
    align,
    cellClass: ({ value }: CellClassParams<TData, number>) => signClassFor(value, false),
    valueFormatter: markPasteNumberParser(
      ({ value, api }: { value: number | null | undefined; api: GridApi<TData> }) => {
        const n = toFiniteNumber(value);
        if (n === null) return '';
        return getNumberFormat(locale ?? getGridLocale(api), { decimals, grouping })(n);
      },
      (text, gridLocale) => parsePastedNumber(text, locale ?? gridLocale),
    ),
    // Without fixed decimals, Excel's General format shows the number as it is
    ...(decimals === undefined
      ? {}
      : { excelNumberFormat: `${grouping === false ? '' : '#,##'}0${fraction}` }),
  });
}

export interface BarColumnThresholds {
  /** Value at or above which the bar uses the warning tone (or at/below when `invert: true`). */
  warn?: number;
  /** Value at or above which the bar uses the danger tone (or at/below when `invert: true`). */
  danger?: number;
  /** When `true`, lower values trigger `warn`/`danger` and higher values render in the success tone. */
  invert?: boolean;
}

export interface BarColumnOptions {
  /** Minimum scale value (default `0`). */
  min?: number;
  /** Maximum scale value (default `100`). */
  max?: number;
  /** Display the formatted numeric label alongside the bar (default `true`). */
  showValue?: boolean;
  /** Custom value label formatter. Defaults to `${Math.round(v)}%` for 0–100 bars. */
  valueFormatter?: (value: number) => string;
  /** Optional custom CSS fill color (overrides tone coloring). */
  color?: string;
  /** Optional threshold-based semantic coloring (`accent`, `success`, `warning`, `danger`). */
  thresholds?: BarColumnThresholds;
  /** Bar track height in pixels (default `6`). */
  height?: number;
}

/**
 * Built-in progress / value bar column preset. Renders an accessible `role="progressbar"`
 * inline bar using `--st-*` theme tokens at 60fps across all framework adapters.
 */
export function barColumn<TData = Record<string, unknown>>(
  options: BarColumnOptions = {},
): Partial<ColDef<TData, number>> {
  const {
    min = 0,
    max = 100,
    showValue = true,
    valueFormatter,
    color,
    thresholds,
    height = 6,
  } = options;

  const formatNum = (n: number): string => {
    if (valueFormatter) return valueFormatter(n);
    if (min === 0 && max === 100) return `${Math.round(n)}%`;
    return String(n);
  };

  const resolveTone = (n: number): 'accent' | 'success' | 'warning' | 'danger' => {
    if (!thresholds) return 'accent';
    const { warn, danger, invert } = thresholds;
    if (invert) {
      if (danger !== undefined && n <= danger) return 'danger';
      if (warn !== undefined && n <= warn) return 'warning';
      return 'success';
    }
    if (danger !== undefined && n >= danger) return 'danger';
    if (warn !== undefined && n >= warn) return 'warning';
    return 'success';
  };

  const renderer = markVanillaRenderer<TData, number>(
    ({ value, formattedValue }: CellRendererParams<TData, number>) => {
      const n = toFiniteNumber(value);
      if (n === null) return '';

      const span = max - min;
      const pct = span > 0 ? Math.min(100, Math.max(0, ((n - min) / span) * 100)) : 0;

      const wrap = document.createElement('div');
      wrap.className = 'st-bar-cell';

      const track = document.createElement('div');
      track.className = 'st-bar-track';
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-valuemin', String(min));
      track.setAttribute('aria-valuemax', String(max));
      track.setAttribute('aria-valuenow', String(n));
      if (height !== 6) track.style.height = `${height}px`;

      const fill = document.createElement('div');
      fill.className = 'st-bar-fill';
      fill.dataset.tone = resolveTone(n);
      fill.style.width = `${pct.toFixed(1)}%`;
      if (color) fill.style.backgroundColor = color;
      track.appendChild(fill);
      wrap.appendChild(track);

      if (showValue) {
        const label = document.createElement('span');
        label.className = 'st-bar-value';
        label.textContent = formattedValue || formatNum(n);
        wrap.appendChild(label);
      }

      return wrap;
    },
  );

  return {
    dataType: 'number',
    filter: 'number',
    cellEditor: 'number',
    valueFormatter: markPasteNumberParser(
      ({ value }: { value: number | null | undefined }) => {
        const n = toFiniteNumber(value);
        return n === null ? '' : formatNum(n);
      },
      // The built-in labels are plain numbers (`1.234`, `85%`), not in the grid's locale
      (text, gridLocale) => {
        const plain = text.replace(/[\s%]/g, '');
        return !valueFormatter && isPlainNumberText(plain)
          ? Number(plain)
          : parsePastedNumber(text, gridLocale);
      },
    ),
    cellRenderer: renderer,
  };
}

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'purple' | 'neutral';

export interface BadgeStyleConfig {
  tone?: BadgeTone;
  label?: string;
  bg?: string;
  color?: string;
}

export interface ToneColumnOptions {
  /**
   * Thresholds for low values: `{ 15: 'danger', 30: 'warning' }` makes values below 15
   * danger and values from 15 to below 30 warning (the lowest threshold above the value).
   */
  below?: Record<number, CellTone>;
  /**
   * Thresholds for high values: `{ 90: 'warning', 95: 'danger' }` makes values above 95
   * danger and above 90 (up to 95) warning (the highest threshold below the value).
   */
  above?: Record<number, CellTone>;
  /** Tone for numbers below zero, e.g. `'danger'`. */
  negative?: CellTone;
  /** Tone for numbers above zero, e.g. `'success'`. */
  positive?: CellTone;
  /** Tone for zero. */
  zero?: CellTone;
  /** Tones for text values, e.g. `{ offline: 'danger', online: 'success' }`. */
  map?: Record<string, CellTone>;
  /** `'text'` (default) colors the value; `'dot'` puts a shaped marker before it. */
  style?: 'text' | 'dot';
}

/**
 * Colors a column's values by thresholds or sign (`ColDef.cellTone`): `below` and `above`
 * thresholds come first, then `negative` / `positive` / `zero`, then `map` for text values.
 *
 * ```ts
 * { field: 'battery', ...toneColumn({ below: { 15: 'danger', 30: 'warning' } }) }
 * { field: 'margin', ...toneColumn({ negative: 'danger', positive: 'success' }) }
 * ```
 */
export function toneColumn<TData = Record<string, unknown>>(
  options: ToneColumnOptions,
): Partial<ColDef<TData, unknown>> {
  const below = Object.entries(options.below ?? {})
    .map(([k, tone]) => [Number(k), tone] as const)
    .filter(([n]) => Number.isFinite(n))
    .sort((a, b) => a[0] - b[0]);
  const above = Object.entries(options.above ?? {})
    .map(([k, tone]) => [Number(k), tone] as const)
    .filter(([n]) => Number.isFinite(n))
    .sort((a, b) => b[0] - a[0]);
  const { negative, positive, zero, map, style } = options;
  return {
    cellTone: ({ value }) => {
      if (value === null || value === undefined || value === '') return undefined;
      const n = typeof value === 'number' ? value : Number(value);
      if (typeof value !== 'boolean' && Number.isFinite(n) && String(value).trim() !== '') {
        for (const [limit, tone] of below) if (n < limit) return tone;
        for (const [limit, tone] of above) if (n > limit) return tone;
        if (n < 0 && negative) return negative;
        if (n > 0 && positive) return positive;
        if (n === 0 && zero) return zero;
      }
      const key = String(value);
      return map && Object.hasOwn(map, key) ? map[key] : undefined;
    },
    ...(style === 'dot' ? { cellToneStyle: 'dot' as const } : {}),
  };
}

export interface BadgeColumnOptions<TData = Record<string, unknown>> {
  /**
   * Maps raw cell values to a semantic tone or custom label/color config. Either an object
   * keyed by value, or a function `(value, data) => tone | config` for open-ended values (for
   * example `(v) => (v.startsWith('delete') ? 'danger' : undefined)`). Values the map doesn't
   * cover, and a function returning `undefined`, use `defaultTone`.
   */
  map?:
    | Record<string, BadgeTone | BadgeStyleConfig>
    | ((value: string, data: TData) => BadgeTone | BadgeStyleConfig | null | undefined);
  /** Fallback tone when a value is not present in `map` (default `'neutral'`). */
  defaultTone?: BadgeTone;
  /** Render a subtle status indicator dot before the label (default `false`). */
  dot?: boolean;
}

/** Default `minWidth` of `badgeColumn()`: room for a short label such as "In pr…". */
const BADGE_MIN_WIDTH = 96;

/** A badge's label: its own span, so a badge narrower than its text ends in an ellipsis. */
function badgeText(text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'st-badge-text';
  span.textContent = text;
  return span;
}

/**
 * Built-in theme-aware pill / status badge column preset. A badge wider than its cell
 * shrinks and its label ends in an ellipsis. Sets `minWidth: 96` so fitting the columns to
 * the grid does not squeeze badges to nothing; set your own `minWidth` after the spread
 * (`{ ...badgeColumn(), minWidth: 72 }`) to change it.
 */
export function badgeColumn<TData = Record<string, unknown>>(
  options: BadgeColumnOptions<TData> = {},
): Partial<ColDef<TData, string>> {
  const { map = {}, defaultTone = 'neutral', dot = false } = options;

  const renderer = markVanillaRenderer<TData, string>(
    ({ value, formattedValue, data }: CellRendererParams<TData, string>) => {
      if (value === null || value === undefined || value === '') return '';
      const key = String(value);
      const entry =
        typeof map === 'function' ? map(key, data) : Object.hasOwn(map, key) ? map[key] : undefined;
      const cfg: BadgeStyleConfig = typeof entry === 'string' ? { tone: entry } : (entry ?? {});
      const tone = cfg.tone ?? defaultTone;
      const text = cfg.label ?? (formattedValue || key);

      const pill = document.createElement('span');
      pill.className = 'st-badge';
      pill.dataset.tone = tone;
      if (cfg.bg) pill.style.backgroundColor = cfg.bg;
      if (cfg.color) pill.style.color = cfg.color;

      if (dot) {
        const dotEl = document.createElement('span');
        dotEl.className = 'st-badge-dot';
        dotEl.setAttribute('aria-hidden', 'true');
        pill.appendChild(dotEl);
      }

      pill.appendChild(badgeText(text));
      return pill;
    },
  );

  return {
    filter: 'set',
    minWidth: BADGE_MIN_WIDTH,
    cellRenderer: renderer,
  };
}

export interface BooleanColumnOptions {
  /** Visual presentation: `'icon'` (default), `'pill'`, or `'text'`. */
  style?: 'icon' | 'pill' | 'text';
  /**
   * Accessible / formatted label for `true`. Default: the grid's `localeText.booleanTrue`
   * (`'Yes'` in English). The set filter model and row group keys hold this label when given,
   * else `'Yes'` in every language, so saved filters keep working after a language switch.
   */
  trueLabel?: string;
  /**
   * Accessible / formatted label for `false`. Default: the grid's `localeText.booleanFalse`
   * (`'No'` in English). As a key: this label when given, else `'No'` in every language.
   */
  falseLabel?: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Built-in boolean column preset with checkbox editing and icon/pill/text rendering.
 * `null`/`undefined` render empty. String values `'false'`, `'0'`, `'no'`, `'off'` (trimmed,
 * case-insensitive) and `''` count as false; any other string counts as true. The labels
 * are also what copy produces, and paste reads them back.
 */
export function booleanColumn<TData = Record<string, unknown>>(
  options: BooleanColumnOptions = {},
): Partial<ColDef<TData, boolean>> {
  const { style = 'icon' } = options;
  const labelFor = (truthy: boolean, api: GridApi<TData> | undefined) =>
    truthy
      ? (options.trueLabel ?? presetText(api, 'booleanTrue'))
      : (options.falseLabel ?? presetText(api, 'booleanFalse'));

  const renderer = markVanillaRenderer<TData, boolean>(
    ({ value, api }: CellRendererParams<TData, boolean>) => {
      if (value === null || value === undefined) return '';
      const truthy = toBooleanValue(value);
      const label = labelFor(truthy, api);

      if (style === 'text') {
        const span = document.createElement('span');
        span.className = truthy ? 'st-bool-text st-bool-true' : 'st-bool-text st-bool-false';
        span.textContent = label;
        return span;
      }

      if (style === 'pill') {
        const pill = document.createElement('span');
        pill.className = 'st-badge';
        pill.dataset.tone = truthy ? 'success' : 'neutral';
        pill.appendChild(badgeText(label));
        return pill;
      }

      const wrap = document.createElement('span');
      wrap.className = truthy ? 'st-bool-icon st-bool-true' : 'st-bool-icon st-bool-false';
      wrap.setAttribute('role', 'img');
      wrap.setAttribute('aria-label', label);
      wrap.title = label;

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '15');
      svg.setAttribute('height', '15');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('aria-hidden', 'true');

      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', truthy ? 'M3.5 8.5 6.5 11.5 12.5 4.5' : 'M4.5 8h7');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '2');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
      wrap.appendChild(svg);
      return wrap;
    },
  );

  // Set filter and row group keys stay the same in every language, as `(Blank)` does: the
  // own labels when given, else the English default. The translated label only shows.
  const trueKey = options.trueLabel ?? 'Yes';
  const falseKey = options.falseLabel ?? 'No';
  const valueFormatter = markSetKeyCodec<NonNullable<ColDef<TData, boolean>['valueFormatter']>>(
    ({ value, api }) => {
      if (value === null || value === undefined) return '';
      return labelFor(toBooleanValue(value), api);
    },
    {
      key: (value) =>
        value === null || value === undefined ? '' : toBooleanValue(value) ? trueKey : falseKey,
      label: (key, t) =>
        key === trueKey
          ? (options.trueLabel ?? t('booleanTrue'))
          : key === falseKey
            ? (options.falseLabel ?? t('booleanFalse'))
            : key,
    },
  );

  return {
    dataType: 'boolean',
    align: 'center',
    filter: 'set',
    cellEditor: 'checkbox',
    valueFormatter,
    cellRenderer: renderer,
  };
}

export interface SparklineColumnOptions {
  /** Chart style: `'area'` (default), `'line'`, or `'bar'`. */
  variant?: 'area' | 'line' | 'bar';
  /** SVG width in pixels (default `88`). */
  width?: number;
  /** SVG height in pixels (default `22`). */
  height?: number;
  /** Line stroke width in pixels (default `1.6`). */
  strokeWidth?: number;
  /** Fixed CSS color override (disables automatic trend coloring unless omitted). */
  color?: string;
  /** Color green when last > first, red when last < first, neutral when flat (default `true`). */
  trendColor?: boolean;
  /** Show the formatted latest series value next to the sparkline (default `false`). */
  showLastValue?: boolean;
  /** Formats individual values for `showLastValue`, `aria-label`, and CSV export. */
  valueFormatter?: (value: number) => string;
}

function extractSeries(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const nums: number[] = [];
  for (const item of value) {
    const n = toFiniteNumber(item);
    if (n !== null) nums.push(n);
  }
  return nums;
}

/**
 * Built-in zero-dependency inline SVG sparkline column preset for `number[]` series.
 * Supports `'area'`, `'line'`, and `'bar'` variants, trend coloring, and sorting by latest value.
 */
export function sparklineColumn<TData = Record<string, unknown>>(
  options: SparklineColumnOptions = {},
): Partial<ColDef<TData, number[]>> {
  const {
    variant = 'area',
    width = 88,
    height = 22,
    strokeWidth = 1.6,
    color,
    trendColor = true,
    showLastValue = false,
    valueFormatter = (v: number) => {
      const scaled = v * 10;
      return String(Number.isFinite(scaled) ? Math.round(scaled) / 10 : v);
    },
  } = options;

  const renderer = markVanillaRenderer<TData, number[]>(
    ({ value }: CellRendererParams<TData, number[]>) => {
      const series = extractSeries(value);
      if (series.length === 0) return '';

      const first = series[0]!;
      const last = series[series.length - 1]!;
      let minVal = first;
      let maxVal = first;
      for (let i = 1; i < series.length; i++) {
        const v = series[i]!;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }

      const trend: 'up' | 'down' | 'flat' = last > first ? 'up' : last < first ? 'down' : 'flat';

      const wrap = document.createElement('div');
      wrap.className = 'st-sparkline-cell';
      if (trendColor && !color) {
        wrap.dataset.trend = trend;
      }
      if (color) {
        wrap.style.color = color;
      }

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'st-sparkline-svg');
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('role', 'img');
      svg.setAttribute(
        'aria-label',
        `Trend: ${valueFormatter(first)} to ${valueFormatter(last)} (min ${valueFormatter(minVal)}, max ${valueFormatter(maxVal)})`,
      );

      const padY = 2.5;
      const innerH = Math.max(1, height - padY * 2);
      // Work with halved values: `maxVal - minVal` overflows to Infinity for series such as
      // [-1e308, 1e308], while the difference of the halves is always finite.
      const halfMin = minVal / 2;
      const halfRange = maxVal / 2 - halfMin;

      if (variant === 'bar') {
        const gap = 1.5;
        const barW = Math.max(1.5, (width - gap * (series.length - 1)) / series.length);
        const halfBaseline = Math.min(minVal, 0) / 2;
        const halfBarSpan = Math.max(1e-6, maxVal / 2 - halfBaseline);
        for (let i = 0; i < series.length; i++) {
          const v = series[i]!;
          const h = Math.max(2, ((v / 2 - halfBaseline) / halfBarSpan) * innerH);
          const rect = document.createElementNS(SVG_NS, 'rect');
          rect.setAttribute('x', (i * (barW + gap)).toFixed(1));
          rect.setAttribute('y', (height - padY - h).toFixed(1));
          rect.setAttribute('width', barW.toFixed(1));
          rect.setAttribute('height', h.toFixed(1));
          rect.setAttribute('rx', '1');
          rect.setAttribute('fill', 'currentColor');
          rect.setAttribute('fill-opacity', i === series.length - 1 ? '1' : '0.68');
          svg.appendChild(rect);
        }
      } else {
        const padX = 2;
        const innerW = Math.max(1, width - padX * 2);
        const stepX = series.length > 1 ? innerW / (series.length - 1) : 0;
        const points: Array<[number, number]> = series.map((v, i) => {
          const x = series.length > 1 ? padX + i * stepX : width / 2;
          const norm = halfRange > 0 ? (v / 2 - halfMin) / halfRange : 0.5;
          const y = padY + (1 - norm) * innerH;
          return [x, y];
        });

        const linePath = points
          .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
          .join(' ');

        if (variant === 'area' && points.length > 1) {
          const firstPt = points[0]!;
          const lastPt = points[points.length - 1]!;
          const area = document.createElementNS(SVG_NS, 'path');
          area.setAttribute(
            'd',
            `${linePath} L${lastPt[0].toFixed(1)} ${(height - padY).toFixed(1)} L${firstPt[0].toFixed(1)} ${(height - padY).toFixed(1)} Z`,
          );
          area.setAttribute('fill', 'currentColor');
          area.setAttribute('fill-opacity', '0.16');
          svg.appendChild(area);
        }

        if (points.length > 1) {
          const stroke = document.createElementNS(SVG_NS, 'path');
          stroke.setAttribute('d', linePath);
          stroke.setAttribute('fill', 'none');
          stroke.setAttribute('stroke', 'currentColor');
          stroke.setAttribute('stroke-width', String(strokeWidth));
          stroke.setAttribute('stroke-linecap', 'round');
          stroke.setAttribute('stroke-linejoin', 'round');
          svg.appendChild(stroke);
        }

        const lastPt = points[points.length - 1]!;
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', lastPt[0].toFixed(1));
        dot.setAttribute('cy', lastPt[1].toFixed(1));
        dot.setAttribute('r', '2.1');
        dot.setAttribute('fill', 'currentColor');
        svg.appendChild(dot);
      }

      wrap.appendChild(svg);

      if (showLastValue) {
        const lbl = document.createElement('span');
        lbl.className = 'st-sparkline-value';
        lbl.textContent = valueFormatter(last);
        wrap.appendChild(lbl);
      }

      return wrap;
    },
  );

  return {
    sortable: true,
    filter: false,
    // Sorts by the latest value while keeping empty/missing series at the bottom in both
    // ascending and descending order.
    sortBlanksLast: (value) => extractSeries(value).length === 0,
    comparator: (a, b) => {
      const sa = extractSeries(a);
      const sb = extractSeries(b);
      const aEmpty = sa.length === 0;
      const bEmpty = sb.length === 0;
      if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
      const la = sa[sa.length - 1]!;
      const lb = sb[sb.length - 1]!;
      return la < lb ? -1 : la > lb ? 1 : 0;
    },
    valueFormatter: ({ value }) => {
      const series = extractSeries(value);
      return series.map(valueFormatter).join(', ');
    },
    cellRenderer: renderer,
  };
}

export type BuiltInActionIcon =
  | 'edit'
  | 'delete'
  | 'view'
  | 'copy'
  | 'download'
  | 'plus'
  | 'check'
  | 'external'
  | 'more';

export type ActionButtonTone = 'default' | 'primary' | 'danger';
export type ActionButtonVariant = 'ghost' | 'outline' | 'solid';

export interface ActionButtonParams<TData = Record<string, unknown>>
  extends CellRendererParams<TData, unknown> {
  event: MouseEvent;
}

export interface ActionButtonDef<TData = Record<string, unknown>> {
  /** Stable identifier exposed as `data-st-action="<id>"`. */
  id: string;
  /** Accessible button label (rendered visually unless `iconOnly: true`, always sets `aria-label`/`title`). */
  label: string;
  /**
   * Optional icon: a built-in icon name (`'edit' | 'delete' | 'view' | 'copy' | 'download' | 'plus' | 'check' | 'external' | 'more'`),
   * any custom text/emoji symbol, or a factory returning a DOM / SVG element.
   */
  icon?:
    | BuiltInActionIcon
    | (string & {})
    | ((params: CellRendererParams<TData, unknown>) => HTMLElement | SVGElement | string | null);
  /** Render only the icon while preserving `label` as `aria-label` and tooltip. */
  iconOnly?: boolean;
  /** Visual color intent (default `'default'`). */
  tone?: ActionButtonTone;
  /** Visual button style (defaults to `ActionsColumnOptions.variant` or `'ghost'`). */
  variant?: ActionButtonVariant;
  /** Custom hover tooltip (defaults to `label` when `iconOnly: true`). */
  title?: string;
  /** Disable the button statically or per row. */
  disabled?: boolean | ((params: CellRendererParams<TData, unknown>) => boolean);
  /** Hide the button statically or per row. */
  hidden?: boolean | ((params: CellRendererParams<TData, unknown>) => boolean);
  /** Invoked on click (event propagation is stopped automatically so row selection is not toggled). */
  onClick: (params: ActionButtonParams<TData>) => void;
}

export interface ActionsColumnOptions<TData = Record<string, unknown>> {
  /** Static list or per-row factory of action buttons. */
  actions:
    | ActionButtonDef<TData>[]
    | ((params: CellRendererParams<TData, unknown>) => ActionButtonDef<TData>[]);
  /** Default visual variant for buttons that omit `variant` (default `'ghost'`). */
  variant?: ActionButtonVariant;
  /** Horizontal alignment of the action button group (default `'center'`). */
  align?: 'left' | 'center' | 'right';
  /** Gap between buttons in pixels (default `4`). */
  gap?: number;
  /**
   * Also show the buttons on group rows that the grid builds for row grouping and tree data
   * (they have no data row of their own). Default `false`.
   */
  showOnGroupRows?: boolean;
}

const ACTION_ICON_PATHS: Record<BuiltInActionIcon, string[]> = {
  edit: ['M11.5 2.5a1.414 1.414 0 0 1 2 2L5.5 12.5 2.5 13.5l1-3 8-8Z', 'M10 4l2 2'],
  delete: [
    'M3 4.5h10',
    'M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5',
    'M4.5 4.5l.6 8.2A1.2 1.2 0 0 0 6.3 13.8h3.4a1.2 1.2 0 0 0 1.2-1.1l.6-8.2',
    'M6.75 7.25v4',
    'M9.25 7.25v4',
  ],
  view: [
    'M1.75 8S4.25 3.75 8 3.75 14.25 8 14.25 8 11.75 12.25 8 12.25 1.75 8 1.75 8Z',
    'M8 9.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z',
  ],
  copy: [
    'M6 6h6.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Z',
    'M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5',
  ],
  download: [
    'M8 2.5v7.5',
    'M5.25 7.5 8 10.25 10.75 7.5',
    'M2.75 11.5v1.25a1 1 0 0 0 1 1h8.5a1 1 0 0 0 1-1V11.5',
  ],
  plus: ['M8 3.25v9.5', 'M3.25 8h9.5'],
  check: ['M3.25 8.5 6.5 11.75 12.75 4.5'],
  external: [
    'M9.5 2.5h4v4',
    'M7 9l6.5-6.5',
    'M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7',
  ],
  more: ['M4 8h.01', 'M8 8h.01', 'M12 8h.01'],
};

function createActionIconNode<TData>(
  icon: ActionButtonDef<TData>['icon'],
  params: CellRendererParams<TData, unknown>,
): Node | null {
  if (!icon) return null;

  if (typeof icon === 'function') {
    const custom = icon(params);
    if (custom === null || custom === undefined) return null;
    if (typeof custom === 'string') {
      const span = document.createElement('span');
      span.className = 'st-action-icon';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = custom;
      return span;
    }
    return custom;
  }

  // Own-property check so names such as 'constructor' or 'toString' render as text instead
  // of resolving to Object.prototype members.
  const paths = Object.hasOwn(ACTION_ICON_PATHS, icon)
    ? ACTION_ICON_PATHS[icon as BuiltInActionIcon]
    : undefined;
  if (paths) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'st-action-icon');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      p.setAttribute('stroke', 'currentColor');
      p.setAttribute('stroke-width', icon === 'more' ? '2.4' : '1.5');
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(p);
    }
    return svg;
  }

  const span = document.createElement('span');
  span.className = 'st-action-icon';
  span.setAttribute('aria-hidden', 'true');
  span.textContent = icon;
  return span;
}

/**
 * Built-in row action buttons column preset with optional built-in or custom icons,
 * per-row disabled/hidden predicates, automatic click propagation stopping, and zero-overhead
 * native DOM rendering across all framework adapters.
 *
 * The column is left out of CSV export (`suppressCsvExport: true`). Buttons render as
 * `button.st-action-btn[data-st-action="<id>"]` inside `div.st-actions-cell`, with
 * `tabindex="-1"` so they are not separate tab stops.
 */
export function actionsColumn<TData = Record<string, unknown>>(
  options: ActionsColumnOptions<TData>,
): Partial<ColDef<TData, unknown>> {
  const {
    actions,
    variant: defaultVariant = 'ghost',
    align = 'center',
    gap = 4,
    showOnGroupRows = false,
  } = options;

  const renderer = markVanillaRenderer<TData, unknown>(
    (params: CellRendererParams<TData, unknown>) => {
      const wrap = document.createElement('div');
      wrap.className = 'st-actions-cell';
      if (params.node.isGroupRow && !showOnGroupRows) return wrap;
      const defs = typeof actions === 'function' ? actions(params) : actions;
      if (gap !== 4) wrap.style.gap = `${gap}px`;

      for (const action of defs) {
        const isHidden =
          typeof action.hidden === 'function' ? action.hidden(params) : Boolean(action.hidden);
        if (isHidden) continue;

        const isDisabled =
          typeof action.disabled === 'function'
            ? action.disabled(params)
            : Boolean(action.disabled);

        const btn = document.createElement('button');
        btn.type = 'button';
        // Not a native tab stop: the grid's roving tabindex owns focus. Keyboard users reach
        // the buttons from the focused `.st-actions-cell` cell.
        btn.tabIndex = -1;
        btn.className = action.iconOnly ? 'st-action-btn st-action-btn-icon-only' : 'st-action-btn';
        btn.dataset.stAction = action.id;
        btn.dataset.tone = action.tone ?? 'default';
        btn.dataset.variant = action.variant ?? defaultVariant;
        btn.disabled = isDisabled;

        if (action.iconOnly) {
          btn.setAttribute('aria-label', action.label);
        }
        const tooltip = action.title ?? (action.iconOnly ? action.label : undefined);
        if (tooltip) btn.title = tooltip;

        const iconNode = createActionIconNode(action.icon, params);
        if (iconNode) btn.appendChild(iconNode);

        if (!action.iconOnly || !iconNode) {
          const lbl = document.createElement('span');
          lbl.className = 'st-action-label';
          lbl.textContent = action.label;
          btn.appendChild(lbl);
        }

        btn.addEventListener('dblclick', (event) => {
          event.stopPropagation();
        });
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          if (btn.disabled) return;
          action.onClick({ ...params, event });
        });

        wrap.appendChild(btn);
      }

      return wrap;
    },
  );

  return {
    sortable: false,
    filter: false,
    searchable: false,
    editable: false,
    suppressCsvExport: true,
    cardRole: 'actions',
    align,
    valueFormatter: () => '',
    cellRenderer: renderer,
  };
}

export interface RelativeTimeColumnOptions {
  /** BCP 47 locale of the text, e.g. `'nl'` for "5 minuten geleden" (default `'en-US'`). */
  locale?: string;
  /** `'long'` (default) "5 minutes ago", `'short'` "5 min. ago", `'narrow'` "5m ago" (by locale). */
  style?: 'long' | 'short' | 'narrow';
  /**
   * `'auto'` (default) uses words where the locale has them: "now", "yesterday", "next week".
   * `'always'` uses numbers: "0 seconds ago", "1 day ago".
   */
  numeric?: 'auto' | 'always';
  /**
   * How often the cells on screen are rendered again, in ms (default `30000`). Times under
   * 45 seconds away show as "now", so the text is never more than this far behind.
   */
  refreshInterval?: number;
  /**
   * Options of the exact date and time: the cell's tooltip, and the text CSV export, copy and
   * search use (default `{ dateStyle: 'medium', timeStyle: 'short' }`).
   */
  dateTimeFormat?: Intl.DateTimeFormatOptions;
}

/** Milliseconds of a time value: a number (ms since the epoch), a `Date` or a date string. */
function toTimeMs(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "5 minutes ago" / "in 2 days" for `time` as seen at `now`, in the largest unit that fits.
 * Under 45 seconds it is "now" (`numeric: 'always'`: "0 minutes ago"), as the text is only
 * refreshed every so many seconds. Exported for tests.
 */
export function formatRelativeTime(
  formatter: Intl.RelativeTimeFormat,
  time: number,
  now: number,
): string {
  const diff = time - now;
  const abs = Math.abs(diff);
  const sign = diff < 0 ? -1 : 1;
  const inUnit = (size: number) => sign * Math.round(abs / size);
  if (abs < 45 * SECOND) {
    // -0 reads as the past ("0 minutes ago"), +0 as the future
    const zero = diff <= 0 ? -0 : 0;
    return formatter.resolvedOptions().numeric === 'auto'
      ? formatter.format(zero, 'second')
      : formatter.format(zero, 'minute');
  }
  if (abs < 45 * MINUTE) return formatter.format(inUnit(MINUTE) || sign, 'minute');
  if (abs < 22 * HOUR) return formatter.format(inUnit(HOUR) || sign, 'hour');
  if (abs < 7 * DAY) return formatter.format(inUnit(DAY) || sign, 'day');
  if (abs < 30 * DAY) return formatter.format(inUnit(7 * DAY) || sign, 'week');
  if (abs < 365 * DAY) return formatter.format(inUnit(30.44 * DAY) || sign, 'month');
  return formatter.format(inUnit(365.25 * DAY) || sign, 'year');
}

/**
 * Built-in relative time column preset: shows "5 minutes ago" (in any locale, through
 * `Intl.RelativeTimeFormat`) and keeps it current. The value stays the time itself (ms since
 * the epoch, a `Date` or a date string), so sorting and the date filter use the real time.
 * The exact date and time is the tooltip, and the text CSV export, copy and search use.
 */
export function relativeTimeColumn<TData = Record<string, unknown>>(
  options: RelativeTimeColumnOptions = {},
): Partial<ColDef<TData, unknown>> {
  const {
    locale = 'en-US',
    style = 'long',
    numeric = 'auto',
    refreshInterval = 30_000,
    dateTimeFormat = { dateStyle: 'medium', timeStyle: 'short' },
  } = options;
  const relative = new Intl.RelativeTimeFormat(locale, { style, numeric });
  const exact = new Intl.DateTimeFormat(locale, dateTimeFormat);

  const renderer = markVanillaRenderer<TData, unknown>(
    ({ value, formattedValue }: CellRendererParams<TData, unknown>) => {
      const ms = toTimeMs(value);
      if (ms === null) return '';
      const el = document.createElement('span');
      el.className = 'st-relative-time';
      el.textContent = formatRelativeTime(relative, ms, Date.now());
      el.title = formattedValue;
      return el;
    },
  );

  return {
    dataType: 'date',
    filter: 'date',
    refreshInterval,
    valueFormatter: ({ value }) => {
      const ms = toTimeMs(value);
      return ms === null ? '' : exact.format(ms);
    },
    cellRenderer: renderer,
  };
}

export interface ImageColumnOptions<TData = Record<string, unknown>> {
  /** Image size in px (default 48 × 48). Give rows room with `rowHeight` (e.g. 64). */
  width?: number;
  height?: number;
  /** `'rounded'` (default), `'circle'` (avatars) or `'square'`. */
  shape?: 'rounded' | 'circle' | 'square';
  /** How the image fills its box: `'cover'` (default, crops) or `'contain'` (letterboxes). */
  fit?: 'cover' | 'contain';
  /**
   * Text alternative for screen readers, from the row, e.g. `(data) => data.name`. Without
   * it the image is decorative (`alt=""`), which suits a thumbnail next to the name.
   */
  alt?: (data: TData) => string;
  /** URL from the row when the column's value isn't the URL, e.g. `(data) => data.images[0]`. */
  src?: (data: TData) => string | null | undefined;
}

/**
 * Thumbnails: the column's value (or `src`) as a lazily loaded image of a fixed size, with a
 * neutral placeholder while loading, for a missing URL and when the image fails to load.
 * Not sortable, filtered or searched (the URL isn't meaningful text); CSV export keeps the
 * URL.
 *
 * ```ts
 * { field: 'imageUrl', headerName: '', ...imageColumn({ alt: (p) => p.name }), width: 72 }
 * ```
 */
export function imageColumn<TData = Record<string, unknown>>(
  options: ImageColumnOptions<TData> = {},
): Partial<ColDef<TData, unknown>> {
  const { width = 48, height = 48, shape = 'rounded', fit = 'cover', alt, src } = options;
  const renderer = markVanillaRenderer<TData, unknown>(
    ({ value, data }: CellRendererParams<TData, unknown>) => {
      const box = document.createElement('span');
      box.className = 'st-image';
      box.dataset.shape = shape;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
      const url = src ? src(data) : typeof value === 'string' ? value : null;
      if (!url || !isSafeImageUrl(url)) {
        box.classList.add('st-image-empty');
        return box;
      }
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.width = width;
      img.height = height;
      img.alt = alt ? alt(data) : '';
      img.style.objectFit = fit;
      img.addEventListener('error', () => {
        img.remove();
        box.classList.add('st-image-empty');
      });
      img.src = url;
      box.appendChild(img);
      return box;
    },
  );
  return {
    cellRenderer: renderer,
    sortable: false,
    filter: false,
    searchable: false,
    resizable: false,
    width: width + 24,
    cardRole: 'image',
  };
}

export interface RatingColumnOptions<TData = Record<string, unknown>> {
  /** Highest rating (default 5). */
  max?: number;
  /** Number of reviews from the row, shown as "(1,284)" after the stars. */
  count?: (data: TData) => number | null | undefined;
  /** Show the rating as a number before the stars, e.g. "4.6" (default `true`). */
  showValue?: boolean;
  /** BCP 47 locale for the numbers (default `'en-US'`). */
  locale?: string;
  /**
   * What screen readers hear, e.g.
   * `(rating, max, count) => \`${rating} van ${max}, ${count} beoordelingen\``. `rating` and
   * `count` are formatted (`count` is `null` without reviews). Default: the grid's
   * `localeText.ratingLabel` ("4.6 out of 5") or, with reviews, `ratingLabelWithReviews`
   * ("4.6 out of 5, 1,284 reviews").
   */
  ariaLabel?: (rating: string, max: number, count: string | null, reviews: number | null) => string;
}

/**
 * Star ratings: the value (e.g. 4.6) as filled and partly filled stars, with the number and
 * an optional review count, read out as "4.6 out of 5, 1,284 reviews". Sorts and filters as
 * a number; search, copy and CSV use "4.6 (1,284)".
 *
 * ```ts
 * { field: 'rating', ...ratingColumn({ count: (p) => p.reviews }) }
 * ```
 */
export function ratingColumn<TData = Record<string, unknown>>(
  options: RatingColumnOptions<TData> = {},
): Partial<ColDef<TData, unknown>> {
  const { max = 5, count, showValue = true, locale = 'en-US', ariaLabel } = options;
  const one = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(locale);
  const toRating = (value: unknown): number | null => {
    const n = typeof value === 'number' ? value : Number(value);
    return value === null || value === undefined || value === '' || !Number.isFinite(n)
      ? null
      : Math.max(0, Math.min(max, n));
  };
  const text = (value: unknown, data: TData | undefined) => {
    const r = toRating(value);
    if (r === null) return '';
    const c = count && data ? count(data) : null;
    return c === null || c === undefined ? one.format(r) : `${one.format(r)} (${whole.format(c)})`;
  };
  const renderer = markVanillaRenderer<TData, unknown>(
    ({ value, data, api }: CellRendererParams<TData, unknown>) => {
      const r = toRating(value);
      if (r === null) return '';
      const c = count ? count(data) : null;
      const wrap = document.createElement('span');
      wrap.className = 'st-rating';
      wrap.setAttribute('role', 'img');
      const n = c === null || c === undefined ? null : c;
      wrap.setAttribute(
        'aria-label',
        ariaLabel
          ? ariaLabel(one.format(r), max, n === null ? null : whole.format(n), n)
          : n === null
            ? presetText(api, 'ratingLabel', { rating: one.format(r), max })
            : presetText(api, 'ratingLabelWithReviews', {
                rating: one.format(r),
                max,
                count: whole.format(n),
              }),
      );
      if (showValue) {
        const v = document.createElement('span');
        v.className = 'st-rating-value';
        v.setAttribute('aria-hidden', 'true');
        v.textContent = one.format(r);
        wrap.appendChild(v);
      }
      const stars = document.createElement('span');
      stars.className = 'st-rating-stars';
      stars.setAttribute('aria-hidden', 'true');
      // Empty stars, with filled stars on top clipped to the rating
      stars.style.setProperty('--st-rating-fill', `${Math.round((r / max) * 10000) / 100}%`);
      stars.textContent = '★'.repeat(max);
      stars.dataset.stars = stars.textContent;
      wrap.appendChild(stars);
      if (c !== null && c !== undefined) {
        const n = document.createElement('span');
        n.className = 'st-rating-count';
        n.setAttribute('aria-hidden', 'true');
        n.textContent = `(${whole.format(c)})`;
        wrap.appendChild(n);
      }
      return wrap;
    },
  );
  return {
    dataType: 'number',
    filter: 'number',
    cellRenderer: renderer,
    // Paste reads the rating in the column's locale, without the "(1,284)" review count
    valueFormatter: markPasteNumberParser(
      ({ value, data }: { value: unknown; data: TData | undefined }) => text(value, data),
      (pasted) => parsePastedNumber(pasted.replace(/\s*\([^()]*\)\s*$/, ''), locale),
    ),
    getQuickFilterText: ({ value, data }) => text(value, data),
    width: count ? 170 : 130,
  };
}

/**
 * Convenience map of default built-in column presets ready to pass into `GridOptions.columnTypes`:
 * `currency`, `accounting`, `percent`, `bar`, `badge`, `boolean`, `sparkline`,
 * `relativeTime`, `image` and `rating`.
 */
export function createBuiltInColumnTypes<TData = Record<string, unknown>>(): Record<
  string,
  ColumnTypeDef<TData>
> {
  return {
    currency: currencyColumn<TData>(),
    accounting: currencyColumn<TData>({ currencySign: 'accounting', colorizeSign: true }),
    percent: percentColumn<TData>(),
    bar: barColumn<TData>(),
    badge: badgeColumn<TData>(),
    boolean: booleanColumn<TData>(),
    sparkline: sparklineColumn<TData>(),
    relativeTime: relativeTimeColumn<TData>(),
    image: imageColumn<TData>(),
    rating: ratingColumn<TData>(),
  };
}
