import { afterEach } from 'vitest';

// Runs for every test file (see setupFiles in vitest.config.ts). Clear what a test left in the
// document, such as hosts it never removed or popovers and menus a grid appended to the body, so
// the next test starts from an empty page. This hook is registered before any test file's hooks,
// and Vitest runs afterEach hooks in reverse order, so per-file cleanup (destroying grids) runs
// first. It does not destroy grids: use mountGrid from packages/core/tests/helpers.ts for that.
afterEach(() => {
  if (typeof document === 'undefined') return;
  document.body.replaceChildren();
});
