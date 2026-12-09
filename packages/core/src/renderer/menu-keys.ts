/**
 * Whether a context menu entry renders as an item of the core's own (not a separator or an
 * unknown name). Built-in items a module renders, such as `'exportExcel'`, are not: the
 * context menu asks the modules about those.
 */
export function isContextMenuEntry(item: unknown): boolean {
  if (typeof item === 'object') return item !== null;
  return item === 'copy' || item === 'copyWithHeaders' || item === 'exportCsv';
}

/** The items of a menu that can take focus, in order. */
export function enabledMenuItems(list: HTMLElement): HTMLButtonElement[] {
  return [...list.querySelectorAll<HTMLButtonElement>('.st-menu-item:not(:disabled)')];
}

/**
 * Keyboard use of a menu (context menu, column menu): ArrowDown / ArrowUp move focus between
 * the enabled items and wrap around, Home and End go to the first and last, and Escape or Tab
 * call `close`. The keys stop here, so the grid's own keyboard navigation does not see them.
 */
export function wireMenuKeys(list: HTMLElement, close: () => void): void {
  list.addEventListener('keydown', (e) => {
    const enabled = enabledMenuItems(list);
    const idx = enabled.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (e.key === 'ArrowDown') next = enabled[(idx + 1) % enabled.length];
    else if (e.key === 'ArrowUp') next = enabled[(idx - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
  });
}
