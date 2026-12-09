import type { CsvExportParams, GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import type { ColumnController } from '../columns/column-controller.js';
import { buildCsvString, downloadCsvFile } from '../export/csv-exporter.js';
import type { RowModel } from '../pipeline/row-model.js';
import type { ExportOutcome } from '../renderer/dom-renderer.js';
import type { ExcelExportHost } from './excel-export.js';

/** What exports need from the grid. */
export interface ExportHost<TData> {
  getApi(): GridApi<TData>;
  /** The row model (read on every call). */
  rows(): Pick<
    RowModel<TData>,
    'getMode' | 'getDisplayedNodes' | 'getTreeOrderedNodes' | 'getSortedNodes'
  >;
  /** The column controller (read on every call). */
  columns(): Pick<
    ColumnController<TData>,
    'isPivotActive' | 'getDisplayedColumnsFlat' | 'getAllColumnsInDisplayOrder'
  >;
  /** Rows grouped by the grid: group columns set, or pivot mode. */
  isRowGroupingActive(): boolean;
  /** Saves a file (a temporary download link in the browser). */
  downloadBlob(blob: Blob, fileName: string): void;
}

/**
 * CSV export and the row and column choice every export shares. Excel export lives in
 * `excel-export.ts` and reads the rows and columns through this controller.
 */
export class ExportController<TData> implements ExcelExportHost<TData> {
  constructor(private readonly host: ExportHost<TData>) {}

  getApi(): GridApi<TData> {
    return this.host.getApi();
  }

  downloadBlob(blob: Blob, fileName: string): void {
    this.host.downloadBlob(blob, fileName);
  }

  /**
   * The columns exports choose from, in on-screen order: all of them (hidden ones are left out
   * unless asked for), or in pivot mode the pivot table's columns.
   */
  getExportColumns(): ResolvedColDef<TData, unknown>[] {
    const columns = this.host.columns();
    return columns.isPivotActive()
      ? columns.getDisplayedColumnsFlat()
      : columns.getAllColumnsInDisplayOrder();
  }

  /** The export rows as CSV text. */
  getDataAsCsv(params?: CsvExportParams): string {
    return buildCsvString(
      this.getExportRows(),
      this.getExportColumns(),
      this.host.getApi(),
      params,
    );
  }

  /** Downloads the export rows as CSV; returns the file name and how many rows it holds. */
  exportCsv(params?: CsvExportParams): ExportOutcome | null {
    if (typeof document === 'undefined' || typeof Blob === 'undefined') return null;
    const name = params?.fileName ?? 'export.csv';
    const fileName = name.endsWith('.csv') ? name : `${name}.csv`;
    downloadCsvFile(this.host.getApi().getDataAsCsv(params), fileName);
    return { rowCount: this.countExportRows(params?.onlySelected), fileName };
  }

  /** How many rows an export writes, not counting the header. */
  countExportRows(onlySelected?: boolean): number {
    const rows = this.getExportRows();
    return onlySelected ? rows.filter((r) => r.selected).length : rows.length;
  }

  /**
   * The rows CSV and Excel export write: with row grouping the data rows in group order,
   * collapsed groups included, and no group rows (the grouped columns, exported even while
   * hidden by grouping, carry the keys); with server-side rows the loaded ones.
   */
  getExportRows(): RowNode<TData>[] {
    const rows = this.host.rows();
    if (rows.getMode() === 'serverSide') return rows.getDisplayedNodes();
    // Pivot mode: the pivot table, every group row in order (the data rows are not in it)
    if (this.host.columns().isPivotActive()) return rows.getTreeOrderedNodes();
    if (this.host.isRowGroupingActive()) {
      return rows.getTreeOrderedNodes().filter((n) => !n.isGroupRow);
    }
    return rows.getSortedNodes();
  }
}
