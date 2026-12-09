import type { PaginationState } from '../api/types.js';
import type { AnyRowGridModule, CoreFeature, CoreModuleHost } from '../core/grid-module.js';
import { PaginationView } from '../renderer/pagination-view.js';

/**
 * The pagination footer as an opt-in module (`paginationModule`, option
 * `paginationPageSizeSelector`): the pager under the rows with the row range, the page-size
 * selector and the first / previous / next / last buttons. This file is the only one that
 * imports the pager's view, so a grid created without the module leaves it out of the bundle.
 *
 * Paging itself stays in the core: `pagination: true` pages the rows (the row model), the
 * pagination api methods (`goToPage`, `setPageSize`, `getPaginationState` and the rest) and
 * PageUp / PageDown in the body work without the module. Without it, no pager shows, and
 * `pagination: true` warns once in development (see MODULE_OPTION_VALUES).
 */

/** What the pager reads and calls on the grid core. */
export interface PagerGridPort {
  getPaginationState(): PaginationState;
  /** The page sizes the selector offers (`paginationPageSizeSelector`), or false for none. */
  getPageSizeSelector(): number[] | false;
  /** `api.goToPage`. */
  goToPage(page: number): void;
  /** `api.setPageSize`. */
  setPageSize(size: number): void;
}

/** What the pager's port reads and calls on the grid core. */
export type PagerGridHost<TData> = Pick<CoreModuleHost<TData>, 'options' | 'rowModel' | 'api'>;

/** The pager's view of the grid core. Read `api` when the pager runs, not during setup. */
export function pagerGridPort<TData>(host: PagerGridHost<TData>): PagerGridPort {
  return {
    getPaginationState: () => host.rowModel.getPaginationState(),
    getPageSizeSelector: () =>
      host.options.paginationPageSizeSelector !== undefined
        ? host.options.paginationPageSizeSelector
        : [10, 25, 50, 100],
    goToPage: (page) => host.api.goToPage(page),
    setPageSize: (size) => host.api.setPageSize(size),
  };
}

/**
 * What the module's core half gives: the pager's port, which its renderer half reads. Written
 * once for every row type, like the module (see AnyRowGridModule).
 */
// biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
interface PaginationCore extends CoreFeature<any> {
  grid: PagerGridPort;
}

/**
 * The pagination footer: pass it to `createGridCore` to show the pager of `pagination` (and
 * the page-size selector of `paginationPageSizeSelector`). Without it the rows are still paged,
 * through the api and the keyboard. `createGrid` always has it.
 */
export const paginationModule: AnyRowGridModule<PaginationCore> = {
  id: 'pagination',
  optionKeys: ['paginationPageSizeSelector'],
  core: (host) => ({ grid: pagerGridPort(host) }),
  renderer: (host, core) => {
    // Pagination Footer
    const paginationEl = document.createElement('div');
    paginationEl.className = 'st-pagination';
    paginationEl.hidden = true;
    const view = new PaginationView({
      el: paginationEl,
      t: host.t,
      getPaginationState: () => core.grid.getPaginationState(),
      getPageSizeSelector: () => core.grid.getPageSizeSelector(),
      onGoToPage: (page) => core.grid.goToPage(page),
      onSetPageSize: (size) => core.grid.setPageSize(size),
    });
    return {
      pager: {
        el: paginationEl,
        render: () => view.render(),
        reset: () => view.reset(),
      },
      // Drops the view's references; the grid removes the footer element with its shell
      destroy: () => view.destroy(),
    };
  },
};
