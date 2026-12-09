import type { ExcelExportParams, GridApi } from '../api/types.js';
import type { ExportController } from '../core/export-controller.js';
import type {
  AnyRowGridModule,
  CoreFeature,
  CoreModuleHost,
  RendererModuleHost,
} from '../core/grid-module.js';
import { buildExcelFile, buildExcelFileCompressed, XLSX_MIME } from '../export/xlsx-exporter.js';
import type { ExportOutcome } from '../renderer/dom-renderer.js';
import type { ExportControl } from '../renderer/export-controls.js';

/**
 * Excel export as an opt-in module (`excelExportModule`, option `excelExport`): the api methods
 * `getDataAsExcel` and `exportDataAsExcel`, the toolbar's Export Excel button and, with
 * `contextMenuModule`, the context menu's `'exportExcel'` item. This file is the only one that
 * imports the workbook writer, so a grid created without the module leaves the writer out of
 * the bundle.
 */

/**
 * What Excel export needs from the grid: the rows and columns every export shares (the
 * `ExportController` provides them) and a way to save the file.
 */
export type ExcelExportHost<TData> = Pick<
  ExportController<TData>,
  'getApi' | 'getExportRows' | 'getExportColumns' | 'countExportRows' | 'downloadBlob'
>;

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

/** The `GridApi` methods {@link excelExportApi} builds. */
export const EXCEL_EXPORT_API_KEYS = [
  'getDataAsExcel',
  'exportDataAsExcel',
] as const satisfies readonly (keyof GridApi)[];

export type ExcelExportApiKey = (typeof EXCEL_EXPORT_API_KEYS)[number];

/** What the Excel export api calls on the grid core. */
export type ExcelExportApiHost<TData> = Pick<CoreModuleHost<TData>, 'exporter'>;

/** The api methods of Excel export, which the module's core half contributes. */
export function excelExportApi<TData>(
  host: ExcelExportApiHost<TData>,
): Pick<GridApi<TData>, ExcelExportApiKey> {
  return {
    getDataAsExcel: (params?: ExcelExportParams) => getDataAsExcel(host.exporter, params),

    exportDataAsExcel: (params?: ExcelExportParams) => {
      return exportExcel(host.exporter, params).then(() => undefined);
    },
  };
}

/**
 * What the module's core half gives: the core's hooks and what its renderer half reads. Written
 * once for every row type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface ExcelExportCore extends CoreFeature<any> {
  api: Pick<GridApi<unknown>, ExcelExportApiKey>;
  /** `excelExport` is set: the toolbar button and the default context menu item show. */
  isEnabled(): boolean;
  /** Whether the `excelExport` config has `onlySelected`, so the menu item names the selection. */
  isOnlySelected(): boolean;
  /**
   * Starts the Excel download with the `excelExport` config; settles once the workbook is
   * built and handed to the browser, and rejects (after logging) when it cannot be built.
   */
  exportFromGrid(): Promise<ExportOutcome | null>;
}

/**
 * The toolbar's Export Excel button: `aria-busy` while a workbook is built, and the download
 * confirmed then, or the failure announced, through the toolbar's export status. The context
 * menu's `'exportExcel'` item runs through `run` too, so both share one pending guard.
 */
class ExcelExportControl implements ExportControl {
  private exportExcelBtn: HTMLButtonElement | null = null;
  /** An Excel workbook is being built: further Excel exports wait for it. */
  private excelExportPending = false;

  constructor(
    private readonly host: Pick<RendererModuleHost<unknown>, 't' | 'isDestroyed' | 'exportStatus'>,
    private readonly core: ExcelExportCore,
  ) {}

  createButton(): HTMLButtonElement {
    const excelBtn = document.createElement('button');
    excelBtn.type = 'button';
    excelBtn.className = 'st-toolbar-btn st-export-excel-btn';
    excelBtn.textContent = this.host.t('exportExcel');
    excelBtn.addEventListener('click', () => this.run());
    this.exportExcelBtn = excelBtn;
    return excelBtn;
  }

  isEnabled(): boolean {
    return this.core.isEnabled();
  }

  /**
   * Starts the Excel export: the toolbar button is `aria-busy` until the workbook is built,
   * and the download is confirmed then, or the failure announced (it is already logged). A
   * second request while one is building is ignored.
   */
  run(): void {
    if (this.excelExportPending) return;
    const done = () => {
      this.excelExportPending = false;
      this.exportExcelBtn?.removeAttribute('aria-busy');
    };
    this.excelExportPending = true;
    this.exportExcelBtn?.setAttribute('aria-busy', 'true');
    let pending: Promise<ExportOutcome | null>;
    try {
      // The sheet is built at once (a value getter may throw); only the deflating is async
      pending = this.core.exportFromGrid();
    } catch (err) {
      done();
      throw err;
    }
    const status = this.host.exportStatus;
    void pending
      .then(
        (outcome) => {
          if (!this.host.isDestroyed()) status.confirmExport(outcome);
        },
        () => {
          if (!this.host.isDestroyed()) status.showExportStatus(this.host.t('exportFailed'));
        },
      )
      .finally(done);
  }
}

/**
 * Excel export: pass it to `createGridCore` to get `getDataAsExcel`, `exportDataAsExcel`, the
 * `excelExport` toolbar button and, with `contextMenuModule`, the `'exportExcel'` context menu
 * item. `createGrid` always has it.
 */
export const excelExportModule: AnyRowGridModule<ExcelExportCore> = {
  id: 'excelExport',
  optionKeys: ['excelExport'],
  core: (host) => ({
    api: excelExportApi(host),
    defaultContextMenuItems: () => (host.options.excelExport ? ['exportExcel'] : []),
    isEnabled: () => Boolean(host.options.excelExport),
    isOnlySelected: () => {
      const cfg = host.options.excelExport;
      return typeof cfg === 'object' && cfg !== null && Boolean(cfg.onlySelected);
    },
    exportFromGrid: () => {
      const cfg =
        typeof host.options.excelExport === 'object' ? host.options.excelExport : undefined;
      // A failure is already logged; the control announces it and handles the rejection
      return exportExcel(host.exporter, cfg);
    },
  }),
  renderer: (host, core) => {
    const control = new ExcelExportControl(host, core);
    return {
      exportControl: control,
      contextMenuBuiltIns: {
        exportExcel: {
          label: () =>
            host.t(
              core.isOnlySelected() ? 'contextMenuExportSelectedExcel' : 'contextMenuExportExcel',
            ),
          run: () => control.run(),
        },
      },
    };
  },
};
