import type { PaginationState } from '../api/types.js';
import type { LocaleTextKey, LocaleTextParams } from '../i18n/locale-text.js';

/** What the pagination footer needs from the grid. */
export interface PaginationDeps {
  getPaginationState: () => PaginationState;
  /** The page sizes to offer (`paginationPageSizeSelector`), or false for no selector. */
  getPageSizeSelector: () => number[] | false;
  onGoToPage: (page: number) => void;
  onSetPageSize: (size: number) => void;
  /**
   * The footer element (`.st-pagination`); the pagination module creates it and the renderer
   * places it at the end of its shell (see PagerSlot).
   */
  el: HTMLElement;
  t: (key: LocaleTextKey, params?: LocaleTextParams) => string;
}

/**
 * The pagination footer: the row range, the page-size selector and the first / previous /
 * next / last buttons. Keyboard paging (PageUp / PageDown) is not here: the keyboard handling
 * calls the grid's pagination callbacks itself.
 */
export class PaginationView {
  private built = false;
  private rangeEl: HTMLSpanElement | null = null;
  private pageTextEl: HTMLSpanElement | null = null;
  private selectEl: HTMLSelectElement | null = null;
  private sizesKey = '';
  private btns: {
    first: HTMLButtonElement;
    prev: HTMLButtonElement;
    next: HTMLButtonElement;
    last: HTMLButtonElement;
  } | null = null;

  constructor(private readonly deps: PaginationDeps) {}

  render(): void {
    const { deps } = this;
    const paginationEl = deps.el;
    const state = deps.getPaginationState();
    if (!state.enabled) {
      paginationEl.hidden = true;
      return;
    }

    paginationEl.hidden = false;
    const pageSizes = deps.getPageSizeSelector();
    const sizes =
      pageSizes && pageSizes.length > 0
        ? pageSizes.includes(state.pageSize)
          ? pageSizes
          : [...pageSizes, state.pageSize].sort((a, b) => a - b)
        : [];
    const sizesKey = sizes.join(',');

    // Build pagination bar once and update text/disabled states in-place so focus is never
    // stolen; build it again when the page-size selector comes or goes
    // (`paginationPageSizeSelector` changed at runtime)
    if (!this.built || sizes.length > 0 !== (this.selectEl !== null)) {
      paginationEl.replaceChildren();

      const leftGroup = document.createElement('div');
      leftGroup.className = 'st-pagination-group';

      const rangeSpan = document.createElement('span');
      leftGroup.appendChild(rangeSpan);

      let selectEl: HTMLSelectElement | null = null;
      if (sizes.length > 0) {
        const label = document.createElement('label');
        label.style.display = 'inline-flex';
        label.style.alignItems = 'center';
        label.style.gap = '6px';
        label.textContent = deps.t('pageSize');

        selectEl = document.createElement('select');
        selectEl.className = 'st-page-size-select';
        selectEl.setAttribute('aria-label', deps.t('rowsPerPage'));
        selectEl.addEventListener('change', () => {
          deps.onSetPageSize(Number(selectEl!.value));
        });
        label.appendChild(selectEl);
        leftGroup.appendChild(label);
      }

      const rightGroup = document.createElement('div');
      rightGroup.className = 'st-pagination-group';

      const makeBtn = (text: string, ariaLabel: string, onClick: () => void) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-page-btn';
        btn.textContent = text;
        btn.setAttribute('aria-label', ariaLabel);
        btn.addEventListener('click', onClick);
        return btn;
      };

      const first = makeBtn('«', deps.t('firstPage'), () => deps.onGoToPage(0));
      const prev = makeBtn('‹', deps.t('previousPage'), () =>
        deps.onGoToPage(deps.getPaginationState().currentPage - 1),
      );
      const pageText = document.createElement('span');
      const next = makeBtn('›', deps.t('nextPage'), () =>
        deps.onGoToPage(deps.getPaginationState().currentPage + 1),
      );
      const last = makeBtn('»', deps.t('lastPage'), () => {
        const st = deps.getPaginationState();
        deps.onGoToPage(Math.max(0, st.totalPages - 1));
      });

      rightGroup.append(first, prev, pageText, next, last);
      paginationEl.append(leftGroup, rightGroup);

      this.rangeEl = rangeSpan;
      this.pageTextEl = pageText;
      this.selectEl = selectEl;
      this.btns = { first, prev, next, last };
      this.built = true;
      this.sizesKey = '';
    }

    if (this.rangeEl) {
      this.rangeEl.textContent =
        state.totalRows === 0
          ? deps.t('rowCount', { count: 0 })
          : deps.t('pageRange', {
              start: state.startRow.toLocaleString(),
              end: state.endRow.toLocaleString(),
              total: state.totalRows.toLocaleString(),
            });
    }

    if (this.selectEl && sizesKey !== this.sizesKey) {
      this.sizesKey = sizesKey;
      this.selectEl.replaceChildren();
      for (const size of sizes) {
        const opt = document.createElement('option');
        opt.value = String(size);
        opt.textContent = String(size);
        this.selectEl.appendChild(opt);
      }
    }
    if (this.selectEl && document.activeElement !== this.selectEl) {
      this.selectEl.value = String(state.pageSize);
    }

    const isFirst = state.currentPage <= 0;
    const isLast = state.totalPages === 0 || state.currentPage >= state.totalPages - 1;

    if (this.pageTextEl) {
      this.pageTextEl.textContent =
        state.totalPages === 0
          ? deps.t('pageOf', { page: 0, total: 0 })
          : deps.t('pageOf', { page: state.currentPage + 1, total: state.totalPages });
    }

    if (this.btns) {
      this.btns.first.disabled = isFirst;
      this.btns.prev.disabled = isFirst;
      this.btns.next.disabled = isLast;
      this.btns.last.disabled = isLast;
    }
  }

  /**
   * Builds the footer again on the next render (its labels are built once), e.g. after the
   * `localeText` changed. The DOM stays until then.
   */
  reset(): void {
    this.built = false;
    this.sizesKey = '';
  }

  /** Drops the view's references; the grid removes the footer element with its shell. */
  destroy(): void {
    this.built = false;
    this.rangeEl = null;
    this.pageTextEl = null;
    this.selectEl = null;
    this.sizesKey = '';
    this.btns = null;
  }
}
