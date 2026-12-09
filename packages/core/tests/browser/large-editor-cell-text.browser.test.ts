/**
 * The cell under the largeText panel, in a real browser (`pnpm test:browser`). While the panel is
 * open the cell keeps showing its text. The editing cell has overflow: visible (made for inline
 * inputs), so a long text that wraps would spill over the rows above and below the cell, and the
 * panel, which opens upward near the grid's bottom, covers only one side of it.
 */
import '../../src/styles/st-grid.css';
import { describe, expect, it } from 'vitest';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  note: string;
}

const long =
  'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut ' +
  'labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco';

const rowData: Row[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, note: long }));

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

describe('largeText editor: the text left in the cell', () => {
  it('stays on one line inside the cell, above and below, wherever the panel opens', async () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '420px';
    const { api, el } = mountGrid<Row>(
      {
        rowData,
        getRowId: ({ data }) => String(data.id),
        columnDefs: [
          { field: 'id', width: 80 },
          { field: 'note', width: 220, editable: true, cellEditor: 'largeText' },
        ],
      },
      host,
    );
    // A row near the bottom (the panel opens upward) and one at the top (it opens downward)
    for (const rowId of ['8', '1']) {
      api.startEditingCell({ rowId, colId: 'note' });
      const cell = q(el, '.st-cell-editing');
      const shown = q(cell, '.st-cell-content');
      await expect.poll(() => document.querySelector('.st-cell-editor-large') !== null).toBe(true);
      const c = cell.getBoundingClientRect();
      const s = shown.getBoundingClientRect();
      const p = q(document, '.st-cell-editor-large').getBoundingClientRect();
      if (rowId === '8') expect(p.top).toBeLessThan(c.top);
      else expect(p.top).toBeGreaterThanOrEqual(c.top - 0.5);
      expect(s.top).toBeGreaterThanOrEqual(c.top - 0.5);
      expect(s.bottom).toBeLessThanOrEqual(c.bottom + 0.5);
      expect(s.right).toBeLessThanOrEqual(c.right + 0.5);
      expect(getComputedStyle(shown).whiteSpace).toBe('nowrap');
      api.stopEditing(true);
      await expect.poll(() => document.querySelector('.st-cell-editor-large')).toBeNull();
    }
  });

  it('wraps in a wrapText column, still clipped to the cell', async () => {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.style.height = '420px';
    const { api, el } = mountGrid<Row>(
      {
        rowData,
        getRowId: ({ data }) => String(data.id),
        columnDefs: [
          { field: 'id', width: 80 },
          { field: 'note', width: 220, wrapText: true, editable: true, cellEditor: 'largeText' },
        ],
      },
      host,
    );
    api.startEditingCell({ rowId: '8', colId: 'note' });
    const cell = q(el, '.st-cell-editing');
    const shown = q(cell, '.st-cell-content');
    await expect.poll(() => document.querySelector('.st-cell-editor-large') !== null).toBe(true);
    const c = cell.getBoundingClientRect();
    const s = shown.getBoundingClientRect();
    expect(getComputedStyle(shown).whiteSpace).toBe('pre-line');
    expect(getComputedStyle(shown).overflow).toBe('hidden');
    expect(s.top).toBeGreaterThanOrEqual(c.top - 0.5);
    expect(s.bottom).toBeLessThanOrEqual(c.bottom + 0.5);
    expect(s.right).toBeLessThanOrEqual(c.right + 0.5);
  });
});
