import { describe, expect, it } from 'vitest';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Row = { id: number; region: string; q1: number; q2: number; note: string };

const rows = (): Row[] => [
  { id: 1, region: 'North', q1: 100, q2: 10, note: 'a' },
  { id: 2, region: 'South', q1: 250, q2: 20, note: '' },
  { id: 3, region: 'East', q1: 50, q2: 30, note: 'c' },
];

const euro = ({ value }: { value: unknown }) => (value == null ? '' : `€${value}`);

const frame = () => new Promise((r) => setTimeout(r, 40));

function setup(options: Partial<GridOptions<Row>> = {}) {
  const { el, api } = mountGrid<Row>({
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    cellSelection: true,
    columnDefs: [
      { field: 'region' },
      { field: 'q1', dataType: 'number', valueFormatter: euro },
      { field: 'q2', dataType: 'number', valueFormatter: euro },
      { field: 'note' },
    ],
    ...options,
  });
  const bar = () => el.querySelector<HTMLElement>('.st-range-summary');
  const barText = () =>
    [...(bar()?.querySelectorAll('.st-range-summary-item') ?? [])].map((i) => i.textContent);
  return { el, api, bar, barText };
}

describe('selected cells summary', () => {
  it('sums one column, formatted like its cells', async () => {
    const { api, barText } = setup();
    api.setCellRange({ startRowIndex: 0, endRowIndex: 2, startColId: 'q1', endColId: 'q1' });
    await frame();
    expect(api.getCellRangeSummary()).toMatchObject({
      count: 3,
      numberCount: 3,
      sum: 400,
      min: 50,
      max: 250,
      formatted: { sum: '€400', min: '€50', max: '€250' },
    });
    expect(barText()).toEqual(['Sum€400', 'Avg€133.33', 'Min€50', 'Max€250', 'Count3']);
  });

  it('counts text cells too, and sums only numbers across columns', async () => {
    const { api, barText } = setup();
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'region', endColId: 'note' });
    await frame();
    const s = api.getCellRangeSummary()!;
    expect(s.count).toBe(7); // the empty note is not counted
    expect(s.numberCount).toBe(4);
    expect(s.sum).toBe(380);
    // Two columns share the formatter: the totals use it
    expect(s.formatted.sum).toBe('€380');
    expect(barText().at(-1)).toBe('Count7');
  });

  it('shows only a count for text, and hides for one cell or no selection', async () => {
    const { api, bar, barText } = setup();
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 2,
      startColId: 'region',
      endColId: 'region',
    });
    await frame();
    expect(barText()).toEqual(['Count3']);
    api.setCellRange({
      startRowIndex: 0,
      endRowIndex: 0,
      startColId: 'region',
      endColId: 'region',
    });
    await frame();
    expect(api.getCellRangeSummary()).toBeNull();
    expect(bar()!.hidden).toBe(true);
    api.setCellRange(null);
    await frame();
    expect(bar()!.hidden).toBe(true);
  });

  it('can be turned off, while the API still answers', async () => {
    const { api, bar } = setup({ cellSelectionSummary: false });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 2, startColId: 'q1', endColId: 'q2' });
    await frame();
    expect(bar()).toBeNull();
    expect(api.getCellRangeSummary()!.sum).toBe(460);
  });
});
