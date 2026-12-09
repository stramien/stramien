import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ColumnController } from '../src/columns/column-controller.js';
import { type ColDef, createGrid, type GridApi, type GridOptions } from '../src/index.js';

type Row = { title: string; owner: string; due: string; amount: number };

let surface = 365;
let hosts: HTMLElement[] = [];
beforeEach(() => {
  surface = 365;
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

const drag: ColDef<Row> = { colId: 'drag', rowDrag: true, headerName: '', width: 44 };
// 44 + 256 + 150 + 120 + 130 = 700px defined
const tasksColumns: ColDef<Row>[] = [
  drag,
  { field: 'title', width: 256 },
  { field: 'owner', width: 150 },
  { field: 'due', width: 120 },
  { field: 'amount', width: 130 },
];

function grid(extra: Partial<GridOptions<Row>> = {}): { api: GridApi<Row>; el: HTMLElement } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: [{ title: 'Write the docs', owner: 'Ann', due: '2026-12-01', amount: 6123.5 }],
    columnDefs: tasksColumns,
    fitColumns: true,
    ...extra,
  });
  return { api, el };
}
const widthsById = (api: GridApi<Row>) =>
  Object.fromEntries(
    api
      .getColumns()
      .filter((c) => !c.hide)
      .map((c) => [c.colId, c.width]),
  );

describe('fitColumns only grows columns', () => {
  it('keeps every defined width in a narrow viewport and lets the body scroll sideways', () => {
    const { api, el } = grid();
    expect(widthsById(api)).toEqual({ drag: 44, title: 256, owner: 150, due: 120, amount: 130 });
    const inner = el.querySelector<HTMLElement>('.st-body-center-inner');
    expect(inner?.style.width).toBe('700px');
  });

  it('grows the data columns proportionally in a wider viewport; the grip stays 44', () => {
    surface = 1356; // 44 + 2 x 656
    const { api } = grid();
    expect(widthsById(api)).toEqual({ drag: 44, title: 512, owner: 300, due: 240, amount: 260 });
  });

  it('shrinks back to the defined widths, not below, when the viewport narrows', () => {
    const ctrl = new ColumnController<Row>();
    ctrl.setFitColumns(true);
    ctrl.setColumnDefs(tasksColumns);
    ctrl.setViewportWidth(1356);
    ctrl.setViewportWidth(365);
    expect(ctrl.getAllColumns().map((c) => c.width)).toEqual([44, 256, 150, 120, 130]);
  });

  it('lets a column without a defined width shrink down to its minWidth', () => {
    surface = 300;
    const { api } = grid({
      columnDefs: [
        { field: 'title', width: 200 },
        { field: 'owner' }, // 160 by default, no width of its own
      ],
    });
    expect(widthsById(api)).toEqual({ title: 200, owner: 100 });
  });

  it('takes defaultColDef.width as a defined width', () => {
    surface = 200;
    const { api } = grid({
      defaultColDef: { width: 120 },
      columnDefs: [{ field: 'title' }, { field: 'owner' }],
    });
    expect(widthsById(api)).toEqual({ title: 120, owner: 120 });
  });
});

describe('row-drag grip columns', () => {
  it('keeps an explicit width below 64px when no minWidth is given', () => {
    const { api } = grid({ fitColumns: false });
    const col = api.getColumns().find((c) => c.colId === 'drag')!;
    expect(col.width).toBe(44);
    expect(col.minWidth).toBe(44);
  });

  it('still honours an explicit minWidth over the width', () => {
    const { api } = grid({
      fitColumns: false,
      columnDefs: [{ ...drag, minWidth: 80 }, { field: 'title' }],
    });
    expect(api.getColumns()[0]!.width).toBe(80);
  });

  it('is left out of fitting', () => {
    surface = 1356;
    const { api } = grid();
    expect(widthsById(api).drag).toBe(44);
  });

  it('has no column menu button, while data columns keep theirs', () => {
    const { el } = grid();
    const header = (id: string) =>
      el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${id}"]`);
    expect(header('drag')).not.toBeNull();
    expect(header('drag')!.querySelector('.st-menu-btn')).toBeNull();
    expect(header('title')!.querySelector('.st-menu-btn')).not.toBeNull();
  });

  it('treats a rowDrag column that shows a field as a data column', () => {
    surface = 800;
    const { api, el } = grid({
      columnDefs: [
        { field: 'title', rowDrag: true, width: 100 },
        { field: 'owner', width: 100 },
      ],
    });
    expect(widthsById(api)).toEqual({ title: 400, owner: 400 });
    const cell = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="title"]');
    expect(cell?.querySelector('.st-menu-btn')).not.toBeNull();
  });
});
