import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  type OnDestroy,
  signal,
} from '@angular/core';
import { type GridApi, type GridDensity, StramienGridComponent } from '@stramien/angular';
import { StramienChartComponent } from '@stramien/angular/charts';
import { DEMO_THEME_BASE, type DemoThemeId, getDemoThemeClass } from './demo-data';
import {
  type AnyRow,
  INSTANT_SAMPLE,
  parseInstantJson,
  REGION_CHART_REFERENCE_LINES,
  REGION_CHART_TITLE,
  REGION_CHART_VALUES,
  SHOWCASES,
  showcaseHeightMode,
  showcaseOptions,
} from './showcases';

/** One showcase grid: its intro, the grid, and for the instant grid a JSON box. */
@Component({
  selector: 'app-showcase-panel',
  standalone: true,
  imports: [StramienGridComponent, StramienChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="region" [attr.aria-labelledby]="'tab-btn-' + id()">
      <div class="demo-showcase-intro">
        <h2>{{ sc().title }}</h2>
        <details class="demo-try" [open]="!narrow()">
          <summary>{{ sc().tagline }}</summary>
          <ul>
            @for (tip of sc().tryThis; track tip) {
              <li>{{ tip }}</li>
            }
          </ul>
        </details>
      </div>
      @if (id() === 'instant') {
        <div class="demo-instant">
          <textarea
            spellcheck="false"
            aria-label="JSON rows"
            [value]="json"
            (input)="json = $any($event.target).value"
          ></textarea>
          <div class="demo-instant-actions">
            <button type="button" class="demo-btn-primary" (click)="showJson()">Show in Grid</button>
            <span role="alert">{{ error() }}</span>
          </div>
        </div>
      }
      @if (id() === 'charts' && showcaseApi(); as api) {
        <div [class]="'demo-charts-deck ' + themeClass()">
          <stramien-chart
            [api]="api"
            type="column"
            [title]="regionChart.title"
            category="region"
            [values]="regionChart.values"
            [referenceLines]="regionChart.referenceLines"
            [height]="220"
            clickAction="filter"
          />
          <stramien-chart
            [api]="api"
            type="donut"
            title="Revenue Share by Product"
            category="product"
            [values]="['revenue']"
            [height]="220"
            clickAction="filter"
          />
        </div>
      }
      <section
        [class]="'demo-showcase-grid ' + (sc().fitContent ? 'demo-showcase-grid-fit ' : '') + themeClass()"
      >
        <!-- A new version mounts a fresh grid (the instant grid picks its columns again) -->
        @for (v of [version()]; track v) {
          @let o = opts();
          <stramien-grid
            [rowData]="o.rowData"
            [columnDefs]="o.columnDefs"
            [getRowId]="o.getRowId"
            [globalSearch]="o.globalSearch"
            [columnChooser]="o.columnChooser"
            [initialSortModel]="o.initialSortModel"
            [rowClassRules]="o.rowClassRules"
            [getRowHref]="o.getRowHref"
            [allowedUrlSchemes]="o.allowedUrlSchemes"
            [contextMenu]="o.contextMenu"
            [cardLayout]="o.cardLayout"
            [rowSelection]="o.rowSelection"
            [rowDragManaged]="o.rowDragManaged"
            [fitColumns]="o.fitColumns"
            [getRowClass]="o.getRowClass"
            [pinnedBottomSummary]="o.pinnedBottomSummary"
            [getContextMenuItems]="o.getContextMenuItems"
            [treeColumnId]="o.treeColumnId"
            [autoGroupColumn]="o.autoGroupColumn"
            [groupDefaultExpanded]="o.groupDefaultExpanded"
            [cellSelection]="o.cellSelection"
            [rowNumbers]="o.rowNumbers"
            [find]="o.find"
            [csvExport]="o.csvExport"
            [excelExport]="o.excelExport"
            [pivotMode]="o.pivotMode"
            [pivotRowTotals]="o.pivotRowTotals"
            [pivotPanelShow]="o.pivotPanelShow"
            [rowGroupPanelShow]="o.rowGroupPanelShow"
            [rowModelType]="o.rowModelType"
            [serverSideDatasource]="o.serverSideDatasource"
            [paginationPageSize]="o.paginationPageSize"
            [heightMode]="heightMode()"
            [rowHeight]="o.rowHeight"
            [enableCellChangeFlash]="o.enableCellChangeFlash"
            [layoutToggle]="o.layoutToggle"
            [galleryLayout]="o.galleryLayout"
            [filterPanel]="o.filterPanel"
            [layout]="o.layout"
            [locale]="o.locale"
            [plugins]="o.plugins"
            [theme]="baseTheme()"
            [density]="density()"
            (gridReady)="onGridReady($event.api)"
          />
        }
      </section>
    </div>
  `,
})
export class ShowcasePanelComponent implements OnDestroy {
  readonly id = input.required<string>();
  /** The region chart above the charts showcase. */
  readonly regionChart = {
    title: REGION_CHART_TITLE,
    values: REGION_CHART_VALUES,
    referenceLines: REGION_CHART_REFERENCE_LINES,
  };
  /** From the pickers next to the tabs. */
  readonly theme = input<DemoThemeId>('auto');
  readonly density = input<GridDensity>('default');
  /** Phone layout: the "try this" list starts closed and the grid takes its rows' height. */
  readonly narrow = input(false);
  readonly baseTheme = computed(() => DEMO_THEME_BASE[this.theme()]);
  readonly themeClass = computed(() => getDemoThemeClass(this.theme()));
  readonly sc = computed(() => SHOWCASES.find((s) => s.id === this.id())!);
  readonly heightMode = computed(() => showcaseHeightMode(this.sc(), this.narrow()));
  readonly rows = signal<Record<string, unknown>[] | null>(null);
  readonly version = signal(0);
  readonly error = signal('');
  readonly showcaseApi = signal<GridApi<AnyRow> | null>(null);
  // biome-ignore lint/suspicious/noExplicitAny: showcase grids hold different row types
  readonly opts = computed<any>(() => {
    const rows = this.rows();
    return showcaseOptions(this.sc(), rows ? { rowData: rows } : {});
  });
  json = INSTANT_SAMPLE;
  private stop: (() => void) | null = null;

  // biome-ignore lint/suspicious/noExplicitAny: showcase grids hold different row types
  onGridReady(api: GridApi<any>): void {
    this.stop?.();
    this.stop = this.sc().start?.(api) ?? null;
    this.showcaseApi.set(api);
  }

  showJson(): void {
    const parsed = parseInstantJson(this.json);
    if ('error' in parsed) {
      this.error.set(parsed.error);
      return;
    }
    this.error.set('');
    this.rows.set(parsed.rows);
    this.showcaseApi.set(null);
    this.version.update((v) => v + 1);
  }

  ngOnDestroy(): void {
    this.stop?.();
  }
}
