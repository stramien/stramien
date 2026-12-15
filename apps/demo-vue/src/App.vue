<script setup lang="ts">
import { gridCharts, StramienChart } from '@stramien/charts/vue';
import {
  actionsColumn,
  type BadgeTone,
  badgeColumn,
  barColumn,
  booleanColumn,
  type ColDef,
  type ColumnDefItem,
  type ColumnTypeDef,
  type ContextMenuItemDef,
  createBuiltInColumnTypes,
  currencyColumn,
  type GetContextMenuItemsParams,
  type GridApi,
  type GridDensity,
  type RowClassParams,
  relativeTimeColumn,
  type SelectionChangedEvent,
  type StateChangedEvent,
  StramienGrid,
  sparklineColumn,
} from '@stramien/vue';
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import {
  applyDemoPageTheme,
  applyRandomLiveTick,
  createMockServerDatasource,
  type DatasetMode,
  DEMO_THEME_BASE,
  DEPARTMENTS,
  type DemoThemeId,
  type Employee,
  type EmployeeStatus,
  fetchEmployeeBatch,
  formatCompactSalary,
  formatPercent,
  formatRating,
  formatSalary,
  generateLargeEmployees,
  generateOrgTreeEmployees,
  getDemoThemeClass,
  isDemoNarrow,
  LEVELS,
  LOCATIONS,
  loadSavedGridState,
  REGIONS,
  revealDemoTab,
  SAMPLE_EMPLOYEES,
  STATUS_TONES,
  STATUSES,
  saveGridState,
  TEAMS,
  WORK_MODES,
  watchDemoNarrow,
  watchDemoTabOverflow,
} from './demo-data';
import SalaryBar from './SalaryBar.vue';
import ShowcasePanel from './ShowcasePanel.vue';
import { SHOWCASES, TREND_REFERENCE_LINES, tabFromHash } from './showcases';

const STATE_KEY = 'st-grid-demo-state-v7';

const DEFAULT_COL_DEF: Partial<ColDef<Employee>> = {
  sortable: true,
  resizable: true,
  movable: true,
};

const COLUMN_TYPES: Record<string, ColumnTypeDef<Employee>> = {
  ...createBuiltInColumnTypes<Employee>(),
  workModeBadge: badgeColumn<Employee>({
    dot: true,
    map: { Remote: 'info', Hybrid: 'purple', 'On-site': 'neutral' },
  }),
  capacityBar: barColumn<Employee>({
    min: 0,
    max: 100,
    thresholds: { warn: 85, danger: 95 },
  }),
  yoyAccounting: currencyColumn<Employee>({
    currencySign: 'accounting',
    signDisplay: 'exceptZero',
    colorizeSign: true,
  }),
  trendSparkline: sparklineColumn<Employee>({
    variant: 'area',
    width: 84,
    height: 22,
    trendColor: true,
    showLastValue: true,
  }),
  lastActive: relativeTimeColumn<Employee>(),
  certifiedBool: booleanColumn<Employee>({
    trueLabel: 'Certified',
    falseLabel: 'Pending',
  }),
};

const GLOBAL_SEARCH_CONFIG = {
  enabled: true,
  placeholder: 'Search name, team, role, manager, office, department, notes…',
  showResultCount: true,
};

const CSV_EXPORT_CONFIG = { fileName: 'st-grid-employees.csv' };
const EXCEL_EXPORT_CONFIG = { fileName: 'st-grid-employees', sheetName: 'Employees' };
const PAGE_SIZE_SELECTOR = [10, 25, 50, 100];
const PINNED_SUMMARY_CONFIG = {
  enabled: true,
  label: 'Summary',
  labelColId: 'name',
  scope: 'filtered' as const,
};
const EMPLOYEES_PLUGINS = [gridCharts<Employee>()];
const toTrendPoints = (scores: number[]) =>
  scores.map((score, i) => ({ quarter: `Q${i + 1}`, score }));

const datasetMode = ref<DatasetMode>('standard');
const employees = ref<Employee[]>(SAMPLE_EMPLOYEES.map((e) => ({ ...e })));
const theme = ref<DemoThemeId>('auto');
const baseTheme = computed(() => DEMO_THEME_BASE[theme.value]);
const themeClass = computed(() => getDemoThemeClass(theme.value));
// The page follows the grid theme (Auto follows the OS, Dark forces a dark page)
watchEffect(() => applyDemoPageTheme(theme.value));
const density = ref<GridDensity>('default');
const selectedCount = ref(0);
const liveUpdates = ref(false);
const wrapText = ref(true);
// Phone layout (see DEMO_NARROW_QUERY): the grids take the height of their rows, so the page
// is the only thing that scrolls, and the employees grid drops its floating filters
const narrow = ref(isDemoNarrow());
const stopNarrow = watchDemoNarrow((next) => {
  narrow.value = next;
});

const savedState = loadSavedGridState(STATE_KEY);
const serverDatasource = createMockServerDatasource(100000);

let gridApi: GridApi<Employee> | null = null;
let liveTimer: ReturnType<typeof setInterval> | null = null;
let nextCloneId = 90001;

const rowModelType = computed(() =>
  datasetMode.value === 'serverSide' ? 'serverSide' : 'clientSide',
);
const paginationEnabled = computed(
  () => datasetMode.value === 'standard' || datasetMode.value === 'serverSide',
);
const isOrgTree = computed(() => datasetMode.value === 'orgTree');

const getRowId = ({ data }: { data: Employee }) => String(data.id);
const getDataPath = (data: Employee) => data.orgPath ?? [data.name];

function duplicateRow(data: Employee): void {
  const copyName = `${data.name} (Copy)`;
  const clone: Employee = {
    ...data,
    id: nextCloneId++,
    name: copyName,
    quarterlyTrend: [...data.quarterlyTrend],
    ...(data.orgPath ? { orgPath: [...data.orgPath.slice(0, -1), copyName] } : {}),
  };
  const idx = employees.value.findIndex((r) => r.id === data.id);
  const next = [...employees.value];
  next.splice(idx >= 0 ? idx + 1 : 0, 0, clone);
  employees.value = next;
}

/** VPs are protected; server-side rows are read-only. */
const canDeleteRow = (data: Employee) => datasetMode.value !== 'serverSide' && data.level !== 'VP';

function deleteRow(data: Employee): void {
  employees.value = employees.value.filter((r) => r.id !== data.id);
}

// Rows of people on leave get a tinted background (see styles.css)
/** The built-in badge tone of a status, so the pill takes its colours from the theme. */
function statusTone(status: unknown): BadgeTone {
  return STATUS_TONES[status as EmployeeStatus] ?? 'neutral';
}

const ROW_CLASS_RULES: Record<string, (p: RowClassParams<Employee>) => boolean> = {
  'demo-row-on-leave': ({ data }) => data.status === 'On Leave',
};

// Right-click a cell: row actions around the built-in Copy and Export items
const getContextMenuItems = ({
  defaultItems,
  data,
  node,
}: GetContextMenuItemsParams<Employee>): ContextMenuItemDef<Employee>[] =>
  // Group rows (tree data, grouped mode) only carry their group key and totals
  node.isGroupRow
    ? defaultItems
    : [
        { label: 'Show details', action: ({ api, node }) => api.toggleRowExpanded(node.id) },
        {
          label: 'Duplicate row',
          disabled: datasetMode.value === 'serverSide',
          action: ({ data: row }) => duplicateRow(row),
        },
        'separator',
        ...defaultItems,
        'separator',
        {
          label: data.level === 'VP' ? 'Delete row (VPs protected)' : 'Delete row',
          danger: true,
          disabled: !canDeleteRow(data),
          action: ({ data: row }) => deleteRow(row),
        },
      ];

const columnDefs = computed<ColumnDefItem<Employee>[]>(() => {
  const wrap = wrapText.value;
  return [
    {
      groupId: 'identity',
      headerName: 'Identity',
      children: [
        {
          field: 'id',
          headerName: 'ID',
          width: 82,
          pinned: 'left',
          dataType: 'number',
          filter: 'number',
        },
        {
          field: 'name',
          headerName: 'Employee',
          width: 172,
          pinned: 'left',
          filter: 'text',
          floatingFilter: !narrow.value,
          editable: true,
          validator: ({ value }) => (!String(value ?? '').trim() ? 'Name is required' : null),
        },
      ],
    },
    {
      groupId: 'trend',
      headerName: 'Trend',
      children: [
        {
          field: 'quarterlyTrend',
          headerName: '8Q Trend',
          type: 'trendSparkline',
          width: 146,
          pinned: 'left',
        },
      ],
    },
    {
      groupId: 'organization',
      headerName: 'Organization',
      children: [
        {
          field: 'department',
          headerName: 'Department',
          width: 136,
          filter: 'set',
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: DEPARTMENTS },
        },
        {
          field: 'team',
          headerName: 'Team',
          width: 146,
          filter: 'set',
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: TEAMS },
        },
        {
          field: 'role',
          headerName: 'Role',
          width: 205,
          filter: 'text',
          floatingFilter: !narrow.value,
          editable: true,
        },
        {
          field: 'level',
          headerName: 'Level',
          width: 92,
          filter: 'set',
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: LEVELS },
        },
        {
          field: 'manager',
          headerName: 'Manager',
          width: 158,
          filter: 'text',
          floatingFilter: !narrow.value,
          editable: true,
        },
      ],
    },
    {
      groupId: 'location',
      headerName: 'Location & Status',
      children: [
        {
          field: 'region',
          headerName: 'Region',
          width: 102,
          filter: 'set',
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: REGIONS },
        },
        {
          field: 'location',
          headerName: 'Office',
          width: 134,
          filter: 'set',
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: LOCATIONS },
        },
        {
          field: 'status',
          headerName: 'Status',
          width: 122,
          filter: 'set',
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: STATUSES },
        },
        {
          field: 'workMode',
          headerName: 'Work Mode',
          type: 'workModeBadge',
          width: 118,
          floatingFilter: !narrow.value,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: WORK_MODES },
        },
        {
          field: 'lastActiveAt',
          headerName: 'Last Active',
          type: 'lastActive',
          width: 140,
        },
      ],
    },
    {
      groupId: 'performance',
      headerName: 'Performance',
      children: [
        {
          field: 'performance',
          headerName: 'Rating',
          width: 108,
          dataType: 'number',
          filter: 'number',
          editable: true,
          cellEditor: 'number',
          cellEditorParams: { min: 1, max: 5, step: 0.1 },
          aggFunc: 'avg',
          valueFormatter: ({ value }) => formatRating(value),
          summaryFormatter: ({ value }) => `Avg ${formatRating(value)}`,
        },
        {
          field: 'utilization',
          headerName: 'Capacity',
          type: 'capacityBar',
          width: 146,
          editable: true,
          cellEditorParams: { min: 0, max: 100, step: 5 },
          aggFunc: 'avg',
          summaryFormatter: ({ value }) => `Avg ${formatPercent(value)}`,
        },
        {
          field: 'projects',
          headerName: 'Projects',
          width: 96,
          dataType: 'number',
          filter: 'number',
          editable: true,
          cellEditor: 'number',
          cellEditorParams: { min: 0, max: 15, step: 1 },
          aggFunc: 'sum',
          summaryFormatter: ({ value }) => `${value} active`,
        },
        {
          field: 'certified',
          headerName: 'SOC 2',
          type: 'certifiedBool',
          width: 90,
          editable: true,
        },
      ],
    },
    {
      groupId: 'compensation',
      headerName: 'Compensation & Profile',
      children: [
        {
          field: 'salary',
          headerName: 'Base Salary',
          width: 156,
          dataType: 'number',
          filter: 'number',
          editable: true,
          cellEditor: 'number',
          cellEditorParams: { min: 40000, max: 350000, step: 1000 },
          validator: ({ value }) => {
            const n = Number(value);
            if (Number.isNaN(n) || n < 40000 || n > 350000) {
              return 'Salary must be $40,000–$350,000';
            }
            return null;
          },
          aggFunc: 'avg',
          summaryFormatter: ({ value }) => `Avg ${formatSalary(value)}`,
          cellRenderer: SalaryBar as never,
          valueFormatter: ({ value }) => formatSalary(value),
        },
        {
          field: 'bonusPct',
          headerName: 'Bonus %',
          type: 'percent',
          width: 102,
          editable: true,
          cellEditorParams: { min: 0, max: 40, step: 1 },
          aggFunc: 'avg',
          summaryFormatter: ({ value }) => `Avg ${formatPercent(value)}`,
        },
        {
          field: 'yoyDelta',
          headerName: 'YoY Delta',
          type: 'yoyAccounting',
          width: 122,
          editable: true,
          cellEditorParams: { step: 500 },
          aggFunc: 'avg',
          summaryFormatter: ({ value }) => `Avg ${formatSalary(Math.round(Number(value ?? 0)))}`,
        },
        {
          field: 'hiredAt',
          headerName: 'Hired',
          width: 118,
          dataType: 'date',
          filter: 'date',
          editable: true,
          cellEditor: 'date',
        },
        {
          field: 'email',
          headerName: 'Email',
          width: 225,
          filter: 'text',
          editable: true,
        },
        {
          field: 'notes',
          headerName: 'Notes',
          width: 280,
          minWidth: 240,
          hide: true,
          filter: 'text',
          wrapText: wrap,
          autoHeight: wrap,
          editable: true,
        },
      ],
    },
    {
      groupId: 'totals',
      headerName: 'Total & Actions',
      children: [
        {
          field: 'totalComp',
          headerName: 'Annual Total',
          type: 'currency',
          width: 142,
          pinned: 'right',
          valueGetter: ({ data }) => Math.round(data.salary * (1 + data.bonusPct / 100)),
          aggFunc: 'sum',
          summaryFormatter: ({ value }) => `Sum ${formatCompactSalary(value)}`,
        },
        {
          colId: 'actions',
          headerName: 'Actions',
          width: 108,
          pinned: 'right',
          ...actionsColumn<Employee>({
            actions: [
              {
                id: 'inspect',
                label: 'Inspect details',
                icon: 'view',
                iconOnly: true,
                onClick: ({ api, node }) => api.toggleRowExpanded(node.id),
              },
              {
                id: 'duplicate',
                label: 'Duplicate row',
                icon: 'copy',
                iconOnly: true,
                disabled: () => datasetMode.value === 'serverSide',
                onClick: ({ data }) => duplicateRow(data),
              },
              {
                id: 'delete',
                label: 'Delete row',
                icon: 'delete',
                iconOnly: true,
                tone: 'danger',
                title: 'Delete row (VPs protected)',
                disabled: ({ data }) => !canDeleteRow(data),
                onClick: ({ data }) => deleteRow(data),
              },
            ],
          }),
        },
      ],
    },
  ];
});

function stopLiveUpdates(): void {
  if (liveTimer !== null) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
  liveUpdates.value = false;
}

function toggleLiveUpdates(): void {
  if (liveUpdates.value) {
    stopLiveUpdates();
    return;
  }
  liveUpdates.value = true;
  liveTimer = setInterval(() => {
    const tick = applyRandomLiveTick(employees.value);
    employees.value = tick.nextRows;
    gridApi?.applyTransaction({ update: tick.updated });
  }, 2500);
}

// Infinite-scroll mode: load the next batch when the user nears the last row
const firstBatchLoading = ref(false);
let infiniteLoading = false;
let infiniteDone = false;
let infiniteGeneration = 0;

async function loadNextBatch(): Promise<void> {
  if (datasetMode.value !== 'infinite' || infiniteLoading || infiniteDone) return;
  infiniteLoading = true;
  const generation = infiniteGeneration;
  // The grid's loading overlay only for the first batch; later batches append quietly
  if (employees.value.length === 0) firstBatchLoading.value = true;
  try {
    const batch = await fetchEmployeeBatch(employees.value.length);
    if (generation !== infiniteGeneration) return; // the user switched datasets meanwhile
    if (batch.length === 0) {
      infiniteDone = true;
      return;
    }
    employees.value = [...employees.value, ...batch];
  } finally {
    if (generation === infiniteGeneration) {
      infiniteLoading = false;
      firstBatchLoading.value = false;
    }
  }
}

/** The columns the "grouped" dataset groups the rows by, outermost first. */
const DATASET_GROUP_BY = ['department', 'team'];

// Entering "grouped": group after the grid has the new rows and options (flush: 'post'), so
// it never groups the rows being replaced. Leaving it clears the grouping in onDatasetChange.
watch(
  datasetMode,
  (mode) => {
    if (mode === 'grouped') gridApi?.setRowGroupColumns(DATASET_GROUP_BY);
  },
  { flush: 'post' },
);

function onDatasetChange(e: Event): void {
  const mode = (e.target as HTMLSelectElement).value as DatasetMode;
  stopLiveUpdates();
  datasetMode.value = mode;
  infiniteGeneration++;
  infiniteLoading = false;
  infiniteDone = false;
  firstBatchLoading.value = false;
  // Row grouping (also reachable from the Department / Team column menus) only in "grouped".
  // Cleared now, before the grid gets the new options: grouping left on while Org Tree turns
  // treeData on makes the grid warn that it ignores it
  if (mode !== 'grouped') gridApi?.setRowGroupColumns([]);
  if (mode === 'standard' || mode === 'grouped') {
    employees.value = SAMPLE_EMPLOYEES.map((emp) => ({ ...emp }));
  } else if (mode === 'orgTree') {
    employees.value = generateOrgTreeEmployees();
  } else if (mode === 'virtual10k') {
    employees.value = generateLargeEmployees(10000);
  } else if (mode === 'virtual50k') {
    employees.value = generateLargeEmployees(50000);
  } else if (mode === 'infinite') {
    // Starts empty: the grid reports that the end is in view, which loads the first batch
    employees.value = [];
  }
  const isTree = mode === 'orgTree' || mode === 'grouped';
  gridApi?.setColumnWidth('name', isTree ? 256 : 172);
}

function expandAllTree(): void {
  gridApi?.expandAllTreeNodes();
}

function collapseAllTree(): void {
  gridApi?.collapseAllTreeNodes();
}

function onThemeChange(e: Event): void {
  theme.value = (e.target as HTMLSelectElement).value as DemoThemeId;
  requestAnimationFrame(() => gridApi?.refreshCells());
}

function onGridReady(e: { api: GridApi<Employee> }): void {
  gridApi = e.api;
  // The grid is new after a visit to another tab: group it again and give Name, which holds
  // the tree or group keys, its wider width again
  if (datasetMode.value === 'grouped') gridApi.setRowGroupColumns(DATASET_GROUP_BY);
  if (datasetMode.value === 'orgTree' || datasetMode.value === 'grouped') {
    gridApi.setColumnWidth('name', 256);
  }
}

function onSelectionChanged(e: SelectionChangedEvent<Employee>): void {
  selectedCount.value = e.selectedRows.length;
}

function onStateChanged(e: StateChangedEvent<Employee>): void {
  saveGridState(STATE_KEY, e.state);
}

// Playground tabs: the URL hash picks the tab; the employees' live updates pause elsewhere
const TABS = [
  { id: 'employees', title: 'Employees' },
  ...SHOWCASES.map((s) => ({ id: s.id, title: s.title })),
];
const tab = ref(tabFromHash(window.location.hash));
const onHashChange = () => {
  tab.value = tabFromHash(window.location.hash);
  if (tab.value !== 'employees') stopLiveUpdates();
};
window.addEventListener('hashchange', onHashChange);

// On narrow screens the tab strip scrolls: fade the hidden edges, keep the current tab in view
const tabList = ref<HTMLElement | null>(null);
let stopTabOverflow: (() => void) | null = null;
onMounted(() => {
  stopTabOverflow = watchDemoTabOverflow(tabList.value!);
  revealDemoTab(tabList.value!, tab.value);
});
watch(
  tab,
  (id) => {
    if (tabList.value) revealDemoTab(tabList.value, id);
  },
  { flush: 'post' },
);

onBeforeUnmount(() => {
  stopLiveUpdates();
  stopTabOverflow?.();
  stopNarrow();
  window.removeEventListener('hashchange', onHashChange);
});
</script>

<template>
  <main class="page">
    <header class="demo-page-header">
      <h1>Stramien in Vue</h1>
      <p>Example grids on generated data, built with @stramien/vue. The React, Angular and vanilla TypeScript demos show the same grids. <a href="https://github.com/stramien/stramien">Code and docs on GitHub</a></p>
    </header>
    <div class="demo-tabbar">
    <nav ref="tabList" class="demo-tabs" aria-label="Demos">
      <a
        v-for="t in TABS"
        :id="`tab-btn-${t.id}`"
        :key="t.id"
        :href="`#${t.id}`"
        class="demo-tab"
        :aria-current="t.id === tab ? 'page' : undefined"
        >{{ t.title }}</a
      >
    </nav>
      <!-- Theme and density apply to every tab's grid; on phones they sit in a menu -->
      <button
        type="button"
        class="demo-view-menu-button"
        popovertarget="demo-view-controls"
        aria-label="Theme and density"
      >
        ⋯
      </button>
      <div id="demo-view-controls" class="demo-view-controls controls" popover>
        <select :value="theme" aria-label="Grid theme" @change="onThemeChange">
          <optgroup label="Built-in">
            <option value="auto">Theme: Auto</option>
            <option value="light">Theme: Light</option>
            <option value="dark">Theme: Dark</option>
          </optgroup>
          <optgroup label="Custom CSS Examples">
            <option value="nordic">Custom: Nordic Teal</option>
            <option value="blueprint">Custom: Blueprint</option>
            <option value="terminal">Custom: Trading Desk</option>
            <option value="plum">Custom: Midnight Plum</option>
          </optgroup>
        </select>

        <select v-model="density" aria-label="Grid density">
          <option value="default">Density: Default</option>
          <option value="compact">Density: Compact</option>
        </select>

      </div>
    </div>

    <ShowcasePanel
      v-if="tab !== 'employees'"
      :id="tab"
      :key="tab"
      :theme="theme"
      :density="density"
      :narrow="narrow"
    />
    <div v-else role="region" aria-labelledby="tab-btn-employees">
    <header class="header">
      <p class="demo-feature-list">
        25 columns · Org tree · Sparklines · Relative times · Bars · Accounting currency · Row
        actions · Infinite scroll · 500–50k rows · Server-side 100k
      </p>

      <div class="controls demo-controls">
        <select :value="datasetMode" aria-label="Dataset mode" @change="onDatasetChange">
          <option value="standard">Data: 500 Rows (Paginated)</option>
          <option value="grouped">Data: 500 Rows Grouped (Department → Team)</option>
          <option value="orgTree">Data: Org Tree (VP → Lead → Team)</option>
          <option value="virtual10k">Data: 10,000 Rows (Virtualized)</option>
          <option value="virtual50k">Data: 50,000 Rows (Virtualized)</option>
          <option value="infinite">Data: Infinite Scroll (50 at a Time)</option>
          <option value="serverSide">Data: Server-Side (100k Rows, Async)</option>
        </select>

        <button v-if="isOrgTree" type="button" class="toggle-btn" @click="expandAllTree">
          Expand All
        </button>
        <button v-if="isOrgTree" type="button" class="toggle-btn" @click="collapseAllTree">
          Collapse All
        </button>

        <button
          type="button"
          class="toggle-btn"
          :class="{ active: wrapText }"
          @click="wrapText = !wrapText"
        >
          Wrap<span class="demo-label-long"> Text</span>: {{ wrapText ? 'On' : 'Off' }}
        </button>

        <button
          type="button"
          class="toggle-btn"
          :class="{ active: liveUpdates }"
          :disabled="datasetMode === 'serverSide'"
          @click="toggleLiveUpdates"
        >
          {{ liveUpdates ? '⏸ Pause' : '▶ Live'
          }}<span class="demo-label-long">{{ liveUpdates ? ' Live' : ' Updates' }}</span>
        </button>

        <span class="badge demo-selected-badge">{{ selectedCount }} selected</span>
      </div>
    </header>

    <section class="demo-employees-grid" :class="themeClass">
      <StramienGrid
        :row-data="employees"
        :column-defs="columnDefs"
        :default-col-def="DEFAULT_COL_DEF"
        :column-types="COLUMN_TYPES"
        :get-row-id="getRowId"
        :row-model-type="rowModelType"
        :server-side-datasource="serverDatasource"
        :master-detail="true"
        :expand-on-row-click="true"
        :tree-data="isOrgTree"
        :get-data-path="getDataPath"
        tree-column-id="name"
        :group-default-expanded="2"
        :pinned-bottom-summary="PINNED_SUMMARY_CONFIG"
        :global-search="GLOBAL_SEARCH_CONFIG"
        :column-chooser="true"
        :csv-export="CSV_EXPORT_CONFIG"
        :excel-export="EXCEL_EXPORT_CONFIG"
        row-selection="multiple"
        :cell-selection="true"
        :plugins="EMPLOYEES_PLUGINS"
        :pagination="paginationEnabled"
        :pagination-page-size="25"
        :pagination-page-size-selector="PAGE_SIZE_SELECTOR"
        :height-mode="narrow ? 'content' : 'fill'"
        :initial-state="savedState"
        :enable-cell-change-flash="true"
        :theme="baseTheme"
        :density="density"
        @grid-ready="onGridReady"
        @selection-changed="onSelectionChanged"
        @state-changed="onStateChanged"
        @rows-near-end="loadNextBatch"
        :row-class-rules="ROW_CLASS_RULES"
        :get-context-menu-items="getContextMenuItems"
        :loading="firstBatchLoading"
      >
        <template #cell-status="{ value }">
          <span class="st-badge" :data-tone="statusTone(value)">{{ value }}</span>
        </template>

        <template #detail="{ data }">
          <div class="detail-card">
            <div class="detail-header">
              <div>
                <strong>{{ data.name }}</strong>
                <span class="detail-sub">
                  · {{ data.role }} ({{ data.department }} / {{ data.team }} · {{ data.level }})
                </span>
              </div>
              <span class="st-badge" :data-tone="statusTone(data.status)">{{ data.status }}</span>
            </div>
            <p class="detail-notes">{{ data.notes }}</p>
            <div class="detail-metrics">
              <div>
                <span class="metric-label">Base Salary</span>
                <span class="metric-val">{{ formatSalary(data.salary) }}</span>
              </div>
              <div>
                <span class="metric-label">Bonus ({{ data.bonusPct }}%)</span>
                <span class="metric-val">{{ formatSalary(Math.round((data.salary * data.bonusPct) / 100)) }}</span>
              </div>
              <div>
                <span class="metric-label">Total Comp</span>
                <span class="metric-val">{{ formatSalary(Math.round(data.salary * (1 + data.bonusPct / 100))) }}</span>
              </div>
              <div>
                <span class="metric-label">Rating / Capacity</span>
                <span class="metric-val">
                  {{ formatRating(data.performance) }} · {{ formatPercent(data.utilization) }}
                </span>
              </div>
              <div>
                <span class="metric-label">Manager</span>
                <span class="metric-val">{{ data.manager }}</span>
              </div>
              <div>
                <span class="metric-label">Office</span>
                <span class="metric-val">
                  {{ data.location }} ({{ data.region }} · {{ data.workMode }})
                </span>
              </div>
              <div>
                <span class="metric-label">Hired</span>
                <span class="metric-val">{{ data.hiredAt }}</span>
              </div>
              <div>
                <span class="metric-label">Email</span>
                <span class="metric-val">{{ data.email }}</span>
              </div>
            </div>
            <div class="demo-detail-chart">
              <StramienChart
                :data="toTrendPoints(data.quarterlyTrend)"
                type="area"
                category="quarter"
                :values="['score']"
                :height="150"
                :legend="false"
                title="Quarterly Trend (8Q)"
                :reference-lines="TREND_REFERENCE_LINES"
              />
            </div>
          </div>
        </template>
      </StramienGrid>
    </section>
    </div>
  </main>
</template>

<style scoped>
.page {
  max-width: 1460px;
  margin: clamp(12px, 2.5vw, 24px) auto;
  padding: 0 clamp(12px, 2.5vw, 20px);
}
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}
.header h1 {
  margin: 0;
  font-size: 22px;
}
.header p {
  margin: 4px 0 0;
  font-size: 13.5px;
  color: var(--demo-text-muted);
}
@media (max-width: 640px) {
  .header {
    margin-bottom: 10px;
  }
}
.controls {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.controls select {
  appearance: none;
  height: 32px;
  padding: 0 30px 0 10px;
  border-radius: 7px;
  border: 1px solid var(--demo-control-border);
  background-color: var(--demo-control-bg);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 16 16' fill='none'%3E%3Cpath d='M4 6.25 8 10.25 12 6.25' stroke='%2364748b' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 9px center;
  background-size: 14px 14px;
  color: var(--demo-text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 1px 2px var(--demo-control-shadow);
  transition:
    border-color 120ms ease,
    box-shadow 120ms ease,
    background-color 120ms ease;
}
.controls select:hover {
  border-color: var(--demo-control-border-hover);
  background-color: var(--demo-control-bg-hover);
}
.controls select:focus-visible {
  outline: none;
  border-color: var(--demo-accent);
  box-shadow: 0 0 0 3px var(--demo-focus-ring);
}
@media (hover: hover) {
  @supports (appearance: base-select) {
    .controls select,
    .controls select::picker(select) {
      appearance: base-select;
    }
    .controls select {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 0 10px;
      background-image: none;
    }
    .controls select::picker-icon {
      color: var(--demo-text-muted);
      font-size: 11px;
      margin-inline-start: auto;
      transition: transform 140ms ease;
    }
    .controls select:open::picker-icon {
      transform: rotate(180deg);
    }
    .controls select::picker(select) {
      /* Reserve the scrollbar space: otherwise Chrome sometimes adds one while opening,
         and the list narrows when it goes */
      scrollbar-gutter: stable;
      margin-top: 4px;
      padding: 4px;
      border: 1px solid var(--demo-control-border);
      border-radius: 9px;
      background: var(--demo-control-bg);
      color: var(--demo-text);
      box-shadow: 0 10px 28px var(--demo-picker-shadow);
    }
    .controls select option {
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 500;
      color: var(--demo-text);
      cursor: pointer;
    }
    .controls select option:hover {
      background: var(--demo-option-hover);
    }
    .controls select option:checked {
      color: var(--demo-accent);
      background: var(--demo-accent-subtle);
    }
    .controls select option::checkmark {
      color: var(--demo-accent);
    }
  }
}
.toggle-btn {
  height: 32px;
  padding: 0 11px;
  border-radius: 6px;
  border: 1px solid var(--demo-control-border);
  background: var(--demo-control-bg);
  color: var(--demo-text);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.toggle-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.toggle-btn.active {
  background: var(--demo-primary);
  border-color: var(--demo-primary);
  color: var(--demo-on-primary);
}
.badge {
  font-size: 13px;
  font-weight: 600;
  color: var(--demo-accent);
}
.detail-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.detail-sub {
  color: var(--st-text-secondary);
  font-size: 12.5px;
}
.detail-notes {
  margin: 0;
  font-size: 13px;
  color: var(--st-text-secondary);
  line-height: 1.5;
}
.detail-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  padding-top: 8px;
  border-top: 1px solid var(--st-border-color);
}
.metric-label {
  display: block;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--st-text-secondary);
}
.metric-val {
  font-weight: 600;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
</style>
