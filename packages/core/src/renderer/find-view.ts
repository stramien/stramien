import { type FindActive, findTextRanges } from '../core/find.js';
import type { RendererContext } from './renderer-context.js';

/** What find highlights: the text, the cells with matches and the active match. */
export interface FindRenderState {
  query: string;
  /** Matches per cell, by `rowId \u0001 colId`. */
  counts: Map<string, number>;
  active: FindActive | null;
  total: number;
  /** The active match's number (from 1), or 0. */
  activeNumber: number;
}

/**
 * The page's find highlights (`::highlight(st-find)`, `::highlight(st-find-active)`), shared
 * by every grid on it: each grid adds and removes only its own ranges. `null` where the
 * browser has no CSS Custom Highlight API; the match classes on cells still show.
 */
let sharedFindHighlights: { match: Highlight; active: Highlight } | null | undefined;

/**
 * Parts of a cell that are not its value: find counts matches in the formatted value only,
 * so text in these (card labels, subtitles, child counts, grips) is never highlighted.
 */
const FIND_SKIP_SELECTOR =
  '.st-card-label, .st-cell-subtitle, .st-tree-count, .st-row-drag-handle, .st-tree-toggle-btn, .st-fill-handle';

function findHighlights(): { match: Highlight; active: Highlight } | null {
  if (sharedFindHighlights !== undefined) return sharedFindHighlights;
  const registry =
    typeof CSS !== 'undefined' ? (CSS as { highlights?: HighlightRegistry }).highlights : undefined;
  if (!registry || typeof Highlight === 'undefined') {
    sharedFindHighlights = null;
    return null;
  }
  const get = (name: string) => {
    let h = registry.get(name);
    if (!h) {
      h = new Highlight();
      registry.set(name, h);
    }
    return h;
  };
  sharedFindHighlights = { match: get('st-find'), active: get('st-find-active') };
  return sharedFindHighlights;
}

/** A rendered body row, as find reads it: its id and its cells by column id. */
export interface FindRowCells {
  readonly rowId: string;
  readonly cellElsByColId: ReadonlyMap<string, HTMLElement>;
}

/** What find needs from the grid. */
export interface FindViewDeps {
  /** The find text (`findSearchValue` or the find box). */
  getFindSearchValue(): string;
  onFindInput(text: string): void;
  onFindNext(): void;
  onFindPrevious(): void;
  /** The rendered body rows (the renderer's row pool), read only. */
  rowPool: Pick<ReadonlyMap<string, FindRowCells>, 'values'>;
  /** Scrolls the unpinned columns so the column is in view (the row is already). */
  scrollColumnIntoView(colId: string): void;
  /** The rendered body cell of `rowId` and `colId`, or null when it is not rendered. */
  findBodyCell(rowId: string, colId: string): HTMLElement | null;
}

/**
 * `find`: the toolbar find box (text, match count, previous and next, Ctrl/Cmd+F) and the
 * match highlights in the rendered body cells (CSS Custom Highlight API ranges and the
 * `st-find-match` / `st-find-active` classes).
 */
export class FindView<TData> {
  private findState: FindRenderState | null = null;
  /**
   * Text ranges this grid added to the shared find highlights, per cell, with the find state
   * they were made for.
   */
  private findRanges = new Map<
    HTMLElement,
    { ranges: Range[]; active: Range | null; state: FindRenderState }
  >();
  private findBoxEl: HTMLElement | null = null;
  private findInputEl: HTMLInputElement | null = null;
  private findCountEl: HTMLElement | null = null;
  private findPrevBtn: HTMLButtonElement | null = null;
  private findNextBtn: HTMLButtonElement | null = null;
  private findDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly ctx: Pick<RendererContext<TData>, 'rootEl' | 't'>,
    private readonly deps: FindViewDeps,
  ) {}

  /** The matches and the active match, or null when find is off. */
  get state(): FindRenderState | null {
    return this.findState;
  }

  /** New matches or a new active match (`null`: find is off). Re-highlights the cells. */
  setFindState(state: FindRenderState | null): void {
    if (!state && !this.findState) return;
    this.findState = state;
    this.syncFindHighlights(true);
    this.updateFindBar();
  }

  /** Scrolls the unpinned columns so a cell's column is in view (the row is already). */
  scrollCellIntoView(rowId: string, colId: string): void {
    this.deps.scrollColumnIntoView(colId);
    // Rendering after the scroll may be asynchronous: highlight the cell once it is there
    const cell = this.deps.findBodyCell(rowId, colId);
    if (cell) {
      this.applyFindToCell(cell, rowId, colId);
      // The grid may reach below the window: bring the cell on screen, as a browser's find does
      cell.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  /**
   * Highlights the matches in this grid's rendered body cells. `full` (the find state
   * changed) redoes every cell; a body render only adds the cells it created or refilled
   * and keeps the ranges of the others. Only this grid's own cells are touched: a grid
   * nested in a detail panel keeps its own find marks.
   */
  syncFindHighlights(full = false): void {
    const cells = new Set<HTMLElement>();
    for (const entry of this.deps.rowPool.values()) {
      for (const cell of entry.cellElsByColId.values()) cells.add(cell);
    }
    // Cells that left the body (and every cell when the matches changed)
    for (const cell of [...this.findRanges.keys()]) {
      if (full || !cells.has(cell)) this.removeFindRanges(cell);
    }
    for (const entry of this.deps.rowPool.values()) {
      for (const [colId, cell] of entry.cellElsByColId) {
        this.applyFindToCell(cell, entry.rowId, colId, !full);
      }
    }
  }

  /**
   * One cell: the match classes (for any cell content, custom renderers included), and the
   * matched text through the CSS Custom Highlight API where the browser has it.
   * `keepCurrent`: leave the cell's ranges alone when they were made for this find state
   * and still point into its content.
   */
  applyFindToCell(cell: HTMLElement, rowId: string, colId: string, keepCurrent = false): void {
    const state = this.findState;
    const count = state?.counts.get(`${rowId}\u0001${colId}`) ?? 0;
    const isActive = Boolean(
      state?.active && state.active.rowId === rowId && state.active.colId === colId,
    );
    cell.classList.toggle('st-find-match', count > 0);
    cell.classList.toggle('st-find-active', count > 0 && isActive);
    if (keepCurrent && count > 0 && state && this.hasCurrentFindRanges(cell, state)) return;
    this.removeFindRanges(cell);
    if (!state || count === 0) return;
    const highlights = findHighlights();
    if (!highlights) return;
    const ranges: Range[] = [];
    // The value's text only: what the grid counted (labels, subtitles and badges are not)
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return (node as Element).matches(FIND_SKIP_SELECTOR)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      },
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? '';
      for (const [start, end] of findTextRanges(text, state.query)) {
        const range = document.createRange();
        range.setStart(n, start);
        range.setEnd(n, end);
        ranges.push(range);
      }
    }
    const active = isActive ? (ranges[state.active!.occurrence] ?? null) : null;
    for (const range of ranges) {
      if (range === active) highlights.active.add(range);
      else highlights.match.add(range);
    }
    this.findRanges.set(cell, { ranges, active, state });
  }

  /**
   * Whether the cell's ranges were made for `state` and all still lie in its content (a
   * refilled cell has new text nodes). A cell with no ranges is looked at again: custom
   * renderers may draw their text after the first pass.
   */
  private hasCurrentFindRanges(cell: HTMLElement, state: FindRenderState): boolean {
    const own = this.findRanges.get(cell);
    if (!own || own.state !== state || own.ranges.length === 0) return false;
    return own.ranges.every(
      (r) => !r.collapsed && r.startContainer.isConnected && cell.contains(r.startContainer),
    );
  }

  private removeFindRanges(cell: HTMLElement): void {
    const own = this.findRanges.get(cell);
    if (!own) return;
    const highlights = findHighlights();
    for (const range of own.ranges) {
      highlights?.match.delete(range);
      highlights?.active.delete(range);
    }
    this.findRanges.delete(cell);
  }

  private clearFindRanges(): void {
    for (const cell of [...this.findRanges.keys()]) this.removeFindRanges(cell);
  }

  /** The toolbar find box (`find`): text, match count, previous and next. */
  createFindBox(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'st-find-box';
    box.setAttribute('role', 'search');
    box.hidden = true;
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'st-find-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', this.ctx.t('findLabel'));
    const count = document.createElement('span');
    count.className = 'st-find-count';
    count.setAttribute('aria-live', 'polite');
    const button = (cls: string, label: string, icon: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `st-find-btn ${cls}`;
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.textContent = icon;
      btn.addEventListener('click', onClick);
      return btn;
    };
    const flush = () => {
      if (this.findDebounceTimer) clearTimeout(this.findDebounceTimer);
      this.findDebounceTimer = null;
      if (input.value !== this.deps.getFindSearchValue()) {
        this.deps.onFindInput(input.value);
      }
    };
    const prev = button('st-find-prev', this.ctx.t('findPrevious'), '‹', () => {
      flush();
      this.deps.onFindPrevious();
    });
    const next = button('st-find-next', this.ctx.t('findNext'), '›', () => {
      flush();
      this.deps.onFindNext();
    });
    input.addEventListener('input', () => {
      if (this.findDebounceTimer) clearTimeout(this.findDebounceTimer);
      this.findDebounceTimer = setTimeout(flush, 150);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        flush();
        if (e.shiftKey) this.deps.onFindPrevious();
        else this.deps.onFindNext();
      } else if (e.key === 'Escape' && input.value) {
        e.preventDefault();
        input.value = '';
        flush();
      }
    });
    // Ctrl/Cmd+F inside the grid goes to the find box instead of the browser's own find
    const rootEl = this.ctx.rootEl;
    rootEl.addEventListener('keydown', (e) => {
      if (box.hidden || e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') {
        return;
      }
      // Not from a grid nested in a detail panel (that grid has its own find box, or none)
      if (!(e.target instanceof Element) || e.target.closest('.st-grid') !== rootEl) return;
      e.preventDefault();
      input.focus();
      input.select();
    });
    box.append(input, count, prev, next);
    this.findBoxEl = box;
    this.findInputEl = input;
    this.findCountEl = count;
    this.findPrevBtn = prev;
    this.findNextBtn = next;
    return box;
  }

  /**
   * The toolbar render: shows or hides the find box (`find`), with its placeholder, count and
   * buttons. Does nothing before the box is built.
   */
  syncFindBox(findBar: { placeholder?: string } | null): void {
    if (!this.findBoxEl) return;
    this.findBoxEl.hidden = !findBar;
    if (this.findInputEl) {
      this.findInputEl.placeholder = findBar?.placeholder ?? this.ctx.t('findPlaceholder');
    }
    this.updateFindBar();
  }

  /** The toolbar find box: its count and buttons (and its text, unless being typed in). */
  private updateFindBar(): void {
    const input = this.findInputEl;
    if (!input || !this.findCountEl) return;
    const state = this.findState;
    const value = this.deps.getFindSearchValue();
    if (document.activeElement !== input && input.value !== value) input.value = value;
    const query = input.value.trim();
    this.findCountEl.textContent = !query
      ? ''
      : !state || state.total === 0
        ? this.ctx.t('findNone')
        : state.activeNumber > 0
          ? this.ctx.t('findCount', {
              current: state.activeNumber.toLocaleString(),
              total: state.total.toLocaleString(),
            })
          : this.ctx.t('findTotal', { total: state.total.toLocaleString() });
    const none = !state || state.total === 0;
    if (this.findPrevBtn) this.findPrevBtn.disabled = none;
    if (this.findNextBtn) this.findNextBtn.disabled = none;
  }

  /** Removes this grid's ranges from the shared highlights and stops the input debounce. */
  destroy(): void {
    this.clearFindRanges();
    if (this.findDebounceTimer) clearTimeout(this.findDebounceTimer);
  }
}
