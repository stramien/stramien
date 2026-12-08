import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridOptions } from '../src/index.js';

/**
 * A `dataType: 'number'` column without a `valueFormatter` shows its numbers in the grid's
 * `locale`. Its row group and pivot keys stay the raw number (`String(value)`), so group ids,
 * pivot column ids and saved state do not depend on the language, but the group rows and
 * pivot headers show the number as its cells do.
 */
interface Sale {
  id: string;
  g: string;
  amt: number | null;
  code: string;
}

const SALES: Sale[] = [
  { id: '1', g: 'a', amt: 1234.5, code: '007' },
  { id: '2', g: 'b', amt: 12345.678, code: '1234.5' },
  { id: '3', g: 'a', amt: 1234.5, code: '007' },
  { id: '4', g: 'b', amt: null, code: '' },
];

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function grid(options: Partial<GridOptions<Sale>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Sale>(el, {
    rowData: SALES.map((s) => ({ ...s })),
    getRowId: ({ data }) => data.id,
    columnDefs: [
      { field: 'g' },
      { field: 'amt', dataType: 'number', enableRowGroup: true, enablePivot: true },
      { field: 'code', enableRowGroup: true },
    ],
    ...options,
  });
  return { el, api };
}

const groupCells = (el: HTMLElement) =>
  [
    ...el.querySelectorAll(
      '.st-row-tree-group [data-st-col-id="__st_auto_group__"] .st-tree-content',
    ),
  ].map((c) => c.textContent?.trim());

const groupKeys = (api: ReturnType<typeof grid>['api']) =>
  api
    .getDisplayedRows()
    .filter((r) => r.isGroupRow)
    .map((r) => r.treeGroupKey);

describe('row group labels of number columns', () => {
  it('shows the locale format in a German grid and keeps the raw key', () => {
    const { el, api } = grid({ locale: 'de-DE' });
    api.setRowGroupColumns(['amt']);
    expect(groupKeys(api)).toEqual(['1234.5', '12345.678', '(Blank)']);
    expect(groupCells(el)).toEqual(['1234,5', '12.345,68', '(Blank)']);
  });

  it('shows the locale format in the default locale too', () => {
    const { el, api } = grid({ locale: 'en-US' });
    api.setRowGroupColumns(['amt']);
    expect(groupCells(el)).toEqual(['1234.5', '12,345.68', '(Blank)']);
  });

  it('keeps group ids and relabels the groups when the locale changes', () => {
    const { el, api } = grid({ locale: 'en-US' });
    api.setRowGroupColumns(['amt']);
    const ids = api
      .getDisplayedRows()
      .filter((r) => r.isGroupRow)
      .map((r) => r.id);
    api.updateOptions({ locale: 'de-DE' });
    expect(
      api
        .getDisplayedRows()
        .filter((r) => r.isGroupRow)
        .map((r) => r.id),
    ).toEqual(ids);
    expect(groupCells(el)).toEqual(['1234,5', '12.345,68', '(Blank)']);
  });

  it('finds a group by the text it shows', () => {
    const { api } = grid({ locale: 'de-DE', find: true });
    api.setRowGroupColumns(['amt']);
    api.updateOptions({ findSearchValue: '12.345,68' });
    expect(api.findGetTotalMatches()).toBeGreaterThan(0);
  });

  it('copies the group cell as it shows', () => {
    const { el, api } = grid({ locale: 'de-DE' });
    api.setRowGroupColumns(['amt']);
    const cell = (rowId: string, colId: string) =>
      [...el.querySelectorAll<HTMLElement>('.st-body-viewport .st-row')]
        .find((r) => r.dataset.stRowId === rowId)!
        .querySelector<HTMLElement>(`.st-cell[data-st-col-id="${colId}"]`)!;
    const copy = (target: HTMLElement) => {
      let copied: string | null = null;
      const writeText = vi.fn((text: string) => {
        copied = text;
        return Promise.resolve();
      });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      target.focus();
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }),
      );
      return copied as string | null;
    };
    const group = api.getDisplayedRows().find((r) => r.treeGroupKey === '12345.678')!;
    expect(copy(cell(group.id, '__st_auto_group__'))).toBe('12.345,68');
  });

  it('shows text keys of other columns as they are', () => {
    const { el, api } = grid({ locale: 'de-DE' });
    api.setRowGroupColumns(['code']);
    expect(groupCells(el)).toEqual(['007', '1234.5', '(Blank)']);
  });

  it('shows the valueFormatter text of a formatted number column', () => {
    const { el, api } = grid({
      locale: 'de-DE',
      columnDefs: [
        { field: 'g' },
        {
          field: 'amt',
          dataType: 'number',
          valueFormatter: ({ value }) => (value == null ? '' : `#${String(value)}`),
        },
      ],
    });
    api.setRowGroupColumns(['amt']);
    expect(groupKeys(api)).toEqual(['#1234.5', '#12345.678', '(Blank)']);
    expect(groupCells(el)).toEqual(['#1234.5', '#12345.678', '(Blank)']);
  });
});

describe('pivot headers of number columns', () => {
  it('shows the locale format and keeps the raw key in the column id', () => {
    const { api } = grid({
      locale: 'de-DE',
      columnDefs: [
        { field: 'g', rowGroup: true },
        { field: 'amt', dataType: 'number', pivot: true },
      ],
      pivotMode: true,
    });
    const results = api.getPivotResultColumns().filter((c) => c.pivotRole === 'result');
    expect(results.map((c) => c.headerName)).toEqual(['1234,5', '12.345,68', '(Blank)']);
    expect(results.map((c) => c.colId).join(' ')).toContain('1234.5');
    expect(results.map((c) => c.colId).join(' ')).toContain('12345.678');
  });

  it('shows the locale format in the pivot group column', () => {
    const { el } = grid({
      locale: 'de-DE',
      columnDefs: [
        { field: 'amt', dataType: 'number', rowGroup: true },
        { field: 'g', pivot: true },
      ],
      pivotMode: true,
    });
    const cells = [
      ...el.querySelectorAll(
        '.st-row-tree-group [data-st-col-id="__st_pivot_group__"] .st-tree-content',
      ),
    ].map((c) => c.textContent?.trim());
    expect(cells).toEqual(['1234,5', '12.345,68', '(Blank)']);
  });

  it('exports the pivot keys and headers as they show', () => {
    const { api } = grid({
      locale: 'de-DE',
      columnDefs: [
        { field: 'amt', dataType: 'number', rowGroup: true },
        { field: 'code', pivot: true },
      ],
      pivotMode: true,
    });
    expect(api.getDataAsCsv().split('\r\n')).toEqual([
      'Amt,007,1234.5,(Blank)',
      '"1234,5",2,,',
      '"12.345,68",,1,',
      '(Blank),,,1',
    ]);
  });
});
