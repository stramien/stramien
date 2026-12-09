import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CursorDatasource,
  type CursorGetRowsRequest,
  createGrid,
  type GridOptions,
} from '../src/index.js';
import { mountGrid } from './helpers.js';

type Entry = { id: number; action: string };

const ROW_HEIGHT = 40;
const VIEWPORT = 400; // 10 rows

let hosts: HTMLElement[] = [];
let frames: FrameRequestCallback[] = [];
const flushFrames = () => {
  for (let i = 0; i < 5 && frames.length; i++) {
    const run = frames;
    frames = [];
    for (const cb of run) cb(0);
  }
};
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 0));
    flushFrames();
  }
};

beforeEach(() => {
  frames = [];
  let id = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return ++id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

/** A server with `total` audit entries, paged by an opaque "after:<id>" cursor. */
function server(total: number, opts: { failOnCursor?: string } = {}) {
  const requests: CursorGetRowsRequest[] = [];
  const all = Array.from({ length: total }, (_, i) => ({
    id: i + 1,
    action: i % 2 ? 'delete' : 'create',
  }));
  const ds: CursorDatasource<Entry> = {
    getRowsAfter: async (req) => {
      requests.push(req);
      if (opts.failOnCursor && req.cursor === opts.failOnCursor) {
        opts.failOnCursor = undefined;
        throw new Error('Network down');
      }
      let rows = all;
      if (req.quickFilterText) rows = rows.filter((r) => r.action.includes(req.quickFilterText));
      if (req.sortModel[0]?.sort === 'desc') rows = [...rows].reverse();
      const start = req.cursor ? rows.findIndex((r) => `after:${r.id}` === req.cursor) + 1 : 0;
      const page = rows.slice(start, start + req.pageSize);
      const last = page.at(-1);
      const more = start + req.pageSize < rows.length;
      return { rows: page, nextCursor: more && last ? `after:${last.id}` : null };
    },
  };
  return { ds, requests };
}

function setup(ds: CursorDatasource<Entry>, options: Partial<GridOptions<Entry>> = {}) {
  const { el, api } = mountGrid<Entry>({
    rowData: [],
    rowModelType: 'serverSide',
    serverSideDatasource: ds,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'id' }, { field: 'action' }],
    rowHeight: ROW_HEIGHT,
    paginationPageSize: 25,
    virtualization: { enabled: true, overscan: 4, threshold: 10 },
    ...options,
  });
  const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: VIEWPORT, configurable: true });
  const scrollToEnd = async () => {
    viewport.scrollTop = api.getDisplayedRows().length * ROW_HEIGHT;
    viewport.dispatchEvent(new Event('scroll'));
    await settle();
  };
  const ids = () => api.getDisplayedRows().map((n) => n.data.id);
  return { el, api, scrollToEnd, ids };
}

describe('cursor datasource', () => {
  it('loads the first page, then the next one near the end', async () => {
    const { ds, requests } = server(70);
    const { scrollToEnd, ids } = setup(ds);
    await settle();
    expect(requests.map((r) => r.cursor)).toEqual([null]);
    expect(requests[0]!.pageSize).toBe(25);
    expect(ids()).toHaveLength(25);
    await scrollToEnd();
    expect(requests.map((r) => r.cursor)).toEqual([null, 'after:25']);
    expect(ids()).toHaveLength(50);
    await scrollToEnd();
    await scrollToEnd();
    expect(ids()).toHaveLength(70);
    expect(ids().at(-1)).toBe(70);
    // No more pages: scrolling further asks for nothing
    await scrollToEnd();
    expect(requests).toHaveLength(3);
  });

  it('says through hasMoreRows whether a next page follows', async () => {
    const { ds } = server(40);
    const { api, scrollToEnd, ids } = setup(ds);
    expect(api.hasMoreRows()).toBe(false); // nothing asked for yet
    await settle();
    expect(ids()).toHaveLength(25);
    expect(api.hasMoreRows()).toBe(true);
    await scrollToEnd();
    expect(ids()).toHaveLength(40);
    expect(api.hasMoreRows()).toBe(false);
  });

  it('emits modelUpdated once for each loaded page', async () => {
    const { ds } = server(70);
    const { api, scrollToEnd, ids } = setup(ds);
    let updates = 0;
    api.on('modelUpdated', () => {
      updates++;
    });
    await settle();
    expect(ids()).toHaveLength(25);
    expect(updates).toBe(1);
    await scrollToEnd();
    expect(ids()).toHaveLength(50);
    expect(updates).toBe(2);
  });

  it('keeps loading while a short page leaves the end in view', async () => {
    const { ds, requests } = server(30);
    const { ids } = setup(ds, { paginationPageSize: 4 });
    await settle();
    await settle();
    // 10 rows fit, threshold 10: it loads until the last visible row (9) is more than
    // 10 rows from the end, i.e. 24 rows, without any scrolling
    expect(ids()).toHaveLength(24);
    expect(requests.length).toBe(6);
  });

  it('starts over from the first page after a sort or search change', async () => {
    const { ds, requests } = server(70);
    const { api, scrollToEnd, ids } = setup(ds);
    await settle();
    await scrollToEnd();
    expect(ids()).toHaveLength(50);
    api.setSortModel([{ colId: 'id', sort: 'desc' }]);
    await settle();
    expect(requests.at(-1)).toMatchObject({
      cursor: null,
      sortModel: [{ colId: 'id', sort: 'desc' }],
    });
    expect(ids().slice(0, 2)).toEqual([70, 69]);
    expect(ids()).toHaveLength(25);
    api.setQuickFilter('delete');
    await settle();
    expect(requests.at(-1)).toMatchObject({ cursor: null, quickFilterText: 'delete' });
  });

  it('drops a next page that arrives after the query changed', async () => {
    let release!: () => void;
    const slow: CursorDatasource<Entry> = {
      getRowsAfter: async (req) => {
        if (req.cursor) await new Promise<void>((r) => (release = r));
        const base = req.sortModel.length ? 1000 : 0;
        const rows = Array.from({ length: 25 }, (_, i) => ({
          id: base + (req.cursor ? 25 : 0) + i,
          action: 'x',
        }));
        return { rows, nextCursor: 'more' };
      },
    };
    const { api, scrollToEnd, ids } = setup(slow);
    await settle();
    void scrollToEnd();
    await settle();
    api.setSortModel([{ colId: 'id', sort: 'asc' }]);
    await settle();
    release();
    await settle();
    expect(ids()[0]).toBe(1000);
    expect(ids().every((id) => id >= 1000)).toBe(true);
  });

  it('keeps the rows when a later page fails, and retries', async () => {
    const { ds } = server(70, { failOnCursor: 'after:25' });
    const { el, scrollToEnd, ids } = setup(ds);
    await settle();
    await scrollToEnd();
    expect(ids()).toHaveLength(25);
    const bar = el.querySelector('.st-load-more-error')!;
    expect(bar.textContent).toContain('Network down');
    expect(el.querySelector('.st-overlay')!.hasAttribute('hidden')).toBe(true);
    bar.querySelector('button')!.click();
    await settle();
    expect(ids()).toHaveLength(50);
    expect(el.querySelector('.st-load-more-error')).toBeNull();
  });

  it('stops at an empty page even when the server says there is more', async () => {
    let calls = 0;
    const ds: CursorDatasource<Entry> = {
      getRowsAfter: async ({ cursor }) => {
        calls++;
        return cursor
          ? { rows: [], hasMore: true, nextCursor: 'again' }
          : { rows: [{ id: 1, action: 'x' }], nextCursor: 'next' };
      },
    };
    const { ids } = setup(ds);
    for (let i = 0; i < 6; i++) await settle();
    expect(ids()).toEqual([1]);
    expect(calls).toBe(2);
  });

  it('ignores pagination', async () => {
    const { ds } = server(55);
    const { api } = setup(ds, { pagination: true });
    await settle();
    expect(api.getPaginationState().enabled).toBe(false);
  });
});

describe('hasMoreRows', () => {
  const mount = (options: Partial<GridOptions<Entry>>) => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    return createGrid<Entry>(el, {
      rowData: [],
      getRowId: ({ data }) => String(data.id),
      columnDefs: [{ field: 'id' }, { field: 'action' }],
      ...options,
    });
  };
  const all = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, action: 'create' }));
  const offsetSource = {
    getRows: async ({ startRow, endRow }: { startRow: number; endRow: number }) => ({
      rows: all.slice(startRow, endRow),
      totalRows: all.length,
    }),
  };

  it('is true while rows of a paged server-side datasource are on other pages', async () => {
    const paged = mount({
      rowModelType: 'serverSide',
      pagination: true,
      paginationPageSize: 10,
      serverSideDatasource: offsetSource,
    });
    await settle();
    expect(paged.getFilteredRows()).toHaveLength(10);
    expect(paged.hasMoreRows()).toBe(true);

    const onePage = mount({
      rowModelType: 'serverSide',
      pagination: true,
      paginationPageSize: 50,
      serverSideDatasource: offsetSource,
    });
    await settle();
    expect(onePage.getFilteredRows()).toHaveLength(40);
    expect(onePage.hasMoreRows()).toBe(false);
  });

  it('is false in the client-side row model', () => {
    expect(mount({ rowData: all }).hasMoreRows()).toBe(false);
  });
});
