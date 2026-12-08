import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridApi, MountedComponentHandle, ResolvedColDef, RowNode } from '../src/api/types.js';
import type { ResolvedCellEditor } from '../src/editing/cell-editors.js';
import type { LocaleTextKey } from '../src/i18n/locale-text.js';
import { CellEditorController, type CellEditorDeps } from '../src/renderer/cell-editor.js';

/** CellEditorController on its own, with stub deps: no grid, no createGrid. */

type Row = { name: string; done: boolean };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function col(colId: string): ResolvedColDef<Row, unknown> {
  return { colId, field: colId, headerName: colId, pinned: null } as ResolvedColDef<Row, unknown>;
}

function setup() {
  const rootEl = document.createElement('div');
  document.body.appendChild(rootEl);
  hosts.push(rootEl);
  const rows: RowNode<Row>[] = [
    { id: 'r1', data: { name: 'Ada', done: false } } as RowNode<Row>,
    { id: 'r2', data: { name: 'Bo', done: true } } as RowNode<Row>,
  ];
  const cols = [col('name'), col('done')];
  const cells = new Map<string, HTMLDivElement>();
  for (const [r, row] of rows.entries()) {
    for (const [c, column] of cols.entries()) {
      const cell = document.createElement('div');
      cell.className = 'st-cell';
      cell.tabIndex = -1;
      cell.dataset.stRowIndex = String(r);
      cell.dataset.stColIndex = String(c);
      cell.textContent = String(row.data[column.colId as keyof Row]);
      rootEl.appendChild(cell);
      cells.set(`${row.id}\u0001${column.colId}`, cell);
    }
  }
  const api = {
    getRowNode: (id: string) => rows.find((r) => r.id === id),
  } as unknown as GridApi<Row>;
  const editorFor = (c: ResolvedColDef<Row, unknown>): ResolvedCellEditor =>
    c.colId === 'done'
      ? { kind: 'builtin', type: 'checkbox', params: {} }
      : { kind: 'builtin', type: 'text', params: {} };
  const commits: Array<[string, string, unknown]> = [];
  const deps: CellEditorDeps<Row> = {
    isCellEditable: () => true,
    resolveCellEditor: (_node, c) => editorFor(c),
    onCommitCellEdit: vi.fn((rowId: string, colId: string, value: unknown) => {
      commits.push([rowId, colId, value]);
      return { ok: true as const };
    }),
    getApi: () => api,
    getDisplayedColumnsFlat: () => cols,
    getDisplayedRows: () => rows,
    getMountAdapter: () => undefined,
    getDistinctValues: () => [],
    findBodyCell: (rowId, colId) => cells.get(`${rowId}\u0001${colId}`) ?? null,
    populateBodyCellContent: vi.fn((cell: HTMLDivElement, node: RowNode<Row>, c) => {
      cell.textContent = String(node.data[c.colId as keyof Row]);
    }),
    ensureRowRendered: vi.fn(),
    isCellCovered: () => false,
    focusGridCell: vi.fn(),
    bodyViewportEl: document.createElement('div'),
    bodyCenterEl: document.createElement('div'),
    mountedHandleMap: new Map<string, MountedComponentHandle>(),
    checkbox: {
      isCheckboxCell: (_node, c) => c.colId === 'done',
      toggleCheckboxCell: vi.fn(() => true),
    },
  };
  const ctx = {
    t: (key: LocaleTextKey) => key,
    announce: vi.fn(),
    safeDestroy: (handle: { destroy(): void }) => handle.destroy(),
    isDestroyed: () => false,
    rootEl,
    anchorName: '--st-anchor-test',
  };
  const editor = new CellEditorController<Row>(ctx, deps);
  return { editor, deps, cells, commits };
}

describe('CellEditorController', () => {
  it('opens a text editor in the cell and commits the typed value on Enter', () => {
    const { editor, cells, commits } = setup();
    expect(editor.startEditingCell('r1', 'name')).toBe(true);
    const cell = cells.get('r1\u0001name')!;
    expect(editor.isEditing('r1', 'name')).toBe(true);
    expect(editor.current?.colId).toBe('name');
    const input = cell.querySelector<HTMLInputElement>('input.st-cell-editor-input')!;
    expect(input.value).toBe('Ada');
    input.value = 'Ana';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(commits).toEqual([['r1', 'name', 'Ana']]);
    expect(editor.current).toBeNull();
    expect(cell.classList.contains('st-cell-editing')).toBe(false);
  });

  it('suspends an edit with its typed text and resumes it in the same cell', () => {
    const { editor, cells, commits } = setup();
    editor.startEditingCell('r1', 'name');
    const input = cells.get('r1\u0001name')!.querySelector<HTMLInputElement>('input')!;
    input.value = 'Ana';
    const suspended = editor.suspend();
    expect(suspended).toMatchObject({ rowId: 'r1', colId: 'name', value: 'Ana', changed: true });
    expect(editor.current).toBeNull();
    editor.resumeSuspendedEdit(suspended!);
    const resumed = cells.get('r1\u0001name')!.querySelector<HTMLInputElement>('input')!;
    expect(resumed.value).toBe('Ana');
    expect(editor.isEditing('r1', 'name')).toBe(true);
    expect(commits).toEqual([]);
  });

  it('cancels with stopEditing(true) and renders the cell again', () => {
    const { editor, deps, cells, commits } = setup();
    editor.startEditingCell('r1', 'name');
    editor.stopEditing(true);
    expect(commits).toEqual([]);
    expect(deps.populateBodyCellContent).toHaveBeenCalled();
    expect(cells.get('r1\u0001name')!.textContent).toBe('Ada');
  });

  it('toggles a checkbox cell through the checkbox port instead of opening an editor', () => {
    const { editor, deps } = setup();
    editor.activateEditableCell('r2', 'done');
    expect(deps.checkbox.toggleCheckboxCell).toHaveBeenCalledWith('r2', 'done');
    expect(editor.current).toBeNull();
  });
});
