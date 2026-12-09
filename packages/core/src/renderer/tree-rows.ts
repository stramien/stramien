import type { RowNode } from '../api/types.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { RendererContext } from './renderer-context.js';
import { CHEVRON_ICON, svgIcon } from './svg-icon.js';

/** A rendered body row, as the tree decorator reads it: its node, elements and cells. */
export interface TreeRowEntry<TData> {
  readonly rowId: string;
  readonly node: RowNode<TData>;
  /** The row's elements, one per column zone; the first one carries role="row". */
  readonly linkedRows: readonly HTMLElement[];
  readonly cellElsByColId: ReadonlyMap<string, HTMLElement>;
}

/** What the tree row decorator needs from the grid. */
export interface TreeRowDecoratorDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'isTreeDataEnabled'
    | 'isPivotMode'
    | 'getTreeColumnId'
    | 'getTreeIndentPx'
    | 'getTreeShowChildCount'
    | 'getGroupKeyLabel'
    | 'getTreeToggleLabel'
    | 'getTreeExpandAllState'
    | 'onExpandAllTreeNodes'
    | 'onCollapseAllTreeNodes'
    | 'onToggleTreeNodeExpanded'
    | 'getAllColumns'
    | 'getApi'
  > {
  /** The header row; the tree column's header cell holds the expand/collapse-all chevron. */
  headerRootEl: HTMLElement;
}

/**
 * `treeData` (and row grouping, which renders as a tree): the tree classes and
 * `aria-level` / `aria-expanded` of the body rows, the tree cell's indent, expand toggle,
 * leaf spacer and child count, and the expand/collapse-all chevron in the tree column's header.
 */
export class TreeRowDecorator<TData> {
  constructor(
    private readonly ctx: RendererContext<TData>,
    private readonly deps: TreeRowDecoratorDeps<TData>,
  ) {}

  /**
   * The tree classes and `aria-level` / `aria-expanded` of a row's elements. The row's own
   * classes (`getRowClass` / `rowClassRules`) are the renderer's: it syncs them first.
   */
  syncRowAriaAndClasses(entry: TreeRowEntry<TData>): void {
    const isTree = this.deps.isTreeDataEnabled();
    const node = entry.node;
    // A pivot table's innermost groups are its data rows: they look like ordinary rows, and
    // only the subtotal rows above them stand out
    const pivotGroup = isTree && this.deps.isPivotMode() && Boolean(node.isGroupRow);
    for (const rowEl of entry.linkedRows) {
      rowEl.classList.toggle('st-row-tree-parent', isTree && Boolean(node.hasChildren));
      rowEl.classList.toggle('st-row-tree-group', isTree && Boolean(node.isGroupRow));
      rowEl.classList.toggle('st-row-pivot-subtotal', pivotGroup && Boolean(node.hasChildren));
      rowEl.classList.toggle('st-row-pivot-leaf', pivotGroup && !node.hasChildren);
      if (rowEl.getAttribute('role') === 'row') {
        if (isTree) {
          rowEl.setAttribute('aria-level', String((node.treeLevel ?? 0) + 1));
          if (node.hasChildren) {
            rowEl.setAttribute('aria-expanded', node.expanded ? 'true' : 'false');
          } else {
            rowEl.removeAttribute('aria-expanded');
          }
        } else {
          rowEl.removeAttribute('aria-level');
          rowEl.removeAttribute('aria-expanded');
        }
      }
    }
  }

  /**
   * Brings a reused row up to date: its tree classes and aria (see syncRowAriaAndClasses), and
   * the tree cell's indent, toggle or leaf spacer, and child count.
   */
  syncRowState(entry: TreeRowEntry<TData>): void {
    this.syncRowAriaAndClasses(entry);
    const isTree = this.deps.isTreeDataEnabled();
    const treeColId = this.deps.getTreeColumnId();
    if (!isTree || !treeColId) return;
    const cellEl = entry.cellElsByColId.get(treeColId);
    if (!cellEl) return;
    const wrap = cellEl.querySelector<HTMLDivElement>(':scope > .st-tree-cell-wrap');
    if (!wrap) return;
    const node = entry.node;
    const level = node.treeLevel ?? 0;
    const indentPx = this.deps.getTreeIndentPx();
    wrap.style.setProperty('--st-tree-level', String(level));
    wrap.style.setProperty('--st-tree-indent', `${indentPx}px`);
    wrap.classList.toggle('st-tree-has-guides', level > 0);

    const existingBtn = wrap.querySelector<HTMLButtonElement>(':scope > .st-tree-toggle-btn');
    const existingSpacer = wrap.querySelector<HTMLSpanElement>(':scope > .st-tree-leaf-spacer');
    const label = this.toggleName(node);

    if (node.hasChildren) {
      if (existingSpacer) existingSpacer.remove();
      if (existingBtn) {
        existingBtn.setAttribute('aria-expanded', node.expanded ? 'true' : 'false');
        existingBtn.setAttribute('aria-label', label);
      } else {
        wrap.prepend(this.createToggleButton(entry.rowId, Boolean(node.expanded), label));
      }
    } else {
      if (existingBtn) existingBtn.remove();
      if (!existingSpacer) {
        const spacer = document.createElement('span');
        spacer.className = 'st-tree-leaf-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        wrap.prepend(spacer);
      }
    }

    const showCount = this.deps.getTreeShowChildCount();
    const existingCount = wrap.querySelector<HTMLSpanElement>(':scope > .st-tree-count');
    if (node.hasChildren && showCount) {
      const countText = String(node.descendantCount ?? node.childCount ?? 0);
      if (existingCount) {
        existingCount.textContent = countText;
      } else {
        const countEl = document.createElement('span');
        countEl.className = 'st-tree-count';
        countEl.setAttribute('aria-hidden', 'true');
        countEl.textContent = countText;
        wrap.appendChild(countEl);
      }
    } else if (existingCount) {
      existingCount.remove();
    }
  }

  /**
   * Accessible name of a tree row's toggle: `Toggle <displayed tree cell text>` (the path
   * segment for group rows), or the `treeToggleLabel` option's result.
   */
  toggleName(node: RowNode<TData>): string {
    const api = this.deps.getApi();
    const treeColId = this.deps.getTreeColumnId();
    const col = treeColId
      ? this.deps.getAllColumns().find((c) => c.colId === treeColId)
      : undefined;
    let label = '';
    if (!node.isGroupRow && col) {
      label = getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
    }
    if (!label) label = this.deps.getGroupKeyLabel(node) || node.id;
    const custom = this.deps.getTreeToggleLabel();
    if (custom) {
      return custom({ node, data: node.data, label, expanded: Boolean(node.expanded), api });
    }
    return this.ctx.t('treeToggle', { label });
  }

  /**
   * The expand/collapse-all chevron in the tree column's header: expands all while any node
   * is collapsed, otherwise collapses all.
   */
  createExpandAllButton(): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-tree-expand-all-btn';
    // Not a tab stop: the tree column's menu has Expand all / Collapse all for the keyboard
    btn.tabIndex = -1;
    btn.replaceChildren(svgIcon(CHEVRON_ICON));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.deps.getTreeExpandAllState().allExpanded) {
        this.deps.onCollapseAllTreeNodes();
      } else {
        this.deps.onExpandAllTreeNodes();
      }
    });
    btn.addEventListener('dblclick', (e) => e.stopPropagation());
    this.syncExpandAllButton(btn);
    return btn;
  }

  /**
   * Updates the header expand/collapse-all chevron in place (it keeps focus). Only this
   * grid's own chevron: never the one of a grid nested in it.
   */
  syncExpandAllHeader(): void {
    for (const btn of this.deps.headerRootEl.querySelectorAll<HTMLButtonElement>(
      '.st-tree-expand-all-btn',
    )) {
      if (this.ctx.ownsCell(btn)) this.syncExpandAllButton(btn);
    }
  }

  /** The expand/collapse toggle of a tree row with children. */
  createToggleButton(rowId: string, expanded: boolean, label: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-tree-toggle-btn';
    btn.tabIndex = -1;
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    btn.setAttribute('aria-label', label);
    btn.replaceChildren(svgIcon(CHEVRON_ICON));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.deps.onToggleTreeNodeExpanded(rowId);
    });
    btn.addEventListener('dblclick', (e) => {
      e.stopPropagation();
    });
    return btn;
  }

  private syncExpandAllButton(btn: HTMLButtonElement): void {
    const { expandable, allExpanded } = this.deps.getTreeExpandAllState();
    const label = this.ctx.t(allExpanded ? 'collapseAll' : 'expandAll');
    btn.setAttribute('aria-expanded', allExpanded ? 'true' : 'false');
    btn.setAttribute('aria-label', label);
    btn.title = label;
    // Keeps its space so the header text stays in line with the rows' text
    btn.classList.toggle('st-tree-expand-all-empty', !expandable);
  }
}
