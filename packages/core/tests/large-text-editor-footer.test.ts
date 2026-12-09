import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi } from '../src/index.js';

type Row = { id: number; note: string | null };

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

function setup(params: Record<string, unknown> = {}, localeText?: Record<string, string>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [{ id: 1, note: 'First line' }],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'id' },
      { field: 'note', editable: true, cellEditor: 'largeText', cellEditorParams: params },
    ],
    ...(localeText ? { localeText } : {}),
  });
  return { el, api };
}

const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

const panel = () => document.querySelector<HTMLElement>('.st-cell-editor-large')!;

describe('largeText editor footer', () => {
  it('shows the keyboard hint, described by the text box', () => {
    const { api } = setup();
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const footer = panel().querySelector('.st-large-editor-footer');
    expect(footer).not.toBeNull();
    expect(footer?.textContent).toContain(
      'Enter to save · Shift+Enter for new line · Esc to cancel',
    );
    // No counter without maxLength
    expect(footer?.querySelector('.st-large-editor-counter')).toBeNull();
    const area = panel().querySelector('textarea')!;
    const hint = panel().querySelector('.st-large-editor-hint')!;
    expect(hint.id).not.toBe('');
    expect(area.getAttribute('aria-describedby')?.split(' ')).toContain(hint.id);
  });

  it('shows a character counter with maxLength that follows typing', () => {
    const { api } = setup({ maxLength: 50 });
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const counter = panel().querySelector('.st-large-editor-footer .st-large-editor-counter')!;
    expect(counter).not.toBeNull();
    expect(counter.textContent).toBe('10 / 50');
    const area = panel().querySelector('textarea')!;
    area.value = 'abc';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    expect(counter.textContent).toBe('3 / 50');
  });

  it('keeps the text box focused on a click in the footer', () => {
    const { api } = setup({ maxLength: 50 });
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const footer = panel().querySelector('.st-large-editor-footer')!;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    footer.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    const inArea = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    panel().querySelector('textarea')!.dispatchEvent(inArea);
    expect(inArea.defaultPrevented).toBe(false);
  });

  it('uses localeText for the hint and counter', () => {
    const { api } = setup(
      { maxLength: 20 },
      { largeTextEditorHint: 'Custom hint', largeTextEditorCounter: '{count} of {max}' },
    );
    api.startEditingCell({ rowId: '1', colId: 'note' });
    expect(panel().querySelector('.st-large-editor-hint')?.textContent).toBe('Custom hint');
    expect(panel().querySelector('.st-large-editor-counter')?.textContent).toBe('10 of 20');
  });
});

describe('largeText editor placement', () => {
  /**
   * Stubs layout: the window is 1400x900, the grid (`.st-grid`) is at x 100-1244, y 50-650,
   * the editing cell at `cell`, and the panel is 200px tall.
   */
  function stubLayout(cell: DOMRect) {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1400);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(900);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('st-grid')) return rect(100, 50, 1144, 600);
      if (this.classList.contains('st-cell')) return cell;
      return rect(0, 0, 0, 0);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('st-cell-editor-large') ? 200 : 0;
    });
  }

  const box = () => {
    const p = panel();
    const left = Number.parseFloat(p.style.left);
    const top = Number.parseFloat(p.style.top);
    const width = Number.parseFloat(p.style.width);
    return { left, top, width, right: left + width, bottom: top + 200 };
  };

  it('opens right-aligned to the cell near the grid right edge, inside the grid', () => {
    // A narrow cell close to the grid's right edge (1244): a 320px panel at its left would
    // reach 1340, past the grid but still inside the window
    stubLayout(rect(1100, 100, 120, 32));
    const { api } = setup();
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const b = box();
    expect(b.width).toBe(320);
    expect(b.right).toBeLessThanOrEqual(1244);
    expect(b.left).toBeGreaterThanOrEqual(100);
    // Right-aligned to the cell's right edge
    expect(b.right).toBe(1220);
    expect(b.top).toBe(100);
  });

  it('opens upward near the grid bottom edge, inside the grid', () => {
    // A cell near the grid's bottom (650): the 200px panel would reach 780, past the grid
    // but still inside the 900px window
    stubLayout(rect(300, 580, 400, 32));
    const { api } = setup();
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const b = box();
    expect(b.left).toBe(300);
    expect(b.width).toBe(400);
    expect(b.bottom).toBeLessThanOrEqual(650);
    expect(b.top).toBeGreaterThanOrEqual(50);
    // Bottom-aligned to the cell's bottom edge
    expect(b.bottom).toBe(612);
  });

  it('is never wider than the grid', () => {
    stubLayout(rect(1100, 100, 120, 32));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('st-grid')) return rect(10, 50, 280, 600);
      if (this.classList.contains('st-cell')) return rect(150, 100, 120, 32);
      return rect(0, 0, 0, 0);
    });
    const { api } = setup();
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const b = box();
    expect(b.left).toBeGreaterThanOrEqual(10);
    expect(b.right).toBeLessThanOrEqual(290);
  });
});
