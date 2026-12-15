import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type ElementRef,
  EventEmitter,
  effect,
  inject,
  input,
  Output,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type ChartAggFunc,
  type ChartClickAction,
  type ChartDatumClickEvent,
  type ChartInstance,
  type ChartLocaleText,
  type ChartOptions,
  type ChartReferenceLine,
  type ChartScope,
  type ChartSeriesInput,
  type ChartType,
  createChart,
} from '@stramien/charts';
import type { GridApi, GridThemeMode } from '@stramien/core';

/**
 * Every chart option, each given (`undefined` for unset). The component builds its options as
 * this, so a `ChartOptions` key added to the chart fails the typecheck until the component has
 * an input for it and passes it on.
 */
type EveryChartOption<TData> = ChartOptions<TData> & Record<keyof ChartOptions<TData>, unknown>;

@Component({
  selector: 'stramien-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #chartHost class="st-chart-angular-host"></div>`,
  styles: `
    @layer stramien.base {
      :host {
        display: block;
        width: 100%;
      }
      .st-chart-angular-host {
        width: 100%;
      }
    }
  `,
})
export class StramienChartComponent<TData = Record<string, unknown>> {
  private readonly destroyRef = inject(DestroyRef);
  private readonly chartHost = viewChild.required<ElementRef<HTMLElement>>('chartHost');

  readonly api = input<GridApi<TData> | undefined>(undefined);
  readonly data = input<TData[] | undefined>(undefined);
  readonly type = input<ChartType | undefined>(undefined);
  readonly scope = input<ChartScope | undefined>(undefined);
  readonly category = input<string | undefined>(undefined);
  readonly values = input<Array<ChartSeriesInput<TData>> | undefined>(undefined);
  readonly xField = input<string | undefined>(undefined);
  readonly yField = input<string | undefined>(undefined);
  readonly sizeField = input<string | undefined>(undefined);
  readonly stacked = input<boolean | undefined>(undefined);
  readonly aggFunc = input<ChartAggFunc | undefined>(undefined);
  readonly maxSlices = input<number | undefined>(undefined);
  readonly title = input<string | undefined>(undefined);
  readonly subtitle = input<string | undefined>(undefined);
  readonly legend = input<boolean | undefined>(undefined);
  readonly gridlines = input<boolean | undefined>(undefined);
  readonly dataLabels = input<boolean | undefined>(undefined);
  readonly referenceLines = input<ChartReferenceLine[] | undefined>(undefined);
  readonly height = input<number | undefined>(undefined);
  readonly theme = input<GridThemeMode | undefined>(undefined);
  readonly clickAction = input<ChartClickAction | undefined>(undefined);
  readonly ariaLabel = input<string | undefined>(undefined);
  readonly emptyMessage = input<string | undefined>(undefined);
  readonly localeText = input<Partial<ChartLocaleText> | undefined>(undefined);

  /**
   * Fired when a bar, slice or point is clicked or activated with Enter or Space. An
   * `EventEmitter` and not `output()`, because it can tell whether anyone listens: points are
   * shown as clickable only when a click does something.
   */
  @Output() readonly datumClick = new EventEmitter<ChartDatumClickEvent<TData>>();

  private chart: ChartInstance<TData> | null = null;
  private readonly emitDatumClick = (e: ChartDatumClickEvent<TData>) => this.datumClick.emit(e);

  constructor() {
    afterNextRender(() => {
      const options = this.buildOptions();
      untracked(() => {
        this.chart = createChart<TData>(this.chartHost().nativeElement, options);
      });
    });

    effect(() => {
      const options = this.buildOptions();
      const chart = this.chart;
      if (!chart) return;
      untracked(() => {
        chart.update(options);
      });
    });

    this.destroyRef.onDestroy(() => {
      this.chart?.destroy();
      this.chart = null;
    });
  }

  getChart(): ChartInstance<TData> | null {
    return this.chart;
  }

  private buildOptions(): EveryChartOption<TData> {
    return {
      api: this.api(),
      data: this.data(),
      type: this.type(),
      scope: this.scope(),
      category: this.category(),
      values: this.values(),
      xField: this.xField(),
      yField: this.yField(),
      sizeField: this.sizeField(),
      stacked: this.stacked(),
      aggFunc: this.aggFunc(),
      maxSlices: this.maxSlices(),
      title: this.title(),
      subtitle: this.subtitle(),
      legend: this.legend(),
      gridlines: this.gridlines(),
      dataLabels: this.dataLabels(),
      referenceLines: this.referenceLines(),
      height: this.height(),
      theme: this.theme(),
      clickAction: this.clickAction(),
      ariaLabel: this.ariaLabel(),
      emptyMessage: this.emptyMessage(),
      localeText: this.localeText(),
      // `observed` is missing before RxJS 7.2: the handler is then always passed, as before
      onDatumClick: this.datumClick.observed === false ? undefined : this.emitDatumClick,
    };
  }
}
