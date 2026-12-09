import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type {
  ContextMenuItemDef,
  ContextMenuParams,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { ContextMenuBuiltIn } from '../core/grid-module.js';
import { getRawCellValue } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { supportsNativePopover } from './dom-utils.js';
import { enabledMenuItems, isContextMenuEntry, wireMenuKeys } from './menu-keys.js';
import type { RendererContext } from './renderer-context.js';

/** What the context menu needs from the grid. */
export interface ContextMenuDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    'getDisplayedRows' | 'getDisplayedColumnsFlat' | 'getAllColumns' | 'getApi'
  > {
  /**
   * Items of the context menu for a body cell, or `null` for the browser's own menu (no
   * `contextMenu`, or `getContextMenuItems` returned nothing).
   */
  getContextMenuItems: (
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
  ) => ContextMenuItemDef<TData>[] | null;
  /** `cellContextMenu` event, before the grid's menu opens. */
  onCellContextMenu: (
    node: RowNode<TData>,
    colDef: ResolvedColDef<TData, unknown>,
    rowIndex: number,
    event: MouseEvent | KeyboardEvent,
  ) => void;
  /** Context menu "Copy" / "Copy with headers" for the cell it was opened on. */
  onContextMenuCopy: (rowIndex: number, colIndex: number, withHeaders: boolean) => void;
  /** Whether the CSV export's config has `onlySelected`, so its menu item names the selection. */
  isExportOnlySelected: (kind: 'csv') => boolean;
  /**
   * The selected cell block as inclusive display indices, with its fixed corner (null without
   * the cell selection module).
   */
  getCellRangeBounds: () => {
    top: number;
    bottom: number;
    left: number;
    right: number;
    anchor: GridFocusPosition;
  } | null;
  /** Clears the cell block; returns whether there was one. */
  onClearCellRange: () => boolean;
  /**
   * The menu element (see createContextMenuEl); the context menu module (features/
   * context-menu.ts) creates it, and the renderer places it right after the shared popover.
   */
  el: HTMLDivElement;
  /** The body viewport: the menu opens for its cells only. */
  bodyViewportEl: HTMLElement;
  /** Closes the shared popover (column menu, filter), which the menu replaces. */
  closePopover(): void;
  /** Focuses the body cell at `pos` (`preventScroll`: without scrolling it into view). */
  focusGridCell(pos: GridFocusPosition, preventScroll: boolean): void;
  /** Runs the CSV export, as the toolbar button does. */
  runExport(kind: 'csv'): void;
  /** The modules' rendering of a built-in item, such as `'exportExcel'` (see grid-module.ts). */
  builtIn?(item: string): ContextMenuBuiltIn | undefined;
}

/** Creates the context menu element (`.st-popover.st-context-menu`), closed. */
export function createContextMenuEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'st-popover st-context-menu';
  if (supportsNativePopover()) el.setAttribute('popover', 'manual');
  el.hidden = !supportsNativePopover();
  return el;
}

/**
 * The grid's context menu (`contextMenu`): opened by a right-click, the context menu key or
 * Shift+F10 on a body cell, at the pointer or below the cell. Its items come from
 * `getContextMenuItems`; it closes on Escape, Tab, an item, a press outside it, a window blur
 * or resize, and a scroll of the grid (the module's closeContextMenu hook calls close()).
 */
export class ContextMenuView<TData> {
  /** The context menu (`contextMenu`): its own element, as it opens at the pointer. */
  private readonly contextMenuEl: HTMLDivElement;
  /** Cell the open context menu belongs to (focus returns there). */
  private contextMenuCell: HTMLElement | null = null;
  private contextMenuDismissHandler: ((e: Event) => void) | null = null;
  /**
   * Shift+F10 is handled on keydown; the `contextmenu` event some browsers send right after
   * it is not handled (nor emitted) again. `opened`: whether the grid's menu opened.
   */
  private contextMenuKeyHandled: { at: number; opened: boolean } | null = null;

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 't' | 'signal' | 'setNavPosition'>,
    private readonly deps: ContextMenuDeps<TData>,
  ) {
    this.contextMenuEl = deps.el;
  }

  /** Right-click (or the context menu key) in the body: the grid's menu, when enabled. */
  handleBodyContextMenu(event: MouseEvent): void {
    const key = this.contextMenuKeyHandled;
    this.contextMenuKeyHandled = null;
    if (key && Date.now() - key.at < 300) {
      // The browser's follow-up to Shift+F10, which was handled on keydown
      if (key.opened) event.preventDefault();
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target) return;
    // A keyboard-opened menu (context menu key) has no pointer position inside the cell
    const cell = target.closest<HTMLElement>('.st-cell');
    const rect = cell?.getBoundingClientRect();
    const atPointer =
      rect &&
      (event.clientX !== 0 || event.clientY !== 0) &&
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    const point = atPointer ? { x: event.clientX, y: event.clientY } : null;
    if (this.openContextMenuForTarget(target, event, point)) event.preventDefault();
  }

  /**
   * Shift+F10 on a body cell: opens the menu there and remembers that the key was handled,
   * so the `contextmenu` event that may follow is not handled again. Returns whether the
   * grid's menu opened (false: the browser's menu).
   */
  openFromKey(target: HTMLElement, event: KeyboardEvent): boolean {
    const opened = this.openContextMenuForTarget(target, event, null);
    this.contextMenuKeyHandled = { at: Date.now(), opened };
    return opened;
  }

  /**
   * Emits `cellContextMenu` for the body cell at `target` and opens the grid's menu there.
   * Returns false (browser menu) outside a data cell, in an editor, a detail panel or a link,
   * and when the menu is off or has no items for the cell (separators alone are no items).
   */
  private openContextMenuForTarget(
    target: HTMLElement,
    event: MouseEvent | KeyboardEvent,
    point: { x: number; y: number } | null,
  ): boolean {
    const { deps } = this;
    const cell = target.closest<HTMLElement>('.st-cell[data-st-row-index]');
    if (!cell || !deps.bodyViewportEl.contains(cell)) return false;
    // Content of a detail panel (even a nested grid) is the app's own
    const detail = target.closest('.st-detail-row');
    if (detail && deps.bodyViewportEl.contains(detail)) return false;
    if (cell.classList.contains('st-cell-editing')) return false;
    if (target.closest('a[href], input, textarea, select')) return false;
    const rowIndex = Number(cell.dataset.stRowIndex);
    const colIndex = Number(cell.dataset.stColIndex);
    if (!(rowIndex >= 0)) return false;
    const node = deps.getDisplayedRows()[rowIndex];
    const col = deps.getDisplayedColumnsFlat()[colIndex];
    if (!node || !col) return false;
    deps.onCellContextMenu(node, col, rowIndex, event);
    if (isUtilityColumn(col)) return false;
    const items = deps.getContextMenuItems(node, col, rowIndex);
    // Nothing to show (e.g. only separators): the browser's menu, and no selection change
    if (!items?.some((item) => isContextMenuEntry(item) || this.builtInFor(item))) return false;

    // Like a spreadsheet: a right-click outside the selected block selects the cell
    const range = deps.getCellRangeBounds();
    const inRange =
      range &&
      rowIndex >= range.top &&
      rowIndex <= range.bottom &&
      colIndex >= range.left &&
      colIndex <= range.right;
    if (!inRange) {
      if (range) deps.onClearCellRange();
      this.ctx.setNavPosition({ rowIndex, colIndex });
      // No scroll: a scroll closes the menu (a partly hidden row would scroll into view)
      deps.focusGridCell({ rowIndex, colIndex }, true);
    }
    return this.openContextMenu(cell, node.id, col.colId, items, point);
  }

  /** Builds and shows the context menu; false when no item rendered, so nothing opened. */
  private openContextMenu(
    cell: HTMLElement,
    rowId: string,
    colId: string,
    items: ContextMenuItemDef<TData>[],
    point: { x: number; y: number } | null,
  ): boolean {
    const { deps } = this;
    const t = this.ctx.t;
    this.close(false);
    deps.closePopover();
    const menu = this.contextMenuEl;
    menu.replaceChildren();
    const list = document.createElement('div');
    list.className = 'st-menu-list';
    list.setAttribute('role', 'menu');
    // Takes focus when no item is enabled, so Escape and Tab (wireMenuKeys) still close it
    list.tabIndex = -1;
    list.setAttribute('aria-label', t('contextMenu'));

    // The row and column at the time the item is chosen (data may have changed meanwhile)
    const currentParams = (): ContextMenuParams<TData> | null => {
      const api = deps.getApi();
      const node = api.getRowNode(rowId);
      const col = deps.getAllColumns().find((c) => c.colId === colId);
      if (!node || !col) return null;
      return {
        api,
        node,
        data: node.data,
        colDef: col,
        value: getRawCellValue(node, col, api),
        rowIndex: deps.getDisplayedRows().findIndex((n) => n.id === rowId),
      };
    };
    const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform);

    let lastWasSeparator = true;
    for (const item of items) {
      if (item === 'separator') {
        if (lastWasSeparator) continue;
        const div = document.createElement('div');
        div.className = 'st-menu-divider';
        div.setAttribute('role', 'separator');
        list.appendChild(div);
        lastWasSeparator = true;
        continue;
      }
      const builtIn = this.builtInFor(item);
      let label: string;
      let run: () => void;
      let disabled = false;
      let danger = false;
      let shortcut: string | undefined;
      if (item === 'copy' || item === 'copyWithHeaders') {
        const withHeaders = item === 'copyWithHeaders';
        label = t(withHeaders ? 'contextMenuCopyWithHeaders' : 'contextMenuCopy');
        if (!withHeaders) shortcut = isMac ? '⌘C' : 'Ctrl+C';
        run = () => {
          // Where the cell is now: a sort or live update may have moved it
          const nowRow = deps.getDisplayedRows().findIndex((n) => n.id === rowId);
          const nowCol = deps.getDisplayedColumnsFlat().findIndex((c) => c.colId === colId);
          if (nowRow >= 0 && nowCol >= 0) {
            deps.onContextMenuCopy(nowRow, nowCol, withHeaders);
          }
        };
      } else if (item === 'exportCsv') {
        label = t(
          deps.isExportOnlySelected('csv')
            ? 'contextMenuExportSelectedCsv'
            : 'contextMenuExportCsv',
        );
        run = () => deps.runExport('csv');
      } else if (builtIn) {
        label = builtIn.label();
        run = () => builtIn.run();
      } else if (typeof item === 'object' && item) {
        label = item.label;
        disabled = Boolean(item.disabled);
        danger = Boolean(item.danger);
        shortcut = item.shortcut;
        run = () => {
          const params = currentParams();
          if (params) item.action(params);
        };
      } else {
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = danger ? 'st-menu-item st-menu-item-danger' : 'st-menu-item';
      btn.setAttribute('role', 'menuitem');
      btn.tabIndex = -1;
      btn.disabled = disabled;
      const text = document.createElement('span');
      text.textContent = label;
      btn.appendChild(text);
      if (shortcut) {
        const hint = document.createElement('span');
        hint.className = 'st-menu-shortcut';
        hint.setAttribute('aria-hidden', 'true');
        hint.textContent = shortcut;
        btn.appendChild(hint);
      }
      btn.addEventListener('click', () => {
        this.close(true);
        run();
      });
      list.appendChild(btn);
      lastWasSeparator = false;
    }
    if (list.lastElementChild?.classList.contains('st-menu-divider')) {
      list.lastElementChild.remove();
    }
    if (!list.querySelector('.st-menu-item')) return false;

    wireMenuKeys(list, () => this.close(true));
    menu.appendChild(list);
    this.contextMenuCell = cell;
    // Shows which cell (and row) the menu acts on while focus is in the menu
    cell.classList.add('st-cell-context-target');

    if (supportsNativePopover()) {
      try {
        (menu as unknown as { showPopover: () => void }).showPopover();
      } catch {
        // Already open or unsupported environment
      }
    } else {
      menu.hidden = false;
    }
    const anchor =
      point ??
      (() => {
        const r = cell.getBoundingClientRect();
        return { x: r.left + 8, y: r.bottom };
      })();
    this.positionContextMenu(anchor.x, anchor.y);

    // Close on a press outside the menu, on blur of the window, or on a resize
    const dismiss = (e: Event) => {
      if (e.type === 'pointerdown' && menu.contains(e.target as Node)) return;
      this.close(false);
    };
    this.contextMenuDismissHandler = dismiss;
    const signal = this.ctx.signal;
    document.addEventListener('pointerdown', dismiss, { capture: true, signal });
    window.addEventListener('blur', dismiss, { signal });
    window.addEventListener('resize', dismiss, { signal });

    (enabledMenuItems(list)[0] ?? list).focus();
    return true;
  }

  /** Places the context menu at a point, kept inside the window. */
  private positionContextMenu(x: number, y: number): void {
    const menu = this.contextMenuEl;
    menu.style.position = 'fixed';
    menu.style.margin = '0';
    menu.style.inset = 'auto';
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const width = rect.width || 200;
    const height = rect.height || 120;
    const left = x + width > vw - 8 ? Math.max(8, x - width) : x;
    const top = y + height > vh - 8 ? Math.max(8, y - height) : y;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  /** The module's rendering of a built-in item (see ContextMenuBuiltIn), if any. */
  private builtInFor(item: unknown): ContextMenuBuiltIn | undefined {
    return typeof item === 'string' ? this.deps.builtIn?.(item) : undefined;
  }

  /** Closes the context menu; `restoreFocus` returns focus to its cell (Escape, an item). */
  close(restoreFocus: boolean): void {
    const cell = this.contextMenuCell;
    if (!cell) return;
    this.contextMenuCell = null;
    cell.classList.remove('st-cell-context-target');
    const menu = this.contextMenuEl;
    if (this.contextMenuDismissHandler) {
      document.removeEventListener('pointerdown', this.contextMenuDismissHandler, true);
      window.removeEventListener('blur', this.contextMenuDismissHandler);
      window.removeEventListener('resize', this.contextMenuDismissHandler);
      this.contextMenuDismissHandler = null;
    }
    const hadFocus = menu.contains(document.activeElement);
    if (supportsNativePopover()) {
      try {
        (menu as unknown as { hidePopover: () => void }).hidePopover();
      } catch {
        // Already closed
      }
    } else {
      menu.hidden = true;
    }
    menu.replaceChildren();
    if ((restoreFocus || hadFocus) && cell.isConnected) cell.focus({ preventScroll: true });
  }
}
