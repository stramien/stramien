import { Directive, inject, input, TemplateRef } from '@angular/core';
import type { GridApi, ResolvedColDef, RowNode } from '@stramien/core';

export interface StCellTemplateContext<TData = Record<string, unknown>, TValue = unknown> {
  $implicit: TValue;
  value: TValue;
  formattedValue: string;
  /** The column's `cellSubtitle` for this cell (`''` when it has none), e.g. `let-sub="subtitle"`. */
  subtitle: string;
  data: TData;
  node: RowNode<TData>;
  colDef: ResolvedColDef<TData, TValue>;
  api: GridApi<TData>;
}

@Directive({
  selector: 'ng-template[stCell]',
  standalone: true,
})
export class StCellDirective<TData = Record<string, unknown>, TValue = unknown> {
  readonly colId = input.required<string>({ alias: 'stCell' });
  /**
   * Optional type-inference binding: `[stCellRows]="rowData()"` types `let-row="data"`
   * (and `node`) as the grid's row type in strict templates.
   */
  readonly rows = input<readonly TData[] | undefined>(undefined, { alias: 'stCellRows' });
  readonly templateRef = inject(TemplateRef<StCellTemplateContext<TData, TValue>>);

  static ngTemplateContextGuard<TData, TValue>(
    _dir: StCellDirective<TData, TValue>,
    ctx: unknown,
  ): ctx is StCellTemplateContext<TData, TValue> {
    return true;
  }
}
