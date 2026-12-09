import type { ColumnDefItem } from '../api/types.js';
import { inferColumnDefs, inferredColumnsSignature } from '../columns/infer-columns.js';
import type { AnyRowGridModule, ColumnInferencePort, CoreModuleHost } from '../core/grid-module.js';

/**
 * Column inference as an opt-in module (`inferColumnsModule`, no option keys): a grid given
 * `rowData` and no `columnDefs` picks its columns from the data (see inferColumnDefs). This
 * file is the only one the grid core reaches the inference through, so a grid created without
 * the module leaves inferColumnDefs and the column type presets it uses out of the bundle.
 * `inferColumnDefs` and the column type helpers stay public, standalone functions of both
 * entries.
 *
 * Without the module, a grid without `columnDefs` shows no columns and warns once in
 * development (see GridCore.resolveColumnDefs).
 */

/** What the inference reads of the grid core: the rows it samples. */
export type ColumnInferenceHost<TData> = Pick<CoreModuleHost<TData>, 'options' | 'rowModel'>;

/** The columns picked from the data, kept while the data has the same fields and types. */
export class InferredColumns<TData> implements ColumnInferencePort<TData> {
  /** Columns picked from the data (no `columnDefs`), with their signature. */
  private inferredColumns: { signature: string; defs: ColumnDefItem<TData>[] } | null = null;

  constructor(private readonly host: ColumnInferenceHost<TData>) {}

  get current(): ColumnDefItem<TData>[] | null {
    return this.inferredColumns?.defs ?? null;
  }

  /**
   * Columns picked from the data. Inferred columns keep their objects while the data has the
   * same fields and types, so the user's widths and order stay.
   */
  resolve(): ColumnDefItem<TData>[] {
    // Only a sample is looked at: no need to map every row on each recompute
    const nodes = this.host.rowModel.getAllNodes();
    const sample =
      nodes.length > 0
        ? nodes.slice(0, 100).map((n) => n.data)
        : (this.host.options.rowData ?? []).slice(0, 100);
    const defs = inferColumnDefs<TData>(sample);
    const signature = inferredColumnsSignature(defs as ColumnDefItem<unknown>[]);
    if (this.inferredColumns?.signature === signature) return this.inferredColumns.defs;
    this.inferredColumns = { signature, defs };
    return defs;
  }

  reset(): void {
    this.inferredColumns = null;
  }
}

/** Has only a core half: it gives the grid's column inference (see CoreFeature.columnInference). */
export const inferColumnsModule: AnyRowGridModule = {
  id: 'inferColumns',
  core: (host) => ({ columnInference: new InferredColumns(host) }),
};
