import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createGrid, type GridOptions, type RowDragEndEvent } from '../src/index.js';

type Row = { id: string; team: string; n: number };

const rows = (): Row[] => [
  { id: 'a', team: 'red', n: 1 },
  { id: 'b', team: 'blue', n: 2 },
  { id: 'c', team: 'red', n: 3 },
  { id: 'd', team: 'blue', n: 4 },
  { id: 'e', team: 'red', n: 5 },
];

let hosts: HTMLElement[] = [];
let written: string[] = [];

beforeEach(() => {
  written = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        written.push(text);
        return Promise.resolve();
      },
    },
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

const flush = () => new Promise((r) => setTimeout(r, 20));

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const events: RowDragEndEvent<Row>[] = [];
  const api = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => data.id,
    copyHtml: false,
    columnDefs: [{ field: 'id' }, { field: 'team' }, { field: 'n', dataType: 'number' }],
    onRowDragEnd: (e) => events.push(e),
    ...options,
  });
  const order = () => api.getDisplayedRows().map((n) => n.id);
  const copyKey = async () => {
    const cell = el.querySelector<HTMLElement>('.st-body-viewport .st-cell[data-st-col-id="n"]')!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, metaKey: true, bubbles: true }),
    );
    await flush();
    return written.at(-1);
  };
  return { el, api, events, order, copyKey };
}

describe('managed row drag with an external filter', () => {
  const external = (): Partial<GridOptions<Row>> => ({
    columnDefs: [{ field: 'id', rowDrag: true }, { field: 'n' }],
    rowDragManaged: true,
    isExternalFilterPresent: () => true,
    doesExternalFilterPass: (node) => node.data.id !== 'b' && node.data.id !== 'c',
  });

  it('is blocked, says why, and leaves the hidden rows where they are', () => {
    const { el, api, events, order } = setup(external());
    expect(order()).toEqual(['a', 'd', 'e']);
    const grip = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="a"] .st-row-drag-handle',
    )!;
    expect(grip.getAttribute('aria-disabled')).toBe('true');
    expect(grip.title).toBe('Clear sorting, filters and grouping to move rows');

    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="a"] .st-cell[data-st-col-id="n"]',
    )!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    );
    expect(order()).toEqual(['a', 'd', 'e']);
    expect(events).toHaveLength(0);
    expect(api.getAllRows().map((n) => n.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('stays blocked while the rows the external filter hid are still hidden', () => {
    let on = true;
    const { el, order } = setup({
      ...external(),
      isExternalFilterPresent: () => on,
    });
    // The app turns its filter off but has not called onFilterChanged() yet
    on = false;
    expect(order()).toEqual(['a', 'd', 'e']);
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="a"] .st-cell[data-st-col-id="n"]',
    )!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    );
    expect(order()).toEqual(['a', 'd', 'e']);
  });

  it('marks column insights as filtered', () => {
    const { api } = setup(external());
    expect(api.getColumnInsights('n')).toMatchObject({ rowCount: 3, filtered: true });
  });
});

describe('copying selected rows', () => {
  it('copies them in the order on screen', async () => {
    const { api, order, copyKey } = setup({
      rowSelection: 'multiple',
      initialSortModel: [{ colId: 'n', sort: 'desc' }],
    });
    expect(order()).toEqual(['e', 'd', 'c', 'b', 'a']);
    api.setSelectedRows(['a', 'c', 'd']);
    expect(await copyKey()).toBe('d\tblue\t4\nc\tred\t3\na\tred\t1');
  });

  it('leaves out selected rows a filter hides', async () => {
    const { api, order, copyKey } = setup({
      rowSelection: 'multiple',
      initialSortModel: [{ colId: 'n', sort: 'desc' }],
    });
    api.setSelectedRows(['a', 'b', 'c']);
    api.setColumnFilter('team', { filterType: 'text', operator: 'equals', value: 'red' });
    expect(order()).toEqual(['e', 'c', 'a']);
    expect(api.getSelectedRows().map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(await copyKey()).toBe('c\tred\t3\na\tred\t1');
  });

  it('copies grouped rows in group order', async () => {
    const { api, copyKey } = setup({
      rowSelection: 'multiple',
      columnDefs: [
        { field: 'id' },
        { field: 'team', rowGroup: true },
        { field: 'n', dataType: 'number' },
      ],
      groupDefaultExpanded: -1,
      initialSortModel: [{ colId: 'n', sort: 'desc' }],
    });
    api.setSelectedRows(['a', 'b', 'c', 'd', 'e']);
    const text = await copyKey();
    const ids = text!.split('\n').map((line) => line.split('\t').find((v) => /^[a-e]$/.test(v)));
    // Groups in their order on screen, each group's rows sorted descending
    const shown = api
      .getDisplayedRows()
      .filter((n) => !n.isGroupRow)
      .map((n) => n.id);
    expect(ids).toEqual(shown);
    expect(shown).toHaveLength(5);
  });

  it('copies tree data rows in tree order, collapsed children included', async () => {
    type Node = { path: string[]; n: number };
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Node>(el, {
      rowData: [
        { path: ['x'], n: 1 },
        { path: ['y'], n: 2 },
        { path: ['x', 'x1'], n: 3 },
        { path: ['y', 'y1'], n: 4 },
      ],
      getRowId: ({ data }) => data.path.join('/'),
      treeData: true,
      getDataPath: (data) => data.path,
      rowSelection: 'multiple',
      copyHtml: false,
      columnDefs: [{ field: 'n', dataType: 'number' }],
      initialSortModel: [{ colId: 'n', sort: 'desc' }],
    });
    api.setSelectedRows(['x', 'x/x1', 'y', 'y/y1']);
    api.collapseAllTreeNodes();
    expect(api.getDisplayedRows().map((n) => n.id)).toEqual(['y', 'x']);
    const cell = el.querySelector<HTMLElement>('.st-body-viewport .st-cell[data-st-col-id="n"]')!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, metaKey: true, bubbles: true }),
    );
    await flush();
    // y (2) before x (1), each parent followed by its child
    expect(
      written
        .at(-1)
        ?.split('\n')
        .map((line) => line.split('\t').at(-1)),
    ).toEqual(['2', '4', '1', '3']);
  });
});
