import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FilterModel, ResolvedColDef } from '../src/api/types.js';
import type { ColumnZones } from '../src/columns/column-controller.js';
import type { LocaleTextKey } from '../src/i18n/locale-text.js';
import {
  FloatingFilterRow,
  type FloatingFilterRowDeps,
} from '../src/renderer/floating-filter-row.js';

/** FloatingFilterRow on its own, with stub deps: no grid, no createGrid. */

type Row = { country: string; sport: string; gold: number };

afterEach(() => {
  vi.useRealTimers();
});

function col(
  colId: string,
  extra: Partial<ResolvedColDef<Row, unknown>> = {},
): ResolvedColDef<Row, unknown> {
  return {
    colId,
    field: colId,
    headerName: colId,
    pinned: null,
    width: 100,
    ...extra,
  } as ResolvedColDef<Row, unknown>;
}

function setup(cols: ResolvedColDef<Row, unknown>[], filterModel: FilterModel = {}) {
  const div = () => document.createElement('div');
  const els = { rootEl: div(), leftEl: div(), centerInnerEl: div(), rightEl: div() };
  els.rootEl.hidden = true;
  const state = { filterModel };
  const deps: FloatingFilterRowDeps<Row> = {
    ...els,
    getHeaderGroupRowCount: () => 1,
    updateAriaRowCount: vi.fn(),
    openFilterPopover: vi.fn(),
    getDisplayedColumnsFlat: () => cols,
    getColumnsByZone: () => ({ left: [], center: cols, right: [] }) as unknown as ColumnZones<Row>,
    getFilterModel: () => state.filterModel,
    onColumnFilterChange: vi.fn(),
    getLocale: () => 'en-US',
    translate: (key: LocaleTextKey) => key,
    getAllColumns: () => cols,
    getDistinctValues: () => ['France', 'Norway'],
  };
  const ctx = {
    t: (key: LocaleTextKey) => key,
    signal: new AbortController().signal,
    setValueLabel: (_col: ResolvedColDef<Row, unknown> | undefined, key: string) => key,
  };
  const row = new FloatingFilterRow<Row>(ctx, deps);
  return { els, deps, state, row };
}

describe('FloatingFilterRow', () => {
  it('stays hidden and counts no row without floating filters', () => {
    const { els, deps, row } = setup([col('country', { filter: 'text' })]);
    row.render();
    expect(els.rootEl.hidden).toBe(true);
    expect(row.rowCount).toBe(0);
    expect(deps.updateAriaRowCount).not.toHaveBeenCalled();
  });

  it('builds a control per floating column and a summary cell for the others', () => {
    const cols = [
      col('country', { filter: 'set', floatingFilter: true }),
      col('sport', { filter: 'text', floatingFilter: true }),
      col('gold', { filter: 'number' }),
    ];
    const { els, deps, row } = setup(cols, {
      gold: { filterType: 'number', operator: 'greaterThan', value: 5 },
    });
    row.render();
    expect(els.rootEl.hidden).toBe(false);
    expect(row.rowCount).toBe(1);
    expect(deps.updateAriaRowCount).toHaveBeenCalledTimes(1);
    expect(els.rootEl.getAttribute('aria-rowindex')).toBe('3');
    expect(row.controlFor('country')).toBeInstanceOf(HTMLSelectElement);
    expect(row.controlFor('sport')).toBeInstanceOf(HTMLInputElement);
    expect(row.controlFor('gold')).toBeUndefined();
    expect(els.centerInnerEl.children).toHaveLength(3);
    expect(els.centerInnerEl.querySelector('.st-floating-summary')).not.toBeNull();
    const options = [...(row.controlFor('country') as HTMLSelectElement).options];
    expect(options.map((o) => o.value)).toEqual(['', 'France', 'Norway']);
  });

  it('keeps the same controls when the layout did not change', () => {
    const { row } = setup([col('sport', { filter: 'text', floatingFilter: true })]);
    row.render();
    const input = row.controlFor('sport');
    row.render();
    expect(row.controlFor('sport')).toBe(input);
  });

  it('commits typed text after the debounce, and destroy() drops a pending one', () => {
    vi.useFakeTimers();
    const { deps, row } = setup([col('sport', { filter: 'text', floatingFilter: true })]);
    row.render();
    const input = row.controlFor('sport') as HTMLInputElement;
    input.value = 'ski';
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(150);
    expect(deps.onColumnFilterChange).toHaveBeenCalledWith('sport', {
      filterType: 'text',
      operator: 'contains',
      value: 'ski',
    });

    input.value = 'golf';
    input.dispatchEvent(new Event('input'));
    row.destroy();
    vi.advanceTimersByTime(150);
    expect(deps.onColumnFilterChange).toHaveBeenCalledTimes(1);
  });
});
