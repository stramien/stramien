import type {
  CellRendererParams,
  MountedComponentHandle,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { computeZoneSpans, spanOwnerIndex } from '../columns/col-span.js';
import { ROW_NUMBER_COL_ID } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import {
  getCellSubtitle,
  getFormattedCellValue,
  getRawCellValue,
} from '../pipeline/filter-engine.js';
import type { CardLayout } from './card-layout.js';
import type { CellEditorController } from './cell-editor.js';
import type { CheckboxCells } from './checkbox-cells.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { escapeAttr } from './dom-utils.js';
import type { FindView } from './find-view.js';
import type { MasterDetailView } from './master-detail-view.js';
import type { CellFlashDirection } from './render-types.js';
import type { RendererContext } from './renderer-context.js';
import type { RowDragController } from './row-drag.js';
import { CHEVRON_ICON, svgIcon } from './svg-icon.js';
import type { TreeRowDecorator } from './tree-rows.js';

/**
 * True when a column's rendered cell can change although its own value did not: it has no
 * field of its own, or derives its output through a getter, formatter, renderer or a per-row
 * class/editable callback, any of which may read other fields of the row.
 */
export function dependsOnRowData<TData>(col: ResolvedColDef<TData, unknown>): boolean {
  // Grid-owned columns (checkbox, detail toggle) are built by the renderer, not from data
  if (isUtilityColumn(col)) return false;
  return (
    !col.field ||
    col.valueGetter !== undefined ||
    col.valueFormatter !== undefined ||
    col.cellRenderer !== undefined ||
    typeof col.cellClass === 'function' ||
    typeof col.tooltip === 'function' ||
    typeof col.cellTone === 'function' ||
    typeof col.editable === 'function' ||
    typeof col.cellSubtitle === 'function' ||
    typeof col.cellEditor === 'function' ||
    typeof col.cellEditorParams === 'function'
  );
}

/** A rendered body row, as its cells are built, spanned and numbered. */
export interface BodyCellRow<TData> {
  readonly rowId: string;
  readonly node: RowNode<TData>;
  /** The row's index in the displayed rows. */
  readonly rowIdx: number;
  readonly cellElsByColId: Map<string, HTMLDivElement>;
  /**
   * Handle keys of the framework components mounted in the row's cells, so evicting the row
   * destroys them (see `BodyCells.trackMountedHandle`).
   */
  readonly cellHandleKeys: string[];
  /** Whether a cell of the row spans columns (`colSpan`), so spans must be undone. */
  hasSpans?: boolean;
}

/**
 * What the body cells need from the grid. The views built after them are reached through
 * functions, read when a cell is built.
 */
export interface BodyCellsDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getApi'
    | 'getMountAdapter'
    | 'getRowLinkColumnId'
    | 'getRowHref'
    | 'isCellEditable'
    | 'isSingleClickEdit'
    | 'isTruncatedTextTooltipEnabled'
    | 'getTreeColumnId'
    | 'isTreeDataEnabled'
    | 'isRowGroupingActive'
    | 'getGroupKeyLabel'
    | 'getTreeIndentPx'
    | 'getTreeShowChildCount'
    | 'getColumnsByZone'
    | 'hasColSpanColumns'
    | 'getPaginationState'
    | 'onToggleRowSelection'
    | 'isRowMaster'
    | 'isRowExpanded'
    | 'onToggleRowExpanded'
    | 'onCellClick'
  > {
  /** The tree cell's toggle button and its name. */
  treeRows: Pick<TreeRowDecorator<TData>, 'toggleName' | 'createToggleButton'>;
  /** Its detail panels are destroyed with the cells' components. */
  masterDetail: Pick<MasterDetailView<TData>, 'destroyPanels'>;
  /** The rendered body rows; cleared with the cells' components. */
  rowPool: { clear(): void };
  /** `find`: the match highlights a rendered cell gets. */
  findView(): Pick<FindView<TData>, 'state' | 'applyFindToCell'> | null;
  /**
   * The modules' cell decorators, run after a cell's content is built or rebuilt (the fill
   * handle, put back on the block's corner cell). See RendererFeature.decorateCell.
   */
  cellDecorators: readonly ((cell: HTMLElement) => void)[];
  /** Starts editing on a click or double click of an editable cell. */
  editor(): Pick<CellEditorController<TData>, 'activateEditableCell'>;
  /** Editable boolean cells: the checkbox they show instead of their value. */
  checkboxCells(): Pick<CheckboxCells<TData>, 'isCheckboxCell' | 'createCheckbox'>;
  /** `cardLayout`: the role of each cell in a card. */
  card(): Pick<CardLayout<TData>, 'active' | 'cardRole' | 'isTwoLineCardCell'>;
  /** `ColDef.rowDrag`: the grip of a cell. */
  rowDrag(): Pick<RowDragController<TData>, 'createRowDragHandle'>;
}

/**
 * The body cells: building a cell (checkbox, row number, detail toggle, value, renderer,
 * editable checkbox, row link), rendering its content again in place, `colSpan`, the
 * framework components mounted in cells, and the native tooltip of truncated text.
 */
export class BodyCells<TData> {
  /**
   * Framework components mounted in body cells, by handle key (`rowId` U+0001 `colId`). The
   * cell editor and the column window remove the handles of the cells they take over.
   */
  readonly mountedHandleMap = new Map<string, MountedComponentHandle>();
  private ariaCellIdCounter = 0;
  private readonly appliedCellClasses = new WeakMap<HTMLElement, string[]>();

  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: BodyCellsDeps<TData>,
  ) {}

  /** A new id for a cell that a zone row's aria-owns lists, unique per grid instance. */
  nextAriaCellId(): string {
    return `${this.ctx.anchorName.slice(2)}-c${++this.ariaCellIdCounter}`;
  }

  createBodyCell(
    entry: BodyCellRow<TData>,
    col: ResolvedColDef<TData, unknown>,
    flatColIndex: number,
    flash?: CellFlashDirection,
  ): HTMLDivElement {
    const node = entry.node;
    const rowIndex = entry.rowIdx;
    const api = this.deps.getApi();
    const cell = document.createElement('div');
    cell.className = 'st-cell';
    if (flash === 'up') cell.classList.add('st-cell-flash-up');
    else if (flash === 'down') cell.classList.add('st-cell-flash-down');
    else if (flash === 'change') cell.classList.add('st-cell-flash-change');
    cell.setAttribute('role', 'gridcell');
    cell.setAttribute('aria-colindex', String(flatColIndex + 1));
    cell.dataset.stRowIndex = String(rowIndex);
    cell.dataset.stColIndex = String(flatColIndex);
    cell.dataset.stColId = col.colId;
    cell.tabIndex = -1;
    cell.style.width = `${col.width}px`;

    if (col.align === 'right') cell.classList.add('st-cell-align-right');
    if (col.align === 'center') cell.classList.add('st-cell-align-center');
    if (col.wrapText) cell.classList.add('st-cell-wrap');
    if (col.pivotRole === 'total') cell.classList.add('st-cell-pivot-total');

    if (col.isSelectionColumn) {
      if (!node.isGroupRow) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'st-checkbox';
        cb.checked = node.selected;
        cb.setAttribute('aria-label', this.ctx.t('selectRow', { index: rowIndex + 1 }));
        // Not a tab stop (roving tabindex): Space on the cell selects the row
        cb.tabIndex = -1;
        cb.addEventListener('click', (e) => {
          e.stopPropagation();
          this.deps.onToggleRowSelection(entry.node, e.shiftKey);
        });
        cell.appendChild(cb);
      }
      return cell;
    }

    if (col.isRowNumberColumn) {
      cell.classList.add('st-cell-row-number');
      cell.textContent = this.rowNumberText(rowIndex);
      return cell;
    }

    if (col.isDetailColumn) {
      if (this.deps.isRowMaster(node)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-detail-toggle-btn';
        // Not a tab stop (roving tabindex): Enter or Space on the cell toggles it
        btn.tabIndex = -1;
        const expanded = this.deps.isRowExpanded(node.id);
        btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        btn.setAttribute(
          'aria-label',
          this.ctx.t(expanded ? 'collapseRowDetails' : 'expandRowDetails'),
        );
        btn.replaceChildren(svgIcon(CHEVRON_ICON));
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.deps.onToggleRowExpanded(entry.rowId);
        });
        cell.appendChild(btn);
      }
      return cell;
    }

    cell.addEventListener('click', (e) => {
      this.ctx.setNavPosition({ rowIndex: entry.rowIdx, colIndex: flatColIndex });
      const currentNode = api.getRowNode(entry.rowId) ?? entry.node;
      const val = getRawCellValue(currentNode, col, api);
      this.deps.onCellClick(currentNode, col, val, e);
      if (
        cell.classList.contains('st-cell-editable') &&
        !cell.classList.contains('st-cell-editing') &&
        this.deps.isSingleClickEdit(col) &&
        !(e.target as HTMLElement | null)?.closest('button, a, input, select, textarea')
      ) {
        this.deps.editor().activateEditableCell(entry.rowId, col.colId, e.target);
      }
    });

    // Editability can change with the row's data (editable callbacks), so the listener is
    // always attached and startEditingCell re-checks it; the class is refreshed on patches
    cell.classList.toggle('st-cell-editable', this.deps.isCellEditable(node, col));
    cell.addEventListener('dblclick', (e) => {
      if (!cell.classList.contains('st-cell-editable')) return;
      e.stopPropagation();
      this.deps.editor().activateEditableCell(entry.rowId, col.colId, e.target);
    });

    const handleKey = `${node.id}\u0001${col.colId}`;
    this.populateBodyCellContent(cell, node, col, handleKey);
    this.trackMountedHandle(entry, handleKey);
    return cell;
  }

  /**
   * Registers the framework component mounted for a cell, if any, with the cell's row, so
   * evicting the row destroys it.
   */
  trackMountedHandle(entry: Pick<BodyCellRow<TData>, 'cellHandleKeys'>, handleKey: string): void {
    if (this.mountedHandleMap.has(handleKey) && !entry.cellHandleKeys.includes(handleKey)) {
      entry.cellHandleKeys.push(handleKey);
    }
  }

  populateBodyCellContent(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
    existingHandle?: MountedComponentHandle,
  ): void {
    this.fillBodyCell(cell, node, col, handleKey, existingHandle);
    const findView = this.deps.findView();
    if (findView?.state) findView.applyFindToCell(cell, node.id, col.colId);
    for (const decorate of this.deps.cellDecorators) decorate(cell);
  }

  private fillBodyCell(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
    existingHandle?: MountedComponentHandle,
  ): void {
    const api = this.deps.getApi();
    const rawValue = getRawCellValue(node, col, api);
    const isTreeCell = this.deps.isTreeDataEnabled() && col.colId === this.deps.getTreeColumnId();
    // A row grouping group row shows its group key in the hierarchy cell. The column's own
    // formatter (say, a currency) is not called with the key of another column.
    const groupKeyCell = isTreeCell && node.isGroupRow && this.deps.isRowGroupingActive();
    const formattedValue = groupKeyCell
      ? this.deps.getGroupKeyLabel(node)
      : getFormattedCellValue(node, col, rawValue, api);

    // Re-populated cells (live patches, finished edits) must drop classes from the old value
    const previousClasses = this.appliedCellClasses.get(cell);
    if (previousClasses) cell.classList.remove(...previousClasses);
    if (col.cellClass) {
      const resolvedClasses =
        typeof col.cellClass === 'function'
          ? col.cellClass({
              value: rawValue,
              formattedValue,
              data: node.data,
              node,
              colDef: col,
              api,
            })
          : col.cellClass;
      const list = (
        Array.isArray(resolvedClasses) ? resolvedClasses : (resolvedClasses ?? '').split(' ')
      )
        .map((cls) => cls.trim())
        .filter(Boolean);
      cell.classList.add(...list);
      this.appliedCellClasses.set(cell, list);
    } else if (previousClasses) {
      this.appliedCellClasses.delete(cell);
    }

    // ColDef.cellTone: the value's color (a dot marker with cellToneStyle 'dot')
    const tone =
      typeof col.cellTone === 'function'
        ? col.cellTone({
            value: rawValue,
            formattedValue,
            data: node.data,
            node,
            colDef: col,
            api,
          })
        : col.cellTone;
    if (tone) {
      cell.dataset.stTone = tone;
      if (col.cellToneStyle === 'dot') cell.dataset.stToneStyle = 'dot';
      else delete cell.dataset.stToneStyle;
    } else if (cell.dataset.stTone !== undefined) {
      delete cell.dataset.stTone;
      delete cell.dataset.stToneStyle;
    }

    cell.classList.toggle('st-tree-cell', isTreeCell);

    // cardLayout: which cell is the title, which are left out, and a real label per field
    if (this.deps.card().active) {
      const role = this.deps.card().cardRole(col);
      cell.classList.toggle('st-card-title', role === 'title');
      cell.classList.toggle('st-card-image', role === 'image');
      cell.classList.toggle('st-card-actions', role === 'actions');
      cell.classList.toggle(
        'st-card-two-line',
        role !== 'system' && this.deps.card().isTwoLineCardCell(col),
      );
      cell.classList.toggle('st-card-hidden', role === 'hidden');
      if (role === 'field' && !cell.querySelector(':scope > .st-card-label')) {
        const label = document.createElement('span');
        label.className = 'st-card-label';
        label.textContent = col.headerName;
        cell.prepend(label);
      }
    }

    // ColDef.rowDrag: a grip that drags the row to another place (Alt+Arrow keys too)
    if (col.rowDrag && !node.isGroupRow && !cell.querySelector(':scope > .st-row-drag-handle')) {
      cell.prepend(this.deps.rowDrag().createRowDragHandle(node.id));
    }

    const displayText =
      isTreeCell && node.isGroupRow && !formattedValue ? (node.treeGroupKey ?? '') : formattedValue;

    // ColDef.tooltip: the cell's own hover text, set (or cleared) on every render
    if (col.tooltip) {
      const text =
        typeof col.tooltip === 'function'
          ? col.tooltip({
              value: rawValue,
              formattedValue: displayText,
              data: node.data,
              node,
              colDef: col,
              api,
            })
          : displayText;
      if (text) cell.title = text;
      else cell.removeAttribute('title');
      cell.dataset.stTooltip = '';
    } else if (cell.dataset.stTooltip !== undefined) {
      cell.removeAttribute('title');
      delete cell.dataset.stTooltip;
    }

    let contentTarget: HTMLElement = cell;
    if (isTreeCell) {
      if (existingHandle?.update) {
        const existingContent = cell.querySelector<HTMLElement>(
          ':scope > .st-tree-cell-wrap > .st-tree-content',
        );
        if (existingContent) contentTarget = existingContent;
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'st-tree-cell-wrap';
        const level = node.treeLevel ?? 0;
        const indentPx = this.deps.getTreeIndentPx();
        wrap.style.setProperty('--st-tree-level', String(level));
        wrap.style.setProperty('--st-tree-indent', `${indentPx}px`);
        if (level > 0) wrap.classList.add('st-tree-has-guides');

        if (node.hasChildren) {
          const label = this.deps.treeRows.toggleName(node);
          wrap.appendChild(
            this.deps.treeRows.createToggleButton(node.id, Boolean(node.expanded), label),
          );
        } else {
          const spacer = document.createElement('span');
          spacer.className = 'st-tree-leaf-spacer';
          spacer.setAttribute('aria-hidden', 'true');
          wrap.appendChild(spacer);
        }

        const contentEl = document.createElement('div');
        contentEl.className = 'st-tree-content';
        wrap.appendChild(contentEl);

        if (node.hasChildren && this.deps.getTreeShowChildCount()) {
          const countEl = document.createElement('span');
          countEl.className = 'st-tree-count';
          countEl.setAttribute('aria-hidden', 'true');
          countEl.textContent = String(node.descendantCount ?? node.childCount ?? 0);
          wrap.appendChild(countEl);
        }

        cell.appendChild(wrap);
        contentTarget = contentEl;
      }
    }

    const subtitle = groupKeyCell ? undefined : getCellSubtitle(node, col, rawValue, api);
    const params: CellRendererParams<TData, unknown> = {
      value: rawValue,
      formattedValue: displayText,
      data: node.data,
      node,
      colDef: col,
      api,
      eGridCell: contentTarget,
      subtitle,
    };

    if (existingHandle?.update) {
      existingHandle.update(params);
      return;
    }

    const mountAdapter = this.deps.getMountAdapter();
    if (mountAdapter?.canMount(col.cellRenderer, col.colId)) {
      const handle = mountAdapter.mount(contentTarget, col.cellRenderer, params);
      this.mountedHandleMap.set(handleKey, handle);
      return;
    }

    if (typeof col.cellRenderer === 'function') {
      const result = (col.cellRenderer as (p: CellRendererParams<TData, unknown>) => unknown)(
        params,
      );
      if (result instanceof HTMLElement) {
        contentTarget.appendChild(result);
      } else if (typeof result === 'string') {
        const span = document.createElement('span');
        span.className = 'st-cell-value';
        span.textContent = result;
        contentTarget.appendChild(span);
      }
      return;
    }

    if (col.editable && this.deps.checkboxCells().isCheckboxCell(node, col)) {
      contentTarget.appendChild(this.deps.checkboxCells().createCheckbox(node, col, rawValue));
      return;
    }

    // getRowHref: the link column's text is a real link (new tab, copy link, screen readers)
    const href =
      displayText && col.colId === this.deps.getRowLinkColumnId()
        ? this.deps.getRowHref(node)
        : undefined;
    const span = document.createElement(href ? 'a' : 'span');
    span.className = href ? 'st-cell-value st-row-link' : 'st-cell-value';
    if (href) {
      (span as HTMLAnchorElement).href = href;
      // Focus stays on the cell (roving tab stop); Enter on the cell follows the link
      span.tabIndex = -1;
    }
    span.textContent = displayText;
    contentTarget.appendChild(span);

    if (subtitle) {
      const sub = document.createElement('span');
      sub.className = 'st-cell-subtitle';
      sub.textContent = subtitle;
      const wrap = document.createElement('span');
      wrap.className =
        col.cellSubtitlePosition === 'below' ? 'st-cell-text st-cell-text-stacked' : 'st-cell-text';
      span.replaceWith(wrap);
      wrap.append(span, sub);
      // Full text on hover, as either part may be cut off
      wrap.title = displayText ? `${displayText} · ${subtitle}` : subtitle;
    }
  }

  /**
   * `colSpan`: widens each spanning cell of a rendered row over the columns it covers and
   * hides those; undoes spans the row no longer has.
   */
  applyRowSpans(entry: BodyCellRow<TData>): void {
    if (!entry.hasSpans && !this.deps.hasColSpanColumns()) return;
    const zones = this.deps.getColumnsByZone();
    const api = this.deps.getApi();
    let any = false;
    let offset = 0;
    for (const cols of [zones.left, zones.center, zones.right]) {
      const spans = computeZoneSpans(entry.node, cols, api);
      let owner = 0;
      cols.forEach((col, i) => {
        const cell = entry.cellElsByColId.get(col.colId);
        const span = spans ? spans[i]! : 1;
        if (span > 0) owner = i;
        if (!cell) return;
        if (span === 0) {
          any = true;
          cell.classList.add('st-cell-span-covered');
          cell.dataset.stSpanOwner = String(offset + owner);
          return;
        }
        cell.classList.remove('st-cell-span-covered');
        delete cell.dataset.stSpanOwner;
        let width = col.width;
        for (let k = 1; k < span; k++) width += cols[i + k]!.width;
        cell.style.width = `${width}px`;
        if (span > 1) {
          any = true;
          cell.classList.add('st-cell-spanning');
          cell.setAttribute('aria-colspan', String(span));
        } else if (cell.classList.contains('st-cell-spanning')) {
          cell.classList.remove('st-cell-spanning');
          cell.removeAttribute('aria-colspan');
        }
      });
      offset += cols.length;
    }
    entry.hasSpans = any;
  }

  /** Whether another cell of the row spans over the displayed column at `flatIndex`. */
  isCellCovered(node: RowNode<TData>, flatIndex: number): boolean {
    if (!this.deps.hasColSpanColumns()) return false;
    const zones = this.deps.getColumnsByZone();
    const api = this.deps.getApi();
    return (
      spanOwnerIndex(node, [zones.left, zones.center, zones.right], flatIndex, api) !== flatIndex
    );
  }

  /** A row's number: its position in the displayed rows, counted over all pages. */
  private rowNumberText(rowIdx: number): string {
    const page = this.deps.getPaginationState();
    const offset = page.enabled && page.startRow > 0 ? page.startRow - 1 : 0;
    return String(offset + rowIdx + 1);
  }

  /** A reused row shows the number of its new position. */
  syncRowNumberCell(entry: BodyCellRow<TData>): void {
    const cell = entry.cellElsByColId.get(ROW_NUMBER_COL_ID);
    if (!cell) return;
    const text = this.rowNumberText(entry.rowIdx);
    if (cell.textContent !== text) cell.textContent = text;
  }

  patchSingleCellElement(
    cellEl: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
    flash?: CellFlashDirection,
  ): void {
    const prevHandle = this.mountedHandleMap.get(handleKey);
    // A framework component that can take new params is updated in place, keeping its
    // local state; anything else is unmounted and rendered again
    const updateInPlace = Boolean(prevHandle?.update) && cellEl.isConnected;
    if (prevHandle && !updateInPlace) {
      this.ctx.safeDestroy(prevHandle, 'cell', handleKey);
      this.mountedHandleMap.delete(handleKey);
    }

    // Rebuilding the content would drop keyboard focus from a control inside the cell (e.g.
    // an action button during a live update): remember it and restore it afterwards
    const active = document.activeElement;
    const focusInside =
      active instanceof HTMLElement && active !== cellEl && cellEl.contains(active);
    const focusedAction = focusInside ? active.dataset.stAction : undefined;

    if (!updateInPlace) cellEl.replaceChildren();
    cellEl.classList.toggle('st-cell-editable', this.deps.isCellEditable(node, col));
    this.populateBodyCellContent(
      cellEl,
      node,
      col,
      handleKey,
      updateInPlace ? prevHandle : undefined,
    );

    if (focusInside && !cellEl.contains(document.activeElement)) {
      const same =
        focusedAction !== undefined
          ? cellEl.querySelector<HTMLElement>(
              `[data-st-action="${escapeAttr(focusedAction)}"]:not(:disabled)`,
            )
          : null;
      (same ?? cellEl).focus();
    }

    // Re-trigger flash animation cleanly if enabled
    cellEl.classList.remove('st-cell-flash-up', 'st-cell-flash-down', 'st-cell-flash-change');
    if (flash) {
      void cellEl.offsetWidth;
      if (flash === 'up') cellEl.classList.add('st-cell-flash-up');
      else if (flash === 'down') cellEl.classList.add('st-cell-flash-down');
      else cellEl.classList.add('st-cell-flash-change');
    }
  }

  /**
   * `truncatedTextTooltip`: when the pointer enters text cut off with an ellipsis (a cell
   * value, header label or group header), its full text becomes the native tooltip. Checked
   * on each hover, as widths and values change. Text with a tooltip of its own (`ColDef.tooltip`,
   * the `cellSubtitle` wrap) is left alone.
   */
  syncTruncatedTextTooltip(event: MouseEvent): void {
    if (!this.deps.isTruncatedTextTooltipEnabled()) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const el = target.closest<HTMLElement>(
      '.st-cell-value, .st-badge-text, .st-header-label, .st-header-group-cell',
    );
    if (!el || !this.ctx.rootEl.contains(el)) return;
    const auto = el.dataset.stAutoTitle !== undefined;
    if (!auto && el.hasAttribute('title')) return;
    const owner = el.parentElement?.closest('[title]');
    if (owner && this.ctx.rootEl.contains(owner)) return;
    // A group header's label may clip itself (an ellipsized .st-header-group-label) or
    // overflow the cell: either counts
    const label = el.classList.contains('st-header-group-cell')
      ? el.querySelector<HTMLElement>('.st-header-group-label')
      : null;
    const truncated = [el, label].some((n) => n !== null && n.scrollWidth > n.clientWidth + 1);
    const text = el.textContent?.trim() ?? '';
    if (truncated && text) {
      el.title = text;
      el.dataset.stAutoTitle = '';
    } else if (auto) {
      el.removeAttribute('title');
      delete el.dataset.stAutoTitle;
    }
  }

  destroyMountedComponents(): void {
    for (const [key, handle] of this.mountedHandleMap) this.ctx.safeDestroy(handle, 'cell', key);
    this.mountedHandleMap.clear();

    this.deps.masterDetail.destroyPanels();
    this.deps.rowPool.clear();
  }
}
