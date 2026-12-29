import type { LocaleTextKey, LocaleTextParams } from '../i18n/locale-text.js';
import { formatLocalDate } from '../values/cell-value.js';
import { dateFormat, firstDayOfWeek, isoOfUtc, utcDate } from '../values/date-text.js';
import { supportsNativePopover } from './dom-utils.js';
import { CHEVRON_ICON, svgIcon } from './svg-icon.js';

export interface CalendarOptions {
  /** The field the calendar belongs to: it is added there and placed below it. */
  field: HTMLElement;
  /** Accessible name of the dialog. */
  label: string;
  /** The chosen day (`YYYY-MM-DD`), or `''`. */
  value: string;
  locale: string;
  /** First and last day that can be chosen (`YYYY-MM-DD`). */
  min?: string;
  max?: string;
  t: (key: LocaleTextKey, params?: LocaleTextParams) => string;
  /** The grid's lifetime. */
  signal: AbortSignal;
  onPick: (iso: string) => void;
  /** Closed without a choice; focus belongs back in the field. */
  onDismiss: () => void;
}

/** `date` moved by whole months, on the last day of a shorter month. */
function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const last = new Date(next);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  next.setUTCDate(Math.min(date.getUTCDate(), last.getUTCDate()));
  return next;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/**
 * A month calendar under a date field, in the grid's `locale`. Arrow keys move by day and week,
 * Home and End to the ends of the week, Page Up and Page Down by month (with Shift by year);
 * Enter chooses, Escape closes. It is a DOM child of its field, so focus in it counts as focus
 * in the field's popover, drawer or cell, and a popover element, so none of them clips it.
 * Returns the function that closes it.
 */
export function openCalendar(options: CalendarOptions): () => void {
  const { field, locale, t } = options;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const today = formatLocalDate(new Date());
  const weekStart = firstDayOfWeek(locale);
  const fullDate = dateFormat(locale, { dateStyle: 'full' });
  const min = (options.min && utcDate(options.min)) || new Date('0001-01-01T00:00:00Z');
  const max = (options.max && utcDate(options.max)) || new Date('9999-12-31T00:00:00Z');
  const clamp = (d: Date) => (d < min ? min : d > max ? max : d);
  let active = clamp(utcDate(options.value) ?? utcDate(today)!);

  const el = document.createElement('div');
  el.className = 'st-calendar';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', options.label);

  const head = document.createElement('div');
  head.className = 'st-calendar-head';
  const title = document.createElement('div');
  title.className = 'st-calendar-title';
  title.setAttribute('aria-live', 'polite');
  const step = (key: 'calendarPreviousMonth' | 'calendarNextMonth', months: number) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-calendar-step';
    btn.dataset.stStep = months < 0 ? 'previous' : 'next';
    btn.setAttribute('aria-label', t(key));
    btn.appendChild(svgIcon(CHEVRON_ICON));
    btn.addEventListener('click', () => {
      active = clamp(addMonths(active, months));
      render();
    });
    return btn;
  };
  head.append(step('calendarPreviousMonth', -1), title, step('calendarNextMonth', 1));

  const table = document.createElement('table');
  table.className = 'st-calendar-days';
  table.setAttribute('role', 'grid');
  const headRow = table.createTHead().insertRow();
  // 4 January 1970 was a Sunday
  for (let i = 0; i < 7; i++) {
    const day = new Date(Date.UTC(1970, 0, 4 + weekStart + i));
    const th = document.createElement('th');
    th.scope = 'col';
    th.abbr = dateFormat(locale, { weekday: 'long' }).format(day);
    th.textContent = dateFormat(locale, { weekday: 'short' }).format(day);
    headRow.appendChild(th);
  }
  const body = table.createTBody();
  el.append(head, table);

  const render = () => {
    title.textContent = dateFormat(locale, { month: 'long', year: 'numeric' }).format(active);
    table.setAttribute('aria-label', title.textContent);
    const month = active.getUTCMonth();
    const first = new Date(active);
    first.setUTCDate(1);
    let day = addDays(first, -((first.getUTCDay() - weekStart + 7) % 7));
    body.replaceChildren();
    // Always six weeks, so the calendar keeps its height from month to month
    for (let week = 0; week < 6; week++) {
      const row = body.insertRow();
      for (let i = 0; i < 7; i++) {
        const iso = isoOfUtc(day);
        const cell = row.insertCell();
        cell.setAttribute('role', 'gridcell');
        cell.setAttribute('aria-selected', String(iso === options.value));
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-calendar-day';
        btn.dataset.stDate = iso;
        btn.textContent = String(day.getUTCDate());
        btn.setAttribute('aria-label', fullDate.format(day));
        btn.tabIndex = day.getTime() === active.getTime() ? 0 : -1;
        btn.disabled = day < min || day > max;
        btn.classList.toggle('st-calendar-day-outside', day.getUTCMonth() !== month);
        if (iso === today) btn.setAttribute('aria-current', 'date');
        cell.appendChild(btn);
        day = addDays(day, 1);
      }
    }
  };
  const focusActive = () =>
    body.querySelector<HTMLElement>('button[tabindex="0"]')?.focus({ preventScroll: true });

  const close = () => {
    if (signal.aborted) return;
    lifetime.abort();
    el.remove();
  };
  const dismiss = () => {
    // Focus first: removing the focused day would lose focus without a focusout
    options.onDismiss();
    close();
  };

  body.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-st-date]');
    if (!btn) return;
    options.onPick(btn.dataset.stDate!);
    close();
  });
  // A press on the calendar's text or padding keeps focus where it is
  el.addEventListener('mousedown', (e) => e.preventDefault());
  // Nor does one reach the grid's own pointer handling (cell selection, row clicks)
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick'] as const) {
    el.addEventListener(type, (e) => e.stopPropagation());
  }
  el.addEventListener('keydown', (e) => {
    // The cell, popover or drawer around the field has its own Enter, Escape and Tab
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      dismiss();
      return;
    }
    if (e.key === 'Tab') {
      const stops = [...el.querySelectorAll<HTMLButtonElement>('button')].filter(
        (b) => b.tabIndex === 0 && !b.disabled,
      );
      const at = stops.indexOf(e.target as HTMLButtonElement);
      e.preventDefault();
      stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      return;
    }
    if (!body.contains(e.target as Node)) return;
    const forward = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    const weekday = (active.getUTCDay() - weekStart + 7) % 7;
    const moves: Record<string, () => Date> = {
      ArrowRight: () => addDays(active, forward),
      ArrowLeft: () => addDays(active, -forward),
      ArrowDown: () => addDays(active, 7),
      ArrowUp: () => addDays(active, -7),
      Home: () => addDays(active, -weekday),
      End: () => addDays(active, 6 - weekday),
      PageDown: () => addMonths(active, e.shiftKey ? 12 : 1),
      PageUp: () => addMonths(active, e.shiftKey ? -12 : -1),
    };
    const move = Object.hasOwn(moves, e.key) ? moves[e.key] : undefined;
    if (!move) return;
    e.preventDefault();
    active = clamp(move());
    render();
    focusActive();
  });

  // Below the field, above it when there is more room there, and inside the window
  const place = () => {
    const at = field.getBoundingClientRect();
    const { width, height } = el.getBoundingClientRect();
    const margin = 8;
    let top = at.bottom + 4;
    if (top + height > window.innerHeight - margin && at.top - height - 4 >= margin) {
      top = at.top - height - 4;
    }
    const rtl = getComputedStyle(field).direction === 'rtl';
    const left = rtl ? at.right - width : at.left;
    const maxLeft = window.innerWidth - margin - width;
    el.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - margin - height))}px`;
    el.style.left = `${Math.max(margin, Math.min(left, maxLeft))}px`;
  };

  render();
  field.appendChild(el);
  if (supportsNativePopover()) {
    el.setAttribute('popover', 'manual');
    el.showPopover();
  }
  place();
  focusActive();

  window.addEventListener('scroll', place, { capture: true, signal });
  window.addEventListener('resize', place, { signal });
  document.addEventListener(
    'pointerdown',
    (e) => {
      // The path, not the target: in a shadow root the target is the host
      if (!e.composedPath().includes(field)) dismiss();
    },
    { capture: true, signal },
  );
  options.signal.addEventListener('abort', close, { signal });
  return close;
}
