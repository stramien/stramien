import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColumnController } from '../src/columns/column-controller.js';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { a: number; b: number; c: number };

let surface = 800;
let hosts: HTMLElement[] = [];
beforeEach(() => {
  surface = 800;
  // jsdom has no layout: the unpinned area is as wide as the grid (these grids pin nothing)
  const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')!;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains('st-body-center')) return surface;
    return real.get!.call(this) as number;
  });
});
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function grid(extra: Partial<GridOptions<Row>> = {}): GridApi<Row> {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return createGrid<Row>(el, {
    rowData: [{ a: 1, b: 2, c: 3 }],
    columnDefs: [
      { field: 'a', width: 100 },
      { field: 'b', width: 200 },
      { field: 'c', width: 100 },
    ],
    fitColumns: true,
    ...extra,
  });
}
const widths = (api: GridApi<Row>) =>
  api
    .getColumns()
    .filter((c) => !c.hide)
    .map((c) => c.width);

describe('fitColumns', () => {
  it('fills the width in proportion to the defined widths', () => {
    expect(widths(grid())).toEqual([200, 400, 200]);
  });

  it('keeps a column the user resized and fits the others around it', () => {
    const api = grid();
    api.setColumnWidth('b', 300);
    expect(widths(api)).toEqual([250, 300, 250]);
  });

  it('saves only the chosen width, and restores it', () => {
    const api = grid();
    api.setColumnWidth('b', 300);
    const state = api.getState();
    expect(state.columns.map((c) => c.width)).toEqual([undefined, 300, undefined]);
    const restored = grid({ initialState: { columns: state.columns } });
    expect(widths(restored)).toEqual([250, 300, 250]);
  });

  it('lets a resized column fit again after resetState', () => {
    const api = grid();
    api.setColumnWidth('b', 300);
    api.resetState();
    expect(widths(api)).toEqual([200, 400, 200]);
  });

  it('refits when a column is hidden or shown', () => {
    const api = grid();
    api.setColumnVisible('c', false);
    expect(widths(api)).toEqual([267, 533]);
    api.setColumnVisible('c', true);
    expect(widths(api)).toEqual([200, 400, 200]);
  });

  it('never goes below the defined widths: the grid scrolls instead', () => {
    surface = 150;
    const api = grid({ defaultColDef: { minWidth: 80 } });
    expect(widths(api)).toEqual([100, 200, 100]);
  });

  it('can be switched on and off at runtime', () => {
    const api = grid({ fitColumns: false });
    expect(widths(api)).toEqual([100, 200, 100]);
    api.updateOptions({ fitColumns: true });
    expect(widths(api)).toEqual([200, 400, 200]);
  });

  it('follows the width when the grid resizes', () => {
    const ctrl = new ColumnController<Row>();
    ctrl.setFitColumns(true);
    ctrl.setColumnDefs([
      { field: 'a', width: 100 },
      { field: 'b', width: 300 },
    ]);
    ctrl.setViewportWidth(800);
    expect(ctrl.getAllColumns().map((c) => c.width)).toEqual([200, 600]);
    ctrl.setViewportWidth(1001);
    expect(ctrl.getAllColumns().map((c) => c.width)).toEqual([250, 751]);
  });
});

describe('flex', () => {
  it('fills the width left over exactly', () => {
    const api = grid({
      fitColumns: false,
      columnDefs: [
        { field: 'a', width: 101 },
        { field: 'b', flex: 1 },
        { field: 'c', flex: 1 },
      ],
    });
    // 699px left over: halves of 349.5 used to lose a pixel to rounding down
    const w = widths(api);
    expect(w[0]).toBe(101);
    expect(w[1]! + w[2]!).toBe(699);
  });
});
