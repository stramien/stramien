import { afterEach, describe, expect, it } from 'vitest';
import { type ColDef, type ColumnDefItem, createGrid, inferColumnDefs } from '../src/index.js';

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

const sample = () =>
  Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    name: `Device ${i + 1}`,
    status: ['online', 'offline', 'idle'][i % 3],
    online: i % 2 === 0,
    battery: (i * 7) % 100,
    installed: `2024-0${(i % 9) + 1}-15`,
    lastSeen: new Date(Date.now() - i * 60_000).toISOString(),
    url: `https://example.com/devices/${i + 1}`,
    readings: [1, 3, 2, i],
    tags: ['a', 'b'],
    location: { city: ['Amsterdam', 'Berlin'][i % 2], floor: i % 4 },
    notes: i === 3 ? null : `note ${i}`,
  }));

const byField = <T>(defs: ColumnDefItem<T>[]) =>
  Object.fromEntries(defs.map((d) => [(d as ColDef<T>).field, d as ColDef<T>]));

describe('inferColumnDefs', () => {
  it('picks a column type from the values', () => {
    const cols = byField(inferColumnDefs(sample()));
    expect(Object.keys(cols)).toEqual([
      'id',
      'name',
      'status',
      'online',
      'battery',
      'installed',
      'lastSeen',
      'url',
      'readings',
      'tags',
      'location.city',
      'location.floor',
      'notes',
    ]);
    expect(cols.id).toMatchObject({ dataType: 'number', filter: 'number', align: 'right' });
    expect(cols.name!.filter).toBe('text');
    expect(cols.status!.filter).toBe('set');
    expect(cols.online).toMatchObject({ dataType: 'boolean' });
    expect(cols.installed).toMatchObject({ dataType: 'date', filter: 'date' });
    expect(cols.lastSeen!.refreshInterval).toBeGreaterThan(0);
    expect(cols.url!.cellRenderer).toBeTypeOf('function');
    expect(cols.readings!.cellRenderer).toBeTypeOf('function');
    expect(cols.tags!.valueFormatter!({ value: ['a', 'b'] } as never)).toBe('a, b');
    expect(cols['location.floor']).toMatchObject({ dataType: 'number' });
    expect(cols.notes!.filter).toBe('text');
  });

  it('reads mixed values as text, and never links a javascript: URL', () => {
    const cols = byField(
      inferColumnDefs([
        { a: 1, b: 'javascript:alert(1)' },
        { a: 'two', b: 'x' },
      ]),
    );
    expect(cols.a!.dataType).toBeUndefined();
    expect(cols.b!.cellRenderer).toBeUndefined();
  });
});

describe('a grid without columnDefs', () => {
  const mount = (rowData: Record<string, unknown>[], columnDefs?: []) => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid<Record<string, unknown>>(el, {
      rowData,
      ...(columnDefs ? { columnDefs } : {}),
    });
    const headers = () =>
      [...el.querySelectorAll('.st-header-cell[data-st-col-id]')].map(
        (h) => (h as HTMLElement).dataset.stColId,
      );
    return { el, api, headers };
  };

  it('shows a column per field, with links and right-aligned numbers', () => {
    const { el, headers } = mount(sample().slice(0, 5));
    expect(headers()).toContain('battery');
    expect(headers()).toContain('location.city');
    const link = el.querySelector<HTMLAnchorElement>('.st-cell[data-st-col-id="url"] a')!;
    expect(link.href).toBe('https://example.com/devices/1');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(
      el
        .querySelector('.st-cell[data-st-col-id="battery"]')!
        .classList.contains('st-cell-align-right'),
    ).toBe(true);
  });

  it('starts empty and picks columns when the first rows arrive', () => {
    const { api, headers } = mount([]);
    expect(headers()).toEqual([]);
    api.applyTransaction({ add: [{ id: 1, city: 'Lisbon' }] });
    expect(headers()).toEqual(['id', 'city']);
    api.setRowData([{ id: 2, city: 'Porto', temp: 21.5 }]);
    expect(headers()).toEqual(['id', 'city', 'temp']);
  });

  it('keeps the user’s column width while the fields stay the same', () => {
    const { api } = mount([{ id: 1, city: 'Lisbon' }]);
    api.setColumnWidth('city', 333);
    api.setRowData([{ id: 1, city: 'Porto' }]);
    expect(api.getState().columns?.find((c) => c.colId === 'city')?.width).toBe(333);
  });

  it('does not infer with an explicit empty columnDefs', () => {
    expect(mount([{ id: 1 }], []).headers()).toEqual([]);
  });
});
