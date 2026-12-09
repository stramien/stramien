import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridApi, ResolvedColDef, RowNode } from '../src/api/types.js';
import type { LocaleTextKey } from '../src/i18n/locale-text.js';
import {
  type ContextMenuDeps,
  ContextMenuView,
  createContextMenuEl,
} from '../src/renderer/context-menu-view.js';

/** ContextMenuView on its own, with stub deps: no grid, no createGrid. */

type Row = { name: string };

let hosts: HTMLElement[] = [];
let lifetime = new AbortController();

afterEach(() => {
  lifetime.abort();
  lifetime = new AbortController();
  for (const el of hosts) el.remove();
  hosts = [];
});

function setup(items: ContextMenuDeps<Row>['getContextMenuItems'] = () => ['copy', 'exportCsv']) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  hosts.push(root);
  const body = document.createElement('div');
  root.appendChild(body);
  const cell = document.createElement('div');
  cell.className = 'st-cell';
  cell.tabIndex = -1;
  cell.dataset.stRowIndex = '0';
  cell.dataset.stColIndex = '0';
  cell.textContent = 'Ada';
  body.appendChild(cell);
  const el = createContextMenuEl();
  root.appendChild(el);

  const node = { id: 'r0', data: { name: 'Ada' } } as unknown as RowNode<Row>;
  const col = { colId: 'name', field: 'name' } as unknown as ResolvedColDef<Row, unknown>;
  const deps: ContextMenuDeps<Row> = {
    el,
    bodyViewportEl: body,
    getContextMenuItems: vi.fn(items),
    onCellContextMenu: vi.fn(),
    onContextMenuCopy: vi.fn(),
    isExportOnlySelected: vi.fn(() => false),
    getDisplayedRows: () => [node],
    getDisplayedColumnsFlat: () => [col],
    getAllColumns: () => [col],
    getCellRangeBounds: () => null,
    onClearCellRange: vi.fn(() => false),
    getApi: () => ({ getRowNode: () => node }) as unknown as GridApi<Row>,
    closePopover: vi.fn(),
    focusGridCell: vi.fn((_pos, _preventScroll) => cell.focus()),
    runExport: vi.fn(),
  };
  const ctx = {
    t: (key: LocaleTextKey) => key,
    signal: lifetime.signal,
    setNavPosition: vi.fn(),
  };
  const view = new ContextMenuView<Row>(ctx, deps);
  const items$ = () => [...el.querySelectorAll<HTMLButtonElement>('.st-menu-item')];
  return { el, body, cell, deps, ctx, view, items: items$ };
}

function rightClick(target: HTMLElement, x: number, y: number): MouseEvent {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
  });
  target.dispatchEvent(event);
  return event;
}

describe('ContextMenuView', () => {
  it('opens at the pointer with the items, focusing the first', () => {
    const { el, body, cell, deps, ctx, view, items } = setup();
    body.addEventListener('contextmenu', (e) => view.handleBodyContextMenu(e));
    cell.getBoundingClientRect = () =>
      ({ left: 10, top: 20, right: 210, bottom: 50, width: 200, height: 30 }) as DOMRect;

    const event = rightClick(cell, 40, 30);

    expect(event.defaultPrevented).toBe(true);
    expect(deps.onCellContextMenu).toHaveBeenCalledTimes(1);
    expect(deps.closePopover).toHaveBeenCalledTimes(1);
    expect(ctx.setNavPosition).toHaveBeenCalledWith({ rowIndex: 0, colIndex: 0 });
    expect(deps.focusGridCell).toHaveBeenCalledWith({ rowIndex: 0, colIndex: 0 }, true);
    expect(items().map((b) => b.textContent)).toEqual([
      expect.stringContaining('contextMenuCopy'),
      'contextMenuExportCsv',
    ]);
    expect(el.querySelector('[role="menu"]')?.getAttribute('aria-label')).toBe('contextMenu');
    expect(el.style.left).toBe('40px');
    expect(el.style.top).toBe('30px');
    expect(cell.classList.contains('st-cell-context-target')).toBe(true);
    expect(document.activeElement).toBe(items()[0]);
  });

  it('closes on Escape and returns focus to the cell', () => {
    const { el, body, cell, view, items } = setup();
    body.addEventListener('contextmenu', (e) => view.handleBodyContextMenu(e));
    rightClick(cell, 0, 0);
    expect(items()).toHaveLength(2);

    items()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );

    expect(items()).toHaveLength(0);
    expect(el.childElementCount).toBe(0);
    expect(cell.classList.contains('st-cell-context-target')).toBe(false);
    expect(document.activeElement).toBe(cell);
  });

  it('runs the export through the port and closes', () => {
    const { cell, deps, view, items } = setup();
    expect(view.openFromKey(cell, new KeyboardEvent('keydown', { key: 'F10' }))).toBe(true);
    items()[1]!.click();
    expect(deps.runExport).toHaveBeenCalledWith('csv');
    expect(items()).toHaveLength(0);
    expect(document.activeElement).toBe(cell);
  });

  it('skips the contextmenu event that follows a handled Shift+F10', () => {
    const { body, cell, deps, view } = setup();
    body.addEventListener('contextmenu', (e) => view.handleBodyContextMenu(e));
    view.openFromKey(cell, new KeyboardEvent('keydown', { key: 'F10', shiftKey: true }));
    const event = rightClick(cell, 0, 0);
    expect(event.defaultPrevented).toBe(true);
    expect(deps.onCellContextMenu).toHaveBeenCalledTimes(1);
  });

  it('leaves the browser menu when there are no items', () => {
    const { el, body, cell, deps, view } = setup(() => ['separator']);
    body.addEventListener('contextmenu', (e) => view.handleBodyContextMenu(e));
    const event = rightClick(cell, 0, 0);
    expect(event.defaultPrevented).toBe(false);
    expect(deps.focusGridCell).not.toHaveBeenCalled();
    expect(el.childElementCount).toBe(0);
  });
});
