import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedColDef } from '../src/api/types.js';
import type { LocaleTextKey } from '../src/i18n/locale-text.js';
import { type GroupBarDeps, GroupBarView } from '../src/renderer/group-bar-view.js';

/** GroupBarView on its own, with stub deps: no grid, no createGrid. */

type Row = { country: string; sport: string; gold: number; year: number };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function col(
  colId: string,
  extra: Partial<ResolvedColDef<Row, unknown>> = {},
): ResolvedColDef<Row, unknown> {
  return { colId, field: colId, headerName: colId, ...extra } as ResolvedColDef<Row, unknown>;
}

function setup(state: { pivotBar?: boolean; pivotMode?: boolean; cardMode?: boolean } = {}) {
  const el = document.createElement('div');
  el.hidden = true;
  document.body.appendChild(el);
  hosts.push(el);
  const popover = document.createElement('div');
  document.body.appendChild(popover);
  hosts.push(popover);

  let rowGroupIds = ['country'];
  const cols = [
    col('country', { enableRowGroup: true }),
    col('sport', { enableRowGroup: true, enablePivot: true }),
    col('gold', { enableValue: true, aggFunc: 'sum' }),
    col('year', { enableRowGroup: true }),
  ];
  const popoverHost = {
    open: vi.fn((_trigger: HTMLElement, content: HTMLElement) => {
      popover.replaceChildren(content);
    }),
    close: vi.fn(() => popover.replaceChildren()),
  };
  const deps: GroupBarDeps<Row> = {
    el,
    popoverHost,
    isCardMode: () => Boolean(state.cardMode),
    getGroupBar: () => ({ rows: true, pivot: Boolean(state.pivotBar) }),
    isPivotMode: () => Boolean(state.pivotMode),
    getRowGroupColumnIds: () => rowGroupIds,
    getPivotColumnIds: () => [],
    onSetRowGroupColumns: vi.fn((ids: string[]) => {
      rowGroupIds = ids;
    }),
    onSetPivotColumns: vi.fn(),
    onSetPivotMode: vi.fn(),
    onSetColumnAggFunc: vi.fn(),
    getAllColumns: () => cols,
  };
  const ctx = { t: (key: LocaleTextKey) => key, anchorName: '--st-anchor-1' };
  const view = new GroupBarView<Row>(ctx, deps);
  return { el, popover, deps, popoverHost, view };
}

describe('GroupBarView', () => {
  it('shows the row group chips and adds a column from the + list', () => {
    const { el, popover, deps, view } = setup();
    view.render();

    expect(el.hidden).toBe(false);
    expect(el.getAttribute('aria-label')).toBe('groupBarLabel');
    const zone = el.querySelector<HTMLElement>('[data-zone="rows"]')!;
    expect(zone.getAttribute('aria-labelledby')).toBe('st-anchor-1-gb-rows');
    expect([...zone.querySelectorAll('.st-group-chip')].map((c) => c.textContent)).toEqual([
      'country×',
    ]);

    zone.querySelector<HTMLButtonElement>('.st-group-bar-add')!.click();
    const item = popover.querySelector<HTMLButtonElement>('.st-menu-item')!;
    expect(item.textContent).toBe('sport');
    item.click();

    expect(deps.onSetRowGroupColumns).toHaveBeenCalledWith(['country', 'sport']);
    // Rebuilt, and focus stays in the bar on the zone's +
    expect(el.querySelectorAll('.st-group-chip')).toHaveLength(2);
    expect(document.activeElement).toBe(el.querySelector('[data-st-focus="add:rows"]'));
  });

  it('hides in card mode', () => {
    const state = { cardMode: false };
    const { el, view } = setup(state);
    view.render();
    expect(el.hidden).toBe(false);
    state.cardMode = true;
    view.render();
    expect(el.hidden).toBe(true);
    expect(el.childElementCount).toBe(0);
  });

  it('changes a value chip aggregation through the menu', () => {
    const { el, popover, deps, popoverHost, view } = setup({ pivotBar: true, pivotMode: true });
    view.render();

    const chip = el.querySelector<HTMLButtonElement>('[data-st-focus="agg:gold"]')!;
    expect(chip.textContent).toBe('pivotValueHeader');
    chip.click();

    expect(popoverHost.open).toHaveBeenCalledWith(chip, expect.any(HTMLElement), {
      role: 'menu',
      label: 'groupBarChangeAgg',
    });
    const items = [...popover.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(items.map((b) => b.textContent)).toEqual([
      'pivotAggSum',
      'pivotAggAvg',
      'pivotAggMin',
      'pivotAggMax',
      'pivotAggCount',
    ]);
    expect(document.activeElement).toBe(items[0]);
    items[3]!.click();
    expect(deps.onSetColumnAggFunc).toHaveBeenCalledWith('gold', 'max');
    expect(popoverHost.close).toHaveBeenCalled();
  });
});
