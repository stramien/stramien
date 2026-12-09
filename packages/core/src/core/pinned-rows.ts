/*
 * Pinned rows: the rows the renderer shows above and below the body (`pinnedTopRowData`,
 * `pinnedBottomRowData`) and the automatic summary row (`pinnedBottomSummary`). Pure
 * functions: the pinned rows themselves stay grid state and are passed in.
 */
import type { GridApi, PinnedSummaryConfig, RowNode } from '../api/types.js';
import type { ColumnController } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { Translate } from '../i18n/locale-text.js';
import { aggregate, averageForFormatter } from '../pipeline/aggregate.js';
import { getFormattedCellValue } from '../pipeline/filter-engine.js';
import type { RowModel } from '../pipeline/row-model.js';
import type { PinnedRenderRow } from '../renderer/pinned-rows-view.js';

/** What the summary row reads: the rows of its scope, the columns, and the api for formatters. */
export interface PinnedSummarySource<TData> {
  rowModel: Pick<RowModel<TData>, 'getAllNodes' | 'getDisplayedNodes' | 'getRealFilteredNodes'>;
  columns: Pick<ColumnController<TData>, 'getDataColumns' | 'getDisplayedColumnsFlat'>;
  api: GridApi<TData>;
  t: Translate;
}

export function buildPinnedTopRenderRows<TData>(rows: TData[]): PinnedRenderRow<TData>[] {
  return rows.map((data, idx) => ({
    id: `__st_pinned_top_${idx}`,
    data,
  }));
}

export function buildPinnedBottomRenderRows<TData>(
  rows: TData[],
  summary: boolean | PinnedSummaryConfig | undefined,
  source: PinnedSummarySource<TData>,
): PinnedRenderRow<TData>[] {
  const out: PinnedRenderRow<TData>[] = rows.map((data, idx) => ({
    id: `__st_pinned_bottom_${idx}`,
    data,
  }));

  const summaryCfg = normalizePinnedSummary(summary, source.t);
  if (summaryCfg) {
    out.push(computeAutoSummaryRow(summaryCfg, source));
  }
  return out;
}

export function normalizePinnedSummary(
  input: boolean | PinnedSummaryConfig | undefined,
  t: Translate,
): Required<PinnedSummaryConfig> | null {
  if (!input) return null;
  if (input === true) {
    return { enabled: true, label: t('summaryLabel'), labelColId: '', scope: 'filtered' };
  }
  if (input.enabled === false) return null;
  return {
    enabled: true,
    label: input.label ?? t('summaryLabel'),
    labelColId: input.labelColId ?? '',
    scope: input.scope ?? 'filtered',
  };
}

export function computeAutoSummaryRow<TData>(
  cfg: Required<PinnedSummaryConfig>,
  source: PinnedSummarySource<TData>,
): PinnedRenderRow<TData> {
  const { rowModel, columns, api } = source;
  const nodes =
    cfg.scope === 'all'
      ? rowModel.getAllNodes()
      : cfg.scope === 'displayed'
        ? rowModel.getDisplayedNodes().filter((n) => !n.isGroupRow)
        : rowModel.getRealFilteredNodes();

  const cols = columns.getDataColumns();
  const visibleCols = columns.getDisplayedColumnsFlat().filter((c) => !isUtilityColumn(c));
  const labelColId = cfg.labelColId || visibleCols[0]?.colId || '';
  const formattedCells: Record<string, string> = {};

  if (labelColId) {
    formattedCells[labelColId] = cfg.label;
  }

  const dummyNode: RowNode<TData> = {
    id: '__st_auto_summary__',
    data: {} as TData,
    sourceIndex: -1,
    rowIndex: -1,
    selected: false,
  };

  for (const col of cols) {
    if (!col.aggFunc) continue;
    const aggValue = aggregate(col, nodes, api);

    if (col.summaryFormatter) {
      formattedCells[col.colId] = col.summaryFormatter({
        value: aggValue,
        colDef: col,
        api,
      });
    } else if (col.aggFunc === 'count') {
      formattedCells[col.colId] = String(aggValue ?? 0);
    } else if (col.aggFunc === 'avg' && typeof aggValue === 'number') {
      // At most two decimals (0.33, not 0.333333…), unless the formatter fixes its own
      formattedCells[col.colId] = getFormattedCellValue(
        dummyNode,
        col,
        averageForFormatter(col, aggValue),
        api,
      );
    } else {
      formattedCells[col.colId] = getFormattedCellValue(dummyNode, col, aggValue, api);
    }
  }

  return {
    id: '__st_auto_summary__',
    formattedCells,
  };
}
