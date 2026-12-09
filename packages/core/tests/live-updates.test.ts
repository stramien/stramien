import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Row = { id: number; name: string; team?: string; seen?: number; n?: number };

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const { el, api } = mountGrid<Row>({
    columnDefs: [{ field: 'name' }, { field: 'n' }],
    rowData: [
      { id: 1, name: 'one', n: 1 },
      { id: 2, name: 'two', n: 2 },
    ],
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const cell = (id: number | string, col: string) =>
    el.querySelector<HTMLElement>(`.st-row[data-st-row-id="${id}"] [data-st-col-id="${col}"]`)!;
  const names = () => api.getDisplayedRows().map((r) => r.data.name);
  return { el, api, cell, names };
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('dates in change detection', () => {
  const columnDefs: GridOptions<Row>['columnDefs'] = [
    { field: 'name' },
    // A new Date on every call, as many value getters do
    { colId: 'when', valueGetter: ({ data }) => new Date(data.seen!), dataType: 'date' },
  ];

  it('treats new Date objects with the same time as unchanged', () => {
    const { el, api } = setup({
      columnDefs,
      enableCellChangeFlash: true,
      rowData: [{ id: 1, name: 'a', seen: 1000 }],
    });
    api.setRowData([{ id: 1, name: 'a', seen: 1000 }]);
    expect(el.querySelectorAll('[class*="st-cell-flash"]')).toHaveLength(0);
    api.setRowData([{ id: 1, name: 'a', seen: 5000 }]);
    expect(el.querySelector('[data-st-col-id="when"].st-cell-flash-up')).not.toBeNull();
  });
});

describe('applyTransactionAsync', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  it('applies the queued transactions together after the wait', () => {
    const { api, cell, names } = setup();
    const apply = vi.spyOn(api, 'applyTransaction');
    api.applyTransactionAsync({ update: [{ id: 1, name: 'one', n: 10 }] });
    api.applyTransactionAsync({ update: [{ id: 1, name: 'one', n: 11 }] });
    api.applyTransactionAsync({ add: [{ id: 3, name: 'three', n: 3 }] });
    expect(names()).toEqual(['one', 'two']);
    vi.advanceTimersByTime(49);
    expect(apply).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(names()).toEqual(['one', 'two', 'three']);
    expect(cell(1, 'n').textContent).toBe('11');
  });

  it('merges the changes of one row: last update wins, add then remove cancel out', () => {
    const { api, names } = setup();
    const apply = vi.spyOn(api, 'applyTransaction');
    api.applyTransactionAsync({ add: [{ id: 3, name: 'three' }] });
    api.applyTransactionAsync({ update: [{ id: 3, name: 'three!' }] });
    api.applyTransactionAsync({ remove: [{ id: 2, name: 'two' }] });
    api.applyTransactionAsync({ add: [{ id: 2, name: 'two again' }] });
    api.applyTransactionAsync({ add: [{ id: 4, name: 'four' }] });
    api.applyTransactionAsync({ remove: [{ id: 4, name: 'four' }] });
    api.flushAsyncTransactions();
    const tx = apply.mock.calls[0]![0];
    expect(tx.add?.map((r) => r.name)).toEqual(['three!']);
    expect(tx.update?.map((r) => r.name)).toEqual(['two again']);
    expect(tx.remove).toEqual([]);
    expect(names()).toEqual(['one', 'two again', 'three!']);
  });

  it('gives every callback the result of its batch', () => {
    const { api } = setup();
    const results: number[] = [];
    api.applyTransactionAsync({ update: [{ id: 1, name: 'x' }] }, (r) =>
      results.push(r.update.length),
    );
    api.applyTransactionAsync({ update: [{ id: 2, name: 'y' }] }, (r) =>
      results.push(r.update.length),
    );
    vi.runAllTimers();
    expect(results).toEqual([2, 2]);
  });

  it('applies them one by one without getRowId', () => {
    const rows = [{ id: 1, name: 'one' }];
    const { api, names } = setup({ rowData: rows, getRowId: undefined });
    const apply = vi.spyOn(api, 'applyTransaction');
    api.applyTransactionAsync({ add: [{ id: 2, name: 'two' }] });
    api.applyTransactionAsync({ remove: [rows[0]!] });
    vi.runAllTimers();
    expect(apply).toHaveBeenCalledTimes(2);
    expect(names()).toEqual(['two']);
  });

  it('waits asyncTransactionWaitMillis', () => {
    const { api, names } = setup({ asyncTransactionWaitMillis: 3000 });
    api.applyTransactionAsync({ add: [{ id: 3, name: 'three' }] });
    vi.advanceTimersByTime(2999);
    expect(names()).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(names()).toHaveLength(3);
  });

  it('holds the queue while the page is hidden', () => {
    const { api, names } = setup();
    try {
      setVisibility('hidden');
      api.applyTransactionAsync({ add: [{ id: 3, name: 'three' }] });
      vi.advanceTimersByTime(10_000);
      expect(names()).toHaveLength(2);
      setVisibility('visible');
      expect(names()).toHaveLength(3);
    } finally {
      setVisibility('visible');
    }
  });

  it('is dropped by new row data and by destroy', () => {
    const { api, names } = setup();
    api.applyTransactionAsync({ add: [{ id: 3, name: 'three' }] });
    api.setRowData([{ id: 9, name: 'nine' }]);
    vi.runAllTimers();
    expect(names()).toEqual(['nine']);
    api.applyTransactionAsync({ add: [{ id: 3, name: 'three' }] });
    api.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('getRowHref', () => {
  const href = ({ data }: { data: Row }) => `/devices/${data.id}`;

  it('shows the first column as a real link', () => {
    const { cell } = setup({ getRowHref: href });
    const link = cell(1, 'name').querySelector('a.st-row-link') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/devices/1');
    expect(link.textContent).toBe('one');
    expect(link.tabIndex).toBe(-1);
    expect(cell(1, 'n').querySelector('a')).toBeNull();
  });

  it('leaves rows without a URL, and group rows, without a link', () => {
    const { el, cell } = setup({
      getRowHref: ({ data }) => (data.id === 1 ? '/devices/1' : null),
    });
    expect(cell(2, 'name').querySelector('a')).toBeNull();
    const grouped = setup({
      rowData: [
        { id: 1, name: 'one', team: 'A' },
        { id: 2, name: 'two', team: 'A' },
      ],
      columnDefs: [{ field: 'team', rowGroup: true }, { field: 'name' }],
      groupDefaultExpanded: 1,
      getRowHref: href,
    });
    const groupRow = grouped.el.querySelector('.st-body-center-inner .st-row-tree-group');
    expect(groupRow?.querySelector('a')).toBeNull();
    expect(grouped.cell(1, 'name').querySelector('a.st-row-link')).not.toBeNull();
    void el;
  });

  it('opens the row in a new tab on middle-click or Ctrl/Cmd-click elsewhere on the row', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { api, cell } = setup({ getRowHref: href, rowSelection: 'multiple' });
    cell(2, 'n').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(open).toHaveBeenLastCalledWith('/devices/2', '_blank', 'noopener');
    cell(1, 'n').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    expect(open).toHaveBeenLastCalledWith('/devices/1', '_blank', 'noopener');
    // The modified click opened the link instead of selecting the row
    expect(api.getSelectedRows()).toHaveLength(0);
    cell(1, 'n').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('leaves clicks on the link itself to the browser', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { cell } = setup({ getRowHref: href });
    const link = cell(1, 'name').querySelector('a')!;
    link.addEventListener('click', (e) => e.preventDefault());
    link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true, cancelable: true }));
    expect(open).not.toHaveBeenCalled();
  });

  it('follows the link on Enter, so onCellClicked can route it', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const routed: string[] = [];
    const { cell } = setup({
      getRowHref: href,
      onCellClicked: ({ event, data }) => {
        event.preventDefault();
        routed.push(`/devices/${data.id}`);
      },
    });
    const c = cell(2, 'name');
    c.focus();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(routed).toEqual(['/devices/2']);
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(open).toHaveBeenLastCalledWith('/devices/2', '_blank', 'noopener');
  });

  it('edits instead on Enter when the link cell is editable', () => {
    const { el, api, cell } = setup({
      getRowHref: href,
      defaultColDef: { editable: true },
    });
    const c = cell(1, 'name');
    c.focus();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(el.querySelector('.st-cell-editor-input')).not.toBeNull();
    api.stopEditing(true);
  });
});
