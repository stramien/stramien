import type { CsvExportParams, GridApi } from '../../api/types.js';
import type { GridCoreInternals } from '../grid-core-internals.js';

/**
 * The `GridApi` methods {@link exportApi} builds: CSV export. Excel export is a module
 * (features/excel-export.ts), which builds its own methods.
 */
export const EXPORT_API_KEYS = [
  'getDataAsCsv',
  'exportDataAsCsv',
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
  };
}
