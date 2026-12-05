import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, type GridApi } from '../src/index.js';

type Row = { id: number; note: string | null };

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

function setup(params: Record<string, unknown> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [
      { id: 1, note: 'First line' },
      { id: 2, note: null },
    ],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'id' },
      { field: 'note', editable: true, cellEditor: 'largeText', cellEditorParams: params },
    ],
  });
  return { el, api };
}

const key = (target: Element, k: string, extra: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }),
  );

describe('largeText editor', () => {
  it('opens a text box over the cell; Shift+Enter is a new line, Enter saves', () => {
    const { el, api } = setup({ maxLength: 50, rows: 4 });
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const area = document.querySelector<HTMLTextAreaElement>('.st-cell-editor-large textarea')!;
    expect(area).not.toBeNull();
    expect(document.activeElement).toBe(area);
    expect(area.value).toBe('First line');
    expect(area.maxLength).toBe(50);
    expect(area.rows).toBe(4);
    // The cell keeps its text while the panel is open
    expect(el.querySelector('.st-cell-editing')?.textContent).toBe('First line');

    area.value = 'First line\nSecond line';
    expect(key(area, 'Enter', { shiftKey: true })).toBe(true);
    expect(document.querySelector('.st-cell-editor-large')).not.toBeNull();
    key(area, 'Enter');
    expect(api.getRowNode('1')?.data.note).toBe('First line\nSecond line');
    expect(document.querySelector('.st-cell-editor-large')).toBeNull();
  });

  it('cancels with Escape and writes nothing for an untouched empty cell', () => {
    const { api } = setup();
    api.startEditingCell({ rowId: '1', colId: 'note' });
    const area = document.querySelector<HTMLTextAreaElement>('.st-cell-editor-large textarea')!;
    area.value = 'changed';
    key(area, 'Escape');
    expect(api.getRowNode('1')?.data.note).toBe('First line');
    expect(document.querySelector('.st-cell-editor-large')).toBeNull();

    api.startEditingCell({ rowId: '2', colId: 'note' });
    key(document.querySelector('.st-cell-editor-large textarea')!, 'Enter');
    expect(api.getRowNode('2')?.data.note).toBeNull();
  });
});
