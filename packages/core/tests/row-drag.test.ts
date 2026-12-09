import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridOptions, RowDragEndEvent } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Task = { id: number; title: string; points: number };

const tasks = (): Task[] => [
  { id: 1, title: 'Design', points: 3 },
  { id: 2, title: 'Build', points: 8 },
  { id: 3, title: 'Test', points: 5 },
  { id: 4, title: 'Ship', points: 1 },
];

// jsdom has no PointerEvent
if (typeof PointerEvent === 'undefined') {
  (globalThis as { PointerEvent?: unknown }).PointerEvent = class extends MouseEvent {};
}

let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  // Rows are 40px tall, stacked by displayed index
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const el = this as HTMLElement;
    if (el.classList?.contains('st-row') && el.dataset.stRowIndex !== undefined) {
      const top = 100 + Number(el.dataset.stRowIndex) * 40;
      return { top, bottom: top + 40, left: 0, right: 500, width: 500, height: 40 } as DOMRect;
    }
    return { top: 100, bottom: 500, left: 0, right: 500, width: 500, height: 400 } as DOMRect;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Task>> = {}) {
  const events: RowDragEndEvent<Task>[] = [];
  const { el, api } = mountGrid<Task>({
    rowData: tasks(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { colId: 'drag', rowDrag: true, headerName: '', width: 44 },
      { field: 'title' },
      { field: 'points', dataType: 'number' },
    ],
    rowDragManaged: true,
    onRowDragEnd: (e) => events.push(e),
    ...options,
  });
  const order = () => api.getDisplayedRows().map((n) => n.data.title);
  const handle = (id: number) =>
    el.querySelector<HTMLButtonElement>(
      `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-row-drag-handle`,
    )!;
  const drag = (id: number, toY: number) => {
    const h = handle(id);
    const startY = 100 + api.getDisplayedRows().findIndex((n) => n.id === String(id)) * 40 + 20;
    h.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: startY, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientY: startY + 10 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientY: toY }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientY: toY }));
  };
  return { el, api, events, order, handle, drag };
}

describe('row drag', () => {
  it('shows a labelled grip in the rowDrag column', () => {
    const { handle } = setup();
    expect(handle(1).getAttribute('aria-label')).toBe('Drag to move row');
    expect(handle(1).hasAttribute('aria-disabled')).toBe(false);
  });

  it('moves a dragged row down and up, and reports it', () => {
    const { order, events, drag, el } = setup();
    // Design (row 0) dropped below Test (row 2): boundary 3 → index 2
    drag(1, 100 + 2 * 40 + 30);
    expect(order()).toEqual(['Build', 'Test', 'Design', 'Ship']);
    expect(events.at(-1)).toMatchObject({ fromIndex: 0, toIndex: 2, data: { title: 'Design' } });
    // Ship (row 3) dropped above Build (row 0)
    drag(4, 100 + 5);
    expect(order()).toEqual(['Ship', 'Build', 'Test', 'Design']);
    expect(el.querySelector('.st-row-drag-ghost')).toBeNull();
    expect(el.querySelector('.st-row-drop-line')).toBeNull();
  });

  it('shows a ghost and a drop line while dragging, and Escape cancels', () => {
    const { el, order, handle, events } = setup();
    handle(2).dispatchEvent(
      new PointerEvent('pointerdown', { button: 0, clientY: 160, bubbles: true }),
    );
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 230 }));
    expect(el.querySelector('.st-row-drag-ghost')?.textContent).toBe('Build');
    expect(el.querySelector('.st-row-drop-line')).not.toBeNull();
    expect(
      el.querySelector('.st-row[data-st-row-id="2"]')!.classList.contains('st-row-drag-source'),
    ).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientY: 230 }));
    expect(order()).toEqual(['Design', 'Build', 'Test', 'Ship']);
    expect(events).toHaveLength(0);
    expect(el.querySelector('.st-row-drag-ghost')).toBeNull();
  });

  it('moves the focused row with Alt+Arrow keys', () => {
    const { el, order, events } = setup();
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="2"] .st-cell[data-st-col-id="title"]',
    )!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    );
    expect(order()).toEqual(['Design', 'Test', 'Build', 'Ship']);
    expect(
      (document.activeElement as HTMLElement).closest('.st-row')!.getAttribute('data-st-row-id'),
    ).toBe('2');
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }),
    );
    expect(order()).toEqual(['Design', 'Build', 'Test', 'Ship']);
    expect(events.map((e) => [e.fromIndex, e.toIndex])).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });

  it('leaves Alt+Arrow keys to an open editor', () => {
    const { el, api, order } = setup({
      columnDefs: [
        { colId: 'drag', rowDrag: true, headerName: '', width: 44 },
        { field: 'title', editable: true },
      ],
    });
    api.startEditingCell({ rowId: '2', colId: 'title' });
    const input = el.querySelector<HTMLInputElement>('.st-cell-editing input')!;
    const key = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(key);
    expect(order()).toEqual(['Design', 'Build', 'Test', 'Ship']);
    expect(key.defaultPrevented).toBe(false);
  });

  it('is blocked while sorted or filtered when managed', () => {
    const { api, handle, drag, order, events } = setup();
    api.setSortModel([{ colId: 'points', sort: 'asc' }]);
    expect(handle(1).getAttribute('aria-disabled')).toBe('true');
    expect(handle(1).title).toBe('Clear sorting, filters and grouping to move rows');
    const before = order();
    drag(1, 100 + 3 * 40 + 30);
    expect(order()).toEqual(before);
    expect(events).toHaveLength(0);
  });

  it('only reports the drop without rowDragManaged', () => {
    const { drag, order, events, api } = setup({ rowDragManaged: false });
    api.setSortModel([{ colId: 'points', sort: 'asc' }]);
    drag(4, 100 + 3 * 40 + 30);
    expect(order()).toEqual(['Ship', 'Design', 'Test', 'Build']);
    expect(events.at(-1)).toMatchObject({ fromIndex: 0, toIndex: 3 });
  });
});
