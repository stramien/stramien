import type {
  ColumnFilterModel,
  ColumnInsights,
  PinnedDirection,
  ResolvedColDef,
  SortDirection,
  SortModelItem,
} from '../api/types.js';
import { columnAccessibleName } from '../columns/column-controller.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { resolveColumnFilterType } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { HEADER_CONTROL_SELECTORS, type HeaderControlRole } from './header-controls.js';
import { enabledMenuItems, wireMenuKeys } from './menu-keys.js';
import type { PopoverHost } from './popover-host.js';
import type { RowGroupingControls } from './render-types.js';
import type { RendererContext } from './renderer-context.js';

/** What the column chooser and the column menu need from the grid. */
export interface ColumnMenusDeps<TData>
  extends Pick<
      RendererCallbacks<TData>,
      | 'isPivotMode'
      | 'getAllColumns'
      | 'getSortModel'
      | 'getFilterModel'
      | 'getFilteredRowCount'
      | 'getTreeExpandAllControl'
      | 'getTreeColumnId'
      | 'getTreeExpandAllState'
      | 'onExpandAllTreeNodes'
      | 'onCollapseAllTreeNodes'
      | 'getDisplayedColumnsFlat'
      | 'previewColumnMove'
      | 'onMoveColumn'
      | 'isPinningCollapsed'
      | 'onAutoSizeColumn'
    >,
    RowGroupingControls {
  /** Sets or clears a column's filter (`null`); its events have the `'ui'` source. */
  onColumnFilterChange: (colId: string, model: ColumnFilterModel | null) => void;
  onResetState: () => void;
  onSetSortModel: (model: SortModelItem[]) => void;
  /** True when a column is hidden only because the rows are grouped by it. */
  isColumnGroupHidden: (colId: string) => boolean;
  onSetColumnVisible: (colId: string, visible: boolean) => void;
  /** Summary for the top of the column menu, or null to leave it out. */
  getColumnInsights: (colId: string) => ColumnInsights | null;
  onPinColumn: (colId: string, pinned: PinnedDirection) => void;
  onSizeColumnsToFit: () => void;
  /** Row grouping can apply (client-side row model, no tree data). */
  canRowGroup: () => boolean;
  /** The shared popover: the chooser and the menu open in it. */
  popoverHost: Pick<PopoverHost, 'open' | 'close' | 'focusInside'>;
  /** This grid's header cell for a column, if the column is displayed. */
  headerCellFor(colId: string): HTMLElement | null;
  /** Opens the filter of `col` from `trigger` (the menu's Filter… item). */
  openFilterPopover(
    col: ResolvedColDef<TData, unknown>,
    trigger: HTMLElement,
    returnTo?: HeaderControlRole,
  ): void;
  /**
   * Whether the grid has the column filter that openFilterPopover opens (the filter popover
   * module). Without it the menu has no Filter… item. Absent: it has.
   */
  hasFilterPopover?(): boolean;
  /**
   * The group bar's element, when the grid has one: while it shows, the column menu leaves the
   * group and pivot items of the other columns to it (see getGroupBar).
   */
  groupBarView?: { el: HTMLElement };
  /** Which parts of the group bar show (`rowGroupPanelShow`, `pivotPanelShow`), or null. */
  getGroupBar(): { rows: boolean; pivot: boolean } | null;
  /**
   * Pivot mode can apply: the grid runs the pivot module, client-side rows, no tree data.
   * Without it, the pivot items show wherever row grouping can apply (canRowGroup).
   */
  canPivot?(): boolean;
}

/**
 * The column chooser (the toolbar's Columns button) and the column menu of a header cell,
 * with the column summary at its top (`columnMenuInsights`). Both open in the shared popover.
 */
export class ColumnMenus<TData> {
  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 't' | 'announce'>,
    private readonly deps: ColumnMenusDeps<TData>,
  ) {}

  openChooser(trigger: HTMLElement): void {
    const { deps } = this;
    const t = this.ctx.t;
    const wrap = document.createElement('div');
    wrap.className = 'st-popover-stack';

    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.textContent = t('columns');
    wrap.appendChild(title);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'st-btn st-btn-primary';
    resetBtn.textContent = t('resetLayout');
    resetBtn.addEventListener('click', () => {
      deps.onResetState();
      deps.popoverHost.close(true);
    });

    const actions = document.createElement('div');
    actions.className = 'st-popover-actions';

    // Pivot mode shows only the generated columns, whatever the source columns' hide state:
    // a checkbox here would change nothing on screen, yet hide the column after pivot mode
    if (deps.isPivotMode()) {
      const note = document.createElement('p');
      note.className = 'st-popover-note';
      note.textContent = t('columnChooserPivotNote');
      // Focus on the note: screen readers read it, and a second Enter on the toolbar button
      // does not land on Reset layout
      note.tabIndex = -1;
      actions.append(resetBtn);
      wrap.append(note, actions);
      deps.popoverHost.open(trigger, wrap, { role: 'dialog', label: t('columns') });
      deps.popoverHost.focusInside(note);
      return;
    }

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'st-popover-input';
    searchInput.placeholder = t('findColumn');

    const listEl = document.createElement('div');
    listEl.className = 'st-set-list';

    const renderList = (query: string) => {
      listEl.replaceChildren();
      const q = query.trim().toLowerCase();
      const dataCols = deps.getAllColumns().filter((c) => !isUtilityColumn(c) && !c.pivotRole);
      for (const col of dataCols) {
        if (q && !col.headerName.toLowerCase().includes(q)) continue;
        const lbl = document.createElement('label');
        lbl.className = 'st-set-option';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        // A column hidden by row grouping cannot be shown from here; ungroup it instead
        const groupHidden = deps.isColumnGroupHidden(col.colId);
        cb.checked = !col.hide && !groupHidden;
        cb.disabled = groupHidden;
        if (groupHidden) lbl.title = t('groupHiddenHint');
        cb.addEventListener('change', () => {
          deps.onSetColumnVisible(col.colId, cb.checked);
        });
        const txt = document.createElement('span');
        txt.textContent = col.headerName;
        lbl.append(cb, txt);
        listEl.appendChild(lbl);
      }
    };

    searchInput.addEventListener('input', () => renderList(searchInput.value));
    renderList('');

    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.className = 'st-btn';
    showAllBtn.textContent = t('showAllColumns');
    showAllBtn.addEventListener('click', () => {
      for (const col of deps.getAllColumns()) {
        if (!isUtilityColumn(col) && col.hide) {
          deps.onSetColumnVisible(col.colId, true);
        }
      }
      renderList(searchInput.value);
    });

    actions.append(showAllBtn, resetBtn);
    wrap.append(searchInput, listEl, actions);

    deps.popoverHost.open(trigger, wrap, { role: 'dialog', label: t('columns') });
    deps.popoverHost.focusInside(searchInput);
  }

  /**
   * The column menu, anchored to `trigger` (the column's menu button). With `returnTo: 'cell'`
   * (opened with Alt+ArrowDown on the header cell) focus returns to the cell when it closes,
   * also from the filter its Filter… item opens.
   */
  openColumnMenu(
    trigger: HTMLElement,
    col: ResolvedColDef<TData, unknown>,
    returnTo?: HeaderControlRole,
  ): void {
    const { deps } = this;
    const { t, announce } = this.ctx;
    const wrap = document.createElement('div');
    wrap.className = 'st-menu-list';

    // The menu is named "Column actions for <column>"; a menu holds only items, groups and
    // separators, so the visual titles stay out of the accessibility tree
    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.setAttribute('aria-hidden', 'true');
    title.textContent = col.headerName;
    wrap.appendChild(title);

    const insights = deps.getColumnInsights(col.colId);
    if (insights && insights.rowCount > 0) {
      wrap.appendChild(this.createColumnInsights(insights));
    }

    /**
     * `pressed` makes it a menuitemradio, `disabledReason` disables it (shown as a note unless
     * empty). With `opensPopover` the item hands the shared popover over to the one it opens.
     */
    const addItem = (
      label: string,
      onClick: () => void,
      pressed?: boolean,
      disabledReason?: string,
      opensPopover = false,
    ) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-menu-item';
      const text = document.createElement('span');
      text.className = 'st-menu-item-label';
      text.textContent = label;
      btn.appendChild(text);
      // Arrow keys move between the items (wireMenuKeys); Tab leaves the menu
      btn.tabIndex = -1;
      if (pressed !== undefined) {
        btn.setAttribute('role', 'menuitemradio');
        btn.setAttribute('aria-checked', pressed ? 'true' : 'false');
      } else {
        btn.setAttribute('role', 'menuitem');
      }
      // A reason shows as a second line in the item (a tooltip never shows on touch, nor on
      // a disabled button in most browsers) and is part of its name; an empty one only disables
      if (disabledReason !== undefined) {
        btn.disabled = true;
        if (disabledReason) {
          const note = document.createElement('span');
          note.className = 'st-menu-item-note';
          note.textContent = disabledReason;
          btn.appendChild(note);
        }
      }
      btn.addEventListener('click', () => {
        if (opensPopover) {
          deps.popoverHost.close();
          onClick();
          return;
        }
        onClick();
        // Focus goes back to the menu button; most items render the header again, which
        // replaces it, so to the new one: a keyboard user carries on where they were
        deps.popoverHost.close(true);
      });
      wrap.appendChild(btn);
    };

    const addDivider = () => {
      const div = document.createElement('div');
      div.className = 'st-menu-divider';
      div.setAttribute('role', 'separator');
      wrap.appendChild(div);
    };

    // Sorting and filtering, as the header's own buttons do: the menu is a complete fallback
    // (on desktop those buttons show on hover), and the one way to drop a single column from
    // a multi-sort without cycling it
    if (col.sortable) {
      const sortModel = deps.getSortModel();
      const current = sortModel.find((s) => s.colId === col.colId);
      const announceSort = (sort: SortDirection | null) =>
        announce(
          sort
            ? t('sortedBy', {
                column: col.headerName,
                direction: t(sort === 'asc' ? 'sortAscending' : 'sortDescending'),
                count: deps.getFilteredRowCount(),
              })
            : t('sortCleared', { column: col.headerName }),
        );
      // A sorted column changes direction in place (a multi-sort keeps its order); an
      // unsorted one becomes the only sort, as a click on its header does
      const sortBy = (sort: SortDirection) => {
        if (current?.sort === sort) return;
        deps.onSetSortModel(
          current
            ? sortModel.map((s) => (s.colId === col.colId ? { ...s, sort } : s))
            : [{ colId: col.colId, sort }],
        );
        announceSort(sort);
      };
      addItem(t('menuSortAscending'), () => sortBy('asc'), current?.sort === 'asc');
      addItem(t('menuSortDescending'), () => sortBy('desc'), current?.sort === 'desc');
      addItem(
        t('menuClearSort'),
        () => {
          deps.onSetSortModel(sortModel.filter((s) => s.colId !== col.colId));
          announceSort(null);
        },
        undefined,
        current ? undefined : '',
      );
    }
    if (resolveColumnFilterType(col)) {
      if (deps.hasFilterPopover?.() ?? true) {
        // The filter opens from the column's funnel when it shows, so Escape, Apply and Clear
        // return focus there, as when it opens from the funnel itself
        const openFilter = () => {
          const funnel = deps
            .headerCellFor(col.colId)
            ?.querySelector<HTMLElement>(HEADER_CONTROL_SELECTORS.filter);
          // A narrow header on a touch screen folds the funnel away: the menu button stands in
          const shown = funnel && getComputedStyle(funnel).display !== 'none';
          deps.openFilterPopover(col, shown ? funnel : trigger, returnTo);
        };
        addItem(t('menuFilter'), openFilter, undefined, undefined, true);
      }
      if (deps.getFilterModel()[col.colId]) {
        addItem(t('menuClearFilter'), () => deps.onColumnFilterChange(col.colId, null));
      }
    }
    // The header's expand/collapse-all chevron is not a tab stop: its keyboard way in
    if (deps.getTreeExpandAllControl()?.header && col.colId === deps.getTreeColumnId()) {
      const { expandable, allExpanded } = deps.getTreeExpandAllState();
      if (expandable) {
        addItem(t(allExpanded ? 'collapseAll' : 'expandAll'), () => {
          if (allExpanded) deps.onCollapseAllTreeNodes();
          else deps.onExpandAllTreeNodes();
        });
      }
    }
    if (wrap.querySelector('.st-menu-item')) addDivider();

    // Moving from the keyboard: one place left or right, within the column's own zone
    if (col.movable && !isUtilityColumn(col)) {
      const flat = deps.getDisplayedColumnsFlat();
      const idx = flat.findIndex((c) => c.colId === col.colId);
      const current = flat.map((c) => c.colId);
      const changes = (toIndex: number) => {
        const preview = deps.previewColumnMove(col.colId, toIndex, undefined);
        return preview?.order.some((id, i) => id !== current[i]) ?? false;
      };
      const move = (toIndex: number) => {
        deps.onMoveColumn(col.colId, toIndex, undefined);
        const order = deps.getDisplayedColumnsFlat();
        announce(
          t('columnMovedTo', {
            column: col.headerName,
            position: order.findIndex((c) => c.colId === col.colId) + 1,
            count: order.length,
          }),
        );
      };
      const canLeft = idx > 0 && changes(idx - 1);
      const canRight = idx >= 0 && changes(idx + 1);
      addItem(t('moveColumnLeft'), () => move(idx - 1), undefined, canLeft ? undefined : '');
      addItem(t('moveColumnRight'), () => move(idx + 1), undefined, canRight ? undefined : '');
      addDivider();
    }

    // Generated pivot columns come and go with the pivot: they cannot be pinned or hidden
    const generated = col.pivotRole !== undefined;
    if (!generated) {
      // Pinning has no visible effect while the grid is too narrow to show pinned zones
      const pinBlocked = deps.isPinningCollapsed() ? t('pinTooNarrow') : undefined;
      addItem(
        t('pinLeft'),
        () => deps.onPinColumn(col.colId, 'left'),
        col.pinned === 'left',
        pinBlocked,
      );
      addItem(
        t('pinRight'),
        () => deps.onPinColumn(col.colId, 'right'),
        col.pinned === 'right',
        pinBlocked,
      );
      addItem(t('noPin'), () => deps.onPinColumn(col.colId, null), col.pinned === null, pinBlocked);

      addDivider();
    }

    addItem(t('autoSizeColumn'), () => deps.onAutoSizeColumn(col.colId));
    addItem(t('fitAllColumns'), () => deps.onSizeColumnsToFit());

    if (!generated) {
      addDivider();
      addItem(t('hideColumn'), () => this.hideColumn(col.colId));
    }

    // While the group bar shows, it changes the other columns: a menu keeps to its own column
    const groupBar = !deps.groupBarView || deps.groupBarView.el.hidden ? null : deps.getGroupBar();

    // Row grouping: "Group by" this column, and "Ungroup" for every grouped column that allows
    // it (grouped columns are usually hidden, so their own menus are out of reach)
    if (deps.canRowGroup()) {
      const groupIds = deps.getRowGroupColumnIds();
      const allCols = deps.getAllColumns();
      const ungroupable = groupIds
        .map((id) => allCols.find((c) => c.colId === id))
        .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c?.enableRowGroup))
        .filter((c) => !groupBar?.rows || c.colId === col.colId);
      const canGroupThis = col.enableRowGroup && !isUtilityColumn(col) && !col.rowGroup;
      if (canGroupThis || ungroupable.length > 0) {
        addDivider();
        if (canGroupThis) {
          addItem(t('groupBy', { column: col.headerName }), () =>
            deps.onSetRowGroupColumns([...groupIds, col.colId]),
          );
        }
        for (const grouped of ungroupable) {
          addItem(t('ungroup', { column: grouped.headerName }), () =>
            deps.onSetRowGroupColumns(groupIds.filter((id) => id !== grouped.colId)),
          );
        }
      }
    }

    // Pivoting: "Pivot by" this column (which turns pivot mode on). While pivoted the source
    // columns are hidden, so every menu lists "Pivot by" each column that can still be added,
    // "Stop pivoting by" every pivot column and "Leave pivot mode". Only with the pivot module
    if (deps.canPivot ? deps.canPivot() : deps.canRowGroup()) {
      const pivotMode = deps.isPivotMode();
      const pivotIds = deps.getPivotColumnIds();
      const allCols = deps.getAllColumns();
      const canPivot = (c: ResolvedColDef<TData, unknown>) =>
        Boolean(c.enablePivot) &&
        c.pivotRole === undefined &&
        !isUtilityColumn(c) &&
        !(pivotMode && pivotIds.includes(c.colId));
      const barPivot = Boolean(groupBar?.pivot);
      const addable =
        pivotMode && !barPivot ? allCols.filter(canPivot) : canPivot(col) ? [col] : [];
      const pivoted =
        pivotMode && !barPivot
          ? pivotIds
              .map((id) => allCols.find((c) => c.colId === id))
              .filter((c): c is ResolvedColDef<TData, unknown> => Boolean(c))
          : [];
      const offerLeave = pivotMode && !barPivot;
      if (addable.length > 0 || offerLeave) {
        addDivider();
        for (const target of addable) {
          addItem(t('pivotBy', { column: target.headerName }), () => {
            deps.onSetPivotColumns([...pivotIds.filter((id) => id !== target.colId), target.colId]);
            deps.onSetPivotMode(true);
          });
        }
        for (const pivotCol of pivoted) {
          addItem(t('stopPivotBy', { column: pivotCol.headerName }), () =>
            deps.onSetPivotColumns(pivotIds.filter((id) => id !== pivotCol.colId)),
          );
        }
        if (offerLeave) {
          addItem(t('leavePivotMode'), () => deps.onSetPivotMode(false));
        }
      }
    }

    // Pivot mode shows only generated columns: showing a source column would change nothing
    // on screen, yet show it after pivot mode
    const hiddenCols = deps.isPivotMode()
      ? []
      : deps.getAllColumns().filter((c) => c.hide && !isUtilityColumn(c) && !c.pivotRole);
    if (hiddenCols.length > 0) {
      addDivider();
      const showTitle = document.createElement('div');
      showTitle.className = 'st-popover-title';
      showTitle.setAttribute('aria-hidden', 'true');
      showTitle.style.marginTop = '4px';
      showTitle.textContent = t('showHiddenColumns');
      wrap.appendChild(showTitle);
      for (const hidden of hiddenCols) {
        addItem(t('showColumn', { column: hidden.headerName }), () =>
          deps.onSetColumnVisible(hidden.colId, true),
        );
      }
    }

    wireMenuKeys(wrap, () => deps.popoverHost.close(true));
    deps.popoverHost.open(
      trigger,
      wrap,
      { role: 'menu', label: t('columnActions', { column: columnAccessibleName(col) }) },
      returnTo,
    );
    deps.popoverHost.focusInside(enabledMenuItems(wrap)[0]);
  }

  /**
   * The column menu's Hide Column. The column's header cell goes, and with it the button or
   * cell focus would return to: focus goes to the header cell that takes its place (the next
   * column), else to the one before it, so a keyboard user carries on along the header.
   */
  private hideColumn(colId: string): void {
    const { deps } = this;
    const flat = deps.getDisplayedColumnsFlat();
    const idx = flat.findIndex((c) => c.colId === colId);
    const neighbour = idx >= 0 ? (flat[idx + 1] ?? flat[idx - 1]) : undefined;
    deps.onSetColumnVisible(colId, false);
    // Still shown (an app's columnVisible handler, ...): the menu's own focus return applies
    if (!neighbour || deps.headerCellFor(colId)) return;
    deps.popoverHost.close();
    // The cell's focusin makes it the header row's tab stop
    deps.headerCellFor(neighbour.colId)?.focus({ preventScroll: true });
  }

  /** The column summary at the top of the column menu (`columnMenuInsights`). */
  private createColumnInsights(insights: ColumnInsights): HTMLElement {
    const t = this.ctx.t;
    const box = document.createElement('div');
    box.className = 'st-column-insights';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', t('insightsLabel'));
    // A menu holds only items, which is all screen readers read in it: the lines describe the
    // menu instead (PopoverHost.open points aria-describedby at them), and the box stays out of
    // the accessibility tree. The lines, not the box: its label would stand in for its text.
    box.setAttribute('aria-hidden', 'true');
    const line = (parts: string[]) => {
      const p = document.createElement('div');
      p.className = 'st-column-insights-line';
      p.textContent = parts.join(' · ');
      p.dataset.stPopoverDescription = '';
      box.appendChild(p);
    };
    const counts = [
      t('insightsValues', { count: insights.rowCount - insights.emptyCount }),
      t('insightsDistinct', { count: insights.distinctCount }),
    ];
    if (insights.emptyCount > 0) {
      counts.push(t('insightsEmpty', { count: insights.emptyCount }));
    }
    line(counts);
    if (insights.min !== undefined && insights.max !== undefined) {
      const range = [`${t('insightsMin')} ${insights.min}`];
      if (insights.avg !== undefined) range.push(`${t('insightsAvg')} ${insights.avg}`);
      range.push(`${t('insightsMax')} ${insights.max}`);
      line(range);
    }
    if (insights.filtered) {
      const note = document.createElement('div');
      note.className = 'st-column-insights-note';
      note.textContent = t('insightsFiltered');
      note.dataset.stPopoverDescription = '';
      box.appendChild(note);
    }
    return box;
  }
}
