import { afterEach, describe, expect, it, vi } from 'vitest';
import { findIndexOf, findMatchAt, findTextRanges } from '../src/core/find.js';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; city: string; age: number };

const ROWS: Row[] = [
  { id: 1, name: 'Anna Andersson', city: 'Århus', age: 31 },
  { id: 2, name: 'Bram', city: 'Arnhem', age: 42 },
  { id: 3, name: 'Chen', city: 'Berlin', age: 27 },
  { id: 4, name: 'Dewi', city: 'Amsterdam', age: 35 },
];

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: ROWS.map((r) => ({ ...r })),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'name' }, { field: 'city' }, { field: 'age', dataType: 'number' }],
    ...options,
  });
  return { el, api };
}

const active = (api: GridApi<Row>) => {
  const m = api.findGetActiveMatch();
  return m ? `${m.node.id}:${m.colId}:${m.numInMatch}/${m.matchNumber}` : null;
};

describe('findTextRanges', () => {
  it('ignores case and accents, and maps back to the original text', () => {
    expect(findTextRanges('Århus and arhus', 'ARH')).toEqual([
      [0, 3],
      [10, 13],
    ]);
    // A decomposed accent (two code units) still maps to whole characters
    expect(findTextRanges('Café cafe', 'café')).toEqual([
      [0, 5],
      [6, 10],
    ]);
    expect(findTextRanges('aaaa', 'aa')).toEqual([
      [0, 2],
      [2, 4],
    ]);
    expect(findTextRanges('abc', '  ')).toEqual([]);
  });

  it('turns global positions into cells and back', () => {
    const cells = [
      { rowId: '1', colId: 'a', count: 2 },
      { rowId: '2', colId: 'b', count: 1 },
    ];
    expect(findMatchAt(cells, 1)).toEqual({ rowId: '1', colId: 'a', occurrence: 1 });
    expect(findMatchAt(cells, 2)).toEqual({ rowId: '2', colId: 'b', occurrence: 0 });
    expect(findMatchAt(cells, 3)).toBeNull();
    expect(findIndexOf(cells, { rowId: '2', colId: 'b', occurrence: 0 })).toBe(2);
    expect(findIndexOf(cells, { rowId: '2', colId: 'b', occurrence: 1 })).toBe(-1);
  });
});

describe('find', () => {
  it('counts matches in display order and steps through them, wrapping', () => {
    const changed = vi.fn();
    const { el, api } = setup({ findSearchValue: 'an', onFindChanged: changed });
    // Twice in "Anna Andersson", nowhere else
    expect(api.findGetTotalMatches()).toBe(2);
    expect(active(api)).toBe('1:name:1/1');
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ findSearchValue: 'an', totalMatches: 2 }),
    );
    api.findNext();
    expect(active(api)).toBe('1:name:2/2');
    api.findNext();
    expect(active(api)).toBe('1:name:1/1');
    api.findPrevious();
    expect(active(api)).toBe('1:name:2/2');

    api.updateOptions({ findSearchValue: 'ar' });
    // Århus (accent ignored), Arnhem
    expect(api.findGetTotalMatches()).toBe(2);
    expect(active(api)).toBe('1:city:1/1');
    const cell = el.querySelector<HTMLElement>(
      '.st-cell[data-st-row-index="1"][data-st-col-id="city"]',
    )!;
    expect(cell.classList.contains('st-find-match')).toBe(true);
    expect(cell.classList.contains('st-find-active')).toBe(false);
    api.findGoTo(2);
    expect(active(api)).toBe('2:city:1/2');
    expect(cell.classList.contains('st-find-active')).toBe(true);
    api.findClearActive();
    expect(api.findGetActiveMatch()).toBeUndefined();
    expect(cell.classList.contains('st-find-match')).toBe(true);
    expect(cell.classList.contains('st-find-active')).toBe(false);

    api.updateOptions({ findSearchValue: '' });
    expect(api.findGetTotalMatches()).toBe(0);
    expect(el.querySelector('.st-find-match')).toBeNull();
  });

  it('follows sorting, filtering and data changes without filtering rows', () => {
    const { api } = setup({ findSearchValue: 'e' });
    expect(api.getDisplayedRows()).toHaveLength(4);
    // Andersson, Arnhem, Chen, Berlin, Dewi, Amsterdam
    expect(api.findGetTotalMatches()).toBe(6);
    api.setSortModel([{ colId: 'age', sort: 'asc' }]);
    // Chen (age 27) comes first now; the active match stays on Anna
    expect(active(api)).toBe('1:name:1/3');
    api.findGoTo(1);
    expect(active(api)).toBe('3:name:1/1');
    api.setQuickFilter('berlin');
    expect(api.findGetTotalMatches()).toBe(2);
    api.setQuickFilter('');
    api.applyTransaction({ update: [{ id: 3, name: 'Chen', city: 'Berlin', age: 27 }] });
    expect(api.findGetTotalMatches()).toBe(6);
    // The active match survives when it still exists
    api.findGoTo(3);
    const before = active(api);
    api.applyTransaction({ update: [{ id: 2, name: 'Bram', city: 'Arnhem', age: 43 }] });
    expect(active(api)).toBe(before);
  });

  it('follows collapsed groups, hidden columns, edits and pages', () => {
    const { api } = setup({
      findSearchValue: 'a',
      columnDefs: [
        { field: 'city', rowGroup: true },
        { field: 'name', editable: true },
        { field: 'age', dataType: 'number' },
      ],
      groupDefaultExpanded: 1,
    });
    const all = api.findGetTotalMatches();
    expect(all).toBeGreaterThan(0);
    const amsterdam = api
      .getDisplayedRows()
      .find((n) => n.isGroupRow && n.treeGroupKey === 'Amsterdam')!;
    expect(amsterdam).toBeDefined();
    const arnhem = api.getDisplayedRows().find((n) => n.isGroupRow && n.treeGroupKey === 'Arnhem')!;
    api.setTreeNodeExpanded(arnhem.id, false);
    // Matches inside a collapsed group still count
    expect(api.findGetTotalMatches()).toBe(all);
    api.setTreeNodeExpanded(arnhem.id, true);
    expect(api.findGetTotalMatches()).toBe(all);

    api.setColumnVisible('name', false);
    // Anna Andersson (3) and Bram (1) go; the group names move to the next column
    expect(api.findGetTotalMatches()).toBe(all - 4);
    api.setColumnVisible('name', true);
    expect(api.findGetTotalMatches()).toBe(all);

    api.startEditingCell({ rowId: '3', colId: 'name' });
    const input = document.querySelector<HTMLInputElement>('.st-cell-editor-input')!;
    input.value = 'Chana';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(api.getRowNode('3')?.data.name).toBe('Chana');
    expect(api.findGetTotalMatches()).toBe(all + 2);
    api.undoCellEditing();
    expect(api.findGetTotalMatches()).toBe(all);
  });

  it('moves to the page of a match', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      id: i + 1,
      name: i === 10 ? 'Zed' : `P${i + 1}`,
      city: 'x',
      age: 1,
    }));
    const { api } = setup({
      rowData: rows,
      pagination: true,
      paginationPageSize: 5,
      findSearchValue: 'zed',
    });
    expect(api.findGetTotalMatches()).toBe(1);
    expect(api.getPaginationState().currentPage).toBe(2);
  });

  it('skips utility columns and the cells a span covers', () => {
    const { api } = setup({
      rowNumbers: true,
      findSearchValue: '1',
      columnDefs: [
        { field: 'name', colSpan: ({ data }) => (data.id === 2 ? 3 : 1) },
        { field: 'city' },
        { field: 'age', dataType: 'number' },
      ],
      rowData: ROWS.map((r) => ({ ...r, age: r.id === 2 ? 41 : r.age })),
    });
    // Row numbers 1 and the covered 41 don't count; 31 does
    expect(api.findGetTotalMatches()).toBe(1);
    expect(active(api)).toBe('1:age:1/1');
  });

  it('has a toolbar box with a count and buttons', () => {
    vi.useFakeTimers();
    try {
      const { el, api } = setup({ find: true });
      const input = el.querySelector<HTMLInputElement>('.st-find-input')!;
      const count = el.querySelector<HTMLElement>('.st-find-count')!;
      expect(el.querySelector<HTMLElement>('.st-find-box')!.hidden).toBe(false);
      input.value = 'r';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      vi.advanceTimersByTime(200);
      // Andersson, Århus, Bram, Arnhem, Berlin, Amsterdam
      expect(api.findGetTotalMatches()).toBe(6);
      expect(count.textContent).toBe('1 of 6');
      el.querySelector<HTMLButtonElement>('.st-find-next')!.click();
      expect(count.textContent).toBe('2 of 6');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
      expect(count.textContent).toBe('1 of 6');
      input.value = 'zzz';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(count.textContent).toBe('No matches');
      expect(el.querySelector<HTMLButtonElement>('.st-find-next')!.disabled).toBe(true);
      // An update that passes the same findSearchValue keeps what was typed
      api.updateOptions({ findSearchValue: undefined, rowHeight: 40 });
      expect(input.value).toBe('zzz');
      api.updateOptions({ findSearchValue: 'bram' });
      expect(input.value).toBe('bram');
      expect(count.textContent).toBe('1 of 1');
    } finally {
      vi.useRealTimers();
    }
  });
});
