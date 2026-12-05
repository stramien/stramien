import { type CompleteLocaleText, plural } from '../i18n/locale-text.js';

/** German (Deutsch). */
export const de: CompleteLocaleText = {
  localeCode: 'de',
  // Grid
  gridLabel: 'Datentabelle',
  loading: 'Wird geladen…',
  retry: 'Erneut versuchen',
  noRows: 'Keine Zeilen vorhanden',
  noMatchingRows: 'Keine passenden Zeilen gefunden',
  loadError: 'Zeilen konnten nicht vom Server geladen werden',
  summaryLabel: 'Zusammenfassung',

  // Toolbar
  searchPlaceholder: 'Alle Spalten durchsuchen…',
  searchLabel: 'Alle Spalten durchsuchen',
  clearSearch: 'Suche löschen',
  clearFilters: 'Filter zurücksetzen',
  columns: 'Spalten',
  exportCsv: 'CSV exportieren',
  exportExcel: 'Excel exportieren',
  expandAll: 'Alle aufklappen',
  collapseAll: 'Alle zuklappen',
  rowCount: plural('{count} Zeile', '{count} Zeilen'),
  rowCountFiltered: plural(
    '{filtered} von {total} Zeile',
    '{filtered} von {total} Zeilen',
    'total',
  ),

  // Header
  selectAllRows: 'Alle Zeilen auswählen',
  filterColumn: '{column} filtern',
  columnActions: 'Spaltenaktionen für {column}',

  // Floating filters
  floatingFilterPlaceholder: '{column} filtern…',
  floatingNumberFilterHint:
    'Eine Zahl, ein Vergleich (<20, <=20, >50, >=50, !=0) oder ein Bereich (10-20)',
  clearColumnFilter: 'Filter für {column} entfernen',
  floatingSetAll: 'Alle',
  selectedCount: '{count} ausgewählt',

  // Rows and cells
  selectRow: 'Zeile {index} auswählen',
  expandRowDetails: 'Zeilendetails aufklappen',
  collapseRowDetails: 'Zeilendetails zuklappen',
  rowDetails: 'Details zu Zeile {id}',
  treeToggle: '{label} auf- oder zuklappen',
  editCell: '{column} bearbeiten',
  editNotSaved: 'Änderung nicht gespeichert: {error}',

  // Pagination
  pageSize: 'Seitengröße:',
  rowsPerPage: 'Zeilen pro Seite',
  firstPage: 'Erste Seite',
  previousPage: 'Vorherige Seite',
  nextPage: 'Nächste Seite',
  lastPage: 'Letzte Seite',
  pageRange: '{start}–{end} von {total}',
  pageOf: 'Seite {page} von {total}',

  // Column chooser
  findColumn: 'Spalte suchen…',
  showAllColumns: 'Alle anzeigen',
  resetLayout: 'Layout zurücksetzen',

  // Column menu
  pinTooNarrow: 'Die Tabelle ist zu schmal, um Spalten zu fixieren',
  pinLeft: 'Links fixieren',
  pinRight: 'Rechts fixieren',
  noPin: 'Nicht fixieren',
  moveColumnLeft: 'Nach links verschieben',
  moveColumnRight: 'Nach rechts verschieben',
  columnMovedTo: '{column} ist jetzt Spalte {position} von {count}',
  autoSizeColumn: 'Spaltenbreite anpassen',
  fitAllColumns: 'Alle Spalten einpassen',
  hideColumn: 'Spalte ausblenden',
  groupBy: 'Nach {column} gruppieren',
  ungroup: 'Gruppierung nach {column} aufheben',
  pivotBy: 'Pivot nach {column}',
  stopPivotBy: 'Pivot nach {column} aufheben',
  leavePivotMode: 'Pivot-Modus verlassen',
  pivotValueHeader: '{agg} von {column}',
  pivotTotal: 'Gesamt',
  pivotTotalOf: 'Gesamt {column}',
  pivotAggSum: 'Summe',
  pivotAggAvg: 'Mittelwert',
  pivotAggMin: 'Min',
  pivotAggMax: 'Max',
  pivotAggCount: 'Anzahl',
  groupHiddenHint: 'Ausgeblendet, solange die Zeilen nach dieser Spalte gruppiert sind',
  showHiddenColumns: 'Ausgeblendete Spalten anzeigen',
  showColumn: '„{column}“ anzeigen',

  // Filter popover
  filterTitle: 'Filter: {column}',
  filterContains: 'Enthält',
  filterNotContains: 'Enthält nicht',
  filterEquals: 'Ist gleich',
  filterTextNotEqual: 'Ist ungleich',
  filterNotEqual: 'Ungleich',
  filterStartsWith: 'Beginnt mit',
  filterEndsWith: 'Endet mit',
  filterBlank: 'Leer',
  filterNotBlank: 'Nicht leer',
  filterLessThan: 'Kleiner als',
  filterLessThanOrEqual: 'Kleiner oder gleich',
  filterGreaterThan: 'Größer als',
  filterGreaterThanOrEqual: 'Größer oder gleich',
  filterInRange: 'Zwischen',
  rowNumberHeader: 'Zeilennummer',
  findPlaceholder: 'Suchen…',
  findLabel: 'In Tabelle suchen',
  findPrevious: 'Vorheriger Treffer',
  findNext: 'Nächster Treffer',
  findNone: 'Keine Treffer',
  findCount: '{current} von {total}',
  findTotal: plural('{total} Treffer', '{total} Treffer', 'total'),
  filterAnd: 'UND',
  filterOr: 'ODER',
  filterJoinLabel: 'Bedingungen verknüpfen mit',
  filterSecondCondition: 'Zweite Bedingung',
  filterBefore: 'Vor',
  filterAfter: 'Nach',
  filterValuePlaceholder: 'Filterwert…',
  filterFromPlaceholder: 'Wert…',
  filterToPlaceholder: 'Bis Wert…',
  searchValues: 'Werte suchen…',
  selectAll: '(Alle auswählen)',
  blankValue: '(Leer)',
  clearFilter: 'Zurücksetzen',
  applyFilter: 'Anwenden',

  // Active filter summaries
  summaryBefore: 'vor {value}',
  summaryAfter: 'nach {value}',
  summaryNotContains: 'nicht „{value}“',
  summaryFiltered: 'Gefiltert',

  // Filter panel and layouts
  filterPanelTitle: 'Filter',
  filterPanelClear: 'Alle entfernen',
  filterPanelClearOne: 'Entfernen',
  filterPanelClose: 'Filter schließen',
  filterPanelToggle: 'Filter',
  filterPanelToggleActive: 'Filter ({count})',
  filterPanelShowMore: plural('{count} weitere anzeigen', '{count} weitere anzeigen'),
  filterPanelShowLess: 'Weniger anzeigen',
  filterPanelMin: 'Min.',
  filterPanelMax: 'Max.',
  filterPanelFrom: 'Von',
  filterPanelTo: 'Bis',
  filterPanelContains: 'Enthält…',
  filterPanelCustom: 'Eigener Filter',
  layoutToggle: 'Ansicht',
  layoutTable: 'Tabelle',
  layoutList: 'Liste',
  layoutGallery: 'Galerie',

  // Card layout
  cardSortBy: 'Sortieren nach',
  cardSortNone: 'Keine',
  cardSortAscending: 'Aufsteigend, zu absteigend wechseln',
  cardSortDescending: 'Absteigend, zu aufsteigend wechseln',

  // Row dragging
  rowDragHandle: 'Ziehen, um die Zeile zu verschieben',
  rowDragBlocked: 'Sortierung, Filter und Gruppierung entfernen, um Zeilen zu verschieben',
  rowMoved: 'Zeile an Position {position} von {count} verschoben',

  // Selected cells summary bar
  selectionSum: 'Summe',
  selectionAvg: 'Ø',
  selectionMin: 'Min.',
  selectionMax: 'Max.',
  selectionCount: 'Anzahl',

  // Column insights
  insightsValues: plural('{count} Wert', '{count} Werte'),
  insightsDistinct: '{count} verschiedene',
  insightsEmpty: '{count} leer',
  insightsMin: 'Min.',
  insightsMax: 'Max.',
  insightsAvg: 'Ø',
  insightsFiltered: 'In den gefilterten Zeilen',
  insightsLabel: 'Spaltenübersicht',

  // Context menu
  contextMenu: 'Zellaktionen',
  contextMenuCopy: 'Kopieren',
  contextMenuCopyWithHeaders: 'Mit Spaltenüberschriften kopieren',
  contextMenuExportCsv: 'CSV exportieren',
  contextMenuExportExcel: 'Excel exportieren',

  // Screen reader announcements
  copied: 'In die Zwischenablage kopiert',
  copyFailed: 'Kopieren in die Zwischenablage fehlgeschlagen',
  searchMatched: plural(
    'Suche „{query}“: {count} Zeile gefunden',
    'Suche „{query}“: {count} Zeilen gefunden',
  ),
  searchCleared: plural(
    'Suche gelöscht, {count} Zeile angezeigt',
    'Suche gelöscht, {count} Zeilen angezeigt',
  ),
  filterUpdated: plural(
    'Filter aktualisiert, {count} passende Zeile',
    'Filter aktualisiert, {count} passende Zeilen',
  ),
  filtersCleared: plural(
    'Alle Filter zurückgesetzt, {count} Zeile angezeigt',
    'Alle Filter zurückgesetzt, {count} Zeilen angezeigt',
  ),
  sortedBy: plural(
    'Sortiert nach {column}, {direction}, {count} Zeile',
    'Sortiert nach {column}, {direction}, {count} Zeilen',
  ),
  sortAscending: 'aufsteigend',
  sortDescending: 'absteigend',
  sortCleared: 'Sortierung nach {column} aufgehoben',
  nodeExpanded: '{label} aufgeklappt',
  nodeCollapsed: '{label} zugeklappt',
  pastedCells: plural('{count} Zelle eingefügt', '{count} Zellen eingefügt'),
  pastedCellsSkipped: plural(
    '{count} Zelle eingefügt, {skipped} übersprungen',
    '{count} Zellen eingefügt, {skipped} übersprungen',
  ),
  filledCells: plural('{count} Zelle ausgefüllt', '{count} Zellen ausgefüllt'),
  filledCellsSkipped: plural(
    '{count} Zelle ausgefüllt, {skipped} übersprungen',
    '{count} Zellen ausgefüllt, {skipped} übersprungen',
  ),
  fillHandle: 'Ausfüllkästchen: ziehen, um weitere Zellen zu füllen',
  cellsSelected: '{rows} × {columns} Zellen ausgewählt',
  expandedAll: 'Alle Zweige aufgeklappt',
  collapsedAll: 'Alle Zweige zugeklappt',
};
