/**
 * Shared helpers for core tests.
 *
 * Import `mountGrid` instead of writing a local `setup()` that creates a host and calls
 * `createGrid`. Grids mounted through it are destroyed after each test, so their document
 * listeners, observers and timers do not outlive the test that created them.
 */
import { afterEach } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';

/** A grid mounted by {@link mountGrid}. */
export interface MountedGrid<TData> {
  /** The grid API returned by `createGrid`. */
  api: GridApi<TData>;
  /** The host element the grid renders into. It is attached to `document.body`. */
  el: HTMLDivElement;
}

const mounted: Array<{ api: GridApi<unknown>; el: HTMLElement }> = [];

// Registered once, when a test file imports this module. Vitest runs afterEach hooks in reverse
// order of registration, so hooks a test file adds after its imports run before this one.
afterEach(() => {
  const errors: unknown[] = [];
  for (const { api, el } of mounted.splice(0).reverse()) {
    try {
      api.destroy();
    } catch (err) {
      errors.push(err);
    } finally {
      el.remove();
    }
  }
  if (errors.length > 0) throw errors[0];
});

/**
 * Creates a host `<div>`, attaches it to `document.body` and mounts a grid in it.
 *
 * After the current test, the grid is destroyed with `api.destroy()` and the host is removed.
 * Call it inside a test or a `beforeEach`, not in `beforeAll`: the grid would be destroyed after
 * the first test of the block.
 *
 * @param options Grid options passed to `createGrid`.
 * @param host Optional element to mount into instead of a new `<div>`. It is appended to
 *   `document.body` when it is not attached yet, and removed after the test.
 */
export function mountGrid<TData = Record<string, unknown>>(
  options: GridOptions<TData>,
  host?: HTMLDivElement,
): MountedGrid<TData> {
  const el = host ?? document.createElement('div');
  if (!el.isConnected) document.body.appendChild(el);
  const api = createGrid<TData>(el, options);
  mounted.push({ api: api as GridApi<unknown>, el });
  return { api, el };
}
