import '@angular/compiler';
import {
  Component,
  createComponent,
  Directive,
  inject,
  provideExperimentalZonelessChangeDetection,
  TemplateRef,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { CellRendererParams } from '@stramien/core';
import { describe, expect, it } from 'vitest';
import { AngularMountAdapter } from '../src/angular-mount-adapter.js';
import type { StCellTemplateContext } from '../src/st-cell.directive.js';

// Captures the TemplateRefs of the templates it sits on (stands in for a stCell query)
const captured: Array<TemplateRef<StCellTemplateContext<unknown, number>>> = [];
class CaptureTemplate {
  constructor() {
    captured.push(inject(TemplateRef));
  }
}
Directive({ selector: 'ng-template[capture]', standalone: true })(CaptureTemplate);

class TemplatesHost {}
Component({
  selector: 'templates-host',
  standalone: true,
  imports: [CaptureTemplate],
  template:
    '<ng-template capture let-v><b class="a">{{ v }}</b></ng-template>' +
    '<ng-template capture let-v><i class="b">{{ v }}</i></ng-template>',
})(TemplatesHost);

const params = (value: number) =>
  ({ value, formattedValue: String(value), colDef: { colId: 'v' } }) as CellRendererParams<
    unknown,
    number
  >;

describe('AngularMountAdapter stCell template changes', () => {
  it('updates a template cell in place only while its template is current', async () => {
    const app = await createApplication({
      providers: [provideExperimentalZonelessChangeDetection()],
    });
    const adapter = new AngularMountAdapter(app, app.injector);
    const hostRef = createComponent(TemplatesHost, { environmentInjector: app.injector });
    hostRef.changeDetectorRef.detectChanges();
    const [a, b] = captured;
    adapter.setTemplates(new Map([['v', a!]]));

    const cell = document.createElement('div');
    const handle = adapter.mount(cell, undefined, params(1));
    handle.update!(params(2));
    expect(cell.querySelector('.a')?.textContent).toBe('2');

    // Another template for the column: the grid must mount the cell again, not update it
    adapter.setTemplates(new Map([['v', b!]]));
    expect(handle.update).toBeUndefined();
    // No template at all: likewise, so the grid renders its own cell content
    adapter.setTemplates(new Map());
    expect(handle.update).toBeUndefined();
    // The same template again (a new map): updating in place is fine
    adapter.setTemplates(new Map([['v', a!]]));
    expect(handle.update).toBeTypeOf('function');

    handle.destroy();
    expect(cell.querySelector('.a')).toBeNull();
    hostRef.destroy();
    app.destroy();
  });
});
