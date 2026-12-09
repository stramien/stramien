import { afterEach, describe, expect, it } from 'vitest';
import { actionsColumn, type ComponentMountAdapter, createGrid } from '../src/index.js';
import { devices, grid } from './fixtures/device-tree.js';
import { GROUPED_COLS, makeHost, STAFF, type Staff } from './fixtures/staff.js';

interface Row {
  id: number;
  name: string;
  qty: number;
  price: number;
  locked: boolean;
}

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

const rows = (): Row[] => [
  { id: 1, name: 'a', qty: 2, price: 10, locked: false },
  { id: 2, name: 'b', qty: 3, price: 5, locked: false },
];

const cellText = (el: HTMLElement, rowId: string, colId: string) =>
  el
    .querySelector(
      `.st-body-viewport .st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
    )
    ?.textContent?.trim();

function bodyCell(el: HTMLElement, rowId: string, colId: string): HTMLElement {
  return el.querySelector(
    `.st-row[data-st-row-id="${rowId}"] .st-cell[data-st-col-id="${colId}"]`,
  ) as HTMLElement;
}

describe('cells that read other fields of their row', () => {
  it('re-render on a live update that only changes another field', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'name' },
        // No field: an actions-style column whose output depends on data.locked
        { colId: 'state', cellRenderer: ({ data }) => (data.locked ? 'locked' : 'open') },
        {
          colId: 'total',
          valueGetter: ({ data }) => data.qty * data.price,
        },
      ],
    });
    expect(cellText(el, '1', 'state')).toBe('open');

    api.applyTransaction({ update: [{ id: 1, name: 'a', qty: 2, price: 10, locked: true }] });
    expect(cellText(el, '1', 'state')).toBe('locked');
    expect(cellText(el, '2', 'state')).toBe('open');
    api.destroy();
  });

  it('re-render a value-getter column after an edit of a field it reads', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'qty', editable: true, cellEditor: 'number' },
        { colId: 'total', valueGetter: ({ data }) => data.qty * data.price },
      ],
    });
    expect(cellText(el, '1', 'total')).toBe('20');

    api.startEditingCell({ rowId: '1', colId: 'qty' });
    const input = el.querySelector('.st-cell-editor-input') as HTMLInputElement;
    input.value = '5';
    api.stopEditing();
    expect(cellText(el, '1', 'qty')).toBe('5');
    expect(cellText(el, '1', 'total')).toBe('50');
    api.destroy();
  });

  it('refresh the editable state when an editable callback depends on another field', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name', editable: ({ data }) => !data.locked }],
    });
    const cell = () =>
      el.querySelector(
        '.st-body-viewport .st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]',
      ) as HTMLElement;
    expect(cell().classList.contains('st-cell-editable')).toBe(true);

    api.applyTransaction({ update: [{ ...rows()[0]!, locked: true }] });
    expect(cell().classList.contains('st-cell-editable')).toBe(false);
    cell().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.querySelector('.st-cell-editor-input')).toBeNull();

    api.applyTransaction({ update: [{ ...rows()[0]!, locked: false }] });
    expect(cell().classList.contains('st-cell-editable')).toBe(true);
    cell().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.querySelector('.st-cell-editor-input')).not.toBeNull();
    api.destroy();
  });

  it('update framework cells in place instead of remounting them', () => {
    const mounted: string[] = [];
    const destroyed: string[] = [];
    const updates: unknown[] = [];
    const adapter: ComponentMountAdapter = {
      canMount: (r) => r === 'fw',
      mount: (container, _r, params) => {
        const id = `${params.node.id}`;
        mounted.push(id);
        container.textContent = String((params.data as Row).locked);
        return {
          update: (p) => {
            updates.push((p.data as Row).locked);
            container.textContent = String((p.data as Row).locked);
          },
          destroy: () => destroyed.push(id),
        };
      },
    };
    const el2 = host();
    const api2 = createGrid<Row>(el2, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name', cellRenderer: 'fw' as never }],
      componentMountAdapter: adapter,
    });
    expect(mounted).toContain('1');
    const before = mounted.length;

    api2.applyTransaction({ update: [{ ...rows()[0]!, locked: true }] });
    expect(updates).toEqual([true]);
    expect(mounted.length).toBe(before);
    expect(destroyed).not.toContain('1');
    expect(cellText(el2, '1', 'name')).toBe('true');
    api2.destroy();
  });
});

describe('cellClass', () => {
  it('removes classes that no longer apply after a live update', () => {
    const el = host();
    const api = createGrid<{ id: number; v: number }>(el, {
      columnDefs: [
        { field: 'id' },
        { field: 'v', cellClass: (p) => (Number(p.value) < 0 ? 'neg' : '') },
      ],
      rowData: [{ id: 1, v: -5 }],
      getRowId: ({ data }) => String(data.id),
    });
    expect(bodyCell(el, '1', 'v').classList.contains('neg')).toBe(true);
    api.applyTransaction({ update: [{ id: 1, v: 7 }] });
    expect(bodyCell(el, '1', 'v').classList.contains('neg')).toBe(false);
    api.destroy();
  });
});

describe('actionsColumn', () => {
  const makeGrid = (onDelete: (data: Row) => void) => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [
        { field: 'name' },
        actionsColumn<Row>({
          actions: [
            { id: 'view', label: 'View', disabled: true, onClick: () => {} },
            { id: 'edit', label: 'Edit', onClick: () => {} },
            {
              id: 'delete',
              label: 'Delete',
              disabled: ({ data }) => data.locked,
              onClick: ({ data }) => onDelete(data),
            },
          ],
        }),
      ],
    });
    const button = (rowId: string, id: string) =>
      el.querySelector<HTMLButtonElement>(
        `.st-body-viewport .st-row[data-st-row-id="${rowId}"] [data-st-action="${id}"]`,
      )!;
    return { el, api, button };
  };

  it('updates disabled state and click data when the row changes', () => {
    const deleted: Row[] = [];
    const { api, button } = makeGrid((d) => deleted.push(d));
    expect(button('1', 'delete').disabled).toBe(false);

    api.applyTransaction({ update: [{ ...rows()[0]!, name: 'renamed' }] });
    button('1', 'delete').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(deleted[0]?.name).toBe('renamed');

    api.applyTransaction({ update: [{ ...rows()[0]!, locked: true }] });
    expect(button('1', 'delete').disabled).toBe(true);
    api.destroy();
  });

  it('keeps keyboard focus on an action button when its row updates', () => {
    const { api, button } = makeGrid(() => {});
    button('1', 'edit').focus();
    api.applyTransaction({ update: [{ ...rows()[0]!, name: 'renamed' }] });
    expect(document.activeElement).toBe(button('1', 'edit'));
    // The focused button became disabled: focus falls back to the cell
    button('1', 'delete').focus();
    api.applyTransaction({ update: [{ ...rows()[0]!, locked: true }] });
    expect(document.activeElement).toBe(button('1', 'delete').closest('.st-cell'));
    api.destroy();
  });

  it('reaches the buttons from the keyboard: Enter, arrows and Escape', () => {
    const { el, api, button } = makeGrid(() => {});
    const cell = button('1', 'edit').closest('.st-cell') as HTMLElement;
    expect(button('1', 'edit').tabIndex).toBe(-1);
    cell.focus();
    const key = (target: HTMLElement, k: string) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }),
      );

    key(cell, 'Enter');
    // 'view' is disabled, so the first enabled button gets focus
    expect(document.activeElement).toBe(button('1', 'edit'));
    key(button('1', 'edit'), 'ArrowRight');
    expect(document.activeElement).toBe(button('1', 'delete'));
    key(button('1', 'delete'), 'ArrowLeft');
    expect(document.activeElement).toBe(button('1', 'edit'));
    key(button('1', 'edit'), 'Escape');
    expect(document.activeElement).toBe(cell);
    expect(el.querySelector('.st-cell-editor-input')).toBeNull();
    api.destroy();
  });
});

describe('cellSubtitle', () => {
  it('renders muted next to the value with a full-text tooltip', () => {
    const { api, cell } = grid();
    const c = cell('d1', 'name')!;
    expect(c.querySelector('.st-cell-value')!.textContent).toBe('Pixel 8a');
    expect(c.querySelector('.st-cell-subtitle')!.textContent).toBe('mdm:pixel-01');
    expect(c.querySelector<HTMLElement>('.st-cell-text')!.title).toBe('Pixel 8a · mdm:pixel-01');
    api.destroy();
  });

  it('takes part in the quick filter and the text filter, not in set filters or CSV', () => {
    const { api } = grid({ treeData: false });
    api.setQuickFilter('tab-02');
    expect(api.getFilteredRowCount()).toBe(1);
    api.setQuickFilter('');
    api.setColumnFilter('name', { filterType: 'text', operator: 'contains', value: 'rug-03' });
    expect(api.getFilteredRowCount()).toBe(1);
    api.setColumnFilter('name', { filterType: 'text', operator: 'notContains', value: 'mdm' });
    expect(api.getFilteredRowCount()).toBe(1); // only the owner row has no ID
    api.setFilterModel({});
    expect(api.getDataAsCsv()).not.toContain('mdm:');
    api.destroy();
  });

  it('is passed to custom renderers, also after a live update', () => {
    const seen: Array<string | undefined> = [];
    const { api } = grid({
      treeData: false,
      columnDefs: [
        {
          field: 'name',
          cellSubtitle: ({ data }) => data.devId,
          cellRenderer: (p) => {
            seen.push(p.subtitle);
            return `${p.value}`;
          },
        },
      ],
    });
    expect(seen).toContain('mdm:pixel-01');
    seen.length = 0;
    api.applyTransaction({ update: [{ ...devices()[1]!, devId: 'mdm:pixel-99' }] });
    expect(seen).toEqual(['mdm:pixel-99']);
    api.destroy();
  });

  it('can go below the value', () => {
    const { api, cell } = grid({
      columnDefs: [
        { field: 'name', cellSubtitle: ({ data }) => data.devId, cellSubtitlePosition: 'below' },
      ],
    });
    expect(cell('d1', 'name')!.querySelector('.st-cell-text-stacked')).not.toBeNull();
    api.destroy();
  });
});

describe('wrapText and autoHeight', () => {
  it('applies text wrapping and auto-height classes across rows and cells', () => {
    const el = makeHost();
    const api = createGrid<Staff>(el, {
      rowData: STAFF,
      columnDefs: GROUPED_COLS,
      getRowId: ({ data }) => String(data.id),
    });

    const rows = el.querySelectorAll('.st-body-center .st-row');
    expect(rows.length).toBe(3);
    for (const r of rows) {
      expect(r.classList.contains('st-row-auto-height')).toBe(true);
    }

    const notesCell = el.querySelector('.st-cell[data-st-col-id="notes"]')!;
    const deptCell = el.querySelector('.st-cell[data-st-col-id="dept"]')!;
    expect(notesCell.classList.contains('st-cell-wrap')).toBe(true);
    expect(deptCell.classList.contains('st-cell-wrap')).toBe(false);

    api.destroy();
  });
});
