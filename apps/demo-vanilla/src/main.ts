import '@stramien/core/styles.css';
import '@stramien/charts/styles.css';
import './styles.css';
import { type ChartInstance, createChart, gridCharts } from '@stramien/charts';
import {
  actionsColumn,
  badgeColumn,
  barColumn,
  booleanColumn,
  type ColumnDefItem,
  type ColumnTypeDef,
  createBuiltInColumnTypes,
  createGrid,
  currencyColumn,
  type GridApi,
  type GridDensity,
  type GridOptions,
  type RowNode,
  relativeTimeColumn,
  sparklineColumn,
} from '@stramien/core';
import {
  applyDemoPageTheme,
  applyRandomLiveTick,
  createMockServerDatasource,
  type DatasetMode,
  DEMO_THEME_BASE,
  DEPARTMENTS,
  type DemoThemeId,
  type Employee,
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
  STATUSES,
  saveGridState,
  TEAMS,
  WORK_MODES,
  watchDemoNarrow,
  watchDemoTabOverflow,
} from './demo-data';
import { buildDetailCard } from './detail-card';
import {
  type AnyRow,
  INSTANT_SAMPLE,
  parseInstantJson,
  SHOWCASES,
  type Showcase,
  showcaseHeightMode,
  showcaseOptions,
  tabFromHash,
} from './showcases';

const STATE_KEY = 'st-grid-demo-state-v7';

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

// The page follows the grid theme; styles.css styles the body (Auto follows the OS)
applyDemoPageTheme('auto');

// Phone layout (see DEMO_NARROW_QUERY): the grids take the height of their rows, so the page
// is the only thing that scrolls, and the employees grid drops its floating filters
let narrow = isDemoNarrow();

const app = document.getElementById('app')!;
app.innerHTML = `
  <main style="max-width: 1460px; margin: clamp(12px, 2.5vw, 24px) auto; padding: 0 clamp(12px, 2.5vw, 20px);">
    <header class="demo-page-header">
      <h1>Stramien — Vanilla TypeScript Playground</h1>
      <p>One grid library, eight demos. Each tab shows a different side of it.</p>
    </header>
    <div class="demo-tabbar">
      <nav class="demo-tabs" aria-label="Demos" id="demoTabs"></nav>
      <button type="button" class="demo-view-menu-button" popovertarget="demo-view-controls" aria-label="Theme and density">⋯</button>
      <div class="demo-view-controls" id="demo-view-controls" popover>
        <select id="themeSelect" class="demo-select" aria-label="Grid theme">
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
        <select id="densitySelect" class="demo-select" aria-label="Grid density">
          <option value="default">Density: Default</option>
          <option value="compact">Density: Compact</option>
        </select>
      </div>
    </div>
    <div id="tab-employees" role="region" aria-labelledby="tab-btn-employees">
      <div class="demo-employees-head">
        <p class="demo-feature-list">
          25 columns · Org Tree · Sparklines · Relative times · Bars · Accounting currency · Row actions · Infinite scroll · 500–50k rows · Server-side 100k
        </p>
        <div class="demo-controls">
        <select id="datasetSelect" class="demo-select" aria-label="Dataset mode">
          <option value="standard">Data: 500 rows (Paginated)</option>
          <option value="grouped">Data: 500 rows grouped (Department → Team)</option>
          <option value="orgTree">Data: Org Tree (VP → Lead → Team)</option>
          <option value="virtual10k">Data: 10,000 rows (Virtualized)</option>
          <option value="virtual50k">Data: 50,000 rows (Virtualized)</option>
          <option value="infinite">Data: Infinite scroll (50 at a time)</option>
          <option value="serverSide">Data: Server-Side (100k async)</option>
        </select>
        <button id="wrapBtn" type="button" style="height:32px; padding:0 11px; border-radius:6px; border:1px solid var(--demo-primary); background:var(--demo-primary); color:var(--demo-on-primary); font-size:13px; font-weight:600; cursor:pointer;">Wrap<span class="demo-label-long"> Text</span>: <span id="wrapState">On</span></button>
        <button id="liveBtn" type="button" style="height:32px; padding:0 11px; border-radius:6px; border:1px solid var(--demo-control-border); background:var(--demo-control-bg); color:var(--demo-text); font-size:13px; font-weight:600; cursor:pointer;">▶ Live<span class="demo-label-long"> Updates</span></button>
        <span id="selectedBadge" class="demo-selected-badge" style="font-size:13px; color:var(--demo-accent); font-weight:600;">0 selected</span>
      </div>
      </div>
      <section id="grid" class="demo-employees-grid"></section>
    </div>
    <div id="tab-showcase" role="region" hidden>
      <div class="demo-showcase-intro">
        <h2 id="scTitle"></h2>
        <details class="demo-try" id="scTryBox">
          <summary id="scTagline"></summary>
          <ul id="scTry"></ul>
        </details>
      </div>
      <div class="demo-instant" id="scInstant" hidden>
        <textarea id="scJson" spellcheck="false" aria-label="JSON rows"></textarea>
        <div class="demo-instant-actions">
          <button id="scJsonApply" type="button" class="demo-btn-primary">Show in grid</button>
          <span id="scJsonError" role="alert"></span>
        </div>
      </div>
      <div id="scChartsDeck" class="demo-charts-deck" hidden></div>
      <section id="showcaseGrid" class="demo-showcase-grid"></section>
    </div>
  </main>
`;

const statusColors: Record<Employee['status'], { bg: string; fg: string }> = {
  Active: { bg: '#dcfce7', fg: '#166534' },
  Remote: { bg: '#dbeafe', fg: '#1e40af' },
  Onboarding: { bg: '#f3e8ff', fg: '#6b21a8' },
  'On Leave': { bg: '#fef3c7', fg: '#92400e' },
};

let wrapText = true;
let datasetMode: DatasetMode = 'standard';
let nextCloneId = 90001;

function duplicateRow(gridApi: GridApi<Employee>, data: Employee, node: RowNode<Employee>): void {
  const copyName = `${data.name} (Copy)`;
  const clone: Employee = {
    ...data,
    id: nextCloneId++,
    name: copyName,
    quarterlyTrend: [...data.quarterlyTrend],
    ...(data.orgPath ? { orgPath: [...data.orgPath.slice(0, -1), copyName] } : {}),
  };
  const idx = rows.findIndex((r) => r.id === data.id);
  rows.splice(idx >= 0 ? idx + 1 : 0, 0, clone);
  gridApi.applyTransaction({ add: [clone], addIndex: node.sourceIndex + 1 });
}

/** VPs are protected; server-side rows are read-only. */
const canDeleteRow = (data: Employee) => datasetMode !== 'serverSide' && data.level !== 'VP';

function deleteRow(gridApi: GridApi<Employee>, data: Employee): void {
  rows = rows.filter((r) => r.id !== data.id);
  gridApi.applyTransaction({ remove: [data] });
}

function buildColumnDefs(): ColumnDefItem<Employee>[] {
  const wrap = wrapText;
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
          aggFunc: 'count',
          summaryFormatter: ({ value }) => `${value} rows`,
        },
        {
          field: 'name',
          headerName: 'Employee',
          width: 172,
          pinned: 'left',
          filter: 'text',
          floatingFilter: !narrow,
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
          floatingFilter: !narrow,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: DEPARTMENTS },
          enableRowGroup: true,
        },
        {
          field: 'team',
          headerName: 'Team',
          width: 146,
          filter: 'set',
          floatingFilter: !narrow,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: TEAMS },
          enableRowGroup: true,
        },
        {
          field: 'role',
          headerName: 'Role',
          width: 205,
          filter: 'text',
          floatingFilter: !narrow,
          editable: true,
        },
        {
          field: 'level',
          headerName: 'Level',
          width: 92,
          filter: 'set',
          floatingFilter: !narrow,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: LEVELS },
        },
        {
          field: 'manager',
          headerName: 'Manager',
          width: 158,
          filter: 'text',
          floatingFilter: !narrow,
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
          floatingFilter: !narrow,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: REGIONS },
        },
        {
          field: 'location',
          headerName: 'Office',
          width: 134,
          filter: 'set',
          floatingFilter: !narrow,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: LOCATIONS },
        },
        {
          field: 'status',
          headerName: 'Status',
          width: 122,
          filter: 'set',
          floatingFilter: !narrow,
          editable: true,
          cellEditor: 'select',
          cellEditorParams: { values: STATUSES },
          cellRenderer: ({ value }) => {
            const status = value as Employee['status'];
            const pill = document.createElement('span');
            const colors = statusColors[status] ?? { bg: '#e2e8f0', fg: '#334155' };
            pill.textContent = status;
            pill.style.cssText = `display:inline-flex;padding:2px 9px;border-radius:999px;font-size:12px;font-weight:600;background:${colors.bg};color:${colors.fg};`;
            return pill;
          },
        },
        {
          field: 'workMode',
          headerName: 'Work Mode',
          type: 'workModeBadge',
          width: 118,
          floatingFilter: !narrow,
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
          valueFormatter: ({ value }) => formatSalary(value),
          cellRenderer: ({ value, formattedValue }) => {
            const pct = Math.min(100, Math.max(8, Math.round((Number(value ?? 0) / 250000) * 100)));
            const wrapEl = document.createElement('div');
            wrapEl.style.cssText = 'display:flex;flex-direction:column;gap:3px;width:100%;';
            const lbl = document.createElement('span');
            lbl.textContent = formattedValue;
            lbl.style.cssText = 'font-size:12px;font-variant-numeric:tabular-nums;font-weight:600;';
            const track = document.createElement('div');
            track.style.cssText =
              'height:4px;border-radius:999px;background:color-mix(in srgb, currentColor 14%, transparent);overflow:hidden;';
            const fill = document.createElement('div');
            fill.style.cssText = `height:100%;width:${pct}%;background:var(--st-accent,#2563eb);border-radius:999px;`;
            track.appendChild(fill);
            wrapEl.append(lbl, track);
            return wrapEl;
          },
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
          editable: true,
          wrapText: wrap,
          autoHeight: wrap,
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
                onClick: ({ api: gridApi, node }) => gridApi.toggleRowExpanded(node.id),
              },
              {
                id: 'duplicate',
                label: 'Duplicate row',
                icon: 'copy',
                iconOnly: true,
                disabled: () => datasetMode === 'serverSide',
                onClick: ({ api: gridApi, data, node }) => duplicateRow(gridApi, data, node),
              },
              {
                id: 'delete',
                label: 'Delete row',
                icon: 'delete',
                iconOnly: true,
                tone: 'danger',
                title: 'Delete row (VPs protected)',
                disabled: ({ data }) => !canDeleteRow(data),
                onClick: ({ api: gridApi, data }) => deleteRow(gridApi, data),
              },
            ],
          }),
        },
      ],
    },
  ];
}

const selectedBadge = document.getElementById('selectedBadge')!;
const serverDatasource = createMockServerDatasource(100000);
let rows = SAMPLE_EMPLOYEES.map((e) => ({ ...e }));

// Infinite-scroll mode: load the next batch when the user nears the last row
let infiniteLoading = false;
let infiniteDone = false;
let infiniteGeneration = 0;
const loadNextBatch = async () => {
  if (datasetMode !== 'infinite' || infiniteLoading || infiniteDone) return;
  infiniteLoading = true;
  const generation = infiniteGeneration;
  // The grid's loading overlay only for the first batch; later batches append quietly
  if (rows.length === 0) api.setLoading(true);
  try {
    const batch = await fetchEmployeeBatch(rows.length);
    if (generation !== infiniteGeneration) return; // the user switched datasets meanwhile
    if (batch.length === 0) {
      infiniteDone = true;
      return;
    }
    rows = [...rows, ...batch];
    api.applyTransaction({ add: batch });
  } finally {
    if (generation === infiniteGeneration) {
      infiniteLoading = false;
      api.setLoading(false);
    }
  }
};

const api = createGrid<Employee>(document.getElementById('grid')!, {
  rowData: rows,
  columnDefs: buildColumnDefs(),
  defaultColDef: { sortable: true, resizable: true, movable: true },
  columnTypes: COLUMN_TYPES,
  getRowId: ({ data }) => String(data.id),
  masterDetail: true,
  expandOnRowClick: true,
  treeData: false,
  getDataPath: (row) => row.orgPath ?? [row.name],
  treeColumnId: 'name',
  groupDefaultExpanded: 2,
  treeExpandAllControl: 'header',
  cellSelection: true,
  detailCellRenderer: ({ data: emp }) => {
    const colors = statusColors[emp.status] ?? { bg: '#e2e8f0', fg: '#334155' };
    const card = buildDetailCard(emp, colors);
    const trendHost = document.createElement('div');
    trendHost.className = 'demo-detail-chart';
    card.appendChild(trendHost);
    createChart(trendHost, {
      data: emp.quarterlyTrend.map((score, i) => ({ quarter: `Q${i + 1}`, score })),
      type: 'area',
      category: 'quarter',
      values: ['score'],
      height: 150,
      legend: false,
      title: 'Quarterly Trend (8Q)',
    });
    return card;
  },
  pinnedBottomSummary: { label: 'Summary', labelColId: 'name' },
  globalSearch: { placeholder: 'Search name, team, role, manager, office, department, notes…' },
  columnChooser: true,
  csvExport: { fileName: 'st-grid-employees.csv' },
  excelExport: { fileName: 'st-grid-employees', sheetName: 'Employees' },
  rowSelection: 'multiple',
  pagination: true,
  paginationPageSize: 25,
  paginationPageSizeSelector: [10, 25, 50, 100],
  heightMode: narrow ? 'content' : 'fill',
  initialState: loadSavedGridState(STATE_KEY),
  enableCellChangeFlash: true,
  onSelectionChanged: ({ selectedRows }) => {
    selectedBadge.textContent = `${selectedRows.length} selected`;
  },
  onStateChanged: ({ state }) => saveGridState(STATE_KEY, state),
  onRowsNearEnd: () => void loadNextBatch(),
  // Rows of people on leave get a tinted background (see styles.css)
  rowClassRules: { 'demo-row-on-leave': ({ data }) => data.status === 'On Leave' },
  // Right-click a cell: row actions around the built-in Copy and Export items
  plugins: [gridCharts()],
  getContextMenuItems: ({ defaultItems, data, node }) =>
    // Group rows (grouped mode) only carry their group key and totals
    node.isGroupRow
      ? defaultItems
      : [
          {
            label: 'Show details',
            action: ({ api: gridApi, node: row }) => gridApi.toggleRowExpanded(row.id),
          },
          {
            label: 'Duplicate row',
            disabled: datasetMode === 'serverSide',
            action: ({ api: gridApi, data: row, node: rowNode }) =>
              duplicateRow(gridApi, row, rowNode),
          },
          'separator',
          ...defaultItems,
          'separator',
          {
            label: data.level === 'VP' ? 'Delete row (VPs protected)' : 'Delete row',
            danger: true,
            disabled: !canDeleteRow(data),
            action: ({ api: gridApi, data: row }) => deleteRow(gridApi, row),
          },
        ],
});

const wrapBtn = document.getElementById('wrapBtn') as HTMLButtonElement;
wrapBtn.addEventListener('click', () => {
  wrapText = !wrapText;
  document.getElementById('wrapState')!.textContent = wrapText ? 'On' : 'Off';
  wrapBtn.style.background = wrapText ? 'var(--demo-primary)' : 'var(--demo-control-bg)';
  wrapBtn.style.borderColor = wrapText ? 'var(--demo-primary)' : 'var(--demo-control-border)';
  wrapBtn.style.color = wrapText ? 'var(--demo-on-primary)' : 'var(--demo-text)';
  api.setColumnDefs(buildColumnDefs());
});

const liveBtn = document.getElementById('liveBtn') as HTMLButtonElement;
/** Phones show the short label ("▶ Live"); the rest is hidden by styles.css. */
function setLiveLabel(icon: string, short: string, rest: string): void {
  const long = document.createElement('span');
  long.className = 'demo-label-long';
  long.textContent = rest;
  liveBtn.replaceChildren(`${icon} ${short}`, long);
}
let liveTimer: ReturnType<typeof setInterval> | null = null;
const stopLive = () => {
  if (liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
  setLiveLabel('▶', 'Live', ' Updates');
  liveBtn.style.background = 'var(--demo-control-bg)';
  liveBtn.style.borderColor = 'var(--demo-control-border)';
  liveBtn.style.color = 'var(--demo-text)';
};

liveBtn.addEventListener('click', () => {
  if (liveTimer) {
    stopLive();
  } else {
    setLiveLabel('⏸', 'Pause', ' Live');
    liveBtn.style.background = 'var(--demo-primary)';
    liveBtn.style.borderColor = 'var(--demo-primary)';
    liveBtn.style.color = 'var(--demo-on-primary)';
    liveTimer = setInterval(() => {
      const tick = applyRandomLiveTick(rows);
      rows = tick.nextRows;
      api.applyTransaction({ update: tick.updated });
    }, 2500);
  }
});

document.getElementById('datasetSelect')!.addEventListener('change', (e) => {
  datasetMode = (e.target as HTMLSelectElement).value as DatasetMode;
  stopLive();
  infiniteGeneration++;
  infiniteLoading = false;
  infiniteDone = false;
  api.setLoading(false);
  liveBtn.disabled = datasetMode === 'serverSide';
  liveBtn.style.opacity = datasetMode === 'serverSide' ? '0.45' : '1';
  const isTree = datasetMode === 'orgTree' || datasetMode === 'grouped';
  // Row grouping (also reachable from the Department / Team column menus) only in "grouped"
  if (datasetMode !== 'grouped') api.setRowGroupColumns([]);
  if (datasetMode === 'standard' || datasetMode === 'grouped') {
    rows = SAMPLE_EMPLOYEES.map((emp) => ({ ...emp }));
    api.updateOptions({
      rowModelType: 'clientSide',
      treeData: false,
      pagination: datasetMode === 'standard',
      columnDefs: buildColumnDefs(),
      rowData: rows,
    });
  } else if (datasetMode === 'orgTree') {
    rows = generateOrgTreeEmployees();
    api.updateOptions({
      rowModelType: 'clientSide',
      treeData: true,
      pagination: false,
      columnDefs: buildColumnDefs(),
      rowData: rows,
    });
  } else if (datasetMode === 'infinite') {
    // Starts empty: the grid reports that the end is in view, which loads the first batch
    rows = [];
    api.updateOptions({
      rowModelType: 'clientSide',
      treeData: false,
      pagination: false,
      columnDefs: buildColumnDefs(),
      rowData: rows,
    });
  } else if (datasetMode === 'virtual10k' || datasetMode === 'virtual50k') {
    rows = generateLargeEmployees(datasetMode === 'virtual50k' ? 50000 : 10000);
    api.updateOptions({
      rowModelType: 'clientSide',
      treeData: false,
      pagination: false,
      columnDefs: buildColumnDefs(),
      rowData: rows,
    });
  } else {
    api.updateOptions({
      rowModelType: 'serverSide',
      treeData: false,
      serverSideDatasource: serverDatasource,
      pagination: true,
      columnDefs: buildColumnDefs(),
    });
  }
  if (datasetMode === 'grouped') api.setRowGroupColumns(['department', 'team']);
  api.setColumnWidth('name', isTree ? 256 : 172);
});

// Theme and density, next to the tabs: they apply to every demo grid
const gridHost = document.getElementById('grid')!;
let themeId: DemoThemeId = 'auto';
let density: GridDensity = 'default';
document.getElementById('themeSelect')!.addEventListener('change', (e) => {
  themeId = (e.target as HTMLSelectElement).value as DemoThemeId;
  gridHost.className = ['demo-employees-grid', getDemoThemeClass(themeId)]
    .filter(Boolean)
    .join(' ');
  applyDemoPageTheme(themeId);
  api.setTheme(DEMO_THEME_BASE[themeId]);
  requestAnimationFrame(() => api.refreshCells());
  applyShowcaseLook();
});
document.getElementById('densitySelect')!.addEventListener('change', (e) => {
  density = (e.target as HTMLSelectElement).value as GridDensity;
  api.setDensity(density);
  applyShowcaseLook();
});

// ---------------------------------------------------------------- Tabs: the showcase grids

const TABS = [
  { id: 'employees', title: 'Employees' },
  ...SHOWCASES.map((sc) => ({ id: sc.id, title: sc.title })),
];
const tabsEl = document.getElementById('demoTabs')!;
for (const tab of TABS) {
  const link = document.createElement('a');
  link.href = `#${tab.id}`;
  link.id = `tab-btn-${tab.id}`;
  link.className = 'demo-tab';
  link.textContent = tab.title;
  tabsEl.appendChild(link);
}
watchDemoTabOverflow(tabsEl);

const employeesPanel = document.getElementById('tab-employees')!;
const showcasePanel = document.getElementById('tab-showcase')!;
const showcaseHost = document.getElementById('showcaseGrid')!;
const chartsDeckEl = document.getElementById('scChartsDeck')!;
const instantBox = document.getElementById('scInstant')!;
const tryBox = document.getElementById('scTryBox') as HTMLDetailsElement;
const jsonInput = document.getElementById('scJson') as HTMLTextAreaElement;
const jsonError = document.getElementById('scJsonError')!;
let showcaseApi: GridApi<AnyRow> | null = null;
let showcaseCharts: ChartInstance<AnyRow>[] = [];
let stopShowcase: (() => void) | null = null;
let currentShowcase: string | null = null;
let currentFit = false;

/** The chosen theme (and its custom CSS class) and density on the open showcase grid. */
function applyShowcaseLook(): void {
  const custom = getDemoThemeClass(themeId);
  showcaseHost.className = [
    'demo-showcase-grid',
    currentFit ? 'demo-showcase-grid-fit' : '',
    custom,
  ]
    .filter(Boolean)
    .join(' ');
  chartsDeckEl.className = ['demo-charts-deck', custom].filter(Boolean).join(' ');
  if (!showcaseApi) return;
  showcaseApi.setTheme(DEMO_THEME_BASE[themeId]);
  showcaseApi.setDensity(density);
  requestAnimationFrame(() => {
    showcaseApi?.refreshCells();
    for (const chart of showcaseCharts) chart.refresh();
  });
}

function unmountShowcase(): void {
  stopShowcase?.();
  stopShowcase = null;
  for (const chart of showcaseCharts) chart.destroy();
  showcaseCharts = [];
  chartsDeckEl.innerHTML = '';
  chartsDeckEl.hidden = true;
  showcaseApi?.destroy();
  showcaseApi = null;
  showcaseHost.innerHTML = '';
}

function mountShowcase(sc: Showcase, override: Partial<GridOptions<AnyRow>> = {}): void {
  unmountShowcase();
  currentFit = Boolean(sc.fitContent);
  applyShowcaseLook();
  showcaseApi = createGrid(showcaseHost, {
    ...showcaseOptions(sc, override),
    heightMode: showcaseHeightMode(sc, narrow),
    theme: DEMO_THEME_BASE[themeId],
    density,
  } as GridOptions<AnyRow>);
  if (sc.id === 'charts') {
    chartsDeckEl.hidden = false;
    const regionHost = document.createElement('div');
    const productHost = document.createElement('div');
    chartsDeckEl.append(regionHost, productHost);
    showcaseCharts = [
      createChart(regionHost, {
        api: showcaseApi,
        type: 'column',
        title: 'Revenue & Profit by Region',
        category: 'region',
        values: ['revenue', 'profit'],
        height: 220,
        clickAction: 'filter',
      }),
      createChart(productHost, {
        api: showcaseApi,
        type: 'donut',
        title: 'Revenue Share by Product',
        category: 'product',
        values: ['revenue'],
        height: 220,
        clickAction: 'filter',
      }),
    ];
  }
  stopShowcase = sc.start?.(showcaseApi) ?? null;
}

function showTab(): void {
  const id = tabFromHash(location.hash);
  for (const tab of TABS) {
    const link = document.getElementById(`tab-btn-${tab.id}`)!;
    if (tab.id === id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  revealDemoTab(tabsEl, id);
  employeesPanel.hidden = id !== 'employees';
  showcasePanel.hidden = id === 'employees';
  if (id === 'employees') {
    currentShowcase = null;
    unmountShowcase();
    return;
  }
  // A row link (#devices/1003) keeps the open grid
  if (id === currentShowcase) return;
  stopLive();
  currentShowcase = id;
  const sc = SHOWCASES.find((s) => s.id === id)!;
  showcasePanel.setAttribute('aria-labelledby', `tab-btn-${id}`);
  document.getElementById('scTitle')!.textContent = sc.title;
  document.getElementById('scTagline')!.textContent = sc.tagline;
  tryBox.open = !narrow;
  const tryList = document.getElementById('scTry')!;
  tryList.innerHTML = '';
  for (const tip of sc.tryThis) {
    const li = document.createElement('li');
    li.textContent = tip;
    tryList.appendChild(li);
  }
  instantBox.hidden = id !== 'instant';
  if (id === 'instant') {
    jsonInput.value = INSTANT_SAMPLE;
    jsonError.textContent = '';
  }
  mountShowcase(sc);
}

document.getElementById('scJsonApply')!.addEventListener('click', () => {
  const parsed = parseInstantJson(jsonInput.value);
  if ('error' in parsed) {
    jsonError.textContent = parsed.error;
    return;
  }
  jsonError.textContent = '';
  mountShowcase(SHOWCASES.find((s) => s.id === 'instant')!, { rowData: parsed.rows });
});

window.addEventListener('hashchange', showTab);
showTab();

watchDemoNarrow((next) => {
  narrow = next;
  api.updateOptions({ heightMode: narrow ? 'content' : 'fill', columnDefs: buildColumnDefs() });
  const sc = SHOWCASES.find((s) => s.id === currentShowcase);
  if (sc) showcaseApi?.updateOptions({ heightMode: showcaseHeightMode(sc, narrow) });
  tryBox.open = !narrow;
});
