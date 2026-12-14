import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE_TEXT, type LocaleTextKey } from '../src/index.js';

/**
 * The English texts of commands, menu items, select options and titles are in Title Case (see
 * the comment on DEFAULT_LOCALE_TEXT). Add a key here when it is such a label.
 */
const TITLE_CASE_KEYS: LocaleTextKey[] = [
  'retry',
  'clearFilters',
  'columns',
  'exportCsv',
  'exportExcel',
  'expandAll',
  'collapseAll',
  'showAllColumns',
  'resetLayout',
  'menuSortAscending',
  'menuSortDescending',
  'menuClearSort',
  'menuFilter',
  'menuClearFilter',
  'pinLeft',
  'pinRight',
  'noPin',
  'moveColumnLeft',
  'moveColumnRight',
  'autoSizeColumn',
  'fitAllColumns',
  'hideColumn',
  'groupBy',
  'ungroup',
  'pivotBy',
  'stopPivotBy',
  'leavePivotMode',
  'groupBarAddRows',
  'groupBarAddColumns',
  'groupBarAddValues',
  'groupBarRemove',
  'showHiddenColumns',
  'filterContains',
  'filterNotContains',
  'filterEquals',
  'filterTextNotEqual',
  'filterNotEqual',
  'filterStartsWith',
  'filterEndsWith',
  'filterBlank',
  'filterNotBlank',
  'filterLessThan',
  'filterLessThanOrEqual',
  'filterGreaterThan',
  'filterGreaterThanOrEqual',
  'filterInRange',
  'filterBefore',
  'filterAfter',
  'clearFilter',
  'applyFilter',
  'filterPanelTitle',
  'filterPanelClear',
  'filterPanelClearOne',
  'filterPanelShowLess',
  'layoutTable',
  'layoutList',
  'layoutGallery',
  'contextMenuCopy',
  'contextMenuCopyWithHeaders',
  'contextMenuExportCsv',
  'contextMenuExportExcel',
  'contextMenuExportSelectedCsv',
  'contextMenuExportSelectedExcel',
];

/** Words that stay lower case inside a Title Case label. */
const MINOR_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'nor',
  'but',
  'as',
  'at',
  'by',
  'for',
  'in',
  'of',
  'on',
  'to',
]);

/**
 * The words of a label that break Title Case. A `{placeholder}` counts as a capitalized word, and so
 * does the choice a trailing `…` stands for ("Group Rows by…").
 */
function titleCaseViolations(label: string): string[] {
  const words =
    label
      .replace(/\{\w+\}/g, 'X')
      .replace(/…$/, ' X')
      .match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  return words.filter((word, i) => {
    const inner = i > 0 && i < words.length - 1;
    if (inner && MINOR_WORDS.has(word)) return false;
    return word.split('-').some((part) => part[0] !== part[0]!.toUpperCase());
  });
}

describe('English locale text casing', () => {
  it.each(TITLE_CASE_KEYS)('%s is in Title Case', (key) => {
    const value = DEFAULT_LOCALE_TEXT[key];
    const text = typeof value === 'function' ? value({ count: '2', column: 'X' }) : value;
    expect(titleCaseViolations(text)).toEqual([]);
  });

  it('allows minor words inside a label only', () => {
    expect(titleCaseViolations('Export All Rows as CSV')).toEqual([]);
    expect(titleCaseViolations('Group by {column}')).toEqual([]);
    expect(titleCaseViolations('Export all rows')).toEqual(['all', 'rows']);
    expect(titleCaseViolations('Auto-size Column')).toEqual(['Auto-size']);
  });
});
