import { describe, expect, it } from 'vitest';
import { APPEARANCE_API_KEYS, appearanceApi } from '../src/core/api/appearance-api.js';
import { COLUMNS_API_KEYS, columnsApi } from '../src/core/api/columns-api.js';
import { EDITING_API_KEYS, editingApi } from '../src/core/api/editing-api.js';
import { EXPANSION_API_KEYS, expansionApi } from '../src/core/api/expansion-api.js';
import { EXPORT_API_KEYS, exportApi } from '../src/core/api/export-api.js';
import { GROUPING_API_KEYS, groupingApi } from '../src/core/api/grouping-api.js';
import { LIFECYCLE_API_KEYS, lifecycleApi } from '../src/core/api/lifecycle-api.js';
import { ROWS_API_KEYS, rowsApi } from '../src/core/api/rows-api.js';
import { SELECTION_API_KEYS, selectionApi } from '../src/core/api/selection-api.js';
import { SORT_FILTER_API_KEYS, sortFilterApi } from '../src/core/api/sort-filter-api.js';
import { STATE_API_KEYS, stateApi } from '../src/core/api/state-api.js';
import { VIEW_API_KEYS, viewApi } from '../src/core/api/view-api.js';
import { CARD_LAYOUT_API_KEYS, cardLayoutApi } from '../src/features/card-layout.js';
import { CELL_EDITING_API_KEYS, cellEditingApi } from '../src/features/cell-editing.js';
import { CELL_SELECTION_API_KEYS, cellSelectionApi } from '../src/features/cell-selection.js';
import { EXCEL_EXPORT_API_KEYS, excelExportApi } from '../src/features/excel-export.js';
import { FIND_API_KEYS, findApi } from '../src/features/find.js';
import { MASTER_DETAIL_API_KEYS, masterDetailApi } from '../src/features/master-detail.js';
import { PIVOT_API_KEYS, pivotApi } from '../src/features/pivot.js';
import { SERVER_SIDE_API_KEYS, serverSideApi } from '../src/features/server-side.js';
import type { GridApi } from '../src/index.js';
import { mountGrid } from './helpers.js';

// createApi() spreads the api builders and writes no member itself. A key two spreads both
// define is silent at compile time (the later one wins), so this test pins down that the
// builders' keys do not overlap and that together they make up the whole api.

/** The `GridApi` keys of `createGrid(...)` before createApi was split into builders. */
const BASELINE_KEYS = `
  setRowData applyTransactionAsync flushAsyncTransactions applyTransaction setColumnDefs
  updateOptions getRowNode getDisplayedRows getFilteredRows getAllRows getFilteredRowCount
  getTotalRowCount hasMoreRows setQuickFilter getQuickFilter setFilterModel getFilterModel
  setColumnFilter onFilterChanged findNext findPrevious findGoTo findClearActive
  findGetTotalMatches findGetActiveMatch doesRowPassExternalFilter clearAllFilters setSortModel
  getSortModel toggleColumnSort ensureRowVisible ensureIndexVisible getScrollPosition
  setScrollPosition goToPage goToNextPage goToPreviousPage goToFirstPage goToLastPage
  setPageSize getPaginationState getColumns setColumnWidth setColumnPinned moveColumn
  setColumnVisible sizeColumnsToFit getColumnInsights autoSizeColumn autoSizeAllColumns
  selectRow selectAll deselectAll setSelectedRows getSelectedNodes getSelectedRows
  startEditingCell stopEditing undoCellEditing redoCellEditing getCellRange getCellRangeSummary
  getLayout setLayout setCellRange canUndo canRedo getState applyState resetState getDataAsCsv
  exportDataAsCsv getDataAsExcel exportDataAsExcel setServerSideDatasource refreshServerSide
  setRowExpanded toggleRowExpanded expandAllRows collapseAllRows getExpandedRowIds
  setTreeNodeExpanded toggleTreeNodeExpanded expandAllTreeNodes collapseAllTreeNodes
  getExpandedTreeNodeIds setRowGroupColumns getRowGroupColumns setPivotMode isPivotMode
  setPivotColumns getPivotColumns setColumnAggFunc getValueColumns getPivotResultColumns
  setPinnedTopRowData setPinnedBottomRowData setTheme getTheme setDensity setLoading
  getRootElement getLocaleText getLocale registerPlugin refreshCells on destroy
`
  .trim()
  .split(/\s+/);

interface Builder {
  keys: readonly (keyof GridApi)[];
  build: (host: never) => object;
}

const BUILDERS: Record<string, Builder> = {
  rowsApi: { keys: ROWS_API_KEYS, build: rowsApi },
  sortFilterApi: { keys: SORT_FILTER_API_KEYS, build: sortFilterApi },
  findApi: { keys: FIND_API_KEYS, build: findApi },
  viewApi: { keys: VIEW_API_KEYS, build: viewApi },
  columnsApi: { keys: COLUMNS_API_KEYS, build: columnsApi },
  selectionApi: { keys: SELECTION_API_KEYS, build: selectionApi },
  editingApi: { keys: EDITING_API_KEYS, build: editingApi },
  cellEditingApi: { keys: CELL_EDITING_API_KEYS, build: cellEditingApi },
  cellSelectionApi: { keys: CELL_SELECTION_API_KEYS, build: cellSelectionApi },
  stateApi: { keys: STATE_API_KEYS, build: stateApi },
  cardLayoutApi: { keys: CARD_LAYOUT_API_KEYS, build: cardLayoutApi },
  exportApi: { keys: EXPORT_API_KEYS, build: exportApi },
  excelExportApi: { keys: EXCEL_EXPORT_API_KEYS, build: excelExportApi },
  serverSideApi: { keys: SERVER_SIDE_API_KEYS, build: serverSideApi },
  expansionApi: { keys: EXPANSION_API_KEYS, build: expansionApi },
  masterDetailApi: { keys: MASTER_DETAIL_API_KEYS, build: masterDetailApi },
  groupingApi: { keys: GROUPING_API_KEYS, build: groupingApi },
  pivotApi: { keys: PIVOT_API_KEYS, build: pivotApi },
  appearanceApi: { keys: APPEARANCE_API_KEYS, build: appearanceApi },
  lifecycleApi: { keys: LIFECYCLE_API_KEYS, build: lifecycleApi },
};

describe('api builders', () => {
  it('the baseline lists each key once', () => {
    expect(new Set(BASELINE_KEYS).size).toBe(BASELINE_KEYS.length);
  });

  it('no key comes from two builders', () => {
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const [name, { keys }] of Object.entries(BUILDERS)) {
      expect(new Set(keys).size, `${name} lists a key twice`).toBe(keys.length);
      for (const key of keys) {
        const prev = owner.get(key);
        if (prev) clashes.push(`${key}: ${prev} and ${name}`);
        owner.set(key, name);
      }
    }
    expect(clashes).toEqual([]);
  });

  it('every builder key is a baseline api key', () => {
    const baseline = new Set(BASELINE_KEYS);
    for (const { keys } of Object.values(BUILDERS)) {
      for (const key of keys) expect(baseline.has(key), key).toBe(true);
    }
  });

  it('each builder builds exactly the keys it lists', () => {
    for (const [name, { keys, build }] of Object.entries(BUILDERS)) {
      // The builders only create closures: nothing reads the host until a method is called
      const built = build({} as never);
      expect(Object.keys(built).sort(), name).toEqual([...keys].sort());
    }
  });

  it('the builders plus the rest of createApi make up the baseline api', () => {
    const { api } = mountGrid({ columnDefs: [{ field: 'a' }], rowData: [{ a: 1 }] });
    const keys = Object.keys(api);
    expect(keys.length).toBe(BASELINE_KEYS.length);
    expect([...keys].sort()).toEqual([...BASELINE_KEYS].sort());
    const fromBuilders = Object.values(BUILDERS).flatMap((b) => b.keys as readonly string[]);
    const rest = BASELINE_KEYS.filter((k) => !fromBuilders.includes(k));
    expect(fromBuilders.length + rest.length).toBe(BASELINE_KEYS.length);
  });

  it('the builders alone make up the baseline api: nothing is left in createApi', () => {
    const fromBuilders = Object.values(BUILDERS).flatMap((b) => b.keys as readonly string[]);
    expect([...fromBuilders].sort()).toEqual([...BASELINE_KEYS].sort());
    expect(BASELINE_KEYS.filter((k) => !fromBuilders.includes(k))).toEqual([]);
  });
});
