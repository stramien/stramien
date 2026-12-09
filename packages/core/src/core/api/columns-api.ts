import type { ColumnDefItem, GridApi, PinnedDirection } from '../../api/types.js';
import { AUTO_GROUP_COL_ID } from '../../columns/column-controller.js';
import { isUtilityColumn } from '../../columns/utility-columns.js';
import type { GridCoreInternals } from '../grid-core-internals.js';
import { validateColumnDefs } from '../validate-options.js';

/** The `GridApi` methods {@link columnsApi} builds: column definitions, widths and layout. */
export const COLUMNS_API_KEYS = [
  'setColumnDefs',
  'getColumns',
  'setColumnWidth',
  'setColumnPinned',
  'moveColumn',
  'setColumnVisible',
  'sizeColumnsToFit',
  'getColumnInsights',
  'autoSizeColumn',
  'autoSizeAllColumns',
] as const satisfies readonly (keyof GridApi)[];

export type ColumnsApiKey = (typeof COLUMNS_API_KEYS)[number];

/** What the columns API reads and calls on the grid core. */
export type ColumnsApiHost<TData> = Pick<
  GridCoreInternals<TData>,
  | 'api'
  | 'options'
  | 'changeSource'
  | 'columnController'
  | 'selectionController'
  | 'renderer'
  | 'recomputeAndRender'
  | 'computeColumnInsights'
  | 'emit'
  | 'emitStateChanged'
  | 'missingColumnModule'
>;

export function columnsApi<TData>(
  host: ColumnsApiHost<TData>,
): Pick<GridApi<TData>, ColumnsApiKey> {
  return {
    setColumnDefs: (columnDefs: ColumnDefItem<TData>[]) => {
      validateColumnDefs(
        columnDefs,
        host.options.defaultColDef,
        host.options.columnTypes,
        host.missingColumnModule,
      );
      host.options.columnDefs = columnDefs;
      host.columnController.setRowNumbers(host.options.rowNumbers);
      host.columnController.setColumnDefs(
        columnDefs,
        host.options.defaultColDef,
        host.selectionController.getConfig(),
        Boolean(host.options.masterDetail),
        host.options.columnTypes,
      );
      const w = host.renderer.getColumnFitWidth();
      if (w > 0) host.columnController.setViewportWidth(w);
      host.recomputeAndRender();
    },

    // The automatic group column only while it shows the hierarchy
    getColumns: () =>
      host.columnController
        .getAllColumns()
        .filter(
          (c) => c.colId !== AUTO_GROUP_COL_ID || host.columnController.isAutoGroupInEffect(),
        ),

    setColumnWidth: (colId: string, width: number, finished = true) => {
      const clamped = host.columnController.setColumnWidth(colId, width);
      if (clamped === null) return;
      if (finished && host.columnController.updatePinningCollapse()) {
        host.renderer.renderAll();
      } else {
        host.renderer.updateColumnWidthsOnly(finished);
      }
      const payload = {
        api: host.api,
        colId,
        width: clamped,
        finished,
        source: host.changeSource,
      };
      host.emit('columnResized', payload);
      if (finished) host.emitStateChanged();
    },

    setColumnPinned: (colId: string, pinned: PinnedDirection) => {
      if (!host.columnController.setColumnPinned(colId, pinned)) return;
      host.renderer.renderAll();
      const payload = { api: host.api, colId, pinned, source: host.changeSource };
      host.emit('columnPinned', payload);
      host.emitStateChanged();
    },

    moveColumn: (colId: string, toIndex: number, targetPinned?: PinnedDirection) => {
      if (!host.columnController.moveColumn(colId, toIndex, targetPinned)) return;
      const col = host.columnController.getColumn(colId)!;
      host.renderer.renderAll();
      const payload = {
        api: host.api,
        colId,
        toIndex,
        pinned: col.pinned,
        source: host.changeSource,
      };
      host.emit('columnMoved', payload);
      host.emitStateChanged();
    },

    setColumnVisible: (colId: string, visible: boolean) => {
      if (!host.columnController.setColumnVisible(colId, visible)) return;
      host.renderer.renderAll();
      const payload = { api: host.api, colId, visible, source: host.changeSource };
      host.emit('columnVisibilityChanged', payload);
      host.emitStateChanged();
    },

    sizeColumnsToFit: () => {
      const width = host.renderer.getColumnFitWidth();
      const wasCollapsed = host.columnController.isPinningCollapsed();
      if (host.columnController.sizeColumnsToFit(width)) {
        if (host.columnController.isPinningCollapsed() !== wasCollapsed) {
          host.renderer.renderAll();
        } else {
          host.renderer.updateColumnWidthsOnly();
        }
      }
    },

    getColumnInsights: (colId: string) => host.computeColumnInsights(colId),
    autoSizeColumn: (colId: string) => {
      const col = host.columnController.getColumn(colId);
      if (!col?.resizable) return;
      const measured = host.renderer.measureColumnContentWidth(colId);
      if (measured > 0) {
        host.api.setColumnWidth(colId, measured, true);
      }
    },

    autoSizeAllColumns: () => {
      // Measure every column's cells, also those outside the rendered column window
      host.renderer.withAllColumnsRendered(() => {
        for (const col of host.columnController.getVisibleColumns()) {
          if (col.resizable && !isUtilityColumn(col)) {
            host.api.autoSizeColumn(col.colId);
          }
        }
      });
    },
  };
}
