import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ColumnDefItem, createGrid, type GridOptions } from '../src/index.js';

type Row = Record<string, string | number>;

const VIEWPORT = 400;
/** The pinned columns below (80px left, 120px right), each with its 1px edge line. */
const PINNED = 81 + 121;

// jsdom has no layout: give the body's scroller a width, as a browser would. Its pinned
// segments stick to its sides, so the center columns get VIEWPORT of it
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('st-body-center') ? VIEWPORT + PINNED : 0;
    },
  });
});
afterAll(() => {
  if (originalClientWidth) {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
  }
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

// Pinned left `id`, ten 100px center columns in two groups, pinned right `total`
const COLUMNS: ColumnDefItem<Row>[] = [
  { field: 'id', width: 80, pinned: 'left' },
  {
    groupId: 'g1',
    headerName: 'Group 1',
    children: Array.from({ length: 5 }, (_, c) => ({
      field: `c${c}`,
      width: 100,
      filter: 'text' as const,
      floatingFilter: true,
    })),
  },
  {
    groupId: 'g2',
    headerName: 'Group 2',
    children: Array.from({ length: 5 }, (_, c) => ({
      field: `c${c + 5}`,
      width: 100,
      filter: 'text' as const,
      floatingFilter: true,
    })),
  },
  { field: 'total', width: 120, pinned: 'right' },
];

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    columnDefs: COLUMNS,
    rowData: Array.from({ length: 3 }, (_, r) => {
      const row: Row = { id: r, total: r };
      for (let c = 0; c < 10; c++) row[`c${c}`] = `${r}:${c}`;
      return row;
    }),
    ...options,
  });
  const q = (sel: string) => el.querySelector<HTMLElement>(sel)!;
  return {
    el,
    api,
    body: q('.st-body-center'),
    header: q('.st-header-root .st-zone-center'),
    floating: q('.st-floating-root .st-zone-center'),
    group: q('.st-header-groups-root .st-zone-center'),
  };
}

const headerCell = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-cell[data-st-col-id="${colId}"]`)!;

const press = (key: string) =>
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );

describe('header and body horizontal scroll stay in sync', () => {
  it('a stray scroll of the header row (native Tab focus) scrolls the body and other rows along', () => {
    const { body, header, floating, group } = setup();
    expect(body.scrollLeft).toBe(0);
    // The browser scrolls the header's overflow-hidden center zone to show a focused button
    header.scrollLeft = 300;
    header.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(300);
    expect(floating.scrollLeft).toBe(300);
    expect(group.scrollLeft).toBe(300);
    expect(header.scrollLeft).toBe(300);
  });

  it('a stray scroll of the floating filter row or a group row drives the body too', () => {
    const { body, header, floating, group } = setup();
    floating.scrollLeft = 150;
    floating.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(150);
    expect(header.scrollLeft).toBe(150);

    group.scrollLeft = 220;
    group.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(220);
    expect(header.scrollLeft).toBe(220);
    expect(floating.scrollLeft).toBe(220);
  });

  it('the echo of the grid syncing the header leaves the body where it is', () => {
    const { body, header } = setup();
    body.scrollLeft = 120;
    body.dispatchEvent(new Event('scroll'));
    expect(header.scrollLeft).toBe(120);
    // Momentum moved the body on before the header's scroll event from 120 arrives
    body.scrollLeft = 180;
    header.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(180);
  });

  it('Tab into the header right after a body scroll still drives the body', () => {
    const { el, body, header, floating } = setup();
    // A user scroll of the body: it leads for a moment, and zone scrolls count as its echo
    body.scrollLeft = 400;
    body.dispatchEvent(new Event('scroll'));
    expect(header.scrollLeft).toBe(400);
    // Within that moment Tab lands on the header's off-screen tab stop, and the browser
    // scrolls the header's center zone back to show it
    headerCell(el, 'c0').focus();
    header.scrollLeft = 0;
    header.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(0);
    expect(floating.scrollLeft).toBe(0);
  });

  it('the echo of a programmatic sync leaves the body where it is', () => {
    const { api, body, header } = setup();
    // No user scroll in progress: only the remembered offset tells the echo apart
    api.setScrollPosition({ left: 120 });
    expect(header.scrollLeft).toBe(120);
    body.scrollLeft = 180;
    header.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(180);
  });

  it('a header zone that cannot scroll as far as the body does not drag the body back', () => {
    const { api, body, header } = setup();
    Object.defineProperty(header, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(header, 'scrollWidth', { configurable: true, value: 450 });
    api.setScrollPosition({ left: 300 });
    // The browser clamps the header at its own maximum of 50px
    header.scrollLeft = 50;
    header.dispatchEvent(new Event('scroll'));
    expect(body.scrollLeft).toBe(300);
  });
});

describe('a focused column scrolls fully into view', () => {
  it('arrowing along the header focuses without native scroll and scrolls the body to the column', () => {
    const { el, body, header, floating } = setup();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    headerCell(el, 'c3').focus();
    focus.mockClear();
    // c4 spans 400..500, past the 400px center viewport: it must end flush with the right edge
    press('ArrowRight');
    expect(document.activeElement).toBe(headerCell(el, 'c4'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(body.scrollLeft).toBe(100);
    expect(header.scrollLeft).toBe(100);
    expect(floating.scrollLeft).toBe(100);

    // c3 is fully in view: nothing moves
    press('ArrowLeft');
    expect(document.activeElement).toBe(headerCell(el, 'c3'));
    expect(body.scrollLeft).toBe(100);
    // Back to c0: its left edge lines up with the center zone's left edge
    press('ArrowLeft');
    press('ArrowLeft');
    press('ArrowLeft');
    expect(document.activeElement).toBe(headerCell(el, 'c0'));
    expect(body.scrollLeft).toBe(0);
    expect(header.scrollLeft).toBe(0);
  });

  it('moving to a body cell partly hidden next to the pinned-right zone reveals all of it', () => {
    const { el, body, header } = setup();
    const cell = el.querySelector<HTMLElement>(
      '.st-body-center .st-row[data-st-row-index="0"] .st-cell[data-st-col-id="c3"]',
    );
    expect(cell).not.toBeNull();
    cell!.focus();
    press('ArrowRight');
    expect((document.activeElement as HTMLElement).dataset.stColId).toBe('c4');
    expect(body.scrollLeft).toBe(100);
    expect(header.scrollLeft).toBe(100);
  });

  it('moving into a pinned column does not scroll the center columns', () => {
    const { el, body } = setup();
    body.scrollLeft = 250;
    body.dispatchEvent(new Event('scroll'));
    headerCell(el, 'c0').focus();
    press('ArrowLeft');
    expect(document.activeElement).toBe(headerCell(el, 'id'));
    expect(body.scrollLeft).toBe(250);
  });
});
