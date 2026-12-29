import type {
  ColumnFilterModel,
  DateFilterCondition,
  DateFilterModel,
  NumberFilterCondition,
  NumberFilterModel,
  ResolvedColDef,
  TextFilterCondition,
  TextFilterModel,
} from '../api/types.js';
import { resolveColumnFilterType } from '../pipeline/filter-engine.js';
import { DateField } from './date-field.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { SET_FILTER_LIST_CAP, SET_FILTER_SEARCH_DEBOUNCE_MS } from './dom-utils.js';
import { conditionInputValues, readFilterCondition } from './filter-conditions.js';
import type { HeaderControlRole } from './header-controls.js';
import type { PopoverHost } from './popover-host.js';
import type { RendererContext } from './renderer-context.js';

/** What the filter popover needs from the grid. */
export interface FilterPopoverDeps<TData> extends Pick<RendererCallbacks<TData>, 'getFilterModel'> {
  /** The values a column's set filter offers (see columnFilterValues). */
  getDistinctValues: (colId: string) => readonly string[];
  /** The grid's `locale`, for the date fields. */
  getLocale(): string | undefined;
  /** Sets or clears a column's filter (`null`); its events have the `'ui'` source. */
  onColumnFilterChange: (colId: string, model: ColumnFilterModel | null) => void;
  /** The shared popover: the filter opens in it. */
  popoverHost: Pick<PopoverHost, 'open' | 'close' | 'focusInside'>;
  /**
   * Focuses the current `role` control of the header cell of `colId` ('cell': the cell
   * itself); false when the column has no header cell.
   */
  restoreHeaderFocus(colId: string, role: HeaderControlRole): boolean;
  /** The floating filter control of a column, if the floating row has one. */
  floatingControlFor(colId: string): HTMLInputElement | HTMLSelectElement | undefined;
}

/**
 * The filter of a column (its header funnel, the column menu's Filter… item, the floating set
 * filter's More… option): two conditions joined by AND / OR for text, number and date
 * filters, a searchable checkbox list for set filters. It opens in the shared popover.
 */
export class FilterPopover<TData> {
  private readonly t: RendererContext<TData>['t'];
  private readonly setValueLabel: RendererContext<TData>['setValueLabel'];

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 't' | 'setValueLabel' | 'signal'>,
    private readonly deps: FilterPopoverDeps<TData>,
  ) {
    this.t = ctx.t;
    this.setValueLabel = ctx.setValueLabel;
  }

  /**
   * One condition of a text, number or date filter: an operator and its value(s). `read`
   * gives the condition, or `null` while it is incomplete.
   */
  private createFilterConditionRow(
    filterType: 'text' | 'number' | 'date',
    col: ResolvedColDef<TData, unknown>,
    initial: TextFilterCondition | NumberFilterCondition | DateFilterCondition | undefined,
    isSecond: boolean,
  ): {
    el: HTMLElement;
    read: () => TextFilterCondition | NumberFilterCondition | DateFilterCondition | null;
  } {
    const el = document.createElement('div');
    el.className = 'st-filter-condition';
    el.setAttribute('role', 'group');
    el.setAttribute(
      'aria-label',
      isSecond
        ? this.t('filterSecondCondition')
        : this.t('filterTitle', { column: col.headerName }),
    );
    const operators: Array<[string, string]> =
      filterType === 'text'
        ? [
            ['contains', this.t('filterContains')],
            ['notContains', this.t('filterNotContains')],
            ['equals', this.t('filterEquals')],
            ['notEqual', this.t('filterTextNotEqual')],
            ['startsWith', this.t('filterStartsWith')],
            ['endsWith', this.t('filterEndsWith')],
            ['blank', this.t('filterBlank')],
            ['notBlank', this.t('filterNotBlank')],
          ]
        : filterType === 'number'
          ? [
              ['equals', this.t('filterEquals')],
              ['notEqual', this.t('filterNotEqual')],
              ['lessThan', this.t('filterLessThan')],
              ['lessThanOrEqual', this.t('filterLessThanOrEqual')],
              ['greaterThan', this.t('filterGreaterThan')],
              ['greaterThanOrEqual', this.t('filterGreaterThanOrEqual')],
              ['inRange', this.t('filterInRange')],
              ['blank', this.t('filterBlank')],
              ['notBlank', this.t('filterNotBlank')],
            ]
          : [
              ['equals', this.t('filterEquals')],
              ['before', this.t('filterBefore')],
              ['after', this.t('filterAfter')],
              ['inRange', this.t('filterInRange')],
              ['blank', this.t('filterBlank')],
              ['notBlank', this.t('filterNotBlank')],
            ];
    const select = document.createElement('select');
    select.className = 'st-popover-select';
    for (const [op, lbl] of operators) {
      const opt = document.createElement('option');
      opt.value = op;
      opt.textContent = lbl;
      select.appendChild(opt);
    }
    select.value = initial?.operator ?? operators[0]![0];

    /** An input of the condition: the date field, or the plain input as one. */
    const makeInput = (
      placeholder: string,
      value: string,
      end = false,
    ): Pick<DateField, 'el' | 'value' | 'hidden'> => {
      if (filterType === 'date') {
        const field = new DateField({
          locale: this.deps.getLocale(),
          inputClass: 'st-popover-input',
          label: end ? `${col.headerName}: ${this.t('filterPanelTo')}` : col.headerName,
          time: Boolean(col.filterTime),
          t: this.t,
          signal: this.ctx.signal,
        });
        field.value = value;
        return field;
      }
      const input = document.createElement('input');
      input.className = 'st-popover-input';
      input.type = filterType;
      if (filterType === 'number') input.step = 'any';
      if (placeholder) input.placeholder = placeholder;
      if (value) input.value = value;
      return {
        el: input,
        get value() {
          return input.value;
        },
        set hidden(hidden: boolean) {
          input.hidden = hidden;
        },
      };
    };
    const [value1, value2] = conditionInputValues(filterType, initial);
    const input1 = makeInput(
      filterType === 'text'
        ? this.t('filterValuePlaceholder')
        : filterType === 'number'
          ? this.t('filterFromPlaceholder')
          : '',
      value1,
    );
    const input2 =
      filterType === 'text'
        ? null
        : makeInput(filterType === 'number' ? this.t('filterToPlaceholder') : '', value2, true);

    const sync = () => {
      const blank = select.value === 'blank' || select.value === 'notBlank';
      input1.hidden = blank;
      if (input2) input2.hidden = select.value !== 'inRange';
    };
    select.addEventListener('change', sync);
    sync();
    el.append(select, input1.el, ...(input2 ? [input2.el] : []));

    const read = () =>
      readFilterCondition(filterType, select.value, input1.value, input2?.value ?? '');
    return { el, read };
  }

  /**
   * Opens the filter of `col` from `trigger`. `returnTo` is the header control focus goes back
   * to after Apply or Clear (default: the filter button).
   */
  open(
    col: ResolvedColDef<TData, unknown>,
    trigger: HTMLElement,
    returnTo?: HeaderControlRole,
  ): void {
    const filterType = resolveColumnFilterType(col);
    if (!filterType) return;

    const current = this.deps.getFilterModel()[col.colId];
    const form = document.createElement('form');
    form.className = 'st-popover-stack';

    const title = document.createElement('div');
    title.className = 'st-popover-title';
    title.textContent = this.t('filterTitle', { column: col.headerName });
    form.appendChild(title);

    let buildModel: () => ColumnFilterModel | null = () => null;

    if (filterType !== 'set') {
      // Two condition rows of the same kind, joined by AND / OR; the second shows once the
      // first is complete (or when the filter already has one)
      const prior =
        current && current.filterType === filterType
          ? (current as TextFilterModel | NumberFilterModel | DateFilterModel)
          : undefined;
      const first = this.createFilterConditionRow(filterType, col, prior, false);
      const second = this.createFilterConditionRow(filterType, col, prior?.condition2, true);

      const joinGroup = document.createElement('div');
      joinGroup.className = 'st-filter-join';
      joinGroup.setAttribute('role', 'radiogroup');
      joinGroup.setAttribute('aria-label', this.t('filterJoinLabel'));
      const joinName = `st-filter-join-${col.colId}-${Math.random().toString(36).slice(2, 8)}`;
      const joinRadios = (['and', 'or'] as const).map((join) => {
        const label = document.createElement('label');
        label.className = 'st-filter-join-option';
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = joinName;
        radio.value = join;
        radio.checked = (prior?.join === 'or' ? 'or' : 'and') === join;
        const text = document.createElement('span');
        text.textContent = this.t(join === 'or' ? 'filterOr' : 'filterAnd');
        label.append(radio, text);
        joinGroup.appendChild(label);
        return radio;
      });

      const syncSecond = () => {
        const show = first.read() !== null || second.read() !== null;
        joinGroup.hidden = !show;
        second.el.hidden = !show;
      };
      first.el.addEventListener('input', syncSecond);
      first.el.addEventListener('change', syncSecond);
      syncSecond();

      form.append(first.el, joinGroup, second.el);
      buildModel = () => {
        const a = first.read();
        const b = second.el.hidden ? null : second.read();
        if (!a && !b) return null;
        if (!a || !b) return { ...(a ?? b)!, filterType } as ColumnFilterModel;
        const join = joinRadios[1]!.checked ? 'or' : 'and';
        return { ...a, filterType, join, condition2: b } as ColumnFilterModel;
      };
    } else if (filterType === 'set') {
      const distinct = this.deps.getDistinctValues(col.colId);
      const distinctSet = new Set(distinct);
      // Values that no longer occur in the data cannot be shown or toggled; ignore them
      const selectedSet = new Set<string>(
        current?.filterType === 'set' ? current.values.filter((v) => distinctSet.has(v)) : distinct,
      );
      const allSelected = () => distinct.every((v) => selectedSet.has(v));

      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'st-popover-input';
      searchInput.placeholder = this.t('searchValues');

      // Select all works on the values matching the search (all of them, also those past
      // the list cap); its checked and mixed state is computed over those values too
      const selectAllLabel = document.createElement('label');
      selectAllLabel.className = 'st-set-option';
      const selectAllCb = document.createElement('input');
      selectAllCb.type = 'checkbox';
      const selectAllText = document.createElement('span');
      selectAllText.textContent = this.t('selectAll');
      selectAllLabel.append(selectAllCb, selectAllText);

      const listEl = document.createElement('div');
      listEl.className = 'st-set-list';
      // The list shows SET_FILTER_LIST_CAP values at most; this says how many more match
      const moreNote = document.createElement('div');
      moreNote.className = 'st-popover-note st-set-more';
      moreNote.hidden = true;

      let matching: readonly string[] = distinct;
      let matchingQuery = '';
      const syncSelectAll = () => {
        let selected = 0;
        for (const v of matching) if (selectedSet.has(v)) selected++;
        selectAllCb.disabled = matching.length === 0;
        selectAllCb.checked = matching.length > 0 && selected === matching.length;
        selectAllCb.indeterminate = selected > 0 && selected < matching.length;
      };
      const matchesFor = (query: string) => {
        const q = query.trim().toLowerCase();
        if (q !== matchingQuery) {
          // By the text the value shows (a translated boolean or blank label), not its key
          matching = q
            ? distinct.filter((v) => this.setValueLabel(col, v).toLowerCase().includes(q))
            : distinct;
          matchingQuery = q;
        }
        return matching;
      };

      const renderOptions = (query: string) => {
        listEl.replaceChildren();
        const matches = matchesFor(query);
        const shown = Math.min(matches.length, SET_FILTER_LIST_CAP);
        for (let i = 0; i < shown; i++) {
          const val = matches[i]!;
          const lbl = document.createElement('label');
          lbl.className = 'st-set-option';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = selectedSet.has(val);
          cb.addEventListener('change', () => {
            if (cb.checked) selectedSet.add(val);
            else selectedSet.delete(val);
            syncSelectAll();
          });
          const txt = document.createElement('span');
          txt.textContent = this.setValueLabel(col, val);
          lbl.append(cb, txt);
          listEl.appendChild(lbl);
        }
        const hiddenCount = matches.length - shown;
        moreNote.hidden = hiddenCount === 0;
        moreNote.textContent =
          hiddenCount > 0
            ? this.t('setFilterRefineSearch', { count: hiddenCount.toLocaleString() })
            : '';
        syncSelectAll();
      };

      // Typing rebuilds the list once it pauses, not on every keystroke
      let searchTimer: ReturnType<typeof setTimeout> | null = null;
      const cancelSearch = () => {
        if (searchTimer !== null) clearTimeout(searchTimer);
        searchTimer = null;
      };

      selectAllCb.addEventListener('change', () => {
        // The search as typed, also when its list has not caught up yet
        cancelSearch();
        const matches = matchesFor(searchInput.value);
        for (const v of matches) {
          if (selectAllCb.checked) selectedSet.add(v);
          else selectedSet.delete(v);
        }
        renderOptions(searchInput.value);
      });

      searchInput.addEventListener('input', () => {
        cancelSearch();
        searchTimer = setTimeout(() => {
          searchTimer = null;
          // The popover was closed (Clear, Escape) or the grid destroyed meanwhile
          if (!listEl.isConnected) return;
          renderOptions(searchInput.value);
        }, SET_FILTER_SEARCH_DEBOUNCE_MS);
      });
      form.addEventListener('submit', cancelSearch);
      renderOptions('');

      form.append(searchInput, selectAllLabel, listEl, moreNote);
      buildModel = () => {
        if (allSelected()) return null;
        return { filterType: 'set', values: distinct.filter((v) => selectedSet.has(v)) };
      };
    }

    const actions = document.createElement('div');
    actions.className = 'st-popover-actions';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'st-btn';
    clearBtn.textContent = this.t('clearFilter');
    // Apply and Clear render the header again, which replaces the filter button: focus goes
    // to the new one (after the popover closed), so a keyboard user keeps their place. Opened
    // from the floating set select (its More… option), focus goes back to that select.
    const fromFloating = trigger.classList.contains('st-floating-select');
    const restoreFocus = () => {
      const floating = fromFloating ? this.deps.floatingControlFor(col.colId) : undefined;
      if (floating?.isConnected) floating.focus({ preventScroll: true });
      else this.deps.restoreHeaderFocus(col.colId, returnTo ?? 'filter');
    };
    clearBtn.addEventListener('click', () => {
      this.deps.onColumnFilterChange(col.colId, null);
      this.deps.popoverHost.close();
      restoreFocus();
    });

    const applyBtn = document.createElement('button');
    applyBtn.type = 'submit';
    applyBtn.className = 'st-btn st-btn-primary';
    applyBtn.textContent = this.t('applyFilter');

    actions.append(clearBtn, applyBtn);
    form.appendChild(actions);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.deps.onColumnFilterChange(col.colId, buildModel());
      this.deps.popoverHost.close();
      restoreFocus();
    });

    this.deps.popoverHost.open(
      trigger,
      form,
      { role: 'dialog', label: title.textContent ?? '' },
      returnTo,
    );
    // The first condition's value box (a set filter's search), so typing filters at once;
    // its operator while the value box is hidden (blank, not blank)
    const firstBox = form.querySelector<HTMLElement>('.st-filter-condition') ?? form;
    this.deps.popoverHost.focusInside(
      [...firstBox.querySelectorAll<HTMLInputElement>('input.st-popover-input')].find(
        (input) => !input.closest('[hidden]'),
      ) ?? firstBox.querySelector<HTMLSelectElement>('select'),
    );
  }
}
