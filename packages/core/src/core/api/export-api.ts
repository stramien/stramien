import type { CsvExportParams, ExcelExportParams, GridApi } from '../../api/types.js';
import { exportExcel, getDataAsExcel } from '../excel-export.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link exportApi} builds: CSV export, and Excel export, which
 * `excel-export.ts` writes.
 */
export const EXPORT_API_KEYS = [
  'getDataAsCsv',
  'exportDataAsCsv',
  'getDataAsExcel',
  'exportDataAsExcel',
] as const satisfies readonly (keyof GridApi)[];

export type ExportApiKey = (typeof EXPORT_API_KEYS)[number];

/** What the export API calls on the grid core. */
export type ExportApiHost<TData> = Pick<GridCoreInternals<TData>, 'exporter'>;

export function exportApi<TData>(host: ExportApiHost<TData>): Pick<GridApi<TData>, ExportApiKey> {
  return {
    getDataAsCsv: (params?: CsvExportParams) => host.exporter.getDataAsCsv(params),

    exportDataAsCsv: (params?: CsvExportParams) => {
      host.exporter.exportCsv(params);
    },

    getDataAsExcel: (params?: ExcelExportParams) => getDataAsExcel(host.exporter, params),

    exportDataAsExcel: (params?: ExcelExportParams) => {
      return exportExcel(host.exporter, params).then(() => undefined);
    },
  };
}
