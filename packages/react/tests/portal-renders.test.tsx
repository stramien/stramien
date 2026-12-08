import type { CellRendererParams, GridApi } from '@stramien/core';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { StramienGrid } from '../src/index.js';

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

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

/** Render count per row id. */
const renders = new Map<number, number>();
const renderedIds = () => [...renders.keys()].sort((a, b) => a - b);

/** A plain (not memoised) function component, the most common kind of cell renderer. */
function PlainCell({ data, value }: CellRendererParams<Row, number>) {
  const id = data?.id ?? -1;
  renders.set(id, (renders.get(id) ?? 0) + 1);
  return <b className="plain-cell">{String(value)}</b>;
}

const rows: Row[] = Array.from({ length: 500 }, (_, i) => ({ id: i, v: i }));
const columnDefs = [{ field: 'v' as const, cellRenderer: PlainCell as never }];
const getRowId = ({ data }: { data: Row }) => String(data.id);

let bump: () => void = () => {};
let api: GridApi<Row> | undefined;

function App() {
  const [n, setN] = useState(0);
  bump = () => setN((x) => x + 1);
  return (
    <div style={{ height: 400 }}>
      <span className="parent-counter">{n}</span>
      <StramienGrid<Row>
        rowData={rows}
        columnDefs={columnDefs}
        getRowId={getRowId}
        // An inline function prop, as most apps write it
        onGridReady={(e) => {
          api = e.api;
        }}
      />
    </div>
  );
}

const cellRenders = { n: 0 };

function CountedCell({ value }: CellRendererParams<Row, number>) {
  cellRenders.n++;
  return <b>{String(value)}</b>;
}

const detailCols = [{ field: 'v' as const, cellRenderer: CountedCell as never }];

function DetailApp() {
  const [n, setN] = useState(0);
  bump = () => setN((x) => x + 1);
  return (
    <div style={{ height: 400 }}>
      <StramienGrid<Row>
        rowData={rows.slice(0, 3)}
        columnDefs={detailCols}
        getRowId={getRowId}
        masterDetail
        // Inline on purpose: it reads the parent's state
        detailCellRenderer={({ data }) => <span className="detail">{`${data.id}:${n}`}</span>}
        onGridReady={(e) => {
          api = e.api;
        }}
      />
    </div>
  );
}

const settle = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
};

async function mountApp() {
  renders.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(<App />));
  await settle();
  const mounted = renderedIds();
  expect(mounted.length).toBeGreaterThan(5);
  renders.clear();
  return mounted;
}

describe('React portal cells re-render only when their own params change', () => {
  it('does not re-render any cell when the parent re-renders', async () => {
    await mountApp();
    await act(async () => bump());
    await settle();
    expect(container?.querySelector('.parent-counter')?.textContent).toBe('1');
    expect(renderedIds()).toEqual([]);
  });

  it('renders only the newly mounted cells on a scroll', async () => {
    const mounted = await mountApp();
    const viewport = container?.querySelector<HTMLElement>('.st-body-viewport');
    expect(viewport).toBeTruthy();
    await act(async () => {
      viewport!.scrollTop = 3 * 40;
      viewport!.dispatchEvent(new Event('scroll'));
    });
    await settle();
    await settle();
    const rendered = renderedIds();
    expect(rendered.length).toBeGreaterThan(0);
    // Every rendered cell is a row that was not mounted before the scroll
    expect(rendered.filter((id) => mounted.includes(id))).toEqual([]);
  });

  it('re-renders only the updated row on a transaction', async () => {
    await mountApp();
    await act(async () => {
      api?.applyTransaction({ update: [{ id: 5, v: 999 }] });
    });
    await settle();
    expect(renderedIds()).toEqual([5]);
    const texts = [...(container?.querySelectorAll('.plain-cell') ?? [])].map((n) => n.textContent);
    expect(texts).toContain('999');
  });

  it('still re-renders an inline detailCellRenderer with the latest parent state', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root?.render(<DetailApp />));
    await act(async () => api?.setRowExpanded('0', true));
    await settle();
    expect(container.querySelector('.detail')?.textContent).toBe('0:0');
    expect(cellRenders.n).toBeGreaterThan(0);
    cellRenders.n = 0;
    await act(async () => bump());
    await settle();
    expect(container.querySelector('.detail')?.textContent).toBe('0:1');
    // The detail panel follows the new prop; the ordinary cells are not re-rendered
    expect(cellRenders.n).toBe(0);
  });
});
