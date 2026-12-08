/**
 * The controls in a header cell that keep focus across a rebuild; filter and menu also
 * anchor a popover. 'cell' is the header cell itself.
 */
export type HeaderControlRole = 'sort' | 'filter' | 'menu' | 'expandAll' | 'checkbox' | 'cell';

export const HEADER_CONTROL_SELECTORS: Record<Exclude<HeaderControlRole, 'cell'>, string> = {
  sort: '.st-header-sort-btn',
  filter: '.st-filter-btn',
  menu: '.st-menu-btn',
  expandAll: '.st-tree-expand-all-btn',
  checkbox: '.st-checkbox',
};
