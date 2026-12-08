// StramienGridComponent of the built package (see built-package.ts): input changes, content
// template changes and destroy. Without a build this suite is skipped locally and fails in CI.
import '@angular/compiler';
import {
  type ApplicationRef,
  Component,
  type ComponentRef,
  createComponent,
  provideExperimentalZonelessChangeDetection,
  signal,
  type Type,
  type WritableSignal,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { ColumnDefItem, GridApi } from '@stramien/core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { gridPath, requireBuiltPackage } from './built-package.js';

const built = requireBuiltPackage();

interface Row {
  id: number;
  region: string;
  revenue: number;
}

const rows: Row[] = [
  { id: 1, region: 'EMEA', revenue: 400 },
  { id: 2, region: 'Americas', revenue: 300 },
  { id: 3, region: 'APAC', revenue: 200 },
];
const getRowId = ({ data }: { data: Row }) => String(data.id);

/** A component whose template holds a grid with an optional `stCell` template for region. */
interface TemplateHost {
  showTemplate: WritableSignal<boolean>;
  rows: Row[];
  getRowId: typeof getRowId;
  /** Set from the grid's gridReady output. */
  api: GridApi<Row> | null;
}

let app: ApplicationRef;
let refs: Array<ComponentRef<unknown>> = [];

async function mount<T>(component: Type<T>, inputs: Record<string, unknown> = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ref = createComponent(component, {
    environmentInjector: app.injector,
    hostElement: host,
  });
  for (const [name, value] of Object.entries(inputs)) ref.setInput(name, value);
  app.attachView(ref.hostView);
  refs.push(ref as ComponentRef<unknown>);
  await settle();
  return { ref, host };
}

async function settle() {
  for (let i = 0; i < 3; i++) {
    app.tick();
    await new Promise((r) => setTimeout(r, 0));
  }
}

function destroy(ref: ComponentRef<unknown>) {
  ref.destroy();
  refs = refs.filter((r) => r !== ref);
}

const cellTexts = (host: HTMLElement, colId: string) =>
  [...host.querySelectorAll(`.st-body-viewport .st-cell[data-st-col-id="${colId}"]`)].map((c) =>
    c.textContent?.trim(),
  );

afterEach(() => {
  for (const ref of refs) {
    (ref.location.nativeElement as HTMLElement).remove();
    ref.destroy();
  }
  refs = [];
});

describe.runIf(built)('StramienGridComponent (built package)', () => {
  // biome-ignore lint/suspicious/noExplicitAny: classes of a module loaded at run time
  let StramienGridComponent: Type<any>;
  let Host: Type<TemplateHost>;

  beforeAll(async () => {
    const mod = await import(/* @vite-ignore */ gridPath);
    StramienGridComponent = mod.StramienGridComponent;
    app = await createApplication({ providers: [provideExperimentalZonelessChangeDetection()] });

    // Decorator applied by hand: vitest's esbuild does not emit Angular-style decorators
    class HostComponent implements TemplateHost {
      showTemplate = signal(false);
      rows = rows;
      getRowId = getRowId;
      api: GridApi<Row> | null = null;
    }
    Component({
      selector: 'grid-template-host',
      standalone: true,
      imports: [mod.StramienGridComponent, mod.StCellDirective],
      template: `
        <stramien-grid [rowData]="rows" [columnDefs]="[{ field: 'region' }, { field: 'revenue' }]"
          [getRowId]="getRowId" (gridReady)="api = $event.api">
          @if (showTemplate()) {
            <ng-template stCell="region" let-value>
              <b class="tpl-region">[{{ value }}]</b>
            </ng-template>
          }
        </stramien-grid>
      `,
    })(HostComponent);
    Host = HostComponent;
  });

  it('sends a changed rowData input to api.updateOptions, and only what changed', async () => {
    const columnDefs: ColumnDefItem<Row>[] = [{ field: 'region' }, { field: 'revenue' }];
    const { ref, host } = await mount(StramienGridComponent, {
      rowData: rows,
      columnDefs,
      getRowId,
    });
    const api = ref.instance.getApi() as GridApi<Row>;
    const updateOptions = vi.spyOn(api, 'updateOptions');
    expect(cellTexts(host, 'region')).toEqual(['EMEA', 'Americas', 'APAC']);

    const next = [...rows, { id: 4, region: 'Nordics', revenue: 100 }];
    ref.setInput('rowData', next);
    await settle();
    expect(updateOptions).toHaveBeenCalledTimes(1);
    expect(updateOptions).toHaveBeenLastCalledWith({ rowData: next });
    expect(cellTexts(host, 'region')).toEqual(['EMEA', 'Americas', 'APAC', 'Nordics']);

    // The same array again is not a change (Object.is), so nothing is sent
    ref.setInput('rowData', next);
    await settle();
    expect(updateOptions).toHaveBeenCalledTimes(1);
  });

  it('sends a changed columnDefs input to api.updateOptions', async () => {
    const { ref, host } = await mount(StramienGridComponent, {
      rowData: rows,
      columnDefs: [{ field: 'region' }],
      getRowId,
    });
    const api = ref.instance.getApi() as GridApi<Row>;
    const updateOptions = vi.spyOn(api, 'updateOptions');
    expect(host.querySelector('.st-body-viewport .st-cell[data-st-col-id="revenue"]')).toBeNull();

    const columnDefs: ColumnDefItem<Row>[] = [
      { field: 'region' },
      { field: 'revenue', headerName: 'Revenue' },
    ];
    ref.setInput('columnDefs', columnDefs);
    await settle();
    expect(updateOptions).toHaveBeenCalledTimes(1);
    expect(updateOptions).toHaveBeenLastCalledWith({ columnDefs });
    expect(cellTexts(host, 'revenue')).toEqual(['400', '300', '200']);
  });

  it('refreshes the cells when a content template comes or goes', async () => {
    const { ref, host } = await mount(Host);
    const tpl = () => [...host.querySelectorAll('.tpl-region')].map((n) => n.textContent);
    expect(cellTexts(host, 'region')).toEqual(['EMEA', 'Americas', 'APAC']);
    expect(tpl()).toEqual([]);

    ref.instance.showTemplate.set(true);
    await settle();
    expect(tpl()).toEqual(['[EMEA]', '[Americas]', '[APAC]']);

    ref.instance.showTemplate.set(false);
    await settle();
    expect(tpl()).toEqual([]);
    expect(cellTexts(host, 'region')).toEqual(['EMEA', 'Americas', 'APAC']);
  });

  it('destroys the grid and the views of its template cells with the component', async () => {
    const baseline = app.viewCount;
    const { ref, host } = await mount(Host);
    ref.instance.showTemplate.set(true);
    await settle();
    expect(host.querySelectorAll('.tpl-region')).toHaveLength(3);
    // The host view plus one embedded view per template cell
    expect(app.viewCount).toBe(baseline + 4);

    const api = ref.instance.api!;
    const apiDestroy = vi.spyOn(api, 'destroy');
    expect(host.querySelector('stramien-grid .st-grid')).not.toBeNull();

    destroy(ref);
    expect(apiDestroy).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.st-grid')).toBeNull();
    expect(host.querySelector('.tpl-region')).toBeNull();
    expect(app.viewCount).toBe(baseline);
    host.remove();
  });
});
