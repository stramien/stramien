import type { CellRendererParams, GridApi } from '@stramien/core';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { StramienGrid } from '../src/index.js';

// renderer-23 (C88): sorting and filtering keep the React cells of rows that stay displayed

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

function Counter({ data }: CellRendererParams<Row, number>) {
  const [n, setN] = useState(0);
  return (
    <button type="button" className="counter" data-row={data?.id} onClick={() => setN(n + 1)}>
      {n}
    </button>
  );
}

describe('React cells across sort and filter', () => {
  it('keep their useState', async () => {
    let api: GridApi<Row> | undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const el = container;
    act(() =>
      root?.render(
        <StramienGrid<Row>
          rowData={Array.from({ length: 10 }, (_, i) => ({ id: i, v: i % 4 }))}
          columnDefs={[{ field: 'id' }, { field: 'v', cellRenderer: Counter }]}
          getRowId={(p) => String(p.data.id)}
          onGridReady={(e) => {
            api = e.api;
          }}
        />,
      ),
    );
    await act(async () => {});
    const btn = () => el.querySelector<HTMLButtonElement>('.counter[data-row="3"]');
    const first = btn()!;
    await act(async () => first.click());
    expect(first.textContent).toBe('1');

    await act(async () => api?.setSortModel([{ colId: 'v', sort: 'desc' }]));
    expect(btn()).toBe(first);
    expect(first.textContent).toBe('1');

    await act(async () =>
      api?.setFilterModel({ v: { filterType: 'number', operator: 'equals', value: 3 } }),
    );
    expect(api?.getFilteredRowCount()).toBe(2);
    expect(btn()).toBe(first);
    expect(first.textContent).toBe('1');
  });
});
