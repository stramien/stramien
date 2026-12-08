import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyboardNavigationController } from '../src/a11y/keyboard-nav.js';
import type { RowNode } from '../src/api/types.js';
import {
  buildKeyHandlers,
  KeyboardController,
  type KeyboardControllerDeps,
  type KeyHandlerSources,
} from '../src/renderer/keyboard-controller.js';
import type { RendererContext } from '../src/renderer/renderer-context.js';

/**
 * The order in which the grid's keydown chain tried its handlers before KeyboardController
 * (DomRenderer.handleGridKeyDown's if-chain), written down before the move:
 *
 *   0. (guard, not a handler) keys from outside the grid's own cells are ignored
 *   1. Shift+F10 on a body cell: contextMenuView.openFromKey (falls through when it opens nothing)
 *   2. headerView.handleHeaderCellKeys
 *   3. card.handleGalleryKeys
 *   4. rowDrag.handleRowDragKeys
 *   5. handleRowLinkKeys
 *   6. handleActionCellKeys
 *   7. checkboxCells.handleKeys
 *   8. masterDetail.handleDetailToggleKeys
 *   9. keyboardNav.handleKeyDown (arrows, Home/End, PageUp/PageDown, Enter/F2, ...)
 */
const PRE_SPLIT_ORDER = [
  'context-menu',
  'header-cell',
  'gallery',
  'row-drag',
  'row-link',
  'action-cell',
  'checkbox-cell',
  'detail-toggle',
];

type Row = { name: string };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

/** Feature handlers that record the order they were asked in and take no key. */
function recordingSources(calls: string[]): KeyHandlerSources<Row> {
  const node = { id: 'r0', data: { name: 'Ada' } } as unknown as RowNode<Row>;
  return {
    openContextMenuFromKey: vi.fn(() => {
      calls.push('context-menu');
      return false;
    }),
    handleHeaderCellKeys: vi.fn(() => {
      calls.push('header-cell');
      return false;
    }),
    handleGalleryKeys: vi.fn(() => {
      calls.push('gallery');
      return false;
    }),
    handleRowDragKeys: vi.fn(() => {
      calls.push('row-drag');
      return false;
    }),
    rowNode: vi.fn(() => {
      calls.push('row-link');
      return node;
    }),
    onOpenRowInNewTab: vi.fn(),
    handleCheckboxCellKeys: vi.fn(() => {
      calls.push('checkbox-cell');
      return false;
    }),
    handleDetailToggleKeys: vi.fn(() => {
      calls.push('detail-toggle');
      return false;
    }),
  };
}

/** A KeyboardController on its own, with stub deps: no grid, no createGrid. */
function setup() {
  const calls: string[] = [];
  const sources = recordingSources(calls);
  const surface = document.createElement('div');
  document.body.appendChild(surface);
  hosts.push(surface);
  const row = document.createElement('div');
  row.className = 'st-row';
  row.dataset.stRowId = 'r0';
  surface.appendChild(row);
  const cell = document.createElement('div');
  cell.className = 'st-cell';
  cell.tabIndex = -1;
  cell.dataset.stRowIndex = '0';
  cell.dataset.stColIndex = '0';
  row.appendChild(cell);

  const nav = { handleKeyDown: vi.fn(() => calls.push('nav')), setPosition: vi.fn() };
  const deps = {
    handlers: buildKeyHandlers(sources),
    nav: nav as unknown as KeyboardNavigationController,
    getPaginationState: () => ({ enabled: false, currentPage: 0, totalPages: 1 }),
  } as unknown as KeyboardControllerDeps<Row>;
  const ctx = { ownsCell: () => true } as unknown as RendererContext<Row>;
  const controller = new KeyboardController<Row>(ctx, deps);
  const press = (target: HTMLElement, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.addEventListener('keydown', (e) => controller.handleGridKeyDown(e), { once: true });
    target.dispatchEvent(event);
    return event;
  };
  return { calls, sources, cell, nav, press };
}

describe('KeyboardController key handler order', () => {
  it('builds the handler list in the pre-split if-chain order', () => {
    expect(buildKeyHandlers(recordingSources([])).map((h) => h.id)).toEqual(PRE_SPLIT_ORDER);
  });

  it('asks every feature handler in order, then navigation, when none takes the key', () => {
    const { calls, cell, press } = setup();
    // Shift+F10 on a body cell reaches the context menu handler, which opens nothing here
    press(cell, { key: 'F10', shiftKey: true });
    expect(calls).toEqual([
      'context-menu',
      'header-cell',
      'gallery',
      'row-drag',
      'checkbox-cell',
      'detail-toggle',
      'nav',
    ]);
  });

  it('puts the row link after row drag and before the checkbox cell', () => {
    const { calls, sources, cell, press } = setup();
    const link = document.createElement('a');
    link.className = 'st-row-link';
    link.href = '#r0';
    cell.appendChild(link);
    const event = press(cell, { key: 'Enter', ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(calls).toEqual(['header-cell', 'gallery', 'row-drag', 'row-link']);
    expect(sources.onOpenRowInNewTab).toHaveBeenCalledTimes(1);
  });

  it('puts the actions cell after the row link and before the checkbox cell', () => {
    const { calls, cell, press } = setup();
    cell.classList.add('st-actions-cell');
    const button = document.createElement('button');
    button.className = 'st-action-btn';
    cell.appendChild(button);
    press(cell, { key: 'Enter' });
    expect(document.activeElement).toBe(button);
    expect(calls).toEqual(['header-cell', 'gallery', 'row-drag']);
  });

  it('asks the row link before the actions cell', () => {
    const { calls, cell, press } = setup();
    cell.classList.add('st-actions-cell');
    const link = document.createElement('a');
    link.className = 'st-row-link';
    link.href = '#r0';
    const onLinkClick = vi.fn((e: Event) => e.preventDefault());
    link.addEventListener('click', onLinkClick);
    cell.appendChild(link);
    const button = document.createElement('button');
    button.className = 'st-action-btn';
    cell.appendChild(button);
    press(cell, { key: 'Enter' });
    expect(onLinkClick).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(button);
    expect(calls).toEqual(['header-cell', 'gallery', 'row-drag']);
  });

  it('stops at the first handler that takes the key', () => {
    const { calls, sources, cell, press } = setup();
    vi.mocked(sources.handleGalleryKeys).mockImplementation(() => {
      calls.push('gallery');
      return true;
    });
    press(cell, { key: 'ArrowDown' });
    expect(calls).toEqual(['header-cell', 'gallery']);
  });
});
