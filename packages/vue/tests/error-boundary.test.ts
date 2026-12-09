import type { ColumnDefItem, GridApi } from '@stramien/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type App, createApp, defineComponent, h, nextTick } from 'vue';
import { StramienGrid } from '../src/index.js';

interface Row {
  id: number;
  v: number | null;
}

let active: Array<{ app: App; el: HTMLDivElement }> = [];

afterEach(() => {
  for (const { app, el } of active) {
    app.unmount();
    el.remove();
  }
  active = [];
  vi.restoreAllMocks();
});

async function flushPortals(): Promise<void> {
  await Promise.resolve();
  await nextTick();
  await Promise.resolve();
  await nextTick();
}

/** Throws while the value is missing, like `value.toFixed()` during a live feed gap. */
const Fixed = defineComponent({
  name: 'FixedCell',
  props: { value: { type: Number, default: null } },
  setup(props) {
    return () => h('b', { class: 'fixed-cell' }, (props.value as number).toFixed(1));
  },
});

describe('Vue cell error boundary', () => {
  it('renders the cell again once its params change after a throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let api: GridApi<Row> | undefined;
    const Host = defineComponent({
      setup() {
        const rows: Row[] = [
          { id: 1, v: null },
          { id: 2, v: 2 },
        ];
        const cols: ColumnDefItem<Row>[] = [
          { field: 'id' },
          { field: 'v', cellRenderer: Fixed as never },
        ];
        return () =>
          h(StramienGrid, {
            rowData: rows,
            columnDefs: cols,
            getRowId: ({ data }: { data: Row }) => String(data.id),
            onGridReady: (e: { api: GridApi<Row> }) => {
              api = e.api;
            },
          });
      },
    });
    const el = document.createElement('div');
    document.body.appendChild(el);
    const app = createApp(Host);
    app.mount(el);
    active.push({ app, el });
    await flushPortals();

    const texts = () => [...el.querySelectorAll('.fixed-cell')].map((n) => n.textContent);
    expect(texts()).toEqual(['2.0']);

    api?.applyTransaction({ update: [{ id: 1, v: 3 }] });
    await flushPortals();

    expect(texts()).toEqual(['3.0', '2.0']);
  });
});
