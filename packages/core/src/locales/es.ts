import { type CompleteLocaleText, plural } from '../i18n/locale-text.js';

/** Spanish (Español). */
export const es: CompleteLocaleText = {
  localeCode: 'es',
  // Grid
  gridLabel: 'Tabla de datos',
  loading: 'Cargando…',
  retry: 'Reintentar',
  noRows: 'No hay filas para mostrar',
  noMatchingRows: 'No se encontraron filas coincidentes',
  loadError: 'No se pudieron cargar las filas del servidor',
  summaryLabel: 'Resumen',

  // Toolbar
  searchPlaceholder: 'Buscar en todas las columnas…',
  searchLabel: 'Buscar en todas las columnas',
  clearSearch: 'Borrar búsqueda',
  clearFilters: 'Borrar filtros',
  columns: 'Columnas',
  exportCsv: 'Exportar CSV',
  exportExcel: 'Exportar Excel',
  expandAll: 'Expandir todo',
  collapseAll: 'Contraer todo',
  rowCount: plural('{count} fila', '{count} filas'),
  rowCountFiltered: plural('{filtered} de {total} fila', '{filtered} de {total} filas', 'total'),

  // Header
  selectAllRows: 'Seleccionar todas las filas',
  filterColumn: 'Filtrar {column}',
  columnActions: 'Acciones de la columna {column}',

  // Floating filters
  floatingFilterPlaceholder: 'Filtrar {column}…',
  floatingNumberFilterHint:
    'Un número, una comparación (<20, <=20, >50, >=50, !=0) o un rango (10-20)',
  clearColumnFilter: 'Borrar filtro de {column}',
  floatingSetAll: 'Todos',
  selectedCount: '{count} seleccionados',

  // Rows and cells
  selectRow: 'Seleccionar fila {index}',
  expandRowDetails: 'Mostrar detalles de la fila',
  collapseRowDetails: 'Ocultar detalles de la fila',
  rowDetails: 'Detalles de la fila {id}',
  treeToggle: 'Expandir o contraer {label}',
  editCell: 'Editar {column}',
  editNotSaved: 'Cambio no guardado: {error}',

  // Pagination
  pageSize: 'Tamaño de página:',
  rowsPerPage: 'Filas por página',
  firstPage: 'Primera página',
  previousPage: 'Página anterior',
  nextPage: 'Página siguiente',
  lastPage: 'Última página',
  pageRange: '{start}–{end} de {total}',
  pageOf: 'Página {page} de {total}',

  // Column chooser
  findColumn: 'Buscar columna…',
  showAllColumns: 'Mostrar todas',
  resetLayout: 'Restablecer diseño',

  // Column menu
  pinTooNarrow: 'La tabla es demasiado estrecha para fijar columnas',
  pinLeft: 'Fijar a la izquierda',
  pinRight: 'Fijar a la derecha',
  noPin: 'No fijar',
  moveColumnLeft: 'Mover a la izquierda',
  moveColumnRight: 'Mover a la derecha',
  columnMovedTo: '{column} es ahora la columna {position} de {count}',
  autoSizeColumn: 'Ajustar ancho',
  fitAllColumns: 'Ajustar todas las columnas',
  hideColumn: 'Ocultar columna',
  groupBy: 'Agrupar por {column}',
  ungroup: 'Desagrupar {column}',
  pivotBy: 'Pivotar por {column}',
  stopPivotBy: 'Dejar de pivotar por {column}',
  leavePivotMode: 'Salir del modo pivote',
  pivotValueHeader: '{agg} de {column}',
  pivotTotal: 'Total',
  pivotTotalOf: 'Total {column}',
  pivotAggSum: 'Suma',
  pivotAggAvg: 'Promedio',
  pivotAggMin: 'Mín',
  pivotAggMax: 'Máx',
  pivotAggCount: 'Recuento',
  groupHiddenHint: 'Oculta mientras las filas estén agrupadas por esta columna',
  showHiddenColumns: 'Mostrar columnas ocultas',
  showColumn: 'Mostrar «{column}»',

  // Filter popover
  filterTitle: 'Filtro: {column}',
  filterContains: 'Contiene',
  filterNotContains: 'No contiene',
  filterEquals: 'Es igual a',
  filterTextNotEqual: 'No es igual a',
  filterNotEqual: 'Distinto de',
  filterStartsWith: 'Empieza por',
  filterEndsWith: 'Termina en',
  filterBlank: 'Vacío',
  filterNotBlank: 'No vacío',
  filterLessThan: 'Menor que',
  filterLessThanOrEqual: 'Menor o igual que',
  filterGreaterThan: 'Mayor que',
  filterGreaterThanOrEqual: 'Mayor o igual que',
  filterInRange: 'Entre',
  rowNumberHeader: 'Número de fila',
  findPlaceholder: 'Buscar…',
  findLabel: 'Buscar en la tabla',
  findPrevious: 'Coincidencia anterior',
  findNext: 'Coincidencia siguiente',
  findNone: 'Sin coincidencias',
  findCount: '{current} de {total}',
  findTotal: plural('{total} coincidencia', '{total} coincidencias', 'total'),
  filterAnd: 'Y',
  filterOr: 'O',
  filterJoinLabel: 'Combinar las condiciones con',
  filterSecondCondition: 'Segunda condición',
  filterBefore: 'Antes de',
  filterAfter: 'Después de',
  filterValuePlaceholder: 'Valor del filtro…',
  filterFromPlaceholder: 'Valor…',
  filterToPlaceholder: 'Hasta…',
  searchValues: 'Buscar valores…',
  selectAll: '(Seleccionar todo)',
  blankValue: '(Vacío)',
  clearFilter: 'Borrar',
  applyFilter: 'Aplicar',

  // Active filter summaries
  summaryBefore: 'antes de {value}',
  summaryAfter: 'después de {value}',
  summaryNotContains: 'no «{value}»',
  summaryFiltered: 'Filtrado',

  // Filter panel and layouts
  filterPanelTitle: 'Filtros',
  filterPanelClear: 'Borrar todo',
  filterPanelClearOne: 'Borrar',
  filterPanelClose: 'Cerrar filtros',
  filterPanelToggle: 'Filtros',
  filterPanelToggleActive: 'Filtros ({count})',
  filterPanelShowMore: plural('Mostrar {count} más', 'Mostrar {count} más'),
  filterPanelShowLess: 'Mostrar menos',
  filterPanelMin: 'Mín.',
  filterPanelMax: 'Máx.',
  filterPanelFrom: 'Desde',
  filterPanelTo: 'Hasta',
  filterPanelContains: 'Contiene…',
  filterPanelCustom: 'Filtro personalizado',
  layoutToggle: 'Vista',
  layoutTable: 'Tabla',
  layoutList: 'Lista',
  layoutGallery: 'Galería',

  // Card layout
  cardSortBy: 'Ordenar por',
  cardSortNone: 'Ninguno',
  cardSortAscending: 'Ascendente, cambiar a descendente',
  cardSortDescending: 'Descendente, cambiar a ascendente',

  // Row dragging
  rowDragHandle: 'Arrastrar para mover la fila',
  rowDragBlocked: 'Quita la ordenación, los filtros y la agrupación para mover filas',
  rowMoved: 'Fila movida a la posición {position} de {count}',

  // Selected cells summary bar
  selectionSum: 'Suma',
  selectionAvg: 'Media',
  selectionMin: 'Mín.',
  selectionMax: 'Máx.',
  selectionCount: 'Recuento',

  // Column insights
  insightsValues: plural('{count} valor', '{count} valores'),
  insightsDistinct: '{count} distintos',
  insightsEmpty: '{count} vacíos',
  insightsMin: 'Mín.',
  insightsMax: 'Máx.',
  insightsAvg: 'Media',
  insightsFiltered: 'En las filas filtradas',
  insightsLabel: 'Resumen de la columna',

  // Context menu
  contextMenu: 'Acciones de la celda',
  contextMenuCopy: 'Copiar',
  contextMenuCopyWithHeaders: 'Copiar con encabezados',
  contextMenuExportCsv: 'Exportar CSV',
  contextMenuExportExcel: 'Exportar Excel',

  // Screen reader announcements
  copied: 'Copiado al portapapeles',
  copyFailed: 'No se pudo copiar al portapapeles',
  searchMatched: plural(
    'Búsqueda «{query}»: {count} fila encontrada',
    'Búsqueda «{query}»: {count} filas encontradas',
  ),
  searchCleared: plural(
    'Búsqueda borrada, se muestra {count} fila',
    'Búsqueda borrada, se muestran {count} filas',
  ),
  filterUpdated: plural(
    'Filtro actualizado, {count} fila coincidente',
    'Filtro actualizado, {count} filas coincidentes',
  ),
  filtersCleared: plural(
    'Filtros borrados, se muestra {count} fila',
    'Filtros borrados, se muestran {count} filas',
  ),
  sortedBy: plural(
    'Ordenado por {column}, {direction}, {count} fila',
    'Ordenado por {column}, {direction}, {count} filas',
  ),
  sortAscending: 'ascendente',
  sortDescending: 'descendente',
  sortCleared: 'Orden por {column} eliminado',
  nodeExpanded: '{label} expandido',
  nodeCollapsed: '{label} contraído',
  pastedCells: plural('{count} celda pegada', '{count} celdas pegadas'),
  pastedCellsSkipped: plural(
    '{count} celda pegada, {skipped} omitida(s)',
    '{count} celdas pegadas, {skipped} omitida(s)',
  ),
  cellsSelected: '{rows} × {columns} celdas seleccionadas',
  expandedAll: 'Todas las ramas expandidas',
  collapsedAll: 'Todas las ramas contraídas',
};
