import { Directive, inject, input, TemplateRef } from '@angular/core';
import type { GridApi, RowNode } from '@stramien/core';

export interface StDetailTemplateContext<TData = Record<string, unknown>> {
  $implicit: TData;
  data: TData;
  node: RowNode<TData>;
  api: GridApi<TData>;
}

@Directive({
  selector: 'ng-template[stDetail]',
  standalone: true,
})
export class StDetailDirective<TData = Record<string, unknown>> {
  /**
   * Optional type-inference binding: pass `[stDetail]="rowData()"` to get full
   * strict TypeScript inference on `let-row` inside Angular templates.
   */
  readonly stDetail = input<readonly TData[] | TData | ''>('');
  readonly templateRef = inject(TemplateRef<StDetailTemplateContext<TData>>);

  static ngTemplateContextGuard<TData>(
    _dir: StDetailDirective<TData>,
    ctx: unknown,
  ): ctx is StDetailTemplateContext<TData> {
    return true;
  }
}
