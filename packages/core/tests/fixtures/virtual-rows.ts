/**
 * A virtualized grid of 1000 numbered rows in a 400px viewport, with a helper that scrolls it and
 * runs the frame the scroll schedules. Shared by the viewport, body-view and grid integration
 * tests.
 *
 * Hosts are removed after each test. Grids are not destroyed: the tests that need it call
 * `api.destroy()` themselves.
 */
import { afterEach, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../../src/index.js';

export type Row = { id: number; name: string; n: number };

export const ROW_HEIGHT = 40;

export const makeRows = (count: number): Row[] =>
  Array.from({ length: count }, (_, id) => ({ id, name: `Row ${id}`, n: id }));

/** Elements removed after each test: the grid hosts, and anything a test adds itself. */
export const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

export function setup(options: Partial<GridOptions<Row>> = {}, viewportHeight = 400) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [{ field: 'name' }, { field: 'n' }],
    rowData: makeRows(1000),
    getRowId: ({ data }) => String(data.id),
    rowHeight: ROW_HEIGHT,
    virtualization: { enabled: true, overscan: 4, threshold: 50 },
    ...options,
  });
  const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: viewportHeight, configurable: true });
  const scrollTo = (top: number) => {
    // Run the frame the scroll schedules once the handler has stored its id
    let frame: FrameRequestCallback | undefined;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frame = cb;
      return 1;
    });
    viewport.scrollTop = top;
    viewport.dispatchEvent(new Event('scroll'));
    raf.mockRestore();
    frame?.(0);
  };
  scrollTo(0);
  const cell = (rowId: number | string, colId: string) =>
    el.querySelector<HTMLElement>(`.st-row[data-st-row-id="${rowId}"] [data-st-col-id="${colId}"]`);
  const renderedIds = () =>
    [...el.querySelectorAll<HTMLElement>('.st-body-center-inner .st-row')].map(
      (r) => r.dataset.stRowId,
    );
  return { el, api, viewport, scrollTo, cell, renderedIds };
}
