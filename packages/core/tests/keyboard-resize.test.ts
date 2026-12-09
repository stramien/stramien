import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

// Keyboard column resize (WCAG 2.5.7, 2.1.1): Alt+ArrowLeft/Right on a focused header cell
// narrows or widens the column by 10px, 50px with Shift, within its minWidth and maxWidth.

type Row = { id: string; name: string; n: number; city: string };

const hosts: HTMLElement[] = [];
const grids: { destroy: () => void }[] = [];
afterEach(() => {
  for (const api of grids.splice(0).reverse()) api.destroy();
  for (const el of hosts.splice(0)) el.remove();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [
      { field: 'name', headerName: 'Name', width: 160, minWidth: 120, maxWidth: 175 },
      { field: 'n', headerName: 'Number', width: 100, resizable: false },
      { field: 'city', headerName: 'City', width: 150 },
    ],
    rowData: Array.from({ length: 4 }, (_, i) => ({
      id: String(i),
      name: `Name ${i}`,
      n: i,
      city: `City ${i}`,
    })),
    getRowId: ({ data }) => data.id,
    ...options,
  });
  grids.push(api);
  return { el, api };
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;
const liveRegion = (el: HTMLElement) => el.querySelector<HTMLElement>('[aria-live="polite"]')!;
const widthOf = (api: GridApi<Row>, colId: string) =>
  api.getColumns().find((c) => c.colId === colId)!.width;

function key(target: Element, k: string, init: KeyboardEventInit = {}) {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(ev);
  return ev;
}

describe('keyboard column resize', () => {
  it('Alt+ArrowRight widens the column by 10px and announces the new width', () => {
    const onColumnResized = vi.fn();
    const { el, api } = setup({ onColumnResized });
    const cell = headerCell(el, 'name');
    cell.focus();
    const ev = key(cell, 'ArrowRight', { altKey: true });
    expect(ev.defaultPrevented).toBe(true);
    expect(widthOf(api, 'name')).toBe(170);
    expect(onColumnResized).toHaveBeenCalledWith(
      expect.objectContaining({ colId: 'name', width: 170, finished: true }),
    );
    expect(liveRegion(el).textContent).toBe('Name is now 170 pixels wide');
    // Focus stays on the header cell, which renders at the new width
    expect(document.activeElement).toBe(headerCell(el, 'name'));
    expect(headerCell(el, 'name').style.width).toBe('170px');
  });

  it('stops at maxWidth and announces the width it stays at', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'name');
    cell.focus();
    key(cell, 'ArrowRight', { altKey: true, shiftKey: true });
    expect(widthOf(api, 'name')).toBe(175);
    expect(liveRegion(el).textContent).toBe('Name is now 175 pixels wide');
  });

  it('Shift+Alt+ArrowLeft narrows by 50px, but not below minWidth', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'city');
    cell.focus();
    key(cell, 'ArrowLeft', { altKey: true, shiftKey: true });
    expect(widthOf(api, 'city')).toBe(100);

    const name = headerCell(el, 'name');
    name.focus();
    key(name, 'ArrowLeft', { altKey: true, shiftKey: true });
    expect(widthOf(api, 'name')).toBe(120);
    expect(liveRegion(el).textContent).toBe('Name is now 120 pixels wide');
  });

  it('Alt+ArrowLeft narrows by 10px', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'city');
    cell.focus();
    key(cell, 'ArrowLeft', { altKey: true });
    expect(widthOf(api, 'city')).toBe(140);
  });

  it('a non-resizable column keeps its width, and focus does not move', () => {
    const onColumnResized = vi.fn();
    const { el, api } = setup({ onColumnResized });
    const cell = headerCell(el, 'n');
    cell.focus();
    const ev = key(cell, 'ArrowRight', { altKey: true });
    key(cell, 'ArrowLeft', { altKey: true });
    expect(widthOf(api, 'n')).toBe(100);
    expect(onColumnResized).not.toHaveBeenCalled();
    expect(liveRegion(el).textContent).toBe('');
    // Not a move to the next header cell, nor the browser's Back (Alt+ArrowLeft)
    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(cell);
  });

  it('plain arrows still move between header cells, and Ctrl+Alt is left alone', () => {
    const { el, api } = setup();
    const cell = headerCell(el, 'name');
    cell.focus();
    key(cell, 'ArrowRight', { altKey: true, ctrlKey: true });
    expect(widthOf(api, 'name')).toBe(160);
    key(cell, 'ArrowRight');
    expect(widthOf(api, 'name')).toBe(160);
    expect(document.activeElement).toBe(headerCell(el, 'n'));
  });

  it('uses the grid locale for the announcement', () => {
    const { el } = setup({ localeText: { columnResizedTo: '{column}: {width}px' } });
    const cell = headerCell(el, 'city');
    cell.focus();
    key(cell, 'ArrowRight', { altKey: true });
    expect(liveRegion(el).textContent).toBe('City: 160px');
  });
});
