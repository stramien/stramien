import { act, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type App, createApp, defineComponent, h, nextTick, ref } from 'vue';
import { StramienChartCore } from '../src/chart.js';
import { StramienChart as ReactChart } from '../src/react.js';
import type { ChartDatumClickEvent, ChartInstance } from '../src/types.js';
import { StramienChart as VueChart } from '../src/vue.js';

const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
beforeAll(() => {
  g.IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()!();
  }
  vi.restoreAllMocks();
});

/** The rows the charts in this file plot. */
interface Point {
  label: string;
  total: number;
}

const STABLE_DATA: Point[] = [
  { label: 'Alpha', total: 100 },
  { label: 'Beta', total: 200 },
];
const STABLE_VALUES = ['total'];

function mountReact(node: React.ReactNode): { host: HTMLElement; root: Root } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root: Root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  act(() => root.render(node));
  return { host, root };
}

const refProbe: {
  seen: Array<ChartInstance<Point> | null>;
  state: ChartInstance<Point> | null;
  rerender?: () => void;
} = { seen: [], state: null };

/** The common way to keep a chart in state: an inline callback ref that sets it. */
function ReactRefDemo() {
  const [chart, setChart] = useState<ChartInstance<Point> | null>(null);
  const [, setTick] = useState(0);
  refProbe.state = chart;
  refProbe.rerender = () => setTick((t) => t + 1);
  return (
    <ReactChart
      data={STABLE_DATA}
      type="column"
      category="label"
      values={STABLE_VALUES}
      chartRef={(c) => {
        refProbe.seen.push(c);
        setChart(c);
      }}
    />
  );
}

const titleProbe: { setShow?: (show: boolean) => void; rerender?: () => void } = {};

function ReactTitleDemo() {
  const [show, setShow] = useState(true);
  const [, setTick] = useState(0);
  titleProbe.setShow = setShow;
  titleProbe.rerender = () => setTick((t) => t + 1);
  const extra = show ? { title: 'Sales' } : {};
  return (
    <ReactChart
      data={STABLE_DATA}
      type="column"
      category="label"
      values={STABLE_VALUES}
      {...extra}
    />
  );
}

const reactProbe: { setVal?: (next: number) => void } = {};

function ReactChartDemo({ onClick }: { onClick: (e: ChartDatumClickEvent<Point>) => void }) {
  const [val, setV] = useState(100);
  reactProbe.setVal = setV;
  return (
    <ReactChart
      data={[
        { label: 'Alpha', total: val },
        { label: 'Beta', total: 200 },
      ]}
      type="column"
      category="label"
      values={['total']}
      onDatumClick={onClick}
    />
  );
}

describe('React StramienChart wrapper', () => {
  it('mounts, updates props reactively, emits onDatumClick, and cleans up on unmount', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    cleanups.push(() => {
      act(() => root.unmount());
      host.remove();
    });

    const clicked: string[] = [];

    act(() =>
      root.render(
        <ReactChartDemo
          onClick={(e: ChartDatumClickEvent<Point>) =>
            clicked.push(`${e.datum.category}:${e.datum.value}`)
          }
        />,
      ),
    );
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(2);

    const firstBar = host.querySelector<SVGElement>('.st-chart-bars rect')!;
    firstBar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['Alpha:100']);

    act(() => reactProbe.setVal?.(350));
    const updatedBar = host.querySelector<SVGElement>('.st-chart-bars rect')!;
    updatedBar.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['Alpha:100', 'Alpha:350']);

    act(() => root.unmount());
    expect(host.querySelector('.st-chart')).toBeNull();
  });
});

describe('React StramienChart wrapper: chart lifetime and updates', () => {
  it('keeps one chart with an inline chartRef callback that sets state', () => {
    refProbe.seen = [];
    const { host } = mountReact(<ReactRefDemo />);
    const chartEl = host.querySelector('.st-chart');
    expect(chartEl).not.toBeNull();
    expect(refProbe.state).not.toBeNull();
    const first = refProbe.state;

    act(() => refProbe.rerender?.());
    act(() => refProbe.rerender?.());
    expect(refProbe.state).toBe(first);
    expect(host.querySelectorAll('.st-chart')).toHaveLength(1);
    expect(host.querySelector('.st-chart')).toBe(chartEl);
    // Every chart the callback was given is that same one
    expect(new Set(refProbe.seen.filter(Boolean)).size).toBe(1);
  });

  it('keeps one chart with that callback in StrictMode', () => {
    refProbe.seen = [];
    const { host } = mountReact(
      <StrictMode>
        <ReactRefDemo />
      </StrictMode>,
    );
    expect(refProbe.state).not.toBeNull();
    const first = refProbe.state;
    act(() => refProbe.rerender?.());
    expect(refProbe.state).toBe(first);
    expect(host.querySelectorAll('.st-chart')).toHaveLength(1);
    expect(host.querySelectorAll('.st-chart-bars rect')).toHaveLength(2);
  });

  it('fills an object ref and empties it on unmount', () => {
    const chartRef: { current: ChartInstance<Point> | null } = { current: null };
    const { root } = mountReact(
      <ReactChart data={STABLE_DATA} category="label" values={STABLE_VALUES} chartRef={chartRef} />,
    );
    expect(chartRef.current).not.toBeNull();
    act(() => root.unmount());
    expect(chartRef.current).toBeNull();
  });

  it('does not update the chart when a render changes no option', () => {
    mountReact(<ReactTitleDemo />);
    const update = vi.spyOn(StramienChartCore.prototype, 'update');
    act(() => titleProbe.rerender?.());
    act(() => titleProbe.rerender?.());
    expect(update).not.toHaveBeenCalled();
  });

  it('clears an option when its prop is no longer passed', () => {
    const { host } = mountReact(<ReactTitleDemo />);
    const title = host.querySelector<HTMLElement>('.st-chart-title')!;
    expect(title.textContent).toBe('Sales');
    act(() => titleProbe.setShow?.(false));
    expect(title.textContent).toBe('');
    expect(host.querySelector<HTMLElement>('.st-chart-head')!.hidden).toBe(true);
  });

  it('marks points as clickable only with an onDatumClick handler', () => {
    const plain = mountReact(
      <ReactChart data={STABLE_DATA} category="label" values={STABLE_VALUES} />,
    );
    expect(plain.host.querySelectorAll('.st-chart-datum')).toHaveLength(2);
    expect(plain.host.querySelector('.st-chart-datum-clickable')).toBeNull();
    const clickable = mountReact(
      <ReactChart
        data={STABLE_DATA}
        category="label"
        values={STABLE_VALUES}
        onDatumClick={() => {}}
      />,
    );
    expect(clickable.host.querySelectorAll('.st-chart-datum-clickable')).toHaveLength(2);
  });
});

describe('Vue StramienChart wrapper: clickable points', () => {
  function mountVue(props: Record<string, unknown>): HTMLElement {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const app: App = createApp(
      defineComponent({
        setup: () => () =>
          h(VueChart, { data: STABLE_DATA, category: 'label', values: STABLE_VALUES, ...props }),
      }),
    );
    app.mount(host);
    cleanups.push(() => {
      app.unmount();
      host.remove();
    });
    return host;
  }

  it('marks points as clickable only with a datumClick listener', () => {
    const plain = mountVue({});
    expect(plain.querySelectorAll('.st-chart-datum')).toHaveLength(2);
    expect(plain.querySelector('.st-chart-datum-clickable')).toBeNull();

    const clicked: string[] = [];
    const listening = mountVue({
      onDatumClick: (e: ChartDatumClickEvent<Point>) => clicked.push(e.datum.category),
    });
    const points = listening.querySelectorAll('.st-chart-datum-clickable');
    expect(points).toHaveLength(2);
    points[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['Alpha']);
  });
});

describe('Vue StramienChart wrapper', () => {
  it('mounts, updates reactive props, emits datumClick, and cleans up on unmount', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const clicked: string[] = [];
    const amount = ref(120);

    const RootComp = defineComponent({
      setup() {
        return () =>
          h(VueChart, {
            data: [
              { label: 'One', total: amount.value },
              { label: 'Two', total: 240 },
            ],
            type: 'pie',
            category: 'label',
            values: ['total'],
            onDatumClick: (e: ChartDatumClickEvent<Point>) =>
              clicked.push(`${e.datum.category}:${e.datum.value}`),
          });
      },
    });

    const app: App = createApp(RootComp);
    app.mount(host);
    cleanups.push(() => {
      app.unmount();
      host.remove();
    });

    const slices = host.querySelectorAll('.st-chart-slices [role="graphics-symbol"]');
    expect(slices).toHaveLength(2);
    slices[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['Two:240']);

    amount.value = 500;
    await nextTick();
    const updatedSlices = host.querySelectorAll('.st-chart-slices [role="graphics-symbol"]');
    updatedSlices[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toEqual(['Two:240', 'One:500']);

    app.unmount();
    expect(host.querySelector('.st-chart')).toBeNull();
  });
});
