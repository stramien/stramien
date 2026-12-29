import { parseLocalDate } from './value-semantics.js';

/**
 * Dates and times as people read and type them in a locale, and back to the text the filter
 * models and editors hold (`YYYY-MM-DD`, `HH:mm`). Always the Gregorian calendar and Latin
 * digits, whatever the locale's own, so that every text it writes reads back.
 */

type DatePart = 'year' | 'month' | 'day';

/** A `YYYY-MM-DDTHH:mm` value in its two halves; `time` is `''` for any other text. */
export function splitDateTime(value: string): { date: string; time: string } {
  const m = /^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value.trim());
  return m ? { date: m[1]!, time: m[2]! } : { date: value, time: '' };
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** A cached format in `locale`, in UTC (see utcDate); an invalid locale tag gives the default. */
export function dateFormat(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    const all = { ...options, calendar: 'gregory', numberingSystem: 'latn', timeZone: 'UTC' };
    try {
      format = new Intl.DateTimeFormat(locale, all);
    } catch {
      format = new Intl.DateTimeFormat(undefined, all);
    }
    formats.set(key, format);
  }
  return format;
}

/** UTC midnight of a `YYYY-MM-DD` day, or null when that day does not exist. */
export function utcDate(iso: string): Date | null {
  const local = parseLocalDate(iso);
  if (!local) return null;
  const date = new Date(0);
  date.setUTCFullYear(local.getFullYear(), local.getMonth(), local.getDate());
  return date;
}

const pad = (n: number, length = 2) => String(n).padStart(length, '0');

/** The `YYYY-MM-DD` text of a UTC midnight (the inverse of {@link utcDate}). */
export function isoOfUtc(date: Date): string {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const DATE_OPTIONS = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;

/** The numeric date of a locale in parts; direction marks around them are left out. */
function dateParts(locale: string, date: Date): Array<{ type: string; value: string }> {
  return dateFormat(locale, DATE_OPTIONS)
    .formatToParts(date)
    .filter((p) => p.type !== 'era')
    .map(({ type, value }) => ({
      type,
      value: type === 'literal' ? value.replace(/[\u200e\u200f\u061c]/g, '') : value,
    }));
}

/** A `YYYY-MM-DD` day as `locale` writes it in numbers (`31-12-2026`); other text unchanged. */
export function formatDateText(iso: string, locale: string): string {
  const date = utcDate(iso);
  if (!date) return iso;
  return dateParts(locale, date)
    .map((p) => (p.type === 'year' ? iso.trim().slice(0, 4) : p.value))
    .join('')
    .trim();
}

/** The pattern a date is typed in, with the given letters: `dd-mm-yyyy`. */
export function datePattern(locale: string, letters: Record<DatePart, string>): string {
  return dateParts(locale, new Date(0))
    .map((p) => (p.type in letters ? letters[p.type as DatePart] : p.value))
    .join('')
    .trim();
}

/**
 * Reads a date typed in the order of `locale`, with any separators, as `YYYY-MM-DD`; also
 * year first with four digits. `''` for empty text and null for text that is not a whole
 * date. A year of two digits counts only with `shortYear` (as 1950 to 2049): while someone
 * types, `31-12-20` is the start of a year.
 */
export function parseDateText(text: string, locale: string, shortYear = false): string | null {
  const raw = text.trim();
  if (!raw) return '';
  const numbers = raw.match(/\d+/g) ?? [];
  if (numbers.length !== 3 || /[^\d\s./,\-\u200e\u200f\u061c年月日]/.test(raw)) return null;
  const order: DatePart[] =
    numbers[0]!.length === 4
      ? ['year', 'month', 'day']
      : dateParts(locale, new Date(0))
          .map((p) => p.type)
          .filter((t): t is DatePart => t === 'year' || t === 'month' || t === 'day');
  const part = (type: DatePart) => numbers[order.indexOf(type)] ?? '';
  let year = part('year');
  if (year.length === 2 && shortYear) year = `${Number(year) < 50 ? '20' : '19'}${year}`;
  if (year.length !== 4 || part('month').length > 2 || part('day').length > 2) return null;
  const iso = `${year}-${pad(Number(part('month')))}-${pad(Number(part('day')))}`;
  return parseLocalDate(iso) ? iso : null;
}

const TIME_OPTIONS = { hour: 'numeric', minute: '2-digit' } as const;

/** An `HH:mm` time as `locale` writes it (`14:30`, `2:30 PM`); other text unchanged. */
export function formatTimeText(time: string, locale: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return time;
  const at = new Date(Date.UTC(1970, 0, 1, Number(m[1]), Number(m[2])));
  // Some runtimes put a narrow no-break space before AM and PM
  return dateFormat(locale, TIME_OPTIONS)
    .format(at)
    .replace(/[\u202f\u00a0]/g, ' ');
}

/** The locale's words for before and after noon, in lower case, as formatTimeText writes them. */
function dayPeriods(locale: string): [am: string, pm: string] {
  const word = (hour: number) =>
    dateFormat(locale, { hour: 'numeric', hour12: true })
      .formatToParts(new Date(Date.UTC(1970, 0, 1, hour)))
      .find((p) => p.type === 'dayPeriod')
      ?.value.toLowerCase() ?? '';
  return [word(9), word(15)];
}

/**
 * Reads a typed time as `HH:mm`: `14:30`, `14.30`, `9:05`, `2:30 PM`, `2 pm`, with the
 * locale's own words for AM and PM too. `''` for empty text, null for text that is no time.
 */
export function parseTimeText(text: string, locale: string): string | null {
  const raw = text.trim().toLowerCase();
  if (!raw) return '';
  const clock = /(\d{1,2})(?:\s*[:.h]\s*(\d{2}))?/.exec(raw);
  if (!clock) return null;
  const rest = (raw.slice(0, clock.index) + raw.slice(clock.index + clock[0].length)).trim();
  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? 0);
  if (rest) {
    const [am, pm] = dayPeriods(locale);
    const plain = rest.replace(/[.\s]/g, '');
    const isPm = rest === pm || plain === 'pm' || plain === 'p';
    if (isPm || rest === am || plain === 'am' || plain === 'a') {
      if (hour < 1 || hour > 12) return null;
      hour = (hour % 12) + (isPm ? 12 : 0);
      // What the locale writes after every time (Thai `14:30 น.`)
    } else if (!formatTimeText('14:30', locale).endsWith(rest)) return null;
  } else if (clock[2] === undefined) {
    // A bare number may be the start of a time
    return null;
  }
  return hour < 24 && minute < 60 ? `${pad(hour)}:${pad(minute)}` : null;
}

/** Countries whose weeks start on Sunday, for browsers that don't tell (Intl week info). */
const SUNDAY_REGIONS = 'US CA MX BR AR CO PE VE JP KR TW HK IN IL PH TH ID ZA SA PK'.split(' ');

/** The first day of the week in `locale`: 0 for Sunday to 6 for Saturday. */
export function firstDayOfWeek(locale: string): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info) return info.firstDay % 7;
    return SUNDAY_REGIONS.includes(loc.maximize().region ?? '') ? 0 : 1;
  } catch {
    return 1;
  }
}
