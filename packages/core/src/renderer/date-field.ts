import type { LocaleTextKey, LocaleTextParams } from '../i18n/locale-text.js';
import {
  datePattern,
  formatDateText,
  formatTimeText,
  parseDateText,
  parseTimeText,
  splitDateTime,
} from '../values/date-text.js';
import { openCalendar } from './calendar.js';
import { CALENDAR_ICON, svgIcon } from './svg-icon.js';

export interface DateFieldOptions {
  /**
   * The grid's `locale`: the field writes and reads dates in it and has its own calendar.
   * Without one it is the browser's date input, which follows the browser's language only
   * (no attribute changes that, `lang` included).
   */
  locale: string | undefined;
  /** Class of the date input and, with `time`, of the time input. */
  inputClass: string;
  /** Accessible name, when no `<label>` gives one. */
  label?: string;
  /** Adds an optional time next to the date. */
  time?: boolean;
  /** First and last day the calendar offers (`YYYY-MM-DD`). */
  min?: string;
  max?: string;
  t: (key: LocaleTextKey, params?: LocaleTextParams) => string;
  /** The grid's lifetime. */
  signal: AbortSignal;
}

/**
 * The date input of the filters and the date editor. Its `value` is `YYYY-MM-DD`, or
 * `YYYY-MM-DDTHH:mm` with a time, whatever the user sees. Listen on `el` for `input` and
 * `change`: they bubble from the inputs and follow a day chosen in the calendar.
 */
export class DateField {
  /** What to place in the page: the input itself for a plain browser date input. */
  readonly el: HTMLElement;
  /** The date input: focus this one. */
  readonly input: HTMLInputElement;
  private readonly timeInput: HTMLInputElement | null = null;
  private readonly button: HTMLButtonElement | null = null;
  private closeCalendar: (() => void) | null = null;

  constructor(private readonly options: DateFieldOptions) {
    const { locale, inputClass, label, time, t } = options;
    const input = document.createElement('input');
    this.input = input;
    input.className = inputClass;
    input.type = locale ? 'text' : 'date';
    if (label) input.setAttribute('aria-label', label);
    if (!locale) {
      if (options.min !== undefined) input.min = options.min;
      if (options.max !== undefined) input.max = options.max;
      if (!time) {
        this.el = input;
        return;
      }
    }

    const el = document.createElement('span');
    this.el = el;
    el.className = 'st-date-field';
    const dateEl = document.createElement('span');
    dateEl.className = 'st-date-field-date';
    dateEl.appendChild(input);
    el.appendChild(dateEl);

    if (locale) {
      input.autocomplete = 'off';
      input.placeholder = this.pattern(locale);
      input.addEventListener('input', () => this.setInvalid(input, null));
      input.addEventListener('change', () => this.settle());
      input.addEventListener('keydown', (e) => {
        // As a browser's date input and a select open
        if (e.key !== 'ArrowDown' || !e.altKey || input.readOnly) return;
        e.preventDefault();
        e.stopPropagation();
        this.openCalendar();
      });
      const button = document.createElement('button');
      this.button = button;
      button.type = 'button';
      button.className = 'st-date-field-btn';
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-label', this.named('dateFieldOpen'));
      button.appendChild(svgIcon(CALENDAR_ICON));
      // Focus stays in the input: leaving it saves and closes a cell editor
      button.addEventListener('mousedown', (e) => e.preventDefault());
      button.addEventListener('click', () => {
        if (this.closeCalendar) this.dismissCalendar();
        else this.openCalendar();
      });
      dateEl.appendChild(button);
    }

    if (time) {
      const timeInput = document.createElement('input');
      this.timeInput = timeInput;
      timeInput.className = `${inputClass} st-date-field-time`;
      timeInput.type = locale ? 'text' : 'time';
      timeInput.setAttribute('aria-label', this.named('dateFieldTime'));
      if (locale) {
        timeInput.autocomplete = 'off';
        timeInput.placeholder = t('dateFieldTime');
        timeInput.addEventListener('input', () => this.setInvalid(timeInput, null));
        timeInput.addEventListener('change', () => this.settle());
      }
      el.appendChild(timeInput);
      el.addEventListener('input', () => this.syncTime());
      this.syncTime();
    }
  }

  /** The date, with its time when one is given; `''` while there is no whole date. */
  get value(): string {
    const date = this.readDate();
    const time = date ? this.readTime() : '';
    return time ? `${date}T${time}` : (date ?? '');
  }

  set value(value: string) {
    const { locale } = this.options;
    const { date, time } = splitDateTime(value);
    this.input.value = locale ? formatDateText(date, locale) : date;
    this.setInvalid(this.input, null);
    if (!this.timeInput) return;
    this.timeInput.value = locale ? formatTimeText(time, locale) : time;
    this.setInvalid(this.timeInput, null);
    this.syncTime();
  }

  /** Whether it holds text that is no date or time (yet), which `value` leaves out. */
  get incomplete(): boolean {
    if (this.input.validity?.badInput || this.readDate() === null) return true;
    const time = this.timeInput;
    if (!time || time.disabled) return false;
    return Boolean(time.validity?.badInput) || this.readTime() === null;
  }

  /** What to type, for a message about an incomplete date or time (with a `locale`). */
  get hint(): string {
    const { locale, t } = this.options;
    if (!locale) return '';
    return this.readDate() === null
      ? t('dateFieldInvalid', { format: this.pattern(locale) })
      : t('timeFieldInvalid', { format: formatTimeText('14:30', locale) });
  }

  /** Whether focus is in the field (its calendar included). */
  get focused(): boolean {
    return this.el.matches(':focus-within, :focus');
  }

  set hidden(hidden: boolean) {
    this.el.hidden = hidden;
    // A disabled input can't hold a form back with a message nobody sees
    this.input.disabled = hidden;
    if (this.timeInput) {
      this.timeInput.disabled = hidden;
      if (!hidden) this.syncTime();
    }
  }

  set readOnly(readOnly: boolean) {
    this.input.readOnly = readOnly;
    if (this.button) this.button.hidden = readOnly;
  }

  /** Typing is over: writes what was typed as the locale does, or marks it as no date. */
  settle(): void {
    const { locale } = this.options;
    if (!locale) return;
    const date = parseDateText(this.input.value, locale, true);
    if (date) this.input.value = formatDateText(date, locale);
    this.setInvalid(this.input, date === null ? this.hint : null);
    if (!this.timeInput) return;
    this.syncTime();
    const time = this.readTime();
    if (time) this.timeInput.value = formatTimeText(time, locale);
    this.setInvalid(this.timeInput, time === null && date !== null ? this.hint : null);
  }

  private readDate(): string | null {
    const { locale } = this.options;
    return locale ? parseDateText(this.input.value, locale) : this.input.value;
  }

  private readTime(): string | null {
    if (!this.timeInput) return '';
    const { locale } = this.options;
    // A browser gives seconds when a script or a step asks for them
    return locale ? parseTimeText(this.timeInput.value, locale) : this.timeInput.value.slice(0, 5);
  }

  /** A time needs a day to belong to. */
  private syncTime(): void {
    if (this.timeInput) this.timeInput.disabled = !this.readDate();
  }

  private pattern(locale: string): string {
    const { t } = this.options;
    return datePattern(locale, {
      day: t('dateFieldDay'),
      month: t('dateFieldMonth'),
      year: t('dateFieldYear'),
    });
  }

  /** A control's name after the field's own: "Hired: Time". */
  private named(key: 'dateFieldOpen' | 'dateFieldTime'): string {
    const { label, t } = this.options;
    return label ? `${label}: ${t(key)}` : t(key);
  }

  private setInvalid(input: HTMLInputElement, message: string | null): void {
    if (!this.options.locale) return;
    input.setCustomValidity(message ?? '');
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  private openCalendar(): void {
    const { locale, t, signal, label, min, max } = this.options;
    if (!locale || this.closeCalendar) return;
    this.button?.setAttribute('aria-expanded', 'true');
    this.closeCalendar = openCalendar({
      field: this.el,
      label: label ?? t('dateFieldOpen'),
      value: parseDateText(this.input.value, locale, true) ?? '',
      locale,
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
      t,
      signal,
      onPick: (iso) => {
        this.calendarClosed();
        this.input.value = formatDateText(iso, locale);
        this.input.focus({ preventScroll: true });
        for (const type of ['input', 'change']) {
          this.input.dispatchEvent(new Event(type, { bubbles: true }));
        }
      },
      onDismiss: () => {
        this.calendarClosed();
        this.input.focus({ preventScroll: true });
      },
    });
  }

  private dismissCalendar(): void {
    const close = this.closeCalendar;
    this.calendarClosed();
    this.input.focus({ preventScroll: true });
    close?.();
  }

  private calendarClosed(): void {
    this.closeCalendar = null;
    this.button?.removeAttribute('aria-expanded');
  }
}
