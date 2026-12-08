import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnInsights, ResolvedColDef } from '../src/api/types.js';
import type { LocaleTextKey } from '../src/i18n/locale-text.js';
import { ColumnMenus, type ColumnMenusDeps } from '../src/renderer/column-menus.js';

/** ColumnMenus on its own, with stub deps: no grid, no createGrid. */

type Row = { country: string; sport: string; gold: number };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function col(
  colId: string,
  extra: Partial<ResolvedColDef<Row, unknown>> = {},
): ResolvedColDef<Row, unknown> {
  return {
    colId,
    field: colId,
    headerName: colId,
    pinned: null,
    ...extra,
  } as ResolvedColDef<Row, unknown>;
}

function setup(
  state: { pivotMode?: boolean; insights?: ColumnInsights | null; groupBarShown?: boolean } = {},
) {
  const popover = document.createElement('div');
  document.body.appendChild(popover);
  hosts.push(popover);
  const trigger = document.createElement('button');
  document.body.appendChild(trigger);
  hosts.push(trigger);

  const cols = [
    col('country', { sortable: true, filter: 'text', enableRowGroup: true }),
    col('sport', { hide: true }),
    col('gold', { sortable: true }),
  ];
  const popoverHost = {
    open: vi.fn((_trigger: HTMLElement, content: HTMLElement) => {
      popover.replaceChildren(content);
    }),
    close: vi.fn(() => popover.replaceChildren()),
    focusInside: vi.fn(),
  };
  const groupBarEl = document.createElement('div');
  groupBarEl.hidden = !state.groupBarShown;
  const deps: ColumnMenusDeps<Row> = {
    popoverHost,
    headerCellFor: vi.fn(() => null),
    openFilterPopover: vi.fn(),
    groupBarView: { el: groupBarEl },
    onResetState: vi.fn(),
    isPivotMode: () => Boolean(state.pivotMode),
    isColumnGroupHidden: () => false,
    onSetColumnVisible: vi.fn(),
    getAllColumns: () => cols,
    getColumnInsights: () => state.insights ?? null,
    getSortModel: () => [],
    onSetSortModel: vi.fn(),
    getFilterModel: () => ({}),
    onColumnFilterChange: vi.fn(),
    getFilteredRowCount: () => 3,
    getTreeExpandAllControl: () => null,
    getTreeColumnId: () => null,
    getTreeExpandAllState: () => ({ expandable: false, allExpanded: false }),
    onExpandAllTreeNodes: vi.fn(),
    onCollapseAllTreeNodes: vi.fn(),
    getDisplayedColumnsFlat: () => cols.filter((c) => !c.hide),
    previewColumnMove: () => null,
    onMoveColumn: vi.fn(),
    isPinningCollapsed: () => false,
    onPinColumn: vi.fn(),
    onAutoSizeColumn: vi.fn(),
    onSizeColumnsToFit: vi.fn(),
    getGroupBar: () => ({ rows: true, pivot: false }),
    canRowGroup: () => true,
    getRowGroupColumnIds: () => [],
    onSetRowGroupColumns: vi.fn(),
    getPivotColumnIds: () => [],
    onSetPivotColumns: vi.fn(),
    onSetPivotMode: vi.fn(),
  };
  const announce = vi.fn();
  const ctx = { t: (key: LocaleTextKey) => key, announce };
  const menus = new ColumnMenus<Row>(ctx, deps);
  const itemLabels = () =>
    [...popover.querySelectorAll('.st-menu-item-label')].map((el) => el.textContent);
  const clickItem = (label: string) =>
    [...popover.querySelectorAll<HTMLButtonElement>('.st-menu-item')]
      .find((b) => b.querySelector('.st-menu-item-label')?.textContent === label)
      ?.click();
  return { popover, trigger, cols, deps, popoverHost, announce, menus, itemLabels, clickItem };
}

describe('ColumnMenus: column chooser', () => {
  it('lists the columns and shows or hides one from its checkbox', () => {
    const { popover, trigger, deps, popoverHost, menus } = setup();
    menus.openChooser(trigger);
    expect(popoverHost.open).toHaveBeenCalledWith(trigger, expect.any(HTMLElement), {
      role: 'dialog',
      label: 'columns',
    });
    const boxes = [...popover.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => b.checked)).toEqual([true, false, true]);
    boxes[1]!.checked = true;
    boxes[1]!.dispatchEvent(new Event('change'));
    expect(deps.onSetColumnVisible).toHaveBeenCalledWith('sport', true);
  });

  it('shows a note instead of the checkboxes in pivot mode', () => {
    const { popover, trigger, popoverHost, menus } = setup({ pivotMode: true });
    menus.openChooser(trigger);
    expect(popover.querySelector('.st-popover-note')?.textContent).toBe('columnChooserPivotNote');
    expect(popover.querySelector('input[type="checkbox"]')).toBeNull();
    expect(popoverHost.focusInside).toHaveBeenCalledWith(popover.querySelector('.st-popover-note'));
  });

  it('Reset layout resets the state and closes the popover', () => {
    const { popover, trigger, deps, popoverHost, menus } = setup();
    menus.openChooser(trigger);
    [...popover.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === 'resetLayout')!
      .click();
    expect(deps.onResetState).toHaveBeenCalled();
    expect(popoverHost.close).toHaveBeenCalledWith(true);
  });
});

describe('ColumnMenus: column menu', () => {
  it('opens as a menu named after the column, with its insights at the top', () => {
    const { popover, trigger, cols, popoverHost, menus } = setup({
      insights: { rowCount: 3, emptyCount: 0, distinctCount: 2, filtered: false },
    });
    menus.openColumnMenu(trigger, cols[0]!);
    expect(popoverHost.open).toHaveBeenCalledWith(
      trigger,
      expect.any(HTMLElement),
      { role: 'menu', label: 'columnActions' },
      undefined,
    );
    expect(popover.querySelector('.st-column-insights')).not.toBeNull();
  });

  it('sorts the column and announces it', () => {
    const { trigger, cols, deps, announce, menus, clickItem } = setup();
    menus.openColumnMenu(trigger, cols[0]!);
    clickItem('menuSortAscending');
    expect(deps.onSetSortModel).toHaveBeenCalledWith([{ colId: 'country', sort: 'asc' }]);
    expect(announce).toHaveBeenCalledWith('sortedBy');
  });

  it('Filter… hands the popover over to the filter, from the menu button without a funnel', () => {
    const { trigger, cols, deps, popoverHost, menus, clickItem } = setup();
    menus.openColumnMenu(trigger, cols[0]!, 'cell');
    clickItem('menuFilter');
    expect(popoverHost.close).toHaveBeenCalledWith();
    expect(deps.headerCellFor).toHaveBeenCalledWith('country');
    expect(deps.openFilterPopover).toHaveBeenCalledWith(cols[0], trigger, 'cell');
  });

  it('offers Show for hidden columns and Group by while the group bar is hidden', () => {
    const { trigger, cols, deps, menus, itemLabels, clickItem } = setup();
    menus.openColumnMenu(trigger, cols[0]!);
    expect(itemLabels()).toContain('groupBy');
    expect(itemLabels()).toContain('showColumn');
    clickItem('showColumn');
    expect(deps.onSetColumnVisible).toHaveBeenCalledWith('sport', true);
  });

  it('treats a missing group bar view as a hidden group bar', () => {
    const shown = setup({ groupBarShown: true });
    shown.deps.getRowGroupColumnIds = () => ['gold'];
    shown.cols[2]!.enableRowGroup = true;
    shown.menus.openColumnMenu(shown.trigger, shown.cols[0]!);
    expect(shown.itemLabels()).not.toContain('ungroup');

    const absent = setup({ groupBarShown: true });
    absent.deps.getRowGroupColumnIds = () => ['gold'];
    absent.cols[2]!.enableRowGroup = true;
    delete absent.deps.groupBarView;
    absent.menus.openColumnMenu(absent.trigger, absent.cols[0]!);
    expect(absent.itemLabels()).toContain('ungroup');
  });
});
