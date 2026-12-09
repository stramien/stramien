import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type {
  CellEditorType,
  GridApi,
  GridOptions,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { normalizeEditorOptions, resolveCellEditor } from '../editing/cell-editors.js';
import {
  clipboardTextKey,
  getPasteNumberParser,
  normalizeShownText,
  parseClipboardTable,
  parsePastedDate,
  parsePastedNumber,
} from '../editing/clipboard.js';
import {
  buildHtmlTable,
  neutraliseClipboardText,
  stripFormulaGuard,
  toTsvField,
} from '../export/csv-exporter.js';
import type { Translate } from '../i18n/locale-text.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import type { RowModel } from '../pipeline/row-model.js';
import { isPlainNumberText } from '../values/cell-value.js';
import type { CellRangePort } from './cell-range-port.js';
import type { EditController, PendingCellChange } from './edit-controller.js';

/** What copy and paste show on screen: the screen reader notice of what was copied or pasted. */
export interface ClipboardViewPort {
  announce(message: string): void;
}

/** The system clipboard, as copy writes to it. */
export interface ClipboardWriter {
  /** Whether there is a clipboard at all (none: a copy does nothing, without a notice). */
  isAvailable(): boolean;
  /** Writes text, or returns `null` where the browser can't. */
  writeText(text: string): Promise<void> | null;
  /** Writes text with an HTML version next to it, or returns `null` where the browser can't. */
  writeHtml(text: string, html: string): Promise<void> | null;
}

/** The browser's clipboard (`navigator.clipboard`), read on every call. */
export const browserClipboard: ClipboardWriter = {
  isAvailable: () => typeof navigator !== 'undefined' && Boolean(navigator.clipboard),
  writeText: (text) => (navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : null),
  writeHtml: (text, html) => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard.write) return null;
    const item = new ClipboardItem({
      'text/plain': new Blob([text], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
    });
    return navigator.clipboard.write([item]);
  },
};

/** What copy and paste need from the grid. */
export interface ClipboardHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  getApi(): GridApi<TData>;
  getView(): ClipboardViewPort;
  t: Translate;
  /**
   * The selected block of cells, or `null` without one (no cell selection module): a copy then
   * takes the selected rows or the focused cell, and a paste starts at the focused cell. Read
   * on every call: the module's core half is set up after this controller is built.
   */
  range(): Pick<CellRangePort, 'getBounds' | 'set'> | null;
  /** Which cells a column span covers: a paste skips them (see spanCoverage in col-span). */
  spanCoverage(): (node: RowNode<TData>, flatIndex: number) => boolean;
  /** The selected rows (in selection order). */
  selection: { selectedNodes(): RowNode<TData>[] };
  rows: Pick<
    RowModel<TData>,
    'getMode' | 'getDisplayedNodes' | 'getTreeOrderedNodes' | 'getSortedNodes'
  >;
  getDisplayedColumns(): ResolvedColDef<TData, unknown>[];
  isRowGroupingActive(): boolean;
  /** The column that shows the hierarchy (group keys), or `null`. */
  resolveTreeColumnId(): string | null;
  /** The label a group row shows in the hierarchy column. */
  groupRowLabel(node: RowNode<TData>): string;
  /** The cell value pipeline: pasted values are checked and written as one undo step. */
  edits: EditController<TData>;
  clipboard: ClipboardWriter;
}

/**
 * Copy and paste of cells: the copied block, rows or cell as tab-separated text (and an HTML
 * table), and pasting clipboard text into the editable cells, read in each column's format.
 */
export class ClipboardController<TData> {
  /**
   * The text of the grid's last copy (as {@link clipboardTextKey}), whether it starts with a
   * header row, and per copied cell (by body row, then column) whether it was a number written
   * as `String(value)`, so that pasting that text back reads those numbers as written rather
   * than in the locale.
   */
  private lastCopy: { key: string; headerRow: boolean; plain: boolean[][] } | null = null;

  constructor(private readonly host: ClipboardHost<TData>) {}

  /**
   * The selected rows to copy, in the order on screen (the tree order with grouping or tree
   * data, collapsed rows included), leaving out rows a filter hides. Server-side rows keep the
   * selection order, with the selected rows of other pages.
   */
  private getSelectedNodesInDisplayOrder(): RowNode<TData>[] {
    const selected = this.host.selection.selectedNodes();
    if (selected.length === 0 || this.host.rows.getMode() === 'serverSide') return selected;
    const ordered =
      this.host.options().treeData || this.host.isRowGroupingActive()
        ? this.host.rows.getTreeOrderedNodes()
        : this.host.rows.getSortedNodes();
    const wanted = new Set(selected);
    return ordered.filter((n) => wanted.has(n));
  }

  /**
   * Copies cells as tab-separated text. Ctrl/Cmd+C copies the selected block of cells, else
   * the selected rows, else the focused cell. From the context menu: the block or the
   * selected rows only when the clicked cell is part of them, else just that cell. A cell
   * with a tab or line break is quoted, as spreadsheets do; formula-like text gets a `'`
   * unless `clipboardSanitizeFormulas` is `false`.
   */
  handleCopy(
    rowIndex: number,
    colIndex: number,
    { fromMenu = false, withHeaders = false } = {},
  ): void {
    const selectedNodes = this.getSelectedNodesInDisplayOrder();
    const range = this.host.range()?.getBounds();
    const displayedCols = this.host.getDisplayedColumns();
    const clickedNode = this.host.rows.getDisplayedNodes()[rowIndex];
    const inRange =
      range &&
      rowIndex >= range.top &&
      rowIndex <= range.bottom &&
      colIndex >= range.left &&
      colIndex <= range.right;
    // The block to copy: formatted cell text by row and column, and its columns
    let block: { rows: RowNode<TData>[]; cols: ResolvedColDef<TData, unknown>[] } | null = null;
    let single: {
      col: ResolvedColDef<TData, unknown>;
      text: string;
      raw?: unknown;
      plain: boolean;
    } | null = null;
    if (range && (range.bottom > range.top || range.right > range.left) && (!fromMenu || inRange)) {
      block = {
        rows: this.host.rows.getDisplayedNodes().slice(range.top, range.bottom + 1),
        cols: displayedCols.slice(range.left, range.right + 1),
      };
    } else if (
      selectedNodes.length > 0 &&
      (!fromMenu || (clickedNode?.selected && selectedNodes.length > 1))
    ) {
      block = { rows: selectedNodes, cols: displayedCols };
    } else {
      const node = clickedNode;
      const col = displayedCols[colIndex];
      if (!node || !col || isUtilityColumn(col)) return;
      if (
        node.isGroupRow &&
        this.host.isRowGroupingActive() &&
        col.colId === this.host.resolveTreeColumnId()
      ) {
        // The hierarchy cell of a group row shows (and copies) the group key
        single = { col, text: this.host.groupRowLabel(node), plain: false };
      } else {
        const raw = getRawCellValue(node, col, this.host.getApi());
        // Copied text keeps the raw number of columns without a valueFormatter
        single = {
          col,
          text: getFormattedCellValue(node, col, raw, this.host.getApi(), {
            implicitFormat: false,
          }),
          raw,
          plain: !col.valueFormatter && typeof raw === 'number',
        };
      }
    }

    // Formula-like text gets a `'` (as in CSV export) so a spreadsheet shows it as text
    const sanitize = this.host.options().clipboardSanitizeFormulas !== false;
    const safe = (text: string, raw?: unknown) =>
      sanitize ? neutraliseClipboardText(text, raw) : text;
    let text: string;
    let html: string | null = null;
    // Per copied cell: a number written as `String(value)` (no valueFormatter)
    let plain: boolean[][];
    if (block) {
      const cols = block.cols.filter((c) => !isUtilityColumn(c) && !c.hide);
      const cells = block.rows.map((node) =>
        cols.map((col) => {
          const raw = getRawCellValue(node, col, this.host.getApi());
          return {
            text: safe(
              getFormattedCellValue(node, col, raw, this.host.getApi(), { implicitFormat: false }),
              raw,
            ),
            plain: !col.valueFormatter && typeof raw === 'number',
          };
        }),
      );
      const body = cells.map((r) => r.map((c) => c.text));
      plain = cells.map((r) => r.map((c) => c.plain));
      const header = withHeaders ? cols.map((c) => safe(c.headerName)) : null;
      text = [...(header ? [header] : []), ...body]
        .map((r) => r.map(toTsvField).join('\t'))
        .join('\n');
      if (this.host.options().copyHtml !== false) {
        html = buildHtmlTable(
          header,
          body,
          cols.map((c) => c.align === 'right' || c.dataType === 'number'),
        );
      }
    } else if (single) {
      const value = toTsvField(safe(single.text, single.raw));
      text = withHeaders ? `${toTsvField(safe(single.col.headerName))}\n${value}` : value;
      plain = [[single.plain]];
    } else {
      return;
    }
    if (!text) return;
    this.lastCopy = { key: clipboardTextKey(text), headerRow: withHeaders, plain };
    this.writeClipboard(text, html);
  }

  /**
   * Puts text on the clipboard, with an HTML version next to it when given (pasting into a
   * document or chat app then keeps the table). Falls back to text only where the browser
   * can't write HTML.
   */
  private writeClipboard(text: string, html: string | null): void {
    const clipboard = this.host.clipboard;
    if (!clipboard.isAvailable()) return;
    const done = () => this.host.getView().announce(this.host.t('copied'));
    const failed = () => this.host.getView().announce(this.host.t('copyFailed'));
    const writeText = () => {
      const written = clipboard.writeText(text);
      if (!written) return failed();
      written.then(done, failed);
    };
    const written = html ? clipboard.writeHtml(text, html) : null;
    if (written) {
      written.then(done, writeText);
      return;
    }
    writeText();
  }

  /**
   * Pastes clipboard text into the editable cells from the top-left cell of the selected
   * block (or the focused cell): clipboard columns go to the data columns at or after it,
   * utility columns passed over, and cells a span covers are skipped. A single value fills
   * the whole block. One undo step.
   */
  handlePaste(text: string, focused: GridFocusPosition | null): void {
    const cfg = this.host.options().cellSelection;
    if (!cfg || (typeof cfg === 'object' && cfg.paste === false)) return;
    let table = parseClipboardTable(text);
    if (table.length === 0) return;
    // Undo the `'` that copy puts before formula-like text, so a copy within the grid
    // pastes back unchanged
    if (this.host.options().clipboardSanitizeFormulas !== false) {
      table = table.map((row) => row.map(stripFormulaGuard));
    }
    const bounds =
      this.host.range()?.getBounds() ??
      (focused
        ? {
            top: focused.rowIndex,
            bottom: focused.rowIndex,
            left: focused.colIndex,
            right: focused.colIndex,
          }
        : null);
    if (!bounds) return;

    const rows = this.host.rows.getDisplayedNodes();
    const cols = this.host.getDisplayedColumns();
    const fill =
      table.length === 1 &&
      table[0]!.length === 1 &&
      (bounds.bottom > bounds.top || bounds.right > bounds.left);
    // Clipboard lines past the last row have nowhere to go
    const height = Math.min(
      fill ? bounds.bottom - bounds.top + 1 : table.length,
      Math.max(0, rows.length - bounds.top),
    );
    // Clipboard columns map onto data columns only, the way copy leaves utility columns
    // (selection, row number, ...) out: a copied block pastes back where it came from
    const targets: number[] = [];
    for (let i = bounds.left; i < cols.length && (!fill || i <= bounds.right); i++) {
      if (!isUtilityColumn(cols[i]!)) targets.push(i);
    }
    // A loop, not Math.max(...): spreading one argument per line overflows on a huge paste
    let width = targets.length;
    if (!fill) {
      let widest = 0;
      for (let r = 0; r < height && widest < width; r++) {
        widest = Math.max(widest, table[r]!.length);
      }
      width = Math.min(width, widest);
    }
    const covered = this.host.spanCoverage();
    // The grid's own copy: numbers it wrote as `String(value)` (`1.234`) are read as written,
    // not in the locale (where `1.234` could be 1234). Text from elsewhere is read by locale.
    const own =
      this.lastCopy && this.lastCopy.key === clipboardTextKey(text) ? this.lastCopy : null;
    const isPlain = (row: number, col: number) =>
      own !== null && own.plain[own.headerRow ? row - 1 : row]?.[col] === true;

    const list: PendingCellChange<TData>[] = [];
    let skipped = 0;
    const firstCol = targets[0] ?? bounds.left;
    let lastRow = bounds.top;
    let lastCol = firstCol;
    for (let r = 0; r < height; r++) {
      const node = rows[bounds.top + r];
      if (!node) break;
      for (let c = 0; c < width; c++) {
        const index = targets[c]!;
        const cellText = fill ? table[0]![0]! : table[r]?.[c];
        if (cellText === undefined) continue;
        lastRow = Math.max(lastRow, bounds.top + r);
        lastCol = Math.max(lastCol, index);
        // A cell a span covers is not shown, so it is not edited
        if (covered(node, index)) {
          skipped++;
          continue;
        }
        const change = this.host.edits.checkedCellChange(node, cols[index]!, {
          text: cellText,
          plain: fill ? isPlain(0, 0) : isPlain(r, c),
        });
        if (change === 'skip') skipped++;
        else if (change) list.push(change);
      }
    }

    const applied = this.host.edits.applyCellValueChanges(list, 'paste');
    skipped += list.length - applied.length;
    // Select what was pasted, so it can be checked or copied again
    this.host
      .range()
      ?.set({ rowIndex: bounds.top, colIndex: firstCol }, { rowIndex: lastRow, colIndex: lastCol });
    const message =
      skipped > 0
        ? this.host.t('pastedCellsSkipped', { count: applied.length, skipped })
        : this.host.t('pastedCells', { count: applied.length });
    this.host.getView().announce(message);
  }

  /**
   * Converts pasted text to the column's value type, reading it the way the column shows
   * values: number presets read their own format (locale, percent scale), date columns their
   * formatted dates, boolean columns their labels. `plain` marks a number the grid itself
   * wrote as `String(value)` (a fill, or a paste of its own copy of a number in a column
   * without a `valueFormatter`), which is read as it is rather than in a locale.
   */
  parsePastedValue(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    oldValue: unknown,
    text: string,
    plain = false,
  ): { ok: true; value: unknown } | { ok: false } {
    if (col.valueParser) {
      return { ok: true, value: this.host.edits.parseCellValue(node, col, oldValue, text, 'text') };
    }
    const editor = resolveCellEditor(node, col, {
      api: this.host.getApi(),
      registry: this.host.options().cellEditors,
      mountAdapter: this.host.options().componentMountAdapter,
    });
    const type: CellEditorType =
      editor.kind === 'builtin'
        ? editor.type
        : col.dataType === 'number' || col.dataType === 'date'
          ? col.dataType
          : 'text';
    const trimmed = text.trim();
    if (type === 'number' || col.dataType === 'number') {
      if (trimmed === '') return { ok: true, value: null };
      const parse = getPasteNumberParser(col.valueFormatter);
      const num =
        plain && isPlainNumberText(trimmed)
          ? Number(trimmed)
          : parse
            ? parse(trimmed, this.host.options().locale)
            : parsePastedNumber(trimmed, this.host.options().locale);
      return num === null ? { ok: false } : { ok: true, value: num };
    }
    if (type === 'checkbox' || col.dataType === 'boolean') {
      const lower = normalizeShownText(trimmed);
      // The column's own labels first (booleanColumn's trueLabel / falseLabel, localized)
      const yes = this.formatPastedCandidate(node, col, true);
      const no = this.formatPastedCandidate(node, col, false);
      if (yes !== null && no !== null && normalizeShownText(yes) !== normalizeShownText(no)) {
        if (lower !== '' && lower === normalizeShownText(yes)) return { ok: true, value: true };
        if (lower !== '' && lower === normalizeShownText(no)) return { ok: true, value: false };
      }
      if (['true', 'yes', 'on', '1', 'x', '✓'].includes(lower)) return { ok: true, value: true };
      if (['false', 'no', 'off', '0', ''].includes(lower)) return { ok: true, value: false };
      return { ok: false };
    }
    if (type === 'select' && editor.params.values) {
      const options = normalizeEditorOptions(editor.params.values);
      const match =
        options.find((o) => String(o.value) === trimmed) ??
        options.find((o) => o.label.toLowerCase() === trimmed.toLowerCase());
      return match ? { ok: true, value: match.value } : { ok: false };
    }
    if (type === 'date' || col.dataType === 'date') {
      return parsePastedDate(text, oldValue, (value) =>
        this.formatPastedCandidate(node, col, value),
      );
    }
    return { ok: true, value: this.host.edits.parseCellValue(node, col, oldValue, text, type) };
  }

  /** The text a cell would show for `value`, or null when the column's formatter throws. */
  private formatPastedCandidate(
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    value: unknown,
  ): string | null {
    try {
      return getFormattedCellValue(node, col, value, this.host.getApi());
    } catch {
      return null;
    }
  }
}
