import type { CellRendererParams, GridApi } from '@stramien/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StramienGrid } from '../src/index.js';

interface Row {
  id: number;
  v: number | null;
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
  vi.restoreAllMocks();
});

/** Throws while the value is missing, like `value.toFixed()` during a live feed gap. */
function Fixed({ value }: CellRendererParams<Row, number>) {
  return <b className="fixed-cell">{(value as number).toFixed(1)}</b>;
}

let renders = 0;

/** Fixed, counting how often React runs it. */
function Counted(p: CellRendererParams<Row, number>) {
  renders++;
  return Fixed(p);
}

describe('React cell error boundary', () => {
  it('renders the cell again once its params change after a throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let api: GridApi<Row> | undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container, { onCaughtError: () => {}, onUncaughtError: () => {} });
    act(() =>
      root?.render(
        <div style={{ height: 400 }}>
          <StramienGrid<Row>
            rowData={[
              { id: 1, v: null },
              { id: 2, v: 2 },
            ]}
            getRowId={({ data }) => String(data.id)}
            columnDefs={[{ field: 'id' }, { field: 'v', cellRenderer: Fixed as never }]}
            onGridReady={(e) => {
              api = e.api;
            }}
          />
        </div>,
      ),
    );
    await act(async () => {});
    const texts = () =>
      [...(container?.querySelectorAll('.fixed-cell') ?? [])].map((n) => n.textContent);
    expect(texts()).toEqual(['2.0']);

    await act(async () => {
      api?.applyTransaction({ update: [{ id: 1, v: 3 }] });
    });
    await act(async () => {});

    expect(texts()).toEqual(['3.0', '2.0']);
  });

  it('logs a failure from a params update once and recovers on the next good value', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boundaryLogs = () =>
      errors.mock.calls.filter((c) => c[0] === '[stramien] A cell renderer threw an error').length;
    renders = 0;
    let api: GridApi<Row> | undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container, { onCaughtError: () => {}, onUncaughtError: () => {} });
    act(() =>
      root?.render(
        <div style={{ height: 400 }}>
          <StramienGrid<Row>
            rowData={[{ id: 1, v: 1 }]}
            getRowId={({ data }) => String(data.id)}
            columnDefs={[{ field: 'v', cellRenderer: Counted as never }]}
            onGridReady={(e) => {
              api = e.api;
            }}
          />
        </div>,
      ),
    );
    await act(async () => {});
    const texts = () =>
      [...(container?.querySelectorAll('.fixed-cell') ?? [])].map((n) => n.textContent);
    expect(texts()).toEqual(['1.0']);
    expect(boundaryLogs()).toBe(0);

    await act(async () => {
      api?.applyTransaction({ update: [{ id: 1, v: null }] });
    });
    await act(async () => {});
    expect(texts()).toEqual([]);
    expect(boundaryLogs()).toBe(1);
    const rendersAfterFailure = renders;

    // A re-render with the same failure must not retry the renderer
    await act(async () => {});
    expect(renders).toBe(rendersAfterFailure);

    await act(async () => {
      api?.applyTransaction({ update: [{ id: 1, v: 7 }] });
    });
    await act(async () => {});
    expect(texts()).toEqual(['7.0']);
    expect(boundaryLogs()).toBe(1);
  });
});
