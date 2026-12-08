import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionsColumn, type ComponentMountAdapter, createGrid } from '../src/index.js';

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

describe('detail panels of changed rows', () => {
  it('keep the expand/collapse buttons of updated rows', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
      masterDetail: true,
    });
    api.setRowExpanded('1', true);
    api.applyTransaction({
      update: [
        { ...rows()[0]!, name: 'x' },
        { ...rows()[1]!, name: 'y' },
      ],
    });
    expect(el.querySelectorAll('.st-body-viewport .st-detail-toggle-btn')).toHaveLength(2);
    api.destroy();
  });

  it('show the new data after a live update', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
      masterDetail: true,
      detailCellRenderer: ({ data }) => `detail ${data.name}`,
    });
    api.setRowExpanded('1', true);
    const detail = () => el.querySelector('.st-detail-row[data-st-detail-for="1"]')?.textContent;
    expect(detail()).toBe('detail a');

    api.applyTransaction({ update: [{ ...rows()[0]!, name: 'renamed' }] });
    expect(detail()).toBe('detail renamed');
    expect(el.querySelectorAll('.st-detail-row')).toHaveLength(1);
    api.destroy();
  });
});

describe('variable-height virtualization at the bottom', () => {
  it('stays at the bottom when the last rows measure taller than estimated', () => {
    const proto = HTMLElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get() {
        return this.classList?.contains('st-row') ? 80 : 0;
      },
    });
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    try {
      const el = host();
      const data = Array.from({ length: 2000 }, (_, i) => ({ id: i, text: `row ${i}` }));
      const api = createGrid(el, {
        rowData: data,
        getRowId: ({ data: d }) => String(d.id),
        rowHeight: 40,
        columnDefs: [{ field: 'text', wrapText: true, autoHeight: true }],
        virtualization: { enabled: true, overscan: 4, threshold: 50 },
      });
      const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
      Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });

      // Jump to the bottom (the grid clamps the offset to its estimated total height)
      viewport.scrollTop = 1e9;
      viewport.dispatchEvent(new Event('scroll'));

      const center = el.querySelector('.st-body-center-inner') as HTMLElement;
      const rendered = center.querySelectorAll('.st-row');
      expect(rendered[rendered.length - 1]?.getAttribute('data-st-row-id')).toBe('1999');
      // Content bottom = padTop + rendered rows (80px each); the viewport must end there
      const padTop = Number.parseFloat(center.style.paddingTop || '0');
      const contentBottom = padTop + rendered.length * 80;
      expect(viewport.scrollTop + 400).toBe(contentBottom);
      api.destroy();
    } finally {
      raf.mockRestore();
      if (original) Object.defineProperty(proto, 'offsetHeight', original);
    }
  });
});

describe('responsive pinning', () => {
  const narrow = (width: number) => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.classList?.contains('st-grid-surface') ? width : 0;
      },
    });
  };
  const restore = () =>
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 0 });

  const cols = () => [
    { field: 'id', width: 100 },
    { field: 'name', width: 150 },
    { field: 'qty', width: 150 },
  ];
  const leftHeaders = (el: HTMLElement) =>
    el.querySelectorAll('.st-header-root .st-zone-left .st-header-cell').length;

  it('re-evaluates the collapse when applyState pins a wide column', () => {
    narrow(400);
    try {
      const el = host();
      const api = createGrid<Row>(el, {
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        columnDefs: cols(),
      });
      api.applyState({
        columns: [
          { colId: 'id', width: 300, pinned: 'left', hide: false },
          { colId: 'name', width: 150, pinned: null, hide: false },
          { colId: 'qty', width: 150, pinned: null, hide: false },
        ],
      });
      // 400 - 300 < 220: the pinned column must fold into the center zone
      expect(leftHeaders(el)).toBe(0);
      expect(api.getState().columns.find((c) => c.colId === 'id')?.pinned).toBe('left');
      api.destroy();
    } finally {
      restore();
    }
  });

  it('dropping a column while collapsed reorders it without pinning it', () => {
    narrow(360);
    try {
      const el = host();
      const api = createGrid<Row>(el, {
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        columnDefs: [{ field: 'id', width: 200, pinned: 'left' }, ...cols().slice(1)],
      });
      expect(leftHeaders(el)).toBe(0);
      const header = (colId: string) =>
        el.querySelector(
          `.st-header-root .st-header-cell[data-st-col-id="${colId}"]`,
        ) as HTMLElement;
      // A pointer drag from the qty header to the far left
      const pointer = (type: string, clientX: number) =>
        new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 5 });
      header('qty').dispatchEvent(pointer('pointerdown', 300));
      window.dispatchEvent(pointer('pointermove', 200));
      window.dispatchEvent(pointer('pointermove', 0));
      window.dispatchEvent(pointer('pointerup', 0));

      const state = api.getState().columns;
      expect(state.find((c) => c.colId === 'qty')?.pinned ?? null).toBeNull();
      expect(state.map((c) => c.colId).indexOf('qty')).toBeLessThan(
        state.map((c) => c.colId).indexOf('name'),
      );
      api.destroy();
    } finally {
      restore();
    }
  });

  it('disables the pin menu items while collapsed', () => {
    narrow(360);
    try {
      const el = host();
      const api = createGrid<Row>(el, {
        rowData: rows(),
        getRowId: ({ data }) => String(data.id),
        columnDefs: [{ field: 'id', width: 200, pinned: 'left' }, ...cols().slice(1)],
      });
      (
        el.querySelector('.st-header-cell[data-st-col-id="name"] .st-menu-btn') as HTMLElement
      ).click();
      const items = [...el.querySelectorAll<HTMLButtonElement>('.st-popover .st-menu-item')];
      // The item also holds the reason as a note, so match on its label
      const pinLeft = items.find(
        (b) => b.querySelector('.st-menu-item-label')?.textContent === 'Pin Left',
      );
      expect(pinLeft?.disabled).toBe(true);
      expect(items.find((b) => b.textContent === 'Hide Column')?.disabled).toBe(false);
      api.destroy();
    } finally {
      restore();
    }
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
