import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';
import { GROUPED_COLS, makeHost, STAFF, type Staff } from './fixtures/staff.js';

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

describe('detail panels with a custom renderer', () => {
  it('expands and collapses Master-Detail panels with custom renderer & spacer', () => {
    const el = makeHost();
    const onRowDetailToggled = vi.fn();

    const api = createGrid<Staff>(el, {
      rowData: STAFF,
      columnDefs: GROUPED_COLS,
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      detailCellRenderer: ({ data }) => {
        const div = document.createElement('div');
        div.className = 'custom-detail-box';
        div.textContent = `Detail:${data.name}:${data.salary}`;
        return div;
      },
      onRowDetailToggled,
    });

    // Expand toggle button is rendered in the detail chevron column
    const firstToggle = el.querySelector<HTMLButtonElement>(
      '.st-row[data-st-row-id="1"] .st-detail-toggle-btn',
    )!;
    expect(firstToggle).toBeTruthy();
    expect(firstToggle.getAttribute('aria-expanded')).toBe('false');

    // Click chevron -> expands row 1
    firstToggle.click();
    expect(api.getExpandedRowIds()).toEqual(['1']);
    expect(onRowDetailToggled).toHaveBeenCalledWith(expect.objectContaining({ expanded: true }));
    expect(el.querySelector('.st-detail-row .custom-detail-box')?.textContent).toBe(
      'Detail:Alice:100000',
    );
    // One spacer under the row (pinned columns included) makes room for the panel
    expect(el.querySelectorAll('.st-detail-spacer[data-st-detail-for="1"]').length).toBe(1);
    // The panel is a row whose one cell holds the content
    const detailRow = el.querySelector('.st-detail-row')!;
    expect(detailRow.getAttribute('role')).toBe('row');
    expect(
      detailRow.querySelector(':scope > [role="gridcell"] > [role="region"] .custom-detail-box'),
    ).not.toBeNull();

    // Collapse all cleans up detail panel and spacers
    api.collapseAllRows();
    expect(api.getExpandedRowIds()).toEqual([]);
    expect(el.querySelector('.st-detail-row')).toBeNull();
    expect(el.querySelectorAll('.st-detail-spacer')).toHaveLength(0);

    api.destroy();
  });

  it('expands detail panel on row click without selecting when expandOnRowClick is true', () => {
    const el = makeHost();
    const api = createGrid<Staff>(el, {
      rowData: STAFF,
      columnDefs: GROUPED_COLS,
      getRowId: ({ data }) => String(data.id),
      masterDetail: true,
      expandOnRowClick: true,
      rowSelection: 'multiple',
      detailCellRenderer: ({ data }) => `Detail:${data.name}`,
    });

    const nameCell = el.querySelector<HTMLElement>(
      '.st-row[data-st-row-id="1"] .st-cell[data-st-col-id="name"]',
    )!;
    // Clicking the row expands details and does NOT select the row
    nameCell.click();
    expect(api.getExpandedRowIds()).toEqual(['1']);
    expect(api.getSelectedRows()).toHaveLength(0);

    // Clicking the selection checkbox selects the row without collapsing the detail panel
    const checkbox = el.querySelector<HTMLInputElement>(
      '.st-row[data-st-row-id="1"] .st-checkbox',
    )!;
    checkbox.click();
    expect(api.getSelectedRows()).toHaveLength(1);
    expect(api.getExpandedRowIds()).toEqual(['1']);

    // Clicking the row again collapses the detail panel without changing selection
    nameCell.click();
    expect(api.getExpandedRowIds()).toEqual([]);
    expect(api.getSelectedRows()).toHaveLength(1);

    api.destroy();
  });
});
