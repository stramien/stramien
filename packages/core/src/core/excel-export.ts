import type { ExcelExportParams, GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { buildExcelFile, buildExcelFileCompressed, XLSX_MIME } from '../export/xlsx-exporter.js';
import type { ExportOutcome } from '../renderer/dom-renderer.js';

/**
 * What Excel export needs from the grid: the rows and columns every export shares (the
 * `ExportController` provides them) and a way to save the file. This module is the only one
 * that imports the workbook writer.
 */
export interface ExcelExportHost<TData> {
  getApi(): GridApi<TData>;
  getExportRows(): RowNode<TData>[];
  getExportColumns(): ResolvedColDef<TData, unknown>[];
  /** How many rows an export writes, not counting the header. */
  countExportRows(onlySelected?: boolean): number;
  downloadBlob(blob: Blob, fileName: string): void;
}

/** The export rows as an Excel workbook (built at once, not deflated). */
export function getDataAsExcel<TData>(
  host: ExcelExportHost<TData>,
  params?: ExcelExportParams,
): Blob {
  const bytes = buildExcelFile(
    host.getExportRows(),
    host.getExportColumns(),
    host.getApi(),
    params,
  );
  return new Blob([bytes as BlobPart], { type: XLSX_MIME });
}

/**
 * Builds the workbook of the export rows and downloads it. The rows are read at once; the
 * deflating runs in the background and the promise settles when the download starts. A
 * failure (a value getter that throws, a writer error) is logged and rejects the promise.
 */
export function exportExcel<TData>(
  host: ExcelExportHost<TData>,
  params?: ExcelExportParams,
): Promise<ExportOutcome | null> {
  if (typeof Blob === 'undefined') return Promise.resolve(null);
  const name = params?.fileName ?? 'export.xlsx';
  const fileName = /\.xlsx$/i.test(name) ? name : `${name}.xlsx`;
  let rowCount = 0;
  let building: Promise<Uint8Array>;
  try {
    rowCount = host.countExportRows(params?.onlySelected);
    building = buildExcelFileCompressed(
      host.getExportRows(),
      host.getExportColumns(),
      host.getApi(),
      params,
    );
  } catch (err) {
    building = Promise.reject(err);
  }
  return building
    .then((bytes) => {
      host.downloadBlob(new Blob([bytes as BlobPart], { type: XLSX_MIME }), fileName);
      return { rowCount, fileName };
    })
    .catch((err: unknown) => {
      console.error('[stramien] Excel export failed.', err);
      throw err;
    });
}
