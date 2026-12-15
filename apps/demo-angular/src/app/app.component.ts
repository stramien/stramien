import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  effect,
  Injector,
  inject,
  signal,
  viewChild,
} from '@angular/core';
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
  type GridState,
  type RowClassParams,
  relativeTimeColumn,
  type SelectionChangedEvent,
  type StateChangedEvent,
  StCellDirective,
  StDetailDirective,
  StramienGridComponent,
  sparklineColumn,
} from '@stramien/angular';
import { gridCharts, StramienChartComponent } from '@stramien/angular/charts';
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
import { SalaryBarComponent } from './salary-bar.component';
import { ShowcasePanelComponent } from './showcase-panel.component';
import { SHOWCASES, TREND_REFERENCE_LINES, tabFromHash } from './showcases';

const STATE_KEY = 'st-grid-demo-state-v7';
/** The columns the "grouped" dataset groups the rows by, outermost first. */
const DATASET_GROUP_BY = ['department', 'team'];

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

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    StramienGridComponent,
    StramienChartComponent,
    StCellDirective,
    StDetailDirective,
    ShowcasePanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="page">
      <header class="demo-page-header">
        <h1>Stramien in Angular</h1>
        <p>Example grids on generated data, built with @stramien/angular. The React, Vue and vanilla TypeScript demos show the same grids. <a href="https://github.com/stramien/stramien">Code and docs on GitHub</a></p>
      </header>
      <div class="demo-tabbar">
      <nav #tabList class="demo-tabs" aria-label="Demos">
        @for (t of tabs; track t.id) {
          <a
            [id]="'tab-btn-' + t.id"
            [href]="'#' + t.id"
            class="demo-tab"
            [attr.aria-current]="t.id === tab() ? 'page' : null"
            >{{ t.title }}</a
          >
        }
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
          <select [value]="theme()" (change)="onThemeChange($event)" aria-label="Grid theme">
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

          <select [value]="density()" (change)="onDensityChange($event)" aria-label="Grid density">
            <option value="default">Density: Default</option>
            <option value="compact">Density: Compact</option>
          </select>

        </div>
      </div>

      @if (tab() !== 'employees') {
        @for (t of [tab()]; track t) {
          <app-showcase-panel
            [id]="t"
            [theme]="theme()"
            [density]="density()"
            [narrow]="narrow()"
          />
        }
      } @else {
      <div role="region" aria-labelledby="tab-btn-employees">
      <header class="header">
        <p class="demo-feature-list">
          25 columns · Org tree · Sparklines · Relative times · Bars · Accounting currency · Row
          actions · Infinite scroll · 500–50k rows · Server-side 100k
        </p>

        <div class="controls demo-controls">
          <select [value]="datasetMode()" (change)="onDatasetChange($event)" aria-label="Dataset mode">
            <option value="standard">Data: 500 Rows (Paginated)</option>
            <option value="grouped">Data: 500 Rows Grouped (Department → Team)</option>
            <option value="orgTree">Data: Org Tree (VP → Lead → Team)</option>
            <option value="virtual10k">Data: 10,000 Rows (Virtualized)</option>
            <option value="virtual50k">Data: 50,000 Rows (Virtualized)</option>
            <option value="infinite">Data: Infinite Scroll (50 at a Time)</option>
            <option value="serverSide">Data: Server-Side (100k Rows, Async)</option>
          </select>

          @if (isOrgTree()) {
            <button type="button" class="toggle-btn" (click)="expandAllTree()">Expand All</button>
            <button type="button" class="toggle-btn" (click)="collapseAllTree()">Collapse All</button>
          }

          <button
            type="button"
            class="toggle-btn"
            [class.active]="wrapText()"
            (click)="toggleWrapText()"
          >
            Wrap<span class="demo-label-long"> Text</span>: {{ wrapText() ? 'On' : 'Off' }}
          </button>

          <button
            type="button"
            class="toggle-btn"
            [class.active]="liveUpdates()"
            [disabled]="datasetMode() === 'serverSide'"
            (click)="toggleLiveUpdates()"
          >
            {{ liveUpdates() ? '⏸ Pause' : '▶ Live'
            }}<span class="demo-label-long">{{ liveUpdates() ? ' Live' : ' Updates' }}</span>
          </button>

          <span class="badge demo-selected-badge">{{ selectedCount() }} selected</span>
        </div>
      </header>

      <section [class]="'demo-employees-grid ' + themeClass()">
        <stramien-grid
          [rowData]="employees()"
          [columnDefs]="columnDefs()"
          [defaultColDef]="defaultColDef"
          [columnTypes]="columnTypes"
          [getRowId]="getRowId"
          [rowModelType]="rowModelType()"
          [serverSideDatasource]="serverDatasource"
          [masterDetail]="true"
          [expandOnRowClick]="true"
          [treeData]="isOrgTree()"
          [getDataPath]="getDataPath"
          treeColumnId="name"
          [groupDefaultExpanded]="2"
          [pinnedBottomSummary]="pinnedSummaryConfig"
          [globalSearch]="globalSearchConfig"
          [columnChooser]="true"
          [csvExport]="csvExportConfig"
          [excelExport]="excelExportConfig"
          rowSelection="multiple"
          [cellSelection]="true"
          [plugins]="employeesPlugins"
          [pagination]="paginationEnabled()"
          [paginationPageSize]="25"
          [paginationPageSizeSelector]="pageSizeSelector"
          [heightMode]="narrow() ? 'content' : 'fill'"
          [initialState]="savedState"
          [enableCellChangeFlash]="true"
          [theme]="baseTheme()"
          [density]="density()"
          (gridReady)="onGridReady($event.api)"
          (selectionChanged)="onSelectionChanged($event)"
          (stateChanged)="onStateChanged($event)"
          (rowsNearEnd)="loadNextBatch()"
          [rowClassRules]="rowClassRules"
          [getContextMenuItems]="getContextMenuItems"
          [loading]="firstBatchLoading()"
        >
          <ng-template stCell="status" let-status>
            <span class="st-badge" [attr.data-tone]="statusTone(status)">{{ status }}</span>
          </ng-template>

          <ng-template [stDetail]="employees()" let-emp>
            <div class="detail-card">
              <div class="detail-header">
                <div>
                  <strong>{{ emp.name }}</strong>
                  <span class="detail-sub">
                    · {{ emp.role }} ({{ emp.department }} / {{ emp.team }} · {{ emp.level }})
                  </span>
                </div>
                <span class="st-badge" [attr.data-tone]="statusTone(emp.status)">{{ emp.status }}</span>
              </div>
              <p class="detail-notes">{{ emp.notes }}</p>
              <div class="detail-metrics">
                <div>
                  <span class="metric-label">Base Salary</span>
                  <span class="metric-val">{{ formatMoney(emp.salary) }}</span>
                </div>
                <div>
                  <span class="metric-label">Bonus ({{ emp.bonusPct }}%)</span>
                  <span class="metric-val">{{ formatMoney((emp.salary * emp.bonusPct) / 100) }}</span>
                </div>
                <div>
                  <span class="metric-label">Total Comp</span>
                  <span class="metric-val">{{ formatMoney(emp.salary * (1 + emp.bonusPct / 100)) }}</span>
                </div>
                <div>
                  <span class="metric-label">Rating / Capacity</span>
                  <span class="metric-val">
                    {{ formatRatingVal(emp.performance) }} · {{ formatPct(emp.utilization) }}
                  </span>
                </div>
                <div>
                  <span class="metric-label">Manager</span>
                  <span class="metric-val">{{ emp.manager }}</span>
                </div>
                <div>
                  <span class="metric-label">Office</span>
                  <span class="metric-val">
                    {{ emp.location }} ({{ emp.region }} · {{ emp.workMode }})
                  </span>
                </div>
                <div>
                  <span class="metric-label">Hired</span>
                  <span class="metric-val">{{ emp.hiredAt }}</span>
                </div>
                <div>
                  <span class="metric-label">Email</span>
                  <span class="metric-val">{{ emp.email }}</span>
                </div>
              </div>
              <div class="demo-detail-chart">
                <stramien-chart
                  [data]="toTrendPoints(emp.quarterlyTrend)"
                  type="area"
                  category="quarter"
                  [values]="['score']"
                  [height]="150"
                  [legend]="false"
                  title="Quarterly Trend (8Q)"
                  [referenceLines]="trendReferenceLines"
                />
              </div>
            </div>
          </ng-template>
        </stramien-grid>
      </section>
      </div>
      }
    </main>
  `,
  styles: `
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
    @media (max-width: 640px) {
      .header {
        margin-bottom: 10px;
      }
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
      color: var(--st-text-secondary, #64748b);
      font-size: 13px;
    }
    .detail-notes {
      margin: 0;
      font-size: 13px;
      color: var(--st-text-secondary, #475569);
    }
    .detail-metrics {
      display: flex;
      flex-wrap: wrap;
      gap: 20px;
      padding-top: 6px;
      border-top: 1px solid var(--st-border-color, #e2e8f0);
    }
    .detail-metrics > div {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .metric-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--st-text-secondary, #64748b);
    }
    .metric-val {
      font-size: 13.5px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class AppComponent {
  /** The score target and a reorganisation in the detail panel's trend chart. */
  readonly trendReferenceLines = TREND_REFERENCE_LINES;
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  // Playground tabs: the URL hash picks the tab; the employees' live updates pause elsewhere
  readonly tabs = [
    { id: 'employees', title: 'Employees' },
    ...SHOWCASES.map((s) => ({ id: s.id, title: s.title })),
  ];
  readonly tab = signal(tabFromHash(window.location.hash));
  private readonly tabList = viewChild.required<ElementRef<HTMLElement>>('tabList');
  private readonly onHashChange = () => {
    this.tab.set(tabFromHash(window.location.hash));
    if (this.tab() !== 'employees') this.stopLiveUpdates();
  };

  /** The built-in badge tone of a status, so the pill takes its colours from the theme. */
  statusTone(status: unknown): BadgeTone {
    return STATUS_TONES[status as EmployeeStatus] ?? 'neutral';
  }

  readonly datasetMode = signal<DatasetMode>('standard');
  readonly employees = signal<Employee[]>(SAMPLE_EMPLOYEES.map((e) => ({ ...e })));
  readonly wrapText = signal(true);
  /**
   * Phone layout (see DEMO_NARROW_QUERY): the grids take the height of their rows, so the
   * page is the only thing that scrolls, and the employees grid drops its floating filters.
   */
  readonly narrow = signal(isDemoNarrow());
  readonly theme = signal<DemoThemeId>('auto');
  readonly baseTheme = computed(() => DEMO_THEME_BASE[this.theme()]);
  readonly themeClass = computed(() => getDemoThemeClass(this.theme()));
  readonly density = signal<GridDensity>('default');
  readonly selectedCount = signal(0);
  readonly liveUpdates = signal(false);

  readonly rowModelType = computed(() =>
    this.datasetMode() === 'serverSide' ? 'serverSide' : 'clientSide',
  );
  readonly paginationEnabled = computed(
    () => this.datasetMode() === 'standard' || this.datasetMode() === 'serverSide',
  );
  readonly isOrgTree = computed(() => this.datasetMode() === 'orgTree');

  readonly serverDatasource = createMockServerDatasource(100000);
  readonly savedState: Partial<GridState> = loadSavedGridState(STATE_KEY) ?? {};
  readonly globalSearchConfig = {
    placeholder: 'Search name, team, role, manager, office, department, notes…',
  };
  readonly csvExportConfig = { fileName: 'st-grid-employees.csv' };
  readonly excelExportConfig = { fileName: 'st-grid-employees', sheetName: 'Employees' };
  readonly pinnedSummaryConfig = { label: 'Summary', labelColId: 'name' };
  readonly pageSizeSelector = [10, 25, 50, 100];
  readonly employeesPlugins = [gridCharts<Employee>()];

  private gridApi: GridApi<Employee> | null = null;
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private nextCloneId = 90001;

  // Rows of people on leave get a tinted background (see styles.css)
  readonly rowClassRules: Record<string, (p: RowClassParams<Employee>) => boolean> = {
    'demo-row-on-leave': ({ data }) => data.status === 'On Leave',
  };

  // Right-click a cell: row actions around the built-in Copy and Export items
  readonly getContextMenuItems = ({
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
            disabled: this.datasetMode() === 'serverSide',
            action: ({ data: row }) => this.duplicateRow(row),
          },
          'separator',
          ...defaultItems,
          'separator',
          {
            label: data.level === 'VP' ? 'Delete row (VPs protected)' : 'Delete row',
            danger: true,
            disabled: !this.canDeleteRow(data),
            action: ({ data: row }) => this.deleteRow(row),
          },
        ];

  private duplicateRow(data: Employee): void {
    const copyName = `${data.name} (Copy)`;
    const clone: Employee = {
      ...data,
      id: this.nextCloneId++,
      name: copyName,
      quarterlyTrend: [...data.quarterlyTrend],
      ...(data.orgPath ? { orgPath: [...data.orgPath.slice(0, -1), copyName] } : {}),
    };
    this.employees.update((prev) => {
      const idx = prev.findIndex((r) => r.id === data.id);
      const next = [...prev];
      next.splice(idx >= 0 ? idx + 1 : 0, 0, clone);
      return next;
    });
  }

  /** VPs are protected; server-side rows are read-only. */
  private canDeleteRow(data: Employee): boolean {
    return this.datasetMode() !== 'serverSide' && data.level !== 'VP';
  }

  private deleteRow(data: Employee): void {
    this.employees.update((prev) => prev.filter((r) => r.id !== data.id));
  }

  // Infinite-scroll mode: load the next batch when the user nears the last row
  readonly firstBatchLoading = signal(false);
  private infiniteLoading = false;
  private infiniteDone = false;
  private infiniteGeneration = 0;

  readonly defaultColDef: Partial<ColDef<Employee>> = {
    sortable: true,
    resizable: true,
    movable: true,
  };
  readonly columnTypes = COLUMN_TYPES;

  readonly getRowId = ({ data }: { data: Employee }) => String(data.id);
  readonly getDataPath = (data: Employee) => data.orgPath ?? [data.name];

  readonly columnDefs = computed<ColumnDefItem<Employee>[]>(() => {
    const wrap = this.wrapText();
    const narrow = this.narrow();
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
            cellRenderer: SalaryBarComponent,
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
                  disabled: () => this.datasetMode() === 'serverSide',
                  onClick: ({ data }) => this.duplicateRow(data),
                },
                {
                  id: 'delete',
                  label: 'Delete row',
                  icon: 'delete',
                  iconOnly: true,
                  tone: 'danger',
                  title: 'Delete row (VPs protected)',
                  disabled: ({ data }) => !this.canDeleteRow(data),
                  onClick: ({ data }) => this.deleteRow(data),
                },
              ],
            }),
          },
        ],
      },
    ];
  });

  constructor() {
    // The page follows the grid theme (Auto follows the OS, Dark forces a dark page)
    effect(() => applyDemoPageTheme(this.theme()));
    window.addEventListener('hashchange', this.onHashChange);
    const stopNarrow = watchDemoNarrow((next) => this.narrow.set(next));
    // On narrow screens the tab strip scrolls: fade the hidden edges, keep the current tab in view
    let stopTabOverflow: (() => void) | null = null;
    afterNextRender(() => {
      stopTabOverflow = watchDemoTabOverflow(this.tabList().nativeElement);
    });
    afterRenderEffect(() => revealDemoTab(this.tabList().nativeElement, this.tab()));
    this.destroyRef.onDestroy(() => {
      this.stopLiveUpdates();
      stopTabOverflow?.();
      stopNarrow();
      window.removeEventListener('hashchange', this.onHashChange);
    });
  }

  formatMoney(val: number): string {
    return formatSalary(Math.round(val));
  }

  formatRatingVal(val: number): string {
    return formatRating(val);
  }

  formatPct(val: number): string {
    return formatPercent(val);
  }

  toTrendPoints(scores: number[]): Array<{ quarter: string; score: number }> {
    return scores.map((score, i) => ({ quarter: `Q${i + 1}`, score }));
  }

  onGridReady(api: GridApi<Employee>): void {
    this.gridApi = api;
    // The grid is new after a visit to another tab: group it again and give Name, which holds
    // the tree or group keys, its wider width again
    const mode = this.datasetMode();
    if (mode === 'grouped') api.setRowGroupColumns(DATASET_GROUP_BY);
    if (mode === 'orgTree' || mode === 'grouped') api.setColumnWidth('name', 256);
  }

  toggleWrapText(): void {
    this.wrapText.update((v) => !v);
  }

  onDatasetChange(event: Event): void {
    const mode = (event.target as HTMLSelectElement).value as DatasetMode;
    this.stopLiveUpdates();
    this.datasetMode.set(mode);
    this.infiniteGeneration++;
    this.infiniteLoading = false;
    this.infiniteDone = false;
    this.firstBatchLoading.set(false);
    // Row grouping (also reachable from the Department / Team column menus) only in "grouped".
    // Entering it: group after the next render, when the grid has the new rows and options, so
    // it never groups the rows being replaced. Leaving it: clear now, before the grid gets the
    // new options, since grouping left on while Org Tree turns treeData on makes the grid warn
    if (mode === 'grouped') {
      afterNextRender(() => this.gridApi?.setRowGroupColumns(DATASET_GROUP_BY), {
        injector: this.injector,
      });
    } else {
      this.gridApi?.setRowGroupColumns([]);
    }
    if (mode === 'standard' || mode === 'grouped') {
      this.employees.set(SAMPLE_EMPLOYEES.map((e) => ({ ...e })));
    } else if (mode === 'orgTree') {
      this.employees.set(generateOrgTreeEmployees());
    } else if (mode === 'virtual10k') {
      this.employees.set(generateLargeEmployees(10000));
    } else if (mode === 'virtual50k') {
      this.employees.set(generateLargeEmployees(50000));
    } else if (mode === 'infinite') {
      // Starts empty: the grid reports that the end is in view, which loads the first batch
      this.employees.set([]);
    }
    const isTree = mode === 'orgTree' || mode === 'grouped';
    this.gridApi?.setColumnWidth('name', isTree ? 256 : 172);
  }

  async loadNextBatch(): Promise<void> {
    if (this.datasetMode() !== 'infinite' || this.infiniteLoading || this.infiniteDone) return;
    this.infiniteLoading = true;
    const generation = this.infiniteGeneration;
    // The grid's loading overlay only for the first batch; later batches append quietly
    if (this.employees().length === 0) this.firstBatchLoading.set(true);
    try {
      const batch = await fetchEmployeeBatch(this.employees().length);
      if (generation !== this.infiniteGeneration) return; // the user switched datasets meanwhile
      if (batch.length === 0) {
        this.infiniteDone = true;
        return;
      }
      this.employees.update((rows) => [...rows, ...batch]);
    } finally {
      if (generation === this.infiniteGeneration) {
        this.infiniteLoading = false;
        this.firstBatchLoading.set(false);
      }
    }
  }

  expandAllTree(): void {
    this.gridApi?.expandAllTreeNodes();
  }

  collapseAllTree(): void {
    this.gridApi?.collapseAllTreeNodes();
  }

  toggleLiveUpdates(): void {
    if (this.liveUpdates()) {
      this.stopLiveUpdates();
    } else {
      this.liveUpdates.set(true);
      this.liveTimer = setInterval(() => {
        this.employees.update((rows) => applyRandomLiveTick(rows).nextRows);
      }, 2500);
    }
  }

  private stopLiveUpdates(): void {
    this.liveUpdates.set(false);
    if (this.liveTimer) {
      clearInterval(this.liveTimer);
      this.liveTimer = null;
    }
  }

  onSelectionChanged(event: SelectionChangedEvent<Employee>): void {
    this.selectedCount.set(event.selectedRows.length);
  }

  onStateChanged(event: StateChangedEvent<Employee>): void {
    saveGridState(STATE_KEY, event.state);
  }

  onThemeChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as DemoThemeId;
    this.theme.set(val);
    // The employees grid exists on its own tab only; the showcase grids get the input
    if (this.tab() !== 'employees') return;
    this.gridApi?.setTheme(DEMO_THEME_BASE[val]);
    requestAnimationFrame(() => this.gridApi?.refreshCells());
  }

  onDensityChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as GridDensity;
    this.density.set(val);
    if (this.tab() === 'employees') this.gridApi?.setDensity(val);
  }
}
