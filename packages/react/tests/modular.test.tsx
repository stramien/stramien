import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOptionWarnings } from '../../core/src/core/validate-options.js';
import { type ColDef, colDef, type StramienGrid as FullGrid } from '../src/index.js';
import {
  cellEditingModule,
  type GridModule,
  paginationModule,
  StramienGrid,
  type StramienGridProps,
} from '../src/modular.js';

// `@stramien/react/modular`: the same component as `@stramien/react`, created with
// createGridCore and only the modules it is given.

interface Row {
  id: number;
  name: string;
}

const rows: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `row ${i}` }));
const columnDefs: ColDef<Row>[] = [{ field: 'id' }, colDef<Row>()('name', {})];

const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  g.IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mount(ui: ReactNode): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(ui));
  return container;
}

/** Lets tests reach into the module-level test components. */
const probe = {
  bump: () => {},
  ready: vi.fn(),
  setModules: (_modules: GridModule<Row>[]) => {},
};

/** Passes a new `modules` array, with the same modules, on every render. */
function InlineModulesApp() {
  const [n, setN] = useState(0);
  probe.bump = () => setN((v) => v + 1);
  return (
    <StramienGrid
      rowData={rows}
      columnDefs={columnDefs}
      ariaLabel={`grid ${n}`}
      onGridReady={probe.ready}
      modules={[paginationModule, cellEditingModule]}
    />
  );
}

function ChangingModulesApp() {
  const [modules, setModules] = useState<GridModule<Row>[]>([]);
  probe.setModules = setModules;
  return (
    <StramienGrid
      rowData={rows}
      columnDefs={columnDefs}
      pagination
      paginationPageSize={10}
      modules={modules}
    />
  );
}

beforeEach(() => {
  resetOptionWarnings();
  probe.ready = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.restoreAllMocks();
});

describe('@stramien/react/modular', () => {
  it('renders rows without modules and warns about nothing it was not given', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = mount(<StramienGrid rowData={rows} columnDefs={columnDefs} />);
    expect(el.querySelectorAll('.st-body-viewport .st-row').length).toBeGreaterThan(0);
    expect(el.querySelector('.st-pagination')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs the modules it is given', () => {
    const el = mount(
      <StramienGrid
        rowData={rows}
        columnDefs={columnDefs}
        pagination
        paginationPageSize={10}
        modules={[paginationModule]}
      />,
    );
    expect(el.querySelector('.st-pagination')).not.toBeNull();
  });

  it('warns once about an option whose module it was not given', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = mount(<StramienGrid rowData={rows} columnDefs={columnDefs} pagination />);
    expect(el.querySelector('.st-pagination')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('"pagination"');
  });

  it('keeps its grid when a re-render passes a new array with the same modules', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = mount(<InlineModulesApp />);
    const gridEl = el.querySelector('.st-grid');
    act(() => probe.bump());
    act(() => probe.bump());
    expect(probe.ready).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.st-grid')).toBe(gridEl);
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns once and keeps its modules when `modules` changes after creation', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = mount(<ChangingModulesApp />);
    warn.mockClear();
    act(() => probe.setModules([paginationModule]));
    act(() => probe.setModules([paginationModule, cellEditingModule]));
    expect(el.querySelector('.st-pagination')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('`modules` changed');
  });

  it('accepts the props and column types of @stramien/react', () => {
    // Compile-time: both entries re-export the same core declarations
    const props: StramienGridProps<Row> = { rowData: rows, columnDefs };
    const fullProps: Parameters<typeof FullGrid<Row>>[0] = props;
    expect(fullProps.columnDefs).toBe(columnDefs);
  });
});

describe('the modular entry', () => {
  it('never imports createGrid, so bundlers can leave the modules out', () => {
    const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
    for (const file of ['modular.tsx', 'grid-component.tsx', 'core-exports.ts']) {
      const source = readFileSync(resolve(dir, file), 'utf8');
      const imports = source.match(/^import[\s\S]*?from '[^']+';/gm) ?? [];
      expect(
        imports.filter((statement) => /\bcreateGrid\b(?!Core)/.test(statement)),
        file,
      ).toEqual([]);
    }
  });
});
