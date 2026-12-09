import { afterEach, describe, expect, it } from 'vitest';
import { type App, createApp, defineComponent, h, nextTick, ref } from 'vue';
import { StramienGrid } from '../src/index.js';

interface Row {
  id: number;
  region: string;
  name: string;
}

const rows: Row[] = [
  { id: 1, region: 'EMEA', name: 'Ann' },
  { id: 2, region: 'APAC', name: 'Bob' },
];
const cols = [
  { field: 'region', headerName: 'Region', rowGroup: true },
  { field: 'name', headerName: 'Name' },
];

let apps: Array<{ app: App; el: HTMLDivElement }> = [];

afterEach(() => {
  for (const { app, el } of apps) {
    app.unmount();
    el.remove();
  }
  apps = [];
});

function mount(render: () => ReturnType<typeof h>): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const app = createApp(defineComponent({ setup: () => render }));
  app.mount(el);
  apps.push({ app, el });
  return el;
}

const headerIds = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.st-header-cell[data-st-col-id]')].map(
    (c) => c.dataset.stColId,
  );

describe('StramienGrid autoGroupColumn prop', () => {
  it('keeps the automatic group column on when the prop is absent', () => {
    const el = mount(() => h(StramienGrid, { rowData: rows, columnDefs: cols }));
    expect(headerIds(el)).toEqual(['__st_auto_group__', 'name']);
  });

  it('turns it off and on again through the prop', async () => {
    const on = ref<boolean>(false);
    const el = mount(() =>
      h(StramienGrid, { rowData: rows, columnDefs: cols, autoGroupColumn: on.value }),
    );
    expect(headerIds(el)).toEqual(['name']);
    on.value = true;
    await nextTick();
    expect(headerIds(el)).toEqual(['__st_auto_group__', 'name']);
  });
});
