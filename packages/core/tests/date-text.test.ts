import { describe, expect, it } from 'vitest';
import {
  datePattern,
  firstDayOfWeek,
  formatDateText,
  formatTimeText,
  parseDateText,
  parseTimeText,
  splitDateTime,
} from '../src/values/date-text.js';

const LETTERS = { day: 'dd', month: 'mm', year: 'yyyy' };

describe('dates typed and shown in a locale', () => {
  it.each([
    ['en-US', '03/04/2026', 'mm/dd/yyyy'],
    ['en-GB', '04/03/2026', 'dd/mm/yyyy'],
    ['nl-NL', '04-03-2026', 'dd-mm-yyyy'],
    ['de-DE', '04.03.2026', 'dd.mm.yyyy'],
    ['ja-JP', '2026/03/04', 'yyyy/mm/dd'],
  ])('%s writes %s for 4 March 2026', (locale, text, pattern) => {
    expect(formatDateText('2026-03-04', locale)).toBe(text);
    expect(datePattern(locale, LETTERS)).toBe(pattern);
  });

  // Own calendars and digits (Arabic, Persian, Thai) must not leak into what is parsed
  it.each([
    'en-US',
    'nl-NL',
    'de-DE',
    'fr-CA',
    'hu-HU',
    'ko-KR',
    'sv-SE',
    'ar-EG',
    'fa-IR',
    'th-TH',
    'he-IL',
  ])('%s reads back what it writes', (locale) => {
    for (const iso of ['2026-12-31', '1999-01-09', '0044-03-15']) {
      expect(parseDateText(formatDateText(iso, locale), locale)).toBe(iso);
    }
    for (const time of ['00:00', '09:05', '12:00', '12:30', '23:59']) {
      expect(parseTimeText(formatTimeText(time, locale), locale)).toBe(time);
    }
  });

  it('reads other separators, single digits and year first', () => {
    expect(parseDateText('4/3/2026', 'nl-NL')).toBe('2026-03-04');
    expect(parseDateText('4 3 2026', 'nl-NL')).toBe('2026-03-04');
    expect(parseDateText('2026-03-04', 'nl-NL')).toBe('2026-03-04');
  });

  it('takes a short year only when typing is over', () => {
    expect(parseDateText('4-3-20', 'nl-NL')).toBeNull();
    expect(parseDateText('4-3-26', 'nl-NL', true)).toBe('2026-03-04');
    expect(parseDateText('4-3-75', 'nl-NL', true)).toBe('1975-03-04');
  });

  it('tells empty text from text that is no date', () => {
    expect(parseDateText(' ', 'nl-NL')).toBe('');
    for (const text of ['31-02-2026', '4-3', 'morgen', '4-13-2026', '1-2-3-2026']) {
      expect(parseDateText(text, 'nl-NL')).toBeNull();
    }
  });

  it('falls back to the default locale for an invalid tag', () => {
    expect(() => formatDateText('2026-03-04', 'not a locale')).not.toThrow();
  });
});

describe('times', () => {
  it('reads 24-hour and 12-hour times', () => {
    expect(parseTimeText('14.30', 'nl-NL')).toBe('14:30');
    expect(parseTimeText('2:30 pm', 'en-US')).toBe('14:30');
    expect(parseTimeText('12 am', 'en-US')).toBe('00:00');
    expect(parseTimeText('', 'en-US')).toBe('');
    for (const text of ['25:00', '12:60', '14', '13 pm', 'noon']) {
      expect(parseTimeText(text, 'en-US')).toBeNull();
    }
  });

  it('splits only a date with a time in minutes', () => {
    expect(splitDateTime('2026-03-04T14:30')).toEqual({ date: '2026-03-04', time: '14:30' });
    for (const v of ['2026-03-04', '2026-03-04T24:00', '2026-03-04 00:00:00']) {
      expect(splitDateTime(v)).toEqual({ date: v, time: '' });
    }
  });
});

it('knows the first day of the week', () => {
  expect(firstDayOfWeek('en-US')).toBe(0);
  expect(firstDayOfWeek('nl-NL')).toBe(1);
});
