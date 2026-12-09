import { createGrid } from '@stramien/core';
import { type CreateGridFn, GridHost, type StramienGridProps } from './grid-component.js';

export { type StramienGridProps, vanillaRenderer } from './grid-component.js';

const createFullGrid: CreateGridFn = (el, options) => createGrid(el, options);

/**
 * The Stramien grid as a React component, with every feature. For a smaller bundle with only
 * the features you pass, use `StramienGrid` from `@stramien/react/modular`.
 */
export function StramienGrid<TData = Record<string, unknown>>(props: StramienGridProps<TData>) {
  return <GridHost<TData> {...props} create={createFullGrid} />;
}
