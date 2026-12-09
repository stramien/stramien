import { afterEach, describe, expect, it } from 'vitest';
import { createTranslator } from '../src/i18n/locale-text.js';
import { booleanColumn, createGrid, type GridOptions, type LocaleText } from '../src/index.js';
import { describeFilterModel } from '../src/pipeline/filter-text.js';

/**
 * `booleanColumn()` shows the grid's `booleanTrue` / `booleanFalse` texts, but its set filter
 * and row group keys stay `'Yes'` / `'No'` in every language (or its own labels), as `(Blank)`
 * does for `blankValue`: saved filters and expanded groups survive a language switch.
 */
interface Flag {
  id: string;
  n: string;
  ok: boolean | null;
}

const FLAGS: Flag[] = [
  { id: '1', n: 'a', ok: true },
  { id: '2', n: 'b', ok: false },
  { id: '3', n: 'c', ok: true },
  { id: '4', n: 'd', ok: null },
];
const NL: LocaleText = { booleanTrue: 'Ja', booleanFalse: 'Nee', blankValue: '(Leeg)' };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function grid(options: Partial<GridOptions<Flag>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Flag>(el, {
    rowData: FLAGS.map((f) => ({ ...f })),
    getRowId: ({ data }) => data.id,
    columnDefs: [
      { field: 'n' },
      { field: 'ok', ...booleanColumn<Flag>({ style: 'text' }), floatingFilter: true },
    ],
    ...options,
  });
  return { el, api };
}

const ids = (api: ReturnType<typeof grid>['api']) => api.getDisplayedRows().map((r) => r.id);

describe('booleanColumn set filter keys', () => {
  it('restores a filter saved in English into a Dutch grid', () => {
    const en = grid();
    en.api.setColumnFilter('ok', { filterType: 'set', values: ['Yes'] });
    expect(ids(en.api)).toEqual(['1', '3']);
    const state = en.api.getState();
    expect(state.filterModel).toEqual({ ok: { filterType: 'set', values: ['Yes'] } });

    const nl = grid({ localeText: NL, initialState: state });
    expect(ids(nl.api)).toEqual(['1', '3']);
  });

  it('keeps the same key in Dutch', () => {
    const { api } = grid({ localeText: NL });
    api.setColumnFilter('ok', { filterType: 'set', values: ['No'] });
    expect(ids(api)).toEqual(['2']);
    api.setColumnFilter('ok', { filterType: 'set', values: ['(Blank)'] });
    expect(ids(api)).toEqual(['4']);
  });

  it('keeps filtering after a live language switch and a recompute', () => {
    const { api } = grid();
    api.setColumnFilter('ok', { filterType: 'set', values: ['Yes'] });
    api.updateOptions({ localeText: NL });
    expect(ids(api)).toEqual(['1', '3']);
    api.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(ids(api)).toEqual(['3', '1']);
    expect(api.getFilterModel()).toEqual({ ok: { filterType: 'set', values: ['Yes'] } });
  });

  it('uses explicit labels as keys, in every language', () => {
    const { api } = grid({
      localeText: NL,
      columnDefs: [
        { field: 'n' },
        { field: 'ok', ...booleanColumn<Flag>({ trueLabel: 'On', falseLabel: 'Off' }) },
      ],
    });
    api.setColumnFilter('ok', { filterType: 'set', values: ['Off'] });
    expect(ids(api)).toEqual(['2']);
  });

  it('shows the translated labels in the floating filter and the popover', async () => {
    const { el, api } = grid({ localeText: NL });
    const floating = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    const options = () => [...floating.options].map((o) => [o.value, o.textContent]);
    expect(options()).toEqual([
      ['', 'All'],
      ['(Blank)', '(Leeg)'],
      ['No', 'Nee'],
      ['Yes', 'Ja'],
    ]);
    api.setColumnFilter('ok', { filterType: 'set', values: ['Yes'] });
    expect(floating.selectedOptions[0]!.textContent).toBe('Ja');

    el.querySelector<HTMLButtonElement>(
      '.st-header-cell[data-st-col-id="ok"] .st-filter-btn',
    )!.click();
    const popover = el.querySelector<HTMLElement>('.st-popover')!;
    const texts = [...popover.querySelectorAll('.st-set-list .st-set-option span')].map(
      (s) => s.textContent,
    );
    expect(texts).toEqual(expect.arrayContaining(['Ja', 'Nee', '(Leeg)']));
    expect(texts).not.toContain('Yes');
    // The search box finds the label that shows
    const search = popover.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'ne';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(
      [...popover.querySelectorAll('.st-set-list .st-set-option span')].map((s) => s.textContent),
    ).toEqual(['Nee']);
  });

  it('follows a live switch in the floating filter labels', () => {
    const { el, api } = grid();
    const floating = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    expect([...floating.options].map((o) => o.textContent)).toContain('Yes');
    api.updateOptions({ localeText: NL });
    const labels = [...floating.options].map((o) => o.textContent);
    expect(labels).toContain('Ja');
    expect(labels).not.toContain('Yes');
  });
});

describe('booleanColumn row group keys', () => {
  function grouped(options: Partial<GridOptions<Flag>> = {}) {
    return grid({
      columnDefs: [{ field: 'n' }, { field: 'ok', ...booleanColumn<Flag>(), rowGroup: true }],
      ...options,
    });
  }
  const groupCells = (el: HTMLElement) =>
    [
      ...el.querySelectorAll(
        '.st-row-tree-group [data-st-col-id="__st_auto_group__"] .st-tree-content',
      ),
    ].map((c) => c.textContent?.trim());

  it('keeps group ids and the expanded groups across a language switch', () => {
    const { el, api } = grouped();
    const groups = () =>
      api
        .getDisplayedRows()
        .filter((r) => r.isGroupRow)
        .map((r) => [r.id, r.treeGroupKey]);
    const before = groups();
    expect(before.map(([, key]) => key)).toEqual(expect.arrayContaining(['Yes', 'No', '(Blank)']));
    const yes = api.getDisplayedRows().find((r) => r.treeGroupKey === 'Yes')!;
    api.setTreeNodeExpanded(yes.id, true);
    expect(api.getDisplayedRows().find((r) => r.id === yes.id)!.expanded).toBe(true);

    api.updateOptions({ localeText: NL });
    api.setSortModel([{ colId: 'n', sort: 'asc' }]);
    expect(
      groups()
        .map(([id]) => id)
        .sort(),
    ).toEqual(before.map(([id]) => id).sort());
    expect(api.getDisplayedRows().find((r) => r.id === yes.id)!.expanded).toBe(true);
    expect(groupCells(el)).toEqual(expect.arrayContaining(['Ja', 'Nee', '(Leeg)']));
    expect(groupCells(el)).not.toContain('Yes');
  });

  it('finds the translated group label', () => {
    const { api } = grouped({ localeText: NL, find: true, findSearchValue: 'nee' });
    expect(api.findGetTotalMatches()).toBe(1);
  });
});

describe('booleanColumn keys elsewhere', () => {
  it('shows the translated labels in the filter panel', () => {
    const { el, api } = grid({ localeText: NL, filterPanel: true });
    const section = el.querySelector<HTMLElement>('.st-filter-section[data-st-col-id="ok"]')!;
    const labels = () =>
      [...section.querySelectorAll('.st-filter-value-label')].map((l) => l.textContent);
    expect(labels()).toEqual(['Ja', 'Nee', '(Leeg)']);
    const nee = [...section.querySelectorAll<HTMLInputElement>('.st-filter-value input')].find(
      (i) => i.value === 'No',
    )!;
    nee.click();
    expect(api.getFilterModel()).toEqual({ ok: { filterType: 'set', values: ['No'] } });
    expect(ids(api)).toEqual(['2']);
  });

  it('describes a boolean set filter by its label', () => {
    const { api } = grid();
    const col = api.getColumns().find((c) => c.colId === 'ok')!;
    const nl = createTranslator(() => NL);
    expect(describeFilterModel({ filterType: 'set', values: ['Yes'] }, nl, undefined, col)).toBe(
      'Ja',
    );
    expect(describeFilterModel({ filterType: 'set', values: ['Yes'] }, nl)).toBe('Yes');
  });

  it('keeps pivot column ids and translates their headers', () => {
    const { api } = grid({
      columnDefs: [
        { field: 'n', rowGroup: true },
        { field: 'ok', ...booleanColumn<Flag>(), pivot: true },
      ],
      pivotMode: true,
    });
    const results = () =>
      api
        .getPivotResultColumns()
        .filter((c) => c.pivotRole === 'result')
        .map((c) => [c.colId, c.headerName]);
    const before = results();
    expect(before.map(([, h]) => h)).toEqual(['No', 'Yes', '(Blank)']);
    api.updateOptions({ localeText: NL });
    const after = results();
    expect(after.map(([id]) => id).sort()).toEqual(before.map(([id]) => id).sort());
    expect(after.map(([, h]) => h)).toEqual(['Ja', 'Nee', '(Leeg)']);
  });
});

describe('booleanColumn labels after a live language switch', () => {
  it('relabels the filter panel, whose keys stay the same', () => {
    const { el, api } = grid({ filterPanel: true });
    const labels = () =>
      [
        ...el.querySelectorAll(
          '.st-filter-section[data-st-col-id="ok"] .st-filter-value .st-filter-value-label',
        ),
      ].map((l) => l.textContent);
    expect(labels()).toEqual(['No', 'Yes', '(Blank)']);
    api.updateOptions({ localeText: NL });
    expect(labels()).toEqual(['Ja', 'Nee', '(Leeg)']);
  });

  it('relabels the group rows right after the switch', () => {
    const { el, api } = grid({
      columnDefs: [{ field: 'n' }, { field: 'ok', ...booleanColumn<Flag>(), rowGroup: true }],
    });
    api.updateOptions({ localeText: NL });
    const cells = [
      ...el.querySelectorAll(
        '.st-row-tree-group [data-st-col-id="__st_auto_group__"] .st-tree-content',
      ),
    ].map((c) => c.textContent?.trim());
    expect(cells).toEqual(expect.arrayContaining(['Ja', 'Nee', '(Leeg)']));
    expect(cells).not.toContain('Yes');
  });

  it('relabels the floating summary of a column without a floating control', () => {
    const { el, api } = grid({
      columnDefs: [
        { field: 'n', filter: 'text', floatingFilter: true },
        { field: 'ok', ...booleanColumn<Flag>(), floatingFilter: false },
      ],
    });
    api.setColumnFilter('ok', { filterType: 'set', values: ['Yes'] });
    const chip = () => el.querySelector('.st-floating-summary-text')?.textContent;
    expect(chip()).toBe('Yes');
    api.updateOptions({ localeText: NL });
    expect(chip()).toBe('Ja');
  });
});
