import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePastedNumber } from '../src/editing/clipboard.js';
import { createGrid, type GridOptions, numberColumn } from '../src/index.js';
import { parseLocaleNumber } from '../src/values/value-semantics.js';

type Row = { id: number; n: number; m: number; f: number; g: number; s?: string };

const rows = (): Row[] => [
  { id: 1, n: 1.234, m: 0, f: 1234, g: 4321 },
  { id: 2, n: 2.5, m: 0, f: 5678, g: 0 },
  { id: 3, n: 7, m: 0, f: 0, g: 0 },
];

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const data = rows();
  const api = createGrid<Row>(el, {
    rowData: data,
    getRowId: ({ data }) => String(data.id),
    locale: 'de-DE',
    cellSelection: true,
    defaultColDef: { editable: true },
    columnDefs: [
      { field: 'n', dataType: 'number' },
      { field: 'm', dataType: 'number' },
      { ...numberColumn<Row>({ locale: 'de-DE', grouping: true }), field: 'f' },
      // An app's own formatter, with no paste parser of its own
      {
        field: 'g',
        dataType: 'number',
        valueFormatter: ({ value }) => new Intl.NumberFormat('de-DE').format(value as number),
      },
    ],
    ...options,
  });
  const cell = (row: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-cell[data-st-row-index="${row}"][data-st-col-id="${colId}"]`,
    )!;
  const stubClipboard = () => {
    let copied: string | null = null;
    const writeText = vi.fn((text: string) => {
      copied = text;
      return Promise.resolve();
    });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    return () => copied as string | null;
  };
  /** Focuses a cell and presses Ctrl+C: the text the grid puts on the clipboard. */
  const copy = (row: number, colId: string) => {
    const copied = stubClipboard();
    const target = cell(row, colId);
    target.focus();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
    return copied();
  };
  /** Selects a block of cells and presses Ctrl+C. */
  const copyBlock = (
    from: [number, string],
    to: [number, string],
    withHeaders = false,
  ): string | null => {
    const copied = stubClipboard();
    api.setCellRange({
      startRowIndex: from[0],
      endRowIndex: to[0],
      startColId: from[1],
      endColId: to[1],
    });
    const target = cell(from[0], from[1]);
    target.focus();
    if (withHeaders) {
      // Copy with headers is the second item of the context menu
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')[1]!.click();
    } else {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }),
      );
    }
    return copied();
  };
  /** Selects a cell and pastes text into it. */
  const paste = (row: number, colId: string, text: string) => {
    api.setCellRange({ startRowIndex: row, endRowIndex: row, startColId: colId, endColId: colId });
    const target = cell(row, colId);
    target.focus();
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(ev);
  };
  return { el, api, data, cell, copy, copyBlock, paste };
}

describe("paste round trip of the grid's own numbers in a comma-decimal locale", () => {
  it('pastes a copied 1.234 from a column without a formatter back as 1.234 in de-DE', () => {
    const { data, copy, paste } = setup();
    const text = copy(0, 'n');
    expect(text).toBe('1.234');
    paste(0, 'm', text!);
    expect(data[0]!.m).toBe(1.234);
  });

  it('also when the clipboard comes back with Windows line endings', () => {
    const { data, copy, paste } = setup();
    const text = copy(0, 'n');
    paste(1, 'm', `${text}\r\n`);
    expect(data[1]!.m).toBe(1.234);
  });

  it('still reads text typed elsewhere in the locale: 1.234 is 1234 in de-DE', () => {
    const { data, copy, paste } = setup();
    copy(1, 'n'); // the grid's last copy is `2.5`, not this text
    paste(0, 'm', '1.234');
    expect(data[0]!.m).toBe(1234);
  });

  it('reads a copied formatted cell by its format, also into a column without one', () => {
    const { data, copy, paste } = setup();
    const text = copy(0, 'f');
    expect(text).toBe('1.234');
    paste(1, 'f', text!);
    expect(data[1]!.f).toBe(1234);
    paste(2, 'm', text!);
    expect(data[2]!.m).toBe(1234);
  });

  it("reads a copied cell of an app's own formatter in the grid's locale", () => {
    const { data, copy, paste } = setup();
    const text = copy(0, 'g');
    expect(text).toBe('4.321');
    paste(1, 'g', text!);
    expect(data[1]!.g).toBe(4321);
    paste(1, 'm', text!);
    expect(data[1]!.m).toBe(4321);
  });

  it('round-trips a copied block, cell by cell', () => {
    const { data, copyBlock, paste } = setup();
    const text = copyBlock([0, 'n'], [1, 'f']);
    expect(text).toBe('1.234\t0\t1.234\n2.5\t0\t5.678');
    paste(2, 'n', text!);
    // Row 2 gets the first line only: there is no row 3
    expect(data[2]).toMatchObject({ n: 1.234, m: 0, f: 1234 });
  });

  it('skips the header row of a copy with headers', () => {
    const { api, copyBlock, paste } = setup({
      contextMenu: true,
      rowData: [...rows(), { id: 4, n: 0, m: 0, f: 0, g: 0 }],
    });
    const text = copyBlock([0, 'n'], [0, 'f'], true);
    expect(text?.split('\n')[1]).toBe('1.234\t0\t1.234');
    // Header text is not a number: its row is skipped, the value row lands below it
    paste(2, 'n', text!);
    const after = api.getRowNode('4')!.data!;
    expect(after).toMatchObject({ n: 1.234, f: 1234 });
  });

  it('reads a header that looks like a number in the locale, not as written', () => {
    const { api, copyBlock, paste } = setup({
      contextMenu: true,
      rowData: [...rows(), { id: 4, n: 0, m: 0, f: 0, g: 0 }],
      columnDefs: [
        { field: 'n', dataType: 'number', headerName: '1.234' },
        { field: 'm', dataType: 'number' },
      ],
    });
    const text = copyBlock([0, 'n'], [0, 'm'], true);
    expect(text).toBe('1.234\tM\n1.234\t0');
    paste(2, 'n', text!);
    // The header was written as text, not as `String(value)`: 1234 in de-DE
    expect(api.getRowNode('3')!.data!.n).toBe(1234);
    expect(api.getRowNode('4')!.data!.n).toBe(1.234);
  });

  it('reads a copied text cell that looks like a number in the locale', () => {
    const { api, copy, paste } = setup({
      rowData: rows().map((r) => ({ ...r, s: '1.234' })),
      columnDefs: [
        { field: 'n', dataType: 'number' },
        { field: 'm', dataType: 'number' },
        // A text column: its string `1.234` means 1234 to a German reader
        { field: 's' },
      ],
    });
    const text = copy(0, 's');
    expect(text).toBe('1.234');
    paste(0, 'm', text!);
    expect(api.getRowNode('1')!.data!.m).toBe(1234);
  });

  it('decides per cell in a copied block: numbers as written, number-like text in the locale', () => {
    const { api, copyBlock, paste } = setup({
      rowData: rows().map((r) => ({ ...r, s: '1.234' })),
      columnDefs: [
        { field: 's' },
        { field: 'n', dataType: 'number' },
        { field: 'm', dataType: 'number' },
      ],
    });
    const text = copyBlock([0, 's'], [0, 'n']);
    expect(text).toBe('1.234\t1.234');
    // The text cell lands in n, the number cell in m
    paste(1, 'n', text!);
    expect(api.getRowNode('2')!.data).toMatchObject({ n: 1234, m: 1.234 });
  });

  it('fills a selected block with a copied single value read JS-style', () => {
    const { data, api, copy, cell } = setup();
    const text = copy(0, 'n');
    api.setCellRange({ startRowIndex: 1, endRowIndex: 2, startColId: 'm', endColId: 'm' });
    const target = cell(1, 'm');
    target.focus();
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text } });
    target.dispatchEvent(ev);
    expect(data[1]!.m).toBe(1.234);
    expect(data[2]!.m).toBe(1.234);
  });
});

describe('thousands grouping needs an integer part of 1 to 3 digits', () => {
  it('reads a lone separator after 4+ digits as decimal', () => {
    expect(parsePastedNumber('1234.567', 'de-DE')).toBe(1234.567);
    expect(parseLocaleNumber('12345,678', 'en-US')).toBe(12345.678);
  });

  it('keeps grouping after 1 to 3 digits and decimal after zeros', () => {
    expect(parsePastedNumber('1.500', 'de-DE')).toBe(1500);
    expect(parseLocaleNumber('123.456', 'de-DE')).toBe(123456);
    expect(parseLocaleNumber('0,500', 'en-US')).toBe(0.5);
    expect(parsePastedNumber('0,500', 'de-DE')).toBe(0.5);
  });
});
