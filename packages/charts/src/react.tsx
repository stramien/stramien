import { type CSSProperties, type Ref, useEffect, useRef } from 'react';
import { createChart } from './chart.js';
import { changedOptions } from './option-diff.js';
import type { ChartDatumClickEvent, ChartInstance, ChartOptions } from './types.js';

export interface StramienChartProps<TData = Record<string, unknown>> extends ChartOptions<TData> {
  className?: string;
  style?: CSSProperties;
  chartRef?: Ref<ChartInstance<TData> | null>;
}

export function StramienChart<TData = Record<string, unknown>>(props: StramienChartProps<TData>) {
  const { className, style, chartRef, onDatumClick, ...rest } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ChartInstance<TData> | null>(null);
  const onDatumClickRef = useRef(onDatumClick);
  onDatumClickRef.current = onDatumClick;
  // One function for the life of the component: a new inline handler is not a changed option
  const forwardDatumClick = useRef((ev: ChartDatumClickEvent<TData>) =>
    onDatumClickRef.current?.(ev),
  ).current;

  const options: ChartOptions<TData> = {
    ...rest,
    onDatumClick: onDatumClick ? forwardDatumClick : undefined,
  };
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** The options the chart has now. */
  const appliedRef = useRef(options);

  // The chart lives as long as the component. It does not depend on `chartRef`: an inline
  // callback ref is a new function on every render and must not rebuild the chart.
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const chart = createChart<TData>(el, optionsRef.current);
    instanceRef.current = chart;
    appliedRef.current = optionsRef.current;
    return () => {
      chart.destroy();
      instanceRef.current = null;
    };
  }, []);

  // Hands the chart to `chartRef`, the way React does for a `ref` on an element
  useEffect(() => {
    if (!chartRef) return;
    if (typeof chartRef === 'function') {
      chartRef(instanceRef.current);
      return () => {
        chartRef(null);
      };
    }
    const objectRef = chartRef as { current: ChartInstance<TData> | null };
    objectRef.current = instanceRef.current;
    return () => {
      objectRef.current = null;
    };
  }, [chartRef]);

  // After every render, but the chart only hears about options that changed
  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    const changes = changedOptions(appliedRef.current, optionsRef.current);
    if (!changes) return;
    appliedRef.current = optionsRef.current;
    chart.update(changes);
  });

  return <div ref={hostRef} className={className} style={{ width: '100%', ...style }} />;
}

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
