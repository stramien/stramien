import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type App, createApp, defineComponent, h, nextTick, ref, shallowRef } from 'vue';
import { resetOptionWarnings } from '../../core/src/core/validate-options.js';
import { StramienGrid as FullGrid, type StramienGridProps as FullProps } from '../src/index.js';
import {
  type ColDef,
  cellEditingModule,
  type GridModule,
  paginationModule,
  StramienGrid,
  type StramienGridProps,
} from '../src/modular.js';

// `@stramien/vue/modular`: the same component as `@stramien/vue`, created with createGridCore
// and only the modules it is given.

interface Row {
  id: number;
  name: string;
}

const rows: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `row ${i}` }));
const columnDefs: ColDef<Row>[] = [{ field: 'id' }, { field: 'name' }];

let apps: Array<{ app: App; el: HTMLDivElement }> = [];

function mountVue(setup: () => () => unknown): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const app = createApp(defineComponent({ setup }));
  app.mount(el);
  apps.push({ app, el });
  return el;
}

beforeEach(() => resetOptionWarnings());

afterEach(() => {
  for (const { app, el } of apps) {
    app.unmount();
    el.remove();
  }
  apps = [];
  vi.restoreAllMocks();
});

describe('@stramien/vue/modular', () => {
  it('renders rows without modules and warns about nothing it was not given', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = mountVue(() => () => h(StramienGrid, { rowData: rows, columnDefs }));
    expect(el.querySelectorAll('.st-body-viewport .st-row').length).toBeGreaterThan(0);
    expect(el.querySelector('.st-pagination')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs the modules it is given', () => {
    const el = mountVue(
      () => () =>
        h(StramienGrid, {
          rowData: rows,
          columnDefs,
          pagination: true,
          paginationPageSize: 10,
          modules: [paginationModule],
        }),
    );
    expect(el.querySelector('.st-pagination')).not.toBeNull();
  });

  it('warns once about an option whose module it was not given', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = mountVue(
      () => () => h(StramienGrid, { rowData: rows, columnDefs, pagination: true }),
    );
    expect(el.querySelector('.st-pagination')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('"pagination"');
  });

  it('keeps its grid when a re-render passes a new array with the same modules', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ready = vi.fn();
    const n = ref(0);
    const el = mountVue(
      () => () =>
        h(StramienGrid, {
          rowData: rows,
          columnDefs,
          ariaLabel: `grid ${n.value}`,
          onGridReady: ready,
          // A new array on every render, as an inline template binding is
          modules: [paginationModule, cellEditingModule],
        }),
    );
    const gridEl = el.querySelector('.st-grid');
    n.value++;
    await nextTick();
    n.value++;
    await nextTick();
    // The re-renders reached the grid
    expect(el.querySelector('[aria-label="grid 2"]')).not.toBeNull();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.st-grid')).toBe(gridEl);
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns once and keeps its modules when `modules` changes after creation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const modules = shallowRef<GridModule<Row>[]>([]);
    const el = mountVue(
      () => () =>
        h(StramienGrid, {
          rowData: rows,
          columnDefs,
          pagination: true,
          paginationPageSize: 10,
          modules: modules.value,
        }),
    );
    warn.mockClear();
    modules.value = [paginationModule];
    await nextTick();
    modules.value = [paginationModule, cellEditingModule];
    await nextTick();
    expect(el.querySelector('.st-pagination')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('`modules` changed');
  });

  it('accepts the props and column types of @stramien/vue', () => {
    // Compile-time: both entries re-export the same core declarations
    const props: StramienGridProps<Row> = { rowData: rows, columnDefs };
    const fullProps: FullProps<Row> = props;
    expect(fullProps.columnDefs).toBe(columnDefs);
    expect(FullGrid).not.toBe(StramienGrid);
  });
});

describe('the modular entry', () => {
  it('never imports createGrid, so bundlers can leave the modules out', () => {
    const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
    for (const file of ['modular.ts', 'grid-component.ts', 'grid-props.ts', 'core-exports.ts']) {
      const source = readFileSync(resolve(dir, file), 'utf8');
      const imports = source.match(/^import[\s\S]*?from '[^']+';/gm) ?? [];
      expect(
        imports.filter((statement) => /\bcreateGrid\b(?!Core)/.test(statement)),
        file,
      ).toEqual([]);
    }
  });
});
