import type {
  FillHandleOptions,
  FillOperationParams,
  GridApi,
  GridOptions,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { fillSeries } from '../editing/fill-series.js';
import type { Translate } from '../i18n/locale-text.js';
import { getRawCellValue } from '../pipeline/filter-engine.js';
import type { CellRangePort } from './cell-range-port.js';
import type { EditController, PendingCellChange } from './edit-controller.js';

/** A block of cells as inclusive display indices. */
export interface FillBlock {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** What a fill shows on screen: the screen reader notice of what was filled. */
export interface FillViewPort {
  announce(message: string): void;
}

/** What the fill handle needs from the grid. */
export interface FillHost<TData> {
  /** The options in effect (read on every call: `updateOptions` replaces the object). */
  options(): GridOptions<TData>;
  getApi(): GridApi<TData>;
  getView(): FillViewPort;
  t: Translate;
  getDisplayedRows(): RowNode<TData>[];
  getDisplayedColumns(): ResolvedColDef<TData, unknown>[];
  /** The selected block: the fill selects its result. */
  range: Pick<CellRangePort, 'set'>;
  /** Which cells a column span covers: the fill skips them (see spanCoverage in col-span). */
  spanCoverage(): (node: RowNode<TData>, flatIndex: number) => boolean;
  /** The cell value pipeline: the filled values are checked and written as one undo step. */
  edits: EditController<TData>;
  /** Continues the selected values into the new cells. */
  fillSeries: typeof fillSeries;
}

/** A fill value as text, for a column of another type (dates as `YYYY-MM-DD`). */
function fillValueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  return String(value);
}

/** The fill handle (`cellSelection.handle` with `mode: 'fill'`): its settings and the fill. */
export class FillController<TData> {
  constructor(private readonly host: FillHost<TData>) {}

  /** The fill handle's settings (`cellSelection.handle`), or null when there is none. */
  handleConfig(): FillHandleOptions<TData> | null {
    const cfg = this.host.options().cellSelection;
    if (!cfg || typeof cfg !== 'object' || cfg.handle?.mode !== 'fill') return null;
    return cfg.handle;
  }

  /**
   * The fill handle was dropped: `target` is the selection it was dragged to, sharing one
   * corner with `source`. Bigger: the new cells are filled from the selected ones, per column
   * (up / down) or per row (sideways). Smaller: the cells left behind are cleared, unless
   * `suppressClearOnFillReduction`. One undo step.
   */
  apply(source: FillBlock, target: FillBlock, alt: boolean): void {
    const cfg = this.handleConfig();
    if (!cfg) return;
    const { edits, fillSeries } = this.host;
    const api = this.host.getApi();
    const rows = this.host.getDisplayedRows();
    const cols = this.host.getDisplayedColumns();
    const list: PendingCellChange<TData>[] = [];
    let skipped = 0;
    const take = (change: PendingCellChange<TData> | 'skip' | null) => {
      if (change === 'skip') skipped++;
      else if (change) list.push(change);
    };
    const fillable = (col: ResolvedColDef<TData, unknown> | undefined) =>
      Boolean(col && !col.suppressFillHandle && !isUtilityColumn(col));
    // Cells a span covers are not shown, so they are not filled either
    const covered = this.host.spanCoverage();

    const vertical = target.top !== source.top || target.bottom !== source.bottom;
    const grows = vertical
      ? target.bottom - target.top > source.bottom - source.top
      : target.right - target.left > source.right - source.left;

    if (!grows) {
      // Shrunk: clear the cells between the new and the old edge
      if (!cfg.suppressClearOnFillReduction) {
        for (let r = source.top; r <= source.bottom; r++) {
          for (let c = source.left; c <= source.right; c++) {
            if (r >= target.top && r <= target.bottom && c >= target.left && c <= target.right) {
              continue;
            }
            const node = rows[r];
            const col = cols[c];
            if (!node || !col || !fillable(col) || covered(node, c)) continue;
            take(edits.checkedCellChange(node, col, { text: '' }));
          }
        }
      }
    } else if (vertical) {
      const down = target.bottom > source.bottom;
      const count = down ? target.bottom - source.bottom : source.top - target.top;
      for (let c = source.left; c <= source.right; c++) {
        const col = cols[c];
        if (!col || !fillable(col)) continue;
        const initial: unknown[] = [];
        for (let r = source.top; r <= source.bottom; r++) {
          const node = rows[r];
          if (node) initial.push(getRawCellValue(node, col, api));
        }
        if (!down) initial.reverse();
        const values = fillSeries(initial, count, { alt });
        for (let i = 0; i < count; i++) {
          const node = rows[down ? source.bottom + 1 + i : source.top - 1 - i];
          if (!node) break;
          if (covered(node, c)) continue;
          const value = this.customFillValue(cfg, {
            initial,
            index: i,
            value: values[i],
            direction: down ? 'down' : 'up',
            node,
            col,
          });
          take(edits.checkedCellChange(node, col, { value }));
        }
      }
    } else {
      const right = target.right > source.right;
      const count = right ? target.right - source.right : source.left - target.left;
      for (let r = source.top; r <= source.bottom; r++) {
        const node = rows[r];
        if (!node) continue;
        const initial: unknown[] = [];
        for (let c = source.left; c <= source.right; c++) {
          const col = cols[c];
          if (col && !isUtilityColumn(col)) initial.push(getRawCellValue(node, col, api));
        }
        if (!right) initial.reverse();
        const values = fillSeries(initial, count, { alt });
        for (let i = 0; i < count; i++) {
          const c = right ? source.right + 1 + i : source.left - 1 - i;
          const col = cols[c];
          if (!col) break;
          if (!fillable(col) || covered(node, c)) continue;
          const value = this.customFillValue(cfg, {
            initial,
            index: i,
            value: values[i],
            direction: right ? 'right' : 'left',
            node,
            col,
          });
          // Another column: through text, so it gets that column's type
          take(
            edits.checkedCellChange(node, col, {
              text: fillValueText(value),
              plain: typeof value === 'number',
            }),
          );
        }
      }
    }

    const applied = edits.applyCellValueChanges(list, 'fill');
    skipped += list.length - applied.length;
    // Select the result; the focus end is where the fill went, so that end is in view
    const upOrLeft = target.top < source.top || target.left < source.left;
    this.host.range.set(
      upOrLeft
        ? { rowIndex: target.bottom, colIndex: target.right }
        : { rowIndex: target.top, colIndex: target.left },
      upOrLeft
        ? { rowIndex: target.top, colIndex: target.left }
        : { rowIndex: target.bottom, colIndex: target.right },
    );
    this.host
      .getView()
      .announce(
        skipped > 0
          ? this.host.t('filledCellsSkipped', { count: applied.length, skipped })
          : this.host.t('filledCells', { count: applied.length }),
      );
  }

  private customFillValue(
    cfg: FillHandleOptions<TData>,
    p: {
      initial: unknown[];
      index: number;
      value: unknown;
      direction: FillOperationParams<TData>['direction'];
      node: RowNode<TData>;
      col: ResolvedColDef<TData, unknown>;
    },
  ): unknown {
    if (!cfg.setFillValue) return p.value;
    const api = this.host.getApi();
    const custom = cfg.setFillValue({
      initialValues: [...p.initial],
      currentIndex: p.index,
      currentCellValue: getRawCellValue(p.node, p.col, api),
      direction: p.direction,
      value: p.value,
      node: p.node,
      data: p.node.data,
      colDef: p.col,
      api,
    });
    return custom === false ? p.value : custom;
  }
}
