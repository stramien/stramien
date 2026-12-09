import { afterEach, describe, expect, it } from 'vitest';
import { type ColumnDefItem, createGrid, type GridApi } from '../src/index.js';
import { GROUPED_COLS, makeHost, STAFF, type Staff } from './fixtures/staff.js';

interface Row {
  id: number;
  name: string;
  code: string;
  jan: number;
  feb: number;
  q1: number;
  total: number;
}

const ROWS: Row[] = [{ id: 1, name: 'Alice', code: 'A', jan: 1, feb: 2, q1: 3, total: 3 }];

// left: [id (no group), name (Identity)]
// center: [code (no group), jan + feb (Sales > Months), q1 (Sales, no level-2 group)]
// right: [total (Totals)]
const COLS: ColumnDefItem<Row>[] = [
  { field: 'id', headerName: 'ID', width: 60, pinned: 'left' },
  {
    groupId: 'identity',
    headerName: 'Identity',
    children: [{ field: 'name', headerName: 'Name', width: 120, pinned: 'left' }],
  },
  { field: 'code', headerName: 'Code', width: 80 },
  {
    groupId: 'sales',
    headerName: 'Sales',
    children: [
      {
        groupId: 'months',
        headerName: 'Months',
        children: [
          { field: 'jan', headerName: 'Jan', width: 80 },
          { field: 'feb', headerName: 'Feb', width: 80 },
        ],
      },
      { field: 'q1', headerName: 'Q1', width: 80 },
    ],
  },
  {
    groupId: 'totals',
    headerName: 'Totals',
    children: [{ field: 'total', headerName: 'Total', width: 90, pinned: 'right' }],
  },
];

let host: HTMLDivElement | undefined;
let api: GridApi<Row> | undefined;

afterEach(() => {
  api?.destroy();
  api = undefined;
  host?.remove();
  host = undefined;
});

function mount(): HTMLDivElement {
  host = document.createElement('div');
  host.style.width = '1200px';
  document.body.appendChild(host);
  api = createGrid<Row>(host, {
    rowData: ROWS,
    columnDefs: COLS,
    getRowId: ({ data }) => String(data.id),
  });
  return host;
}

/** aria-colindex of each header cell, by column id. */
function headerColIndexes(el: HTMLElement): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const cell of el.querySelectorAll<HTMLElement>('.st-header-cell')) {
    out.set(cell.dataset.stColId ?? '', cell.getAttribute('aria-colindex'));
  }
  return out;
}

function groupRows(el: HTMLElement): HTMLElement[] {
  return Array.from(el.querySelectorAll<HTMLElement>('.st-header-group-row'));
}

/** Group row cells in visual order (left zone, centre zone, right zone). */
function rowCells(row: HTMLElement | undefined): HTMLElement[] {
  if (!row) throw new Error('no such group header row');
  return Array.from(row.querySelectorAll<HTMLElement>('.st-header-group-cell'));
}

function describeCells(row: HTMLElement | undefined) {
  return rowCells(row).map((c) => ({
    text: c.textContent,
    role: c.getAttribute('role'),
    colindex: c.getAttribute('aria-colindex'),
    colspan: c.getAttribute('aria-colspan'),
  }));
}

describe('column-group header cells (C14)', () => {
  it('give every group cell the aria-colindex of its first column, across zones', () => {
    const el = mount();
    const header = headerColIndexes(el);
    expect(header.get('id')).toBe('1');
    expect(header.get('name')).toBe('2');
    expect(header.get('code')).toBe('3');
    expect(header.get('jan')).toBe('4');
    expect(header.get('q1')).toBe('6');
    expect(header.get('total')).toBe('7');

    const [top, second] = groupRows(el);
    expect(describeCells(top)).toEqual([
      { text: '', role: 'columnheader', colindex: '1', colspan: '1' },
      { text: 'Identity', role: 'columnheader', colindex: '2', colspan: '1' },
      { text: '', role: 'columnheader', colindex: '3', colspan: '1' },
      { text: 'Sales', role: 'columnheader', colindex: '4', colspan: '3' },
      { text: 'Totals', role: 'columnheader', colindex: '7', colspan: '1' },
    ]);
    expect(describeCells(second)).toEqual([
      // id + name (no level-2 group) merge into one spacer
      { text: '', role: 'columnheader', colindex: '1', colspan: '2' },
      { text: '', role: 'columnheader', colindex: '3', colspan: '1' },
      { text: 'Months', role: 'columnheader', colindex: '4', colspan: '2' },
      // q1 + nothing: spacer under Sales
      { text: '', role: 'columnheader', colindex: '6', colspan: '1' },
      { text: '', role: 'columnheader', colindex: '7', colspan: '1' },
    ]);
  });

  it('count the cells of every group row to aria-colcount', () => {
    const el = mount();
    const colcount = Number(el.querySelector('[aria-colcount]')?.getAttribute('aria-colcount'));
    expect(colcount).toBe(7);
    for (const row of groupRows(el)) {
      let next = 1;
      for (const cell of rowCells(row)) {
        expect(Number(cell.getAttribute('aria-colindex'))).toBe(next);
        next += Number(cell.getAttribute('aria-colspan'));
      }
      expect(next - 1).toBe(colcount);
    }
  });

  it('keep spacer cells marked as empty and wrap group labels in .st-header-group-label', () => {
    const el = mount();
    for (const cell of el.querySelectorAll<HTMLElement>('.st-header-group-cell')) {
      const label = cell.querySelector<HTMLElement>('.st-header-group-label');
      if (cell.classList.contains('st-header-group-empty')) {
        expect(label).toBeNull();
        expect(cell.textContent).toBe('');
      } else {
        expect(label).not.toBeNull();
        expect(label?.textContent).toBe(cell.textContent);
        expect(cell.children).toHaveLength(1);
      }
    }
    const labels = Array.from(el.querySelectorAll('.st-header-group-label')).map(
      (l) => l.textContent,
    );
    expect(labels).toEqual(['Identity', 'Sales', 'Totals', 'Months']);
  });

  it('show the full group label on hover when the label clips itself', () => {
    const el = mount();
    const label = Array.from(el.querySelectorAll<HTMLElement>('.st-header-group-label')).find(
      (l) => l.textContent === 'Sales',
    );
    if (!label) throw new Error('no Sales label');
    const cell = label.parentElement as HTMLElement;
    const sizes = { scroll: 200, client: 60 };
    Object.defineProperty(label, 'scrollWidth', { get: () => sizes.scroll });
    Object.defineProperty(label, 'clientWidth', { get: () => sizes.client });
    label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(cell.title).toBe('Sales');
    sizes.scroll = 60;
    label.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(cell.hasAttribute('title')).toBe(false);
  });

  it('update aria-colindex when a column before a group is hidden or moved', () => {
    const el = mount();
    api?.setColumnVisible('code', false);
    const [top] = groupRows(el);
    const sales = rowCells(top).find((c) => c.textContent === 'Sales');
    expect(sales?.getAttribute('aria-colindex')).toBe('3');
    const totals = rowCells(top).find((c) => c.textContent === 'Totals');
    expect(totals?.getAttribute('aria-colindex')).toBe('6');
  });
});

describe('column group widths', () => {
  it('renders multi-level column header groups and recalculates group widths on resize & hide', () => {
    const el = makeHost();
    const api = createGrid<Staff>(el, {
      rowData: STAFF,
      columnDefs: GROUPED_COLS,
      getRowId: ({ data }) => String(data.id),
    });

    const groupRoot = el.querySelector<HTMLElement>('.st-header-groups-root')!;
    expect(groupRoot.hidden).toBe(false);

    const groupCells = Array.from(el.querySelectorAll<HTMLElement>('.st-header-group-cell'));
    const identityGroup = groupCells.find((c) => c.textContent === 'Identity')!;
    const workGroup = groupCells.find((c) => c.textContent === 'Work')!;

    expect(identityGroup).toBeTruthy();
    expect(identityGroup.style.width).toBe('210px'); // 70 + 140
    expect(workGroup).toBeTruthy();
    expect(workGroup.style.width).toBe('450px'); // 120 + 130 + 200

    // Resizing a child updates parent group width immediately
    api.setColumnWidth('salary', 180);
    const updatedWork = Array.from(el.querySelectorAll<HTMLElement>('.st-header-group-cell')).find(
      (c) => c.textContent === 'Work',
    )!;
    expect(updatedWork.style.width).toBe('500px'); // 120 + 180 + 200

    // Hiding a child shrinks parent group
    api.setColumnVisible('dept', false);
    const shrunkWork = Array.from(el.querySelectorAll<HTMLElement>('.st-header-group-cell')).find(
      (c) => c.textContent === 'Work',
    )!;
    expect(shrunkWork.style.width).toBe('380px'); // 180 + 200

    api.destroy();
  });
});
