import type { ResolvedColDef } from '../api/types.js';

export const PIVOT_GROUP_COL_ID = '__st_pivot_group__';

/**
 * A column the grid adds for the row keys: pivot mode's group column, or the automatic group
 * column of row grouping. Group rows show their key path (in copies and exports too) and sort
 * by their level's grouped column; data rows leave it blank.
 */
export function buildGroupColumn<TData>(
  colId: string,
  headerName: string,
  keyLabel: (key: string, level: number) => string,
): ResolvedColDef<TData, unknown> {
  return {
    colId,
    field: colId,
    headerName,
    width: 220,
    minWidth: 80,
    maxWidth: 1000,
    resizable: true,
    movable: false,
    sortable: true,
    pinned: 'left',
    hide: false,
    searchable: false,
    wrapText: false,
    autoHeight: false,
    filter: false,
    editable: false,
    headerGroupPath: [],
    pivotRole: 'group',
    // The key of each level, with its ancestors' keys for copies and exports
    valueFormatter: ({ node }) =>
      node?.isGroupRow
        ? (node.treePath ?? []).map((key, level) => keyLabel(key, level)).join(' › ')
        : '',
  };
}
