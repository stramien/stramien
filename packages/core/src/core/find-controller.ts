import type {
  FindChangedEvent,
  FindMatch,
  GridApi,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import { getFormattedCellValue, getRawCellValue } from '../pipeline/filter-engine.js';
import { normalizeForSearch } from '../pipeline/search-query.js';
import type { FindRenderState } from '../renderer/find-view.js';
import { countMatches, type FindActive, type FindCell, findIndexOf, findMatchAt } from './find.js';

/** The find matches of a row without any, shared by every such row. */
const NO_FIND_CELLS: readonly FindCell[] = Object.freeze([]);

/** What find shows on screen: the highlights and the bar, and scrolling to the active match. */
export interface FindViewPort {
  setFindState(state: FindRenderState | null): void;
  scrollCellIntoView(rowId: string, colId: string): void;
}

/** What find needs from the grid. */
export interface FindHost<TData> {
  getApi(): GridApi<TData>;
  /** The find view (the module's renderer half), or undefined until it is set up. */
  getView(): FindViewPort | undefined;
  /**
   * The rows find looks at: every client-side row that passes the filters, over all pages,
   * with grouping and tree data the rows inside collapsed groups too; server-side, the loaded
   * rows. The same array as long as the rows did not change.
   */
  getRows(): readonly RowNode<TData>[];
  getNodeById(id: string): RowNode<TData> | undefined;
  /** Whether client-side rows form a hierarchy (tree data or row grouping). */
  isClientSideHierarchy(): boolean;
  getDisplayedColumns(): readonly ResolvedColDef<TData, unknown>[];
  /** The column showing the group row labels while rows are grouped, or null. */
  getGroupLabelColumnId(): string | null;
  groupRowLabel(node: RowNode<TData>): string;
  /** Whether a cell is covered by a spanning cell, by flat displayed column index. */
  spanCoverage(): (node: RowNode<TData>, flatIndex: number) => boolean;
  /** Expands the given collapsed groups (tree data parents), in order. */
  expandAncestors(rowIds: readonly string[]): void;
  emitFindChanged(payload: FindChangedEvent<TData>): void;
}

/**
 * Find in the grid: the query, the matches over every searched row and column, the active
 * match, and the per-row count cache a transaction reuses.
 */
export class FindController<TData> {
  private findQuery = '';
  private findCells: FindCell[] = [];
  private findTotal = 0;
  private findActive: FindActive | null = null;
  /** Total and active match the last findChanged reported. */
  private findReported = '';
  /** The rows and the columns the matches were counted over. */
  private findRowsRef: readonly RowNode<TData>[] | null = null;
  private findColsKey = '';
  /**
   * The matches of each row (no group rows or rows with children), for the query and columns
   * in `findCacheKey`. A transaction counts only its own rows again (see `findDirtyRows`);
   * every other recount starts over.
   */
  private findRowCache = new Map<string, readonly FindCell[]>();
  private findCacheKey = '';
  /** Set by a transaction while it recomputes: the rows find must count again. */
  private findDirtyRows: ReadonlySet<string> | null = null;

  constructor(private readonly host: FindHost<TData>) {}

  /** The find text as typed or set. */
  getQuery(): string {
    return this.findQuery;
  }

  getTotal(): number {
    return this.findTotal;
  }

  /** The rows the matches were last counted over (null before the first count, after destroy). */
  get countedRows(): readonly RowNode<TData>[] | null {
    return this.findRowsRef;
  }

  /** The next recount counts only these rows again (a transaction). */
  markDirty(ids: ReadonlySet<string>): void {
    this.findDirtyRows = ids;
  }

  /** The next recount counts every row again. */
  markAllDirty(): void {
    this.findDirtyRows = null;
  }

  /**
   * Ends a transaction: when its rows were not counted, their cached counts are stale, so the
   * next recount starts over.
   */
  settleDirty(): void {
    if (this.findDirtyRows !== null) this.findCacheKey = '';
    this.findDirtyRows = null;
  }

  /** Drops the cached per-row counts: the next recount counts every row again. */
  invalidateCache(): void {
    this.findCacheKey = '';
  }

  /** The collapsed groups (tree data parents) above a row, outermost first. */
  private collapsedAncestorIds(rowId: string): string[] {
    if (!this.host.isClientSideHierarchy()) return [];
    const ids: string[] = [];
    let parentId = this.host.getNodeById(rowId)?.parentId;
    while (parentId) {
      const parent = this.host.getNodeById(parentId);
      if (!parent) break;
      if (!parent.expanded) ids.push(parent.id);
      parentId = parent.parentId;
    }
    return ids.reverse();
  }

  private findColumnsKey(): string {
    return this.host
      .getDisplayedColumns()
      .map((c) => c.colId)
      .join('\u0001');
  }

  /** Counts again when the rows or columns changed without a recompute. */
  syncIfStale(): void {
    if (!this.findQuery.trim()) return;
    if (this.findRowsRef === this.host.getRows() && this.findColsKey === this.findColumnsKey())
      return;
    this.refresh('data');
  }

  /** The text a cell shows, as find matches it. */
  private findCellText(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>): string {
    if (node.isGroupRow && col.colId === this.host.getGroupLabelColumnId()) {
      return this.host.groupRowLabel(node);
    }
    const api = this.host.getApi();
    return getFormattedCellValue(node, col, getRawCellValue(node, col, api), api);
  }

  /**
   * How often find's normalised query occurs in a cell. A number column without a
   * `valueFormatter` shows `12,345`; when that text has no match, its raw `12345` is tried, so
   * both spellings find the cell (matches are not added up: highlights index the shown text).
   */
  private findCellCount(node: RowNode<TData>, col: ResolvedColDef<TData, unknown>, q: string) {
    const count = countMatches(this.findCellText(node, col), q);
    if (count > 0 || col.dataType !== 'number' || col.valueFormatter) return count;
    const raw = getRawCellValue(node, col, this.host.getApi());
    return typeof raw === 'number' ? countMatches(String(raw), q) : 0;
  }

  /**
   * Finds the matches again: every cell of the displayed columns over all pages and inside
   * collapsed groups, in display order. With `dirty` (a transaction), rows outside it keep the
   * matches counted before, as long as the query and the columns are the same.
   */
  private computeFind(dirty: ReadonlySet<string> | null = null): void {
    const q = normalizeForSearch(this.findQuery.trim());
    this.findCells = [];
    this.findTotal = 0;
    if (!q) {
      this.findRowCache.clear();
      return;
    }
    const nodes = this.host.getRows();
    this.findRowsRef = nodes;
    this.findColsKey = this.findColumnsKey();
    const cacheKey = `${q}\u0002${this.findColsKey}`;
    if (dirty && cacheKey === this.findCacheKey) {
      for (const id of dirty) this.findRowCache.delete(id);
    } else {
      this.findRowCache.clear();
      this.findCacheKey = cacheKey;
    }
    const flat = this.host.getDisplayedColumns();
    const cols = flat
      .map((col, index) => ({ col, index }))
      .filter(({ col }) => !isUtilityColumn(col));
    const covered = this.host.spanCoverage();
    const countRow = (node: RowNode<TData>): readonly FindCell[] => {
      let cells: FindCell[] | null = null;
      for (const { col, index } of cols) {
        // A covered cell (colSpan) is not shown
        if (covered(node, index)) continue;
        const count = this.findCellCount(node, col, q);
        if (count === 0) continue;
        if (!cells) cells = [];
        cells.push({ rowId: node.id, colId: col.colId, count });
      }
      return cells ?? NO_FIND_CELLS;
    };
    for (const node of nodes) {
      let cells: readonly FindCell[] | undefined;
      if (node.isGroupRow || node.hasChildren) {
        // Group rows show aggregates and keys of rows below them: always counted again
        this.findRowCache.delete(node.id);
        cells = countRow(node);
      } else {
        cells = this.findRowCache.get(node.id);
        if (!cells) {
          cells = countRow(node);
          this.findRowCache.set(node.id, cells);
        }
      }
      for (const cell of cells) {
        this.findCells.push(cell);
        this.findTotal += cell.count;
      }
    }
  }

  /**
   * After the find text (`'query'`: the first match becomes active) or the rows and columns
   * changed (`'data'`: the active match stays when it still exists).
   */
  refresh(reason: 'query' | 'data'): void {
    const dirty = reason === 'data' ? this.findDirtyRows : null;
    this.findDirtyRows = null;
    if (!this.findQuery.trim() && this.findTotal === 0 && !this.findActive) {
      this.host.getView()?.setFindState(null);
      return;
    }
    this.computeFind(dirty);
    if (reason === 'query') {
      this.findActive = findMatchAt(this.findCells, 0);
    } else if (this.findActive && findIndexOf(this.findCells, this.findActive) === -1) {
      this.findActive = null;
    }
    this.pushFindState();
  }

  private pushFindState(): void {
    const view = this.host.getView();
    if (!view) return;
    const query = this.findQuery.trim();
    if (!query) {
      view.setFindState(null);
    } else {
      const counts = new Map<string, number>();
      for (const cell of this.findCells) counts.set(`${cell.rowId}\u0001${cell.colId}`, cell.count);
      view.setFindState({
        query,
        counts,
        active: this.findActive,
        total: this.findTotal,
        activeNumber: this.findActive ? findIndexOf(this.findCells, this.findActive) + 1 : 0,
      });
    }
    this.emitFindChanged();
  }

  setQuery(text: string): void {
    if (text === this.findQuery) return;
    this.findQuery = text;
    this.refresh('query');
    this.revealFindMatch();
  }

  /**
   * Makes the match at `index` (0-based, wrapping) active, expands the collapsed groups it is
   * in, and scrolls to it.
   */
  goTo(index: number): void {
    if (this.findTotal === 0) return;
    const wrapped = ((index % this.findTotal) + this.findTotal) % this.findTotal;
    this.findActive = findMatchAt(this.findCells, wrapped);
    if (this.findActive) {
      // Outermost first, as a user would open them
      this.host.expandAncestors(this.collapsedAncestorIds(this.findActive.rowId));
    }
    this.pushFindState();
    this.revealFindMatch();
  }

  step(delta: 1 | -1): void {
    if (this.findTotal === 0) return;
    const active = this.findActive;
    const current = active ? findIndexOf(this.findCells, active) : -1;
    // An active match inside a collapsed group (made active by typing) is shown first
    if (active && current !== -1 && this.collapsedAncestorIds(active.rowId).length > 0) {
      this.goTo(current);
      return;
    }
    this.goTo(current === -1 ? (delta > 0 ? 0 : this.findTotal - 1) : current + delta);
  }

  /** No match is active any more (the matches stay highlighted). */
  clearActive(): void {
    if (!this.findActive) return;
    this.findActive = null;
    this.pushFindState();
  }

  private revealFindMatch(): void {
    const active = this.findActive;
    const view = this.host.getView();
    if (!active || !view) return;
    if (this.host.getApi().ensureRowVisible(active.rowId)) {
      view.scrollCellIntoView(active.rowId, active.colId);
    }
  }

  buildMatch(): FindMatch<TData> | undefined {
    const active = this.findActive;
    if (!active) return undefined;
    const node = this.host.getNodeById(active.rowId);
    if (!node) return undefined;
    return {
      node,
      colId: active.colId,
      numInMatch: active.occurrence + 1,
      matchNumber: findIndexOf(this.findCells, active) + 1,
    };
  }

  private emitFindChanged(): void {
    const match = this.buildMatch();
    const key = `${this.findQuery}\u0002${this.findTotal}\u0002${match ? `${match.node.id}\u0001${match.colId}\u0001${match.matchNumber}` : ''}`;
    if (key === this.findReported) return;
    this.findReported = key;
    const payload: FindChangedEvent<TData> = {
      api: this.host.getApi(),
      findSearchValue: this.findQuery,
      activeMatch: match,
      totalMatches: this.findTotal,
    };
    this.host.emitFindChanged(payload);
  }

  /** Lets go of the matches and the rows they were counted over. */
  destroy(): void {
    this.findCells = [];
    this.findTotal = 0;
    this.findActive = null;
    this.findRowsRef = null;
    this.findRowCache.clear();
  }
}
