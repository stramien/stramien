import { supportsAnchorPositioning, supportsNativePopover } from './dom-utils.js';
import type { HeaderControlRole } from './header-controls.js';
import type { RendererContext } from './renderer-context.js';

/**
 * What the popover needs from the header while the header still lives in DomRenderer: which
 * header control a trigger is, and how to put focus back on one after a header rebuild.
 */
export interface PopoverHeaderHooks {
  /** The header's root element: triggers inside it may be header controls. */
  headerRootEl(): HTMLElement;
  /** The column and role of a header control; 'cell' for the header cell or anything else in it. */
  headerControlOf(el: Element): { colId: string; role: HeaderControlRole } | null;
  /**
   * Focuses the current `role` control of the header cell of `colId` ('cell': the cell
   * itself); false when the column has no header cell.
   */
  restoreHeaderFocus(colId: string, role: HeaderControlRole): boolean;
}

/** The header control the open popover was opened from; see PopoverHost.headerOrigin. */
export interface PopoverHeaderOrigin {
  colId: string;
  role: 'filter' | 'menu';
  returnTo: HeaderControlRole;
}

/**
 * The shared popover of the column menu, the filter, the column chooser and the group bar's
 * aggregation menu: one element per grid, shown next to the button that opened it. It owns
 * the open state, the anchoring to the trigger (CSS anchor positioning, or a fixed position
 * computed here), the trigger's aria-expanded, and where focus goes when it closes.
 */
export class PopoverHost {
  /** The popover element (`.st-popover`), a child of the grid's root element. */
  readonly el: HTMLDivElement;
  private anchoredTrigger: HTMLElement | null = null;
  private activePopoverTrigger: HTMLElement | null = null;
  /** The button that carries aria-expanded="true" while its popover is open (markTrigger). */
  private expandedTrigger: HTMLElement | null = null;
  /**
   * The header control the open popover was opened from (filter button, column menu
   * button), so renderHeader can move the popover to the new button; null for other triggers.
   * `returnTo` is where focus goes when it closes: the button itself, or the header cell
   * when the popover was opened with keys on the cell.
   */
  private popoverHeaderOrigin: PopoverHeaderOrigin | null = null;

  constructor(
    private readonly ctx: Pick<RendererContext<unknown>, 'rootEl' | 'anchorName' | 'signal'>,
    private readonly header: PopoverHeaderHooks,
  ) {
    const popoverEl = document.createElement('div');
    this.el = popoverEl;
    popoverEl.className = 'st-popover';
    // Same number as the grid's anchor name (`--st-anchor-N`)
    popoverEl.id = ctx.anchorName.replace(/^--st-anchor-/, 'st-popover-');
    if (supportsNativePopover()) {
      popoverEl.setAttribute('popover', 'auto');
    } else {
      popoverEl.dataset.stPopoverOpen = 'false';
      popoverEl.style.position = 'fixed';
    }
    // Escape from inside the popover closes it and returns focus to its button. Handled here
    // rather than left to the browser's light dismiss, which would focus a button that a
    // header rebuild replaced, and which the non-native fallback does not have.
    popoverEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.isOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
    });
    // Native light dismiss hides the popover without close(): drop the button's open
    // state then too. Checks the state rather than the event, which can be stale or coalesced.
    popoverEl.addEventListener('toggle', () => {
      if (!this.isOpen()) this.markTrigger(null);
    });
    ctx.rootEl.appendChild(popoverEl);

    // Outside click closes the non-native fallback; Escape anywhere closes either
    const { signal } = ctx;
    document.addEventListener(
      'mousedown',
      (e: MouseEvent) => {
        if (supportsNativePopover()) return;
        if (this.el.dataset.stPopoverOpen !== 'true') return;
        const target = e.target as Node;
        if (!this.el.contains(target) && !this.activePopoverTrigger?.contains(target)) {
          this.close();
        }
      },
      { signal },
    );

    document.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape' && this.el.dataset.stPopoverOpen === 'true') {
          this.close();
        }
      },
      { signal },
    );
  }

  /** The button the open popover was opened from (null when closed). */
  get activeTrigger(): HTMLElement | null {
    return this.activePopoverTrigger;
  }

  /** The header control the open popover was opened from; null for other triggers. */
  get headerOrigin(): PopoverHeaderOrigin | null {
    return this.popoverHeaderOrigin;
  }

  /** Whether the shared popover is showing (light dismiss closes it without close()). */
  isOpen(): boolean {
    if (!supportsNativePopover()) return this.el.dataset.stPopoverOpen === 'true';
    try {
      return this.el.matches(':popover-open');
    } catch {
      return false;
    }
  }

  /**
   * Gives the button of the open popover aria-expanded="true" (null: none). Its header buttons
   * stay shown through it (`.st-header-actions:has([aria-expanded="true"])`) while focus and
   * the pointer are in the popover, outside the header cell. Only buttons that declare
   * aria-haspopup get it, not the floating filter's select.
   */
  markTrigger(trigger: HTMLElement | null): void {
    const next = trigger?.hasAttribute('aria-haspopup') ? trigger : null;
    if (this.expandedTrigger && this.expandedTrigger !== next) {
      this.expandedTrigger.removeAttribute('aria-expanded');
    }
    this.expandedTrigger = next;
    next?.setAttribute('aria-expanded', 'true');
  }

  /**
   * Shows `content` in the shared popover, next to `trigger`. With `a11y` the popover gets a
   * role (`menu` for the column menu, `dialog` for the filter and the column chooser) and an
   * accessible name; without it any earlier role is dropped. The caller moves focus into the
   * popover; Escape closes it and returns focus to the trigger (see close), or with
   * `returnTo` to that control of the trigger's header cell ('cell': the cell itself, for a
   * popover opened with keys on the cell).
   */
  open(
    trigger: HTMLElement,
    content: HTMLElement,
    a11y?: { role: 'menu' | 'dialog'; label: string },
    returnTo?: HeaderControlRole,
  ): void {
    const popoverEl = this.el;
    popoverEl.replaceChildren();
    popoverEl.appendChild(content);
    if (a11y) {
      popoverEl.setAttribute('role', a11y.role);
      popoverEl.setAttribute('aria-label', a11y.label);
    } else {
      popoverEl.removeAttribute('role');
      popoverEl.removeAttribute('aria-label');
    }
    this.activePopoverTrigger = trigger;
    this.markTrigger(trigger);
    const origin = this.header.headerRootEl().contains(trigger)
      ? this.header.headerControlOf(trigger)
      : null;
    this.popoverHeaderOrigin =
      origin && (origin.role === 'filter' || origin.role === 'menu')
        ? { colId: origin.colId, role: origin.role, returnTo: returnTo ?? origin.role }
        : null;

    if (supportsNativePopover()) {
      popoverEl.classList.remove('st-anchored');
      if (supportsAnchorPositioning()) {
        // Only the current trigger may carry the anchor name; with duplicates the browser
        // anchors to the last one in tree order, i.e. possibly a previous trigger.
        if (this.anchoredTrigger && this.anchoredTrigger !== trigger) {
          this.anchoredTrigger.style.removeProperty('anchor-name');
        }
        trigger.style.setProperty('anchor-name', this.ctx.anchorName);
        this.anchoredTrigger = trigger;
        popoverEl.style.setProperty('position-anchor', this.ctx.anchorName);
        popoverEl.classList.add('st-anchored');
        popoverEl.style.removeProperty('top');
        popoverEl.style.removeProperty('left');
      }
      try {
        (popoverEl as unknown as { showPopover: () => void }).showPopover();
      } catch {
        // Already open or unsupported environment
      }
      if (!supportsAnchorPositioning()) {
        this.positionFallback(trigger);
      }
    } else {
      popoverEl.dataset.stPopoverOpen = 'true';
      this.positionFallback(trigger);
    }
  }

  /**
   * Moves the open popover to `next`, the new button of a header rebuild for the same column
   * and role as the replaced one (see DomRenderer.reanchorHeaderPopover).
   */
  moveTo(next: HTMLElement): void {
    const trigger = this.activePopoverTrigger;
    this.activePopoverTrigger = next;
    this.markTrigger(next);
    if (supportsNativePopover() && supportsAnchorPositioning()) {
      trigger?.style.removeProperty('anchor-name');
      next.style.setProperty('anchor-name', this.ctx.anchorName);
      this.anchoredTrigger = next;
    } else {
      this.positionFallback(next);
    }
  }

  private positionFallback(trigger: HTMLElement): void {
    const popoverEl = this.el;
    const rect = trigger.getBoundingClientRect();
    const popRect = popoverEl.getBoundingClientRect();
    const width = popRect.width || 240;
    const height = popRect.height || 180;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    let top = rect.bottom + 4;
    if (top + height > vh - 8 && rect.top - height - 4 > 8) {
      top = rect.top - height - 4;
    }

    let left = rect.left;
    if (left + width > vw - 8) {
      left = Math.max(8, rect.right - width);
    }

    popoverEl.style.position = 'fixed';
    popoverEl.style.margin = '0';
    popoverEl.style.inset = 'auto';
    popoverEl.style.top = `${Math.max(8, top)}px`;
    popoverEl.style.left = `${Math.max(8, left)}px`;
  }

  /**
   * Hides the shared popover. With `returnFocus` (Escape, Tab out of the column menu) focus
   * goes back to the button that opened it: for a header button, the current button for the
   * same column and role, since a header rebuild while the popover was open replaces it.
   */
  close(returnFocus = false): void {
    const trigger = this.activePopoverTrigger;
    const origin = this.popoverHeaderOrigin;
    if (supportsNativePopover()) {
      try {
        (this.el as unknown as { hidePopover: () => void }).hidePopover();
      } catch {
        // Ignore if already closed
      }
    } else {
      this.el.dataset.stPopoverOpen = 'false';
    }
    this.activePopoverTrigger = null;
    this.markTrigger(null);
    this.popoverHeaderOrigin = null;
    if (!returnFocus) return;
    if (origin && this.header.restoreHeaderFocus(origin.colId, origin.returnTo)) return;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }

  /** Moves focus into the open popover: to `target`, else its first control, else itself. */
  focusInside(target: HTMLElement | null | undefined): void {
    const el =
      target ??
      this.el.querySelector<HTMLElement>(
        'input:not([hidden]):not(:disabled), select:not(:disabled), button:not(:disabled)',
      );
    if (el) {
      el.focus({ preventScroll: true });
    } else {
      this.el.tabIndex = -1;
      this.el.focus({ preventScroll: true });
    }
  }
}
