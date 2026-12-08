import type { ColDef } from '../api/types.js';

/**
 * Builds typed column definitions for rows of type `TData`. Call it once with the row type,
 * then call the result with a field of `TData` and the rest of the column: the column's value
 * type comes from that field, so `valueFormatter`, `valueGetter`, `cellRenderer` and the other
 * callbacks get a typed `params.value`, and a misspelled field is a type error.
 *
 * ```ts
 * const col = colDef<Sale>();
 * const columnDefs = [
 *   col('region'),
 *   col('revenue', { valueFormatter: (p) => p.value.toFixed(2) }), // p.value: number
 *   col('revenue', { ...currencyColumn<Sale>({ currency: 'EUR' }) }),
 * ];
 * ```
 *
 * It takes top-level keys of `TData` only. For a dot-path (`'address.city'`), write a plain
 * `ColDef<TData, string>` instead. At runtime it only adds `field` to the definition.
 */
export function colDef<TData>(): <K extends Extract<keyof TData, string>>(
  field: K,
  def?: Omit<ColDef<TData, TData[K]>, 'field'>,
) => ColDef<TData, TData[K]> {
  return (field, def) => ({ ...def, field });
}
