import type { BuiltInAggFunc, ResolvedColDef } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { escapeAttr } from './dom-utils.js';
import { wireMenuKeys } from './menu-keys.js';
import type { PopoverHost } from './popover-host.js';
import type { RendererContext } from './renderer-context.js';

/** What the group bar needs from the grid. */
export interface GroupBarDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'isPivotMode'
    | 'getRowGroupColumnIds'
    | 'getPivotColumnIds'
    | 'onSetRowGroupColumns'
    | 'onSetPivotColumns'
    | 'onSetPivotMode'
    | 'getAllColumns'
  > {
  /** Which parts of the group bar show (`rowGroupPanelShow`, `pivotPanelShow`), or null. */
  getGroupBar(): { rows: boolean; pivot: boolean } | null;
  onSetColumnAggFunc(colId: string, aggFunc: BuiltInAggFunc | null): void;
  /**
   * The bar element (`.st-group-bar`); the group bar module (features/group-bar.ts) creates
   * it, and the renderer places it right after the toolbar.
   */
  el: HTMLDivElement;
  /** The shared popover: the + lists and the aggregation menu open in it. */
  popoverHost: Pick<PopoverHost, 'open' | 'close'>;
  /** Whether rows show as cards: the bar hides then. */
  isCardMode(): boolean;
}

/**
 * The group bar (`rowGroupPanelShow`, `pivotPanelShow`): the row group columns, and in pivot
 * mode the pivot columns and the values, as chips to add and remove, with the aggregation
 * menu of a value chip. ToolbarView renders it with the toolbar.
 */
export class GroupBarView<TData> {
  /** rowGroupPanelShow / pivotPanelShow: the Rows, Columns and Values chips. */
  readonly el: HTMLDivElement;
  /** What the group bar shows; it is built again only when this changes. */
  private groupBarKey = '';

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 't' | 'anchorName'>,
    private readonly deps: GroupBarDeps<TData>,
  ) {
    this.el = deps.el;
  }

  /**
   * The group bar (`rowGroupPanelShow`, `pivotPanelShow`): the row group columns, and in pivot
   * mode the pivot columns and the values, as chips to add and remove. Built again only when
   * what it shows changes, so focus and the popover survive data updates.
   */
  render(): void {
    const { deps } = this;
    const t = this.ctx.t;
    const bar = deps.isCardMode() ? null : deps.getGroupBar();
    if (!bar) {
      if (!this.el.hidden || this.groupBarKey) {
        this.el.hidden = true;
        this.el.replaceChildren();
        this.groupBarKey = '';
      }
      return;
    }
    const cols = deps
      .getAllColumns()
      .filter((c) => !isUtilityColumn(c) && c.pivotRole === undefined);
    const byId = new Map(cols.map((c) => [c.colId, c] as const));
    const pick = (ids: string[]) =>
      ids.map((id) => byId.get(id)).filter((c): c is ResolvedColDef<TData, unknown> => !!c);
    const pivotMode = bar.pivot && deps.isPivotMode();
    const rows = pick(deps.getRowGroupColumnIds());
    const pivots = pivotMode ? pick(deps.getPivotColumnIds()) : [];
    const values = pivotMode ? cols.filter((c) => c.aggFunc) : [];
    const key = JSON.stringify([
      bar,
      pivotMode,
      rows.map((c) => c.colId),
      pivots.map((c) => c.colId),
      values.map((c) => [c.colId, typeof c.aggFunc === 'function' ? 'fn' : c.aggFunc]),
      cols.map((c) => [c.colId, c.headerName, c.enableRowGroup, c.enablePivot, c.enableValue]),
      t('groupBarRows'),
    ]);
    if (key === this.groupBarKey && !this.el.hidden) return;
    this.groupBarKey = key;

    const active = document.activeElement as HTMLElement | null;
    const focusKey = this.el.contains(active) ? active?.dataset.stFocus : undefined;

    const el = this.el;
    // A narrow grid's bar scrolls sideways: emptying it scrolls it back to the start
    const scrollLeft = el.scrollLeft;
    el.replaceChildren();
    el.hidden = false;
    el.setAttribute('aria-label', t('groupBarLabel'));

    if (bar.pivot) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'st-group-bar-switch';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(pivotMode));
      sw.dataset.stFocus = 'pivot';
      sw.textContent = t('groupBarPivot');
      sw.addEventListener('click', () => {
        deps.onSetPivotMode(!deps.isPivotMode());
        this.focus('pivot');
      });
      el.appendChild(sw);
    }

    const used = new Set([...rows, ...pivots].map((c) => c.colId));
    const rowIds = rows.map((c) => c.colId);
    const pivotIds = pivots.map((c) => c.colId);

    this.appendGroupBarZone({
      zone: 'rows',
      label: t('groupBarRows'),
      empty: t('groupBarNoRows'),
      addLabel: t('groupBarAddRows'),
      chips: rows.map((c) => ({ col: c, text: c.headerName })),
      ordered: true,
      candidates: cols.filter((c) => c.enableRowGroup && !used.has(c.colId)),
      onAdd: (c) => deps.onSetRowGroupColumns([...rowIds, c.colId]),
      onRemove: (c) => deps.onSetRowGroupColumns(rowIds.filter((id) => id !== c.colId)),
    });
    if (pivotMode) {
      this.appendGroupBarZone({
        zone: 'columns',
        label: t('groupBarColumns'),
        empty: t('groupBarNoColumns'),
        addLabel: t('groupBarAddColumns'),
        chips: pivots.map((c) => ({ col: c, text: c.headerName })),
        ordered: true,
        candidates: cols.filter((c) => c.enablePivot && !used.has(c.colId)),
        onAdd: (c) => deps.onSetPivotColumns([...pivotIds, c.colId]),
        onRemove: (c) => deps.onSetPivotColumns(pivotIds.filter((id) => id !== c.colId)),
      });
      this.appendGroupBarZone({
        zone: 'values',
        label: t('groupBarValues'),
        empty: t('groupBarNoValues'),
        addLabel: t('groupBarAddValues'),
        chips: values.map((c) => ({ col: c, text: this.valueChipText(c), agg: true })),
        ordered: false,
        candidates: cols.filter((c) => c.enableValue && !c.aggFunc && !used.has(c.colId)),
        onAdd: (c) => deps.onSetColumnAggFunc(c.colId, this.defaultAggFuncOf(c)),
        onRemove: (c) => deps.onSetColumnAggFunc(c.colId, null),
      });
    }

    // Before the focus, which scrolls the focused control into view
    if (scrollLeft) el.scrollLeft = scrollLeft;
    if (focusKey) this.focus(focusKey);
  }

  private static readonly AGG_KEYS = {
    sum: 'pivotAggSum',
    avg: 'pivotAggAvg',
    min: 'pivotAggMin',
    max: 'pivotAggMax',
    count: 'pivotAggCount',
  } as const;

  private aggFuncsOf(col: ResolvedColDef<TData, unknown>): BuiltInAggFunc[] {
    const all = Object.keys(GroupBarView.AGG_KEYS) as BuiltInAggFunc[];
    const allowed = col.allowedAggFuncs?.filter((f) => all.includes(f));
    return allowed && allowed.length > 0 ? allowed : all;
  }

  private defaultAggFuncOf(col: ResolvedColDef<TData, unknown>): BuiltInAggFunc {
    const allowed = this.aggFuncsOf(col);
    const wanted = col.defaultAggFunc ?? 'sum';
    return allowed.includes(wanted) ? wanted : allowed[0]!;
  }

  /** "Sum of Revenue", or the header alone for a custom aggFunc. */
  private valueChipText(col: ResolvedColDef<TData, unknown>): string {
    if (typeof col.aggFunc !== 'string') return col.headerName;
    const agg = this.ctx.t(GroupBarView.AGG_KEYS[col.aggFunc]);
    return this.ctx.t('pivotValueHeader', { agg, column: col.headerName });
  }

  private appendGroupBarZone(zone: {
    zone: 'rows' | 'columns' | 'values';
    label: string;
    empty: string;
    addLabel: string;
    chips: { col: ResolvedColDef<TData, unknown>; text: string; agg?: boolean }[];
    /** Outermost first: the chips are joined by a › */
    ordered: boolean;
    candidates: ResolvedColDef<TData, unknown>[];
    onAdd: (col: ResolvedColDef<TData, unknown>) => void;
    onRemove: (col: ResolvedColDef<TData, unknown>) => void;
  }): void {
    const t = this.ctx.t;
    const { popoverHost } = this.deps;
    const wrap = document.createElement('div');
    wrap.className = 'st-group-bar-zone';
    wrap.dataset.zone = zone.zone;
    wrap.setAttribute('role', 'group');
    const label = document.createElement('span');
    label.className = 'st-group-bar-label';
    label.id = `${this.ctx.anchorName.slice(2)}-gb-${zone.zone}`;
    label.textContent = zone.label;
    wrap.setAttribute('aria-labelledby', label.id);
    wrap.appendChild(label);

    if (zone.chips.length === 0) {
      const none = document.createElement('span');
      none.className = 'st-group-bar-empty';
      none.textContent = zone.empty;
      wrap.appendChild(none);
    }
    zone.chips.forEach(({ col, text, agg }, i) => {
      if (zone.ordered && i > 0) {
        const sep = document.createElement('span');
        sep.className = 'st-group-bar-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '›';
        wrap.appendChild(sep);
      }
      const chip = document.createElement('span');
      chip.className = 'st-group-chip';
      chip.dataset.stColId = col.colId;
      if (agg) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-group-chip-label st-group-chip-agg';
        btn.textContent = text;
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-label', t('groupBarChangeAgg', { value: text }));
        btn.dataset.stFocus = `agg:${col.colId}`;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openAggFuncPopover(btn, col);
        });
        chip.appendChild(btn);
      } else {
        const span = document.createElement('span');
        span.className = 'st-group-chip-label';
        span.textContent = text;
        chip.appendChild(span);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'st-group-chip-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', t('groupBarRemove', { column: text }));
      remove.dataset.stFocus = `remove:${zone.zone}:${col.colId}`;
      remove.addEventListener('click', () => {
        zone.onRemove(col);
        this.focus(`add:${zone.zone}`);
      });
      chip.appendChild(remove);
      wrap.appendChild(chip);
    });

    if (zone.candidates.length > 0) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'st-group-bar-add';
      add.textContent = '+';
      add.title = zone.addLabel;
      add.setAttribute('aria-label', zone.addLabel);
      add.setAttribute('aria-haspopup', 'true');
      add.dataset.stFocus = `add:${zone.zone}`;
      add.addEventListener('click', (e) => {
        e.stopPropagation();
        const list = document.createElement('div');
        list.className = 'st-menu-list';
        const title = document.createElement('div');
        title.className = 'st-popover-title';
        title.textContent = zone.addLabel;
        list.appendChild(title);
        for (const col of zone.candidates) {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'st-menu-item';
          item.textContent = col.headerName;
          item.addEventListener('click', () => {
            popoverHost.close();
            zone.onAdd(col);
            this.focus(`add:${zone.zone}`);
          });
          list.appendChild(item);
        }
        popoverHost.open(add, list);
        list.querySelector<HTMLElement>('.st-menu-item')?.focus();
      });
      wrap.appendChild(add);
    }
    this.el.appendChild(wrap);
  }

  private openAggFuncPopover(trigger: HTMLElement, col: ResolvedColDef<TData, unknown>): void {
    const { popoverHost } = this.deps;
    const list = document.createElement('div');
    list.className = 'st-menu-list';
    // A menu holds only items: the visual title stays out of the accessibility tree
    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.setAttribute('aria-hidden', 'true');
    title.textContent = col.headerName;
    list.appendChild(title);
    for (const fn of this.aggFuncsOf(col)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'st-menu-item';
      item.textContent = this.ctx.t(GroupBarView.AGG_KEYS[fn]);
      // One choice of several: arrow keys move between them (wireMenuKeys)
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(col.aggFunc === fn));
      item.tabIndex = -1;
      item.addEventListener('click', () => {
        popoverHost.close();
        this.deps.onSetColumnAggFunc(col.colId, fn);
        this.focus(`agg:${col.colId}`);
      });
      list.appendChild(item);
    }
    wireMenuKeys(list, () => popoverHost.close(true));
    popoverHost.open(trigger, list, {
      role: 'menu',
      label: trigger.getAttribute('aria-label') ?? col.headerName,
    });
    // The current choice, else the first (a selector list would match in document order)
    (
      list.querySelector<HTMLElement>('[aria-checked="true"]') ??
      list.querySelector<HTMLElement>('.st-menu-item')
    )?.focus();
  }

  /**
   * After a change rebuilt the bar: focus the control with this key, else the zone's + (or
   * the first control), so a keyboard user carries on in the bar.
   */
  focus(key: string): void {
    this.render();
    const el = this.el;
    if (el.hidden) return;
    const zone = key.split(':')[1];
    const target =
      el.querySelector<HTMLElement>(`[data-st-focus="${escapeAttr(key)}"]`) ??
      el.querySelector<HTMLElement>(`[data-st-focus="add:${escapeAttr(zone ?? '')}"]`) ??
      el.querySelector<HTMLElement>(`[data-st-focus="pivot"]`) ??
      el.querySelector<HTMLElement>('button');
    target?.focus();
  }
}
