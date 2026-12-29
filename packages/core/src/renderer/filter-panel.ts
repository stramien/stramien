import type {
  ColumnFilterModel,
  DateFilterModel,
  FilterModel,
  NumberFilterModel,
  ResolvedColDef,
  SetFilterModel,
  TextFilterModel,
} from '../api/types.js';
import type { FacetKind } from '../core/column-facets.js';
import type { LocaleTextKey, LocaleTextParams } from '../i18n/locale-text.js';
import { BLANK_SET_KEY, setKeyLabel } from '../pipeline/filter-engine.js';
import { DateField } from './date-field.js';
import {
  dateInputValue,
  dateRangeCondition,
  numberRangeCondition,
  parseNumberInput,
} from './filter-conditions.js';
import { COLLAPSE_ICON, svgIcon } from './svg-icon.js';

/** What the filter panel needs from the grid. */
export interface FilterPanelDeps<TData> {
  /** The columns with a section, in order (hidden columns included). */
  getColumns: () => Array<{ col: ResolvedColDef<TData, unknown>; kind: FacetKind }>;
  getFilterModel: () => FilterModel;
  setColumnFilter: (colId: string, model: ColumnFilterModel | null) => void;
  clearAll: () => void;
  /**
   * Values of the checkbox columns with how many rows have them, counting the rows that pass
   * every other filter (and the search). `null` counts: values only (server-side rows).
   */
  getFacetValues: (
    colIds: string[],
  ) => Record<string, Array<{ key: string; count: number | null }>>;
  /** The rows that pass the filters and the search, for the drawer's "Show N rows". */
  getRowCount: () => number;
  t: (key: LocaleTextKey, params?: LocaleTextParams) => string;
  /** The grid's `locale`, for the date fields. */
  getLocale: () => string | undefined;
  /** The grid's lifetime. */
  signal: AbortSignal;
  /**
   * The panel closed itself: the sidebar's collapse button, or in the drawer Escape, Close and
   * "Show N rows".
   */
  onClose: () => void;
}

export type { FacetKind };

/** Values shown before "Show N more". */
const VISIBLE_VALUES = 8;

/** What Tab can reach inside the panel. */
const FOCUSABLE = 'button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * `filterPanel`: filters as a sidebar, one section per column: checkboxes with counts
 * (faceted search), min–max for numbers, from–to for dates, a text field for text. It reads
 * and writes the grid's ordinary filter model, so the column menus, floating filters and
 * `getState` stay in step. Sections update in place, so typing and checking keep focus.
 */
export class FilterPanel<TData> {
  readonly el: HTMLElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly footerEl: HTMLDivElement;
  private readonly showRowsBtn: HTMLButtonElement;
  private readonly footerClearBtn: HTMLButtonElement;
  private drawer = false;
  private sectionSig = '';
  private readonly sections = new Map<string, HTMLElement>();
  /** The from and to fields of the date sections. */
  private readonly dateFields = new Map<string, { min: DateField; max: DateField }>();
  private readonly expanded = new Set<string>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly deps: FilterPanelDeps<TData>) {
    // A div, not an aside: the drawer is a dialog, which an aside can't be
    this.el = document.createElement('div');
    this.el.className = 'st-filter-panel';
    this.el.setAttribute('role', 'complementary');
    const head = document.createElement('div');
    head.className = 'st-filter-panel-head';
    this.titleEl = document.createElement('h2');
    this.titleEl.className = 'st-filter-panel-title';
    this.clearBtn = document.createElement('button');
    this.clearBtn.type = 'button';
    this.clearBtn.className = 'st-filter-panel-clear';
    this.clearBtn.addEventListener('click', () => deps.clearAll());
    this.closeBtn = document.createElement('button');
    this.closeBtn.type = 'button';
    this.closeBtn.className = 'st-filter-panel-close';
    this.closeBtn.addEventListener('click', () => deps.onClose());
    head.append(this.titleEl, this.clearBtn, this.closeBtn);
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'st-filter-panel-body';
    // Drawer only: see what the filters did and close, or start over
    this.footerEl = document.createElement('div');
    this.footerEl.className = 'st-filter-panel-footer';
    this.footerEl.hidden = true;
    this.footerClearBtn = document.createElement('button');
    this.footerClearBtn.type = 'button';
    this.footerClearBtn.className = 'st-btn st-filter-panel-footer-clear';
    this.footerClearBtn.addEventListener('click', () => {
      deps.clearAll();
      // The button hides once nothing is filtered: keep focus in the drawer
      this.showRowsBtn.focus();
    });
    this.showRowsBtn = document.createElement('button');
    this.showRowsBtn.type = 'button';
    this.showRowsBtn.className = 'st-btn st-filter-panel-show';
    this.showRowsBtn.addEventListener('click', () => deps.onClose());
    this.footerEl.append(this.footerClearBtn, this.showRowsBtn);
    this.setDrawer(false);
    this.relabel();
    this.el.append(head, this.bodyEl, this.footerEl);
    this.el.addEventListener('keydown', (e) => {
      if (!this.drawer) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        deps.onClose();
      } else if (e.key === 'Tab') {
        this.trapTab(e);
      }
    });
  }

  /**
   * Sidebar or drawer. The drawer is a modal dialog (the grid makes the rest inert and adds
   * the scrim) with a footer; the sidebar is a complementary landmark.
   */
  setDrawer(drawer: boolean): void {
    this.drawer = drawer;
    this.el.classList.toggle('st-filter-panel-drawer', drawer);
    this.el.setAttribute('role', drawer ? 'dialog' : 'complementary');
    if (drawer) {
      this.el.setAttribute('aria-modal', 'true');
      // A tap on a blank part of the drawer keeps focus in it (and Escape working)
      this.el.tabIndex = -1;
    } else {
      this.el.removeAttribute('aria-modal');
      this.el.removeAttribute('tabindex');
    }
    this.footerEl.hidden = !drawer;
    // The sidebar folds away to its side, the drawer closes
    this.closeBtn.replaceChildren(drawer ? '×' : svgIcon(COLLAPSE_ICON));
    this.labelCloseButton();
  }

  private labelCloseButton(): void {
    const label = this.deps.t(this.drawer ? 'filterPanelClose' : 'filterPanelCollapse');
    this.closeBtn.setAttribute('aria-label', label);
    this.closeBtn.title = label;
  }

  /** Focuses the first control that shows (the drawer opening). */
  focusFirst(): void {
    this.focusables()[0]?.focus();
  }

  /**
   * Sets the panel's own labels again and rebuilds its sections on the next `render`, e.g.
   * after the `localeText` changed.
   */
  relabel(): void {
    this.el.setAttribute('aria-label', this.deps.t('filterPanelTitle'));
    this.titleEl.textContent = this.deps.t('filterPanelTitle');
    this.clearBtn.textContent = this.deps.t('filterPanelClear');
    this.labelCloseButton();
    this.footerClearBtn.textContent = this.deps.t('filterPanelClear');
    this.sectionSig = '';
  }

  /** Brings every section in line with the filter model and the current counts. */
  render(): void {
    const columns = this.deps.getColumns();
    // Everything a section shows from the column, so a renamed column gets a new legend
    const sig = JSON.stringify([
      this.deps.getLocale() ?? null,
      columns.map(({ col, kind }) => [col.colId, kind, col.headerName, Boolean(col.filterTime)]),
    ]);
    if (sig !== this.sectionSig) {
      this.sectionSig = sig;
      this.sections.clear();
      this.dateFields.clear();
      this.bodyEl.replaceChildren();
      for (const { col, kind } of columns) {
        const section = this.createSection(col, kind);
        this.sections.set(col.colId, section);
        this.bodyEl.appendChild(section);
      }
    }
    const model = this.deps.getFilterModel();
    const filtered = Object.keys(model).length > 0;
    // The drawer has its "Clear All" in the footer
    this.clearBtn.hidden = !filtered || this.drawer;
    this.footerClearBtn.hidden = !filtered;
    if (this.drawer) {
      this.showRowsBtn.textContent = this.deps.t('filterPanelShowRows', {
        count: this.deps.getRowCount().toLocaleString(),
      });
    }
    const setCols = columns.filter((c) => c.kind === 'set').map((c) => c.col.colId);
    const facets = setCols.length > 0 ? this.deps.getFacetValues(setCols) : {};
    for (const { col, kind } of columns) {
      const section = this.sections.get(col.colId);
      if (!section) continue;
      const m = model[col.colId];
      if (kind === 'set') this.updateSetSection(section, col, m, facets[col.colId] ?? []);
      else this.updateRangeOrText(section, kind, m);
    }
  }

  destroy(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.el.remove();
  }

  /** The panel's controls that show and take focus, in order. */
  private focusables(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => !el.closest('[hidden]') && !(el as HTMLButtonElement).disabled,
    );
  }

  /** Drawer: Tab and Shift+Tab wrap around inside the panel. */
  private trapTab(e: KeyboardEvent): void {
    const items = this.focusables();
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && this.el.contains(active);
    const wrap = e.shiftKey
      ? !inside || active === first || active === this.el
      : !inside || active === last;
    if (wrap) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }

  private createSection(col: ResolvedColDef<TData, unknown>, kind: FacetKind): HTMLElement {
    const section = document.createElement('fieldset');
    section.className = 'st-filter-section';
    section.dataset.stColId = col.colId;
    section.dataset.kind = kind;
    const legend = document.createElement('legend');
    legend.className = 'st-filter-section-title';
    legend.textContent = col.headerName || col.colId;
    section.appendChild(legend);
    const custom = document.createElement('div');
    custom.className = 'st-filter-custom';
    custom.hidden = true;
    section.appendChild(custom);

    if (kind === 'set') {
      const list = document.createElement('div');
      list.className = 'st-filter-values';
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'st-filter-more';
      more.addEventListener('click', () => {
        if (this.expanded.has(col.colId)) this.expanded.delete(col.colId);
        else this.expanded.add(col.colId);
        this.render();
      });
      section.append(list, more);
      return section;
    }

    const id = (part: string) => `st-fp-${col.colId.replace(/[^a-zA-Z0-9_-]/g, '_')}-${part}`;
    if (kind === 'text') {
      const input = document.createElement('input');
      input.type = 'search';
      input.className = 'st-popover-input st-filter-text';
      input.placeholder = this.deps.t('filterPanelContains');
      input.setAttribute('aria-label', `${col.headerName}: ${this.deps.t('filterPanelContains')}`);
      input.addEventListener('input', () =>
        this.debounce(col.colId, () => this.commitText(col.colId, input.value)),
      );
      section.appendChild(input);
      return section;
    }

    const row = document.createElement('div');
    row.className = `st-filter-range st-filter-range-${kind}`;
    const time = kind === 'date' && Boolean(col.filterTime);
    if (time) row.classList.add('st-filter-range-time');
    const make = (part: 'min' | 'max') => {
      const inputClass = `st-popover-input st-filter-${part}`;
      let field: DateField | null = null;
      let input: HTMLInputElement;
      if (kind === 'date') {
        const partText = this.deps.t(part === 'min' ? 'filterPanelFrom' : 'filterPanelTo');
        field = new DateField({
          locale: this.deps.getLocale(),
          inputClass,
          label: `${col.headerName}: ${partText}`,
          time,
          t: this.deps.t,
          signal: this.deps.signal,
        });
        input = field.input;
      } else {
        input = document.createElement('input');
        input.type = 'number';
        input.className = inputClass;
        input.inputMode = 'decimal';
      }
      input.id = id(part);
      const label = document.createElement('label');
      label.htmlFor = input.id;
      label.className = 'st-sr-only';
      const labelKey =
        kind === 'date'
          ? part === 'min'
            ? 'filterPanelFrom'
            : 'filterPanelTo'
          : part === 'min'
            ? 'filterPanelMin'
            : 'filterPanelMax';
      label.textContent = `${col.headerName}: ${this.deps.t(labelKey)}`;
      if (!input.placeholder) input.placeholder = this.deps.t(labelKey);
      const control = field?.el ?? input;
      const commit = () => this.commitRange(col.colId, kind, row);
      control.addEventListener('input', () => this.debounce(col.colId, commit));
      control.addEventListener('change', commit);
      return [label, control, field] as const;
    };
    const [minLabel, minInput, minField] = make('min');
    const dash = document.createElement('span');
    dash.className = 'st-filter-range-dash';
    dash.setAttribute('aria-hidden', 'true');
    dash.textContent = '–';
    const [maxLabel, maxInput, maxField] = make('max');
    if (minField && maxField) this.dateFields.set(col.colId, { min: minField, max: maxField });
    row.append(minLabel, minInput, dash, maxLabel, maxInput);
    section.appendChild(row);
    return section;
  }

  private updateSetSection(
    section: HTMLElement,
    col: ResolvedColDef<TData, unknown>,
    model: ColumnFilterModel | undefined,
    values: Array<{ key: string; count: number | null }>,
  ): void {
    const custom = section.querySelector<HTMLElement>('.st-filter-custom')!;
    const list = section.querySelector<HTMLElement>('.st-filter-values')!;
    const more = section.querySelector<HTMLButtonElement>('.st-filter-more')!;
    if (model && model.filterType !== 'set') {
      this.showCustom(custom, col.colId);
      list.hidden = true;
      more.hidden = true;
      return;
    }
    custom.hidden = true;
    list.hidden = false;
    const checked = new Set(model ? model.values : []);
    // Checked values stay listed even when no row has them now
    const all = [...values];
    for (const key of checked) {
      if (!all.some((v) => v.key === key)) all.push({ key, count: 0 });
    }
    // A fixed order (alphabetical, blanks last), so nothing moves when a box is ticked or
    // the counts change
    // By the text that shows (a translated boolean label), not the key
    const labelOf = (key: string) => setKeyLabel(col, key, this.deps.t);
    all.sort(
      (a, b) =>
        Number(a.key === BLANK_SET_KEY) - Number(b.key === BLANK_SET_KEY) ||
        labelOf(a.key).localeCompare(labelOf(b.key), undefined, {
          numeric: true,
          sensitivity: 'base',
        }),
    );
    const expanded = this.expanded.has(col.colId);
    // The first values, plus any ticked value further down
    const shown = expanded ? all : all.filter((v, i) => i < VISIBLE_VALUES || checked.has(v.key));
    const sig = JSON.stringify([shown.map((v) => [v.key, v.count]), [...checked]]);
    if (list.dataset.stSig !== sig) {
      list.dataset.stSig = sig;
      const focusedKey =
        document.activeElement instanceof HTMLInputElement && list.contains(document.activeElement)
          ? document.activeElement.value
          : null;
      list.replaceChildren();
      for (const { key, count } of shown) {
        const label = document.createElement('label');
        label.className = 'st-filter-value';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = key;
        box.checked = checked.has(key);
        box.addEventListener('change', () => this.commitSet(col.colId, list));
        const text = document.createElement('span');
        text.className = 'st-filter-value-label';
        text.textContent = labelOf(key);
        label.append(box, text);
        if (count !== null) {
          const n = document.createElement('span');
          n.className = 'st-filter-value-count';
          n.textContent = count.toLocaleString();
          label.appendChild(n);
          if (count === 0 && !box.checked) label.classList.add('st-filter-value-empty');
        }
        list.appendChild(label);
        if (focusedKey === key) queueMicrotask(() => box.focus());
      }
    }
    const hiddenCount = all.length - shown.length;
    more.textContent = expanded
      ? this.deps.t('filterPanelShowLess')
      : this.deps.t('filterPanelShowMore', { count: hiddenCount });
    more.hidden = expanded ? all.length <= VISIBLE_VALUES : hiddenCount <= 0;
  }

  private updateRangeOrText(
    section: HTMLElement,
    kind: FacetKind,
    model: ColumnFilterModel | undefined,
  ): void {
    const custom = section.querySelector<HTMLElement>('.st-filter-custom')!;
    const colId = section.dataset.stColId!;
    const setValue = (input: HTMLInputElement | null, value: string) => {
      if (input && document.activeElement !== input && input.value !== value) input.value = value;
    };
    const controls = section.querySelector<HTMLElement>('.st-filter-range, .st-filter-text')!;
    if (kind === 'text') {
      const input = section.querySelector<HTMLInputElement>('.st-filter-text');
      const m = model as TextFilterModel | undefined;
      const fits = !m || (m.filterType === 'text' && m.operator === 'contains' && !m.condition2);
      this.toggleCustom(custom, controls, colId, fits);
      if (fits) setValue(input, m?.value ?? '');
      return;
    }
    const min = section.querySelector<HTMLInputElement>('.st-filter-min');
    const max = section.querySelector<HTMLInputElement>('.st-filter-max');
    if (kind === 'number') {
      const m = model as NumberFilterModel | undefined;
      const op = m?.operator;
      const fits =
        !m ||
        (m.filterType === 'number' &&
          !m.condition2 &&
          (op === 'inRange' || op === 'greaterThanOrEqual' || op === 'lessThanOrEqual'));
      this.toggleCustom(custom, controls, colId, fits);
      if (!fits) return;
      setValue(
        min,
        m && (op === 'inRange' || op === 'greaterThanOrEqual') ? String(m.value ?? '') : '',
      );
      setValue(
        max,
        m && op === 'inRange'
          ? String(m.valueTo ?? '')
          : m && op === 'lessThanOrEqual'
            ? String(m.value ?? '')
            : '',
      );
      return;
    }
    const m = model as DateFilterModel | undefined;
    const fits = !m || (m.filterType === 'date' && m.operator === 'inRange' && !m.condition2);
    this.toggleCustom(custom, controls, colId, fits);
    if (!fits) return;
    const fields = this.dateFields.get(colId);
    if (!fields) return;
    const setDate = (field: DateField, value: string) => {
      if (!field.focused && field.value !== value) field.value = value;
    };
    setDate(fields.min, dateInputValue(m?.value));
    setDate(fields.max, m?.valueTo ?? '');
  }

  /** A filter the panel can't show (set in a column menu, say): say so, offer to clear. */
  private toggleCustom(
    custom: HTMLElement,
    controls: HTMLElement,
    colId: string,
    fits: boolean,
  ): void {
    controls.hidden = !fits;
    if (fits) custom.hidden = true;
    else this.showCustom(custom, colId);
  }

  private showCustom(custom: HTMLElement, colId: string): void {
    if (!custom.hidden && custom.childElementCount > 0) return;
    custom.hidden = false;
    custom.replaceChildren();
    const text = document.createElement('span');
    text.textContent = this.deps.t('filterPanelCustom');
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'st-filter-panel-clear';
    clear.textContent = this.deps.t('filterPanelClearOne');
    clear.addEventListener('click', () => this.deps.setColumnFilter(colId, null));
    custom.append(text, clear);
  }

  private commitSet(colId: string, list: HTMLElement): void {
    const values = [...list.querySelectorAll<HTMLInputElement>('input:checked')].map(
      (b) => b.value,
    );
    // Keep checked values that "Show more" hides
    const prev = this.deps.getFilterModel()[colId] as SetFilterModel | undefined;
    const listed = new Set(
      [...list.querySelectorAll<HTMLInputElement>('input')].map((b) => b.value),
    );
    const kept = prev?.filterType === 'set' ? prev.values.filter((v) => !listed.has(v)) : [];
    const all = [...kept, ...values];
    this.deps.setColumnFilter(colId, all.length > 0 ? { filterType: 'set', values: all } : null);
  }

  private commitText(colId: string, value: string): void {
    const v = value.trim();
    this.deps.setColumnFilter(
      colId,
      v ? { filterType: 'text', operator: 'contains', value: v } : null,
    );
  }

  private commitRange(colId: string, kind: FacetKind, row: HTMLElement): void {
    const timer = this.timers.get(colId);
    if (timer) clearTimeout(timer);
    this.timers.delete(colId);
    if (kind === 'date') {
      const fields = this.dateFields.get(colId);
      // Half a date or time leaves the filter as it is
      if (!fields || fields.min.incomplete || fields.max.incomplete) return;
      const range = dateRangeCondition(fields.min.value, fields.max.value);
      this.deps.setColumnFilter(colId, range && { ...range, filterType: 'date' });
      return;
    }
    const minRaw = row.querySelector<HTMLInputElement>('.st-filter-min')!.value.trim();
    const maxRaw = row.querySelector<HTMLInputElement>('.st-filter-max')!.value.trim();
    const min = parseNumberInput(minRaw);
    const max = parseNumberInput(maxRaw);
    if (min === undefined || max === undefined) return;
    const range = numberRangeCondition(min, max);
    this.deps.setColumnFilter(colId, range && { ...range, filterType: 'number' });
  }

  private debounce(colId: string, fn: () => void): void {
    const prev = this.timers.get(colId);
    if (prev) clearTimeout(prev);
    this.timers.set(
      colId,
      setTimeout(() => {
        this.timers.delete(colId);
        fn();
      }, 350),
    );
  }
}
