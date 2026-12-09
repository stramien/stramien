import {
  type ApplicationRef,
  ChangeDetectorRef,
  type ComponentRef,
  createComponent,
  type EnvironmentInjector,
  reflectComponentType,
  type TemplateRef,
  type Type,
} from '@angular/core';
import type {
  CellEditorComponentParams,
  CellRendererParams,
  ComponentMountAdapter,
  DetailCellRendererParams,
  MountedComponentHandle,
} from '@stramien/core';
import type { StCellTemplateContext } from './st-cell.directive';
import type { StDetailTemplateContext } from './st-detail.directive';
import type { StEditorTemplateContext } from './st-editor.directive';

export interface StCellRendererComponent<TData = Record<string, unknown>, TValue = unknown> {
  params?: CellRendererParams<TData, TValue>;
}

/** A component used as a custom cell editor receives the editor params as `params`. */
export interface StCellEditorComponent<TData = Record<string, unknown>, TValue = unknown> {
  params?: CellEditorComponentParams<TData, TValue>;
}

export interface StDetailRendererComponent<TData = Record<string, unknown>> {
  params?: DetailCellRendererParams<TData>;
}

function isAngularComponentClass(value: unknown): value is Type<unknown> {
  return typeof value === 'function' && 'ɵcmp' in value;
}

/**
 * Passes `params` to a mounted component. Uses setInput when the component declares a
 * `params` input (signal or decorator); otherwise assigns the plain property. setInput on
 * an undeclared input does not throw (it only logs NG0303 in dev mode), so it cannot be
 * used as a try/catch probe.
 */
function setParams(compRef: ComponentRef<unknown>, renderer: Type<unknown>, params: unknown): void {
  const declaresInput = reflectComponentType(renderer)?.inputs.some(
    (input) => input.templateName === 'params' || input.propName === 'params',
  );
  if (declaresInput) {
    compRef.setInput('params', params);
  } else {
    (compRef.instance as { params?: unknown }).params = params;
    // A plain field assignment does not mark an OnPush component dirty (setInput does)
    compRef.injector.get(ChangeDetectorRef).markForCheck();
  }
}

export class AngularMountAdapter implements ComponentMountAdapter {
  private templateMap = new Map<string, TemplateRef<StCellTemplateContext<any, any>>>();
  private detailTemplate: TemplateRef<StDetailTemplateContext<any>> | null = null;
  private editorTemplateMap = new Map<string, TemplateRef<StEditorTemplateContext<any, any>>>();

  constructor(
    private readonly appRef: ApplicationRef,
    private readonly envInjector: EnvironmentInjector,
  ) {}

  setTemplates(map: Map<string, TemplateRef<StCellTemplateContext<any, any>>>): void {
    this.templateMap = map;
  }

  setEditorTemplates(map: Map<string, TemplateRef<StEditorTemplateContext<any, any>>>): void {
    this.editorTemplateMap = map;
  }

  canMountEditor(editor: unknown, name: string | undefined): boolean {
    if (name && this.editorTemplateMap.has(name)) return true;
    return isAngularComponentClass(editor);
  }

  mountEditor(
    container: HTMLElement,
    editor: unknown,
    params: CellEditorComponentParams<any, any>,
  ): MountedComponentHandle {
    const templateRef = params.editorName
      ? this.editorTemplateMap.get(params.editorName)
      : undefined;
    if (templateRef) {
      const context: StEditorTemplateContext<any, any> = {
        $implicit: params,
        params,
        value: params.value,
        data: params.data,
        node: params.node,
        colDef: params.colDef,
        api: params.api,
        editorParams: params.editorParams,
        setValue: params.setValue,
        stopEditing: params.stopEditing,
      };
      const viewRef = templateRef.createEmbeddedView(context);
      this.appRef.attachView(viewRef);
      for (const node of viewRef.rootNodes) {
        container.appendChild(node);
      }
      viewRef.detectChanges();
      return {
        destroy: () => {
          this.appRef.detachView(viewRef);
          viewRef.destroy();
        },
      };
    }

    if (isAngularComponentClass(editor)) {
      const host = document.createElement('div');
      host.style.display = 'contents';
      container.appendChild(host);
      const compRef = createComponent(editor, {
        environmentInjector: this.envInjector,
        hostElement: host,
      });
      setParams(compRef, editor, params);
      this.appRef.attachView(compRef.hostView);
      compRef.changeDetectorRef.detectChanges();
      return {
        destroy: () => {
          this.appRef.detachView(compRef.hostView);
          compRef.destroy();
        },
      };
    }

    return { destroy: () => {} };
  }

  setDetailTemplate(tpl: TemplateRef<StDetailTemplateContext<any>> | null): void {
    this.detailTemplate = tpl;
  }

  canMount(renderer: unknown, colId: string): boolean {
    if (this.templateMap.has(colId)) return true;
    return isAngularComponentClass(renderer);
  }

  canMountDetail(renderer: unknown): boolean {
    if (this.detailTemplate) return true;
    return isAngularComponentClass(renderer);
  }

  mountDetail(
    container: HTMLElement,
    renderer: unknown,
    params: DetailCellRendererParams<any>,
  ): MountedComponentHandle {
    if (this.detailTemplate) {
      const context: StDetailTemplateContext<any> = {
        $implicit: params.data,
        data: params.data,
        node: params.node,
        api: params.api,
      };
      const viewRef = this.detailTemplate.createEmbeddedView(context);
      this.appRef.attachView(viewRef);
      for (const node of viewRef.rootNodes) {
        container.appendChild(node);
      }
      viewRef.detectChanges();

      return {
        update: (next) => {
          const p = next as unknown as DetailCellRendererParams<any>;
          Object.assign(viewRef.context, { $implicit: p.data, data: p.data, node: p.node });
          viewRef.detectChanges();
        },
        destroy: () => {
          this.appRef.detachView(viewRef);
          viewRef.destroy();
        },
      };
    }

    if (isAngularComponentClass(renderer)) {
      const host = document.createElement('div');
      host.style.display = 'contents';
      container.appendChild(host);

      const compRef = createComponent(renderer, {
        environmentInjector: this.envInjector,
        hostElement: host,
      });

      setParams(compRef, renderer, params);

      this.appRef.attachView(compRef.hostView);
      compRef.changeDetectorRef.detectChanges();

      return {
        update: (next) => {
          setParams(compRef, renderer, next);
          compRef.changeDetectorRef.detectChanges();
        },
        destroy: () => {
          this.appRef.detachView(compRef.hostView);
          compRef.destroy();
        },
      };
    }

    return { destroy: () => {} };
  }

  mount(
    container: HTMLElement,
    renderer: unknown,
    params: CellRendererParams<any, any>,
  ): MountedComponentHandle {
    const templateRef = this.templateMap.get(params.colDef.colId);
    if (templateRef) {
      const context: StCellTemplateContext<any, any> = {
        $implicit: params.value,
        value: params.value,
        formattedValue: params.formattedValue,
        subtitle: params.subtitle ?? '',
        data: params.data,
        node: params.node,
        colDef: params.colDef,
        api: params.api,
      };
      const viewRef = templateRef.createEmbeddedView(context);
      this.appRef.attachView(viewRef);
      for (const node of viewRef.rootNodes) {
        container.appendChild(node);
      }
      viewRef.detectChanges();

      const colId = params.colDef.colId;
      const update = (next: CellRendererParams<any, any>) => {
        Object.assign(viewRef.context, {
          $implicit: next.value,
          value: next.value,
          formattedValue: next.formattedValue,
          subtitle: next.subtitle ?? '',
          data: next.data,
          node: next.node,
        });
        viewRef.detectChanges();
      };
      const isCurrent = () => this.templateMap.get(colId) === templateRef;
      return {
        // Only while the column's template is current: without `update` the grid destroys
        // this view on refresh and renders the cell again (another template, or no template)
        get update() {
          return isCurrent() ? update : undefined;
        },
        destroy: () => {
          this.appRef.detachView(viewRef);
          viewRef.destroy();
        },
      };
    }

    if (isAngularComponentClass(renderer)) {
      const host = document.createElement('div');
      host.style.display = 'contents';
      container.appendChild(host);

      const compRef = createComponent(renderer, {
        environmentInjector: this.envInjector,
        hostElement: host,
      });

      setParams(compRef, renderer, params);

      this.appRef.attachView(compRef.hostView);
      compRef.changeDetectorRef.detectChanges();

      return {
        update: (next) => {
          setParams(compRef, renderer, next);
          compRef.changeDetectorRef.detectChanges();
        },
        destroy: () => {
          this.appRef.detachView(compRef.hostView);
          compRef.destroy();
        },
      };
    }

    return { destroy: () => {} };
  }
}
