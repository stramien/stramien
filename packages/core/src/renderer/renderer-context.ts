import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type { ResolvedColDef } from '../api/types.js';
import type { LocaleTextKey, LocaleTextParams } from '../i18n/locale-text.js';
import { setKeyLabel } from '../pipeline/filter-engine.js';
import type { RendererCallbacks } from './dom-renderer.js';

/**
 * What every view of the renderer shares: the grid's elements, its text, its live region, its
 * lifetime and its gestures. DomRenderer builds it once, right after the shell. It holds no
 * api: a view that needs one lists `getApi` in its own callbacks Pick.
 */
export interface RendererContext<TData> {
  /** The element the grid was created in. */
  readonly host: HTMLElement;
  /** The grid's root element (`.st-grid`). */
  readonly rootEl: HTMLDivElement;
  /** Built-in text (see `localeText`). */
  t(key: LocaleTextKey, params?: LocaleTextParams): string;
  /** Says `message` through the grid's polite live region. */
  announce(message: string): void;
  /**
   * Display label of a set filter key of `col`: the translated `blankValue` for `(Blank)`, the
   * translated label of a `booleanColumn()` key, other keys as they are.
   */
  setValueLabel(col: ResolvedColDef<TData, unknown> | undefined, key: string): string;
  /**
   * Aborted by destroy(): every listener the grid adds to the window or the document passes
   * it, so none outlives the grid (gesture listeners included).
   */
  readonly signal: AbortSignal;
  /**
   * Registers the cancel hook of a pointer gesture in progress; destroy() runs it. Returns
   * the function that unregisters it when the gesture ends.
   */
  trackGesture(cancel: () => void): () => void;
  /** Whether destroy() has started. */
  isDestroyed(): boolean;
  /** CSS anchor name of this grid's popover trigger, unique per grid instance. */
  readonly anchorName: string;
  /** Moves the keyboard focus position (row -1 is the header). */
  setNavPosition(pos: GridFocusPosition): void;
  /**
   * Whether `el` belongs to this grid itself. The content of its detail panels is the app's
   * own, and may be a whole grid of its own (master-detail with a nested grid) whose cells
   * carry the same data attributes and often the same column ids. Event handlers and DOM
   * lookups that start from `rootEl` must skip what this returns false for.
   */
  ownsCell(el: Element): boolean;
  /** The first element under `scope` matching `selector` that this grid owns (see ownsCell). */
  ownQuery<E extends Element = HTMLElement>(scope: ParentNode, selector: string): E | null;
  /**
   * Destroys a mounted user or framework component (cell renderer, editor, detail). A
   * destroy() that throws is logged with the row and column it belonged to, and teardown
   * carries on: one broken component must not keep the others mounted.
   *
   * @param key A cell's handle key (`rowId` U+0001 `colId`), or the row id of a detail.
   */
  safeDestroy(handle: { destroy(): void }, kind: 'cell' | 'editor' | 'detail', key?: string): void;
}

/** What createRendererContext is built from; DomRenderer keeps owning each of these. */
export interface RendererContextSource<TData> {
  host: HTMLElement;
  rootEl: HTMLDivElement;
  liveRegionEl: HTMLDivElement;
  callbacks: Pick<RendererCallbacks<TData>, 'translate'>;
  lifetime: AbortController;
  activeGestures: Set<() => void>;
  isDestroyed: () => boolean;
  anchorName: string;
  setNavPosition: (pos: GridFocusPosition) => void;
}

export function createRendererContext<TData>(
  source: RendererContextSource<TData>,
): RendererContext<TData> {
  const { host, rootEl, liveRegionEl, callbacks, lifetime, activeGestures, anchorName } = source;

  const t = (key: LocaleTextKey, params?: LocaleTextParams): string => {
    return callbacks.translate(key, params);
  };

  const setValueLabel = (col: ResolvedColDef<TData, unknown> | undefined, key: string): string => {
    return setKeyLabel(col, key, callbacks.translate);
  };

  const announce = (message: string): void => {
    liveRegionEl.textContent = '';
    // Re-assign so assistive technologies announce repeated state transitions
    liveRegionEl.textContent = message;
  };

  const ownsCell = (el: Element): boolean => {
    return el.closest('.st-grid, .st-detail-row') === rootEl;
  };

  const ownQuery = <E extends Element = HTMLElement>(
    scope: ParentNode,
    selector: string,
  ): E | null => {
    const first = scope.querySelector<E>(selector);
    if (!first || ownsCell(first)) return first;
    for (const el of scope.querySelectorAll<E>(selector)) {
      if (ownsCell(el)) return el;
    }
    return null;
  };

  const safeDestroy = (
    handle: { destroy(): void },
    kind: 'cell' | 'editor' | 'detail',
    key?: string,
  ): void => {
    try {
      handle.destroy();
    } catch (err) {
      const [rowId, colId] = key?.split('\u0001') ?? [];
      console.error(
        `[stramien] A ${kind} component threw an error while being destroyed`,
        colId === undefined ? { rowId } : { rowId, colId },
        err,
      );
    }
  };

  const trackGesture = (cancel: () => void): (() => void) => {
    activeGestures.add(cancel);
    return () => {
      activeGestures.delete(cancel);
    };
  };

  return {
    host,
    rootEl,
    t,
    announce,
    setValueLabel,
    signal: lifetime.signal,
    trackGesture,
    isDestroyed: source.isDestroyed,
    anchorName,
    setNavPosition: source.setNavPosition,
    ownsCell,
    ownQuery,
    safeDestroy,
  };
}
