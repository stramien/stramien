import type {
  CellEditorComponentParams,
  CellRendererParams,
  ColumnDefItem,
  GridApi,
  LocaleTextChangedEvent,
} from '@stramien/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type App,
  createApp,
  defineAsyncComponent,
  defineComponent,
  type FunctionalComponent,
  h,
  isProxy,
  nextTick,
  ref,
} from 'vue';
import { StramienGrid, type StramienGridExpose, vanillaRenderer } from '../src/index.js';

interface Row {
  id: number;
  name: string;
  v: number;
}

let activeApps: Array<{ app: App; el: HTMLDivElement }> = [];

function mountVue(rootComp: ReturnType<typeof defineComponent>): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const app = createApp(rootComp);
  app.mount(el);
  activeApps.push({ app, el });
  return el;
}

async function flushPortals(): Promise<void> {
  await Promise.resolve();
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

afterEach(() => {
  for (const { app, el } of activeApps) {
    app.unmount();
    el.remove();
  }
  activeApps = [];
});

const ValueBadge = defineComponent({
  name: 'ValueBadge',
  props: {
    value: { type: Number, required: true },
  },
  setup(props) {
    return () => h('b', { class: 'vue-comp-cell' }, `#${props.value}`);
  },
});

const StatefulCell = defineComponent({
  name: 'StatefulCell',
  props: {
    node: { type: Object, required: true },
  },
  setup(props) {
    const count = ref(0);
    return () =>
      h(
        'button',
        {
          type: 'button',
          class: 'stateful-vue-btn',
          'data-row': (props.node as { id: string }).id,
          onClick: () => {
            count.value += 1;
          },
        },
        String(count.value),
      );
  },
});

const ThrowingCell = defineComponent({
  name: 'ThrowingCell',
  setup() {
    return () => {
      throw new Error('vue cell boom');
    };
  },
});

describe('@stramien/vue adapter', () => {
  it('renders scoped #cell-<colId> slots, Vue component renderers, and #detail slots cleanly', async () => {
    let api: GridApi<Row> | null = null;
    let exposedApiInsideReady: GridApi<Row> | null = null;

    const Host = defineComponent({
      setup() {
        const gridRef = ref<StramienGridExpose<Row> | null>(null);
        const rows = ref<Row[]>([
          { id: 1, name: 'Alice', v: 10 },
          { id: 2, name: 'Bram', v: 20 },
        ]);
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name' },
          { field: 'v', cellRenderer: ValueBadge as never, editable: true },
        ];
        return () =>
          h(
            StramienGrid,
            {
              ref: gridRef,
              rowData: rows.value,
              columnDefs: cols,
              getRowId: ({ data }: { data: Row }) => String(data.id),
              masterDetail: true,
              onGridReady: (e: { api: GridApi<Row> }) => {
                api = e.api;
                exposedApiInsideReady = gridRef.value?.getApi() ?? null;
              },
            },
            {
              'cell-name': ({ value }: CellRendererParams<Row, string>) =>
                h('span', { class: 'vue-slot-cell' }, `Name:${value}`),
              detail: ({ data }: { data: Row }) =>
                h('div', { class: 'vue-detail-slot' }, `Detail:${data.name}`),
            },
          );
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    expect(api).not.toBeNull();
    expect(exposedApiInsideReady).toBe(api);
    expect([...el.querySelectorAll('.vue-slot-cell')].map((n) => n.textContent)).toEqual([
      'Name:Alice',
      'Name:Bram',
    ]);
    expect([...el.querySelectorAll('.vue-comp-cell')].map((n) => n.textContent)).toEqual([
      '#10',
      '#20',
    ]);

    api!.setRowExpanded('1', true);
    await flushPortals();
    expect(el.querySelector('.vue-detail-slot')?.textContent).toBe('Detail:Alice');
  });

  it('emits modelUpdated, themeChanged and localeTextChanged', async () => {
    let api: GridApi<Row> | null = null;
    const theme = ref<'light' | 'dark'>('light');
    const columns = ref('Columns');
    const calls: string[] = [];
    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [{ field: 'name' }];
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
            theme: theme.value,
            localeText: { columns: columns.value },
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
            },
            onModelUpdated: () => calls.push('model'),
            onThemeChanged: (e: { theme: string }) => calls.push(`theme ${e.theme}`),
            onLocaleTextChanged: (e: LocaleTextChangedEvent<Row>) =>
              calls.push(`locale ${e.localeText?.columns}`),
          });
      },
    });
    mountVue(Host);
    await flushPortals();
    calls.length = 0;
    theme.value = 'dark';
    columns.value = 'Kolommen';
    await flushPortals();
    api!.applyTransaction({ add: [{ id: 2, name: 'Bram', v: 20 }] });
    // New texts run the rows again (cells may show them)
    expect(calls).toEqual(['model', 'theme dark', 'locale Kolommen', 'model']);
  });

  it('sends only changed props so unrelated updates do not clobber API state', async () => {
    let api: GridApi<Row> | null = null;
    const theme = ref<'light' | 'dark'>('light');

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [{ field: 'name' }];
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
            theme: theme.value,
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
            },
          });
      },
    });

    mountVue(Host);
    await flushPortals();

    api!.applyTransaction({ add: [{ id: 2, name: 'Bram', v: 20 }] });
    api!.setQuickFilter('Bram');
    expect(api!.getTotalRowCount()).toBe(2);
    expect(api!.getFilteredRowCount()).toBe(1);

    theme.value = 'dark';
    await flushPortals();

    expect(api!.getTotalRowCount()).toBe(2);
    expect(api!.getQuickFilter()).toBe('Bram');
    expect(api!.getFilteredRowCount()).toBe(1);
  });

  it('supports vanillaRenderer and isolates throwing cell renderers', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const domCell = vanillaRenderer<Row, string>(({ value }) => {
      const i = document.createElement('i');
      i.className = 'vanilla-cell';
      i.textContent = `raw:${value}`;
      return i;
    });

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name', cellRenderer: domCell },
          { field: 'v', cellRenderer: ThrowingCell as never },
        ];
        return () =>
          h('div', [
            h('p', { class: 'outside-vue' }, 'alive'),
            h(StramienGrid, { rowData: rows, columnDefs: cols }),
          ]);
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    expect(el.querySelector('.outside-vue')?.textContent).toBe('alive');
    expect(el.querySelector('.vanilla-cell')?.textContent).toBe('raw:Alice');
    errSpy.mockRestore();
  });

  it('preserves Vue cell ref() state across virtual scroll steps while row stays in window', async () => {
    let api: GridApi<Row> | null = null;
    const rows: Row[] = Array.from({ length: 500 }, (_, i) => ({
      id: i,
      name: `User ${i}`,
      v: i,
    }));
    const cols: ColumnDefItem<Row>[] = [
      { field: 'id', width: 80 },
      { field: 'v', width: 120, cellRenderer: StatefulCell as never },
    ];

    const Host = defineComponent({
      setup() {
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
            rowHeight: 40,
            virtualization: { enabled: true, overscan: 4, threshold: 50 },
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
            },
          });
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    api!.refreshCells();
    await flushPortals();

    const btn10 = el.querySelector('.stateful-vue-btn[data-row="10"]') as HTMLButtonElement;
    expect(btn10).not.toBeNull();
    expect(btn10.textContent).toBe('0');
    btn10.click();
    await flushPortals();
    expect(btn10.textContent).toBe('1');

    // Scroll down by 280px (window shifts [0..15) -> [3..22); row 10 stays in the window)
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    viewport.scrollTop = 280;
    viewport.dispatchEvent(new Event('scroll'));
    rafSpy.mockRestore();
    await flushPortals();

    const btn10After = el.querySelector('.stateful-vue-btn[data-row="10"]') as HTMLButtonElement;
    expect(btn10After).toBe(btn10);
    expect(btn10After.textContent).toBe('1');
    expect(el.querySelector('.stateful-vue-btn[data-row="0"]')).toBeNull();
    expect(el.querySelector('.stateful-vue-btn[data-row="18"]')).not.toBeNull();
  });

  it('keeps Vue cell state and shows new data when another field of the row changes', async () => {
    let api: GridApi<Row> | null = null;
    const cols: ColumnDefItem<Row>[] = [
      { field: 'v', cellRenderer: StatefulCell as never },
      { field: 'name', cellRenderer: ValueBadge as never },
    ];
    const Host = defineComponent({
      setup() {
        return () =>
          h(StramienGrid, {
            rowData: [{ id: 1, name: 'a', v: 1 }],
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
            },
          });
      },
    });
    const el = mountVue(Host);
    await flushPortals();
    const btn = el.querySelector('.stateful-vue-btn') as HTMLButtonElement;
    btn.click();
    await flushPortals();
    expect(btn.textContent).toBe('1');

    // Only 'name' changes: the 'v' cell re-renders with new params but keeps its state
    api!.applyTransaction({ update: [{ id: 1, name: 'b', v: 1 }] });
    await flushPortals();
    expect(el.querySelector('.stateful-vue-btn')).toBe(btn);
    expect(btn.textContent).toBe('1');
  });

  it('passes getRowId as a stable wrapper, so a new inline function is not sent to the grid', async () => {
    let api: GridApi<Row> | null = null;
    let updateSpy: ReturnType<typeof vi.spyOn> | null = null;
    const tick = ref(0);

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [{ field: 'name' }];
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => `r${data.id}`,
            ariaLabel: `grid ${tick.value}`,
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
              updateSpy = vi.spyOn(e.api, 'updateOptions');
            },
          });
      },
    });

    mountVue(Host);
    await flushPortals();
    tick.value = 1;
    await flushPortals();

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(Object.keys(updateSpy!.mock.calls[0]![0] as object)).toEqual(['ariaLabel']);
    expect(api!.getRowNode('r1')).toBeDefined();
  });

  it('passes detailCellRenderer as a stable wrapper, so an inline function does not remount cells or details', async () => {
    let api: GridApi<Row> | null = null;
    let updateSpy: ReturnType<typeof vi.spyOn> | null = null;
    const tick = ref(0);
    const useDetail = ref(true);

    const Host = defineComponent({
      setup() {
        const rows = [
          { id: 1, name: 'Alice', v: 10 },
          { id: 2, name: 'Bram', v: 20 },
        ];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name' },
          { field: 'v', cellRenderer: ValueBadge as never },
        ];
        return () => {
          const t = tick.value;
          return h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
            masterDetail: true,
            detailCellRenderer: useDetail.value
              ? (p: { data: Row }) => h('div', { class: 'fn-detail' }, `D:${p.data.name}:${t}`)
              : undefined,
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
              updateSpy = vi.spyOn(e.api, 'updateOptions');
            },
          });
        };
      },
    });

    const el = mountVue(Host);
    await flushPortals();
    api!.setRowExpanded('1', true);
    await flushPortals();

    const cell = el.querySelector('.vue-comp-cell');
    const detail = el.querySelector('.fn-detail');
    expect(cell?.textContent).toBe('#10');
    expect(detail?.textContent).toBe('D:Alice:0');

    tick.value = 1;
    await flushPortals();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(el.querySelector('.vue-comp-cell')).toBe(cell);
    expect(el.querySelector('.fn-detail')).toBe(detail);
    // The latest function renders the open panel
    expect(detail?.textContent).toBe('D:Alice:1');

    useDetail.value = false;
    await flushPortals();
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy!.mock.calls[0]![0]).toEqual({ detailCellRenderer: undefined });
  });

  it('a throwing #cell slot, function or component only blanks its own cells', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const throwingFn = (p: CellRendererParams<Row, number>) => {
      if (p.data.id === 2) throw new Error('fn boom');
      return h('u', { class: 'fn-ok' }, String(p.value));
    };

    const Host = defineComponent({
      setup() {
        const rows = [
          { id: 1, name: 'Alice', v: 10 },
          { id: 2, name: 'Bram', v: 20 },
        ];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name' },
          { field: 'v', cellRenderer: ValueBadge as never },
          { colId: 'thrower', headerName: 'T', cellRenderer: ThrowingCell as never },
          { colId: 'fn', field: 'v', cellRenderer: throwingFn as never },
        ];
        return () =>
          h(
            StramienGrid,
            {
              rowData: rows,
              columnDefs: cols,
              getRowId: ({ data }: { data: Row }) => String(data.id),
            },
            {
              'cell-name': ({ data }: CellRendererParams<Row, string>) => {
                if (data.id === 1) throw new Error('slot boom');
                return h('span', { class: 'vue-slot-cell' }, data.name);
              },
            },
          );
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    expect([...el.querySelectorAll('.vue-slot-cell')].map((n) => n.textContent)).toEqual(['Bram']);
    expect([...el.querySelectorAll('.vue-comp-cell')].map((n) => n.textContent)).toEqual([
      '#10',
      '#20',
    ]);
    expect([...el.querySelectorAll('.fn-ok')].map((n) => n.textContent)).toEqual(['10']);
    expect(errSpy).toHaveBeenCalledWith(
      '[stramien] A cell renderer threw an error',
      expect.any(Error),
      expect.anything(),
    );
    errSpy.mockRestore();
  });

  it('renders plain functions as Vue functional components (with ctx), DOM nodes, or text', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const FnCell: FunctionalComponent<{ value?: unknown }> = (props, { attrs }) =>
      h('em', { class: 'fn-cell' }, `fn:${String(props.value)}:${String(attrs.value)}`);
    const domFn = (p: CellRendererParams<Row, number>) => {
      const s = document.createElement('s');
      s.className = 'dom-fn';
      s.textContent = `dom:${p.value}`;
      return s;
    };
    const textFn = (p: CellRendererParams<Row, number>) => `text:${p.value}`;

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name', cellRenderer: FnCell as never },
          { colId: 'dom', field: 'v', cellRenderer: domFn as never },
          { colId: 'text', field: 'v', cellRenderer: textFn as never },
        ];
        return () => h(StramienGrid, { rowData: rows, columnDefs: cols });
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    expect(el.querySelector('.fn-cell')?.textContent).toBe('fn:Alice:Alice');
    expect(el.querySelector('.dom-fn')?.textContent).toBe('dom:10');
    expect(el.querySelector('.st-body-viewport [data-st-col-id="text"]')?.textContent).toContain(
      'text:10',
    );
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('passes only declared props to component renderers, so params never fall through as DOM attributes', async () => {
    const InputCell = defineComponent({
      name: 'InputCell',
      props: { params: { type: Object, required: true } },
      setup(props) {
        return () =>
          h('input', {
            class: 'input-cell',
            'data-v': String((props.params as CellRendererParams<Row, string>).value),
          });
      },
    });
    const ArrayPropsCell = defineComponent({
      name: 'ArrayPropsCell',
      props: ['value', 'data'],
      setup(props) {
        return () => h('i', { class: 'array-cell' }, `${props.value}/${(props.data as Row).id}`);
      },
    });
    const NoPropsCell = defineComponent({
      name: 'NoPropsCell',
      setup() {
        return () => h('i', { class: 'noprops-cell' }, 'x');
      },
    });

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name', cellRenderer: InputCell as never },
          { field: 'v', cellRenderer: ValueBadge as never },
          { colId: 'arr', field: 'v', cellRenderer: ArrayPropsCell as never },
          { colId: 'none', field: 'v', cellRenderer: NoPropsCell as never },
        ];
        return () => h(StramienGrid, { rowData: rows, columnDefs: cols });
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    const input = el.querySelector('.input-cell') as HTMLInputElement;
    expect(input.dataset.v).toBe('Alice');
    expect(input.value).toBe('');
    const badge = el.querySelector('.vue-comp-cell') as HTMLElement;
    expect(badge.textContent).toBe('#10');
    expect(el.querySelector('.array-cell')?.textContent).toBe('10/1');
    for (const node of [
      input,
      badge,
      el.querySelector('.array-cell')!,
      el.querySelector('.noprops-cell')!,
    ]) {
      for (const attr of ['api', 'params', 'data', 'node', 'colDef', 'coldef', 'value']) {
        expect(node.hasAttribute(attr)).toBe(false);
      }
    }
  });

  it('passes raw rowData to the core, so applyTransaction works with deep refs and no getRowId', async () => {
    let api: GridApi<Row> | null = null;
    const seen: unknown[] = [];
    const source: Row[] = [
      { id: 1, name: 'Alice', v: 10 },
      { id: 2, name: 'Bram', v: 20 },
      { id: 3, name: 'Cees', v: 30 },
    ];
    const rows = ref<Row[]>(source);
    const pinned = ref<Row[]>([{ id: 99, name: 'Pin', v: 0 }]);

    const Host = defineComponent({
      setup() {
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name' },
          {
            field: 'v',
            valueFormatter: ({ data, value }: { data: Row; value: unknown }) => {
              seen.push(data);
              return String(value);
            },
          },
        ];
        return () =>
          h(
            StramienGrid,
            {
              rowData: rows.value,
              pinnedTopRowData: pinned.value,
              columnDefs: cols,
              onGridReady: (e: { api: GridApi<Row> }) => {
                api = e.api;
              },
            },
            {
              'cell-name': (p: CellRendererParams<Row, string>) => {
                seen.push(p.data);
                return h('span', p.value);
              },
            },
          );
      },
    });

    mountVue(Host);
    await flushPortals();

    // Removing by the raw source object (the reviewer's repro) and by the proxy both work
    api!.applyTransaction({ remove: [source[0]!] });
    expect(api!.getTotalRowCount()).toBe(2);
    // Renderers get raw row objects, for pinned rows too
    expect(seen.map((d) => (d as Row).name)).toEqual(expect.arrayContaining(['Alice', 'Pin']));
    expect(seen.some((d) => isProxy(d))).toBe(false);
    api!.applyTransaction({ remove: [rows.value[1]!] });
    expect(api!.getTotalRowCount()).toBe(1);

    // A new array holding reactive proxies is unwrapped element by element
    rows.value = [rows.value[2]!, { id: 4, name: 'Dirk', v: 40 }];
    await flushPortals();
    expect(api!.getTotalRowCount()).toBe(2);
    expect(api!.getDisplayedRows().some((n) => isProxy(n.data))).toBe(false);
    api!.applyTransaction({ remove: [source[2]!] });
    expect(api!.getTotalRowCount()).toBe(1);
  });

  it('puts class, style, id and data attributes on the host element without warnings', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [{ field: 'name' }];
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            class: 'my-grid',
            style: 'height: 321px',
            id: 'grid-1',
            'data-test': 'grid',
          });
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    const host = el.querySelector('#grid-1') as HTMLElement;
    expect(host).not.toBeNull();
    expect(host.classList.contains('my-grid')).toBe(true);
    expect(host.classList.contains('st-grid-vue-host')).toBe(true);
    expect(host.style.height).toBe('321px');
    expect(host.style.width).toBe('100%');
    expect(host.dataset.test).toBe('grid');
    expect(host.querySelector('.st-body-viewport')).not.toBeNull();
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it('does not re-render unchanged cells when portals change', async () => {
    let api: GridApi<Row> | null = null;
    let slotCalls = 0;
    const rows: Row[] = Array.from({ length: 500 }, (_, i) => ({ id: i, name: `User ${i}`, v: i }));
    const cols: ColumnDefItem<Row>[] = [{ field: 'name', width: 120 }];

    const Host = defineComponent({
      setup() {
        return () =>
          h(
            StramienGrid,
            {
              rowData: rows,
              columnDefs: cols,
              getRowId: ({ data }: { data: Row }) => String(data.id),
              rowHeight: 40,
              virtualization: { enabled: true, overscan: 4, threshold: 50 },
              onGridReady: (e: { api: GridApi<Row> }) => {
                api = e.api;
              },
            },
            {
              'cell-name': ({ value }: CellRendererParams<Row, string>) => {
                slotCalls += 1;
                return h('span', { class: 'count-cell' }, value);
              },
            },
          );
      },
    });

    const el = mountVue(Host);
    await flushPortals();
    const viewport = el.querySelector('.st-body-viewport') as HTMLDivElement;
    Object.defineProperty(viewport, 'clientHeight', { value: 400, configurable: true });
    api!.refreshCells();
    await flushPortals();
    const visible = el.querySelectorAll('.count-cell').length;
    expect(visible).toBeGreaterThan(10);

    slotCalls = 0;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    viewport.scrollTop = 40;
    viewport.dispatchEvent(new Event('scroll'));
    rafSpy.mockRestore();
    await flushPortals();

    // Only the newly mounted row renders its slot
    expect(slotCalls).toBeLessThanOrEqual(2);
    expect(el.querySelectorAll('.count-cell').length).toBeGreaterThan(10);
  });

  it('destroys the grid and its portals on unmount', async () => {
    let destroySpy: ReturnType<typeof vi.spyOn> | null = null;
    const show = ref(true);

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 10 }];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name' },
          { field: 'v', cellRenderer: ValueBadge as never },
        ];
        return () =>
          show.value
            ? h(
                StramienGrid,
                {
                  rowData: rows,
                  columnDefs: cols,
                  onGridReady: (e: { api: GridApi<Row> }) => {
                    destroySpy = vi.spyOn(e.api, 'destroy');
                  },
                },
                {
                  'cell-name': ({ value }: CellRendererParams<Row, string>) =>
                    h('span', { class: 'vue-slot-cell' }, value),
                },
              )
            : h('p', { class: 'gone' }, 'gone');
      },
    });

    const el = mountVue(Host);
    await flushPortals();
    expect(el.querySelector('.vue-slot-cell')).not.toBeNull();
    expect(el.querySelector('.vue-comp-cell')).not.toBeNull();

    show.value = false;
    await flushPortals();

    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.gone')).not.toBeNull();
    expect(el.querySelector('.vue-slot-cell')).toBeNull();
    expect(el.querySelector('.vue-comp-cell')).toBeNull();
    expect(el.querySelector('.st-vue-cell')).toBeNull();
  });

  it('does not leak stray params attributes onto async component renderers (#6)', async () => {
    let resolveParamsComp!: (comp: ReturnType<typeof defineComponent>) => void;
    const AsyncParamsCell = defineAsyncComponent(
      () =>
        new Promise<ReturnType<typeof defineComponent>>((resolve) => {
          resolveParamsComp = resolve;
        }),
    );

    let resolveValueInputComp!: (comp: ReturnType<typeof defineComponent>) => void;
    const AsyncValueInputCell = defineAsyncComponent(
      () =>
        new Promise<ReturnType<typeof defineComponent>>((resolve) => {
          resolveValueInputComp = resolve;
        }),
    );

    const ParamsOnlyCell = defineComponent({
      name: 'AsyncParamsOnlyCell',
      props: {
        params: { type: Object, required: true },
      },
      setup(props) {
        return () => h('span', { class: 'async-params-cell' }, String(props.params.value));
      },
    });

    const ValueInputCell = defineComponent({
      name: 'AsyncValueInputCell',
      props: {
        value: { type: Number, required: false },
      },
      setup(props) {
        return () => h('input', { class: 'async-input-cell', 'data-val': String(props.value) });
      },
    });

    const Host = defineComponent({
      setup() {
        const rows = [{ id: 1, name: 'Alice', v: 42 }];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name', cellRenderer: AsyncParamsCell as never },
          { field: 'v', cellRenderer: AsyncValueInputCell as never },
        ];
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
          });
      },
    });

    const el = mountVue(Host);
    await flushPortals();

    // Resolve both async components after initial mount
    resolveParamsComp(ParamsOnlyCell);
    resolveValueInputComp(ValueInputCell);
    await flushPortals();
    await flushPortals();

    const paramsSpan = el.querySelector('.async-params-cell') as HTMLSpanElement;
    expect(paramsSpan).not.toBeNull();
    expect(paramsSpan.textContent).toBe('Alice');
    expect(Array.from(paramsSpan.attributes).map((a) => a.name)).toEqual(['class']);

    const inputEl = el.querySelector('.async-input-cell') as HTMLInputElement;
    expect(inputEl).not.toBeNull();
    expect(inputEl.getAttribute('data-val')).toBe('42');
    expect(
      Array.from(inputEl.attributes)
        .map((a) => a.name)
        .sort(),
    ).toEqual(['class', 'data-val']);
    expect(inputEl.getAttribute('value')).toBeNull();
  });
});

const StepEditor = defineComponent({
  name: 'StepEditor',
  props: {
    value: { type: Number, required: true },
    setValue: { type: Function, required: true },
  },
  setup(props) {
    const n = ref(props.value);
    return () =>
      h(
        'button',
        {
          class: 'vue-step-editor',
          onClick: () => {
            n.value += 5;
            (props.setValue as (v: number) => void)(n.value);
          },
        },
        String(n.value),
      );
  },
});

describe('Vue custom cell editors', () => {
  it('mounts component editors from cellEditors and #editor-<name> slots', async () => {
    let api: GridApi<Row> | null = null;
    const changed: unknown[] = [];
    const Host = defineComponent({
      setup() {
        const cols: ColumnDefItem<Row>[] = [
          { field: 'name', editable: true, cellEditor: 'nameSlot' },
          { field: 'v', editable: true, cellEditor: () => 'step' },
        ];
        return () =>
          h(
            StramienGrid,
            {
              rowData: [{ id: 1, name: 'Anouk', v: 1 }],
              columnDefs: cols,
              cellEditors: { step: StepEditor },
              getRowId: ({ data }: { data: Row }) => String(data.id),
              onGridReady: (e: { api: GridApi<Row> }) => {
                api = e.api;
              },
              onCellValueChanged: (e: { newValue: unknown }) => changed.push(e.newValue),
            },
            {
              'editor-nameSlot': (p: CellEditorComponentParams<Row, string>) =>
                h('input', {
                  class: 'vue-slot-editor',
                  value: p.value,
                  onInput: (e: Event) => p.setValue((e.target as HTMLInputElement).value),
                }),
            },
          );
      },
    });
    const el = mountVue(Host);
    await flushPortals();

    api!.startEditingCell({ rowId: '1', colId: 'v' });
    await flushPortals();
    const btn = el.querySelector<HTMLButtonElement>('.vue-step-editor')!;
    expect(btn.textContent).toBe('1');
    btn.click();
    await flushPortals();
    api!.stopEditing();
    expect(changed).toEqual([6]);

    api!.startEditingCell({ rowId: '1', colId: 'name' });
    await flushPortals();
    const input = el.querySelector<HTMLInputElement>('.vue-slot-editor')!;
    expect(input.value).toBe('Anouk');
    input.value = 'Bram';
    input.dispatchEvent(new Event('input'));
    api!.stopEditing();
    expect(changed).toEqual([6, 'Bram']);
    await flushPortals();
    expect(el.querySelector('.vue-slot-editor')).toBeNull();
  });
});
