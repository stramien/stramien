import '@angular/compiler';
import {
  ChangeDetectionStrategy,
  Component,
  createComponent,
  Directive,
  inject,
  provideZonelessChangeDetection,
  TemplateRef,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { CellEditorComponentParams, CellRendererParams } from '@stramien/core';
import { describe, expect, it, vi } from 'vitest';
import { AngularMountAdapter } from '../modular/src/angular-mount-adapter.js';
import type { StCellTemplateContext } from '../modular/src/st-cell.directive.js';
import type { StEditorTemplateContext } from '../modular/src/st-editor.directive.js';

// Decorators applied by hand: vitest's esbuild does not emit Angular-style decorators
class PlainFieldCell {
  params?: CellRendererParams<unknown, number>;
}
Component({
  selector: 'plain-field-cell',
  standalone: true,
  template: '<span class="plain">{{ params?.value }}</span>',
})(PlainFieldCell);

class DeclaredInputCell {
  params?: CellRendererParams<unknown, number>;
}
Component({
  selector: 'declared-input-cell',
  standalone: true,
  inputs: ['params'],
  template: '<span class="declared">{{ params?.value }}</span>',
})(DeclaredInputCell);

class OnPushPlainFieldCell {
  params?: CellRendererParams<unknown, number>;
}
Component({
  selector: 'on-push-plain-field-cell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<span class="on-push">{{ params?.value }}</span>',
})(OnPushPlainFieldCell);

async function createAdapter() {
  const app = await createApplication({
    providers: [provideZonelessChangeDetection()],
  });
  const detachView = vi.spyOn(app, 'detachView');
  return { adapter: new AngularMountAdapter(app, app.injector), app, detachView };
}

const params = (value: number) =>
  ({ value, formattedValue: String(value), colDef: { colId: 'v' } }) as CellRendererParams<
    unknown,
    number
  >;

describe('AngularMountAdapter', () => {
  it('passes params to components that declare them as a plain field', async () => {
    const { adapter, app } = await createAdapter();
    const cell = document.createElement('div');
    const handle = adapter.mount(cell, PlainFieldCell, params(42));
    expect(cell.querySelector('.plain')?.textContent).toBe('42');
    handle.destroy();
    app.destroy();
  });

  it('uses setInput for components that declare a params input', async () => {
    const { adapter, app, detachView } = await createAdapter();
    const cell = document.createElement('div');
    const handle = adapter.mount(cell, DeclaredInputCell, params(7));
    expect(cell.querySelector('.declared')?.textContent).toBe('7');
    handle.destroy();
    expect(detachView).toHaveBeenCalledTimes(1);
    app.destroy();
  });

  it('updates a mounted component in place with new params', async () => {
    const { adapter, app } = await createAdapter();
    for (const Cell of [PlainFieldCell, DeclaredInputCell, OnPushPlainFieldCell]) {
      const cell = document.createElement('div');
      const handle = adapter.mount(cell, Cell, params(1));
      const span = cell.querySelector('span');
      handle.update?.(params(2));
      expect(cell.querySelector('span')).toBe(span);
      expect(span?.textContent).toBe('2');
      handle.destroy();
    }
    app.destroy();
  });
});

// Custom cell editors
class TagsEditorComponent {
  params?: CellEditorComponentParams<unknown, string[]>;
  add(): void {
    this.params?.setValue([...(this.params.value ?? []), 'Odido']);
  }
}
Component({
  selector: 'tags-editor',
  standalone: true,
  template:
    '<button class="add" (click)="add()">add</button><span class="tags">{{ params?.value?.join(",") }}</span>',
})(TagsEditorComponent);

// Captures the TemplateRef of the template it sits on (stands in for a stEditor query)
let capturedTemplate: TemplateRef<StEditorTemplateContext<unknown, string>> | null = null;
class CaptureTemplate {
  constructor() {
    capturedTemplate = inject(TemplateRef);
  }
}
Directive({ selector: 'ng-template[capture]', standalone: true })(CaptureTemplate);

class EditorTemplateHost {}
Component({
  selector: 'editor-template-host',
  standalone: true,
  imports: [CaptureTemplate],
  template:
    '<ng-template capture let-p><input class="tpl-input" [value]="p.value" (input)="p.setValue($any($event.target).value)" /></ng-template>',
})(EditorTemplateHost);

const editorParams = (value: unknown, editorName?: string) => {
  const setValue = vi.fn();
  const stopEditing = vi.fn(() => true);
  return {
    params: {
      value,
      data: {},
      node: { id: '1' },
      colDef: { colId: 'v' },
      api: {},
      editorParams: {},
      editorName,
      eGridCell: document.createElement('div'),
      setValue,
      stopEditing,
    } as unknown as CellEditorComponentParams,
    setValue,
  };
};

describe('AngularMountAdapter editors', () => {
  it('mounts an editor component with params and lets it set a value', async () => {
    const { adapter, app, detachView } = await createAdapter();
    expect(adapter.canMountEditor(TagsEditorComponent, 'tags')).toBe(true);
    expect(adapter.canMountEditor(undefined, 'unknown')).toBe(false);
    const cell = document.createElement('div');
    const { params: p, setValue } = editorParams(['KPN'], 'tags');
    const handle = adapter.mountEditor(cell, TagsEditorComponent, p);
    expect(cell.querySelector('.tags')?.textContent).toBe('KPN');
    cell.querySelector<HTMLButtonElement>('.add')!.click();
    expect(setValue).toHaveBeenCalledWith(['KPN', 'Odido']);
    handle.destroy();
    expect(detachView).toHaveBeenCalledTimes(1);
    app.destroy();
  });

  it('mounts a stEditor template registered by name', async () => {
    const { adapter, app } = await createAdapter();
    const hostRef = createComponent(EditorTemplateHost, { environmentInjector: app.injector });
    hostRef.changeDetectorRef.detectChanges();
    adapter.setEditorTemplates(new Map([['ssid', capturedTemplate!]]));
    expect(adapter.canMountEditor(undefined, 'ssid')).toBe(true);

    const cell = document.createElement('div');
    const { params: p, setValue } = editorParams('Corp', 'ssid');
    const handle = adapter.mountEditor(cell, undefined, p);
    const input = cell.querySelector<HTMLInputElement>('.tpl-input')!;
    expect(input.value).toBe('Corp');
    input.value = 'Guest';
    input.dispatchEvent(new Event('input'));
    expect(setValue).toHaveBeenCalledWith('Guest');
    handle.destroy();
    expect(cell.querySelector('.tpl-input')).toBeNull();
    hostRef.destroy();
    app.destroy();
  });
});

let capturedCellTemplate: TemplateRef<StCellTemplateContext<unknown, string>> | null = null;
class CaptureCellTemplate {
  constructor() {
    capturedCellTemplate = inject(TemplateRef);
  }
}
Directive({ selector: 'ng-template[captureCell]', standalone: true })(CaptureCellTemplate);

class CellTemplateHost {}
Component({
  selector: 'cell-template-host',
  standalone: true,
  imports: [CaptureCellTemplate],
  template:
    '<ng-template captureCell let-v let-sub="subtitle"><span class="v">{{ v }}</span><small class="sub">{{ sub }}</small></ng-template>',
})(CellTemplateHost);

describe('AngularMountAdapter stCell context', () => {
  it('exposes the cell subtitle and updates it in place', async () => {
    const { adapter, app } = await createAdapter();
    const hostRef = createComponent(CellTemplateHost, { environmentInjector: app.injector });
    hostRef.changeDetectorRef.detectChanges();
    adapter.setTemplates(new Map([['v', capturedCellTemplate!]]));
    const cell = document.createElement('div');
    const p = { ...params(1), subtitle: 'mdm:a' } as CellRendererParams<unknown, number>;
    const handle = adapter.mount(cell, undefined, p);
    expect(cell.querySelector('.sub')?.textContent).toBe('mdm:a');
    handle.update!({ ...p, subtitle: 'mdm:b' });
    expect(cell.querySelector('.sub')?.textContent).toBe('mdm:b');
    handle.destroy();
    hostRef.destroy();
    app.destroy();
  });
});
