import { afterEach, describe, expect, it } from 'vitest';
import { OPTION_EFFECT } from '../src/core/st-grid.js';
import {
  booleanColumn,
  createGrid,
  DEFAULT_LOCALE_TEXT,
  formatLocaleText,
  type GridOptions,
  type LocaleText,
} from '../src/index.js';

interface Row {
  id: string;
  name: string;
  team: string | null;
  score: number;
}

const ROWS: Row[] = [
  { id: '1', name: 'Anna', team: 'Red', score: 10 },
  { id: '2', name: 'Bram', team: null, score: 20 },
  { id: '3', name: 'Cees', team: 'Blue', score: 30 },
];

const NL: LocaleText = {
  columns: 'Kolommen',
  exportCsv: 'CSV exporteren',
  clearFilters: 'Filters wissen',
  rowCount: '{count} rijen',
  rowCountFiltered: '{filtered} van {total} rijen',
  searchPlaceholder: 'Zoeken…',
  filterColumn: 'Filter {column}',
  columnActions: 'Acties voor {column}',
  filterTitle: 'Filter: {column}',
  filterContains: 'Bevat',
  applyFilter: 'Toepassen',
  blankValue: '(Leeg)',
  selectAll: '(Alles)',
  pageOf: 'Pagina {page} van {total}',
  firstPage: 'Eerste pagina',
  sortedBy: 'Gesorteerd op {column}, {direction}, {count} rijen',
  sortAscending: 'oplopend',
  hideColumn: 'Kolom verbergen',
  floatingSetAll: 'Alle',
};

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: ROWS,
    columnDefs: [
      { field: 'name', headerName: 'Naam', sortable: true, filter: 'text' },
      { field: 'team', headerName: 'Team', filter: 'set', floatingFilter: true },
      { field: 'score', headerName: 'Score' },
    ],
    getRowId: ({ data }) => data.id,
    globalSearch: true,
    columnChooser: true,
    csvExport: true,
    pagination: true,
    paginationPageSize: 2,
    ...options,
  });
  const text = (sel: string) => el.querySelector<HTMLElement>(sel)?.textContent ?? null;
  const live = () => text('.st-sr-only[role="status"]');
  return { el, api, text, live };
}

describe('formatLocaleText', () => {
  it('fills placeholders and leaves unknown ones', () => {
    expect(formatLocaleText('{a} of {b} ({c})', { a: 1, b: 'two' })).toBe('1 of two ({c})');
    expect(formatLocaleText('no params')).toBe('no params');
  });
});

describe('localeText', () => {
  it('uses English by default', () => {
    const { el, text } = setup();
    expect(text('.st-column-chooser-btn')).toBe(DEFAULT_LOCALE_TEXT.columns);
    expect(text('.st-result-count')).toBe('3 rows');
    expect(el.querySelector<HTMLInputElement>('.st-search-input')!.placeholder).toBe(
      'Search all columns…',
    );
  });

  it('translates the toolbar, header, pagination and announcements', () => {
    const { el, api, text, live } = setup({ localeText: NL });
    expect(text('.st-column-chooser-btn')).toBe('Kolommen');
    expect(text('.st-export-csv-btn')).toBe('CSV exporteren');
    expect(text('.st-result-count')).toBe('3 rijen');
    expect(el.querySelector<HTMLInputElement>('.st-search-input')!.placeholder).toBe('Zoeken…');
    expect(el.querySelector('.st-menu-btn')!.getAttribute('aria-label')).toBe('Acties voor Naam');
    expect(el.querySelector('[aria-label="Eerste pagina"]')).toBeTruthy();
    expect(el.textContent).toContain('Pagina 1 van 2');

    el.querySelector<HTMLButtonElement>('.st-header-sort-btn')!.click();
    expect(live()).toBe('Gesorteerd op Naam, oplopend, 3 rijen');

    api.setQuickFilter('Anna');
    expect(text('.st-result-count')).toBe('1 van 3 rijen');
    expect(text('.st-clear-filters-btn')).toBe('Filters wissen');
  });

  it('accepts function values (e.g. for plurals)', () => {
    const { text } = setup({
      localeText: { rowCount: ({ count }) => (count === '1' ? '1 row' : `${count} rows!`) },
    });
    expect(text('.st-result-count')).toBe('3 rows!');
  });

  it('translates the filter popover and the blank label, keeping the filter model key', () => {
    const { el, api } = setup({ localeText: NL });
    el.querySelector<HTMLButtonElement>('.st-filter-btn')!.click();
    const popover = el.querySelector<HTMLElement>('.st-popover')!;
    expect(popover.textContent).toContain('Filter: Naam');
    expect([...popover.querySelectorAll('option')].map((o) => o.textContent)).toContain('Bevat');
    expect(popover.textContent).toContain('Toepassen');

    // Set filter on Team: "(Leeg)" is shown, the model keeps "(Blank)"
    el.querySelectorAll<HTMLButtonElement>('.st-filter-btn')[1]!.click();
    const setPopover = el.querySelector<HTMLElement>('.st-popover')!;
    expect(setPopover.textContent).toContain('(Alles)');
    expect(setPopover.textContent).toContain('(Leeg)');
    expect(setPopover.textContent).not.toContain('(Blank)');

    api.setColumnFilter('team', { filterType: 'set', values: ['(Blank)'] });
    expect(api.getFilteredRowCount()).toBe(1);
    const floating = el.querySelector<HTMLSelectElement>('.st-floating-select')!;
    const labels = [...floating.options].map((o) => o.textContent);
    expect(labels[0]).toBe('Alle');
    expect(labels).toContain('(Leeg)');
    expect(floating.selectedOptions[0]!.textContent).toBe('(Leeg)');
  });

  it('translates the column menu', () => {
    const { el } = setup({ localeText: NL });
    el.querySelector<HTMLButtonElement>('.st-menu-btn')!.click();
    expect(el.querySelector('.st-popover')!.textContent).toContain('Kolom verbergen');
  });

  it('applies a new localeText at runtime, including the toolbar and pagination', () => {
    const { el, api, text } = setup();
    expect(text('.st-column-chooser-btn')).toBe('Columns');
    api.updateOptions({ localeText: NL });
    expect(text('.st-column-chooser-btn')).toBe('Kolommen');
    expect(text('.st-result-count')).toBe('3 rijen');
    expect(el.querySelector('[aria-label="Eerste pagina"]')).toBeTruthy();
    expect(el.querySelectorAll('.st-toolbar .st-search-input')).toHaveLength(1);
    expect(el.querySelectorAll('.st-page-btn')).toHaveLength(4);
  });

  it('translates row grouping: the blank group and the column menu items', () => {
    const { el } = setup({
      localeText: {
        blankValue: '(Leeg)',
        groupBy: 'Groeperen op {column}',
        ungroup: 'Niet groeperen op {column}',
      },
      columnDefs: [
        { field: 'name', headerName: 'Naam' },
        { field: 'team', headerName: 'Team', rowGroup: true, enableRowGroup: true },
        { field: 'score', headerName: 'Score', enableRowGroup: true },
      ],
      pagination: false,
    });
    const groupCells = [
      ...el.querySelectorAll(
        '.st-row-tree-group [data-st-col-id="__st_auto_group__"] .st-tree-content',
      ),
    ];
    expect(groupCells.map((c) => c.textContent?.trim())).toContain('(Leeg)');
    el.querySelector<HTMLButtonElement>(
      '.st-header-cell[data-st-col-id="score"] .st-menu-btn',
    )!.click();
    const menu = el.querySelector('.st-popover')!.textContent ?? '';
    expect(menu).toContain('Groeperen op Score');
    expect(menu).toContain('Niet groeperen op Team');
  });

  it('lets text-specific options win', () => {
    const { el } = setup({
      localeText: { searchPlaceholder: 'Zoeken…', gridLabel: 'Tabel', noRows: 'Geen rijen' },
      globalSearch: { placeholder: 'Eigen tekst' },
      ariaLabel: 'Mijn grid',
      rowData: [],
    });
    expect(el.querySelector<HTMLInputElement>('.st-search-input')!.placeholder).toBe('Eigen tekst');
    expect(el.querySelector('[aria-label="Mijn grid"]')).toBeTruthy();
    expect(el.textContent).toContain('Geen rijen');
  });
});

describe('a runtime localeText switch re-reads the cell text', () => {
  interface Flag {
    id: string;
    n: string;
    ok: boolean;
    team: string | null;
  }
  const FLAGS: Flag[] = [
    { id: '1', n: 'a', ok: true, team: 'Red' },
    { id: '2', n: 'b', ok: false, team: null },
    { id: '3', n: 'c', ok: true, team: 'Red' },
  ];
  const JA_NEE: LocaleText = { booleanTrue: 'Ja', booleanFalse: 'Nee', blankValue: '(Leeg)' };

  function flags(options: Partial<GridOptions<Flag>>) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    return createGrid<Flag>(el, {
      rowData: FLAGS,
      getRowId: ({ data }) => data.id,
      columnDefs: [{ field: 'n' }, { field: 'ok', ...booleanColumn<Flag>({ style: 'text' }) }],
      ...options,
    });
  }

  it('filters the quick filter again on the translated boolean labels', () => {
    const api = flags({ quickFilterText: 'ja' });
    expect(api.getDisplayedRows()).toHaveLength(0);
    api.updateOptions({ localeText: JA_NEE });
    expect(api.getDisplayedRows().map((r) => r.id)).toEqual(['1', '3']);
    api.updateOptions({ localeText: undefined });
    expect(api.getDisplayedRows()).toHaveLength(0);
  });

  it('filters again for the default icon style, whose text is the label', () => {
    const api = flags({
      columnDefs: [{ field: 'n' }, { field: 'ok', ...booleanColumn<Flag>() }],
      quickFilterText: 'nee',
    });
    expect(api.getDisplayedRows()).toHaveLength(0);
    api.updateOptions({ localeText: JA_NEE });
    expect(api.getDisplayedRows().map((r) => r.id)).toEqual(['2']);
  });

  it('counts the find matches again', () => {
    const api = flags({ find: true, findSearchValue: 'ja' });
    expect(api.findGetTotalMatches()).toBe(0);
    api.updateOptions({ localeText: JA_NEE });
    expect(api.findGetTotalMatches()).toBe(2);
  });

  it('counts find matches on the blank group key in the new language', () => {
    const api = flags({
      columnDefs: [{ field: 'n' }, { field: 'team', rowGroup: true }],
      find: true,
      findSearchValue: 'leeg',
    });
    expect(api.findGetTotalMatches()).toBe(0);
    api.updateOptions({ localeText: JA_NEE });
    expect(api.findGetTotalMatches()).toBe(1);
  });

  it('classifies localeText as an option that runs the row pipeline again', () => {
    expect(OPTION_EFFECT.localeText).toBe('recompute');
  });
});
