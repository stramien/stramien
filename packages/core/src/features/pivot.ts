import type { GridApi, GridOptions, ResolvedColDef, RowNode } from '../api/types.js';
import type { ColumnController } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import type { Translate } from '../i18n/locale-text.js';
import { groupKeyLabel } from '../pipeline/filter-engine.js';
import { buildPivotColumns, type PivotBuild } from '../pipeline/pivot.js';

/**
 * Pivot mode as an opt-in module (`pivotModule`, options `pivotMode`, `pivotRowTotals`,
 * `pivotMaxColumns` and `pivotPanelShow`): the generated pivot columns and the api methods
 * `setPivotMode`, `isPivotMode`, `setPivotColumns`, `getPivotColumns` and
 * `getPivotResultColumns`. This file is the only one that imports the pivot column builders,
 * so a grid created without the module leaves them out of the bundle. Row grouping, which
 * pivot mode builds on, stays in the core, and so do the column controller's pivot state and
 * the core's pivot state (core/pivot-state.ts).
 */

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
  getApi(): GridApi<TData>;
  t: Translate;
  /** A recompute generated different pivot columns: the header must render again. */
  markColumnsChanged(): void;
  warn(message: string): void;
}

/** The generated pivot columns, kept while their signature holds. */
export class PivotController<TData> {
  /** The pivot columns of the last build, kept while their signature holds. */
  private pivotBuild: PivotBuild<TData> | null = null;
  private pivotDropWarned = false;
  /** The column objects the pivot build used: new definitions replace them. */
  private pivotSources: ResolvedColDef<TData, unknown>[] = [];

  constructor(private readonly host: PivotHost<TData>) {}

  /** The pivot columns of the last build (null after a reset or destroy). */
  get build(): PivotBuild<TData> | null {
    return this.pivotBuild;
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
      this.host.markColumnsChanged();
    }
    return cc.getAllColumns();
  }

  destroy(): void {
    // The generated pivot columns keep reading the node keys through this holder
    this.pivotBuild?.keys.keyOf.clear();
    this.pivotBuild = null;
  }
}

/** The `GridApi` methods {@link pivotApi} builds. */
export const PIVOT_API_KEYS = [
  'setPivotMode',
  'isPivotMode',
  'setPivotColumns',
  'getPivotColumns',
  'getPivotResultColumns',
] as const satisfies readonly (keyof GridApi)[];

export type PivotApiKey = (typeof PIVOT_API_KEYS)[number];

/** What the pivot api reads, writes and calls on the grid core. */
export type PivotApiHost<TData> = Pick<
  CoreModuleHost<TData>,
  'options' | 'columnController' | 'hierarchy' | 'pivot' | 'recomputeAndRender' | 'emitStateChanged'
>;

/** The api methods of pivot mode, which the module's core half contributes. */
export function pivotApi<TData>(host: PivotApiHost<TData>): Pick<GridApi<TData>, PivotApiKey> {
  return {
    setPivotMode: (pivotMode: boolean) => {
      if (Boolean(host.options.pivotMode) === pivotMode) return;
      host.options.pivotMode = pivotMode;
      host.hierarchy.syncRowGroupEnv();
      host.recomputeAndRender();
      host.pivot.emitPivotChanged();
      host.emitStateChanged();
    },

    isPivotMode: () => Boolean(host.options.pivotMode),

    setPivotColumns: (colIds: string[]) => {
      if (!host.columnController.setPivotColumns(colIds)) return;
      if (host.columnController.isPivotActive()) host.recomputeAndRender();
      host.pivot.emitPivotChanged();
      host.emitStateChanged();
    },

    getPivotColumns: () => host.columnController.getPivotColumnIds(),

    getPivotResultColumns: () =>
      host.columnController.isPivotActive()
        ? [...host.columnController.getPivotGeneratedColumns()]
        : [],
  };
}

/**
 * What the module's core half gives the core: written once for every row type, like the module
 * (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface PivotCore extends CoreFeature<any> {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: Pick<GridApi<any>, PivotApiKey>;
}

/**
 * Pivot mode: pass it to `createGridCore` to get the `pivotMode` option, the pivot columns it
 * generates and the pivot api methods. With `groupBarModule` too, the group bar shows the pivot
 * switch and the pivot columns and values (`pivotPanelShow`). `createGrid` always has it.
 */
export const pivotModule: AnyRowGridModule<PivotCore> = {
  id: 'pivot',
  optionKeys: ['pivotMode', 'pivotRowTotals', 'pivotMaxColumns', 'pivotPanelShow'],
  core: (host) => {
    const controller = new PivotController({
      options: () => host.options,
      columns: () => host.columnController,
      getApi: () => host.api,
      t: host.t,
      markColumnsChanged: () => {
        host.pivot.columnsChanged = true;
      },
      warn: (message) => console.warn(message),
    });
    return {
      api: pivotApi(host),
      pipeline: {
        resolveColumns: {
          resolve: (rows) => {
            controller.resolvePivotColumns(rows);
          },
          reset: () => controller.resetBuild(),
          get build() {
            return controller.build;
          },
        },
      },
      destroy: () => controller.destroy(),
    };
  },
};
