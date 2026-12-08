import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createGrid,
  type GridApi,
  type GridOptions,
  type GridPlugin,
  type GridPluginHost,
  type GridPluginInstance,
} from '../src/index.js';

type Row = { id: number; name: string };

let hosts: HTMLElement[] = [];

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [
      { id: 1, name: 'Ada' },
      { id: 2, name: 'Grace' },
      { id: 3, name: 'Edsger' },
    ],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'id' }, { field: 'name' }],
    ...options,
  });
  return { el, api };
}

/** A plugin that counts its lifecycle calls and adds one toolbar button. */
function probePlugin(id: string, label = 'Probe') {
  const calls = { setup: 0, update: 0, destroy: 0 };
  const plugin: GridPlugin<Row> = {
    id,
    setup: (): GridPluginInstance<Row> => {
      calls.setup++;
      return {
        getToolbarItems: () => [{ id: `${id}-btn`, label, active: false, onClick: () => {} }],
        update: () => {
          calls.update++;
        },
        destroy: () => {
          calls.destroy++;
        },
      };
    },
  };
  return { plugin, calls };
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

describe('plugin toolbar items', () => {
  it('leaves the buttons in place when the toolbar renders again', () => {
    const a = probePlugin('a', 'First');
    const b = probePlugin('b', 'Second');
    const { el, api } = setup({ plugins: [a.plugin, b.plugin] });
    const host = el.querySelector<HTMLElement>('.st-plugin-toolbar-items')!;
    expect([...host.children].map((c) => c.textContent)).toEqual(['First', 'Second']);

    const observer = new MutationObserver(() => {});
    observer.observe(host, { childList: true });
    api.setQuickFilter('a');
    api.updateOptions({ plugins: [a.plugin, b.plugin] });
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
    api.destroy();
  });

  it('keeps focus on a plugin button whose click refreshes the toolbar', () => {
    let active = false;
    let refresh = () => {};
    const plugin: GridPlugin<Row> = {
      id: 'toggle',
      setup: (host) => {
        refresh = host.refreshToolbar;
        return {
          getToolbarItems: () => [
            {
              id: 'toggle-btn',
              label: 'Toggle',
              active,
              onClick: () => {
                active = !active;
                refresh();
              },
            },
          ],
        };
      },
    };
    const { el, api } = setup({ plugins: [plugin] });
    const btn = el.querySelector<HTMLButtonElement>('[data-st-plugin-item="toggle-btn"]')!;
    btn.focus();
    btn.click();
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(btn);
    api.destroy();
  });

  it('removes and adds buttons as plugins go and come', () => {
    const a = probePlugin('a', 'First');
    const b = probePlugin('b', 'Second');
    const { el, api } = setup({ plugins: [a.plugin, b.plugin] });
    const labels = () =>
      [...el.querySelectorAll('.st-plugin-toolbar-items > button')].map((c) => c.textContent);
    api.updateOptions({ plugins: [b.plugin] });
    expect(labels()).toEqual(['Second']);
    api.updateOptions({ plugins: [b.plugin, a.plugin] });
    expect(labels()).toEqual(['Second', 'First']);
    api.updateOptions({ plugins: [] });
    expect(labels()).toEqual([]);
    api.destroy();
  });
});

describe('plugin lifecycle', () => {
  it('unregisters a plugin after the options passed one with the same id', () => {
    const imperative = probePlugin('same');
    const declared = probePlugin('same');
    const { el, api } = setup();
    const unregister = api.registerPlugin(imperative.plugin);
    expect(imperative.calls.setup).toBe(1);

    api.updateOptions({ plugins: [declared.plugin] });
    // One instance per id: the running one is told about the new plugin object
    expect(declared.calls.setup).toBe(0);
    expect(imperative.calls.update).toBe(1);

    unregister();
    expect(imperative.calls.destroy).toBe(1);
    expect(el.querySelector('[data-st-plugin-item="same-btn"]')).toBeNull();
    api.destroy();
  });

  it('ignores the unregister of a registration that a later one replaced', () => {
    const first = probePlugin('same');
    const second = probePlugin('same');
    const { el, api } = setup();
    const unregisterFirst = api.registerPlugin(first.plugin);
    const unregisterSecond = api.registerPlugin(second.plugin);

    unregisterFirst();
    expect(first.calls.destroy).toBe(0);
    expect(el.querySelector('[data-st-plugin-item="same-btn"]')).not.toBeNull();

    unregisterSecond();
    expect(first.calls.destroy).toBe(1);
    expect(el.querySelector('[data-st-plugin-item="same-btn"]')).toBeNull();
    api.destroy();
  });

  it('keeps the grid and the other plugins working when a setup throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = probePlugin('good', 'Good');
    const broken: GridPlugin<Row> = {
      id: 'broken',
      setup: () => {
        throw new Error('boom');
      },
    };
    const { el, api } = setup({ plugins: [broken, good.plugin] });
    expect(el.querySelectorAll('.st-body-viewport .st-row').length).toBeGreaterThan(0);
    expect(good.calls.setup).toBe(1);
    expect(el.querySelector('[data-st-plugin-item="good-btn"]')).not.toBeNull();
    expect(error).toHaveBeenCalledTimes(1);

    // The same for a plugin registered later
    expect(() => api.registerPlugin({ ...broken, id: 'broken-2' })).not.toThrow();
    expect(error).toHaveBeenCalledTimes(2);
    api.destroy();
    expect(good.calls.destroy).toBe(1);
  });

  it('keeps the grid working when another hook of a plugin throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = probePlugin('good', 'Good');
    const boom = () => {
      throw new Error('boom');
    };
    const broken: GridPlugin<Row> = {
      id: 'broken',
      setup: () => ({
        getToolbarItems: boom,
        getContextMenuItems: boom,
        update: boom,
        destroy: boom,
      }),
    };
    const { el, api } = setup({ plugins: [broken, good.plugin] });
    // The toolbar still shows the buttons of the other plugins
    expect(el.querySelector('[data-st-plugin-item="good-btn"]')).not.toBeNull();
    // A right click still opens the menu
    el.querySelector('.st-body-viewport .st-cell')!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    expect(el.querySelector('.st-context-menu')).not.toBeNull();
    // update and destroy: the options go through, and the plugin is gone
    api.updateOptions({ plugins: [broken, good.plugin] });
    expect(good.calls.update).toBe(1);
    api.updateOptions({ plugins: [good.plugin] });
    api.updateOptions({ plugins: [broken, good.plugin] });
    expect(good.calls.setup).toBe(1);
    expect(error).toHaveBeenCalled();
    api.destroy();
  });

  it('sets up no plugin after the grid is destroyed', () => {
    const late = probePlugin('late');
    const { api } = setup();
    api.destroy();
    api.updateOptions({ plugins: [late.plugin] });
    expect(late.calls.setup).toBe(0);
  });
});

describe('plugin context menu items', () => {
  const menuPlugin: GridPlugin<Row> = {
    id: 'menu',
    setup: () => ({
      getContextMenuItems: () => [{ label: 'From plugin', action: () => {} }],
    }),
  };
  const openMenu = (el: HTMLElement): string[] => {
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="name"]',
    )!;
    cell.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }),
    );
    return [...el.querySelectorAll('.st-context-menu .st-menu-item')].map(
      (b) => b.textContent ?? '',
    );
  };

  it('passes only the built-in items as defaultItems, with or without plugins', () => {
    const seen: unknown[][] = [];
    const options: Partial<GridOptions<Row>> = {
      getContextMenuItems: ({ defaultItems }) => {
        seen.push(defaultItems);
        return defaultItems;
      },
    };
    const plain = setup(options);
    openMenu(plain.el);
    const withPlugin = setup({ ...options, plugins: [menuPlugin] });
    openMenu(withPlugin.el);
    expect(seen).toEqual([
      ['copy', 'copyWithHeaders', 'separator', 'exportCsv'],
      ['copy', 'copyWithHeaders', 'separator', 'exportCsv'],
    ]);
    plain.api.destroy();
    withPlugin.api.destroy();
  });

  it('adds plugin items after the items of a handler that ignores defaultItems', () => {
    const { el, api } = setup({
      plugins: [menuPlugin],
      getContextMenuItems: () => [{ label: 'Mine', action: () => {} }],
    });
    expect(openMenu(el)).toEqual(['Mine', 'From plugin']);
    expect(el.querySelectorAll('.st-context-menu [role="separator"]')).toHaveLength(1);
    api.destroy();
  });

  it('shows no menu when the handler returns no items, or with contextMenu: false', () => {
    const empty = setup({ plugins: [menuPlugin], getContextMenuItems: () => [] });
    expect(openMenu(empty.el)).toEqual([]);
    empty.api.destroy();
    const off = setup({ plugins: [menuPlugin], contextMenu: false });
    expect(openMenu(off.el)).toEqual([]);
    off.api.destroy();
  });

  it('shows the built-in items and the plugin items when only a plugin asks for a menu', () => {
    const { el, api } = setup({ plugins: [menuPlugin] });
    const labels = openMenu(el);
    expect(labels.at(-1)).toBe('From plugin');
    expect(labels.length).toBeGreaterThan(1);
    api.destroy();
    // And without plugins the grid has no menu of its own, as before
    const plain = setup();
    expect(openMenu(plain.el)).toEqual([]);
    plain.api.destroy();
  });

  it('gives a plugin the grid elements it docks into', () => {
    let host: GridPluginHost<Row> | undefined;
    const { el, api } = setup({
      plugins: [
        {
          id: 'host',
          setup: (h) => {
            host = h;
            return {};
          },
        },
      ],
    });
    expect(Object.keys(host!).sort()).toEqual(['api', 'mainEl', 'refreshToolbar', 'rootEl']);
    expect(host!.api).toBe(api);
    expect(host!.rootEl).toBe(api.getRootElement());
    expect(el.contains(host!.rootEl)).toBe(true);
    expect(host!.rootEl.contains(host!.mainEl)).toBe(true);
    api.destroy();
  });
});

describe('modelUpdated, themeChanged and localeTextChanged options', () => {
  it('calls each option with the same event as the listeners', () => {
    const calls: string[] = [];
    const { api } = setup({
      onModelUpdated: (e) => calls.push(`model ${e.api.getTotalRowCount()}`),
      onThemeChanged: (e) => calls.push(`theme ${e.theme}`),
      onLocaleTextChanged: (e) => calls.push(`locale ${e.localeText?.columns}`),
    });
    calls.length = 0;
    api.applyTransaction({ add: [{ id: 4, name: 'Barbara' }] });
    api.setTheme('dark');
    api.updateOptions({ theme: 'light' });
    api.updateOptions({ localeText: { columns: 'Kolommen' } });
    // New texts run the rows again (cells may show them), then report the new texts
    expect(calls).toEqual(['model 4', 'theme dark', 'theme light', 'model 4', 'locale Kolommen']);
    api.destroy();
  });
});

describe('localeTextChanged', () => {
  it('fires when the texts change, and not for other options or the same texts', () => {
    const { api } = setup({ localeText: { columns: 'Kolommen' } });
    const seen: unknown[] = [];
    api.on('localeTextChanged', (e) => seen.push(e.localeText));
    api.updateOptions({ pagination: true });
    api.updateOptions({ localeText: { columns: 'Kolommen' } });
    expect(seen).toEqual([]);
    api.updateOptions({ localeText: { columns: 'Spalten' } });
    expect(seen).toEqual([{ columns: 'Spalten' }]);
    api.destroy();
  });
});

describe('api.setSelectedRows', () => {
  it('replaces the selection with one selectionChanged event', () => {
    const { api } = setup({ rowSelection: 'multiple' });
    api.selectRow('3', true);
    const events: string[][] = [];
    api.on('selectionChanged', (e) => {
      events.push(e.selectedNodes.map((n) => n.id));
    });

    api.setSelectedRows(['1', '2', 'missing']);
    expect(events).toEqual([['1', '2']]);
    expect(api.getRowNode('3')!.selected).toBe(false);

    // The same selection again changes nothing
    api.setSelectedRows(['2', '1']);
    expect(events).toHaveLength(1);

    api.setSelectedRows([]);
    expect(events).toHaveLength(2);
    expect(api.getSelectedNodes()).toHaveLength(0);
    api.destroy();
  });

  it('keeps the first row in single selection mode and skips unselectable rows', () => {
    const single = setup({ rowSelection: 'single' });
    single.api.setSelectedRows(['2', '3']);
    expect(single.api.getSelectedNodes().map((n) => n.id)).toEqual(['2']);
    single.api.destroy();

    const guarded = setup({
      rowSelection: { mode: 'multiple', isRowSelectable: (node) => node.data.id !== 2 },
    });
    guarded.api.setSelectedRows(['1', '2', '3']);
    expect(guarded.api.getSelectedNodes().map((n) => n.id)).toEqual(['1', '3']);
    guarded.api.destroy();
  });

  it('does nothing without row selection', () => {
    const { api } = setup();
    api.setSelectedRows(['1']);
    expect(api.getSelectedNodes()).toHaveLength(0);
    api.destroy();
  });
});
