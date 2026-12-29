import type { ColumnFilterModel, FilterModel, FilterType, ResolvedColDef } from '../api/types.js';
import { columnAccessibleName } from '../columns/column-controller.js';
import { resolveColumnFilterType, secondFilterCondition } from '../pipeline/filter-engine.js';
import {
  describeFilterModel,
  formatNumberFilterText,
  parseNumberFilterText,
} from '../pipeline/filter-text.js';
import { splitDateTime } from '../values/date-text.js';
import { DateField } from './date-field.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { SET_FILTER_LIST_CAP } from './dom-utils.js';
import { dateInputValue } from './filter-conditions.js';
import type { RendererContext } from './renderer-context.js';

/** Value of the floating set filter's "N selected" placeholder option. */
const FLOATING_MULTI_VALUE = '\u0001st-multi';

/** Value of the floating set filter's "More…" option, which opens the column's filter. */
const FLOATING_MORE_VALUE = '\u0001st-more';

/** Whether a date filter has a time in its first condition. */
function hasFilterTime(model: ColumnFilterModel): boolean {
  if (model.filterType !== 'date') return false;
  return [model.value, model.valueTo].some((v) => Boolean(v && splitDateTime(v).time));
}

/** What the floating filter row needs from the grid. */
export interface FloatingFilterRowDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    | 'getDisplayedColumnsFlat'
    | 'getColumnsByZone'
    | 'getFilterModel'
    | 'translate'
    | 'getAllColumns'
  > {
  /** The values a column's floating set filter offers (see columnFilterValues). */
  getDistinctValues: (colId: string) => readonly string[];
  /** The row (`.st-floating-root`) and its zones; the floating filters module creates them (features/filter-ui.ts). */
  rootEl: HTMLDivElement;
  leftEl: HTMLDivElement;
  centerInnerEl: HTMLDivElement;
  rightEl: HTMLDivElement;
  /** Header group rows above the header row (for the row's aria-rowindex). */
  getHeaderGroupRowCount(): number;
  /** Writes the grid's aria-rowcount again (it counts the floating row while it shows). */
  updateAriaRowCount(): void;
  /** Sets or clears a column's filter (`null`); its events have the `'ui'` source. */
  onColumnFilterChange: (colId: string, model: ColumnFilterModel | null) => void;
  /** The grid's `locale`, for numbers in the floating number filter and filter summaries. */
  getLocale(): string | undefined;
  /** Opens the filter of `col` from `trigger` (the floating set filter's More… option). */
  openFilterPopover(col: ResolvedColDef<TData, unknown>, trigger: HTMLElement): void;
  /**
   * Whether the grid has the column filter that openFilterPopover opens (the filter popover
   * module). Without it the floating set filter offers no More… option. Absent: it has.
   */
  hasFilterPopover?(): boolean;
}

/**
 * The floating filter row under the header: a text, number or date input or a set filter
 * select per column with `floatingFilter`, and a summary of the active filter for the other
 * filterable columns.
 */
export class FloatingFilterRow<TData> {
  private readonly t: RendererContext<TData>['t'];
  private readonly setValueLabel: RendererContext<TData>['setValueLabel'];
  private readonly rootEl: HTMLDivElement;
  private readonly leftEl: HTMLDivElement;
  private readonly centerInnerEl: HTMLDivElement;
  private readonly rightEl: HTMLDivElement;
  /** 1 while the row shows, else 0 (a hidden row is out of the accessibility tree). */
  private shownRowCount = 0;
  private debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private layoutSignature = '';
  /** Floating row cells of filterable columns without a floating control. */
  private summaryCells = new Map<string, HTMLElement>();
  private controls = new Map<string, HTMLInputElement | HTMLSelectElement>();
  /** The date fields whose inputs are in `controls`. */
  private dateFields = new Map<string, DateField>();

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 't' | 'setValueLabel' | 'signal'>,
    private readonly deps: FloatingFilterRowDeps<TData>,
  ) {
    this.t = ctx.t;
    this.setValueLabel = ctx.setValueLabel;
    this.rootEl = deps.rootEl;
    this.leftEl = deps.leftEl;
    this.centerInnerEl = deps.centerInnerEl;
    this.rightEl = deps.rightEl;
  }

  /** Rows the floating filter row adds to aria-rowcount: 1 while it shows, else 0. */
  get rowCount(): number {
    return this.shownRowCount;
  }

  /** The floating control of a column (input or set filter select), if the row has one. */
  controlFor(colId: string): HTMLInputElement | HTMLSelectElement | undefined {
    return this.controls.get(colId);
  }

  /** Shows or hides the row and builds its cells again when the columns changed. */
  render(): void {
    const flatCols = this.deps.getDisplayedColumnsFlat();
    const hasFloating = flatCols.some((c) => c.floatingFilter && resolveColumnFilterType(c));
    this.rootEl.hidden = !hasFloating;
    // A hidden row is out of the accessibility tree: count it only while it shows
    const rowCount = hasFloating ? 1 : 0;
    if (rowCount !== this.shownRowCount) {
      this.shownRowCount = rowCount;
      this.deps.updateAriaRowCount();
    }
    this.rootEl.setAttribute('aria-rowindex', String(this.deps.getHeaderGroupRowCount() + 2));
    if (!hasFloating) {
      this.layoutSignature = '';
      this.controls.clear();
      return;
    }

    const zones = this.deps.getColumnsByZone();
    const filterModel = this.deps.getFilterModel();

    const zoneSig = (cols: ResolvedColDef<TData, unknown>[]) =>
      cols
        .map((c) => {
          const ft = c.floatingFilter ? resolveColumnFilterType(c) : null;
          return `${c.colId}:${ft ?? ''}`;
        })
        .join('|');
    // Date fields are built for one locale
    const signature = `${this.deps.getLocale() ?? ''}||${zoneSig(zones.left)}||${zoneSig(zones.center)}||${zoneSig(zones.right)}`;

    // Reuse existing floating filter inputs when columns haven't changed so typing/filtering never loses focus
    if (signature === this.layoutSignature) {
      const syncZone = (cols: ResolvedColDef<TData, unknown>[], container: HTMLElement) => {
        Array.from(container.children).forEach((child, idx) => {
          const col = cols[idx];
          if (col && child instanceof HTMLElement) {
            child.style.width = `${col.width}px`;
          }
        });
      };
      syncZone(zones.left, this.leftEl);
      syncZone(zones.center, this.centerInnerEl);
      syncZone(zones.right, this.rightEl);
      this.centerInnerEl.style.width = `${zones.center.reduce((sum, c) => sum + c.width, 0)}px`;

      this.syncFloatingFilterValues(filterModel);
      return;
    }

    this.layoutSignature = signature;
    this.controls.clear();
    this.dateFields.clear();
    this.leftEl.replaceChildren();
    this.centerInnerEl.replaceChildren();
    this.rightEl.replaceChildren();

    this.summaryCells.clear();
    const buildZone = (
      cols: ResolvedColDef<TData, unknown>[],
      container: HTMLElement,
      zoneStartIndex: number,
    ) => {
      cols.forEach((col, i) => {
        const cell = document.createElement('div');
        cell.className = 'st-floating-cell';
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-colindex', String(zoneStartIndex + i + 1));
        cell.style.width = `${col.width}px`;

        const filterType = col.floatingFilter ? resolveColumnFilterType(col) : null;
        if (filterType === 'set') {
          const select = document.createElement('select');
          select.className = 'st-floating-select';
          select.setAttribute(
            'aria-label',
            this.t('filterColumn', { column: columnAccessibleName(col) }),
          );
          select.addEventListener('change', () => {
            if (select.value === FLOATING_MULTI_VALUE) return;
            if (select.value === FLOATING_MORE_VALUE) {
              // Not a filter: back to what the filter is, and the column's filter (with its
              // search) for the values past the list cap
              this.fillFloatingSelect(select, col.colId, this.deps.getFilterModel()[col.colId]);
              this.deps.openFilterPopover(col, select);
              return;
            }
            this.deps.onColumnFilterChange(
              col.colId,
              select.value ? { filterType: 'set', values: [select.value] } : null,
            );
          });
          this.controls.set(col.colId, select);
          cell.appendChild(select);
        } else if (filterType) {
          const label = this.t('filterColumn', { column: columnAccessibleName(col) });
          const field =
            filterType === 'date'
              ? new DateField({
                  locale: this.deps.getLocale(),
                  inputClass: 'st-floating-input',
                  label,
                  t: this.t,
                  signal: this.ctx.signal,
                })
              : null;
          if (field) this.dateFields.set(col.colId, field);
          const input = field?.input ?? document.createElement('input');
          input.className = 'st-floating-input';
          input.dataset.stFilterType = filterType;
          // Number filters take text so comparisons like "<20" or "10-20" can be typed
          if (!field) input.type = 'text';
          if (filterType === 'number') {
            input.inputMode = 'decimal';
            input.title = this.t('floatingNumberFilterHint');
          }
          // A date field in the grid's locale shows how to type a date
          if (!input.placeholder) {
            input.placeholder = this.t('floatingFilterPlaceholder', { column: col.headerName });
          }
          input.setAttribute('aria-label', label);
          input.addEventListener('input', () => {
            const existingTimer = this.debounceTimers.get(col.colId);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(() => this.applyFloatingInput(col, filterType, input), 150);
            this.debounceTimers.set(col.colId, timer);
          });
          this.controls.set(col.colId, input);
          cell.appendChild(field?.el ?? input);
        } else if (resolveColumnFilterType(col)) {
          // No floating control: show the active filter (set in the column menu) instead
          this.summaryCells.set(col.colId, cell);
        }
        container.appendChild(cell);
      });
    };

    buildZone(zones.left, this.leftEl, 0);
    buildZone(zones.center, this.centerInnerEl, zones.left.length);
    buildZone(zones.right, this.rightEl, zones.left.length + zones.center.length);

    const centerWidth = zones.center.reduce((sum, c) => sum + c.width, 0);
    this.centerInnerEl.style.width = `${centerWidth}px`;
    this.syncFloatingFilterValues(filterModel);
  }

  /** Commits the text of a floating text, number or date filter input. */
  private applyFloatingInput(
    col: ResolvedColDef<TData, unknown>,
    filterType: Exclude<FilterType, 'set'>,
    input: HTMLInputElement,
  ): void {
    const field = this.dateFields.get(col.colId);
    // Half a date leaves the current filter alone
    if (field?.incomplete) return;
    const raw = (field ? field.value : input.value).trim();
    if (!raw) {
      this.deps.onColumnFilterChange(col.colId, null);
      return;
    }
    if (filterType === 'number') {
      const model = parseNumberFilterText(raw, this.deps.getLocale());
      // Incomplete text (e.g. just "<") leaves the current filter alone
      if (model !== undefined) this.deps.onColumnFilterChange(col.colId, model);
      return;
    }
    // Keep an operator chosen in the filter popover (e.g. "starts with"); only blank and
    // notBlank, which take no value, fall back to the default
    const existing = this.deps.getFilterModel()[col.colId];
    const reuse =
      existing &&
      existing.filterType === filterType &&
      'operator' in existing &&
      existing.operator !== 'blank' &&
      existing.operator !== 'notBlank'
        ? (({ condition2: _c, join: _j, ...first }) => first)(existing)
        : null;
    if (filterType === 'date') {
      this.deps.onColumnFilterChange(
        col.colId,
        reuse?.filterType === 'date'
          ? { ...reuse, value: raw }
          : { filterType: 'date', operator: 'equals', value: raw },
      );
    } else {
      this.deps.onColumnFilterChange(
        col.colId,
        reuse?.filterType === 'text'
          ? { ...reuse, value: raw }
          : { filterType: 'text', operator: 'contains', value: raw },
      );
    }
  }

  /**
   * Shows the filter model in the floating row: control values (except the focused one),
   * set filter options, and summaries for columns without a floating control.
   */
  private syncFloatingFilterValues(filterModel: FilterModel): void {
    for (const [colId, control] of this.controls.entries()) {
      const current = filterModel[colId];
      if (control instanceof HTMLSelectElement) {
        this.fillFloatingSelect(control, colId, current);
        continue;
      }
      if (document.activeElement === control) continue;
      // Two conditions, or a date with a time, don't fit one input: show them read-only (the
      // column menu edits them)
      const field = this.dateFields.get(colId);
      const combined = current
        ? secondFilterCondition(current) !== null || hasFilterTime(current)
        : false;
      if (control.readOnly !== combined) {
        control.readOnly = combined;
        control.classList.toggle('st-floating-input-combined', combined);
        if (field) {
          field.readOnly = combined;
          if (!this.deps.getLocale()) control.type = combined ? 'text' : 'date';
        }
        // Back to one condition: the input's own hint again
        if (!combined) {
          control.title =
            control.dataset.stFilterType === 'number' ? this.t('floatingNumberFilterHint') : '';
        }
      }
      if (combined && current) {
        control.value = describeFilterModel(
          current,
          this.deps.translate,
          this.deps.getLocale(),
          this.deps.getAllColumns().find((c) => c.colId === colId),
        );
        control.title = control.value;
        continue;
      }
      if (current?.filterType === 'number') {
        control.value = formatNumberFilterText(current, this.deps.getLocale());
      } else if (field) {
        const value = current?.filterType === 'date' ? dateInputValue(current.value) : '';
        if (field.value !== value || field.incomplete) field.value = value;
      } else {
        control.value =
          current && 'value' in current && current.value != null ? String(current.value) : '';
      }
    }

    for (const [colId, cell] of this.summaryCells.entries()) {
      const model = filterModel[colId];
      const text = model
        ? describeFilterModel(
            model,
            this.deps.translate,
            this.deps.getLocale(),
            this.deps.getAllColumns().find((c) => c.colId === colId),
          )
        : '';
      const existing = cell.querySelector<HTMLElement>(':scope > .st-floating-summary');
      if (!model) {
        existing?.remove();
        continue;
      }
      if (existing?.dataset.stSummary === text) continue;
      existing?.remove();
      const col = this.deps.getAllColumns().find((c) => c.colId === colId);
      const header = col?.headerName ?? colId;
      const chip = document.createElement('span');
      chip.className = 'st-floating-summary';
      chip.dataset.stSummary = text;
      const label = document.createElement('span');
      label.className = 'st-floating-summary-text';
      label.textContent = text;
      label.title = `${header}: ${text}`;
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'st-floating-summary-clear';
      clear.setAttribute('aria-label', this.t('clearColumnFilter', { column: header }));
      clear.textContent = '×';
      clear.addEventListener('click', () => this.deps.onColumnFilterChange(colId, null));
      chip.append(label, clear);
      cell.appendChild(chip);
    }
  }

  /**
   * Options of a floating set filter: All, the first SET_FILTER_LIST_CAP values (and the
   * chosen value when it is past them), "More…" to open the column's filter for the rest,
   * and "N selected" for multi-value filters. Runs on every data update, so the options are
   * rebuilt only when what they show changes.
   */
  private fillFloatingSelect(
    select: HTMLSelectElement,
    colId: string,
    current: ColumnFilterModel | undefined,
  ): void {
    const distinct = this.deps.getDistinctValues(colId);
    const setValues = current?.filterType === 'set' ? current.values : null;
    const multi =
      setValues && setValues.length !== 1
        ? this.t('selectedCount', { count: setValues.length })
        : null;
    const single = setValues?.length === 1 ? setValues[0]! : null;
    const capped =
      distinct.length > SET_FILTER_LIST_CAP ? distinct.slice(0, SET_FILTER_LIST_CAP) : distinct;
    const more = capped.length < distinct.length;
    const values = single !== null && !capped.includes(single) ? [single, ...capped] : capped;
    const col = this.deps.getAllColumns().find((c) => c.colId === colId);
    const labels = values.map((v) => this.setValueLabel(col, v));
    // What the options show, so at most a few hundred keys: never every distinct value. The
    // labels too, which a language switch changes while the keys stay.
    const signature = `${multi ?? ''}\u0001${more ? 'more' : ''}\u0001${values.join('\u0001')}\u0002${labels.join('\u0001')}`;
    if (select.dataset.stOptions !== signature) {
      select.dataset.stOptions = signature;
      select.replaceChildren();
      const add = (value: string, text: string, hidden = false) => {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = text;
        opt.hidden = hidden;
        select.appendChild(opt);
      };
      add('', this.t('floatingSetAll'));
      // Several values chosen in the column menu: shown, but not offered as a choice
      if (multi) add(FLOATING_MULTI_VALUE, multi, true);
      for (let i = 0; i < values.length; i++) add(values[i]!, labels[i]!);
      if (more && (this.deps.hasFilterPopover?.() ?? true)) {
        add(FLOATING_MORE_VALUE, this.t('setFilterMoreValues'));
      }
    }
    select.value = multi ? FLOATING_MULTI_VALUE : (single ?? '');
    select.classList.toggle('st-floating-active', Boolean(setValues));
  }

  /** Stops the pending input debounces (destroy). */
  destroy(): void {
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
  }
}
