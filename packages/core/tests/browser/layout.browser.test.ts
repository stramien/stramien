/**
 * Layout checks that need a real rendering engine (`pnpm test:browser`): the pinned-right zone
 * lines up across every header row and the body with classic scrollbars (U18, U29, css-06,
 * renderer-24); autosize gives the same width on every run and can shrink a column
 * (renderer-04); a click on a resize handle is not a resize; and a grid taller than the
 * browser's maximum element height still scrolls to its last row (renderer-27).
 */
import '../../src/styles/st-grid.css';
import { userEvent } from '@vitest/browser/context';
import { describe, expect, it } from 'vitest';
import type { ColDef, ColumnDefItem, GridApi } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

function makeHost(width: number, height: number): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  return host;
}

describe('pinned-right zone alignment', () => {
  type Row = Record<string, string | number>;
  const centre = Array.from({ length: 10 }, (_, i) => `c${i}`);
  const columnDefs: ColumnDefItem<Row>[] = [
    {
      headerName: 'Identity',
      children: [{ field: 'name', pinned: 'left', width: 140, filter: 'text' }],
    },
    {
      headerName: 'Details',
      children: centre.map((f) => ({ field: f, width: 130, filter: 'text' })),
    },
    {
      headerName: 'Totals',
      children: [{ field: 'total', pinned: 'right', width: 120, filter: 'number' }],
    },
  ];
  const rowData: Row[] = Array.from({ length: 300 }, (_, r) => ({
    name: `Name ${r}`,
    total: r * 10,
    ...Object.fromEntries(centre.map((f) => [f, `${f}-${r}`])),
  }));

  function rightEdges(el: HTMLElement) {
    const zone = (root: string) =>
      [...el.querySelectorAll<HTMLElement>(`${root} .st-zone-right`)].map(
        (z) => z.getBoundingClientRect().left,
      );
    return {
      groups: zone('.st-header-groups-root'),
      header: zone('.st-header-root'),
      floating: zone('.st-floating-root'),
      pinnedBottom: zone('.st-pinned-bottom-root'),
      body: q(el, '.st-row-pinned-right').getBoundingClientRect().left,
      spacer: q(el, '.st-hscroll-spacer-right').getBoundingClientRect().left,
      headerCell: q(el, '.st-header-cell[data-st-col-id="total"]').getBoundingClientRect(),
      bodyCell: q(
        el,
        '.st-row-pinned-right .st-cell[data-st-col-id="total"]',
      ).getBoundingClientRect(),
    };
  }

  function expectAligned(el: HTMLElement) {
    const e = rightEdges(el);
    expect(e.groups.length).toBeGreaterThan(0);
    expect(e.header).toHaveLength(1);
    expect(e.floating).toHaveLength(1);
    expect(e.pinnedBottom).toHaveLength(1);
    for (const x of [...e.groups, ...e.header, ...e.floating, ...e.pinnedBottom, e.spacer]) {
      expect(Math.abs(x - e.body)).toBeLessThan(0.5);
    }
    expect(Math.abs(e.headerCell.left - e.bodyCell.left)).toBeLessThan(0.5);
    expect(Math.abs(e.headerCell.right - e.bodyCell.right)).toBeLessThan(0.5);
  }

  /**
   * Pinned segments out of place: not level with their row, or not at the scroller's side
   * (sticky) wherever the rows are scrolled.
   */
  function misalignedRows(el: HTMLElement): number {
    const scroller = q(el, '.st-body-center').getBoundingClientRect();
    let bad = 0;
    for (const row of el.querySelectorAll<HTMLElement>('.st-body-center .st-row')) {
      const r = row.getBoundingClientRect();
      const left = q(row, '.st-row-pinned-left').getBoundingClientRect();
      const right = q(row, '.st-row-pinned-right').getBoundingClientRect();
      if (Math.abs(left.top - r.top) > 0.5 || Math.abs(right.top - r.top) > 0.5) bad++;
      if (Math.abs(left.left - scroller.left) > 0.5) bad++;
      if (Math.abs(right.right - (scroller.left + q(el, '.st-body-center').clientWidth)) > 0.5)
        bad++;
    }
    return bad;
  }

  it('lines up the right zone of every header row, the body and the scrollbar', async () => {
    const host = makeHost(900, 420);
    const { api, el } = mountGrid<Row>(
      {
        rowData,
        columnDefs,
        defaultColDef: { floatingFilter: true },
        pinnedBottomRowData: [{ name: 'Total', total: 999 }],
      },
      host,
    );
    await expect
      .poll(() => el.querySelectorAll('.st-row-pinned-right .st-cell').length)
      .toBeGreaterThan(0);
    const viewport = q(el, '.st-body-viewport');
    // Playwright's headless Chromium draws classic scrollbars here, so the body's vertical
    // scrollbar takes width: the case where a gutter of another width shifted the right zone
    // by 4px. Where it draws overlay scrollbars every gutter is 0 and the check is weaker.
    if (viewport.offsetWidth - viewport.clientWidth === 0) {
      console.warn('Overlay scrollbars: the classic-scrollbar gutter case is not exercised');
    }
    expectAligned(el);

    // Rows of the three zones stay level at several scroll positions, and after a width change
    const centreZone = q(el, '.st-body-center');
    for (const [top, left] of [
      [0, 0],
      [1500, 200],
      [4000, 600],
      [7000, 9999],
      [1200, 50],
    ] as const) {
      viewport.scrollTop = top;
      centreZone.scrollLeft = left;
      viewport.dispatchEvent(new Event('scroll'));
      centreZone.dispatchEvent(new Event('scroll'));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      expect(misalignedRows(el)).toBe(0);
      expectAligned(el);
    }
    api.setColumnWidth('total', 160);
    await expect
      .poll(() => q(el, '.st-header-cell[data-st-col-id="total"]').getBoundingClientRect().width)
      .toBeCloseTo(160, 0);
    expect(misalignedRows(el)).toBe(0);
    expectAligned(el);
  });
});

describe('autosize', () => {
  interface Row {
    id: string;
    name: string;
    wide: string;
    badge: string;
    long: string;
  }
  const rowData: Row[] = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    name: `Name ${i}`,
    wide: 'ab',
    badge: 'ok',
    long: `This is a fairly long text value number ${i}`,
  }));
  const columnDefs: ColDef<Row>[] = [
    { field: 'name', width: 150 },
    { field: 'wide', width: 400 },
    {
      field: 'badge',
      width: 150,
      cellRenderer: (p) => {
        const b = document.createElement('b');
        b.textContent = String(p.value);
        return b;
      },
    },
    { field: 'long', width: 80 },
  ];
  const cols = ['name', 'wide', 'badge', 'long'] as const;
  const widths = (api: GridApi<Row>) =>
    cols.map((c) => api.getColumns().find((col) => col.colId === c)?.width ?? 0);

  it('gives the same widths on every run, shrinks a too-wide column and fits long text', async () => {
    const { api, el } = mountGrid<Row>({ rowData, columnDefs }, makeHost(1200, 400));
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    const runs: number[][] = [];
    for (let i = 0; i < 3; i++) {
      for (const c of cols) api.autoSizeColumn(c);
      await new Promise((r) => requestAnimationFrame(r));
      runs.push(widths(api));
    }
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
    const [name, wide, badge, long] = runs[0]!;
    // A 400px column of two-letter values shrinks to its header
    expect(wide).toBeLessThan(150);
    expect(name).toBeLessThan(150);
    expect(badge).toBeLessThan(150);
    // An 80px column of long text grows until the text shows in full
    expect(long).toBeGreaterThan(200);
    for (const c of cols) {
      const value = q(el, `.st-body-viewport .st-cell[data-st-col-id="${c}"]`);
      expect(value.scrollWidth, `${c} cell`).toBeLessThanOrEqual(value.clientWidth);
      const label = q(el, `.st-header-cell[data-st-col-id="${c}"] .st-header-label`);
      expect(label.scrollWidth, `${c} label`).toBeLessThanOrEqual(label.clientWidth);
    }
  });
});

describe('column resize handle', () => {
  interface Row {
    a: string;
    b: string;
    c: string;
  }
  const rowData: Row[] = Array.from({ length: 5 }, (_, i) => ({
    a: `a${i}`,
    b: `b${i}`,
    c: `c${i}`,
  }));

  it('treats a click without a drag as no resize: no width change, no sort, still flex', async () => {
    const host = makeHost(900, 300);
    const { api, el } = mountGrid<Row>(
      {
        rowData,
        columnDefs: [
          { field: 'a', width: 150 },
          { field: 'b', flex: 1 },
          { field: 'c', width: 150 },
        ],
        defaultColDef: { resizable: true, sortable: true },
      },
      host,
    );
    await expect.poll(() => el.querySelectorAll('.st-header-cell').length).toBe(3);
    const header = () => q(el, '.st-header-cell[data-st-col-id="b"]');
    const before = header().getBoundingClientRect().width;
    expect(before).toBeGreaterThan(400);
    let resized = 0;
    api.on('columnResized', () => resized++);

    await userEvent.click(q(header(), '.st-resize-handle'));
    await new Promise((r) => requestAnimationFrame(r));
    expect(header().getBoundingClientRect().width).toBeCloseTo(before, 0);
    expect(header().getAttribute('aria-sort') ?? 'none').toBe('none');
    expect(api.getSortModel()).toEqual([]);
    expect(resized).toBe(0);

    // Still a flex column: it follows the grid's width instead of keeping a fixed one
    host.style.width = '1100px';
    await expect.poll(() => header().getBoundingClientRect().width).toBeGreaterThan(before + 150);
  });
});

describe('virtual scrolling past the browser height limit', () => {
  interface Row {
    id: number;
    label: string;
  }
  const COUNT = 2_000_000;

  it('reaches the last of 2,000,000 rows by scroll and by Ctrl+End, and keeps arrows in view', async () => {
    const rowData: Row[] = new Array(COUNT);
    for (let i = 0; i < COUNT; i++) rowData[i] = { id: i, label: `Row ${i}` };
    const { el } = mountGrid<Row>(
      {
        rowData,
        columnDefs: [
          { field: 'id', width: 140 },
          { field: 'label', width: 200 },
        ],
      },
      makeHost(500, 400),
    );
    const viewport = q(el, '.st-body-viewport');
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    // The scroll range is stretched: capped below the browser limit, not rows x row height
    expect(viewport.scrollHeight).toBeLessThanOrEqual(15_000_000);
    expect(viewport.scrollHeight).toBeGreaterThan(1_000_000);

    const rowEl = (index: number) =>
      el.querySelector<HTMLElement>(`.st-body-center .st-row[data-st-row-index="${index}"]`);
    const inView = (index: number) => {
      const row = rowEl(index);
      if (!row) return false;
      const r = row.getBoundingClientRect();
      const v = viewport.getBoundingClientRect();
      return r.top >= v.top - 1 && r.top + r.height <= v.top + viewport.clientHeight + 1;
    };

    // Scrolled to the very end, the last row sits at the bottom of the viewport
    viewport.scrollTop = viewport.scrollHeight;
    viewport.dispatchEvent(new Event('scroll'));
    await expect.poll(() => rowEl(COUNT - 1) !== null).toBe(true);
    const last = rowEl(COUNT - 1)!.getBoundingClientRect();
    const v = viewport.getBoundingClientRect();
    expect(Math.abs(last.bottom - (v.top + viewport.clientHeight))).toBeLessThan(2);

    // Ctrl+Home and Ctrl+End from a focused cell
    await userEvent.click(q(el, '.st-body-center .st-row .st-cell'));
    await userEvent.keyboard('{Control>}{Home}{/Control}');
    await expect.poll(() => inView(0)).toBe(true);
    expect(
      (document.activeElement as HTMLElement).closest<HTMLElement>('.st-row')?.dataset.stRowIndex,
    ).toBe('0');
    await userEvent.keyboard('{Control>}{End}{/Control}');
    await expect.poll(() => inView(COUNT - 1)).toBe(true);
    expect(
      (document.activeElement as HTMLElement).closest<HTMLElement>('.st-row')?.dataset.stRowIndex,
    ).toBe(String(COUNT - 1));

    // Mid-list, ArrowDown then ArrowUp keep the focused row in view on every step
    viewport.scrollTop = viewport.scrollHeight / 2;
    viewport.dispatchEvent(new Event('scroll'));
    await expect
      .poll(() => {
        const rows = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')];
        return rows.some((r) => Math.abs(Number(r.dataset.stRowIndex) - COUNT / 2) < 100_000);
      })
      .toBe(true);
    const mid = [...el.querySelectorAll<HTMLElement>('.st-body-center .st-row')]
      .map((r) => Number(r.dataset.stRowIndex))
      .filter((i) => inView(i));
    const start = mid[Math.floor(mid.length / 2)]!;
    await userEvent.click(q(rowEl(start)!, '.st-cell'));
    const focusedIndex = () =>
      Number(
        (document.activeElement as HTMLElement).closest<HTMLElement>('.st-row')?.dataset.stRowIndex,
      );
    let out = 0;
    for (let i = 0; i < 60; i++) {
      await userEvent.keyboard('{ArrowDown}');
      if (!inView(focusedIndex())) out++;
    }
    expect(focusedIndex()).toBe(start + 60);
    for (let i = 0; i < 60; i++) {
      await userEvent.keyboard('{ArrowUp}');
      if (!inView(focusedIndex())) out++;
    }
    expect(focusedIndex()).toBe(start);
    expect(out).toBe(0);
    // Two million rows and 120 key presses: about 4s locally, more on a CI runner
  }, 30_000);
});

describe('fitColumns in a phone-width grid', () => {
  interface Task {
    id: number;
    title: string;
    status: string;
    owner: string;
    points: number;
    due: string;
  }
  const rowData: Task[] = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    title: `Write the release notes ${i + 1}`,
    status: 'In progress',
    owner: 'Marta',
    points: i,
    due: '2026-12-31',
  }));

  it('keeps the defined widths and scrolls sideways instead of squeezing the text (U1)', async () => {
    const { api, el } = mountGrid<Task>(
      {
        rowData,
        fitColumns: true,
        defaultColDef: { sortable: true },
        columnDefs: [
          { colId: 'drag', rowDrag: true, headerName: '', width: 44, pinned: 'left' },
          { field: 'title', width: 280 },
          { field: 'status', width: 140 },
          { field: 'owner', width: 120 },
          { field: 'points', width: 100 },
          { field: 'due', width: 130 },
        ],
      },
      makeHost(365, 400),
    );
    await expect
      .poll(() => el.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    const width = (colId: string) => api.getColumns().find((c) => c.colId === colId)?.width;
    const check = () => {
      expect(width('drag')).toBe(44);
      expect(width('title')).toBeGreaterThanOrEqual(280);
      expect(width('due')).toBeGreaterThanOrEqual(130);
      const centre = q(el, '.st-body-center');
      expect(centre.scrollWidth).toBeGreaterThan(centre.clientWidth);
      for (const colId of ['title', 'due']) {
        const cell = q(el, `.st-body-center .st-row .st-cell[data-st-col-id="${colId}"]`);
        expect(cell.scrollWidth, colId).toBeLessThanOrEqual(cell.clientWidth);
      }
    };
    check();
    // "Fit all columns" squeezes the data columns into the width, but the grip keeps 44px
    // (merge post[6]), and its header has no menu and does not sort
    api.sizeColumnsToFit();
    await new Promise((r) => requestAnimationFrame(r));
    expect(width('drag')).toBe(44);
    expect(width('title')).toBeLessThan(280);
    const grip = q(el, '.st-header-cell[data-st-col-id="drag"]');
    expect(grip.querySelector('.st-menu-btn')).toBeNull();
    await userEvent.click(grip);
    expect(api.getSortModel()).toEqual([]);
  });
});

describe('sticky column group labels', () => {
  type Row = Record<string, string>;
  const groups = ['Organization', 'Location'];
  const columnDefs: ColumnDefItem<Row>[] = [
    { field: 'name', pinned: 'left', width: 120 },
    ...groups.map((g, gi) => ({
      headerName: g,
      children: Array.from({ length: 4 }, (_, i) => ({ field: `g${gi}c${i}`, width: 150 })),
    })),
  ];
  const rowData: Row[] = Array.from({ length: 10 }, (_, r) => ({ name: `Name ${r}` }));

  it('keeps the label of a group scrolled partly out of view at the start of the centre zone (U23)', async () => {
    const { el } = mountGrid<Row>({ rowData, columnDefs }, makeHost(600, 300));
    await expect
      .poll(() => el.querySelectorAll('.st-header-group-label').length)
      .toBeGreaterThan(1);
    const zone = q(el, '.st-header-groups-root .st-zone-center');
    const label = (text: string) =>
      [
        ...el.querySelectorAll<HTMLElement>(
          '.st-header-groups-root .st-zone-center .st-header-group-label',
        ),
      ].find((l) => l.textContent?.toLowerCase() === text.toLowerCase());
    // At rest the first label sits at the start of its group, not centred over it
    const first = label('Organization')!;
    const firstCell = first.closest<HTMLElement>('.st-header-group-cell') ?? first.parentElement!;
    expect(
      first.getBoundingClientRect().left - firstCell.getBoundingClientRect().left,
    ).toBeLessThan(30);

    // Scrolled 300px into the first group: its label stays in view at the zone's start
    const body = q(el, '.st-body-center');
    body.scrollLeft = 300;
    body.dispatchEvent(new Event('scroll'));
    await expect.poll(() => Math.round(zone.scrollLeft)).toBe(300);
    const z = zone.getBoundingClientRect();
    const stuck = label('Organization')!.getBoundingClientRect();
    expect(stuck.left).toBeGreaterThanOrEqual(z.left);
    expect(stuck.left).toBeLessThan(z.left + 30);
    expect(label('Organization')!.scrollWidth).toBeLessThanOrEqual(
      label('Organization')!.clientWidth,
    );

    // Past the first group's end the next label has pushed it out and sticks instead
    body.scrollLeft = 700;
    body.dispatchEvent(new Event('scroll'));
    await expect.poll(() => Math.round(zone.scrollLeft)).toBe(700);
    const next = label('Location')!.getBoundingClientRect();
    expect(next.left).toBeGreaterThanOrEqual(z.left);
    expect(next.left).toBeLessThan(z.left + 30);
    const prev = label('Organization');
    if (prev) expect(prev.getBoundingClientRect().right).toBeLessThanOrEqual(next.left + 1);
  });
});
