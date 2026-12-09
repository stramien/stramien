import type { CellEditorComponentParams, CellRendererParams, GridApi } from '@stramien/core';
import { act, type ReactNode, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StramienGrid, type StramienGridProps } from '../src/index.js';

interface Row {
  id: number;
  v: number;
}

const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  g.IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const errors: string[] = [];

function mount(ui: ReactNode): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container, {
    onUncaughtError: (e) => errors.push(`uncaught: ${(e as Error).message}`),
    onCaughtError: (e) => errors.push(`caught: ${(e as Error).message}`),
  });
  act(() => root?.render(ui));
  return container;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  errors.length = 0;
});

/** Lets tests reach into module-level test components. */
const probe: {
  api?: GridApi<Row>;
  setRows?: (rows: Row[]) => void;
  setTheme?: (t: 'light' | 'dark') => void;
  bump?: () => void;
  seen: number[];
} = { seen: [] };

const onGridReady = (e: { api: GridApi<Row> }) => {
  probe.api = e.api;
};

function ValueCell({ value }: CellRendererParams<Row, number>) {
  return <b className="rc">{String(value)}</b>;
}

function StatefulCell({ node }: CellRendererParams<Row, number>) {
  const [count, setCount] = useState(0);
  return (
    <button
      type="button"
      className="stateful-btn"
      data-row={node.id}
      onClick={() => setCount((c) => c + 1)}
    >
      {count}
    </button>
  );
}

function domRenderer({ value }: CellRendererParams<Row, number>) {
  const el = document.createElement('i');
  el.className = 'dom-cell';
  el.textContent = `#${value}`;
  return el as unknown as ReactNode;
}

function Boom(): ReactNode {
  throw new Error('boom');
}

const cols: StramienGridProps<Row>['columnDefs'] = [
  { field: 'id' },
  { field: 'v', cellRenderer: ValueCell, editable: true },
];
const getRowId = ({ data }: { data: Row }) => String(data.id);
const stableRows: Row[] = [{ id: 1, v: 1 }];
const idColumn: StramienGridProps<Row>['columnDefs'] = [{ field: 'id' }];

function LiveApp() {
  const [rows, setRows] = useState<Row[]>([
    { id: 1, v: 10 },
    { id: 2, v: 20 },
  ]);
  probe.setRows = setRows;
  return (
    <StramienGrid<Row>
      rowData={rows}
      columnDefs={cols}
      getRowId={getRowId}
      virtualization={false}
      onGridReady={onGridReady}
    />
  );
}

function CounterApp() {
  const [n, setN] = useState(0);
  probe.bump = () => setN((x) => x + 1);
  // Stable data props: only the callback changes between renders
  return (
    <StramienGrid<Row>
      rowData={stableRows}
      columnDefs={idColumn}
      onCellClicked={() => probe.seen.push(n)}
    />
  );
}

function ThemeApp() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  probe.setTheme = setTheme;
  return (
    <StramienGrid<Row>
      rowData={stableRows}
      columnDefs={idColumn}
      getRowId={({ data }) => String(data.id)}
      quickFilterText=""
      theme={theme}
      onGridReady={onGridReady}
    />
  );
}

function DetailApp() {
  const [n, setN] = useState(0);
  probe.bump = () => setN((x) => x + 1);
  return (
    <StramienGrid<Row>
      rowData={stableRows}
      columnDefs={idColumn}
      masterDetail
      // Inline on purpose: a new function every render
      detailCellRenderer={({ data }) => <span className="detail">{`detail ${data.id} ${n}`}</span>}
      onGridReady={onGridReady}
    />
  );
}

const texts = (el: HTMLElement) => [...el.querySelectorAll('.rc')].map((n) => n.textContent);

describe('React cell renderers', () => {
  it('survive value updates and editing without crashing the React root', async () => {
    const el = mount(<LiveApp />);
    await act(async () => {});
    expect(texts(el)).toEqual(['10', '20']);

    await act(async () =>
      probe.setRows?.([
        { id: 1, v: 11 },
        { id: 2, v: 20 },
      ]),
    );
    expect(texts(el)).toEqual(['11', '20']);

    await act(async () => probe.api?.startEditingCell({ rowId: '1', colId: 'v' }));
    expect(el.querySelector('.st-cell-editor-input')).not.toBeNull();
    await act(async () => probe.api?.stopEditing(true));

    expect(errors).toEqual([]);
    expect(el.querySelector('.st-grid')).not.toBeNull();
    expect(texts(el)).toEqual(['11', '20']);
  });

  it('mounts an unbranded function that returns a DOM element as DOM', async () => {
    const el = mount(
      <StramienGrid<Row>
        rowData={[{ id: 1, v: 5 }]}
        columnDefs={[{ field: 'v', cellRenderer: domRenderer }]}
      />,
    );
    await act(async () => {});
    expect(errors).toEqual([]);
    expect(el.querySelector('.dom-cell')?.textContent).toBe('#5');
  });

  it('isolates a throwing cell renderer from the rest of the app', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = mount(
      <div>
        <p className="outside">still here</p>
        <StramienGrid<Row>
          rowData={[{ id: 1, v: 5 }]}
          columnDefs={[{ field: 'v', cellRenderer: Boom }]}
        />
      </div>,
    );
    await act(async () => {});
    expect(el.querySelector('.outside')).not.toBeNull();
    expect(el.querySelector('.st-grid')).not.toBeNull();
    spy.mockRestore();
  });
});

describe('prop updates', () => {
  it('event callbacks see the latest props', async () => {
    probe.seen = [];
    const el = mount(<CounterApp />);
    await act(async () => probe.bump?.());
    await act(async () => probe.bump?.());
    (el.querySelector('.st-body-viewport .st-cell') as HTMLElement).click();
    expect(probe.seen).toEqual([2]);
  });

  it('does not undo applyTransaction or the user search when an unrelated prop changes', async () => {
    mount(<ThemeApp />);
    const api = probe.api as GridApi<Row>;
    await act(async () => {
      api.applyTransaction({ add: [{ id: 2, v: 2 }] });
      api.setQuickFilter('2');
    });
    await act(async () => probe.setTheme?.('dark'));
    expect(api.getTotalRowCount()).toBe(2);
    expect(api.getQuickFilter()).toBe('2');
    expect(api.getFilteredRowCount()).toBe(1);
  });

  it('keeps default row ids when getRowId is not passed', async () => {
    mount(
      <StramienGrid<Row>
        rowData={[{ id: 7, v: 1 }]}
        columnDefs={idColumn}
        onGridReady={onGridReady}
      />,
    );
    await act(async () => {});
    expect(probe.api?.getRowNode('0')?.data.id).toBe(7);
  });

  it('an inline detailCellRenderer does not re-render the grid on every parent render', async () => {
    const el = mount(<DetailApp />);
    await act(async () => probe.api?.setRowExpanded('0', true));
    const detailRow = el.querySelector('.st-detail-row');
    const bodyRow = el.querySelector('.st-body-viewport [role="row"]');
    expect(el.querySelector('.detail')?.textContent).toBe('detail 1 0');
    await act(async () => probe.bump?.());
    await act(async () => probe.bump?.());
    expect(el.querySelector('.st-detail-row')).toBe(detailRow);
    expect(el.querySelector('.st-body-viewport [role="row"]')).toBe(bodyRow);
    expect(errors).toEqual([]);
  });

  it('keeps React cell state when another field of the row changes', async () => {
    const statefulCols: StramienGridProps<Row>['columnDefs'] = [
      { field: 'v', cellRenderer: StatefulCell },
      { colId: 'label', valueGetter: ({ data }) => `#${data.id}` },
    ];
    const el = mount(
      <StramienGrid<Row>
        rowData={[{ id: 1, v: 1 }]}
        columnDefs={statefulCols}
        getRowId={getRowId}
        onGridReady={onGridReady}
      />,
    );
    await act(async () => {});
    const btn = el.querySelector('.stateful-btn') as HTMLButtonElement;
    await act(async () => btn.click());
    expect(btn.textContent).toBe('1');

    // Same value for 'v', new row object: the cell re-renders with new params, keeps state
    await act(async () => probe.api?.applyTransaction({ update: [{ id: 1, v: 1 }] }));
    expect(el.querySelector('.stateful-btn')).toBe(btn);
    expect(btn.textContent).toBe('1');
    expect(errors).toEqual([]);
  });

  it('works under StrictMode double mounting', async () => {
    const el = mount(
      <StrictMode>
        <StramienGrid<Row> rowData={[{ id: 1, v: 3 }]} columnDefs={cols} getRowId={getRowId} />
      </StrictMode>,
    );
    await act(async () => {});
    expect(el.querySelectorAll('.st-grid')).toHaveLength(1);
    expect(el.querySelector('.rc')?.textContent).toBe('3');
    expect(errors).toEqual([]);
  });

  it('preserves React cell useState across virtual scroll steps while row stays in window (#2)', async () => {
    const manyRows: Row[] = Array.from({ length: 500 }, (_, i) => ({ id: i, v: i }));
    const statefulCols: StramienGridProps<Row>['columnDefs'] = [
      { field: 'id', width: 80 },
      { field: 'v', width: 120, cellRenderer: StatefulCell },
    ];

    const el = mount(
      <StramienGrid<Row>
        rowData={manyRows}
        columnDefs={statefulCols}
        getRowId={getRowId}
        rowHeight={40}
        virtualization={{ enabled: true, overscan: 4, threshold: 50 }}
        onGridReady={onGridReady}
      />,
    );
    await act(async () => {});

    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    await act(async () => probe.api?.refreshCells());

    const btn10 = el.querySelector('.stateful-btn[data-row="10"]') as HTMLButtonElement;
    expect(btn10).not.toBeNull();
    expect(btn10.textContent).toBe('0');

    await act(async () => {
      btn10.click();
    });
    expect(btn10.textContent).toBe('1');

    // Scroll down by 280px (window shifts from [0..15) -> [3..22); row 10 stays in the window)
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    await act(async () => {
      viewport.scrollTop = 280;
      viewport.dispatchEvent(new Event('scroll'));
    });
    rafSpy.mockRestore();

    const btn10After = el.querySelector('.stateful-btn[data-row="10"]') as HTMLButtonElement;
    expect(btn10After).toBe(btn10);
    expect(btn10After.textContent).toBe('1');
    expect(el.querySelector('.stateful-btn[data-row="0"]')).toBeNull();
    expect(el.querySelector('.stateful-btn[data-row="18"]')).not.toBeNull();
    expect(errors).toEqual([]);
  });
});

function ReactStepEditor(props: CellEditorComponentParams<Row, number>) {
  const [n, setN] = useState(props.value);
  return (
    <button
      type="button"
      className="step-editor"
      onClick={() => {
        setN(n + 5);
        props.setValue(n + 5);
      }}
    >
      {n}
    </button>
  );
}

describe('React custom cell editors', () => {
  it('mounts a React component editor by name, focuses it and commits its typed value', async () => {
    const changed: unknown[] = [];
    const el = mount(
      <StramienGrid<Row>
        rowData={[{ id: 1, v: 1 }]}
        columnDefs={[{ field: 'v', editable: true, cellEditor: () => 'step' }]}
        cellEditors={{ step: ReactStepEditor }}
        getRowId={getRowId}
        onGridReady={onGridReady}
        onCellValueChanged={(e) => changed.push(e.newValue)}
      />,
    );
    await act(async () => {});
    await act(async () => probe.api?.startEditingCell({ rowId: '1', colId: 'v' }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    const btn = el.querySelector('.step-editor') as HTMLButtonElement;
    expect(btn.textContent).toBe('1');
    expect(document.activeElement).toBe(btn);
    await act(async () => btn.click());
    expect(btn.textContent).toBe('6');
    await act(async () => probe.api?.stopEditing());
    expect(changed).toEqual([6]);
    expect(el.querySelector('.step-editor')).toBeNull();
    expect(el.querySelector('.st-cell[data-st-col-id="v"]')?.textContent).toBe('6');
    expect(errors).toEqual([]);
  });
});

const feed: { setRows?: (rows: Row[]) => void; seen: number[] } = { seen: [] };

function Feed() {
  const [rows, set] = useState<Row[]>([{ id: 1, v: 1 }]);
  feed.setRows = set;
  return (
    <div style={{ height: 400 }}>
      <StramienGrid<Row>
        rowData={rows}
        columnDefs={[{ field: 'v' }]}
        getRowId={({ data }) => String(data.id)}
        onRowsNearEnd={(e) => feed.seen.push(e.rowCount)}
      />
    </div>
  );
}

describe('onRowsNearEnd', () => {
  it('fires for a short grid and again when the rowData prop grows', () => {
    feed.seen = [];
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    const flush = () => {
      while (frames.length) frames.shift()!(0);
    };
    mount(<Feed />);
    act(flush);
    expect(feed.seen).toEqual([1]);
    act(() =>
      feed.setRows!([
        { id: 1, v: 1 },
        { id: 2, v: 2 },
      ]),
    );
    act(flush);
    expect(feed.seen).toEqual([1, 2]);
    vi.restoreAllMocks();
  });
});

const eventCalls: string[] = [];
const eventRows: Row[] = [{ id: 1, v: 1 }];
const eventCols = [{ field: 'v' }];

function EventProbe({ theme, columns }: { theme: 'light' | 'dark'; columns: string }) {
  return (
    <StramienGrid<Row>
      rowData={eventRows}
      columnDefs={eventCols}
      getRowId={({ data }) => String(data.id)}
      theme={theme}
      localeText={{ columns }}
      onGridReady={onGridReady}
      onModelUpdated={() => eventCalls.push('model')}
      onThemeChanged={(e) => eventCalls.push(`theme ${e.theme}`)}
      onLocaleTextChanged={(e) => eventCalls.push(`locale ${e.localeText?.columns}`)}
    />
  );
}

describe('onModelUpdated, onThemeChanged and onLocaleTextChanged', () => {
  it('calls the props', () => {
    mount(<EventProbe theme="light" columns="Columns" />);
    eventCalls.length = 0;
    act(() => root?.render(<EventProbe theme="dark" columns="Kolommen" />));
    act(() => probe.api!.applyTransaction({ add: [{ id: 2, v: 2 }] }));
    // New texts run the rows again (cells may show them)
    expect(eventCalls).toEqual(['model', 'theme dark', 'locale Kolommen', 'model']);
  });
});

describe('0.17 options through the React adapter', () => {
  it('forwards rowDragManaged and calls the latest onRowDragEnd', () => {
    const seen: string[] = [];
    const rows: Row[] = [
      { id: 1, v: 10 },
      { id: 2, v: 20 },
      { id: 3, v: 30 },
    ];
    const el = mount(
      <div style={{ height: 300 }}>
        <StramienGrid<Row>
          rowData={rows}
          columnDefs={[{ colId: 'drag', rowDrag: true, headerName: '' }, { field: 'v' }]}
          getRowId={({ data }) => String(data.id)}
          rowDragManaged
          onRowDragEnd={({ data, fromIndex, toIndex }) =>
            seen.push(`${data.id}:${fromIndex}->${toIndex}`)
          }
        />
      </div>,
    );
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="1"] .st-cell[data-st-col-id="v"]',
    )!;
    cell.focus();
    act(() => {
      cell.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
      );
    });
    expect(seen).toEqual(['1:0->1']);
    const order = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')].map(
      (r) => r.dataset.stRowId,
    );
    expect(order).toEqual(['2', '1', '3']);
  });
});
