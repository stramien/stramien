import type { GridApi, ResolvedColDef, RowNode } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';

export interface PinnedRenderRow<TData> {
  id: string;
  data?: TData;
  formattedCells?: Record<string, string>;
}

/** The DOM of one rendered pinned row, kept across renders while its id and columns stay. */
interface PinnedRowDom {
  id: string;
  wrap: HTMLDivElement;
  centerInner: HTMLDivElement;
  /** Each cell by column id, with its text holder (`null` for utility columns). */
  cells: Map<string, { cell: HTMLDivElement; value: HTMLSpanElement | null }>;
}

/** What the pinned rows need from the grid. */
export interface PinnedRowsViewDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getPinnedTopRows'
    | 'getPinnedBottomRows'
    | 'getVisibleRowCount'
    | 'getColumnsByZone'
    | 'getApi'
  > {
  /** The pinned top rows' container, in the header stack (created in buildShell). */
  pinnedTopRootEl: HTMLDivElement;
  /** The pinned bottom rows' container, below the body (created in buildShell). */
  pinnedBottomRootEl: HTMLDivElement;
  /** Rows above the pinned top rows: header group rows, the header row, floating filters. */
  headerAriaRowCount(): number;
  /** A container was rebuilt: its center zones join the horizontal scroll sync. */
  refreshCachedSyncCenterEls(): void;
  /** Writes the grid's aria-rowcount (it counts the pinned rows). */
  updateAriaRowCount(): void;
  /** The ids of the columns in each zone: pinned rows keep their DOM while it stays. */
  getZoneColumnSignature(): string;
}

/**
 * The pinned top and bottom rows (pinned data rows and summary rows): their DOM, kept across
 * renders while their ids and columns stay, and their counts for aria-rowindex/rowcount.
 */
export class PinnedRowsView<TData> {
  /** Pinned rows rendered in the pinned top and bottom containers, with their column signature. */
  private readonly pinnedRowDom = new Map<
    HTMLDivElement,
    { colSig: string; rows: PinnedRowDom[] }
  >();
  /** Row counts used for aria-rowindex / aria-rowcount. */
  private pinnedTopRowCount = 0;
  private pinnedBottomRowCount = 0;

  constructor(private readonly deps: PinnedRowsViewDeps<TData>) {}

  /** How many pinned top rows were last rendered (for aria-rowindex / rowcount). */
  get topRowCount(): number {
    return this.pinnedTopRowCount;
  }

  /** How many pinned bottom rows were last rendered (for aria-rowcount). */
  get bottomRowCount(): number {
    return this.pinnedBottomRowCount;
  }

  renderPinnedRows(): void {
    const topRows = this.deps.getPinnedTopRows();
    const bottomRows = this.deps.getPinnedBottomRows();
    this.pinnedTopRowCount = topRows.length;
    this.pinnedBottomRowCount = bottomRows.length;
    const headerRows = this.deps.headerAriaRowCount();
    const topRebuilt = this.renderPinnedContainer(
      this.deps.pinnedTopRootEl,
      topRows,
      headerRows + 1,
    );
    const bottomRebuilt = this.renderPinnedContainer(
      this.deps.pinnedBottomRootEl,
      bottomRows,
      headerRows + topRows.length + this.deps.getVisibleRowCount() + 1,
    );
    if (topRebuilt || bottomRebuilt) this.deps.refreshCachedSyncCenterEls();
    this.deps.updateAriaRowCount();
  }

  /** Sets the width of the pinned rows' center zone content (a column resize). */
  syncCenterWidth(centerWidth: number): void {
    for (const inner of this.deps.pinnedTopRootEl.querySelectorAll<HTMLElement>(
      '.st-zone-center-inner',
    )) {
      inner.style.width = `${centerWidth}px`;
    }
    for (const inner of this.deps.pinnedBottomRootEl.querySelectorAll<HTMLElement>(
      '.st-zone-center-inner',
    )) {
      inner.style.width = `${centerWidth}px`;
    }
  }

  /** The text of one pinned row cell: its formatted summary text, or its formatted value. */
  private pinnedCellText(
    pinnedRow: PinnedRenderRow<TData>,
    col: ResolvedColDef<TData, unknown>,
    api: GridApi<TData>,
  ): string {
    if (pinnedRow.formattedCells && Object.hasOwn(pinnedRow.formattedCells, col.colId)) {
      return pinnedRow.formattedCells[col.colId] ?? '';
    }
    if (!pinnedRow.data) return '';
    const node: RowNode<TData> = {
      id: pinnedRow.id,
      data: pinnedRow.data,
      sourceIndex: -1,
      rowIndex: -1,
      selected: false,
    };
    return getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
  }

  /**
   * Renders the pinned rows of one container. Rows with the same ids under the same columns
   * keep their DOM: only changed texts, widths and row indexes are written, so a live data
   * tick does not rebuild the summary row. Returns whether the container's DOM was rebuilt.
   */
  private renderPinnedContainer(
    container: HTMLDivElement,
    rows: PinnedRenderRow<TData>[],
    firstAriaRowIndex: number,
  ): boolean {
    const prev = this.pinnedRowDom.get(container);
    if (rows.length === 0) {
      this.pinnedRowDom.delete(container);
      if (container.hidden && !container.firstChild) return false;
      container.hidden = true;
      container.replaceChildren();
      return true;
    }

    const zones = this.deps.getColumnsByZone();
    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    const api = this.deps.getApi();
    const colSig = this.deps.getZoneColumnSignature();

    if (
      prev &&
      prev.colSig === colSig &&
      prev.rows.length === rows.length &&
      prev.rows.every((dom, i) => dom.id === rows[i]!.id)
    ) {
      const allCols = [...zones.left, ...zones.center, ...zones.right];
      const centerWidthPx = `${centerWidth}px`;
      rows.forEach((pinnedRow, pinnedIdx) => {
        const dom = prev.rows[pinnedIdx]!;
        const ariaRow = String(firstAriaRowIndex + pinnedIdx);
        if (dom.wrap.getAttribute('aria-rowindex') !== ariaRow) {
          dom.wrap.setAttribute('aria-rowindex', ariaRow);
        }
        if (dom.centerInner.style.width !== centerWidthPx) {
          dom.centerInner.style.width = centerWidthPx;
        }
        for (const col of allCols) {
          const cellDom = dom.cells.get(col.colId);
          if (!cellDom) continue;
          const widthPx = `${col.width}px`;
          if (cellDom.cell.style.width !== widthPx) cellDom.cell.style.width = widthPx;
          cellDom.cell.classList.toggle('st-cell-align-right', col.align === 'right');
          cellDom.cell.classList.toggle('st-cell-align-center', col.align === 'center');
          if (!cellDom.value) continue;
          const text = this.pinnedCellText(pinnedRow, col, api);
          if (cellDom.value.textContent !== text) cellDom.value.textContent = text;
        }
      });
      return false;
    }

    container.hidden = false;
    container.replaceChildren();
    const built: PinnedRowDom[] = [];

    rows.forEach((pinnedRow, pinnedIdx) => {
      const wrap = document.createElement('div');
      wrap.className = 'st-pinned-row-wrap';
      wrap.setAttribute('role', 'row');
      wrap.setAttribute('aria-rowindex', String(firstAriaRowIndex + pinnedIdx));

      const leftZone = document.createElement('div');
      leftZone.className = 'st-zone-left';
      const centerZone = document.createElement('div');
      centerZone.className = 'st-zone-center';
      const centerInner = document.createElement('div');
      centerInner.className = 'st-zone-center-inner';
      centerInner.style.width = `${centerWidth}px`;
      centerZone.appendChild(centerInner);
      const rightZone = document.createElement('div');
      rightZone.className = 'st-zone-right';

      const cells: PinnedRowDom['cells'] = new Map();

      const renderZone = (
        cols: ResolvedColDef<TData, unknown>[],
        target: HTMLElement,
        colStart: number,
      ) => {
        if (cols.length === 0) return;
        const rowEl = document.createElement('div');
        rowEl.className = 'st-row st-row-pinned-summary';

        cols.forEach((col, localIdx) => {
          const cell = document.createElement('div');
          cell.className = 'st-cell';
          cell.setAttribute('role', 'gridcell');
          cell.setAttribute('aria-colindex', String(colStart + localIdx + 1));
          cell.dataset.stColId = col.colId;
          cell.style.width = `${col.width}px`;
          if (col.align === 'right') cell.classList.add('st-cell-align-right');
          if (col.align === 'center') cell.classList.add('st-cell-align-center');

          let value: HTMLSpanElement | null = null;
          if (!isUtilityColumn(col)) {
            value = document.createElement('span');
            value.className = 'st-cell-value';
            value.textContent = this.pinnedCellText(pinnedRow, col, api);
            cell.appendChild(value);
          }
          cells.set(col.colId, { cell, value });

          rowEl.appendChild(cell);
        });

        target.appendChild(rowEl);
      };

      renderZone(zones.left, leftZone, 0);
      renderZone(zones.center, centerInner, zones.left.length);
      renderZone(zones.right, rightZone, zones.left.length + zones.center.length);

      wrap.append(leftZone, centerZone, rightZone);
      container.appendChild(wrap);
      built.push({ id: pinnedRow.id, wrap, centerInner, cells });
    });
    this.pinnedRowDom.set(container, { colSig, rows: built });
    return true;
  }
}
