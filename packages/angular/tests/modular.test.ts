// StramienGridComponent of `@stramien/angular/modular` (the built package, see
// built-package.ts): the same component as `@stramien/angular`, created with createGridCore and
// only the modules it is given. Without a build this suite is skipped locally and fails in CI.
import '@angular/compiler';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type ApplicationRef,
  type ComponentRef,
  createComponent,
  provideZonelessChangeDetection,
  type Type,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { GridApi } from '@stramien/core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetOptionWarnings } from '../../core/src/core/validate-options.js';
import { modularPath, requireBuiltPackage } from './built-package.js';

const built = requireBuiltPackage();
const here = dirname(fileURLToPath(import.meta.url));

interface Row {
  id: number;
  name: string;
}

const rows: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `row ${i}` }));
const columnDefs = [{ field: 'id' }, { field: 'name' }];

let app: ApplicationRef;
let refs: Array<ComponentRef<unknown>> = [];

async function settle() {
  for (let i = 0; i < 3; i++) {
    app.tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

async function mount<T>(component: Type<T>, inputs: Record<string, unknown>) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ref = createComponent(component, { environmentInjector: app.injector, hostElement: host });
  for (const [name, value] of Object.entries(inputs)) ref.setInput(name, value);
  app.attachView(ref.hostView);
  refs.push(ref as ComponentRef<unknown>);
  await settle();
  return { ref, host };
}

beforeEach(() => resetOptionWarnings());

afterEach(() => {
  for (const ref of refs) {
    (ref.location.nativeElement as HTMLElement).remove();
    ref.destroy();
  }
  refs = [];
  vi.restoreAllMocks();
});

describe('the two grid components', () => {
  /** The template and styles in a component's decorator. */
  const metadata = (file: string) => {
    const source = readFileSync(resolve(here, file), 'utf8');
    return source.slice(source.indexOf('  template:'), source.indexOf('})\nexport class'));
  };

  it('have the same template and styles', () => {
    const full = metadata('../src/st-grid.component.ts');
    expect(full).toContain('styles:');
    expect(metadata('../modular/src/st-grid.component.ts')).toBe(full);
  });
});

describe('the modular entry', () => {
  it('never imports createGrid or the primary entry, so bundlers can leave the modules out', () => {
    const dir = resolve(here, '../modular/src');
    for (const file of readdirSync(dir)) {
      const source = readFileSync(resolve(dir, file), 'utf8');
      const imports = source.match(/^import[\s\S]*?from '[^']+';/gm) ?? [];
      expect(
        imports.filter((statement) => /\bcreateGrid\b(?!Core)/.test(statement)),
        file,
      ).toEqual([]);
      expect(
        imports.filter((statement) => statement.includes("from '@stramien/angular'")),
        file,
      ).toEqual([]);
    }
  });
});

describe.runIf(built)('StramienGridComponent of @stramien/angular/modular (built package)', () => {
  // biome-ignore lint/suspicious/noExplicitAny: classes of a module loaded at run time
  let mod: any;

  beforeAll(async () => {
    mod = await import(/* @vite-ignore */ modularPath);
    app = await createApplication({ providers: [provideZonelessChangeDetection()] });
  });

  it('renders rows without modules and warns about nothing it was not given', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host } = await mount(mod.StramienGridComponent, { rowData: rows, columnDefs });
    expect(host.querySelectorAll('.st-body-viewport .st-row').length).toBeGreaterThan(0);
    expect(host.querySelector('.st-pagination')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs the modules it is given', async () => {
    const { host } = await mount(mod.StramienGridComponent, {
      rowData: rows,
      columnDefs,
      pagination: true,
      paginationPageSize: 10,
      modules: [mod.paginationModule],
    });
    expect(host.querySelector('.st-pagination')).not.toBeNull();
  });

  it('warns once about an option whose module it was not given', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host } = await mount(mod.StramienGridComponent, {
      rowData: rows,
      columnDefs,
      pagination: true,
    });
    expect(host.querySelector('.st-pagination')).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('"pagination"');
  });

  it('keeps its grid for a new array with the same modules, and warns once for other modules', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ref, host } = await mount(mod.StramienGridComponent, {
      rowData: rows,
      columnDefs,
      pagination: true,
      paginationPageSize: 10,
      modules: [mod.paginationModule],
    });
    const instance = ref.instance as { getApi(): GridApi<Row> | null };
    const api = instance.getApi();
    ref.setInput('modules', [mod.paginationModule]);
    await settle();
    expect(warn).not.toHaveBeenCalled();
    ref.setInput('modules', [mod.paginationModule, mod.cellEditingModule]);
    await settle();
    ref.setInput('modules', []);
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('`modules` changed');
    expect(instance.getApi()).toBe(api);
    expect(host.querySelector('.st-pagination')).not.toBeNull();
  });

  it('exports the directives and the core modular entry', () => {
    expect(mod.StCellDirective).toBeTypeOf('function');
    expect(mod.createGridCore).toBeTypeOf('function');
    expect(mod.createGrid).toBeUndefined();
  });
});
