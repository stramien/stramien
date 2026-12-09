/**
 * Flex columns follow the grid's width in both directions, in a real browser: they shrink
 * when the grid narrows as they grow when it widens, also when the grid's host is a flex item
 * or a 1fr grid track (min-width: auto). There the columns' width used to hold the host open:
 * the grid could not get narrower, and a master-detail grid overflowed by its toggle column.
 * They also fit again when the room for them changes while the grid's width does not.
 */
import '../../src/styles/st-grid.css';
import { describe, expect, it } from 'vitest';
import type { ColDef, GridOptions } from '../../src/index.js';
import { mountGrid } from '../helpers.js';

interface Row {
  id: number;
  title: string;
  a: string;
  b: string;
  c: string;
}

const rowData: Row[] = Array.from({ length: 40 }, (_, i) => ({
  id: i,
  title: `Title ${i}`,
  a: `a${i}`,
  b: `b${i}`,
  c: `c${i}`,
}));

const columnDefs: ColDef<Row>[] = [
  { field: 'id', width: 120 },
  { field: 'title', flex: 1, minWidth: 220 },
  { field: 'a', width: 200 },
  { field: 'b', width: 200 },
  { field: 'c', width: 200 },
];

const masterDetail: GridOptions<Row> = {
  masterDetail: true,
  detailCellRenderer: () => document.createTextNode('detail'),
};

function makeHost(width: number): HTMLDivElement {
  const host = document.createElement('div');
  host.style.width = `${width}px`;
  host.style.height = '400px';
  return host;
}

/**
 * An app layout: a 200 px sidebar and the grid's host as a flex item or a 1fr grid track,
 * which does not get narrower than its content unless the grid lets it.
 */
function makeLayout(layout: 'flex' | 'grid', width: number) {
  const outer = document.createElement('div');
  outer.style.width = `${width}px`;
  outer.style.display = layout;
  if (layout === 'grid') outer.style.gridTemplateColumns = '200px 1fr';
  const side = document.createElement('div');
  side.style.width = '200px';
  side.style.flex = 'none';
  const host = document.createElement('div');
  host.style.height = '400px';
  if (layout === 'flex') host.style.flex = '1';
  outer.append(side, host);
  document.body.appendChild(outer);
  return { outer, host };
}

function centre(el: HTMLElement): HTMLElement {
  const body = el.querySelector<HTMLElement>('.st-body-center');
  if (!body) throw new Error('No centre body');
  return body;
}

/** How far the centre body scrolls sideways: 0 when the columns fit. */
function overflow(el: HTMLElement): number {
  const body = centre(el);
  return body.scrollWidth - body.clientWidth;
}

function titleWidth(el: HTMLElement): number {
  const cell = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id="title"]');
  return cell ? cell.getBoundingClientRect().width : 0;
}

describe('flex columns follow the width both ways', () => {
  it('shrinks the flex column when the grid narrows', async () => {
    const host = makeHost(1400);
    const { el } = mountGrid<Row>({ rowData, columnDefs }, host);
    await expect.poll(() => titleWidth(el)).toBeGreaterThan(500);
    expect(overflow(el)).toBe(0);

    host.style.width = '1024px';
    await expect.poll(() => titleWidth(el)).toBeLessThan(400);
    expect(overflow(el)).toBe(0);

    host.style.width = '1400px';
    await expect.poll(() => titleWidth(el)).toBeGreaterThan(500);
    expect(overflow(el)).toBe(0);
  });

  for (const layout of ['flex', 'grid'] as const) {
    it(`shrinks inside a ${layout} layout item, whose min-width is auto`, async () => {
      const { outer, host } = makeLayout(layout, 1600);
      try {
        const { el } = mountGrid<Row>({ rowData, columnDefs }, host);
        await expect.poll(() => titleWidth(el)).toBeGreaterThan(500);

        outer.style.width = '1224px';
        await expect.poll(() => host.getBoundingClientRect().width).toBeCloseTo(1024, 0);
        await expect.poll(() => titleWidth(el)).toBeLessThan(400);
        expect(overflow(el)).toBe(0);
      } finally {
        outer.remove();
      }
    });

    it(`fits a master-detail grid on the first render inside a ${layout} layout item`, async () => {
      const { outer, host } = makeLayout(layout, 1224);
      try {
        const { el } = mountGrid<Row>({ rowData, columnDefs, ...masterDetail }, host);
        await expect.poll(() => titleWidth(el)).toBeGreaterThan(0);
        await expect.poll(() => overflow(el)).toBe(0);
        expect(host.getBoundingClientRect().width).toBeCloseTo(1024, 0);
      } finally {
        outer.remove();
      }
    });
  }

  it('fits again when the room for the columns changes while the grid keeps its width', async () => {
    // On a first page load a stylesheet can arrive after the grid's first fit and take room
    // from the columns (the master-detail case of 0.21.1 had its pinned zone lay out late)
    const late = document.createElement('style');
    late.textContent = '.st-body-center { margin-inline-start: 120px; }';
    try {
      const host = makeHost(1224);
      const { el } = mountGrid<Row>({ rowData, columnDefs, ...masterDetail }, host);
      await expect.poll(() => titleWidth(el)).toBeGreaterThan(0);
      await new Promise((r) => setTimeout(r, 100));
      expect(overflow(el)).toBe(0);
      document.head.appendChild(late);
      await expect.poll(() => centre(el).getBoundingClientRect().width).toBeLessThan(1100);
      await expect.poll(() => overflow(el)).toBe(0);
    } finally {
      late.remove();
    }
  });
});
