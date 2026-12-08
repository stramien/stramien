import type {
  GridApi,
  GridOptions,
  PivotChangedEvent,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import type { ColumnController } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { Translate } from '../i18n/locale-text.js';
import { groupKeyLabel } from '../pipeline/filter-engine.js';
import { buildPivotColumns, type PivotBuild } from '../pipeline/pivot.js';
import type { RowModel } from '../pipeline/row-model.js';

/** The column controller members a pivot build reads and writes. */
export type PivotColumnsPort<TData> = Pick<
  ColumnController<TData>,
  | 'getColumn'
  | 'getActiveRowGroupColumnIds'
  | 'getPivotColumnIds'
  | 'getAllColumns'
  | 'setPivotGeneratedColumns'
>;

/** What pivot mode needs from the grid. */
export interface PivotHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  columns(): PivotColumnsPort<TData>;
  rows(): Pick<RowModel<TData>, 'getMode'>;
  getApi(): GridApi<TData>;
  t: Translate;
  emitPivotChanged(payload: PivotChangedEvent<TData>): void;
  warn(message: string): void;
}

/**
 * Pivot mode: whether it is in effect, the generated pivot columns (kept while their signature
 * holds), and the `pivotMode` option as last passed in.
 */
export class PivotController<TData> {
  /** The pivot columns of the last build, kept while their signature holds. */
  private pivotBuild: PivotBuild<TData> | null = null;
  /** Set when a recompute generated different pivot columns: the header must render again. */
  private pivotColumnsChanged = false;
  private pivotDropWarned = false;
  /** The column objects the pivot build used: new definitions replace them. */
  private pivotSources: ResolvedColDef<TData, unknown>[] = [];
  /** The `pivotMode` option as last passed in; the mode in effect is `options.pivotMode`. */
  private pivotModeOption: boolean | undefined;

  constructor(private readonly host: PivotHost<TData>) {}

  /** The pivot columns of the last build (null after a reset or destroy). */
  get build(): PivotBuild<TData> | null {
    return this.pivotBuild;
  }

  /** The `pivotMode` option as last passed in. */
  get modeOption(): boolean | undefined {
    return this.pivotModeOption;
  }

  set modeOption(value: boolean | undefined) {
    this.pivotModeOption = value;
  }

  /**
   * Whether a recompute generated different pivot columns (or, as a data-only recompute sets
   * it, resized the automatic group column) since the flag was last set.
   */
  get columnsChanged(): boolean {
    return this.pivotColumnsChanged;
  }

  set columnsChanged(value: boolean) {
    this.pivotColumnsChanged = value;
  }

  /** Pivot mode in effect: `pivotMode` on, client-side rows, no tree data. */
  isPivotActive(): boolean {
    const options = this.host.options();
    return (
      Boolean(options.pivotMode) && !options.treeData && this.host.rows().getMode() === 'clientSide'
    );
  }

  /** A new pivot starts from fresh columns. */
  resetBuild(): void {
    this.pivotBuild = null;
  }

  /**
   * Generates the pivot columns from the filtered rows, during the tree build. The old columns
   * stay when the new ones would be the same (only their row keys change), so widths, sort and
   * the header survive data updates.
   */
  resolvePivotColumns(rows: RowNode<TData>[]): ResolvedColDef<TData, unknown>[] {
    const cc = this.host.columns();
    const options = this.host.options();
    const t = this.host.t;
    const byId = (ids: string[]) =>
      ids
        .map((id) => cc.getColumn(id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c));
    const groupColumns = byId(cc.getActiveRowGroupColumnIds());
    const pivotColumns = byId(cc.getPivotColumnIds());
    const valueColumns = cc
      .getAllColumns()
      .filter(
        (c) =>
          Boolean(c.aggFunc) &&
          c.pivotRole === undefined &&
          !isUtilityColumn(c) &&
          !pivotColumns.includes(c) &&
          !groupColumns.includes(c),
      );
    const aggName = (col: ResolvedColDef<TData, unknown>) =>
      typeof col.aggFunc === 'string'
        ? t(
            (
              {
                sum: 'pivotAggSum',
                avg: 'pivotAggAvg',
                min: 'pivotAggMin',
                max: 'pivotAggMax',
                count: 'pivotAggCount',
              } as const
            )[col.aggFunc],
          )
        : '';
    const build = buildPivotColumns({
      rows,
      pivotColumns,
      valueColumns,
      groupColumns,
      api: this.host.getApi(),
      rowTotals: options.pivotRowTotals,
      maxColumns: options.pivotMaxColumns ?? 200,
      text: {
        blank: t('blankValue'),
        keyLabel: (col, key) => groupKeyLabel(col, key, t, this.host.options().locale),
        count: t('pivotAggCount'),
        total: t('pivotTotal'),
        valueHeader: (col) => {
          const agg = aggName(col);
          return agg ? t('pivotValueHeader', { agg, column: col.headerName }) : col.headerName;
        },
        totalHeader: (header, single) =>
          single ? t('pivotTotal') : t('pivotTotalOf', { column: header }),
      },
    });
    if (build.droppedColumns > 0 && !this.pivotDropWarned) {
      this.pivotDropWarned = true;
      this.host.warn(
        `Stramien: pivot mode left out ${build.droppedColumns} columns past pivotMaxColumns (${this.host.options().pivotMaxColumns ?? 200}).`,
      );
    }
    const prev = this.pivotBuild;
    const sources = [...groupColumns, ...pivotColumns, ...valueColumns];
    const sameSources =
      sources.length === this.pivotSources.length &&
      sources.every((c, i) => c === this.pivotSources[i]);
    if (prev && sameSources && prev.signature === build.signature) {
      prev.keys.keyOf = build.keys.keyOf;
    } else {
      this.pivotBuild = build;
      this.pivotSources = sources;
      cc.setPivotGeneratedColumns(build.columns);
      this.pivotColumnsChanged = true;
    }
    return cc.getAllColumns();
  }

  emitPivotChanged(): void {
    const payload: PivotChangedEvent<TData> = {
      api: this.host.getApi(),
      pivotMode: Boolean(this.host.options().pivotMode),
      pivotColumns: this.host.columns().getPivotColumnIds(),
    };
    this.host.emitPivotChanged(payload);
  }

  destroy(): void {
    // The generated pivot columns keep reading the node keys through this holder
    this.pivotBuild?.keys.keyOf.clear();
    this.pivotBuild = null;
  }
}
