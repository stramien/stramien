import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

// U20 / U28: the cell that receives typing, paste and Delete is marked with `st-cell-active`
// whatever the input method (`:focus-visible` does not match a pointer-focused cell), and the
// cell a context menu acts on keeps `st-cell-context-target` while the menu is open.

type Row = { id: number; name: string; points: number };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}, count = 3) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [{ field: 'id', pinned: 'left' }, { field: 'name' }, { field: 'points' }],
    rowData: Array.from({ length: count }, (_, i) => ({ id: i, name: `Row ${i}`, points: i })),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const cell = (id: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    );
  const active = () => [...el.querySelectorAll<HTMLElement>('.st-cell-active')];
  return { el, api, cell, active };
}

/** A mouse click on a cell as a browser does it: mousedown, then (pointer) focus, then click. */
function clickCell(target: HTMLElement): void {
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
  target.focus();
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
}

function rightClick(target: HTMLElement): void {
  const rect = target.getBoundingClientRect();
  target.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left + 1,
      clientY: rect.top + 1,
    }),
  );
}

function key(target: Element, k: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

describe('active cell indicator', () => {
  it('marks a clicked cell and moves the mark with the next click', () => {
    const { cell, active } = setup();
    expect(active()).toEqual([]);
    clickCell(cell(1, 'points')!);
    expect(active()).toEqual([cell(1, 'points')]);
    clickCell(cell(2, 'name')!);
    expect(active()).toEqual([cell(2, 'name')]);
    expect(cell(1, 'points')!.classList.contains('st-cell-active')).toBe(false);
  });

  it('follows keyboard navigation', () => {
    const { cell, active } = setup();
    clickCell(cell(0, 'name')!);
    key(cell(0, 'name')!, 'ArrowDown');
    expect(document.activeElement).toBe(cell(1, 'name'));
    expect(active()).toEqual([cell(1, 'name')]);
    key(cell(1, 'name')!, 'ArrowRight');
    expect(active()).toEqual([cell(1, 'points')]);
  });

  it('marks the cell with cell selection on, also as the focus end of a range', () => {
    const { cell, active } = setup({ cellSelection: true });
    clickCell(cell(0, 'name')!);
    expect(active()).toEqual([cell(0, 'name')]);
    key(cell(0, 'name')!, 'ArrowDown');
    expect(active()).toEqual([cell(1, 'name')]);
  });

  it('keeps one mark inside a multi-cell range, on the cell that holds focus', () => {
    const { el, cell, active } = setup({ cellSelection: true });
    // Mouse drag: focus (and the mark) stay on the cell the drag started on, the anchor
    const start = cell(0, 'name')!;
    clickCell(start);
    start.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    cell(2, 'points')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(el.querySelectorAll('.st-cell-range')).toHaveLength(6);
    expect(active()).toEqual([start]);
    expect(start.classList.contains('st-cell-range')).toBe(true);

    // Shift+Arrow moves focus to the moving end, where typing and F2 act: the mark follows
    clickCell(cell(0, 'name')!);
    key(cell(0, 'name')!, 'Escape');
    cell(0, 'name')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }),
    );
    expect(el.querySelectorAll('.st-cell-range')).toHaveLength(2);
    expect(active()).toHaveLength(1);
    expect(active()[0]!.contains(document.activeElement)).toBe(true);
    expect(active()[0]!.classList.contains('st-cell-range')).toBe(true);
    // The active cell is the moving end, not the range's anchor
    expect(active()).toEqual([cell(1, 'name')]);
    expect(cell(0, 'name')!.classList.contains('st-cell-active')).toBe(false);
  });

  it('keeps the mark when the focused cell is patched in place', () => {
    const { api, cell, active } = setup({
      columnDefs: [
        { field: 'id' },
        { field: 'name' },
        { field: 'points', cellClass: ({ value }) => (Number(value) > 5 ? 'is-high' : 'is-low') },
      ],
    });
    const target = cell(1, 'points')!;
    clickCell(target);
    api.applyTransaction({ update: [{ id: 1, name: 'Row 1', points: 9 }] });
    expect(cell(1, 'points')!.classList.contains('is-high')).toBe(true);
    expect(active()).toEqual([cell(1, 'points')]);
    expect(active()[0]!.contains(document.activeElement)).toBe(true);
  });

  it('drops the mark when focus leaves the grid and brings it back on return', () => {
    const { cell, active } = setup();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    hosts.push(outside);
    clickCell(cell(1, 'name')!);
    outside.focus();
    expect(active()).toEqual([]);
    cell(1, 'name')!.focus();
    expect(active()).toEqual([cell(1, 'name')]);
  });

  it('does not mark a header cell', () => {
    const { el, active } = setup();
    el.querySelector<HTMLElement>('.st-header-sort-btn')?.focus();
    expect(active()).toEqual([]);
  });

  it('keeps the mark on the focused cell across a re-render', () => {
    const { api, cell, active } = setup();
    clickCell(cell(1, 'name')!);
    api.refreshCells({ force: true });
    expect(active()).toHaveLength(1);
    expect(active()[0]).toBe(cell(1, 'name'));
    expect(active()[0]!.contains(document.activeElement)).toBe(true);
  });

  it('leaves no stale mark on pooled rows while scrolling', () => {
    const { el, api, cell, active } = setup(
      { rowHeight: 40, virtualization: { enabled: true, overscan: 2, threshold: 10 } },
      200,
    );
    const viewport = el.querySelector<HTMLDivElement>('.st-body-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { value: 200, configurable: true });
    api.refreshCells();
    // Frames run when the test says so (the scroll handler keeps the id of a pending frame)
    let frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    const scrollTo = (top: number) => {
      viewport.scrollTop = top;
      viewport.dispatchEvent(new Event('scroll'));
      const run = frames;
      frames = [];
      for (const cb of run) cb(0);
    };
    /** Every mark sits on the cell that holds focus, and there is at most one. */
    const expectNoStaleMark = () => {
      const marks = active();
      expect(marks.length).toBeLessThanOrEqual(1);
      for (const m of marks) expect(m.contains(document.activeElement)).toBe(true);
    };

    clickCell(cell(2, 'name')!);
    expect(active()).toEqual([cell(2, 'name')]);
    const markedBefore = cell(2, 'name')!;
    scrollTo(40 * 60); // row 2 leaves the window
    expect(cell(2, 'name')).toBeNull();
    expect(markedBefore.classList.contains('st-cell-active')).toBe(false);
    expectNoStaleMark();
    scrollTo(40 * 120);
    expectNoStaleMark();
    scrollTo(0); // row 2 comes back
    expect(cell(2, 'name')).not.toBeNull();
    expectNoStaleMark();

    // A cell in a row that stays rendered keeps its mark through a short scroll
    clickCell(cell(4, 'points')!);
    scrollTo(40);
    expect(active()).toEqual([cell(4, 'points')]);
    expectNoStaleMark();
  });

  it('marks the context menu target while the menu is open', () => {
    const { el, cell, active } = setup({ contextMenu: true });
    clickCell(cell(0, 'name')!);
    rightClick(cell(2, 'points')!);
    const menuItem = el.querySelector<HTMLElement>('.st-context-menu .st-menu-item');
    expect(menuItem).not.toBeNull();
    const targets = [...el.querySelectorAll('.st-cell-context-target')];
    expect(targets).toEqual([cell(2, 'points')]);
    // Focus is in the menu: no active cell, the target alone is marked
    expect(active()).toEqual([]);
    key(document.activeElement!, 'Escape');
    expect(el.querySelectorAll('.st-cell-context-target')).toHaveLength(0);
    // Focus is back on the cell
    expect(active()).toEqual([cell(2, 'points')]);
  });

  it('clears the context menu target when the grid is destroyed with the menu open', () => {
    const { el, api, cell } = setup({ contextMenu: true });
    rightClick(cell(1, 'name')!);
    const target = cell(1, 'name')!;
    expect(target.classList.contains('st-cell-context-target')).toBe(true);
    api.destroy();
    expect(target.classList.contains('st-cell-context-target')).toBe(false);
    expect(el.querySelectorAll('.st-cell-context-target')).toHaveLength(0);
  });
});
