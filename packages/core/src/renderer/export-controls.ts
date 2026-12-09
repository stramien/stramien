import type { ExportOutcome, RendererCallbacks } from './dom-renderer.js';
import type { RendererContext } from './renderer-context.js';

/** How long the toolbar shows the confirmation of an export. */
const EXPORT_STATUS_MS = 4000;

/**
 * The toolbar text confirming the last export, read out through the grid's live region. The
 * CSV export and every export control of a module (the Excel export) report through it.
 */
export interface ExportStatusPort {
  /** Announces a finished export and shows it in the toolbar for a few seconds. */
  confirmExport(outcome: ExportOutcome | null): void;
  /** Announces an export's outcome and shows it in the toolbar for a few seconds. */
  showExportStatus(message: string): void;
}

/**
 * An export the toolbar offers after the CSV button, given by a module (the Excel export, see
 * features/excel-export.ts). The control owns its button and what its export does while it
 * runs (a pending guard, `aria-busy`); it reports the outcome through the ExportStatusPort its
 * module was given. ExportControls places the button and shows or hides it.
 */
export interface ExportControl {
  /**
   * Builds the toolbar button anew; called on each toolbar build (the toolbar is rebuilt after
   * a `localeText` change).
   */
  createButton(): HTMLButtonElement;
  /** Whether the export is on (its option is set): the button shows, and the toolbar with it. */
  isEnabled(): boolean;
}

/**
 * The toolbar text confirming the last export: built with the toolbar, cleared after a few
 * seconds. Until the toolbar is built an export is only announced.
 */
export class ExportStatus<TData> implements ExportStatusPort {
  /** Toolbar text confirming the last export; clears itself after a few seconds. */
  private exportStatusEl: HTMLSpanElement | null = null;
  private exportStatusTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly ctx: Pick<RendererContext<TData>, 't' | 'announce'>) {}

  /** Builds the status element anew (each toolbar build), for the toolbar to place. */
  createElement(): HTMLSpanElement {
    const exportStatus = document.createElement('span');
    exportStatus.className = 'st-export-status';
    // Read out through the grid's live region; this is the visible copy
    exportStatus.setAttribute('aria-hidden', 'true');
    exportStatus.hidden = true;
    this.exportStatusEl = exportStatus;
    return exportStatus;
  }

  /** Announces a finished export and shows it in the toolbar for a few seconds. */
  confirmExport(outcome: ExportOutcome | null): void {
    if (!outcome) return;
    this.showExportStatus(
      this.ctx.t('exportDone', {
        count: outcome.rowCount.toLocaleString(),
        fileName: outcome.fileName,
      }),
    );
  }

  /** Announces an export's outcome and shows it in the toolbar for a few seconds. */
  showExportStatus(message: string): void {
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

  destroy(): void {
    if (this.exportStatusTimer) clearTimeout(this.exportStatusTimer);
  }
}

/** What the export controls need from the grid. */
export type ExportControlsDeps<TData> = Pick<
  RendererCallbacks<TData>,
  'getCsvExportEnabled' | 'onExportCsv'
> & {
  /** The toolbar text confirming the last export. */
  status: ExportStatus<TData>;
  /** The export controls of the grid's modules, in module order: placed after the CSV button. */
  controls: readonly ExportControl[];
};

/**
 * `csvExport` and the exports of modules (`excelExport`): the toolbar's CSV button, the
 * buttons of the modules' export controls after it, and the toolbar text confirming the last
 * export (read out through the grid's live region). The context menu's CSV item runs through
 * `runCsv` too.
 */
export class ExportControls<TData> {
  private exportCsvBtn: HTMLButtonElement | null = null;
  /** The buttons of `deps.controls`, in the same order, from the last toolbar build. */
  private controlButtons: HTMLButtonElement[] = [];

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 't'>,
    private readonly deps: ExportControlsDeps<TData>,
  ) {}

  /**
   * Builds the CSV button, the modules' export buttons and the export status, in toolbar order,
   * for the toolbar to place. Each call builds them anew (the toolbar is rebuilt after a
   * `localeText` change). Until the first call an export is only announced.
   */
  buttons(): HTMLElement[] {
    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'st-toolbar-btn st-export-csv-btn';
    exportBtn.textContent = this.ctx.t('exportCsv');
    exportBtn.addEventListener('click', () => this.runCsv());

    const controlButtons = this.deps.controls.map((control) => control.createButton());
    const exportStatus = this.deps.status.createElement();

    this.exportCsvBtn = exportBtn;
    this.controlButtons = controlButtons;
    return [exportBtn, ...controlButtons, exportStatus];
  }

  /** Whether any export is on: the toolbar shows for it. */
  anyEnabled(): boolean {
    return (
      this.deps.getCsvExportEnabled() || this.deps.controls.some((control) => control.isEnabled())
    );
  }

  /** Shows the buttons of the exports that are enabled (`csvExport`, the modules' exports). */
  sync(): void {
    if (this.exportCsvBtn) {
      this.exportCsvBtn.hidden = !this.deps.getCsvExportEnabled();
    }
    this.deps.controls.forEach((control, i) => {
      const button = this.controlButtons[i];
      if (button) button.hidden = !control.isEnabled();
    });
  }

  /**
   * Downloads the CSV export and confirms it: its toolbar button, and the context menu's CSV
   * item.
   */
  runCsv(): void {
    this.deps.status.confirmExport(this.deps.onExportCsv());
  }

  destroy(): void {
    this.deps.status.destroy();
  }
}
