import type { ResolvedColDef } from '../api/types.js';

/**
 * The line between a pinned zone and the centre, in px: the border of a row's pinned segment
 * (`.st-row-pinned-left` / `.st-row-pinned-right`) and of the header's pinned zones.
 */
export const PINNED_EDGE_PX = 1;

/** How wide the pinned zones of a body row are, their edge lines included (0 without one). */
export interface PinnedWidths {
  left: number;
  right: number;
}

/**
 * The pinned zones' widths. A body row is one element: its pinned cells sit in sticky segments
 * at its two ends, inside the centre scroller, so these are the parts of that scroller's width
 * the scrolling columns do not get.
 */
export function pinnedZoneWidths(zones: {
  left: readonly Pick<ResolvedColDef<unknown, unknown>, 'width'>[];
  right: readonly Pick<ResolvedColDef<unknown, unknown>, 'width'>[];
}): PinnedWidths {
  const width = (cols: readonly { width: number }[]) =>
    cols.length === 0 ? 0 : cols.reduce((sum, c) => sum + c.width, 0) + PINNED_EDGE_PX;
  return { left: width(zones.left), right: width(zones.right) };
}
