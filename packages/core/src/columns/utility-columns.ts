import type { ResolvedColDef } from '../api/types.js';

/**
 * Whether a column is one the grid adds itself (selection checkboxes, detail toggles, row
 * numbers): never filtered, searched, exported, moved, edited or listed in column choosers.
 */
export function isUtilityColumn(
  col: Pick<
    ResolvedColDef<never, unknown>,
    'isSelectionColumn' | 'isDetailColumn' | 'isRowNumberColumn'
  >,
): boolean {
  return Boolean(col.isSelectionColumn || col.isDetailColumn || col.isRowNumberColumn);
}
