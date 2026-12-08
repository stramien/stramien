import { describe, expect, it, vi } from 'vitest';
import type { GridApi } from '../src/index.js';
import { mountGrid } from './helpers.js';

interface Row {
  id: number;
  name: string;
}

const ROWS: Row[] = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Grace' },
];

// The tests in each block run in order: the first mounts or leaves something behind, the second
// checks that the afterEach cleanup removed it.
describe('mountGrid', () => {
  let previous: {
    api: GridApi<Row>;
    el: HTMLElement;
    destroy: ReturnType<typeof vi.spyOn>;
  } | null = null;

  it('mounts a grid in a container attached to document.body', () => {
    const { api, el } = mountGrid<Row>({
      rowData: ROWS,
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
    });
    expect(el.isConnected).toBe(true);
    expect(el.parentElement).toBe(document.body);
    expect(el.querySelector('.st-grid')).not.toBeNull();
    expect(api.getTotalRowCount()).toBe(2);
    previous = { api, el, destroy: vi.spyOn(api, 'destroy') };
  });

  it('destroys the grid and removes its container after the test', () => {
    expect(previous).not.toBeNull();
    expect(previous?.destroy).toHaveBeenCalledTimes(1);
    expect(previous?.el.isConnected).toBe(false);
    expect(document.querySelector('.st-grid')).toBeNull();
  });
});

describe('vitest.setup.ts', () => {
  it('leaves a stray element in document.body', () => {
    const stray = document.createElement('div');
    stray.className = 'stray-popover';
    document.body.appendChild(stray);
    expect(document.body.querySelector('.stray-popover')).not.toBeNull();
  });

  it('clears document.body after each test', () => {
    expect(document.body.querySelector('.stray-popover')).toBeNull();
    expect(document.body.childElementCount).toBe(0);
  });
});
