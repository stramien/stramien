import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FilterModel, ResolvedColDef } from '../src/api/types.js';
import type { LocaleTextKey } from '../src/i18n/locale-text.js';
import { FilterPopover, type FilterPopoverDeps } from '../src/renderer/filter-popover.js';

/** FilterPopover on its own, with stub deps: no grid, no createGrid. */

type Row = { country: string; gold: number };

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function col(
  colId: string,
  extra: Partial<ResolvedColDef<Row, unknown>> = {},
): ResolvedColDef<Row, unknown> {
  return { colId, field: colId, headerName: colId, pinned: null, ...extra } as ResolvedColDef<
    Row,
    unknown
  >;
}

function setup(filterModel: FilterModel = {}) {
  const popover = document.createElement('div');
  document.body.appendChild(popover);
  hosts.push(popover);
  const trigger = document.createElement('button');
  document.body.appendChild(trigger);
  hosts.push(trigger);
  const floatingSelect = document.createElement('select');
  floatingSelect.className = 'st-floating-select';
  document.body.appendChild(floatingSelect);
  hosts.push(floatingSelect);

  const popoverHost = {
    open: vi.fn((_trigger: HTMLElement, content: HTMLElement) => {
      popover.replaceChildren(content);
    }),
    close: vi.fn(() => popover.replaceChildren()),
    focusInside: vi.fn(),
  };
  const deps: FilterPopoverDeps<Row> = {
    popoverHost,
    restoreHeaderFocus: vi.fn(() => true),
    floatingControlFor: vi.fn((colId: string) =>
      colId === 'country' ? floatingSelect : undefined,
    ),
    getFilterModel: () => filterModel,
    getLocale: () => undefined,
    getDistinctValues: () => ['France', 'Norway', 'Spain'],
    onColumnFilterChange: vi.fn(),
  };
  const ctx = {
    t: (key: LocaleTextKey) => key,
    signal: new AbortController().signal,
    setValueLabel: (_col: ResolvedColDef<Row, unknown> | undefined, key: string) => key,
  };
  const filterPopover = new FilterPopover<Row>(ctx, deps);
  return { popover, trigger, floatingSelect, popoverHost, deps, filterPopover };
}

describe('FilterPopover', () => {
  it('does not open for a column without a filter', () => {
    const { trigger, popoverHost, filterPopover } = setup();
    filterPopover.open(col('gold'), trigger);
    expect(popoverHost.open).not.toHaveBeenCalled();
  });

  it('applies a text condition and returns focus to the header filter button', () => {
    const { popover, trigger, popoverHost, deps, filterPopover } = setup();
    filterPopover.open(col('country', { filter: 'text' }), trigger);
    expect(popoverHost.open).toHaveBeenCalledWith(
      trigger,
      expect.any(HTMLFormElement),
      { role: 'dialog', label: 'filterTitle' },
      undefined,
    );
    const input = popover.querySelector<HTMLInputElement>('input.st-popover-input')!;
    input.value = 'nor';
    popover.querySelector('form')!.requestSubmit();
    expect(deps.onColumnFilterChange).toHaveBeenCalledWith('country', {
      filterType: 'text',
      operator: 'contains',
      value: 'nor',
    });
    expect(popoverHost.close).toHaveBeenCalled();
    expect(deps.restoreHeaderFocus).toHaveBeenCalledWith('country', 'filter');
  });

  it('lists set values and applies the ones left checked', () => {
    const { popover, trigger, deps, filterPopover } = setup();
    filterPopover.open(col('country', { filter: 'set' }), trigger, 'cell');
    const boxes = [...popover.querySelectorAll<HTMLInputElement>('.st-set-list input')];
    expect(boxes.map((b) => b.checked)).toEqual([true, true, true]);
    boxes[1]!.checked = false;
    boxes[1]!.dispatchEvent(new Event('change'));
    popover.querySelector('form')!.requestSubmit();
    expect(deps.onColumnFilterChange).toHaveBeenCalledWith('country', {
      filterType: 'set',
      values: ['France', 'Spain'],
    });
    expect(deps.restoreHeaderFocus).toHaveBeenCalledWith('country', 'cell');
  });

  it('opened from the floating select, Clear returns focus to that select', () => {
    const { popover, floatingSelect, deps, filterPopover } = setup({
      country: { filterType: 'set', values: ['Norway'] },
    });
    filterPopover.open(col('country', { filter: 'set' }), floatingSelect);
    const clear = [...popover.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'clearFilter',
    )!;
    clear.click();
    expect(deps.onColumnFilterChange).toHaveBeenCalledWith('country', null);
    expect(deps.floatingControlFor).toHaveBeenCalledWith('country');
    expect(document.activeElement).toBe(floatingSelect);
    expect(deps.restoreHeaderFocus).not.toHaveBeenCalled();
  });
});
