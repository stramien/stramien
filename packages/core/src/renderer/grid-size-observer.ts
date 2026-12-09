/** The elements whose size the grid follows, and what it does when one changes. */
export interface GridSizeObserverDeps {
  /** The grid's own width (`.st-grid-surface`). */
  surfaceEl: HTMLElement;
  /** The body's height (`.st-body-viewport`). */
  bodyViewportEl: HTMLElement;
  /** The room for the columns (`.st-body-center`). */
  bodyCenterEl: HTMLElement;
  /** The header rows above the body (`.st-header-stack`). */
  headerStackEl: HTMLElement;
  /** Before any of the others, on every change. */
  onAnyResize(): void;
  onHeaderResize(): void;
  onBodyHeight(height: number): void;
  /** The room for the columns changed, whether or not the grid's width did. */
  onColumnRoom(): void;
  onGridWidth(width: number): void;
}

/**
 * Follows the sizes the grid lays out by, with one ResizeObserver. The room for the columns
 * is followed apart from the grid's width: it also changes when the zones lay out after the
 * first fit (a stylesheet that arrives later, the left zone filling with a master-detail
 * toggle), while the grid keeps its width. Returns null without ResizeObserver (jsdom).
 */
export function observeGridSize(deps: GridSizeObserverDeps): ResizeObserver | null {
  if (typeof ResizeObserver === 'undefined') return null;
  const { surfaceEl, bodyViewportEl, bodyCenterEl, headerStackEl } = deps;
  const observer = new ResizeObserver((entries) => {
    deps.onAnyResize();
    for (const entry of entries) {
      if (entry.target === headerStackEl) deps.onHeaderResize();
      else if (entry.target === bodyViewportEl) {
        deps.onBodyHeight(Math.floor(entry.contentRect.height));
      } else if (entry.target === bodyCenterEl) deps.onColumnRoom();
      else {
        const width = Math.floor(entry.contentRect.width);
        if (width > 0) deps.onGridWidth(width);
      }
    }
  });
  for (const el of [surfaceEl, bodyViewportEl, bodyCenterEl, headerStackEl]) observer.observe(el);
  return observer;
}
