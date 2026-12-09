/**
 * A tree of device owners and their devices: one owner row with two devices, and a device under
 * a group ("g") that has no row of its own. `grid()` mounts it as tree data, fully expanded, with
 * a text, a set and a number filter, and a summed column. Shared by the tree data, filter, cell
 * and viewport tests.
 *
 * Hosts are removed after each test. Grids are not destroyed: the tests call `api.destroy()`.
 */
import { afterEach } from 'vitest';
import { createGrid, type GridOptions } from '../../src/index.js';

export interface Device {
  id: string;
  path: string[];
  name: string;
  devId: string;
  type: string;
  battery: number;
  drift: number;
}

export const devices = (): Device[] => [
  { id: 'o1', path: ['o1'], name: 'Anouk Mulder', devId: '', type: '', battery: 0, drift: 0 },
  {
    id: 'd1',
    path: ['o1', 'd1'],
    name: 'Pixel 8a',
    devId: 'mdm:pixel-01',
    type: 'Phone',
    battery: 15,
    drift: 1,
  },
  {
    id: 'd2',
    path: ['o1', 'd2'],
    name: 'Tab S9',
    devId: 'mdm:tab-02',
    type: 'Tablet',
    battery: 55,
    drift: 0,
  },
  {
    id: 'd3',
    path: ['g', 'd3'],
    name: 'Rugged X',
    devId: 'mdm:rug-03',
    type: '',
    battery: 80,
    drift: 1,
  },
];

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

export function grid(extra: Partial<GridOptions<Device>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Device>(el, {
    rowData: devices(),
    getRowId: ({ data }) => data.id,
    treeData: true,
    getDataPath: (d) => d.path,
    groupDefaultExpanded: -1,
    columnDefs: [
      { field: 'name', cellSubtitle: ({ data }) => data.devId, filter: 'text' },
      { field: 'type', filter: 'set', floatingFilter: true },
      { field: 'battery', dataType: 'number', filter: 'number', floatingFilter: true },
      { field: 'drift', aggFunc: 'sum', filter: 'number' },
    ],
    ...extra,
  });
  const row = (id: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-body-center .st-row[data-st-row-id$="${id}"]`,
    );
  const cell = (id: string, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id$="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    );
  return { el, api, row, cell };
}
