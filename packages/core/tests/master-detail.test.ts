import { afterEach, describe, expect, it } from 'vitest';
import { createGrid } from '../src/index.js';

interface Row {
  id: number;
  name: string;
  qty: number;
  price: number;
  locked: boolean;
}

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

const rows = (): Row[] => [
  { id: 1, name: 'a', qty: 2, price: 10, locked: false },
  { id: 2, name: 'b', qty: 3, price: 5, locked: false },
];

describe('master-detail', () => {
  it('forgets expanded ids of rows that were removed', () => {
    const rows = [{ id: 1 }, { id: 2 }];
    const api = createGrid(host(), {
      columnDefs: [{ field: 'id' }],
      rowData: rows,
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      detailCellRenderer: () => 'detail',
    });
    api.setRowExpanded('2', true);
    api.applyTransaction({ remove: [rows[1]!] });
    expect(api.getExpandedRowIds()).toEqual([]);
    api.destroy();
  });

  it('treats detailRowHeight: 0 as auto height for the spacers too', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [{ field: 'id' }],
      rowData: [{ id: 1 }],
      masterDetail: true,
      detailRowHeight: 0,
      detailCellRenderer: () => 'details',
    });
    api.setRowExpanded('0', true);
    const spacer = el.querySelector('.st-detail-spacer') as HTMLElement;
    expect(spacer.style.height).not.toBe('0px');
    api.destroy();
  });
});

describe('detail panels of changed rows', () => {
  it('keep the expand/collapse buttons of updated rows', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
      masterDetail: true,
    });
    api.setRowExpanded('1', true);
    api.applyTransaction({
      update: [
        { ...rows()[0]!, name: 'x' },
        { ...rows()[1]!, name: 'y' },
      ],
    });
    expect(el.querySelectorAll('.st-body-viewport .st-detail-toggle-btn')).toHaveLength(2);
    api.destroy();
  });

  it('show the new data after a live update', () => {
    const el = host();
    const api = createGrid<Row>(el, {
      rowData: rows(),
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'name' }],
      masterDetail: true,
      detailCellRenderer: ({ data }) => `detail ${data.name}`,
    });
    api.setRowExpanded('1', true);
    const detail = () => el.querySelector('.st-detail-row[data-st-detail-for="1"]')?.textContent;
    expect(detail()).toBe('detail a');

    api.applyTransaction({ update: [{ ...rows()[0]!, name: 'renamed' }] });
    expect(detail()).toBe('detail renamed');
    expect(el.querySelectorAll('.st-detail-row')).toHaveLength(1);
    api.destroy();
  });
});
