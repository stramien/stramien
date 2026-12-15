import type { GridApi, GridThemeMode } from '@stramien/core';
import {
  defineComponent,
  h,
  isProxy,
  mergeProps,
  onBeforeUnmount,
  onMounted,
  type PropType,
  ref,
  toRaw,
  watch,
} from 'vue';
import { createChart } from './chart.js';
import { changedOptions } from './option-diff.js';
import type {
  ChartAggFunc,
  ChartClickAction,
  ChartDatumClickEvent,
  ChartInstance,
  ChartLocaleText,
  ChartOptions,
  ChartReferenceLine,
  ChartScope,
  ChartSeriesInput,
  ChartType,
} from './types.js';

/**
 * Every chart option, each given (`undefined` for unset). The component builds its options as
 * this, so a `ChartOptions` key added to the chart fails the typecheck until the component has
 * a prop for it and passes it on.
 */
type EveryChartOption<TData> = ChartOptions<TData> & Record<keyof ChartOptions<TData>, unknown>;

function unwrapRaw<T>(val: T): T {
  return isProxy(val) ? toRaw(val) : val;
}

export interface StramienChartExpose {
  refresh: () => void;
  exportSvg: (fileName?: string) => string;
  exportPng: (fileName?: string) => Promise<void>;
}

export const StramienChart = defineComponent({
  name: 'StramienChart',
  inheritAttrs: false,
  props: {
    api: { type: Object as PropType<GridApi<any> | undefined>, default: undefined },
    data: { type: Array as PropType<any[] | undefined>, default: undefined },
    type: { type: String as PropType<ChartType>, default: undefined },
    scope: { type: String as PropType<ChartScope>, default: undefined },
    category: { type: String, default: undefined },
    values: { type: Array as PropType<ChartSeriesInput<any>[]>, default: undefined },
    xField: { type: String, default: undefined },
    yField: { type: String, default: undefined },
    sizeField: { type: String, default: undefined },
    stacked: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    aggFunc: { type: String as PropType<ChartAggFunc>, default: undefined },
    maxSlices: { type: Number, default: undefined },
    title: { type: String, default: undefined },
    subtitle: { type: String, default: undefined },
    legend: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    gridlines: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    dataLabels: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    referenceLines: { type: Array as PropType<ChartReferenceLine[]>, default: undefined },
    height: { type: Number, default: undefined },
    theme: { type: String as PropType<GridThemeMode>, default: undefined },
    clickAction: { type: String as PropType<ChartClickAction>, default: undefined },
    ariaLabel: { type: String, default: undefined },
    emptyMessage: { type: String, default: undefined },
    localeText: {
      type: Object as PropType<Partial<ChartLocaleText>>,
      default: undefined,
    },
    /**
     * The `@datum-click` listener. Declared as a prop only so that the component can tell
     * whether there is one: points are shown as clickable only when a click does something.
     */
    onDatumClick: {
      type: [Function, Array] as PropType<
        ((e: ChartDatumClickEvent<any>) => void) | Array<(e: ChartDatumClickEvent<any>) => void>
      >,
      default: undefined,
    },
  },
  emits: {
    datumClick: (_e: ChartDatumClickEvent<any>) => true,
  },
  setup(props, { emit, expose, attrs }) {
    const hostRef = ref<HTMLDivElement | null>(null);
    let chart: ChartInstance<any> | null = null;
    /** The options the chart has now. */
    let applied: ChartOptions<any> = {};
    // One function for the life of the component: a new inline listener is not a changed option
    const forwardDatumClick = (e: ChartDatumClickEvent<any>) => emit('datumClick', e);

    const snapshotOptions = (): EveryChartOption<any> => {
      const rawData = props.data ? props.data.map((r) => unwrapRaw(r)) : undefined;
      return {
        api: unwrapRaw(props.api),
        data: rawData,
        type: props.type,
        scope: props.scope,
        category: props.category,
        values: props.values,
        xField: props.xField,
        yField: props.yField,
        sizeField: props.sizeField,
        stacked: props.stacked,
        aggFunc: props.aggFunc,
        maxSlices: props.maxSlices,
        title: props.title,
        subtitle: props.subtitle,
        legend: props.legend,
        gridlines: props.gridlines,
        dataLabels: props.dataLabels,
        referenceLines: props.referenceLines,
        height: props.height,
        theme: props.theme,
        clickAction: props.clickAction,
        ariaLabel: props.ariaLabel,
        emptyMessage: props.emptyMessage,
        localeText: props.localeText,
        onDatumClick: props.onDatumClick ? forwardDatumClick : undefined,
      };
    };

    onMounted(() => {
      if (!hostRef.value) return;
      applied = snapshotOptions();
      chart = createChart(hostRef.value, applied);
    });

    // Runs on every render of the parent that passes the props again. An inline
    // `:values="['a']"` is a new array each time: only options that really changed go to the
    // chart, as each `update()` reads the data again and draws the whole chart anew.
    watch(snapshotOptions, (next) => {
      if (!chart) return;
      const changes = changedOptions(applied, next);
      if (!changes) return;
      applied = next;
      chart.update(changes);
    });

    onBeforeUnmount(() => {
      chart?.destroy();
      chart = null;
    });

    expose<StramienChartExpose>({
      refresh: () => chart?.refresh(),
      exportSvg: (fileName?: string) => chart?.exportSvg(fileName) ?? '',
      exportPng: (fileName?: string) => chart?.exportPng(fileName) ?? Promise.resolve(),
    });

    return () => h('div', mergeProps({ ref: hostRef, style: { width: '100%' } }, attrs));
  },
});

export { createChart, StramienChartCore } from './chart.js';
export { attachGridCharts, gridCharts } from './plugin/grid-charts-plugin.js';
export type {
  ChartAggFunc,
  ChartClickAction,
  ChartDatum,
  ChartDatumClickEvent,
  ChartInstance,
  ChartLocaleText,
  ChartOptions,
  ChartReferenceLine,
  ChartReferenceLineTone,
  ChartScope,
  ChartSeriesDef,
  ChartSeriesInput,
  ChartType,
  ChartValueAxis,
  GridChartsHandle,
  GridChartsOptions,
} from './types.js';
