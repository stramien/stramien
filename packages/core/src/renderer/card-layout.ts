import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { GridLayout, ResolvedColDef, SortModelItem } from '../api/types.js';
import { isUtilityColumn } from '../columns/utility-columns.js';
import type { RendererCallbacks } from './dom-renderer.js';
import type { CardCellRole, RowLayoutHook } from './render-types.js';
import type { RendererContext } from './renderer-context.js';
import type { VirtualHeightIndex } from './virtual-height-index.js';

/** Space between gallery cards (px), across and down. */
const GALLERY_GAP = 14;

/**
 * `layout`, `cardLayout` and `galleryLayout`, resolved. `breakpoint` is null without
 * `cardLayout`; `hierarchical` (tree data, grouping) keeps the table.
 */
export interface CardViewLayout {
  mode: GridLayout;
  breakpoint: number | null;
  fields: number;
  galleryFields: number;
  minCardWidth: number;
  imageHeight: number;
  hierarchical: boolean;
}

/** What the card and gallery layouts need from the grid. */
export interface CardLayoutDeps<TData>
  extends Pick<
    RendererCallbacks<TData>,
    'getSortModel' | 'getDisplayedColumnsFlat' | 'getDisplayedRows'
  > {
  /** See CardViewLayout. */
  getViewLayout: () => CardViewLayout;
  /** Card layout turned on or off (the grid's width crossed the breakpoint). */
  onCardLayoutChange: (on: boolean) => void;
  onSetSortModel: (model: SortModelItem[]) => void;
  getLayout: () => GridLayout;
  onSetLayout: (layout: GridLayout) => void;
  /** The grid's surface: the card layout measures its width, the sort bar goes in it. */
  surfaceEl: HTMLElement;
  bodyViewportEl: HTMLElement;
  /** The body's row offsets (the gallery keeps its first card in view through it). */
  heightIndex: Pick<VirtualHeightIndex, 'getCount' | 'findRowAtOffset'>;
  /** How far the rows have scrolled (content offset). */
  getBodyScrollTop(): number;
  /**
   * The layout switched (cards on or off, or another variant or number per line): the rows
   * are rebuilt for the other layout (labels, height).
   */
  onLayoutSwitched(): void;
  /** Focuses the body cell at `pos`. */
  focusGridCell(pos: GridFocusPosition): void;
}

/**
 * `cardLayout` / `layout`: rows as cards, one per line (list) or several per line (gallery),
 * the "Sort by" bar that stands in for the hidden header, the toolbar's layout toggle, and
 * the gallery's arrow and Tab keys.
 */
export class CardLayout<TData> implements RowLayoutHook<TData> {
  /** `cardLayout`: rows show as cards (the grid is narrower than the breakpoint). */
  private cardMode = false;
  /** `cardLayout` / `layout`: one card per line, or a gallery of several. */
  private cardVariant: 'list' | 'gallery' | null = null;
  /** Cards per line in the gallery. */
  private cols = 1;
  /** Gallery: the first card in view before the cards per line changed. */
  private galleryAnchorRow: number | null = null;
  private cardSortBarEl: HTMLDivElement | null = null;
  private layoutToggleEl: HTMLDivElement | null = null;

  constructor(
    private readonly ctx: Pick<
      RendererContext<TData>,
      'rootEl' | 't' | 'anchorName' | 'setNavPosition'
    >,
    private readonly deps: CardLayoutDeps<TData>,
  ) {}

  /** Whether rows show as cards. */
  isActive(): boolean {
    return this.cardMode;
  }

  /** One card per line, a gallery of several, or null for no cards. */
  get variant(): 'list' | 'gallery' | null {
    return this.cardVariant;
  }

  /** Cards per line in the gallery. */
  get galleryCols(): number {
    return this.cols;
  }

  /**
   * `cardLayout`: turns cards on below the breakpoint and off above it. Returns true when it
   * switched (the caller renders everything again).
   */
  sync(knownWidth?: number): boolean {
    const view = this.deps.getViewLayout();
    // Only measure when cards can show
    if (view.mode === 'table' && view.breakpoint === null && !this.cardMode) return false;
    const width = knownWidth ?? this.deps.surfaceEl.clientWidth;
    let variant: 'list' | 'gallery' | null = null;
    if (!view.hierarchical) {
      if (view.mode === 'gallery') variant = 'gallery';
      else if (view.mode === 'list') variant = 'list';
      else if (view.breakpoint !== null && width > 0 && width < view.breakpoint) variant = 'list';
    }
    const next = variant !== null;
    const cols =
      variant === 'gallery' && width > 0
        ? Math.max(1, Math.floor((width - 28 + GALLERY_GAP) / (view.minCardWidth + GALLERY_GAP)))
        : 1;
    if (next === this.cardMode && variant === this.cardVariant && cols === this.cols) {
      if (next) this.renderCardSortBar();
      return false;
    }
    // More or fewer cards per line: keep the first card in view where it was
    if (
      variant === 'gallery' &&
      this.cardVariant === 'gallery' &&
      this.deps.heightIndex.getCount() > 0
    ) {
      this.galleryAnchorRow = this.deps.heightIndex.findRowAtOffset(this.deps.getBodyScrollTop());
    }
    this.cardMode = next;
    this.cardVariant = variant;
    this.cols = cols;
    const rootEl = this.ctx.rootEl;
    rootEl.classList.toggle('st-card-layout', next);
    rootEl.classList.toggle('st-card-gallery', variant === 'gallery');
    rootEl.style.setProperty('--st-gallery-cols', String(cols));
    rootEl.style.setProperty('--st-gallery-image-height', `${view.imageHeight}px`);
    this.deps.onCardLayoutChange(next);
    // Rows are rebuilt for the other layout (labels, height)
    this.deps.onLayoutSwitched();
    if (next) this.renderCardSortBar();
    else {
      this.cardSortBarEl?.remove();
      this.cardSortBarEl = null;
    }
    return true;
  }

  /**
   * Row height used for virtualization while cards show: the card height, and in the
   * gallery the card's share of a line. Sets `--st-card-height`.
   */
  rowHeightPx(): number {
    // The CSS height and the height index follow the shown fields (hidden columns too)
    const h = this.cardHeightPx();
    this.ctx.rootEl.style.setProperty('--st-card-height', `${h}px`);
    // Gallery: N cards share a line, so each row takes 1/N of a line in the height index
    return this.cardVariant === 'gallery' ? (h + GALLERY_GAP) / this.cols : h;
  }

  /**
   * After the cards per line changed: the scroll offset of the line of the card that was
   * first in view, once (null when there is none to restore).
   */
  takeAnchorScrollTop(rowHeightPx: number): number | null {
    if (this.galleryAnchorRow === null) return null;
    // Gallery cards per line changed: the line of the card that was first in view
    const top = Math.floor(this.galleryAnchorRow / this.cols) * this.cols * rowHeightPx;
    this.galleryAnchorRow = null;
    return top;
  }

  /**
   * The parts of a card: its picture (`cardRole: 'image'`), title (`cardRole: 'title'`, else
   * the first column), up to `fields` more columns, and the buttons (`cardRole: 'actions'`).
   */
  private cardParts(): {
    image: ResolvedColDef<TData, unknown> | null;
    title: ResolvedColDef<TData, unknown> | null;
    fields: ResolvedColDef<TData, unknown>[];
    actions: ResolvedColDef<TData, unknown> | null;
  } {
    const view = this.deps.getViewLayout();
    const max = this.cardVariant === 'gallery' ? view.galleryFields : view.fields;
    const cols = this.deps
      .getDisplayedColumnsFlat()
      .filter((c) => !isUtilityColumn(c) && !c.cardHidden);
    const image = cols.find((c) => c.cardRole === 'image') ?? null;
    const actions = cols.find((c) => c.cardRole === 'actions') ?? null;
    const rest = cols.filter((c) => c !== image && c !== actions);
    const title = rest.find((c) => c.cardRole === 'title') ?? rest[0] ?? null;
    const fields = rest.filter((c) => c !== title).slice(0, max);
    return { image, title, fields, actions };
  }

  cardRole(col: ResolvedColDef<TData, unknown>): CardCellRole {
    if (isUtilityColumn(col)) return 'system';
    const parts = this.cardParts();
    if (col === parts.image) return 'image';
    if (col === parts.actions) return 'actions';
    if (col === parts.title) return 'title';
    return parts.fields.includes(col) ? 'field' : 'hidden';
  }

  /** A column shows two lines in a card when it has a subtitle below its value. */
  isTwoLineCardCell(col: ResolvedColDef<TData, unknown>): boolean {
    return Boolean(col.cellSubtitle) && col.cellSubtitlePosition === 'below';
  }

  /**
   * Card height, the same for every card (virtual scrolling needs that): padding, the
   * title, the fields (two lines for a subtitle below), the buttons, and at least the
   * picture.
   */
  private cardHeightPx(): number {
    const { image, title, fields, actions } = this.cardParts();
    const rootEl = this.ctx.rootEl;
    if (this.cardVariant === 'gallery') {
      // Picture on top, then the title, the fields (labels hidden) and the buttons
      let h = (image ? this.deps.getViewLayout().imageHeight + 10 : 12) + 12;
      if (title) h += this.isTwoLineCardCell(title) ? 42 : 24;
      for (const f of fields) h += this.isTwoLineCardCell(f) ? 38 : 22;
      if (actions) h += 44;
      rootEl.style.setProperty('--st-card-lines', '1');
      rootEl.classList.toggle('st-card-has-image', image !== null);
      return h;
    }
    let lines = 0;
    let h = 20;
    if (title) {
      h += this.isTwoLineCardCell(title) ? 44 : 26;
      lines++;
    }
    for (const f of fields) {
      h += this.isTwoLineCardCell(f) ? 40 : 24;
      lines++;
    }
    if (actions) {
      h += 40;
      lines++;
    }
    rootEl.style.setProperty('--st-card-lines', String(Math.max(1, lines)));
    rootEl.classList.toggle('st-card-has-image', image !== null);
    return image ? Math.max(h, 20 + 76) : h;
  }

  /**
   * `cardLayout`: "Sort by" (the header is hidden) above the cards. Built once and updated
   * in place on every render, so the select or direction button a keyboard user is on
   * keeps focus when the sort it changed renders the grid again.
   */
  private renderCardSortBar(): void {
    let bar = this.cardSortBarEl;
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'st-card-sortbar';
      const label = document.createElement('label');
      label.className = 'st-card-sort-label';
      const select = document.createElement('select');
      select.className = 'st-popover-select st-card-sort-select';
      const id = `${this.ctx.anchorName.replace(/^--/, '')}-card-sort`;
      select.id = id;
      label.htmlFor = id;
      const dir = document.createElement('button');
      dir.type = 'button';
      dir.className = 'st-btn st-card-sort-dir';
      // Both read the sort at event time: the controls outlive the render that drew them
      select.addEventListener('change', () => {
        const colId = select.value;
        const current = this.deps.getSortModel()[0];
        this.deps.onSetSortModel(colId ? [{ colId, sort: current?.sort ?? 'asc' }] : []);
      });
      dir.addEventListener('click', () => {
        const current = this.deps.getSortModel()[0];
        if (!current) return;
        this.deps.onSetSortModel([
          { colId: current.colId, sort: current.sort === 'desc' ? 'asc' : 'desc' },
        ]);
      });
      bar.append(label, select, dir);
      this.deps.surfaceEl.insertBefore(bar, this.deps.bodyViewportEl);
      this.cardSortBarEl = bar;
    }
    const label = bar.querySelector<HTMLLabelElement>('.st-card-sort-label')!;
    const select = bar.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    const dir = bar.querySelector<HTMLButtonElement>('.st-card-sort-dir')!;
    const labelText = this.ctx.t('cardSortBy');
    if (label.textContent !== labelText) label.textContent = labelText;
    // The options change only with the sortable columns, their headers or the locale
    const choices: Array<[string, string]> = [['', this.ctx.t('cardSortNone')]];
    for (const col of this.deps.getDisplayedColumnsFlat()) {
      if (isUtilityColumn(col) || col.sortable === false) continue;
      choices.push([col.colId, col.headerName]);
    }
    const sig = JSON.stringify(choices);
    if (select.dataset.stSig !== sig) {
      select.dataset.stSig = sig;
      select.replaceChildren(
        ...choices.map(([value, text]) => {
          const opt = document.createElement('option');
          opt.value = value;
          opt.textContent = text;
          return opt;
        }),
      );
    }
    const current = this.deps.getSortModel()[0];
    const value = current && choices.some(([v]) => v === current.colId) ? current.colId : '';
    if (select.value !== value) select.value = value;
    const desc = current?.sort === 'desc';
    const arrow = desc ? '↓' : '↑';
    if (dir.textContent !== arrow) dir.textContent = arrow;
    dir.setAttribute('aria-label', this.ctx.t(desc ? 'cardSortDescending' : 'cardSortAscending'));
    // A sort cleared from elsewhere (the API) disables the button: focus on it would be lost
    // (or stay on a control that takes no keys), so it moves to the select next to it. Read
    // before disabling: browsers differ in whether a disabled button keeps focus.
    const dirHadFocus = document.activeElement === dir;
    dir.disabled = !current;
    if (dir.disabled && dirHadFocus) select.focus({ preventScroll: true });
  }

  /** The toolbar's `layoutToggle` group (empty until renderLayoutToggle fills it). */
  createLayoutToggle(): HTMLDivElement {
    const layoutGroup = document.createElement('div');
    layoutGroup.className = 'st-layout-toggle';
    layoutGroup.setAttribute('role', 'group');
    layoutGroup.setAttribute('aria-label', this.ctx.t('layoutToggle'));
    this.layoutToggleEl = layoutGroup;
    return layoutGroup;
  }

  /** `layoutToggle`: one pressed button per layout. */
  renderLayoutToggle(layouts: GridLayout[] | null): void {
    const group = this.layoutToggleEl;
    if (!group) return;
    group.hidden = layouts === null;
    if (!layouts) return;
    const current = this.deps.getLayout();
    const sig = `${layouts.join(',')}|${current}`;
    if (group.dataset.stSig === sig) return;
    group.dataset.stSig = sig;
    const hadFocus = group.contains(document.activeElement);
    group.replaceChildren();
    for (const layout of layouts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'st-toolbar-btn st-layout-btn';
      btn.dataset.layout = layout;
      btn.textContent = this.ctx.t(
        layout === 'gallery' ? 'layoutGallery' : layout === 'list' ? 'layoutList' : 'layoutTable',
      );
      btn.setAttribute('aria-pressed', layout === current ? 'true' : 'false');
      btn.addEventListener('click', () => this.deps.onSetLayout(layout));
      group.appendChild(btn);
      if (hadFocus && layout === current) queueMicrotask(() => btn.focus());
    }
  }

  /**
   * Gallery: the arrow keys move between cards, Left/Right to the previous or next card and
   * Up/Down a line of cards, keeping the field. Returns true when handled.
   */
  handleGalleryKeys(event: KeyboardEvent): boolean {
    if (this.cardVariant !== 'gallery') return false;
    if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      return this.moveWithinCard(event);
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    const step =
      event.key === 'ArrowLeft'
        ? -1
        : event.key === 'ArrowRight'
          ? 1
          : event.key === 'ArrowUp'
            ? -this.cols
            : event.key === 'ArrowDown'
              ? this.cols
              : 0;
    if (step === 0) return false;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, select, textarea, .st-cell-editing')) return false;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    if (!cell || !this.deps.bodyViewportEl.contains(cell)) return false;
    event.preventDefault();
    const rowIndex = Number(cell.dataset.stRowIndex) + step;
    const count = this.deps.getDisplayedRows().length;
    if (rowIndex < 0 || rowIndex >= count) return true;
    const pos = { rowIndex, colIndex: Number(cell.dataset.stColIndex) };
    this.ctx.setNavPosition(pos);
    this.deps.focusGridCell(pos);
    return true;
  }

  /**
   * Gallery: Tab and Shift+Tab go through the fields of a card (to its link and buttons),
   * and leave the grid after the last one, as in any other part of the page.
   */
  private moveWithinCard(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    const cell = target?.closest<HTMLElement>('.st-cell[data-st-row-index]');
    const row = cell?.closest<HTMLElement>('.st-row');
    if (!cell || !row || !this.deps.bodyViewportEl.contains(row)) return false;
    // A button inside the card gets Tab too: the next button, else the next field
    const stops = [...row.querySelectorAll<HTMLElement>('.st-cell')]
      .filter((c) => !c.classList.contains('st-card-hidden') && c.offsetParent !== null)
      .flatMap((c) => {
        const inner = [...c.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')];
        return inner.length > 0 ? inner : [c];
      });
    const i = stops.indexOf(target!);
    const at = i >= 0 ? i : stops.indexOf(cell);
    const next = stops[at + (event.shiftKey ? -1 : 1)];
    if (!next) return false;
    event.preventDefault();
    next.focus();
    return true;
  }
}
