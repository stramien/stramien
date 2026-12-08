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
});
