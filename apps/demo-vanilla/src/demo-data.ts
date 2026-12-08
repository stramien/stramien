import type {
  BadgeTone,
  GridState,
  GridThemeMode,
  ServerSideDatasource,
  ServerSideGetRowsRequest,
} from '@stramien/core';

export type DemoThemeId = 'auto' | 'light' | 'dark' | 'nordic' | 'blueprint' | 'terminal' | 'plum';

export const DEMO_THEME_BASE: Record<DemoThemeId, GridThemeMode> = {
  auto: 'auto',
  light: 'light',
  dark: 'dark',
  nordic: 'light',
  blueprint: 'light',
  terminal: 'dark',
  plum: 'dark',
};

export function getDemoThemeClass(themeId: DemoThemeId): string {
  return themeId === 'auto' || themeId === 'light' || themeId === 'dark'
    ? ''
    : `st-theme-${themeId}`;
}

/**
 * The page class for a theme choice: `page-theme-auto`, `-light` or `-dark`, from the
 * choice's base mode (so Terminal gives a dark page and Nordic a light one).
 */
export function getDemoPageThemeClass(themeId: DemoThemeId): string {
  return `page-theme-${DEMO_THEME_BASE[themeId]}`;
}

/**
 * Lets the demo page follow the grid theme: puts the page class of `themeId` on `root`
 * (the `<html>` element by default) and removes any other `page-theme-*` class.
 * styles.css switches the page's `color-scheme`, and so its colours, on that class.
 */
export function applyDemoPageTheme(
  themeId: DemoThemeId,
  root: HTMLElement = document.documentElement,
): void {
  const next = getDemoPageThemeClass(themeId);
  for (const cls of [...root.classList]) {
    if (cls.startsWith('page-theme-') && cls !== next) root.classList.remove(cls);
  }
  root.classList.add(next);
}

export type Department =
  | 'Engineering'
  | 'Design'
  | 'Product'
  | 'Sales'
  | 'Operations'
  | 'Security'
  | 'Data Science';

export type EmployeeLevel = 'L3' | 'L4' | 'L5' | 'L6' | 'L7' | 'VP';
export type Region = 'EMEA' | 'AMER' | 'APAC';
export type EmployeeStatus = 'Active' | 'Remote' | 'On Leave' | 'Onboarding';
export type WorkMode = 'Hybrid' | 'Remote' | 'On-site';

export interface Employee {
  id: number;
  name: string;
  email: string;
  department: Department;
  team: string;
  role: string;
  level: EmployeeLevel;
  manager: string;
  region: Region;
  location: string;
  status: EmployeeStatus;
  workMode: WorkMode;
  performance: number;
  utilization: number;
  projects: number;
  quarterlyTrend: number[];
  certified: boolean;
  salary: number;
  bonusPct: number;
  yoyDelta: number;
  totalComp: number;
  hiredAt: string;
  /** When the employee was last active, in ms since the epoch (for the relative-time column). */
  lastActiveAt: number;
  notes: string;
  /** Optional reporting chain path for hierarchical Org Tree mode (`[CEO, VP, Lead, Employee]`). */
  orgPath?: string[];
}

export type DatasetMode =
  | 'standard'
  | 'grouped'
  | 'orgTree'
  | 'virtual10k'
  | 'virtual50k'
  | 'infinite'
  | 'serverSide';

export const DEFAULT_ROW_COUNT = 500;

export const DEPARTMENTS: Department[] = [
  'Engineering',
  'Design',
  'Product',
  'Sales',
  'Operations',
  'Security',
  'Data Science',
];

export const LEVELS: EmployeeLevel[] = ['L3', 'L4', 'L5', 'L6', 'L7', 'VP'];
export const REGIONS: Region[] = ['EMEA', 'AMER', 'APAC'];
export const STATUSES: EmployeeStatus[] = ['Active', 'Remote', 'On Leave', 'Onboarding'];

/**
 * The badge tone of each status. Render the pill as `<span class="st-badge" data-tone="…">`
 * so its colours come from the theme tokens and work in light and dark themes alike.
 */
export const STATUS_TONES: Record<EmployeeStatus, BadgeTone> = {
  Active: 'success',
  Remote: 'info',
  Onboarding: 'purple',
  'On Leave': 'warning',
};

export const WORK_MODES: WorkMode[] = ['Hybrid', 'Remote', 'On-site'];

const OFFICES_BY_REGION: Record<Region, string[]> = {
  EMEA: ['Amsterdam', 'Berlin', 'London', 'Zurich'],
  AMER: ['New York', 'San Francisco', 'Austin', 'Toronto'],
  APAC: ['Tokyo', 'Singapore'],
};

export const LOCATIONS: string[] = [
  ...OFFICES_BY_REGION.EMEA,
  ...OFFICES_BY_REGION.AMER,
  ...OFFICES_BY_REGION.APAC,
];

const TEAMS_BY_DEPT: Record<Department, string[]> = {
  Engineering: ['Core Grid', 'Cloud Infra', 'Web Platform', 'Mobile SDK'],
  Design: ['Design Systems', 'Brand & Motion', 'UX Research'],
  Product: ['Enterprise Suite', 'Developer Experience', 'Growth'],
  Sales: ['Enterprise EMEA', 'Enterprise AMER', 'Solutions Eng'],
  Operations: ['Finance & FP&A', 'People Ops', 'Program Delivery'],
  Security: ['AppSec', 'Trust & Compliance'],
  'Data Science': ['Platform AI', 'Analytics Eng'],
};

export const TEAMS: string[] = Object.values(TEAMS_BY_DEPT).flat();

const ROLES_BY_DEPT: Record<Department, string[]> = {
  Engineering: [
    'Staff Frontend Engineer',
    'Backend Architect',
    'Performance Engineer',
    'Core Framework Engineer',
    'QA Automation Lead',
    'Distributed Systems Engineer',
  ],
  Design: [
    'Design Systems Lead',
    'Senior UX Researcher',
    'Staff Product Designer',
    'Interaction Designer',
  ],
  Product: [
    'Principal Product Manager',
    'Technical PM',
    'Group Product Manager',
    'Product Analyst',
  ],
  Sales: [
    'Enterprise Account Lead',
    'Solutions Architect',
    'Regional Sales Director',
    'Strategic Account Executive',
  ],
  Operations: [
    'Finance Partner',
    'Technical Program Manager',
    'People Operations Lead',
    'Business Ops Specialist',
  ],
  Security: ['Staff Security Engineer', 'Cloud Security Architect', 'Compliance Lead'],
  'Data Science': ['Staff ML Engineer', 'Applied Scientist', 'Analytics Engineer'],
};

const MANAGERS_BY_DEPT: Record<Department, string[]> = {
  Engineering: ['Alice de Vries', 'Daan Visser', 'Hugo Bos', 'Xander Jacobs'],
  Design: ['Bram Bakker', 'Grace Meijer'],
  Product: ['Clara Jansen', 'Olivia Dekker'],
  Sales: ['Piet Brouwer', 'Elena Smit'],
  Operations: ['Sam Schouten', 'Wendy Kuipers'],
  Security: ['Tessa Kramer', 'Marcus Lindqvist'],
  'Data Science': ['Priya Patel', 'Kenji Takahashi'],
};

const LEVEL_BANDS: Record<
  EmployeeLevel,
  { minSalary: number; spread: number; bonusMin: number; bonusMax: number }
> = {
  L3: { minSalary: 78000, spread: 24000, bonusMin: 5, bonusMax: 10 },
  L4: { minSalary: 98000, spread: 28000, bonusMin: 8, bonusMax: 14 },
  L5: { minSalary: 122000, spread: 34000, bonusMin: 10, bonusMax: 18 },
  L6: { minSalary: 148000, spread: 38000, bonusMin: 14, bonusMax: 22 },
  L7: { minSalary: 176000, spread: 42000, bonusMin: 18, bonusMax: 26 },
  VP: { minSalary: 205000, spread: 40000, bonusMin: 22, bonusMax: 30 },
};

const FIRST_NAMES = [
  'Alice',
  'Bram',
  'Clara',
  'Daan',
  'Elena',
  'Felix',
  'Grace',
  'Hugo',
  'Iris',
  'Jasper',
  'Kira',
  'Liam',
  'Maya',
  'Noah',
  'Olivia',
  'Piet',
  'Quinn',
  'Rosa',
  'Sam',
  'Tessa',
  'Uma',
  'Victor',
  'Wendy',
  'Xander',
  'Yuki',
  'Zara',
  'Arjun',
  'Camille',
  'Diego',
  'Freya',
  'Hana',
  'Jonas',
  'Leila',
  'Matteo',
  'Nadia',
  'Soren',
];

const LAST_NAMES = [
  'de Vries',
  'Bakker',
  'Jansen',
  'Visser',
  'Smit',
  'Mulder',
  'Meijer',
  'Bos',
  'Vos',
  'Koster',
  'Vermeer',
  'Peters',
  'Hendriks',
  'van Dijk',
  'Dekker',
  'Brouwer',
  'Kok',
  'Vermeulen',
  'Schouten',
  'Kramer',
  'Willems',
  'Timmer',
  'Kuipers',
  'Jacobs',
  'Takahashi',
  'Patel',
  'Lindqvist',
  'Moreau',
  'Alvarez',
  'Rossi',
  'Okafor',
  'Chen',
];

const SAMPLE_NOTES = [
  'Leading the Stramien core virtualization & Fenwick-tree variable row height engine across Angular, React, and Vue.',
  'Owns multi-brand CSS design tokens, dark mode contrast audits, and accessible keyboard focus patterns.',
  'Driving enterprise roadmap: server-side data sources, master-detail dossiers, and high-throughput CSV exports.',
  'Architecting streaming data pipelines and low-latency transaction batching for live financial views.',
  'Managing key EMEA & North America enterprise renewals and technical solution engineering handoffs.',
  'Maintaining framework-agnostic adapters, strict TypeScript ergonomics, and zoneless Angular signals support.',
  'Coordinating Q4 security audit, SOC 2 Type II readiness, and zero-trust secrets management.',
  'Scaling automated browser regression suites across mobile viewports, touch scrolling, and container queries.',
  'Designing onboarding playbooks and cross-regional mentorship pods for newly hired engineers.',
  'Partnering with customer teams on large-scale 50k-row analytics dashboards and custom cell renderers.',
  'Optimizing bundle tree-shaking and zero-dependency core packaging across workspace targets.',
  'Leading quarterly compensation benchmarking and global capacity planning.',
];

/** Fast deterministic PRNG (Mulberry32) so generated datasets are varied yet reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], rand: () => number): T {
  return items[Math.floor(rand() * items.length)]!;
}

/** Weighted level distribution: realistic pyramid (mostly L4-L6, fewer L3/L7/VP). */
function pickLevel(rand: () => number): EmployeeLevel {
  const r = rand();
  if (r < 0.14) return 'L3';
  if (r < 0.42) return 'L4';
  if (r < 0.72) return 'L5';
  if (r < 0.89) return 'L6';
  if (r < 0.97) return 'L7';
  return 'VP';
}

function pickStatus(rand: () => number): EmployeeStatus {
  const r = rand();
  if (r < 0.56) return 'Active';
  if (r < 0.84) return 'Remote';
  if (r < 0.93) return 'Onboarding';
  return 'On Leave';
}

/**
 * A spread of "last active" times, from a few minutes to a few weeks ago. Derived from the id
 * (not from the seeded random sequence) so the other generated values stay the same.
 */
function lastActiveAt(id: number): number {
  const h = Math.imul(id, 2654435761) >>> 0;
  const bucket = h % 10;
  const minutes =
    bucket < 3
      ? 1 + (h % 59) // within the hour
      : bucket < 7
        ? 60 + (h % (23 * 60)) // today
        : 24 * 60 + (h % (30 * 24 * 60)); // this month
  return Date.now() - minutes * 60_000;
}

function makeEmail(first: string, last: string, id: number): string {
  const cleanFirst = first.toLowerCase().replace(/[^a-z]/g, '');
  const cleanLast = last.toLowerCase().replace(/[^a-z]/g, '');
  const suffix = id > 1500 ? `.${id}` : '';
  return `${cleanFirst}.${cleanLast}${suffix}@stramien.dev`;
}

export function generateLargeEmployees(count: number, startId = 1001): Employee[] {
  // Same seed for the default start id; other start ids get their own names and values
  const rand = mulberry32(20261128 + (startId - 1001));
  const rows: Employee[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const id = startId + i;
    const first = FIRST_NAMES[(i + Math.floor(rand() * FIRST_NAMES.length)) % FIRST_NAMES.length]!;
    const last = LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)]!;
    const name = `${first} ${last}`;
    const department = pick(DEPARTMENTS, rand);
    const team = pick(TEAMS_BY_DEPT[department], rand);
    const role = pick(ROLES_BY_DEPT[department], rand);
    const level = pickLevel(rand);
    const manager = pick(MANAGERS_BY_DEPT[department], rand);

    const region = pick(REGIONS, rand);
    const location = pick(OFFICES_BY_REGION[region], rand);
    const status = pickStatus(rand);
    const workMode: WorkMode =
      status === 'Remote'
        ? 'Remote'
        : rand() < 0.62
          ? 'Hybrid'
          : rand() < 0.8
            ? 'On-site'
            : 'Remote';

    const band = LEVEL_BANDS[level];
    const salary = Math.round((band.minSalary + rand() * band.spread) / 1000) * 1000;
    const bonusPct = band.bonusMin + Math.floor(rand() * (band.bonusMax - band.bonusMin + 1));
    const totalComp = Math.round(salary * (1 + bonusPct / 100));
    const yoyDelta = Math.round(((rand() - 0.34) * 28000) / 500) * 500;

    const performance = Math.round((2.9 + rand() * 2.1) * 10) / 10;
    const utilization = 55 + Math.floor(rand() * 10) * 5;
    const projects = 1 + Math.floor(rand() * 7);
    const certified = rand() < 0.74;

    // 8-quarter delivery/impact index series for sparkline rendering
    const trendSlope = (rand() - 0.42) * 5.2;
    let cursor = 55 + rand() * 28;
    const quarterlyTrend: number[] = [];
    for (let q = 0; q < 8; q++) {
      cursor = Math.max(20, Math.min(99, cursor + trendSlope + (rand() - 0.5) * 9));
      quarterlyTrend.push(Math.round(cursor));
    }

    const year = 2018 + Math.floor(rand() * 9);
    const month = String(1 + Math.floor(rand() * 12)).padStart(2, '0');
    const day = String(1 + Math.floor(rand() * 28)).padStart(2, '0');

    rows[i] = {
      id,
      name,
      email: makeEmail(first, last, id),
      department,
      team,
      role,
      level,
      manager,
      region,
      location,
      status,
      workMode,
      performance,
      utilization,
      projects,
      quarterlyTrend,
      certified,
      salary,
      bonusPct,
      yoyDelta,
      totalComp,
      hiredAt: `${year}-${month}-${day}`,
      lastActiveAt: lastActiveAt(id),
      notes: SAMPLE_NOTES[Math.floor(rand() * SAMPLE_NOTES.length)]!,
    };
  }

  return rows;
}

export const SAMPLE_EMPLOYEES: Employee[] = generateLargeEmployees(DEFAULT_ROW_COUNT, 1001);

/** Infinite-scroll mode: rows per batch, and when it stops loading. */
export const INFINITE_BATCH_SIZE = 50;
export const INFINITE_MAX_ROWS = 1000;

/**
 * Loads the next batch for infinite-scroll mode, as a server would: after a short delay, and
 * an empty batch once `INFINITE_MAX_ROWS` is reached.
 */
export function fetchEmployeeBatch(offset: number): Promise<Employee[]> {
  const count = Math.max(0, Math.min(INFINITE_BATCH_SIZE, INFINITE_MAX_ROWS - offset));
  return new Promise((resolve) => {
    setTimeout(() => resolve(generateLargeEmployees(count, 200001 + offset)), 450);
  });
}

export function createMockServerDatasource(totalCount = 100000): ServerSideDatasource<Employee> {
  let db: Employee[] | null = null;
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  return {
    async getRows(req: ServerSideGetRowsRequest) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 220);
        req.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });

      if (!db) {
        db = generateLargeEmployees(totalCount, 10001);
      }

      let list = db;

      const tokens = req.quickFilterText.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.length > 0) {
        list = list.filter((row) => {
          const hay =
            `${row.id} ${row.name} ${row.email} ${row.department} ${row.team} ${row.role} ${row.level} ${row.manager} ${row.region} ${row.location} ${row.status} ${row.workMode} ${row.salary} ${row.totalComp} ${row.hiredAt} ${row.notes}`.toLowerCase();
          return tokens.every((t) => hay.includes(t));
        });
      }

      for (const [colId, model] of Object.entries(req.filterModel)) {
        if (model.filterType === 'text' && model.value) {
          const needle = model.value.toLowerCase();
          list = list.filter((row) =>
            String((row as unknown as Record<string, unknown>)[colId] ?? '')
              .toLowerCase()
              .includes(needle),
          );
        } else if (model.filterType === 'set') {
          const allowed = new Set(model.values);
          list = list.filter((row) =>
            allowed.has(String((row as unknown as Record<string, unknown>)[colId] ?? '')),
          );
        } else if (model.filterType === 'number' && model.value != null) {
          const target = model.value;
          list = list.filter((row) => {
            const v = Number((row as unknown as Record<string, unknown>)[colId]);
            if (model.operator === 'greaterThan') return v > target;
            if (model.operator === 'lessThan') return v < target;
            return v === target;
          });
        } else if (model.filterType === 'date' && model.value) {
          const target = model.value;
          list = list.filter((row) => {
            const v = String((row as unknown as Record<string, unknown>)[colId] ?? '');
            if (model.operator === 'after') return v > target;
            if (model.operator === 'before') return v < target;
            return v === target;
          });
        }
      }

      if (req.sortModel.length > 0) {
        list = [...list].sort((a, b) => {
          for (const s of req.sortModel) {
            const va = (a as unknown as Record<string, unknown>)[s.colId];
            const vb = (b as unknown as Record<string, unknown>)[s.colId];
            const cmp =
              typeof va === 'number' && typeof vb === 'number'
                ? va - vb
                : collator.compare(String(va ?? ''), String(vb ?? ''));
            if (cmp !== 0) return s.sort === 'asc' ? cmp : -cmp;
          }
          return 0;
        });
      }

      return {
        rows: list.slice(req.startRow, req.endRow),
        totalRows: list.length,
        distinctValues: {
          department: DEPARTMENTS,
          team: TEAMS,
          level: LEVELS,
          region: REGIONS,
          location: LOCATIONS,
          status: STATUSES,
          workMode: WORK_MODES,
        },
      };
    },
  };
}

export function formatSalary(value: unknown): string {
  return typeof value === 'number'
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        maximumFractionDigits: 0,
      }).format(value)
    : '';
}

export function formatCompactSalary(value: unknown): string {
  return typeof value === 'number'
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(value)
    : '';
}

export function formatPercent(value: unknown): string {
  return typeof value === 'number' ? `${Math.round(value)}%` : '';
}

export function formatRating(value: unknown): string {
  return typeof value === 'number' ? `${value.toFixed(1)} ★` : '';
}

export function applyRandomLiveTick(rows: Employee[]): {
  nextRows: Employee[];
  updated: Employee[];
} {
  const nextRows = [...rows];
  const updated: Employee[] = [];
  if (nextRows.length === 0) return { nextRows, updated };

  const visibleWindow = Math.min(25, nextRows.length);
  const picked = new Set<number>();

  // Bias 2 updates toward the top rows so cell change flashes are immediately visible
  while (picked.size < Math.min(2, visibleWindow)) {
    picked.add(Math.floor(Math.random() * visibleWindow));
  }
  if (nextRows.length > visibleWindow) {
    picked.add(Math.floor(Math.random() * nextRows.length));
  }

  let first = true;
  for (const idx of picked) {
    const emp = nextRows[idx]!;
    const delta = (Math.random() > 0.48 ? 1 : -1) * (1500 + Math.floor(Math.random() * 5500));
    const nextSalary = Math.max(78000, Math.min(260000, emp.salary + delta));
    const nextTotalComp = Math.round(nextSalary * (1 + emp.bonusPct / 100));
    const nextYoyDelta = emp.yoyDelta + Math.round(delta / 500) * 500;
    const utilDelta = Math.random() > 0.5 ? 5 : -5;
    const nextUtilization = Math.max(50, Math.min(100, emp.utilization + utilDelta));
    const lastTrend = emp.quarterlyTrend[emp.quarterlyTrend.length - 1] ?? 70;
    const nextTrendPoint = Math.max(
      20,
      Math.min(99, lastTrend + Math.round((Math.random() - 0.45) * 10)),
    );
    const nextTrend = [...emp.quarterlyTrend.slice(1), nextTrendPoint];
    const nextStatus =
      first && Math.random() > 0.55
        ? STATUSES[(STATUSES.indexOf(emp.status) + 1) % STATUSES.length]!
        : emp.status;
    first = false;

    const nextEmp: Employee = {
      ...emp,
      salary: nextSalary,
      yoyDelta: nextYoyDelta,
      totalComp: nextTotalComp,
      utilization: nextUtilization,
      quarterlyTrend: nextTrend,
      status: nextStatus,
      lastActiveAt: Date.now(),
    };
    nextRows[idx] = nextEmp;
    updated.push(nextEmp);
  }

  return { nextRows, updated };
}

export function loadSavedGridState(storageKey: string): Partial<GridState> | undefined {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as Partial<GridState>) : undefined;
  } catch {
    return undefined;
  }
}

interface OrgNodeSpec {
  name: string;
  department: Department;
  team: string;
  role: string;
  level: EmployeeLevel;
  region: Region;
  location: string;
  reports?: OrgNodeSpec[];
}

const ORG_BLUEPRINT: OrgNodeSpec = {
  name: 'Clara Vance',
  department: 'Operations',
  team: 'Executive',
  role: 'Chief Executive Officer',
  level: 'VP',
  region: 'AMER',
  location: 'San Francisco',
  reports: [
    {
      name: 'Elena Rostova',
      department: 'Engineering',
      team: 'Core Grid',
      role: 'VP of Engineering',
      level: 'VP',
      region: 'EMEA',
      location: 'Amsterdam',
      reports: [
        {
          name: 'David Chen',
          department: 'Engineering',
          team: 'Core Grid',
          role: 'Director, Core Grid',
          level: 'L7',
          region: 'AMER',
          location: 'San Francisco',
          reports: [
            {
              name: 'Noah Visser',
              department: 'Engineering',
              team: 'Core Grid',
              role: 'Staff Frontend Engineer',
              level: 'L6',
              region: 'EMEA',
              location: 'Amsterdam',
            },
            {
              name: 'Sora Takahashi',
              department: 'Engineering',
              team: 'Core Grid',
              role: 'Performance Engineer',
              level: 'L5',
              region: 'APAC',
              location: 'Tokyo',
            },
            {
              name: 'Maya Lindholm',
              department: 'Engineering',
              team: 'Core Grid',
              role: 'Core Framework Engineer',
              level: 'L5',
              region: 'EMEA',
              location: 'Berlin',
            },
            {
              name: 'Ethan Brooks',
              department: 'Engineering',
              team: 'Core Grid',
              role: 'Software Engineer',
              level: 'L4',
              region: 'AMER',
              location: 'Austin',
            },
          ],
        },
        {
          name: 'Priya Patel',
          department: 'Engineering',
          team: 'Cloud Infra',
          role: 'Director, Cloud Infra',
          level: 'L7',
          region: 'EMEA',
          location: 'London',
          reports: [
            {
              name: 'Mateo Silva',
              department: 'Engineering',
              team: 'Cloud Infra',
              role: 'Distributed Systems Engineer',
              level: 'L6',
              region: 'AMER',
              location: 'New York',
            },
            {
              name: 'Freja Sorensen',
              department: 'Engineering',
              team: 'Cloud Infra',
              role: 'Backend Architect',
              level: 'L5',
              region: 'EMEA',
              location: 'Zurich',
            },
            {
              name: 'Tariq Hassan',
              department: 'Engineering',
              team: 'Cloud Infra',
              role: 'Site Reliability Engineer',
              level: 'L4',
              region: 'EMEA',
              location: 'London',
            },
          ],
        },
        {
          name: 'Lucas van Dijk',
          department: 'Engineering',
          team: 'Web Platform',
          role: 'Team Lead, Web Platform',
          level: 'L6',
          region: 'EMEA',
          location: 'Amsterdam',
          reports: [
            {
              name: 'Anika Verma',
              department: 'Engineering',
              team: 'Web Platform',
              role: 'Senior Frontend Engineer',
              level: 'L5',
              region: 'APAC',
              location: 'Singapore',
            },
            {
              name: 'Owen Gallagher',
              department: 'Engineering',
              team: 'Web Platform',
              role: 'QA Automation Lead',
              level: 'L5',
              region: 'EMEA',
              location: 'London',
            },
            {
              name: 'Klara Novak',
              department: 'Engineering',
              team: 'Web Platform',
              role: 'Accessibility Engineer',
              level: 'L4',
              region: 'EMEA',
              location: 'Berlin',
            },
          ],
        },
      ],
    },
    {
      name: 'Sofia Lindqvist',
      department: 'Design',
      team: 'Design Systems',
      role: 'VP of Design',
      level: 'VP',
      region: 'EMEA',
      location: 'Berlin',
      reports: [
        {
          name: 'Chloe Moreau',
          department: 'Design',
          team: 'Design Systems',
          role: 'Team Lead, Design Systems',
          level: 'L6',
          region: 'EMEA',
          location: 'Amsterdam',
          reports: [
            {
              name: 'Leo Rossi',
              department: 'Design',
              team: 'Design Systems',
              role: 'Staff Product Designer',
              level: 'L5',
              region: 'EMEA',
              location: 'Zurich',
            },
            {
              name: 'Nora Bakker',
              department: 'Design',
              team: 'Design Systems',
              role: 'Visual Systems Designer',
              level: 'L4',
              region: 'EMEA',
              location: 'Amsterdam',
            },
          ],
        },
        {
          name: 'Kenji Watanabe',
          department: 'Design',
          team: 'UX Research',
          role: 'Team Lead, UX Research',
          level: 'L6',
          region: 'APAC',
          location: 'Tokyo',
          reports: [
            {
              name: 'Zoe Park',
              department: 'Design',
              team: 'UX Research',
              role: 'Senior UX Researcher',
              level: 'L5',
              region: 'AMER',
              location: 'San Francisco',
            },
            {
              name: 'Samira Haddad',
              department: 'Design',
              team: 'UX Research',
              role: 'Design Technologist',
              level: 'L4',
              region: 'EMEA',
              location: 'London',
            },
          ],
        },
      ],
    },
    {
      name: 'Marcus Sterling',
      department: 'Product',
      team: 'Enterprise Suite',
      role: 'VP of Product',
      level: 'VP',
      region: 'AMER',
      location: 'New York',
      reports: [
        {
          name: 'Nadia Al-Mansoor',
          department: 'Product',
          team: 'Enterprise Suite',
          role: 'Director, Enterprise Suite',
          level: 'L7',
          region: 'AMER',
          location: 'New York',
          reports: [
            {
              name: 'Daniel Morales',
              department: 'Product',
              team: 'Enterprise Suite',
              role: 'Senior Product Manager',
              level: 'L5',
              region: 'AMER',
              location: 'Toronto',
            },
            {
              name: 'Hannah Richter',
              department: 'Product',
              team: 'Enterprise Suite',
              role: 'Product Analyst',
              level: 'L4',
              region: 'EMEA',
              location: 'Berlin',
            },
          ],
        },
        {
          name: 'Liam O’Connor',
          department: 'Product',
          team: 'Developer Experience',
          role: 'Team Lead, Developer Experience',
          level: 'L6',
          region: 'EMEA',
          location: 'London',
          reports: [
            {
              name: 'Tessa Vermeer',
              department: 'Product',
              team: 'Developer Experience',
              role: 'Technical PM',
              level: 'L5',
              region: 'EMEA',
              location: 'Amsterdam',
            },
            {
              name: 'Julian Park',
              department: 'Product',
              team: 'Developer Experience',
              role: 'Developer Advocate',
              level: 'L4',
              region: 'AMER',
              location: 'San Francisco',
            },
          ],
        },
      ],
    },
    {
      name: 'Rajesh Kapoor',
      department: 'Sales',
      team: 'Enterprise EMEA',
      role: 'VP of Global Sales',
      level: 'VP',
      region: 'EMEA',
      location: 'London',
      reports: [
        {
          name: 'Matteo Conti',
          department: 'Sales',
          team: 'Enterprise EMEA',
          role: 'Director, Enterprise EMEA',
          level: 'L7',
          region: 'EMEA',
          location: 'Zurich',
          reports: [
            {
              name: 'Claire Dubois',
              department: 'Sales',
              team: 'Enterprise EMEA',
              role: 'Enterprise Account Executive',
              level: 'L5',
              region: 'EMEA',
              location: 'London',
            },
            {
              name: 'Bram Kuipers',
              department: 'Sales',
              team: 'Enterprise EMEA',
              role: 'Solutions Engineer',
              level: 'L5',
              region: 'EMEA',
              location: 'Amsterdam',
            },
          ],
        },
        {
          name: 'Isabella Alvarez',
          department: 'Sales',
          team: 'Enterprise AMER',
          role: 'Director, Enterprise AMER',
          level: 'L7',
          region: 'AMER',
          location: 'New York',
          reports: [
            {
              name: 'Gavin Harper',
              department: 'Sales',
              team: 'Enterprise AMER',
              role: 'Enterprise Account Executive',
              level: 'L5',
              region: 'AMER',
              location: 'Austin',
            },
            {
              name: 'Avery Morales',
              department: 'Sales',
              team: 'Solutions Eng',
              role: 'Solutions Architect',
              level: 'L5',
              region: 'AMER',
              location: 'Toronto',
            },
          ],
        },
      ],
    },
    {
      name: 'Hannah Meyer',
      department: 'Security',
      team: 'AppSec',
      role: 'VP of Security & Data',
      level: 'VP',
      region: 'EMEA',
      location: 'Zurich',
      reports: [
        {
          name: 'Sven Bergstrom',
          department: 'Security',
          team: 'AppSec',
          role: 'Team Lead, AppSec',
          level: 'L6',
          region: 'EMEA',
          location: 'Berlin',
          reports: [
            {
              name: 'Amara Okafor',
              department: 'Security',
              team: 'AppSec',
              role: 'Staff Security Engineer',
              level: 'L5',
              region: 'EMEA',
              location: 'London',
            },
            {
              name: 'Diego Alvarez',
              department: 'Security',
              team: 'Trust & Compliance',
              role: 'Compliance Lead',
              level: 'L4',
              region: 'AMER',
              location: 'New York',
            },
          ],
        },
        {
          name: 'Mei-Ling Zhou',
          department: 'Data Science',
          team: 'Platform AI',
          role: 'Director, Platform AI',
          level: 'L7',
          region: 'APAC',
          location: 'Singapore',
          reports: [
            {
              name: 'Ravi Subramanian',
              department: 'Data Science',
              team: 'Platform AI',
              role: 'Staff ML Engineer',
              level: 'L6',
              region: 'APAC',
              location: 'Singapore',
            },
            {
              name: 'Eva Kowalski',
              department: 'Data Science',
              team: 'Analytics Eng',
              role: 'Senior Analytics Engineer',
              level: 'L5',
              region: 'EMEA',
              location: 'Berlin',
            },
          ],
        },
      ],
    },
  ],
};

const ORG_BASE_SALARY_BY_LEVEL: Record<EmployeeLevel, number> = {
  L3: 102000,
  L4: 132000,
  L5: 164000,
  L6: 202000,
  L7: 238000,
  VP: 295000,
};

/** Generates a 4-level company hierarchy (`CEO -> VP -> Director/Lead -> Team`) for Tree Data mode. */
export function generateOrgTreeEmployees(): Employee[] {
  const rand = mulberry32(20261129);
  const rows: Employee[] = [];
  let nextId = 2001;

  const visit = (spec: OrgNodeSpec, parentPath: string[], managerName: string) => {
    const id = nextId++;
    const path = [...parentPath, spec.name];
    const isCeo = parentPath.length === 0;
    const base = isCeo ? 385000 : ORG_BASE_SALARY_BY_LEVEL[spec.level];
    const salary = Math.round((base + (rand() - 0.35) * 24000) / 500) * 500;
    const bonusPct = isCeo
      ? 35
      : spec.level === 'VP'
        ? 28
        : spec.level === 'L7'
          ? 22
          : spec.level === 'L6'
            ? 18
            : 12;
    const yoyDelta = Math.round(((rand() - 0.12) * 18000) / 500) * 500;
    const totalComp = Math.round(salary * (1 + bonusPct / 100));
    const parts = spec.name.split(' ');
    const first = parts[0] ?? 'user';
    const last = parts[parts.length - 1] ?? String(id);
    const trendStart = 60 + Math.floor(rand() * 24);
    const quarterlyTrend = Array.from({ length: 6 }, (_, k) =>
      Math.max(30, Math.min(99, Math.round(trendStart + k * 2.5 + (rand() - 0.4) * 12))),
    );
    const year = 2018 + Math.floor(rand() * 7);
    const month = String(1 + Math.floor(rand() * 12)).padStart(2, '0');
    const day = String(1 + Math.floor(rand() * 28)).padStart(2, '0');

    rows.push({
      id,
      name: spec.name,
      email: makeEmail(first, last, id),
      department: spec.department,
      team: spec.team,
      role: spec.role,
      level: spec.level,
      manager: managerName,
      region: spec.region,
      location: spec.location,
      status: pickStatus(rand),
      workMode: pick(WORK_MODES, rand),
      performance: Number((3.8 + rand() * 1.2).toFixed(1)),
      utilization: Math.round(70 + rand() * 26),
      projects: Math.max(1, (spec.reports?.length ?? 0) + 1 + Math.floor(rand() * 3)),
      quarterlyTrend,
      certified: rand() > 0.2,
      salary,
      bonusPct,
      yoyDelta,
      totalComp,
      hiredAt: `${year}-${month}-${day}`,
      lastActiveAt: lastActiveAt(id),
      notes: SAMPLE_NOTES[id % SAMPLE_NOTES.length]!,
      orgPath: path,
    });

    for (const child of spec.reports ?? []) {
      visit(child, path, spec.name);
    }
  };

  visit(ORG_BLUEPRINT, [], 'Board of Directors');
  return rows;
}

export function saveGridState(storageKey: string, state: GridState): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

// ---------------------------------------------------------------- Demo tab strip

/** Width in px of the faded edges of the demo tab strip (matches the CSS mask). */
const DEMO_TAB_FADE_PX = 32;

/**
 * Marks the edges of the demo tab strip that hide tabs, so the CSS can fade
 * them: `data-overflow-start` and `data-overflow-end` are present while tabs
 * are cut off on that side. On a phone the strip scrolls sideways with its
 * scrollbar hidden, so the fade is the only cue that more demos exist.
 */
export function updateDemoTabOverflow(list: HTMLElement): void {
  const max = list.scrollWidth - list.clientWidth;
  list.toggleAttribute('data-overflow-start', list.scrollLeft > 1);
  list.toggleAttribute('data-overflow-end', list.scrollLeft < max - 1);
}

/**
 * Scrolls the demo tab strip sideways so the tab `tab-btn-<tabId>` is fully
 * visible and clear of the edge fades. Only the strip scrolls, never the page,
 * so a row link followed further down the page does not jump back up.
 */
export function revealDemoTab(list: HTMLElement, tabId: string): void {
  const tab = Array.from(list.children).find((el) => el.id === `tab-btn-${tabId}`);
  if (tab) {
    const strip = list.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    const max = Math.max(0, list.scrollWidth - list.clientWidth);
    let target = list.scrollLeft;
    if (box.left < strip.left + DEMO_TAB_FADE_PX) {
      target -= strip.left + DEMO_TAB_FADE_PX - box.left;
    } else if (box.right > strip.right - DEMO_TAB_FADE_PX) {
      target += box.right - (strip.right - DEMO_TAB_FADE_PX);
    }
    target = Math.max(0, Math.min(max, Math.round(target)));
    if (target !== list.scrollLeft) list.scrollLeft = target;
  }
  updateDemoTabOverflow(list);
}

/**
 * Keeps the edge fades of the demo tab strip in step while it scrolls or
 * resizes. Returns a function that stops watching.
 */
export function watchDemoTabOverflow(list: HTMLElement): () => void {
  const update = () => updateDemoTabOverflow(list);
  update();
  list.addEventListener('scroll', update, { passive: true });
  if (typeof ResizeObserver === 'undefined') {
    window.addEventListener('resize', update);
    return () => {
      list.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }
  const observer = new ResizeObserver(update);
  observer.observe(list);
  return () => {
    list.removeEventListener('scroll', update);
    observer.disconnect();
  };
}

// ---------------------------------------------------------------- Phone layout

/**
 * Media query for the phone layout. The demo stylesheets use the same query: on a
 * narrow screen the page header is hidden visually, Theme and Density move into a
 * menu, the "try this" list collapses, and the grids take the height of their rows
 * (`heightMode: 'content'`), so the page is the only thing that scrolls.
 */
export const DEMO_NARROW_QUERY = '(max-width: 640px)';

/** Whether the screen is narrow enough for the phone layout ({@link DEMO_NARROW_QUERY}). */
export function isDemoNarrow(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(DEMO_NARROW_QUERY).matches;
}

/**
 * Calls `onChange` each time the screen switches between the phone layout and the
 * wide one (say, when a tablet is turned). Returns a function that stops watching.
 */
export function watchDemoNarrow(onChange: (narrow: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(DEMO_NARROW_QUERY);
  const listener = (e: { matches: boolean }) => onChange(e.matches);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
