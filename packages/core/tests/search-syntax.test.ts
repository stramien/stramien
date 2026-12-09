import { describe, expect, it } from 'vitest';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Device = {
  id: number;
  name: string;
  status: string;
  battery: number;
  city: string;
  installed: string;
  note: string;
};

const devices = (): Device[] => [
  {
    id: 1,
    name: 'Hall sensor',
    status: 'online',
    battery: 12,
    city: 'New York',
    installed: '2023-05-01',
    note: 'Check 10:30',
  },
  {
    id: 2,
    name: 'Door sensor',
    status: 'offline',
    battery: 80,
    city: 'Amsterdam',
    installed: '2024-02-10',
    note: 'ok',
  },
  {
    id: 3,
    name: 'Roof station',
    status: 'on hold',
    battery: 45,
    city: 'Berlin',
    installed: '2024-11-30',
    note: 'see https://x.io',
  },
  {
    id: 4,
    name: 'Café meter',
    status: 'online',
    battery: 100,
    city: 'Amsterdam',
    installed: '2025-01-15',
    note: '-500 kWh',
  },
];

function setup(options: Partial<GridOptions<Device>> = {}) {
  const { api } = mountGrid<Device>({
    rowData: devices(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name', headerName: 'Device name' },
      { field: 'status' },
      { field: 'battery', dataType: 'number' },
      { field: 'city' },
      { field: 'installed', dataType: 'date' },
      { field: 'note' },
    ],
    ...options,
  });
  const ids = (query: string) => {
    api.setQuickFilter(query);
    return api.getDisplayedRows().map((n) => n.data.id);
  };
  return { api, ids };
}

describe('search syntax', () => {
  it('matches column:value, also by header name with spaces removed', () => {
    const { ids } = setup();
    expect(ids('status:online')).toEqual([1, 4]);
    expect(ids('devicename:sensor')).toEqual([1, 2]);
    expect(ids('Status:ON')).toEqual([1, 3, 4]);
  });

  it('compares numbers and dates', () => {
    const { ids } = setup();
    expect(ids('battery<20')).toEqual([1]);
    expect(ids('battery>=80')).toEqual([2, 4]);
    expect(ids('battery:45')).toEqual([3]);
    expect(ids('installed>2024-01-01')).toEqual([2, 3, 4]);
    expect(ids('installed<2024-03')).toEqual([1, 2]);
  });

  it('takes quoted values, exact matches and excluded terms', () => {
    const { ids } = setup();
    expect(ids('city:"new york"')).toEqual([1]);
    expect(ids('status="on hold"')).toEqual([3]);
    expect(ids('status=on')).toEqual([]);
    expect(ids('-status:online')).toEqual([2, 3]);
    expect(ids('status!=online')).toEqual([2, 3]);
  });

  it('combines terms with free words, accents ignored', () => {
    const { ids } = setup();
    expect(ids('city:amsterdam cafe')).toEqual([4]);
    expect(ids('"door sensor"')).toEqual([2]);
  });

  it('searches text that only looks like a term as typed', () => {
    const { ids } = setup();
    expect(ids('10:30')).toEqual([1]);
    expect(ids('https://x.io')).toEqual([3]);
    expect(ids('-500')).toEqual([4]);
    expect(ids('nosuchcolumn:x')).toEqual([]);
    expect(ids('status:')).toEqual([]);
  });

  it('can be turned off', () => {
    const { api, ids } = setup({ searchSyntax: false });
    expect(ids('status:online')).toEqual([]);
    api.updateOptions({ searchSyntax: true });
    expect(api.getDisplayedRows().map((n) => n.data.id)).toEqual([1, 4]);
  });

  it('works with tree data', () => {
    const { ids } = setup({
      treeData: true,
      getDataPath: (d) => [d.city, d.name],
      groupDefaultExpanded: -1,
    });
    expect(ids('battery<50').length).toBeGreaterThan(0);
    const leafIds = ids('battery<50').filter((id) => id !== undefined);
    expect(leafIds.sort()).toEqual([1, 3]);
  });
});
