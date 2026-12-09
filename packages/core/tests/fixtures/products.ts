/**
 * Four products with an editable, validated name, category and price, a set-filtered category
 * and a formatted price. Shared by the virtualization, state, CSV export, editing, DOM reuse
 * and server-side tests.
 *
 * Hosts made with `makeHost()` are removed after each test. Grids are not destroyed: the tests
 * call `api.destroy()` themselves.
 */
import { afterEach } from 'vitest';
import type { ColDef } from '../../src/index.js';

export interface Product {
  id: number;
  name: string;
  category: string;
  price: number;
}

export const PRODUCTS: Product[] = [
  { id: 1, name: 'Alpha, "Pro"', category: 'Hardware', price: 120 },
  { id: 2, name: 'Beta Suite', category: 'Software', price: 250 },
  { id: 3, name: 'Gamma Sensor', category: 'Hardware', price: 80 },
  { id: 4, name: 'Delta Cloud', category: 'Software', price: 340 },
];

export const COLS: ColDef<Product>[] = [
  { field: 'id', headerName: 'ID', width: 80, pinned: 'left', dataType: 'number' },
  {
    field: 'name',
    headerName: 'Name',
    width: 180,
    editable: true,
    validator: ({ value }) => (!String(value ?? '').trim() ? 'Name required' : null),
  },
  {
    field: 'category',
    headerName: 'Category',
    width: 140,
    filter: 'set',
    editable: true,
    cellEditor: 'select',
    cellEditorParams: { values: ['Hardware', 'Software', 'Services'] },
  },
  {
    field: 'price',
    headerName: 'Price',
    width: 120,
    dataType: 'number',
    editable: true,
    validator: ({ value }) => (Number(value) < 0 ? 'Price must be >= 0' : null),
    valueFormatter: ({ value }) => `$${value}`,
  },
];

const hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts.splice(0)) el.remove();
});

export function makeHost(): HTMLDivElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  return host;
}
