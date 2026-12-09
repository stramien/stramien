import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type CursorDatasource,
  createGrid,
  type GridApi,
  type GridOptions,
  type ServerSideDatasource,
  type ServerSideGetRowsRequest,
} from '../src/index.js';
import { COLS, makeHost, PRODUCTS, type Product } from './fixtures/products.js';

type Row = { name: string };

const hosts: HTMLElement[] = [];
const apis: GridApi<Row>[] = [];
afterEach(() => {
  for (const api of apis.splice(0)) api.destroy();
  for (const el of hosts.splice(0)) el.remove();
  vi.restoreAllMocks();
});

const tick = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

function setup(options: Partial<GridOptions<Row>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    columnDefs: [{ field: 'name' }],
    rowModelType: 'serverSide',
    ...options,
  });
  apis.push(api);
  return { el, api };
}

/** A datasource whose requests stay pending until the test resolves them. */
function pending() {
  const calls: {
    req: ServerSideGetRowsRequest;
    resolve: (r: { rows: Row[]; totalRows: number }) => void;
  }[] = [];
  const ds: ServerSideDatasource<Row> = {
    getRows: (req) => new Promise((resolve) => calls.push({ req, resolve })),
  };
  return { ds, calls };
}

const ROW_HEIGHT = 40;

/**
 * Cursor datasource: animation frames run on demand, and scrolling the 400 px body to the
 * end asks for the next page.
 */
function cursorFrames() {
  let frames: FrameRequestCallback[] = [];
  let id = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    frames.push(cb);
    return ++id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 0));
      for (let j = 0; j < 5 && frames.length; j++) {
        const run = frames;
        frames = [];
        for (const cb of run) cb(0);
      }
    }
  };
  const scrollToEnd = async (el: HTMLElement, api: GridApi<Row>) => {
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    viewport.scrollTop = api.getDisplayedRows().length * ROW_HEIGHT;
    viewport.dispatchEvent(new Event('scroll'));
    await settle();
  };
  return { settle, scrollToEnd };
}

const names = (api: GridApi<Row>) => api.getDisplayedRows().map((n) => n.data?.name);
/** The loading bar over rows that are shown. */
const loadingBarShown = (el: HTMLElement) =>
  !(el.querySelector('.st-loading-bar') as HTMLElement).hidden;

describe('server requests end with the datasource, the row model or the grid', () => {
  it('drops and aborts a pending request when switching to client-side rows', async () => {
    const { ds, calls } = pending();
    const { api } = setup({ serverSideDatasource: ds });
    await tick();
    expect(calls).toHaveLength(1);
    api.updateOptions({
      rowModelType: 'clientSide',
      rowData: [{ name: 'client1' }, { name: 'client2' }],
    });
    expect(calls[0]!.req.signal.aborted).toBe(true);
    expect(names(api)).toEqual(['client1', 'client2']);
    calls[0]!.resolve({ rows: [{ name: 'server1' }], totalRows: 1 });
    await tick();
    expect(names(api)).toEqual(['client1', 'client2']);
  });

  it('clears the loading state of the pending request on a row model switch', async () => {
    const { ds } = pending();
    const { el, api } = setup({ serverSideDatasource: ds });
    await tick();
    api.updateOptions({ rowModelType: 'clientSide', rowData: [{ name: 'client1' }] });
    expect(api.getDisplayedRows()).toHaveLength(1);
    expect(loadingBarShown(el)).toBe(false);
  });

  it('keeps the loading state the app set on a row model switch', async () => {
    const { ds } = pending();
    const { el, api } = setup({ serverSideDatasource: ds });
    await tick();
    api.setLoading(true);
    api.updateOptions({ rowModelType: 'clientSide', rowData: [{ name: 'client1' }] });
    expect(loadingBarShown(el)).toBe(true);
  });

  it('shows the client rows of the options after switching back without new rowData', async () => {
    const ds: ServerSideDatasource<Row> = {
      getRows: async () => ({ rows: [{ name: 'server1' }], totalRows: 1 }),
    };
    const { api } = setup({ serverSideDatasource: ds });
    await tick();
    expect(names(api)).toEqual(['server1']);
    api.updateOptions({ rowModelType: 'clientSide' });
    expect(names(api)).toEqual([]);
  });

  it('drops and aborts a pending request after setServerSideDatasource(null)', async () => {
    const { ds, calls } = pending();
    const { api } = setup({ serverSideDatasource: ds });
    await tick();
    api.setServerSideDatasource(null);
    expect(calls[0]!.req.signal.aborted).toBe(true);
    calls[0]!.resolve({ rows: [{ name: 'detached' }], totalRows: 1 });
    await tick();
    expect(names(api)).not.toContain('detached');
  });

  it('drops and aborts a pending request when the datasource option is removed', async () => {
    const { ds, calls } = pending();
    const { api } = setup({ serverSideDatasource: ds });
    await tick();
    api.updateOptions({ serverSideDatasource: undefined });
    expect(calls[0]!.req.signal.aborted).toBe(true);
    calls[0]!.resolve({ rows: [{ name: 'detached' }], totalRows: 1 });
    await tick();
    expect(names(api)).not.toContain('detached');
  });

  it('ignores a stale response after a datasource swap', async () => {
    const first = pending();
    const second = pending();
    const { api } = setup({ serverSideDatasource: first.ds });
    await tick();
    api.updateOptions({ serverSideDatasource: second.ds });
    expect(first.calls[0]!.req.signal.aborted).toBe(true);
    second.calls[0]!.resolve({ rows: [{ name: 'new' }], totalRows: 1 });
    await tick();
    first.calls[0]!.resolve({ rows: [{ name: 'old' }], totalRows: 1 });
    await tick();
    expect(names(api)).toEqual(['new']);
  });

  /** A cursor datasource whose second page never arrives. */
  const stuckCursor = () => {
    const signals: AbortSignal[] = [];
    const ds: CursorDatasource<Row> = {
      getRowsAfter: (req) => {
        signals.push(req.signal);
        if (req.cursor === null) {
          return Promise.resolve({
            rows: Array.from({ length: 25 }, (_, i) => ({ name: `r${i}` })),
            nextCursor: 'c1',
          });
        }
        return new Promise(() => {});
      },
    };
    return { ds, signals };
  };
  const cursorOptions = { rowHeight: ROW_HEIGHT, paginationPageSize: 25 };

  it('aborts an in-flight cursor load-more on destroy', async () => {
    const { settle, scrollToEnd } = cursorFrames();
    const { ds, signals } = stuckCursor();
    const { el, api } = setup({ serverSideDatasource: ds, ...cursorOptions });
    await settle();
    await scrollToEnd(el, api);
    expect(signals).toHaveLength(2);
    const loadMore = signals[1]!;
    expect(loadMore.aborted).toBe(false);
    api.destroy();
    expect(loadMore.aborted).toBe(true);
  });

  it('aborts an in-flight cursor load-more and hides its bar when the row model switches', async () => {
    const { settle, scrollToEnd } = cursorFrames();
    const { ds, signals } = stuckCursor();
    const { el, api } = setup({ serverSideDatasource: ds, ...cursorOptions });
    await settle();
    await scrollToEnd(el, api);
    expect(signals).toHaveLength(2);
    expect(loadingBarShown(el)).toBe(true);
    api.updateOptions({ rowModelType: 'clientSide', rowData: [{ name: 'c' }] });
    expect(signals[1]!.aborted).toBe(true);
    expect(loadingBarShown(el)).toBe(false);
  });
});

describe('the page size survives datasource swaps and pagination toggles', () => {
  const ds = (): ServerSideDatasource<Row> => ({
    getRows: async (req) => ({
      rows: Array.from({ length: req.pageSize }, (_, i) => ({ name: `r${req.startRow + i}` })),
      totalRows: 500,
    }),
  });

  it('keeps the page size of initialState after a datasource swap', async () => {
    const { api } = setup({
      serverSideDatasource: ds(),
      pagination: true,
      initialState: { pagination: { pageSize: 50 } },
    });
    await tick();
    expect(api.getState().pagination?.pageSize).toBe(50);
    api.updateOptions({ serverSideDatasource: ds() });
    await tick();
    expect(api.getState().pagination?.pageSize).toBe(50);
  });

  it("keeps the user's page size after a datasource swap", async () => {
    const next = pending();
    const { api } = setup({
      serverSideDatasource: ds(),
      pagination: true,
      initialState: { pagination: { pageSize: 50 } },
    });
    await tick();
    api.setPageSize(100);
    await tick();
    api.updateOptions({ serverSideDatasource: next.ds });
    expect(api.getState().pagination?.pageSize).toBe(100);
    expect(next.calls[0]!.req.pageSize).toBe(100);
  });

  it("keeps the user's page size after api.setServerSideDatasource", async () => {
    const next = pending();
    const { api } = setup({ serverSideDatasource: ds(), pagination: true });
    await tick();
    api.setPageSize(100);
    await tick();
    api.setServerSideDatasource(next.ds);
    expect(api.getState().pagination?.pageSize).toBe(100);
    expect(next.calls[0]!.req.pageSize).toBe(100);
  });

  it('keeps the page size of initialState when pagination is toggled', async () => {
    const { api } = setup({
      serverSideDatasource: ds(),
      pagination: true,
      initialState: { pagination: { pageSize: 50 } },
    });
    await tick();
    api.updateOptions({ pagination: false });
    await tick();
    api.updateOptions({ pagination: true });
    await tick();
    expect(api.getState().pagination?.pageSize).toBe(50);
  });

  it('applies a changed paginationPageSize', async () => {
    const { api } = setup({
      serverSideDatasource: ds(),
      pagination: true,
      initialState: { pagination: { pageSize: 50 } },
    });
    await tick();
    api.updateOptions({ paginationPageSize: 10 });
    await tick();
    expect(api.getState().pagination?.pageSize).toBe(10);
  });
});

describe('server-side row numbers', () => {
  const rowNumberWidth = (api: GridApi<Row>) =>
    api.getColumns().find((c) => c.isRowNumberColumn)?.width;

  it('widen the row number column for a 7-digit row count', async () => {
    // The width a client grid gives 7 digits, without building a 1M-row grid: the client
    // widths at 3 and 4 digits give the step per digit, three digits more is 7
    const clientWidth = (rows: number) =>
      rowNumberWidth(
        setup({
          rowModelType: 'clientSide',
          rowNumbers: true,
          rowData: Array.from({ length: rows }, () => ({ name: 'x' })),
        }).api,
      )!;
    const three = clientWidth(100);
    const four = clientWidth(1_000);
    expect(four).toBeGreaterThan(three);
    const expected = four + 3 * (four - three);
    const { el, api } = setup({
      rowNumbers: true,
      pagination: true,
      paginationPageSize: 25,
      serverSideDatasource: {
        getRows: async (req) => ({
          rows: Array.from({ length: req.endRow - req.startRow }, (_, i) => ({
            name: `r${req.startRow + i}`,
          })),
          totalRows: 1_000_000,
        }),
      },
    });
    const before = rowNumberWidth(api);
    await tick();
    const after = rowNumberWidth(api);
    expect(after).toBeGreaterThan(before!);
    expect(after).toBe(expected);
    // The rendered header cell follows the wider column
    const header = el.querySelector<HTMLElement>('[data-st-col-id="__st_row_number__"]');
    if (header?.style.width) expect(header.style.width).toBe(`${after}px`);
  });

  it('widen the row number column as cursor pages are appended', async () => {
    const { settle, scrollToEnd } = cursorFrames();
    let page = 0;
    const ds: CursorDatasource<Row> = {
      getRowsAfter: async () => {
        page++;
        return {
          rows: Array.from({ length: 60 }, (_, i) => ({ name: `p${page}-${i}` })),
          nextCursor: page < 2 ? `c${page}` : null,
        };
      },
    };
    const { el, api } = setup({
      rowNumbers: true,
      serverSideDatasource: ds,
      rowHeight: ROW_HEIGHT,
      paginationPageSize: 60,
    });
    await settle();
    expect(api.getDisplayedRows()).toHaveLength(60);
    const twoDigits = rowNumberWidth(api)!;
    await scrollToEnd(el, api);
    // 120 rows: three digits
    expect(api.getDisplayedRows()).toHaveLength(120);
    // Rendering everything for the wider column keeps the scroll position
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    expect(viewport.scrollTop).toBe(60 * ROW_HEIGHT);
    const threeDigits = setup({
      rowModelType: 'clientSide',
      rowNumbers: true,
      rowData: Array.from({ length: 120 }, () => ({ name: 'x' })),
    });
    expect(rowNumberWidth(api)).toBe(rowNumberWidth(threeDigits.api));
    expect(rowNumberWidth(api)).toBeGreaterThan(twoDigits);
  });
});

describe('server-side rows with pagination, search and retry', () => {
  it('fetches rows asynchronously in serverSide mode, supports search/sort/page, and handles errors with retry', async () => {
    const el = makeHost();
    let shouldFail = false;

    const getRows = vi.fn(async (req) => {
      if (shouldFail) {
        throw new Error('Backend 503');
      }
      const filtered = req.quickFilterText
        ? PRODUCTS.filter((p) => p.name.toLowerCase().includes(req.quickFilterText.toLowerCase()))
        : PRODUCTS;
      return {
        rows: filtered.slice(req.startRow, req.endRow),
        totalRows: filtered.length,
      };
    });

    const datasource: ServerSideDatasource<Product> = { getRows };

    const api = createGrid<Product>(el, {
      rowData: [],
      columnDefs: COLS,
      getRowId: ({ data }) => String(data.id),
      rowModelType: 'serverSide',
      serverSideDatasource: datasource,
      pagination: true,
      paginationPageSize: 2,
    });

    // Wait for initial async fetch
    await vi.waitFor(() => {
      expect(api.getDisplayedRows()).toHaveLength(2);
    });
    expect(api.getPaginationState()).toMatchObject({
      totalRows: 4,
      totalPages: 2,
      currentPage: 0,
    });

    // Go to page 2
    api.goToNextPage();
    await vi.waitFor(() => {
      expect(api.getDisplayedRows()[0]?.data.id).toBe(3);
    });

    // Trigger server error -> overlay displays error + Retry button
    shouldFail = true;
    api.setQuickFilter('Delta');
    await vi.waitFor(() => {
      expect(el.querySelector('.st-overlay')?.textContent).toContain('Backend 503');
    });

    // Retry recovers cleanly
    shouldFail = false;
    el.querySelector<HTMLButtonElement>('.st-overlay button')!.click();
    await vi.waitFor(() => {
      expect(api.getDisplayedRows()).toHaveLength(1);
      expect(api.getDisplayedRows()[0]?.data.name).toBe('Delta Cloud');
    });

    api.destroy();
  });
});
