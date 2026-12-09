import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  barColumn,
  booleanColumn,
  type ColDef,
  createGrid,
  currencyColumn,
  type GridApi,
  type GridOptions,
  numberColumn,
  percentColumn,
  ratingColumn,
} from '../src/index.js';
import { de } from '../src/locales.js';

type Row = Record<string, unknown> & { id: string };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(columnDefs: ColDef<Row>[], rowData: Row[], options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData,
    columnDefs: columnDefs.map((c) => ({ editable: true, ...c })),
    getRowId: ({ data }) => data.id,
    cellSelection: true,
    ...options,
  });
  const cell = (row: number, col: number) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-cell[data-st-row-index="${row}"][data-st-col-index="${col}"]`,
    )!;
  const paste = (row: number, col: number, text: string) => {
    const target = cell(row, col);
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(ev);
  };
  /** Ctrl+C on the whole block: the text the grid puts on the clipboard. */
  const copyAll = () => {
    let copied = '';
    const writeText = vi.fn((text: string) => {
      copied = text;
      return Promise.resolve();
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const cols = api.getColumns();
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: api.getDisplayedRows().length - 1,
      startColId: cols[0]!.colId,
      endColId: cols[cols.length - 1]!.colId,
    });
    cell(0, 0).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }),
    );
    return copied;
  };
  const live = () => el.querySelector('.st-sr-only[role="status"]')!.textContent;
  const values = (field: string) => api.getDisplayedRows().map((n) => n.data[field]);
  return { el, api, cell, paste, copyAll, live, values };
}

const AMOUNTS = [1234, 12345, 1234.5, -1234.56, 1234567, 0.5];
const PERCENTS = [50, 12.3, 1234.5, -7.5];
const UNITS = [0.5, 0.123, 12.345, -0.075];

describe.each([
  ['en-US', 'en-US'],
  ['en-US', 'de-DE'],
  ['en-US', 'nl-NL'],
  ['en-US', 'fr-FR'],
  ['de-DE', 'en-US'],
  ['de-DE', 'de-DE'],
  ['nl-NL', 'fr-FR'],
])('grid %s, column %s: the grid reads back what it copied', (gridLocale, locale) => {
  function roundTrip(col: Partial<ColDef<Row>>, values: number[]) {
    const rows = values.map((v, i) => ({ id: String(i), v }));
    const {
      api,
      paste,
      copyAll,
      values: read,
    } = setup([{ field: 'v', ...col }], rows, {
      locale: gridLocale,
    });
    const text = copyAll();
    expect(text.split('\n')).toHaveLength(values.length);
    api.setRowData(values.map((_, i) => ({ id: String(i), v: 7 })));
    paste(0, 0, text);
    expect(read('v'), text).toEqual(values);
  }

  it('currencyColumn', () => {
    roundTrip(currencyColumn<Row>({ locale, currency: 'EUR' }) as Partial<ColDef<Row>>, AMOUNTS);
  });
  it('currencyColumn, accounting', () => {
    roundTrip(
      currencyColumn<Row>({ locale, currency: 'USD', currencySign: 'accounting' }) as Partial<
        ColDef<Row>
      >,
      AMOUNTS,
    );
  });
  it('percentColumn', () => {
    roundTrip(percentColumn<Row>({ locale }) as Partial<ColDef<Row>>, PERCENTS);
  });
  it("percentColumn({ scale: 'unit' })", () => {
    roundTrip(percentColumn<Row>({ locale, scale: 'unit' }) as Partial<ColDef<Row>>, UNITS);
  });
  it('numberColumn({ locale })', () => {
    roundTrip(numberColumn<Row>({ locale }) as Partial<ColDef<Row>>, AMOUNTS);
  });
  it('numberColumn() follows the grid locale', () => {
    roundTrip(numberColumn<Row>() as Partial<ColDef<Row>>, AMOUNTS);
  });
  it('currencyColumn({ compact: true })', () => {
    roundTrip(
      currencyColumn<Row>({ locale, currency: 'EUR', compact: true }) as Partial<ColDef<Row>>,
      [1_400_000, 42_000, 3_200_000_000, 500, -2_500_000],
    );
  });
  it('barColumn with a scale beyond 100', () => {
    roundTrip(barColumn<Row>({ max: 5000 }) as Partial<ColDef<Row>>, [1.234, 1234.5, 12]);
  });
  it('barColumn', () => {
    roundTrip(barColumn<Row>() as Partial<ColDef<Row>>, [85, 0, 100]);
  });
  it('ratingColumn({ locale })', () => {
    roundTrip(ratingColumn<Row>({ locale }) as Partial<ColDef<Row>>, [4.6, 3, 0.5]);
  });
});

describe('paste into number presets', () => {
  it("reads '1.234 €' in a German currency column of an English grid as 1234", () => {
    const { paste, values } = setup(
      [{ field: 'v', ...(currencyColumn<Row>({ locale: 'de-DE', currency: 'EUR' }) as object) }],
      [{ id: 'a', v: 1 }],
      { locale: 'en-US' },
    );
    paste(0, 0, '1.234 €');
    expect(values('v')).toEqual([1234]);
  });

  it("reads '$1,234' in an English currency column of a German grid as 1234", () => {
    const { paste, values } = setup(
      [{ field: 'v', ...(currencyColumn<Row>() as object) }],
      [{ id: 'a', v: 1 }],
      { locale: 'de-DE' },
    );
    paste(0, 0, '$1,234');
    expect(values('v')).toEqual([1234]);
  });

  it("divides by 100 in a scale 'unit' percent column only when the text has a % sign", () => {
    const { paste, values } = setup(
      [{ field: 'v', ...(percentColumn<Row>({ scale: 'unit' }) as object) }],
      [
        { id: 'a', v: 1 },
        { id: 'b', v: 1 },
      ],
      { locale: 'en-US' },
    );
    paste(0, 0, '50%\n0.25');
    expect(values('v')).toEqual([0.5, 0.25]);
    paste(0, 0, '12.3%');
    expect(values('v')[0]).toBe(0.123);
  });

  it('reads a compact currency as the amount it shows, and skips text it cannot show', () => {
    const { paste, values, live } = setup(
      [{ field: 'v', ...(currencyColumn<Row>({ compact: true }) as object) }],
      [
        { id: 'a', v: 1 },
        { id: 'b', v: 1 },
        { id: 'c', v: 1 },
      ],
      { locale: 'en-US' },
    );
    paste(0, 0, '$1.4M\n$42K\n1250');
    expect(values('v')).toEqual([1_400_000, 42_000, 1250]);
    paste(0, 0, '$1.45M');
    expect(values('v')[0]).toBe(1_400_000);
    expect(live()).toContain('skipped 1');
  });

  it('reads a rating copied with its review count as the rating', () => {
    const { paste, values } = setup(
      [{ field: 'v', ...(ratingColumn<Row>({ count: () => 1284 }) as object) }],
      [{ id: 'a', v: 1 }],
      { locale: 'en-US' },
    );
    paste(0, 0, '4.6 (1,284)');
    expect(values('v')).toEqual([4.6]);
  });

  it('fills sideways into a German currency column without reading 1.234 as 1234', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Row>(el, {
      rowData: [{ id: 'a', n: 1.234, c: 0 }],
      columnDefs: [
        { field: 'n', dataType: 'number', editable: true },
        {
          field: 'c',
          editable: true,
          ...(currencyColumn<Row>({ locale: 'de-DE', currency: 'EUR' }) as object),
        },
      ],
      getRowId: ({ data }) => data.id,
      locale: 'de-DE',
      cellSelection: { handle: { mode: 'fill' } },
    });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 0, startColId: 'n', endColId: 'n' });
    const handle = el.querySelector<HTMLElement>('.st-fill-handle')!;
    handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    const target = el.querySelector<HTMLElement>(
      '.st-cell[data-st-row-index="0"][data-st-col-id="c"]',
    )!;
    target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    target.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    expect(api.getDisplayedRows()[0]!.data.c).toBe(1.234);
  });
});

describe('paste into date columns', () => {
  const enGB = ({ value }: { value: unknown }) =>
    value instanceof Date ? value.toLocaleDateString('en-GB') : String(value ?? '');

  it('skips text that is not a date and keeps Date values Dates', () => {
    const rows: Row[] = [
      {
        id: 'a',
        d: new Date(2024, 0, 5),
        s: '2024-01-05',
        d2: new Date(2024, 0, 5),
        s2: '2024-01-05',
      },
    ];
    const { paste, live } = setup(
      [
        { field: 'd', dataType: 'date', valueFormatter: enGB },
        { field: 's', dataType: 'date' },
        { field: 'd2', dataType: 'date' },
        { field: 's2', dataType: 'date' },
      ],
      rows,
      { locale: 'en-US' },
    );
    paste(0, 0, '31/12/2024\tnot a date\t2024-03-01\t2024-02-31');
    const row = rows[0]!;
    expect(row.d).toBeInstanceOf(Date);
    expect((row.d as Date).getFullYear()).toBe(2024);
    expect((row.d as Date).getMonth()).toBe(11);
    expect((row.d as Date).getDate()).toBe(31);
    expect(row.s).toBe('2024-01-05');
    expect(row.d2).toBeInstanceOf(Date);
    expect((row.d2 as Date).getMonth()).toBe(2);
    expect(row.s2).toBe('2024-01-05');
    expect(live()).toBe('Pasted 2 cells, skipped 2');
  });

  it('reads the day and month order of the column format, and skips other text', () => {
    const rows: Row[] = [{ id: 'a', d: new Date(2024, 0, 5) }];
    const { paste, live } = setup([{ field: 'd', dataType: 'date', valueFormatter: enGB }], rows, {
      locale: 'en-US',
    });
    paste(0, 0, '03/02/2024');
    expect((rows[0]!.d as Date).getMonth()).toBe(1);
    expect((rows[0]!.d as Date).getDate()).toBe(3);
    paste(0, 0, 'Feb 4, 2024');
    expect((rows[0]!.d as Date).getDate()).toBe(3);
    expect(live()).toBe('Pasted 0 cells, skipped 1');
  });

  it('keeps ISO strings strings, timestamps numbers, and date-times round-trip', () => {
    const ts = new Date(2024, 0, 5).getTime();
    const rows: Row[] = [{ id: 'a', s: '2024-01-05', t: ts, z: '2024-03-10T23:30:00Z', e: null }];
    const { paste, copyAll, values } = setup(
      [
        { field: 's', dataType: 'date', valueFormatter: enGB },
        { field: 't', dataType: 'date' },
        { field: 'z', dataType: 'date' },
        { field: 'e', dataType: 'date' },
      ],
      rows,
      { locale: 'en-US' },
    );
    const copied = copyAll();
    expect(copied.split('\t')[2]).toBe('2024-03-10T23:30:00Z');
    paste(0, 0, `2024-02-03\t2024-02-03\t2024-03-11T08:00:00Z\t2024-02-03`);
    expect(values('s')).toEqual(['2024-02-03']);
    expect(values('t')).toEqual([new Date(2024, 1, 3).getTime()]);
    expect(values('z')).toEqual(['2024-03-11T08:00:00Z']);
    expect(values('e')).toEqual(['2024-02-03']);
    paste(0, 0, '\t2024-02-03');
    expect(values('s')).toEqual([null]);
  });
  it('a select editor on a date column still only takes its options', () => {
    const rows: Row[] = [{ id: 'a', d: '2024-01-05' }];
    const { paste, live } = setup(
      [
        {
          field: 'd',
          dataType: 'date',
          cellEditor: 'select',
          cellEditorParams: { values: ['2024-01-05', '2024-06-30'] },
        },
      ],
      rows,
    );
    paste(0, 0, '2024-03-01');
    expect(rows[0]!.d).toBe('2024-01-05');
    expect(live()).toBe('Pasted 0 cells, skipped 1');
    paste(0, 0, '2024-06-30');
    expect(rows[0]!.d).toBe('2024-06-30');
  });
});

describe('paste into boolean columns', () => {
  it("reads booleanColumn's own labels back", () => {
    const rows: Row[] = [
      { id: 'a', b: true },
      { id: 'b', b: false },
    ];
    const { api, paste, copyAll, values } = setup(
      [{ field: 'b', ...(booleanColumn<Row>({ trueLabel: 'Ja', falseLabel: 'Nein' }) as object) }],
      rows,
    );
    const text = copyAll();
    expect(text).toBe('Ja\nNein');
    api.setRowData([
      { id: 'a', b: false },
      { id: 'b', b: true },
    ]);
    paste(0, 0, text);
    expect(values('b')).toEqual([true, false]);
  });

  it('reads the localized default labels, and on/off', () => {
    const { paste, values } = setup(
      [{ field: 'b', ...(booleanColumn<Row>() as object) }],
      [
        { id: 'a', b: false },
        { id: 'b', b: true },
        { id: 'c', b: false },
      ],
      { localeText: { booleanTrue: 'Oui', booleanFalse: 'Non' } },
    );
    paste(0, 0, 'oui\nNon\non');
    expect(values('b')).toEqual([true, false, true]);
  });
});

describe('localized preset labels', () => {
  it('booleanColumn shows localeText.booleanTrue and booleanFalse unless labels are given', () => {
    const { el } = setup(
      [
        { field: 'b', ...(booleanColumn<Row>({ style: 'text' }) as object) },
        { field: 'c', ...(booleanColumn<Row>({ style: 'text', trueLabel: 'Yep' }) as object) },
      ],
      [{ id: 'a', b: true, c: true }],
      { localeText: { booleanTrue: 'Ja', booleanFalse: 'Nee' } },
    );
    const text = [...el.querySelectorAll('.st-body-viewport .st-bool-text')].map(
      (n) => n.textContent,
    );
    expect(text).toEqual(['Ja', 'Yep']);
  });

  it('the shipped German translation reaches booleanColumn and ratingColumn', () => {
    const { el, paste, values } = setup(
      [
        { field: 'b', ...(booleanColumn<Row>({ style: 'text' }) as object) },
        { field: 'r', ...(ratingColumn<Row>({ locale: 'de-DE' }) as object) },
      ],
      [{ id: 'a', b: true, r: 4.5 }],
      { localeText: de },
    );
    expect(el.querySelector('.st-body-viewport .st-bool-text')!.textContent).toBe('Ja');
    expect(el.querySelector('.st-body-viewport .st-rating')!.getAttribute('aria-label')).toBe(
      '4,5 von 5',
    );
    paste(0, 0, 'Nein');
    expect(values('b')).toEqual([false]);
  });

  it('ratingColumn reads localeText.ratingLabel, with and without reviews', () => {
    const { el } = setup(
      [
        { field: 'r', ...(ratingColumn<Row>() as object) },
        { field: 'q', ...(ratingColumn<Row>({ count: (d) => d.n as number }) as object) },
      ],
      [
        { id: 'a', r: 4.6, q: 4, n: 1 },
        { id: 'b', r: 3, q: 2, n: 1284 },
      ],
      {
        localeText: {
          ratingLabel: '{rating} van {max}',
          ratingLabelWithReviews: (p) =>
            `${p.rating} van ${p.max}, ${p.count} ${p.count === '1' ? 'beoordeling' : 'beoordelingen'}`,
        },
      },
    );
    const labels = [...el.querySelectorAll('.st-body-viewport .st-rating')].map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(labels.sort()).toEqual(
      [
        '4.6 van 5',
        '4.0 van 5, 1 beoordeling',
        '3.0 van 5',
        '2.0 van 5, 1,284 beoordelingen',
      ].sort(),
    );
  });

  it('ratingColumn defaults to English', () => {
    const { el } = setup(
      [{ field: 'q', ...(ratingColumn<Row>({ count: (d) => d.n as number }) as object) }],
      [
        { id: 'a', q: 4, n: 1 },
        { id: 'b', q: 2, n: 1284 },
      ],
    );
    const labels = [...el.querySelectorAll('.st-body-viewport .st-rating')].map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(labels).toEqual(['4.0 out of 5, 1 review', '2.0 out of 5, 1,284 reviews']);
  });
});
