import { Directive, inject, input, TemplateRef } from '@angular/core';
import type {
  CellEditorComponentParams,
  CellEditorParams,
  GridApi,
  ResolvedColDef,
  RowNode,
} from '@stramien/core';

export interface StEditorTemplateContext<TData = Record<string, unknown>, TValue = unknown> {
  /** All editor params (`let-params`). */
  $implicit: CellEditorComponentParams<TData, TValue>;
  params: CellEditorComponentParams<TData, TValue>;
  /** The value when editing started. */
  value: TValue;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
  editorParams: CellEditorParams;
  /** Sets the value that will be committed (typed; no valueParser runs). */
  setValue: (value: TValue) => void;
  /** Commits (or cancels) the edit. Returns false when the validator rejected the value. */
  stopEditing: (cancel?: boolean) => boolean;
}

/**
 * Registers a custom cell editor under a name, for use as `cellEditor: 'name'` (also from
 * the function form of `cellEditor`):
 *
 * ```html
 * <ng-template stEditor="tags" let-p>
 *   <app-tags-input [value]="p.value" (valueChange)="p.setValue($event)" />
 * </ng-template>
 * ```
 *
 * `Enter` commits, `Escape` cancels and `Tab` commits and moves on; an editor that needs
 * one of those keys itself stops the key event's propagation. Focus leaving the cell
 * commits too.
 */
@Directive({
  selector: 'ng-template[stEditor]',
  standalone: true,
})
export class StEditorDirective {
  readonly name = input.required<string>({ alias: 'stEditor' });
  readonly templateRef = inject(TemplateRef<StEditorTemplateContext<any, any>>);

  /**
   * An editor template can serve rows and values of any type (the function form of
   * `cellEditor` picks it per row), so its context is loosely typed: `p.value` binds to any
   * input without `$any()`. Use a component in `cellEditors` for a fully typed editor.
   */
  static ngTemplateContextGuard(
    _dir: StEditorDirective,
    ctx: unknown,
  ): ctx is StEditorTemplateContext<any, any> {
    return true;
  }
}
