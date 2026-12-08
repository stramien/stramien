import type { ExportOutcome, RendererCallbacks } from './dom-renderer.js';
import type { RendererContext } from './renderer-context.js';

/** How long the toolbar shows the confirmation of an export. */
const EXPORT_STATUS_MS = 4000;

/** What the export controls need from the grid. */
export type ExportControlsDeps<TData> = Pick<
  RendererCallbacks<TData>,
  'getCsvExportEnabled' | 'getExcelExportEnabled' | 'onExportCsv' | 'onExportExcel'
>;

/**
 * `csvExport` / `excelExport`: the toolbar's CSV and Excel buttons, the Excel button's
 * `aria-busy` while a workbook is built, and the toolbar text confirming the last export (read
 * out through the grid's live region). The context menu's export items run through `run` too.
 */
export class ExportControls<TData> {
  private exportCsvBtn: HTMLButtonElement | null = null;
  private exportExcelBtn: HTMLButtonElement | null = null;
  /** Toolbar text confirming the last export; clears itself after a few seconds. */
  private exportStatusEl: HTMLSpanElement | null = null;
  private exportStatusTimer: ReturnType<typeof setTimeout> | null = null;
  /** An Excel workbook is being built: further Excel exports wait for it. */
  private excelExportPending = false;

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: ExportControlsDeps<TData>,
  ) {}

  /**
   * Builds the CSV button, the Excel button and the export status, in toolbar order, for the
   * toolbar to place. Each call builds them anew (the toolbar is rebuilt after a `localeText`
   * change). Until the first call an export is only announced.
   */
  buttons(): HTMLElement[] {
    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'st-toolbar-btn st-export-csv-btn';
    exportBtn.textContent = this.ctx.t('exportCsv');
    exportBtn.addEventListener('click', () => this.exportCsv());

    const excelBtn = document.createElement('button');
    excelBtn.type = 'button';
    excelBtn.className = 'st-toolbar-btn st-export-excel-btn';
    excelBtn.textContent = this.ctx.t('exportExcel');
    excelBtn.addEventListener('click', () => this.exportExcel());

    const exportStatus = document.createElement('span');
    exportStatus.className = 'st-export-status';
    // Read out through the grid's live region; this is the visible copy
    exportStatus.setAttribute('aria-hidden', 'true');
    exportStatus.hidden = true;

    this.exportCsvBtn = exportBtn;
    this.exportExcelBtn = excelBtn;
    this.exportStatusEl = exportStatus;
    return [exportBtn, excelBtn, exportStatus];
  }

  /** Shows the buttons of the exports that are enabled (`csvExport`, `excelExport`). */
  sync(): void {
    if (this.exportCsvBtn) {
      this.exportCsvBtn.hidden = !this.deps.getCsvExportEnabled();
    }
    if (this.exportExcelBtn) this.exportExcelBtn.hidden = !this.deps.getExcelExportEnabled();
  }

  /** Runs an export as its toolbar button does (the context menu's export items). */
  run(kind: 'csv' | 'excel'): void {
    if (kind === 'csv') this.exportCsv();
    else this.exportExcel();
  }

  destroy(): void {
    if (this.exportStatusTimer) clearTimeout(this.exportStatusTimer);
  }

  /** Downloads the CSV export and confirms it. */
  private exportCsv(): void {
    this.confirmExport(this.deps.onExportCsv());
  }

  /**
   * Starts the Excel export: the toolbar button is `aria-busy` until the workbook is built,
   * and the download is confirmed then, or the failure announced (it is already logged). A
   * second request while one is building is ignored.
   */
  private exportExcel(): void {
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
      pending = this.deps.onExportExcel();
    } catch (err) {
      done();
      throw err;
    }
    void pending
      .then(
        (outcome) => {
          if (!this.ctx.isDestroyed()) this.confirmExport(outcome);
        },
        () => {
          if (!this.ctx.isDestroyed()) this.showExportStatus(this.ctx.t('exportFailed'));
        },
      )
      .finally(done);
  }

  /** Announces a finished export and shows it in the toolbar for a few seconds. */
  private confirmExport(outcome: ExportOutcome | null): void {
    if (!outcome) return;
    this.showExportStatus(
      this.ctx.t('exportDone', {
        count: outcome.rowCount.toLocaleString(),
        fileName: outcome.fileName,
      }),
    );
  }

  /** Announces an export's outcome and shows it in the toolbar for a few seconds. */
  private showExportStatus(message: string): void {
    this.ctx.announce(message);
    const status = this.exportStatusEl;
    if (!status) return;
    status.textContent = message;
    status.hidden = false;
    if (this.exportStatusTimer) clearTimeout(this.exportStatusTimer);
    this.exportStatusTimer = setTimeout(() => {
      this.exportStatusTimer = null;
      status.hidden = true;
      status.textContent = '';
    }, EXPORT_STATUS_MS);
  }
}
