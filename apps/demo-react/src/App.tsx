import { gridCharts, StramienChart } from '@stramien/charts/react';
import {
  actionsColumn,
  badgeColumn,
  barColumn,
  booleanColumn,
  type CellRendererParams,
  type ColDef,
  type ColumnDefItem,
  type ColumnTypeDef,
  type ContextMenuItemDef,
  createBuiltInColumnTypes,
  currencyColumn,
  type DetailCellRendererParams,
  type GetContextMenuItemsParams,
  type GridApi,
  type GridDensity,
  type RowClassParams,
  relativeTimeColumn,
  StramienGrid,
  sparklineColumn,
} from '@stramien/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  LEVELS,
  LOCATIONS,
  loadSavedGridState,
  REGIONS,
  SAMPLE_EMPLOYEES,
  STATUS_TONES,
  STATUSES,
  saveGridState,
  TEAMS,
  WORK_MODES,
} from './demo-data';
import { DemoTabs, ShowcasePanel, useDemoNarrow, useHashTab } from './ShowcasePanel';
import { TREND_REFERENCE_LINES } from './showcases';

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
// Rows of people on leave get a tinted background (see styles.css)
const ROW_CLASS_RULES: Record<string, (p: RowClassParams<Employee>) => boolean> = {
  'demo-row-on-leave': ({ data }) => data.status === 'On Leave',
};
const GLOBAL_SEARCH_CONFIG = {
  placeholder: 'Search name, team, role, manager, office, department, notes…',
};
const CSV_EXPORT_CONFIG = { fileName: 'st-grid-employees.csv' };
const EXCEL_EXPORT_CONFIG = { fileName: 'st-grid-employees', sheetName: 'Employees' };
const PINNED_SUMMARY_CONFIG = { label: 'Summary', labelColId: 'name' };
const PAGE_SIZE_SELECTOR = [10, 25, 50, 100];
const EMPLOYEES_PLUGINS = [gridCharts<Employee>()];
/** The columns the "grouped" dataset groups the rows by, outermost first. */
const DATASET_GROUP_BY = ['department', 'team'];

/** The built-in badge, so the pill takes its colours from the theme (light and dark). */
function StatusBadge({ value }: CellRendererParams<Employee, Employee['status']>) {
  return (
    <span className="st-badge" data-tone={STATUS_TONES[value] ?? 'neutral'}>
      {value}
    </span>
  );
}

function SalaryBar({ value, formattedValue }: CellRendererParams<Employee, number>) {
  const percent = Math.min(100, Math.max(8, Math.round((Number(value ?? 0) / 250000) * 100)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, width: '100%' }}>
      <span style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
        {formattedValue}
      </span>
      <div
        style={{
          height: 4,
          borderRadius: 999,
          background: 'color-mix(in srgb, currentColor 14%, transparent)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${percent}%`,
            background: 'var(--st-accent, #2563eb)',
            borderRadius: 999,
          }}
        />
      </div>
    </div>
  );
}

function EmployeeDetailPanel({ data: emp }: DetailCellRendererParams<Employee>) {
  const totalComp = Math.round(emp.salary * (1 + emp.bonusPct / 100));
  const metricLabel = {
    fontSize: 11,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.03em',
    color: 'var(--st-text-secondary, #64748b)',
  };
  const metricVal = {
    fontSize: 13.5,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}
      >
        <div>
          <strong>{emp.name}</strong>
          <span style={{ color: 'var(--st-text-secondary, #64748b)', fontSize: 13 }}>
            {' '}
            · {emp.role} ({emp.department} / {emp.team} · {emp.level})
          </span>
        </div>
        <span className="st-badge" data-tone={STATUS_TONES[emp.status] ?? 'neutral'}>
          {emp.status}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--st-text-secondary, #475569)' }}>
        {emp.notes}
      </p>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 20,
          paddingTop: 6,
          borderTop: '1px solid var(--st-border-color, #e2e8f0)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Base Salary</span>
          <span style={metricVal}>{formatSalary(emp.salary)}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Bonus ({emp.bonusPct}%)</span>
          <span style={metricVal}>
            {formatSalary(Math.round((emp.salary * emp.bonusPct) / 100))}
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Total Comp</span>
          <span style={metricVal}>{formatSalary(totalComp)}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Rating / Capacity</span>
          <span style={metricVal}>
            {formatRating(emp.performance)} · {formatPercent(emp.utilization)}
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Manager</span>
          <span style={metricVal}>{emp.manager}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Office</span>
          <span style={metricVal}>
            {emp.location} ({emp.region} · {emp.workMode})
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Hired</span>
          <span style={metricVal}>{emp.hiredAt}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span style={metricLabel}>Email</span>
          <span style={metricVal}>{emp.email}</span>
        </div>
      </div>
      <div className="demo-detail-chart">
        <StramienChart
          data={emp.quarterlyTrend.map((score, i) => ({ quarter: `Q${i + 1}`, score }))}
          type="area"
          category="quarter"
          values={['score']}
          height={150}
          legend={false}
          title="Quarterly Trend (8Q)"
          referenceLines={TREND_REFERENCE_LINES}
        />
      </div>
    </div>
  );
}

export function App() {
  const tab = useHashTab();
  // Phone layout (see DEMO_NARROW_QUERY): the grids take the height of their rows, so the
  // page is the only thing that scrolls, and the employees grid drops its floating filters
  const narrow = useDemoNarrow();
  const [datasetMode, setDatasetMode] = useState<DatasetMode>('standard');
  const [employees, setEmployees] = useState<Employee[]>(() =>
    SAMPLE_EMPLOYEES.map((e) => ({ ...e })),
  );
  const [wrapText, setWrapText] = useState(true);
  const [liveUpdates, setLiveUpdates] = useState(false);
  const [theme, setTheme] = useState<DemoThemeId>('auto');
  const [density, setDensity] = useState<GridDensity>('default');
  const [selectedCount, setSelectedCount] = useState(0);
  const gridApiRef = useRef<GridApi<Employee> | null>(null);
  const nextCloneIdRef = useRef(90001);
  // Infinite-scroll mode
  const [firstBatchLoading, setFirstBatchLoading] = useState(false);
  const infiniteRef = useRef({ mode: datasetMode, loading: false, done: false, generation: 0 });
  const rowCountRef = useRef(employees.length);
  rowCountRef.current = employees.length;
  infiniteRef.current.mode = datasetMode;

  const loadNextBatch = async () => {
    const inf = infiniteRef.current;
    if (inf.mode !== 'infinite' || inf.loading || inf.done) return;
    inf.loading = true;
    const generation = inf.generation;
    // The grid's loading overlay only for the first batch; later batches append quietly
    if (rowCountRef.current === 0) setFirstBatchLoading(true);
    try {
      const batch = await fetchEmployeeBatch(rowCountRef.current);
      if (generation !== inf.generation) return; // the user switched datasets meanwhile
      if (batch.length === 0) {
        inf.done = true;
        return;
      }
      rowCountRef.current += batch.length;
      setEmployees((rows) => [...rows, ...batch]);
    } finally {
      if (generation === inf.generation) {
        inf.loading = false;
        setFirstBatchLoading(false);
      }
    }
  };

  const serverDatasource = useMemo(() => createMockServerDatasource(100000), []);
  const savedState = useMemo(() => loadSavedGridState(STATE_KEY), []);

  // The page follows the grid theme (Auto follows the OS, Dark forces a dark page)
  useEffect(() => applyDemoPageTheme(theme), [theme]);

  // Live updates of the employees grid pause on the other tabs
  useEffect(() => {
    if (tab !== 'employees') setLiveUpdates(false);
  }, [tab]);

  useEffect(() => {
    if (!liveUpdates) return;
    const timer = setInterval(() => {
      setEmployees((rows) => applyRandomLiveTick(rows).nextRows);
    }, 2500);
    return () => clearInterval(timer);
  }, [liveUpdates]);

  // Entering "grouped": group after the grid has the new rows and options (its effect runs
  // before this one), so it never groups the rows being replaced; the first render keeps the
  // saved grouping. Leaving it clears the grouping in handleDatasetChange instead.
  const groupingModeRef = useRef(datasetMode);
  useEffect(() => {
    if (groupingModeRef.current === datasetMode) return;
    groupingModeRef.current = datasetMode;
    if (datasetMode === 'grouped') gridApiRef.current?.setRowGroupColumns(DATASET_GROUP_BY);
  }, [datasetMode]);

  const handleDatasetChange = (mode: DatasetMode) => {
    setLiveUpdates(false);
    setDatasetMode(mode);
    Object.assign(infiniteRef.current, {
      mode,
      loading: false,
      done: false,
      generation: infiniteRef.current.generation + 1,
    });
    setFirstBatchLoading(false);
    // Row grouping (also reachable from the Department / Team column menus) only in "grouped".
    // Cleared now, before the grid gets the new options: grouping left on while Org Tree turns
    // treeData on makes the grid warn that it ignores it
    if (mode !== 'grouped') gridApiRef.current?.setRowGroupColumns([]);
    if (mode === 'standard' || mode === 'grouped') {
      setEmployees(SAMPLE_EMPLOYEES.map((e) => ({ ...e })));
    } else if (mode === 'orgTree') {
      setEmployees(generateOrgTreeEmployees());
    } else if (mode === 'virtual10k') {
      setEmployees(generateLargeEmployees(10000));
    } else if (mode === 'virtual50k') {
      setEmployees(generateLargeEmployees(50000));
    } else if (mode === 'infinite') {
      // Starts empty: the grid reports that the end is in view, which loads the first batch
      setEmployees([]);
    }
    const isTree = mode === 'orgTree' || mode === 'grouped';
    gridApiRef.current?.setColumnWidth('name', isTree ? 256 : 172);
  };

  const duplicateRow = useCallback((data: Employee) => {
    const copyName = `${data.name} (Copy)`;
    const clone: Employee = {
      ...data,
      id: nextCloneIdRef.current++,
      name: copyName,
      quarterlyTrend: [...data.quarterlyTrend],
      ...(data.orgPath ? { orgPath: [...data.orgPath.slice(0, -1), copyName] } : {}),
    };
    setEmployees((prev) => {
      const idx = prev.findIndex((r) => r.id === data.id);
      const next = [...prev];
      next.splice(idx >= 0 ? idx + 1 : 0, 0, clone);
      return next;
    });
  }, []);
  /** VPs are protected; server-side rows are read-only. */
  const canDeleteRow = useCallback(
    (data: Employee) => datasetMode !== 'serverSide' && data.level !== 'VP',
    [datasetMode],
  );
  const deleteRow = useCallback(
    (data: Employee) => setEmployees((prev) => prev.filter((r) => r.id !== data.id)),
    [],
  );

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
            disabled: datasetMode === 'serverSide',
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

  const columnDefs = useMemo<ColumnDefItem<Employee>[]>(() => {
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
            cellRenderer: StatusBadge,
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
            cellRenderer: SalaryBar,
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
                  onClick: ({ api, node }) => api.toggleRowExpanded(node.id),
                },
                {
                  id: 'duplicate',
                  label: 'Duplicate row',
                  icon: 'copy',
                  iconOnly: true,
                  disabled: () => datasetMode === 'serverSide',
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
  }, [wrapText, narrow, datasetMode, duplicateRow, canDeleteRow, deleteRow]);

  const toggleBtnStyle = (active: boolean, disabled = false) => ({
    height: 32,
    padding: '0 11px',
    borderRadius: 6,
    border: `1px solid ${active ? 'var(--demo-primary)' : 'var(--demo-control-border)'}`,
    background: active ? 'var(--demo-primary)' : 'var(--demo-control-bg)',
    color: active ? 'var(--demo-on-primary)' : 'var(--demo-text)',
    fontSize: 13,
    fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
  });

  const paginationEnabled = datasetMode === 'standard' || datasetMode === 'serverSide';
  const isOrgTree = datasetMode === 'orgTree';

  return (
    <main
      style={{
        maxWidth: 1460,
        margin: 'clamp(12px, 2.5vw, 24px) auto',
        padding: '0 clamp(12px, 2.5vw, 20px)',
      }}
    >
      <header className="demo-page-header">
        <h1>Stramien in React</h1>
        <p>
          Example grids on generated data, built with @stramien/react. The Vue, Angular and vanilla
          TypeScript demos show the same grids.{' '}
          <a href="https://github.com/stramien/stramien">Code and docs on GitHub</a>
        </p>
      </header>
      <div className="demo-tabbar">
        <DemoTabs current={tab} />
        {/* Theme and density apply to every tab's grid; on phones they sit in a menu */}
        <button
          type="button"
          className="demo-view-menu-button"
          popoverTarget="demo-view-controls"
          aria-label="Theme and density"
        >
          ⋯
        </button>
        <div className="demo-view-controls" id="demo-view-controls" popover="auto">
          <select
            className="demo-select"
            aria-label="Grid theme"
            value={theme}
            onChange={(e) => {
              setTheme(e.target.value as DemoThemeId);
              requestAnimationFrame(() => gridApiRef.current?.refreshCells());
            }}
          >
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

          <select
            className="demo-select"
            aria-label="Grid density"
            value={density}
            onChange={(e) => setDensity(e.target.value as GridDensity)}
          >
            <option value="default">Density: Default</option>
            <option value="compact">Density: Compact</option>
          </select>
        </div>
      </div>

      {tab !== 'employees' ? (
        <ShowcasePanel key={tab} id={tab} theme={theme} density={density} narrow={narrow} />
      ) : (
        <section aria-labelledby="tab-btn-employees">
          <div className="demo-employees-head">
            <p className="demo-feature-list">
              25 columns · Org tree · Sparklines · Relative times · Bars · Accounting currency · Row
              actions · Infinite scroll · 500–50k rows · Server-side 100k
            </p>

            <div className="demo-controls">
              <select
                className="demo-select"
                aria-label="Dataset mode"
                value={datasetMode}
                onChange={(e) => handleDatasetChange(e.target.value as DatasetMode)}
              >
                <option value="standard">Data: 500 Rows (Paginated)</option>
                <option value="grouped">Data: 500 Rows Grouped (Department → Team)</option>
                <option value="orgTree">Data: Org Tree (VP → Lead → Team)</option>
                <option value="virtual10k">Data: 10,000 Rows (Virtualized)</option>
                <option value="virtual50k">Data: 50,000 Rows (Virtualized)</option>
                <option value="infinite">Data: Infinite Scroll (50 at a Time)</option>
                <option value="serverSide">Data: Server-Side (100k Rows, Async)</option>
              </select>

              {isOrgTree && (
                <>
                  <button
                    type="button"
                    onClick={() => gridApiRef.current?.expandAllTreeNodes()}
                    style={toggleBtnStyle(false, false)}
                  >
                    Expand All
                  </button>
                  <button
                    type="button"
                    onClick={() => gridApiRef.current?.collapseAllTreeNodes()}
                    style={toggleBtnStyle(false, false)}
                  >
                    Collapse All
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setWrapText((v) => !v)}
                style={toggleBtnStyle(wrapText, false)}
              >
                Wrap<span className="demo-label-long"> Text</span>: {wrapText ? 'On' : 'Off'}
              </button>

              <button
                type="button"
                disabled={datasetMode === 'serverSide'}
                onClick={() => setLiveUpdates((v) => !v)}
                style={toggleBtnStyle(liveUpdates, datasetMode === 'serverSide')}
              >
                {liveUpdates ? '⏸ Pause' : '▶ Live'}
                <span className="demo-label-long">{liveUpdates ? ' Live' : ' Updates'}</span>
              </button>

              <span
                className="demo-selected-badge"
                style={{ fontSize: 13, fontWeight: 600, color: 'var(--demo-accent)' }}
              >
                {selectedCount} selected
              </span>
            </div>
          </div>

          <section className={`demo-employees-grid ${getDemoThemeClass(theme)}`.trim()}>
            <StramienGrid
              rowData={employees}
              columnDefs={columnDefs}
              defaultColDef={DEFAULT_COL_DEF}
              columnTypes={COLUMN_TYPES}
              getRowId={({ data }) => String(data.id)}
              rowModelType={datasetMode === 'serverSide' ? 'serverSide' : 'clientSide'}
              serverSideDatasource={serverDatasource}
              masterDetail
              expandOnRowClick
              detailCellRenderer={EmployeeDetailPanel}
              treeData={isOrgTree}
              getDataPath={(row) => row.orgPath ?? [row.name]}
              treeColumnId="name"
              groupDefaultExpanded={2}
              pinnedBottomSummary={PINNED_SUMMARY_CONFIG}
              globalSearch={GLOBAL_SEARCH_CONFIG}
              columnChooser
              csvExport={CSV_EXPORT_CONFIG}
              excelExport={EXCEL_EXPORT_CONFIG}
              rowSelection="multiple"
              cellSelection
              plugins={EMPLOYEES_PLUGINS}
              pagination={paginationEnabled}
              paginationPageSize={25}
              paginationPageSizeSelector={PAGE_SIZE_SELECTOR}
              heightMode={narrow ? 'content' : 'fill'}
              initialState={savedState}
              enableCellChangeFlash
              theme={DEMO_THEME_BASE[theme]}
              density={density}
              onGridReady={({ api }) => {
                gridApiRef.current = api;
                // The grid is new after a visit to another tab: group it again and give Name,
                // which holds the tree or group keys, its wider width again
                if (datasetMode === 'grouped') api.setRowGroupColumns(DATASET_GROUP_BY);
                if (datasetMode === 'orgTree' || datasetMode === 'grouped') {
                  api.setColumnWidth('name', 256);
                }
              }}
              onSelectionChanged={({ selectedRows }) => setSelectedCount(selectedRows.length)}
              onStateChanged={({ state }) => saveGridState(STATE_KEY, state)}
              onRowsNearEnd={() => void loadNextBatch()}
              rowClassRules={ROW_CLASS_RULES}
              getContextMenuItems={getContextMenuItems}
              loading={firstBatchLoading}
            />
          </section>
        </section>
      )}
    </main>
  );
}
