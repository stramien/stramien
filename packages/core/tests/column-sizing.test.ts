import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

// jsdom has no PointerEvent
if (typeof PointerEvent === 'undefined') {
  (globalThis as { PointerEvent?: unknown }).PointerEvent = class extends MouseEvent {};
}

/**
 * A small stand-in for browser layout, since jsdom lays nothing out. Text is 7px a character
 * and cells have 12px padding on each side. A cell is as wide as its inline width, or as its
 * content when it is `width: max-content`. Like in a browser, the header label stretches to
 * fill its cell, so its scrollWidth follows the column width, and a cell's scrollWidth is never
 * less than its own width.
 */
const CHAR = 7;
const PAD = 12;
const ACTIONS = 51;
const textWidth = (el: Element | null) => (el?.textContent ?? '').length * CHAR;
const intrinsic = (cell: HTMLElement) => {
  const label = cell.querySelector('.st-header-label');
  return 2 * PAD + textWidth(label ?? cell);
};
const laidOut = (cell: HTMLElement) =>
  cell.style.width === 'max-content' ? intrinsic(cell) : Number.parseFloat(cell.style.width) || 0;

function rect(width: number): DOMRect {
  return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: 0, width, height: 0 } as DOMRect;
}

let hosts: HTMLElement[] = [];
let frames: Map<number, FrameRequestCallback>;
let nextFrame = 1;

beforeEach(() => {
  frames = new Map();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const id = nextFrame++;
    frames.set(id, cb);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 800;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 600;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement) {
      if (this.classList.contains('st-header-actions')) return rect(ACTIONS);
      if (this.classList.contains('st-cell') || this.classList.contains('st-header-cell')) {
        return rect(laidOut(this));
      }
      return rect(0);
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('st-header-label')) {
        const cell = this.closest<HTMLElement>('.st-header-cell');
        return Math.max(textWidth(this), (cell ? laidOut(cell) : 0) - 2 * PAD);
      }
      if (this.classList.contains('st-cell-value')) return textWidth(this);
      if (this.classList.contains('st-cell')) return Math.max(intrinsic(this), laidOut(this));
      return 0;
    },
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  for (const key of ['clientWidth', 'clientHeight', 'getBoundingClientRect', 'scrollWidth']) {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
  }
  vi.restoreAllMocks();
});

function flushFrames() {
  const due = [...frames.values()];
  frames.clear();
  for (const cb of due) cb(0);
}

function setup<T>(options: GridOptions<T>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<T> = createGrid<T>(el, options);
  return { el, api };
}

const pointer = (type: string, clientX: number) =>
  new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 5 });

const header = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-root .st-header-cell[data-st-col-id="${colId}"]`)!;

describe('resize handle: a click is not a resize', () => {
  type Row = { a: number; b: number };
  function flexGrid() {
    const onColumnResized = vi.fn();
    const { el, api } = setup<Row>({
      columnDefs: [
        { field: 'a', flex: 1, resizable: true },
        { field: 'b', width: 100 },
      ],
      rowData: [{ a: 1, b: 2 }],
      onColumnResized: (e) => onColumnResized(e.colId, e.width, e.finished),
    });
    const handle = header(el, 'a').querySelector<HTMLElement>('.st-resize-handle')!;
    const width = () => api.getColumns().find((c) => c.colId === 'a')?.width;
    return { el, api, handle, width, onColumnResized };
  }

  it('a pointerdown and pointerup at the same x keep a flex column flexing', () => {
    const { api, handle, width, onColumnResized } = flexGrid();
    expect(width()).toBe(700);
    handle.dispatchEvent(pointer('pointerdown', 300));
    window.dispatchEvent(pointer('pointerup', 300));
    flushFrames();
    expect(onColumnResized).not.toHaveBeenCalled();
    api.setColumnVisible('b', false);
    expect(width()).toBe(800);
  });

  it('a 1px jitter during the click is not a resize either', () => {
    const { api, handle, width, onColumnResized } = flexGrid();
    handle.dispatchEvent(pointer('pointerdown', 300));
    window.dispatchEvent(pointer('pointermove', 301));
    flushFrames();
    window.dispatchEvent(pointer('pointerup', 301));
    expect(onColumnResized).not.toHaveBeenCalled();
    api.setColumnVisible('b', false);
    expect(width()).toBe(800);
  });

  it('a real drag still resizes and fixes the width', () => {
    const { api, handle, width, onColumnResized } = flexGrid();
    handle.dispatchEvent(pointer('pointerdown', 300));
    window.dispatchEvent(pointer('pointermove', 330));
    flushFrames();
    window.dispatchEvent(pointer('pointerup', 330));
    expect(onColumnResized).toHaveBeenLastCalledWith('a', 730, true);
    expect(onColumnResized.mock.calls.filter((c) => c[2] === true)).toHaveLength(1);
    api.setColumnVisible('b', false);
    expect(width()).toBe(730);
  });

  it('a drag back to the start still ends with a finished resize', () => {
    const { handle, onColumnResized } = flexGrid();
    handle.dispatchEvent(pointer('pointerdown', 300));
    window.dispatchEvent(pointer('pointermove', 340));
    flushFrames();
    window.dispatchEvent(pointer('pointermove', 300));
    window.dispatchEvent(pointer('pointerup', 300));
    expect(onColumnResized).toHaveBeenLastCalledWith('a', 700, true);
  });

  it('a pointerup away from the start without moves is a resize', () => {
    const { handle, onColumnResized } = flexGrid();
    handle.dispatchEvent(pointer('pointerdown', 300));
    window.dispatchEvent(pointer('pointerup', 280));
    expect(onColumnResized).toHaveBeenCalledWith('a', 680, true);
  });

  it('a double-click autosizes without resizing first', () => {
    const { handle, onColumnResized } = flexGrid();
    for (let i = 0; i < 2; i++) {
      handle.dispatchEvent(pointer('pointerdown', 300));
      window.dispatchEvent(pointer('pointerup', 300));
    }
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // Only the autosize: header "A" plus the header buttons
    expect(onColumnResized.mock.calls).toEqual([['a', 2 * PAD + CHAR + 1 + ACTIONS + 4, true]]);
  });
});

describe('autoSizeColumn measures the content, not the current width', () => {
  type Row = { name: string; wide: string; badge: string };
  const rows: Row[] = [
    { name: 'A fairly long value', wide: 'ab', badge: 'ok' },
    { name: 'Short', wide: 'cd', badge: 'no' },
  ];
  function grid() {
    return setup<Row>({
      rowData: rows,
      columnDefs: [
        { field: 'name', width: 100 },
        { field: 'wide', headerName: 'W', width: 400 },
        {
          field: 'badge',
          width: 150,
          cellRenderer: (p) => {
            const b = document.createElement('b');
            b.textContent = String(p.value);
            return b;
          },
        },
      ],
    });
  }
  const w = (api: GridApi<Row>, colId: string) =>
    api.getColumns().find((c) => c.colId === colId)?.width;

  it('fits the widest cell and gives the same width when repeated', () => {
    const { api } = grid();
    api.autoSizeColumn('name');
    // "A fairly long value": 19 characters plus the padding
    const expected = 2 * PAD + 19 * CHAR + 1;
    expect(w(api, 'name')).toBe(expected);
    api.autoSizeColumn('name');
    api.autoSizeColumn('name');
    expect(w(api, 'name')).toBe(expected);
  });

  it('shrinks a column that is wider than its content', () => {
    const { api } = grid();
    api.autoSizeColumn('wide');
    // The header "W" with its buttons is wider than "ab"
    expect(w(api, 'wide')).toBe(2 * PAD + CHAR + 1 + ACTIONS + 4);
    expect(w(api, 'wide')).toBeLessThan(400);
  });

  it('measures custom cell renderers by their content and repeats the same width', () => {
    const { api } = grid();
    api.autoSizeColumn('badge');
    const first = w(api, 'badge');
    // The header "Badge" with its buttons is the widest
    expect(first).toBe(2 * PAD + 5 * CHAR + 1 + ACTIONS + 4);
    api.autoSizeColumn('badge');
    expect(w(api, 'badge')).toBe(first);
  });

  it('autoSizeAllColumns twice gives the same widths', () => {
    const { api } = grid();
    api.autoSizeAllColumns();
    const first = api.getColumns().map((c) => c.width);
    api.autoSizeAllColumns();
    expect(api.getColumns().map((c) => c.width)).toEqual(first);
  });

  it('leaves the cells with their own inline widths after measuring', () => {
    const { el, api } = grid();
    api.autoSizeColumn('wide');
    const width = `${w(api, 'wide')}px`;
    const cells = el.querySelectorAll<HTMLElement>('[data-st-col-id="wide"]');
    expect(cells.length).toBeGreaterThan(1);
    for (const cell of cells) {
      if (!cell.classList.contains('st-cell') && !cell.classList.contains('st-header-cell')) {
        continue;
      }
      expect(cell.style.width).toBe(width);
      expect(cell.style.flex).toBe('');
      expect(cell.style.minWidth).toBe('');
      expect(cell.style.maxWidth).toBe('');
    }
  });
});
