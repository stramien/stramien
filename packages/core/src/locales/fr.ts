import { plural as basePlural, type CompleteLocaleText } from '../i18n/locale-text.js';

// French uses the singular for 0 and 1
const plural = (singular: string, pluralForm: string, countKey = 'count') =>
  basePlural(singular, pluralForm, countKey, ['0', '1']);

// French typography: a non-breaking space before ":" and inside « »
const NBSP = ' ';

/** French (Français). */
export const fr: CompleteLocaleText = {
  localeCode: 'fr',
  // Grid
  gridLabel: 'Tableau de données',
  loading: 'Chargement…',
  retry: 'Réessayer',
  noRows: 'Aucune ligne à afficher',
  noMatchingRows: 'Aucune ligne correspondante',
  loadError: 'Échec du chargement des lignes depuis le serveur',
  summaryLabel: 'Récapitulatif',

  // Toolbar
  searchPlaceholder: 'Rechercher dans toutes les colonnes…',
  searchLabel: 'Rechercher dans toutes les colonnes',
  clearSearch: 'Effacer la recherche',
  clearFilters: 'Effacer les filtres',
  columns: 'Colonnes',
  exportCsv: 'Exporter en CSV',
  exportExcel: 'Exporter en Excel',
  exportDone: plural(
    '{count} ligne exportée vers {fileName}',
    '{count} lignes exportées vers {fileName}',
  ),
  exportFailed: 'Échec de l’export',
  expandAll: 'Tout développer',
  collapseAll: 'Tout réduire',
  rowCount: plural('{count} ligne', '{count} lignes'),
  rowCountFiltered: plural(
    '{filtered} sur {total} ligne',
    '{filtered} sur {total} lignes',
    'total',
  ),

  // Header
  selectAllRows: 'Sélectionner toutes les lignes',
  filterColumn: 'Filtrer {column}',
  columnActions: 'Actions de la colonne {column}',

  // Floating filters
  floatingFilterPlaceholder: 'Filtrer {column}…',
  floatingNumberFilterHint:
    'Un nombre, une comparaison (<20, <=20, >50, >=50, !=0) ou un intervalle (10-20)',
  clearColumnFilter: 'Effacer le filtre sur {column}',
  floatingSetAll: 'Tous',
  selectedCount: '{count} sélectionnés',

  // Rows and cells
  selectRow: 'Sélectionner la ligne {index}',
  expandRowDetails: 'Afficher les détails de la ligne',
  collapseRowDetails: 'Masquer les détails de la ligne',
  rowDetails: 'Détails de la ligne {id}',
  treeToggle: 'Développer ou réduire {label}',
  editCell: 'Modifier {column}',
  editNotSaved: `Modification non enregistrée${NBSP}: {error}`,
  booleanTrue: 'Oui',
  booleanFalse: 'Non',
  ratingLabel: '{rating} sur {max}',
  ratingLabelWithReviews: plural(
    '{rating} sur {max}, {count} avis',
    '{rating} sur {max}, {count} avis',
  ),
  editorInvalidNumber: 'Saisissez un nombre valide',
  cellEditorMoreValues: plural(
    '{count} autre valeur non affichée',
    '{count} autres valeurs non affichées',
  ),
  largeTextEditorHint:
    'Entrée pour enregistrer · Maj+Entrée pour une nouvelle ligne · Échap pour annuler',
  largeTextEditorCounter: '{count} / {max}',

  // Pagination
  pageSize: `Taille de page${NBSP}:`,
  rowsPerPage: 'Lignes par page',
  firstPage: 'Première page',
  previousPage: 'Page précédente',
  nextPage: 'Page suivante',
  lastPage: 'Dernière page',
  pageRange: '{start}–{end} sur {total}',
  pageOf: 'Page {page} sur {total}',

  // Column chooser
  findColumn: 'Rechercher une colonne…',
  showAllColumns: 'Tout afficher',
  resetLayout: 'Réinitialiser la disposition',
  columnChooserPivotNote: 'Non disponible en mode pivot',

  // Column menu
  menuSortAscending: 'Trier par ordre croissant',
  menuSortDescending: 'Trier par ordre décroissant',
  menuClearSort: 'Effacer le tri',
  menuFilter: 'Filtrer…',
  menuClearFilter: 'Effacer le filtre',
  pinTooNarrow: 'Le tableau est trop étroit pour épingler des colonnes',
  pinLeft: 'Épingler à gauche',
  pinRight: 'Épingler à droite',
  noPin: 'Ne pas épingler',
  moveColumnLeft: 'Déplacer à gauche',
  moveColumnRight: 'Déplacer à droite',
  columnMovedTo: '{column} est maintenant la colonne {position} sur {count}',
  columnResizedTo: '{column} fait maintenant {width} pixels de large',
  autoSizeColumn: 'Ajuster la largeur',
  fitAllColumns: 'Ajuster toutes les colonnes',
  hideColumn: 'Masquer la colonne',
  groupBy: 'Grouper par {column}',
  ungroup: 'Dégrouper {column}',
  pivotBy: 'Pivoter par {column}',
  stopPivotBy: 'Ne plus pivoter par {column}',
  leavePivotMode: 'Quitter le mode pivot',
  pivotValueHeader: '{agg} de {column}',
  pivotTotal: 'Total',
  pivotTotalOf: 'Total {column}',
  pivotAggSum: 'Somme',
  pivotAggAvg: 'Moyenne',
  pivotAggMin: 'Min',
  pivotAggMax: 'Max',
  pivotAggCount: 'Nombre',
  groupBarLabel: 'Regroupement et pivot',
  groupBarRows: 'Lignes',
  groupBarColumns: 'Colonnes',
  groupBarValues: 'Valeurs',
  groupBarPivot: 'Pivot',
  groupBarNoRows: 'Aucun regroupement',
  groupBarNoColumns: 'Aucune',
  groupBarNoValues: 'Nombre de lignes',
  groupBarAddRows: 'Grouper les lignes par…',
  groupBarAddColumns: 'Répartir les colonnes par…',
  groupBarAddValues: 'Ajouter une valeur',
  groupBarRemove: 'Retirer {column}',
  groupBarChangeAgg: `{value}${NBSP}: changer le calcul`,
  groupHiddenHint: 'Masquée tant que les lignes sont groupées par cette colonne',
  showHiddenColumns: 'Afficher les colonnes masquées',
  showColumn: `Afficher «${NBSP}{column}${NBSP}»`,

  // Filter popover
  filterTitle: `Filtre${NBSP}: {column}`,
  filterContains: 'Contient',
  filterNotContains: 'Ne contient pas',
  filterEquals: 'Égal à',
  filterTextNotEqual: 'Différent de',
  filterNotEqual: 'Différent de',
  filterStartsWith: 'Commence par',
  filterEndsWith: 'Se termine par',
  filterBlank: 'Vide',
  filterNotBlank: 'Non vide',
  filterLessThan: 'Inférieur à',
  filterLessThanOrEqual: 'Inférieur ou égal à',
  filterGreaterThan: 'Supérieur à',
  filterGreaterThanOrEqual: 'Supérieur ou égal à',
  filterInRange: 'Entre',
  rowNumberHeader: 'Numéro de ligne',
  detailColumnHeader: 'Détails de la ligne',
  findPlaceholder: 'Rechercher…',
  findLabel: 'Rechercher dans la grille',
  findPrevious: 'Résultat précédent',
  findNext: 'Résultat suivant',
  findNone: 'Aucun résultat',
  findCount: '{current} sur {total}',
  findTotal: plural('{total} résultat', '{total} résultats', 'total'),
  filterAnd: 'ET',
  filterOr: 'OU',
  filterJoinLabel: 'Combiner les conditions avec',
  filterSecondCondition: 'Deuxième condition',
  filterBefore: 'Avant',
  filterAfter: 'Après',
  filterValuePlaceholder: 'Valeur du filtre…',
  filterFromPlaceholder: 'Valeur…',
  filterToPlaceholder: 'Jusqu’à…',
  searchValues: 'Rechercher des valeurs…',
  selectAll: '(Tout sélectionner)',
  setFilterRefineSearch: 'Affinez la recherche pour voir {count} de plus',
  setFilterMoreValues: 'Plus…',
  blankValue: '(Vide)',
  clearFilter: 'Effacer',
  applyFilter: 'Appliquer',

  // Date fields in the grid's `locale`, and the time of a date filter
  dateFieldDay: 'jj',
  dateFieldMonth: 'mm',
  dateFieldYear: 'aaaa',
  dateFieldOpen: 'Choisir une date',
  dateFieldTime: 'Heure',
  dateFieldInvalid: 'Saisissez une date au format {format}',
  timeFieldInvalid: 'Saisissez une heure au format {format}',
  calendarPreviousMonth: 'Mois précédent',
  calendarNextMonth: 'Mois suivant',

  // Active filter summaries
  summaryBefore: 'avant {value}',
  summaryAfter: 'après {value}',
  summaryNotContains: `pas «${NBSP}{value}${NBSP}»`,
  summaryFiltered: 'Filtré',

  // Filter panel and layouts
  filterPanelTitle: 'Filtres',
  filterPanelClear: 'Tout effacer',
  filterPanelClearOne: 'Effacer',
  filterPanelClose: 'Fermer les filtres',
  filterPanelCollapse: 'Replier les filtres',
  filterPanelToggle: 'Filtres',
  filterPanelToggleActive: 'Filtres ({count})',
  filterPanelShowMore: plural('Afficher {count} de plus', 'Afficher {count} de plus'),
  filterPanelShowLess: 'Afficher moins',
  filterPanelShowRows: plural('Afficher {count} ligne', 'Afficher {count} lignes'),
  filterPanelMin: 'Min',
  filterPanelMax: 'Max',
  filterPanelFrom: 'Du',
  filterPanelTo: 'Au',
  filterPanelContains: 'Contient…',
  filterPanelCustom: 'Filtre personnalisé',
  layoutToggle: 'Affichage',
  layoutTable: 'Tableau',
  layoutList: 'Liste',
  layoutGallery: 'Galerie',

  // Card layout
  cardSortBy: 'Trier par',
  cardSortNone: 'Aucun',
  cardSortAscending: 'Croissant, passer en décroissant',
  cardSortDescending: 'Décroissant, passer en croissant',

  // Row dragging
  rowDragHandle: 'Faire glisser pour déplacer la ligne',
  rowDragBlocked: 'Retirez le tri, les filtres et le regroupement pour déplacer des lignes',
  rowMoved: 'Ligne déplacée en position {position} sur {count}',

  // Selected cells summary bar
  selectionSum: 'Somme',
  selectionAvg: 'Moy.',
  selectionMin: 'Min',
  selectionMax: 'Max',
  selectionCount: 'Nombre',

  // Column insights
  insightsValues: plural('{count} valeur', '{count} valeurs'),
  insightsDistinct: '{count} distinctes',
  insightsEmpty: '{count} vides',
  insightsMin: 'Min',
  insightsMax: 'Max',
  insightsAvg: 'Moy.',
  insightsFiltered: 'Dans les lignes filtrées',
  insightsLabel: 'Résumé de la colonne',

  // Context menu
  contextMenu: 'Actions de la cellule',
  contextMenuCopy: 'Copier',
  contextMenuCopyWithHeaders: 'Copier avec les en-têtes',
  contextMenuExportCsv: 'Exporter toutes les lignes en CSV',
  contextMenuExportExcel: 'Exporter toutes les lignes vers Excel',
  contextMenuExportSelectedCsv: 'Exporter les lignes sélectionnées en CSV',
  contextMenuExportSelectedExcel: 'Exporter les lignes sélectionnées vers Excel',

  // Screen reader announcements
  copied: 'Copié dans le presse-papiers',
  copyFailed: 'Échec de la copie dans le presse-papiers',
  searchMatched: plural(
    `Recherche «${NBSP}{query}${NBSP}»${NBSP}: {count} ligne trouvée`,
    `Recherche «${NBSP}{query}${NBSP}»${NBSP}: {count} lignes trouvées`,
  ),
  searchCleared: plural(
    'Recherche effacée, {count} ligne affichée',
    'Recherche effacée, {count} lignes affichées',
  ),
  filterUpdated: plural(
    'Filtre mis à jour, {count} ligne correspondante',
    'Filtre mis à jour, {count} lignes correspondantes',
  ),
  filtersCleared: plural(
    'Tous les filtres effacés, {count} ligne affichée',
    'Tous les filtres effacés, {count} lignes affichées',
  ),
  sortedBy: plural(
    'Trié par {column}, {direction}, {count} ligne',
    'Trié par {column}, {direction}, {count} lignes',
  ),
  sortAscending: 'ordre croissant',
  sortDescending: 'ordre décroissant',
  sortCleared: 'Tri sur {column} supprimé',
  nodeExpanded: '{label} développé',
  nodeCollapsed: '{label} réduit',
  pastedCells: plural('{count} cellule collée', '{count} cellules collées'),
  pastedCellsSkipped: plural(
    '{count} cellule collée, {skipped} ignorée(s)',
    '{count} cellules collées, {skipped} ignorée(s)',
  ),
  filledCells: plural('{count} cellule remplie', '{count} cellules remplies'),
  filledCellsSkipped: plural(
    '{count} cellule remplie, {skipped} ignorée(s)',
    '{count} cellules remplies, {skipped} ignorée(s)',
  ),
  fillHandle: 'Poignée de recopie : faites glisser pour remplir d’autres cellules',
  cellsSelected: '{rows} × {columns} cellules sélectionnées',
  expandedAll: 'Toutes les branches développées',
  collapsedAll: 'Toutes les branches réduites',
};
