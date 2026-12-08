import { StramienChart } from '@stramien/charts/react';
import { type GridApi, type GridDensity, type GridOptions, StramienGrid } from '@stramien/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEMO_THEME_BASE,
  type DemoThemeId,
  getDemoThemeClass,
  revealDemoTab,
  watchDemoTabOverflow,
} from './demo-data';
import {
  type AnyRow,
  INSTANT_SAMPLE,
  parseInstantJson,
  SHOWCASES,
  showcaseOptions,
  tabFromHash,
} from './showcases';

const TABS = [
  { id: 'employees', title: 'Employees' },
  ...SHOWCASES.map((s) => ({ id: s.id, title: s.title })),
];

/** The tab in the URL hash, following hash changes (row links, the tab bar). */
export function useHashTab(): string {
  const [tab, setTab] = useState(() => tabFromHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setTab(tabFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return tab;
}

/** The demo links; the current one is scrolled into view on narrow screens. */
export function DemoTabs({ current }: { current: string }) {
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => watchDemoTabOverflow(listRef.current!), []);
  useEffect(() => revealDemoTab(listRef.current!, current), [current]);
  return (
    <nav ref={listRef} className="demo-tabs" aria-label="Demos">
      {TABS.map((t) => (
        <a
          key={t.id}
          id={`tab-btn-${t.id}`}
          href={`#${t.id}`}
          className="demo-tab"
          aria-current={t.id === current ? 'page' : undefined}
        >
          {t.title}
        </a>
      ))}
    </nav>
  );
}

/** One showcase grid: its intro, the grid, and for the instant grid a JSON box. */
export function ShowcasePanel({
  id,
  theme,
  density,
}: {
  id: string;
  theme: DemoThemeId;
  density: GridDensity;
}) {
  const sc = SHOWCASES.find((s) => s.id === id)!;
  const [rows, setRows] = useState<Record<string, unknown>[] | null>(null);
  const [json, setJson] = useState(INSTANT_SAMPLE);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [showcaseApi, setShowcaseApi] = useState<GridApi<AnyRow> | null>(null);
  // Theme and density come from the pickers next to the tabs
  const look = { theme: DEMO_THEME_BASE[theme], density };
  const options = useMemo(
    () => showcaseOptions(sc, rows ? { rowData: rows } : {}) as GridOptions<AnyRow>,
    [sc, rows],
  );
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stopRef.current?.();
      stopRef.current = null;
    },
    [],
  );
  const onGridReady = ({ api }: { api: GridApi<AnyRow> }) => {
    stopRef.current?.();
    stopRef.current = sc.start?.(api) ?? null;
    setShowcaseApi(api);
  };

  return (
    <section aria-labelledby={`tab-btn-${id}`}>
      <div className="demo-showcase-intro">
        <h2>{sc.title}</h2>
        <p>{sc.tagline}</p>
        <ul>
          {sc.tryThis.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </div>
      {id === 'instant' && (
        <div className="demo-instant">
          <textarea
            value={json}
            spellCheck={false}
            aria-label="JSON rows"
            onChange={(e) => setJson(e.target.value)}
          />
          <div className="demo-instant-actions">
            <button
              type="button"
              className="demo-btn-primary"
              onClick={() => {
                const parsed = parseInstantJson(json);
                if ('error' in parsed) {
                  setError(parsed.error);
                } else {
                  setError('');
                  setRows(parsed.rows);
                  setVersion((v) => v + 1);
                }
              }}
            >
              Show in grid
            </button>
            <span role="alert">{error}</span>
          </div>
        </div>
      )}
      {id === 'charts' && showcaseApi && (
        <div className={`demo-charts-deck ${getDemoThemeClass(theme)}`.trim()}>
          <StramienChart
            api={showcaseApi}
            type="column"
            title="Revenue & Profit by Region"
            category="region"
            values={['revenue', 'profit']}
            height={220}
            clickAction="filter"
          />
          <StramienChart
            api={showcaseApi}
            type="donut"
            title="Revenue Share by Product"
            category="product"
            values={['revenue']}
            height={220}
            clickAction="filter"
          />
        </div>
      )}
      <section
        className={`demo-showcase-grid${sc.fitContent ? ' demo-showcase-grid-fit' : ''} ${getDemoThemeClass(theme)}`}
      >
        {/* A new key mounts a fresh grid for new instant rows (columns are picked again) */}
        <StramienGrid key={version} {...options} {...look} onGridReady={onGridReady} />
      </section>
    </section>
  );
}
