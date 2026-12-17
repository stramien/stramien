import { ChangeDetectionStrategy, Component } from '@angular/core';
import { StramienGridBase } from '@stramien/angular/modular';
import { createGrid, type GridApi, type GridOptions } from '@stramien/core';

/**
 * The Stramien grid with every feature. For a smaller bundle with only the features you pass,
 * use `StramienGridComponent` from `@stramien/angular/modular`.
 *
 * Docs ship in the packages: node_modules/@stramien/angular/llms.txt maps them.
 *
 * The template and styles are the same as those of the modular component
 * (modular/src/st-grid.component.ts); a test checks that the two stay equal.
 */
@Component({
  selector: 'stramien-grid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #gridHost class="st-grid-angular-host"></div>`,
  // In a cascade layer, so a height the app gives <stramien-grid> (unlayered CSS) always wins,
  // although component styles are added after the app's
  styles: `
    @layer stramien.base {
      :host {
        display: block;
        width: 100%;
        height: 100%;
      }
      .st-grid-angular-host {
        width: 100%;
        height: 100%;
      }
      :host(.st-grid-content-height),
      :host(.st-grid-content-height) .st-grid-angular-host {
        height: auto;
      }
    }
  `,
})
export class StramienGridComponent<
  TData = Record<string, unknown>,
> extends StramienGridBase<TData> {
  protected createGridApi(el: HTMLElement, options: GridOptions<TData>): GridApi<TData> {
    return createGrid<TData>(el, options);
  }
}
