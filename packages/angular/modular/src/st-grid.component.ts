import {
  ChangeDetectionStrategy,
  Component,
  effect,
  type InputSignal,
  input,
  untracked,
} from '@angular/core';
import {
  createGridCore,
  type GridApi,
  type GridModule,
  type GridOptions,
} from '@stramien/core/modular';
import { StramienGridBase } from './st-grid-base';

/** Whether two module lists hold the same modules in the same order. */
function sameModules(
  a: readonly unknown[] | undefined,
  b: readonly unknown[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((module, i) => module === b[i]);
}

/**
 * The Stramien grid with only the feature modules passed in `modules` (none by default), so a
 * bundler leaves the others out. `modules` is read once, when the grid is created.
 *
 * The template and styles are the same as those of `StramienGridComponent` in
 * `@stramien/angular` (src/st-grid.component.ts); a test checks that the two stay equal.
 *
 * Docs ship in the packages: node_modules/@stramien/angular/llms.txt maps them.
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
  /** The feature modules of the grid. Read once, when the grid is created. */
  readonly modules: InputSignal<readonly GridModule<TData>[] | undefined> = input<
    readonly GridModule<TData>[] | undefined
  >(undefined);

  private createdModules: readonly GridModule<TData>[] | undefined;
  private created = false;
  private modulesWarned = false;

  constructor() {
    super();
    effect(() => {
      const modules = this.modules();
      untracked(() => {
        if (!this.created || this.modulesWarned || sameModules(this.createdModules, modules)) {
          return;
        }
        this.modulesWarned = true;
        console.warn(
          '[stramien] StramienGridComponent: `modules` changed after the grid was created; the change is ignored. Recreate the component (for example with @if) to use other modules.',
        );
      });
    });
  }

  protected createGridApi(el: HTMLElement, options: GridOptions<TData>): GridApi<TData> {
    this.created = true;
    this.createdModules = this.modules();
    return createGridCore<TData>(el, options, this.createdModules);
  }
}
