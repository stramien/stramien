import { type CompleteLocaleText, plural } from '../i18n/locale-text.js';

/** Dutch (Nederlands). */
export const nl: CompleteLocaleText = {
  localeCode: 'nl',
  // Grid
  gridLabel: 'Gegevenstabel',
  loading: 'Laden…',
  retry: 'Opnieuw proberen',
  noRows: 'Geen rijen om weer te geven',
  noMatchingRows: 'Geen overeenkomende rijen gevonden',
  loadError: 'Rijen laden van de server is mislukt',
  summaryLabel: 'Samenvatting',

  // Toolbar
  searchPlaceholder: 'Zoeken in alle kolommen…',
  searchLabel: 'Zoeken in alle kolommen',
  clearSearch: 'Zoekopdracht wissen',
  clearFilters: 'Filters wissen',
  columns: 'Kolommen',
  exportCsv: 'CSV exporteren',
  exportExcel: 'Excel exporteren',
  expandAll: 'Alles uitklappen',
  collapseAll: 'Alles inklappen',
  rowCount: plural('{count} rij', '{count} rijen'),
  rowCountFiltered: plural('{filtered} van {total} rij', '{filtered} van {total} rijen', 'total'),

  // Header
  selectAllRows: 'Alle rijen selecteren',
  filterColumn: 'Filteren op {column}',
  columnActions: 'Kolomacties voor {column}',

  // Floating filters
  floatingFilterPlaceholder: 'Filter {column}…',
  floatingNumberFilterHint:
    'Een getal, een vergelijking (<20, <=20, >50, >=50, !=0) of een bereik (10-20)',
  clearColumnFilter: 'Filter op {column} wissen',
  floatingSetAll: 'Alle',
  selectedCount: '{count} geselecteerd',

  // Rows and cells
  selectRow: 'Rij {index} selecteren',
  expandRowDetails: 'Rijdetails uitklappen',
  collapseRowDetails: 'Rijdetails inklappen',
  rowDetails: 'Details van rij {id}',
  treeToggle: '{label} in- of uitklappen',
  editCell: '{column} bewerken',
  editNotSaved: 'Wijziging niet opgeslagen: {error}',

  // Pagination
  pageSize: 'Paginagrootte:',
  rowsPerPage: 'Rijen per pagina',
  firstPage: 'Eerste pagina',
  previousPage: 'Vorige pagina',
  nextPage: 'Volgende pagina',
  lastPage: 'Laatste pagina',
  pageRange: '{start}–{end} van {total}',
  pageOf: 'Pagina {page} van {total}',

  // Column chooser
  findColumn: 'Kolom zoeken…',
  showAllColumns: 'Alles tonen',
  resetLayout: 'Indeling herstellen',

  // Column menu
  pinTooNarrow: 'De tabel is te smal om kolommen vast te zetten',
  pinLeft: 'Links vastzetten',
  pinRight: 'Rechts vastzetten',
  noPin: 'Niet vastzetten',
  moveColumnLeft: 'Naar links',
  moveColumnRight: 'Naar rechts',
  columnMovedTo: '{column} staat nu in kolom {position} van {count}',
  autoSizeColumn: 'Kolombreedte aanpassen',
  fitAllColumns: 'Alle kolommen passend maken',
  hideColumn: 'Kolom verbergen',
  groupBy: 'Groeperen op {column}',
  ungroup: 'Groepering op {column} opheffen',
  pivotBy: 'Draaien op {column}',
  stopPivotBy: 'Niet meer draaien op {column}',
  leavePivotMode: 'Draaitabel sluiten',
  pivotValueHeader: '{agg} van {column}',
  pivotTotal: 'Totaal',
  pivotTotalOf: 'Totaal {column}',
  pivotAggSum: 'Som',
  pivotAggAvg: 'Gemiddelde',
  pivotAggMin: 'Min',
  pivotAggMax: 'Max',
  pivotAggCount: 'Aantal',
  groupHiddenHint: 'Verborgen zolang de rijen op deze kolom zijn gegroepeerd',
  showHiddenColumns: 'Verborgen kolommen tonen',
  showColumn: '"{column}" tonen',

  // Filter popover
  filterTitle: 'Filter: {column}',
  filterContains: 'Bevat',
  filterNotContains: 'Bevat niet',
  filterEquals: 'Is gelijk aan',
  filterTextNotEqual: 'Is niet gelijk aan',
  filterNotEqual: 'Niet gelijk aan',
  filterStartsWith: 'Begint met',
  filterEndsWith: 'Eindigt op',
  filterBlank: 'Leeg',
  filterNotBlank: 'Niet leeg',
  filterLessThan: 'Kleiner dan',
  filterLessThanOrEqual: 'Kleiner dan of gelijk aan',
  filterGreaterThan: 'Groter dan',
  filterGreaterThanOrEqual: 'Groter dan of gelijk aan',
  filterInRange: 'Tussen',
  rowNumberHeader: 'Rijnummer',
  findPlaceholder: 'Zoeken…',
  findLabel: 'Zoeken in tabel',
  findPrevious: 'Vorige treffer',
  findNext: 'Volgende treffer',
  findNone: 'Geen treffers',
  findCount: '{current} van {total}',
  findTotal: plural('{total} treffer', '{total} treffers', 'total'),
  filterAnd: 'EN',
  filterOr: 'OF',
  filterJoinLabel: 'Combineer de voorwaarden met',
  filterSecondCondition: 'Tweede voorwaarde',
  filterBefore: 'Vóór',
  filterAfter: 'Na',
  filterValuePlaceholder: 'Filterwaarde…',
  filterFromPlaceholder: 'Waarde…',
  filterToPlaceholder: 'Tot waarde…',
  searchValues: 'Waarden zoeken…',
  selectAll: '(Alles selecteren)',
  blankValue: '(Leeg)',
  clearFilter: 'Wissen',
  applyFilter: 'Toepassen',

  // Active filter summaries
  summaryBefore: 'vóór {value}',
  summaryAfter: 'na {value}',
  summaryNotContains: 'niet “{value}”',
  summaryFiltered: 'Gefilterd',

  // Filter panel and layouts
  filterPanelTitle: 'Filters',
  filterPanelClear: 'Alles wissen',
  filterPanelClearOne: 'Wissen',
  filterPanelClose: 'Filters sluiten',
  filterPanelToggle: 'Filters',
  filterPanelToggleActive: 'Filters ({count})',
  filterPanelShowMore: plural('Nog {count} tonen', 'Nog {count} tonen'),
  filterPanelShowLess: 'Minder tonen',
  filterPanelMin: 'Min',
  filterPanelMax: 'Max',
  filterPanelFrom: 'Van',
  filterPanelTo: 'Tot',
  filterPanelContains: 'Bevat…',
  filterPanelCustom: 'Eigen filter',
  layoutToggle: 'Weergave',
  layoutTable: 'Tabel',
  layoutList: 'Lijst',
  layoutGallery: 'Galerij',

  // Card layout
  cardSortBy: 'Sorteren op',
  cardSortNone: 'Geen',
  cardSortAscending: 'Oplopend, wissel naar aflopend',
  cardSortDescending: 'Aflopend, wissel naar oplopend',

  // Row dragging
  rowDragHandle: 'Sleep om de rij te verplaatsen',
  rowDragBlocked: 'Wis sortering, filters en groepering om rijen te verplaatsen',
  rowMoved: 'Rij verplaatst naar positie {position} van {count}',

  // Selected cells summary bar
  selectionSum: 'Som',
  selectionAvg: 'Gem.',
  selectionMin: 'Min',
  selectionMax: 'Max',
  selectionCount: 'Aantal',

  // Column insights
  insightsValues: plural('{count} waarde', '{count} waarden'),
  insightsDistinct: '{count} verschillend',
  insightsEmpty: '{count} leeg',
  insightsMin: 'Min',
  insightsMax: 'Max',
  insightsAvg: 'Gem.',
  insightsFiltered: 'In de gefilterde rijen',
  insightsLabel: 'Kolomoverzicht',

  // Context menu
  contextMenu: 'Celacties',
  contextMenuCopy: 'Kopiëren',
  contextMenuCopyWithHeaders: 'Kopiëren met kolomnamen',
  contextMenuExportCsv: 'CSV exporteren',
  contextMenuExportExcel: 'Excel exporteren',

  // Screen reader announcements
  copied: 'Gekopieerd naar het klembord',
  copyFailed: 'Kopiëren naar het klembord mislukt',
  searchMatched: plural(
    'Zoekopdracht "{query}": {count} rij gevonden',
    'Zoekopdracht "{query}": {count} rijen gevonden',
  ),
  searchCleared: plural(
    'Zoekopdracht gewist, {count} rij zichtbaar',
    'Zoekopdracht gewist, {count} rijen zichtbaar',
  ),
  filterUpdated: plural(
    'Filter bijgewerkt, {count} overeenkomende rij',
    'Filter bijgewerkt, {count} overeenkomende rijen',
  ),
  filtersCleared: plural(
    'Alle filters gewist, {count} rij zichtbaar',
    'Alle filters gewist, {count} rijen zichtbaar',
  ),
  sortedBy: plural(
    'Gesorteerd op {column}, {direction}, {count} rij',
    'Gesorteerd op {column}, {direction}, {count} rijen',
  ),
  sortAscending: 'oplopend',
  sortDescending: 'aflopend',
  sortCleared: 'Sortering op {column} opgeheven',
  nodeExpanded: '{label} uitgeklapt',
  nodeCollapsed: '{label} ingeklapt',
  pastedCells: plural('{count} cel geplakt', '{count} cellen geplakt'),
  pastedCellsSkipped: plural(
    '{count} cel geplakt, {skipped} overgeslagen',
    '{count} cellen geplakt, {skipped} overgeslagen',
  ),
  cellsSelected: '{rows} bij {columns} cellen geselecteerd',
  expandedAll: 'Alle takken uitgeklapt',
  collapsedAll: 'Alle takken ingeklapt',
};
