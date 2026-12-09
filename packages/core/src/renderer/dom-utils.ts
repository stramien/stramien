import { formatLocalDate } from '../pipeline/filter-engine.js';

export function supportsNativePopover(): boolean {
  return typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
}

export function supportsAnchorPositioning(): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('position-area: block-end')
  );
}

/** String shown in an inline text/number/date editor for a raw cell value. */
export function toEditorInputValue(rawVal: unknown, editorType: string): string {
  if (rawVal == null) return '';
  if (editorType === 'date') {
    if (rawVal instanceof Date) return formatLocalDate(rawVal);
    const iso = /^\d{4}-\d{2}-\d{2}/.exec(String(rawVal));
    return iso ? iso[0] : '';
  }
  return String(rawVal);
}

export function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

/** Whether an event started inside a link (`a[href]`). */
export function isInLink(event: Event): boolean {
  return event.target instanceof Element && event.target.closest('a[href]') !== null;
}

/** Whether an event started inside a control (button, input, select, textarea, an editor). */
export function isInControl(event: Event): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest('button, input, select, textarea, .st-cell-editing') !== null
  );
}

/**
 * Most values a set filter list shows at once (the filter popover's checkboxes, the floating
 * select's options). The rest are found through the search, or the popover's "More…".
 */
export const SET_FILTER_LIST_CAP = 500;

/**
 * The first SET_FILTER_LIST_CAP of a column's distinct values, for a select editor without
 * `values`, and how many were left out. The cell's current value always stays (first when it
 * is past the cap); when it is not among the values the editor adds it, so one value less is
 * taken and the list never passes the cap.
 */
export function capEditorValues(
  distinct: readonly string[],
  current: string,
): { values: string[]; hidden: number } {
  if (distinct.length <= SET_FILTER_LIST_CAP) return { values: [...distinct], hidden: 0 };
  const at = distinct.indexOf(current);
  if (at !== -1 && at < SET_FILTER_LIST_CAP) {
    return {
      values: distinct.slice(0, SET_FILTER_LIST_CAP),
      hidden: distinct.length - SET_FILTER_LIST_CAP,
    };
  }
  const values = distinct.slice(0, SET_FILTER_LIST_CAP - 1);
  if (at !== -1) values.unshift(current);
  return { values, hidden: distinct.length - values.length };
}

/** Pause in typing (ms) after which the set filter's search rebuilds its list. */
export const SET_FILTER_SEARCH_DEBOUNCE_MS = 150;

/** Text for screen readers only (`.st-sr-only`). */
export function srOnlyText(text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = 'st-sr-only';
  span.textContent = text;
  return span;
}
