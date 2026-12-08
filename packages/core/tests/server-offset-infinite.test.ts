import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type GridApi,
  type GridOptions,
  type ServerSideDatasource,
  type ServerSideGetRowsRequest,
} from '../src/index.js';

type Row = { id: number; action: string };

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

/**
 * An offset server with `total` rows. `reportedTotal` is the `totalRows` it claims (a server
 * may count more rows than it ends up sending).
 */
function server(
  total: number,
  opts: { reportedTotal?: number; failAt?: number; ids?: 'own' | 'none' } = {},
) {
  const requests: ServerSideGetRowsRequest[] = [];
  const all = Array.from({ length: total }, (_, i) => ({
    id: i + 1,
    action: i % 2 ? 'delete' : 'create',
  }));
  const ds: ServerSideDatasource<Row> = {
    getRows: async (req) => {
      requests.push(req);
      if (opts.failAt !== undefined && req.startRow === opts.failAt) {
        opts.failAt = undefined;
        throw new Error('Network down');
      }
      let rows = all;
      if (req.sortModel[0]?.sort === 'desc') rows = [...rows].reverse();
      return {
        rows: rows.slice(req.startRow, req.endRow),
        totalRows: opts.reportedTotal ?? rows.length,
      };
    },
  };
  return { ds, requests };
}

function setup(ds: ServerSideDatasource<Row>, options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [],
    rowModelType: 'serverSide',
    serverSideDatasource: ds,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'id' }, { field: 'action' }],
    rowHeight: ROW_HEIGHT,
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

describe('offset server-side datasource without pagination', () => {
  it('loads the next block from the loaded row count when scrolled to the end', async () => {
    const { ds, requests } = server(1000);
    const { api, scrollToEnd, ids } = setup(ds);
    await settle();
    expect(requests.map((r) => [r.startRow, r.endRow])).toEqual([[0, 50]]);
    expect(ids()).toHaveLength(50);
    expect(api.hasMoreRows()).toBe(true);

    await scrollToEnd();
    expect(requests.map((r) => [r.startRow, r.endRow])).toEqual([
      [0, 50],
      [50, 100],
    ]);
    expect(requests[1]).toMatchObject({ page: 1, pageSize: 50 });
    expect(ids()).toHaveLength(100);
    expect(ids().slice(48, 52)).toEqual([49, 50, 51, 52]);
    expect(api.getTotalRowCount()).toBe(1000);
  });

  it('stops after a block shorter than requested', async () => {
    // Claims 1000 rows but has only 120: the short third block ends the list
    const { ds, requests } = server(120, { reportedTotal: 1000 });
    const { api, scrollToEnd, ids } = setup(ds);
    await settle();
    await scrollToEnd();
    await scrollToEnd();
    expect(ids()).toHaveLength(120);
    expect(ids().at(-1)).toBe(120);
    expect(requests).toHaveLength(3);
    expect(api.hasMoreRows()).toBe(false);
    // The total no longer counts rows the grid cannot reach
    expect(api.getTotalRowCount()).toBe(120);
    await scrollToEnd();
    await scrollToEnd();
    expect(requests).toHaveLength(3);
  });

  it('stops once totalRows rows are loaded', async () => {
    const { ds, requests } = server(100);
    const { api, scrollToEnd, ids } = setup(ds);
    await settle();
    await scrollToEnd();
    expect(ids()).toHaveLength(100);
    expect(api.hasMoreRows()).toBe(false);
    await scrollToEnd();
    expect(requests).toHaveLength(2);
  });

  it('asks nothing more after a first block shorter than asked', async () => {
    // The server claims 40 rows but sends 5: the end is in view, yet the short block ends it
    const { ds, requests } = server(5, { reportedTotal: 40 });
    const { api, ids } = setup(ds);
    await settle();
    await settle();
    expect(ids()).toHaveLength(5);
    expect(requests).toHaveLength(1);
    expect(api.hasMoreRows()).toBe(false);
    expect(api.getTotalRowCount()).toBe(5);
  });

  it('moves on past a block of rows it already has', async () => {
    // The server repeats rows (they moved since the last block): none are listed twice and
    // the next block starts where the server's block ended, so loading does not loop
    const requests: ServerSideGetRowsRequest[] = [];
    const ds: ServerSideDatasource<Row> = {
      getRows: async (req) => {
        requests.push(req);
        const from = req.startRow === 50 ? 0 : req.startRow;
        const rows = Array.from({ length: 50 }, (_, i) => ({ id: from + i + 1, action: 'x' }));
        return { rows: req.startRow >= 150 ? [] : rows, totalRows: 400 };
      },
    };
    const { scrollToEnd, ids } = setup(ds);
    await settle();
    // Block 50 adds nothing, so the end stays in view and block 100 follows by itself
    await scrollToEnd();
    expect(requests.map((r) => r.startRow)).toEqual([0, 50, 100]);
    expect(ids()).toHaveLength(100);
    expect(new Set(ids()).size).toBe(100);
  });

  it('asks blocks of paginationPageSize when that is more than 50', async () => {
    const { ds, requests } = server(300);
    const { scrollToEnd } = setup(ds, { paginationPageSize: 80 });
    await settle();
    await scrollToEnd();
    expect(requests.map((r) => [r.startRow, r.endRow])).toEqual([
      [0, 80],
      [80, 160],
    ]);
  });

  it('keeps ids unique without getRowId', async () => {
    const { ds } = server(200);
    const { api, scrollToEnd } = setup(ds, { getRowId: undefined });
    await settle();
    await scrollToEnd();
    const nodeIds = api.getDisplayedRows().map((n) => n.id);
    expect(nodeIds).toHaveLength(100);
    expect(new Set(nodeIds).size).toBe(100);
    expect(api.getDisplayedRows()[50]!.data.id).toBe(51);
  });

  it('starts over from the first block after a sort change, dropping a late block', async () => {
    let release!: () => void;
    const requests: ServerSideGetRowsRequest[] = [];
    const slow: ServerSideDatasource<Row> = {
      getRows: async (req) => {
        requests.push(req);
        if (req.startRow > 0 && !req.sortModel.length)
          await new Promise<void>((r) => (release = r));
        const base = req.sortModel.length ? 1000 : 0;
        const rows = Array.from({ length: req.endRow - req.startRow }, (_, i) => ({
          id: base + req.startRow + i,
          action: 'x',
        }));
        return { rows, totalRows: 500 };
      },
    };
    const { api, scrollToEnd, ids } = setup(slow);
    await settle();
    void scrollToEnd();
    await settle();
    expect(requests.at(-1)!.startRow).toBe(50);
    api.setSortModel([{ colId: 'id', sort: 'asc' }]);
    await settle();
    // The new query starts over from the first block
    expect(requests.find((r) => r.sortModel.length)).toMatchObject({ startRow: 0 });
    release();
    await settle();
    expect(ids()[0]).toBe(1000);
    expect(ids().every((id) => id >= 1000)).toBe(true);
    // Loading more works again for the new query
    const loaded = ids().length;
    await scrollToEnd();
    expect(requests.at(-1)).toMatchObject({ startRow: loaded, sortModel: [{ colId: 'id' }] });
    expect(ids()).toHaveLength(loaded + 50);
  });

  it('keeps the rows when a later block fails, and retries', async () => {
    const { ds } = server(200, { failAt: 50 });
    const { el, scrollToEnd, ids } = setup(ds);
    await settle();
    await scrollToEnd();
    expect(ids()).toHaveLength(50);
    const bar = el.querySelector('.st-load-more-error')!;
    expect(bar.textContent).toContain('Network down');
    bar.querySelector('button')!.click();
    await settle();
    expect(ids()).toHaveLength(100);
    expect(el.querySelector('.st-load-more-error')).toBeNull();
  });

  it('does not load more blocks with pagination on', async () => {
    const { ds, requests } = server(200);
    const { scrollToEnd } = setup(ds, { pagination: true, paginationPageSize: 25 });
    await settle();
    await scrollToEnd();
    await scrollToEnd();
    expect(requests.map((r) => r.startRow)).toEqual([0]);
  });

  it('asks the first block as page 0 after pagination is turned off on a later page', async () => {
    const { ds, requests } = server(400);
    const { api } = setup(ds, { pagination: true, paginationPageSize: 50 });
    await settle();
    api.goToPage(3);
    await settle();
    expect(requests.at(-1)).toMatchObject({ startRow: 150, page: 3 });
    api.updateOptions({ pagination: false });
    await settle();
    expect(requests.at(-1)).toMatchObject({ startRow: 0, endRow: 50, page: 0 });
  });

  it('keeps the scroll position on a refresh of a list that fits in one block', async () => {
    const { ds } = server(40);
    const { el, api } = setup(ds);
    await settle();
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    viewport.scrollTop = 600;
    api.refreshServerSide();
    await settle();
    expect(viewport.scrollTop).toBe(600);
  });

  it('scrolls to the top when a reload replaces blocks loaded on scroll', async () => {
    const { ds } = server(400);
    const { el, api, scrollToEnd, ids } = setup(ds);
    await settle();
    await scrollToEnd();
    expect(ids()).toHaveLength(100);
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    expect(viewport.scrollTop).toBeGreaterThan(0);
    api.refreshServerSide();
    await settle();
    expect(viewport.scrollTop).toBe(0);
    expect(ids()).toHaveLength(50);
  });

  it('drops a block in flight when the datasource is swapped', async () => {
    let release!: () => void;
    let signal: AbortSignal | undefined;
    const slow: ServerSideDatasource<Row> = {
      getRows: async (req) => {
        if (req.startRow > 0) {
          signal = req.signal;
          await new Promise<void>((r) => (release = r));
        }
        const rows = Array.from({ length: 50 }, (_, i) => ({ id: req.startRow + i, action: 'x' }));
        return { rows, totalRows: 500 };
      },
    };
    const { el, api, scrollToEnd, ids } = setup(slow);
    await settle();
    void scrollToEnd();
    await settle();
    expect(signal).toBeDefined();
    const { ds: next } = server(10);
    api.updateOptions({ serverSideDatasource: next });
    expect(signal!.aborted).toBe(true);
    expect(el.querySelector('.st-load-more-error')).toBeNull();
    await settle();
    release();
    await settle();
    expect(ids()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(api.hasMoreRows()).toBe(false);
  });
});
