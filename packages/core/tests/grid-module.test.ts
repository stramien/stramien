import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridOptions } from '../src/api/types.js';
import {
  type CoreModuleHost,
  type GridModule,
  ModuleRegistry,
  type RendererModuleHost,
  resolveModuleOrder,
} from '../src/core/grid-module.js';
import type { ServerSidePort } from '../src/core/server-side-port.js';
import { createGrid } from '../src/index.js';
import { ALL_MODULES, GridCore, StramienGridCore } from '../src/internal.js';
import {
  buildKeyHandlers,
  KEY_HANDLER_ORDER,
  type KeyHandler,
  type KeyHandlerSources,
  orderKeyHandlers,
} from '../src/renderer/keyboard-controller.js';
import type { CellEditorSlot, RowDetailHook } from '../src/renderer/render-types.js';

// T02 (C77): the internal module system. GridCore runs the modules it is given, createGrid
// (StramienGridCore) runs ALL_MODULES, and the keydown chain is the first hook list the
// registry feeds, with the core's own key handlers as its defaults.

type Row = { id: number; name: string };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function host(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

function options(): GridOptions<Row> {
  return {
    rowData: [
      { id: 1, name: 'Ada' },
      { id: 2, name: 'Grace' },
    ],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'id' }, { field: 'name' }],
  };
}

const ids = (modules: readonly GridModule<Row>[]) => modules.map((m) => m.id);

/** A module that records its setup and destroy calls in `log`. */
function recordingModule(
  id: string,
  log: string[],
  extra: Partial<GridModule<Row>> = {},
): GridModule<Row> {
  return {
    id,
    core: () => {
      log.push(`${id}:core`);
      return { destroy: () => log.push(`${id}:core-destroy`) };
    },
    renderer: () => {
      log.push(`${id}:renderer`);
      return { destroy: () => log.push(`${id}:renderer-destroy`) };
    },
    ...extra,
  };
}

const coreHost = {} as CoreModuleHost<Row>;
const rendererHost = {} as RendererModuleHost<Row>;

describe('module order', () => {
  it('keeps the given order when no module requires another', () => {
    const order = resolveModuleOrder<Row>([{ id: 'b' }, { id: 'a' }, { id: 'c' }]);
    expect(ids(order)).toEqual(['b', 'a', 'c']);
  });

  it('puts a required module before the module that requires it', () => {
    const order = resolveModuleOrder<Row>([
      { id: 'fill', requires: ['range'] },
      { id: 'other' },
      { id: 'range' },
    ]);
    expect(ids(order)).toEqual(['range', 'fill', 'other']);
  });

  it('leaves out a module whose requirement is missing, and the modules that need it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const order = resolveModuleOrder<Row>([
      { id: 'fill', requires: ['range'] },
      { id: 'more', requires: ['fill'] },
      { id: 'other' },
    ]);
    expect(ids(order)).toEqual(['other']);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"fill" requires module "range"'));
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"more" requires module "fill"'));
  });

  it('sets up a module listed twice once', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first: GridModule<Row> = { id: 'a' };
    const order = resolveModuleOrder<Row>([first, { id: 'b' }, { id: 'a' }]);
    expect(order).toEqual([first, { id: 'b' }]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"a" is listed twice'));
  });

  it('leaves out modules that require each other', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const order = resolveModuleOrder<Row>([
      { id: 'a', requires: ['b'] },
      { id: 'b', requires: ['a'] },
      { id: 'c' },
    ]);
    expect(ids(order)).toEqual(['c']);
  });
});

describe('module registry', () => {
  it('sets modules up in order and destroys them in reverse', () => {
    const log: string[] = [];
    const registry = new ModuleRegistry<Row>([
      recordingModule('a', log),
      recordingModule('b', log),
      recordingModule('c', log),
    ]);
    registry.setupCore(coreHost);
    registry.setupRenderer(rendererHost);
    registry.destroyRenderer();
    registry.destroyCore();
    expect(log).toEqual([
      'a:core',
      'b:core',
      'c:core',
      'a:renderer',
      'b:renderer',
      'c:renderer',
      'c:renderer-destroy',
      'b:renderer-destroy',
      'a:renderer-destroy',
      'c:core-destroy',
      'b:core-destroy',
      'a:core-destroy',
    ]);
  });

  it('logs a module whose setup throws and leaves it out, other modules carry on', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log: string[] = [];
    const registry = new ModuleRegistry<Row>([
      recordingModule('a', log),
      recordingModule('broken', log, {
        core: () => {
          throw new Error('boom');
        },
      }),
      recordingModule('c', log),
    ]);
    registry.setupCore(coreHost);
    registry.setupRenderer(rendererHost);
    registry.destroyRenderer();
    registry.destroyCore();
    expect(error).toHaveBeenCalledWith(
      '[stramien] module "broken" failed in core setup and was left out.',
      expect.any(Error),
    );
    // Its renderer half is not set up either
    expect(log).not.toContain('broken:renderer');
    expect(registry.has('broken')).toBe(false);
    expect(registry.has('a')).toBe(true);
    expect(log).toEqual([
      'a:core',
      'c:core',
      'a:renderer',
      'c:renderer',
      'c:renderer-destroy',
      'a:renderer-destroy',
      'c:core-destroy',
      'a:core-destroy',
    ]);
  });

  it('leaves out a module whose required module failed in core setup', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log: string[] = [];
    const registry = new ModuleRegistry<Row>([
      recordingModule('broken', log, {
        core: () => {
          throw new Error('boom');
        },
      }),
      recordingModule('dependent', log, { requires: ['broken'] }),
      recordingModule('other', log),
    ]);
    registry.setupCore(coreHost);
    registry.setupRenderer(rendererHost);
    expect(log).toEqual(['other:core', 'other:renderer']);
    expect(registry.has('dependent')).toBe(false);
    expect(error).toHaveBeenCalledWith(
      '[stramien] module "dependent" requires module "broken", which failed in core setup; "dependent" was left out.',
    );
  });

  it('keeps the core half of a module whose renderer setup throws, and skips the renderer halves of its dependents', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log: string[] = [];
    const registry = new ModuleRegistry<Row>([
      recordingModule('broken', log, {
        renderer: () => {
          throw new Error('boom');
        },
      }),
      recordingModule('dependent', log, { requires: ['broken'] }),
    ]);
    registry.setupCore(coreHost);
    registry.setupRenderer(rendererHost);
    // The core halves are already wired into the grid (api, ports), so they stay set up
    expect(registry.has('broken')).toBe(true);
    expect(registry.has('dependent')).toBe(true);
    expect(error).toHaveBeenCalledWith(
      '[stramien] module "dependent" requires module "broken", which failed in renderer setup; the renderer half of "dependent" was left out.',
    );
    registry.destroyRenderer();
    registry.destroyCore();
    expect(log).toEqual([
      'broken:core',
      'dependent:core',
      'dependent:core-destroy',
      'broken:core-destroy',
    ]);
  });

  it('logs a destroy that throws and destroys the other modules', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log: string[] = [];
    const registry = new ModuleRegistry<Row>([
      recordingModule('a', log),
      {
        id: 'broken',
        core: () => ({
          destroy: () => {
            throw new Error('boom');
          },
        }),
      },
      recordingModule('c', log),
    ]);
    registry.setupCore(coreHost);
    registry.destroyCore();
    expect(log).toEqual(['a:core', 'c:core', 'c:core-destroy', 'a:core-destroy']);
    expect(error).toHaveBeenCalledWith(
      '[stramien] module "broken" failed in destroy.',
      expect.any(Error),
    );
    // Destroyed once only
    registry.destroyCore();
    expect(log).toHaveLength(4);
  });
});

/** Feature handlers that take no key (only the ids and the order matter here). */
const idleSources: KeyHandlerSources<Row> = {
  openContextMenuFromKey: () => false,
  handleHeaderCellKeys: () => false,
  handleGalleryKeys: () => false,
  handleRowDragKeys: () => false,
  rowNode: () => undefined,
  onOpenRowInNewTab: () => {},
  handleCheckboxCellKeys: () => false,
  handleDetailToggleKeys: () => false,
};

const handler = (id: string): KeyHandler => ({ id, handle: () => false });

describe('key handler hook order', () => {
  it('the core defaults are in the fixed order', () => {
    expect(buildKeyHandlers(idleSources).map((h) => h.id)).toEqual([...KEY_HANDLER_ORDER]);
  });

  it('keeps today’s order when modules give some of the handlers', () => {
    // As later steps will do: the context menu (first) and the detail toggle (last) come
    // from modules, the gallery and row drag from two others, the rest stay core defaults
    const moved = new Set(['context-menu', 'gallery', 'row-drag', 'detail-toggle']);
    const defaults = buildKeyHandlers(idleSources).filter((h) => !moved.has(h.id));
    const log: string[] = [];
    const registry = new ModuleRegistry<Row>([
      { id: 'masterDetail', renderer: () => ({ keyHandlers: [handler('detail-toggle')] }) },
      { id: 'rowDrag', renderer: () => ({ keyHandlers: [handler('row-drag')] }) },
      recordingModule('plain', log),
      {
        id: 'contextMenu',
        renderer: () => ({ keyHandlers: [handler('context-menu')] }),
      },
      { id: 'cardLayout', renderer: () => ({ keyHandlers: [handler('gallery')] }) },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.keyHandlers(defaults).map((h) => h.id)).toEqual([
      'context-menu',
      'header-cell',
      'gallery',
      'row-drag',
      'row-link',
      'action-cell',
      'checkbox-cell',
      'detail-toggle',
    ]);
  });

  it('puts handlers it does not know after the known ones, in the order given', () => {
    const ordered = orderKeyHandlers([
      handler('x'),
      handler('detail-toggle'),
      handler('y'),
      handler('context-menu'),
    ]);
    expect(ordered.map((h) => h.id)).toEqual(['context-menu', 'detail-toggle', 'x', 'y']);
  });
});

describe('GridCore and StramienGridCore', () => {
  it('createGrid and new StramienGridCore(el, options) run ALL_MODULES', () => {
    const grid = new StramienGridCore<Row>(host(), options());
    expect(grid).toBeInstanceOf(GridCore);
    expect(grid.modules.modules).toEqual(resolveModuleOrder([...ALL_MODULES]));
    grid.api.destroy();
    const api = createGrid<Row>(host(), options());
    expect(api.getTotalRowCount()).toBe(2);
    api.destroy();
  });

  it('a module’s key handler takes a key before the grid’s navigation', () => {
    const taken: string[] = [];
    const keys: GridModule<Row> = {
      id: 'test-keys',
      renderer: (rendererHost) => ({
        keyHandlers: [
          {
            id: 'test-keys',
            handle: (event) => {
              if (event.key !== 'ArrowDown' || !(event.target instanceof Element)) return false;
              if (!rendererHost.ownsCell(event.target)) return false;
              taken.push(event.key);
              event.preventDefault();
              return true;
            },
          },
        ],
      }),
    };
    const el = host();
    const grid = new GridCore<Row>(el, options(), [keys]);
    const cell = (id: number) =>
      el.querySelector<HTMLElement>(
        `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="name"]`,
      )!;
    cell(1).focus();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    });
    cell(1).dispatchEvent(event);
    expect(taken).toEqual(['ArrowDown']);
    expect(event.defaultPrevented).toBe(true);
    // The navigation never saw the key: focus stays on the first row
    expect(document.activeElement).toBe(cell(1));
    grid.api.destroy();
  });

  it('the same key moves focus without the module', () => {
    const el = host();
    const grid = new GridCore<Row>(el, options(), []);
    const cell = (id: number) =>
      el.querySelector<HTMLElement>(
        `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="name"]`,
      )!;
    cell(1).focus();
    cell(1).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    );
    expect(document.activeElement).toBe(cell(2));
    grid.api.destroy();
  });

  it('api.destroy destroys the renderer halves, then the core halves, in reverse', () => {
    const log: string[] = [];
    const grid = new GridCore<Row>(host(), options(), [
      recordingModule('a', log),
      recordingModule('b', log),
    ]);
    expect(log).toEqual(['a:core', 'b:core', 'a:renderer', 'b:renderer']);
    log.length = 0;
    grid.api.destroy();
    expect(log).toEqual([
      'b:renderer-destroy',
      'a:renderer-destroy',
      'b:core-destroy',
      'a:core-destroy',
    ]);
    grid.api.destroy();
    expect(log).toHaveLength(4);
  });

  it('a module that throws in setup is logged and the grid still renders', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const el = host();
    const grid = new GridCore<Row>(el, options(), [
      {
        id: 'broken',
        renderer: () => {
          throw new Error('boom');
        },
      },
    ]);
    expect(error).toHaveBeenCalledWith(
      '[stramien] module "broken" failed in renderer setup; its renderer half was left out.',
      expect.any(Error),
    );
    expect(el.querySelectorAll('.st-body-viewport .st-row')).toHaveLength(2);
    grid.api.destroy();
  });
});

describe('optional core key handler sources', () => {
  it('leaves out the gallery and row drag steps when no source handles their keys', () => {
    const { handleGalleryKeys: _gallery, handleRowDragKeys: _rowDrag, ...core } = idleSources;
    expect(buildKeyHandlers(core).map((h) => h.id)).toEqual(
      KEY_HANDLER_ORDER.filter((id) => id !== 'gallery' && id !== 'row-drag'),
    );
  });
});

describe('row decorator hook', () => {
  it('collects the row decorators in setup order', () => {
    const decorator = (name: string) => ({
      name,
      decorateCell: () => {},
      syncReusedRows: () => null,
    });
    const first = decorator('first');
    const second = decorator('second');
    const registry = new ModuleRegistry<Row>([
      { id: 'a', renderer: () => ({ rowDecorator: first }) },
      { id: 'plain' },
      { id: 'b', renderer: () => ({ rowDecorator: second }) },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.rowDecorators()).toEqual([first, second]);
  });
});

describe('row detail hook', () => {
  it('leaves out the detail toggle step when no source handles its keys', () => {
    const { handleDetailToggleKeys: _detail, ...core } = idleSources;
    expect(buildKeyHandlers(core).map((h) => h.id)).toEqual(
      KEY_HANDLER_ORDER.filter((id) => id !== 'detail-toggle'),
    );
  });

  it("is the first module's, or null without one", () => {
    const hook = (name: string) => ({ name }) as unknown as RowDetailHook<Row>;
    const first = hook('first');
    const registry = new ModuleRegistry<Row>([
      { id: 'plain' },
      { id: 'a', renderer: () => ({ rowDetail: first }) },
      { id: 'b', renderer: () => ({ rowDetail: hook('second') }) },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.rowDetail()).toBe(first);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupRenderer(rendererHost);
    expect(none.rowDetail()).toBeNull();
  });
});

describe('find hooks', () => {
  it('collects the afterRecompute stages in setup order; find is the first module’s', () => {
    const stage = (name: string) => ({ name, run() {}, markDirty() {}, settleDirty() {} });
    const findPort = (name: string) =>
      ({ name, setQuery() {}, invalidateCache() {}, countedRows: null }) as const;
    const first = stage('first');
    const second = stage('second');
    const firstFind = findPort('first');
    const registry = new ModuleRegistry<Row>([
      { id: 'a', core: () => ({ pipeline: { afterRecompute: first }, find: firstFind }) },
      { id: 'plain' },
      {
        id: 'b',
        core: () => ({ pipeline: { afterRecompute: second }, find: findPort('second') }),
      },
    ]);
    registry.setupCore(coreHost);
    expect(registry.afterRecomputeStages()).toEqual([first, second]);
    expect(registry.find()).toBe(firstFind);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupCore(coreHost);
    expect(none.afterRecomputeStages()).toEqual([]);
    expect(none.find()).toBeNull();
  });

  it('collects the render hooks in setup order; the find box is the first module’s', () => {
    const log: string[] = [];
    const box = (name: string) => ({
      name,
      config: () => null,
      createBox: () => document.createElement('div'),
      sync() {},
    });
    const firstBox = box('first');
    const registry = new ModuleRegistry<Row>([
      {
        id: 'a',
        renderer: () => ({
          findBox: firstBox,
          beforeRender: () => log.push('a:before'),
          afterRender: () => log.push('a:after'),
          decorateCell: (_cell, rowId, colId) => log.push(`a:cell ${rowId}/${colId}`),
        }),
      },
      { id: 'plain' },
      {
        id: 'b',
        renderer: () => ({
          findBox: box('second'),
          beforeRender: () => log.push('b:before'),
          afterRender: () => log.push('b:after'),
          decorateCell: (_cell, rowId, colId) => log.push(`b:cell ${rowId}/${colId}`),
        }),
      },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.findBox()).toBe(firstBox);
    for (const hook of registry.beforeRenders()) hook();
    for (const hook of registry.afterRenders()) hook();
    for (const decorate of registry.cellDecorators())
      decorate(document.createElement('div'), '7', 'name');
    expect(log).toEqual([
      'a:before',
      'b:before',
      'a:after',
      'b:after',
      'a:cell 7/name',
      'b:cell 7/name',
    ]);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupRenderer(rendererHost);
    expect(none.findBox()).toBeNull();
    expect(none.beforeRenders()).toEqual([]);
    expect(none.afterRenders()).toEqual([]);
  });

  it('the grid runs an afterRecompute stage after each recompute, with a transaction’s rows', () => {
    const log: string[] = [];
    const recording: GridModule<Row> = {
      id: 'recording',
      core: () => ({
        pipeline: {
          afterRecompute: {
            run: (mode) => log.push(`run ${mode}`),
            markDirty: (ids) => log.push(`dirty ${[...ids].join(',')}`),
            settleDirty: () => log.push('settle'),
          },
        },
      }),
    };
    const grid = new GridCore<Row>(host(), options(), [recording]);
    expect(log).toEqual(['run full']);
    log.length = 0;
    grid.api.setSortModel([{ colId: 'name', sort: 'desc' }]);
    expect(log).toEqual(['run full']);
    log.length = 0;
    grid.api.applyTransaction({ update: [{ id: 2, name: 'Grace Hopper' }] });
    expect(log).toEqual(['dirty 2', 'run data', 'settle']);
    grid.api.destroy();
  });
});

describe('server-side hook', () => {
  it("is the first module's, or null without one", () => {
    const port = (name: string) => ({ name, datasource: null }) as unknown as ServerSidePort;
    const first = port('first');
    const registry = new ModuleRegistry<Row>([
      { id: 'plain' },
      { id: 'a', core: () => ({ serverSide: first }) },
      { id: 'b', core: () => ({ serverSide: port('second') }) },
    ]);
    registry.setupCore(coreHost);
    expect(registry.serverSide()).toBe(first);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupCore(coreHost);
    expect(none.serverSide()).toBeNull();
  });

  it("the grid's serverSide is the module's port, or null without the module", () => {
    const withModule = new StramienGridCore<Row>(host(), options());
    expect(withModule.serverSide).not.toBeNull();
    const without = new GridCore<Row>(host(), options(), []);
    expect(without.serverSide).toBeNull();
    withModule.api.destroy();
    without.api.destroy();
  });
});

describe('pager hook', () => {
  const pager = (name: string, log: string[] = []) => {
    const el = document.createElement('div');
    el.dataset.name = name;
    return { el, render: () => log.push(`${name}:render`), reset: () => log.push(`${name}:reset`) };
  };

  it("is the first module's, or null without one", () => {
    const first = pager('first');
    const registry = new ModuleRegistry<Row>([
      { id: 'plain' },
      { id: 'a', renderer: () => ({ pager: first }) },
      { id: 'b', renderer: () => ({ pager: pager('second') }) },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.pager()).toBe(first);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupRenderer(rendererHost);
    expect(none.pager()).toBeNull();
  });

  it('the grid places it after the footer strips, renders it after them and on its own', () => {
    const log: string[] = [];
    const footer = pager('pager', log);
    const strip = document.createElement('div');
    const el = host();
    // The pager's module comes first, the strip's second: the pager still goes last
    const grid = new GridCore<Row>(el, options(), [
      { id: 'pager', renderer: () => ({ pager: footer }) },
      {
        id: 'strip',
        renderer: () => ({ footerSlot: { el: strip, render: () => log.push('strip:render') } }),
      },
    ]);
    expect(strip.previousElementSibling?.classList.contains('st-main')).toBe(true);
    expect(strip.nextElementSibling).toBe(footer.el);
    expect(footer.el.parentElement?.classList.contains('st-grid')).toBe(true);
    expect(log.slice(-2)).toEqual(['strip:render', 'pager:render']);
    log.length = 0;
    grid.api.updateOptions({ localeText: { pageSize: 'Rows' } });
    expect(log).toContain('pager:reset');
    log.length = 0;
    grid.api.applyTransaction({ update: [{ id: 2, name: 'Grace Hopper' }] });
    expect(log).toContain('pager:render');
    expect(log).not.toContain('strip:render');
    grid.api.destroy();
  });
});

describe('filter UI hooks', () => {
  const headerRow = (name: string, log: string[] = []) => {
    const el = document.createElement('div');
    el.dataset.name = name;
    const centerEl = document.createElement('div');
    el.appendChild(centerEl);
    return {
      el,
      centerEl,
      rowCount: 1,
      render: () => log.push(`${name}:render`),
      syncColumnWidths: (_zones: unknown, centerWidth: number) =>
        log.push(`${name}:widths:${centerWidth}`),
      controlFor: () => undefined,
    };
  };
  const mainArea = (name: string, log: string[] = []) => ({
    sync: () => log.push(`${name}:sync`),
    relabel: () => log.push(`${name}:relabel`),
  });

  it("each is the first module's, or null without one", () => {
    const filterButton = { createButton: () => document.createElement('button'), open: () => {} };
    const row = headerRow('first');
    const area = mainArea('first');
    const toggle = {
      isEnabled: () => true,
      createButton: () => document.createElement('button'),
      sync: () => {},
    };
    const registry = new ModuleRegistry<Row>([
      { id: 'plain' },
      {
        id: 'a',
        renderer: () => ({
          filterButton,
          headerRow: row,
          mainArea: area,
          filterPanelToggle: toggle,
        }),
      },
      {
        id: 'b',
        renderer: () => ({
          filterButton: { createButton: () => document.createElement('button'), open: () => {} },
          headerRow: headerRow('second'),
          mainArea: mainArea('second'),
        }),
      },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.filterButton()).toBe(filterButton);
    expect(registry.headerRow()).toBe(row);
    expect(registry.mainArea()).toBe(area);
    expect(registry.filterPanelToggle()).toBe(toggle);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupRenderer(rendererHost);
    expect(none.filterButton()).toBeNull();
    expect(none.headerRow()).toBeNull();
    expect(none.mainArea()).toBeNull();
    expect(none.filterPanelToggle()).toBeNull();
  });

  it('the grid places the header row after the header row and counts it in aria-rowcount', () => {
    const log: string[] = [];
    const row = headerRow('row', log);
    const el = host();
    const grid = new GridCore<Row>(el, options(), [
      { id: 'row', renderer: () => ({ headerRow: row }) },
    ]);
    expect(row.el.previousElementSibling?.classList.contains('st-header-root')).toBe(true);
    expect(row.el.nextElementSibling?.classList.contains('st-pinned-top-root')).toBe(true);
    // The header row, this row and two rows
    expect(el.querySelector('.st-grid-surface')!.getAttribute('aria-rowcount')).toBe('4');
    expect(log).toContain('row:render');
    log.length = 0;
    grid.api.applyTransaction({ update: [{ id: 2, name: 'Grace Hopper' }] });
    expect(log).toContain('row:render');
    log.length = 0;
    grid.api.setColumnWidth('name', 180);
    expect(log.some((entry) => entry.startsWith('row:widths:'))).toBe(true);
    grid.api.destroy();
  });

  it('the grid syncs the panel beside the surface on renders and relabels it', () => {
    const log: string[] = [];
    const el = host();
    const grid = new GridCore<Row>(el, options(), [
      { id: 'panel', renderer: () => ({ mainArea: mainArea('panel', log) }) },
    ]);
    expect(log).toContain('panel:sync');
    log.length = 0;
    grid.api.applyTransaction({ update: [{ id: 2, name: 'Grace Hopper' }] });
    expect(log).toContain('panel:sync');
    log.length = 0;
    grid.api.updateOptions({ localeText: { filterPanelTitle: 'Facets' } });
    expect(log).toContain('panel:relabel');
    grid.api.destroy();
  });
});

describe('cell editor hook', () => {
  /** A cell editor that records what the grid asks of it in `log`. */
  const cellEditor = (name: string, log: string[] = []): CellEditorSlot => ({
    current: null,
    isEditing: () => false,
    suspend: () => {
      log.push(`${name}:suspend`);
      return null;
    },
    resumeSuspendedEdit: () => {},
    activateEditableCell: (rowId, colId) => log.push(`${name}:activate:${rowId}:${colId}`),
    startEditingCell: (rowId, colId) => {
      log.push(`${name}:start:${rowId}:${colId}`);
      return false;
    },
  });

  it("is the first module's, or null without one", () => {
    const first = cellEditor('first');
    const registry = new ModuleRegistry<Row>([
      { id: 'plain' },
      { id: 'a', renderer: () => ({ cellEditor: first }) },
      { id: 'b', renderer: () => ({ cellEditor: cellEditor('second') }) },
    ]);
    registry.setupRenderer(rendererHost);
    expect(registry.cellEditor()).toBe(first);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupRenderer(rendererHost);
    expect(none.cellEditor()).toBeNull();
  });

  it('the grid starts edits through it and suspends it on destroy, after the modules', () => {
    const log: string[] = [];
    const el = host();
    const grid = new GridCore<Row>(
      el,
      { ...options(), columnDefs: [{ field: 'id' }, { field: 'name', editable: true }] },
      [
        {
          id: 'editor',
          renderer: () => ({
            cellEditor: cellEditor('editor', log),
            destroy: () => log.push('editor:destroy'),
          }),
        },
      ],
    );
    // A render of the body suspends the edit in progress (there is none here) first
    expect(log).toContain('editor:suspend');
    log.length = 0;
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-row-index="1"][data-st-col-id="name"]',
    )!;
    cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    cell.focus();
    cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    expect(log).toEqual(['editor:activate:2:name', 'editor:start:2:name']);
    log.length = 0;
    grid.api.destroy();
    expect(log).toEqual(['editor:destroy', 'editor:suspend']);
  });
});

describe('column inference hook', () => {
  /** An inference that records its calls in `log` and picks `defs`. */
  const inference = (name: string, log: string[] = [], defs = [{ field: 'name' as const }]) => {
    let current: typeof defs | null = null;
    return {
      name,
      get current() {
        return current;
      },
      resolve() {
        log.push(`${name}:resolve`);
        current = defs;
        return defs;
      },
      reset() {
        log.push(`${name}:reset`);
        current = null;
      },
    };
  };

  it("is the first module's, or null without one", () => {
    const first = inference('first');
    const registry = new ModuleRegistry<Row>([
      { id: 'plain' },
      { id: 'a', core: () => ({ columnInference: first }) },
      { id: 'b', core: () => ({ columnInference: inference('second') }) },
    ]);
    registry.setupCore(coreHost);
    expect(registry.columnInference()).toBe(first);
    const none = new ModuleRegistry<Row>([{ id: 'plain' }]);
    none.setupCore(coreHost);
    expect(none.columnInference()).toBeNull();
  });

  it('the grid takes its columns from it without columnDefs, and resets it with them', () => {
    const log: string[] = [];
    const grid = new GridCore<Row>(host(), { ...options(), columnDefs: undefined }, [
      { id: 'infer', core: () => ({ columnInference: inference('infer', log) }) },
    ]);
    expect(log[0]).toBe('infer:resolve');
    expect(grid.columnController.getAllColumns().map((c) => c.colId)).toEqual(['name']);
    log.length = 0;
    grid.api.updateOptions({ columnDefs: [{ field: 'id' }] });
    expect(log).toEqual(['infer:reset']);
    expect(grid.columnController.getAllColumns().map((c) => c.colId)).toEqual(['id']);
    grid.api.destroy();
  });
});
