import { afterEach, describe, expect, it } from 'vitest';
import { createGrid, imageColumn, ratingColumn } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Product = {
  id: number;
  name: string;
  image: string | null;
  rating: number | null;
  reviews: number;
};

const products = (): Product[] => [
  { id: 1, name: 'Lamp', image: 'https://cdn.example.com/lamp.jpg', rating: 4.56, reviews: 1284 },
  { id: 2, name: 'Mug', image: null, rating: 3, reviews: 1 },
  { id: 3, name: 'Chair', image: 'javascript:alert(1)', rating: null, reviews: 0 },
  { id: 4, name: 'Rug', image: '/img/rug.png', rating: 9, reviews: 7 },
];

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function setup() {
  const { el, api } = mountGrid<Product>({
    rowData: products(),
    getRowId: ({ data }) => String(data.id),
    rowHeight: 64,
    columnDefs: [
      {
        field: 'image',
        headerName: '',
        ...imageColumn<Product>({ alt: (p) => p.name, width: 40, height: 40 }),
      },
      { field: 'name' },
      { field: 'rating', ...ratingColumn<Product>({ count: (p) => p.reviews }) },
    ],
  });
  const cell = (id: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, cell };
}

describe('imageColumn', () => {
  it('shows a lazy image of the given size with alt text', () => {
    const img = setup().cell(1, 'image').querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/lamp.jpg');
    expect(img.loading).toBe('lazy');
    expect(img.alt).toBe('Lamp');
    expect([img.width, img.height]).toEqual([40, 40]);
  });

  it('shows a placeholder for no URL, an unsafe URL and a failed load, and allows relative URLs', () => {
    const { cell } = setup();
    expect(cell(2, 'image').querySelector('.st-image-empty')).not.toBeNull();
    expect(cell(3, 'image').querySelector('img')).toBeNull();
    expect(cell(4, 'image').querySelector('img')?.getAttribute('src')).toBe('/img/rug.png');
    const img = cell(1, 'image').querySelector('img')!;
    img.dispatchEvent(new Event('error'));
    expect(cell(1, 'image').querySelector('img')).toBeNull();
    expect(cell(1, 'image').querySelector('.st-image-empty')).not.toBeNull();
  });

  it('is left out of sorting, filters and search', () => {
    const def = imageColumn();
    expect(def).toMatchObject({ sortable: false, filter: false, searchable: false });
  });
});

describe('ratingColumn', () => {
  it('draws stars filled to the rating, with value and review count, read as one label', () => {
    const r = setup().cell(1, 'rating').querySelector<HTMLElement>('.st-rating')!;
    expect(r.getAttribute('role')).toBe('img');
    expect(r.getAttribute('aria-label')).toBe('4.6 out of 5, 1,284 reviews');
    expect(r.querySelector('.st-rating-value')?.textContent).toBe('4.6');
    expect(r.querySelector('.st-rating-count')?.textContent).toBe('(1,284)');
    const stars = r.querySelector<HTMLElement>('.st-rating-stars')!;
    expect(stars.style.getPropertyValue('--st-rating-fill')).toBe('91.2%');
  });

  it('says "review" for one, caps the rating at max, and leaves empty values blank', () => {
    const { cell } = setup();
    expect(cell(2, 'rating').querySelector('.st-rating')!.getAttribute('aria-label')).toBe(
      '3.0 out of 5, 1 review',
    );
    expect(cell(4, 'rating').querySelector('.st-rating-value')?.textContent).toBe('5.0');
    expect(cell(3, 'rating').textContent).toBe('');
  });

  it('takes a spoken label for other languages', () => {
    const def = ratingColumn<Product>({
      count: (p) => p.reviews,
      ariaLabel: (r, max, n) => `${r} van ${max}, ${n} beoordelingen`,
    });
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    createGrid<Product>(el, {
      rowData: products().slice(0, 1),
      columnDefs: [{ field: 'rating', ...def }],
    });
    expect(el.querySelector('.st-rating')!.getAttribute('aria-label')).toBe(
      '4.6 van 5, 1,284 beoordelingen',
    );
  });

  it('sorts as a number and copies as text', () => {
    const { api } = setup();
    api.setSortModel([{ colId: 'rating', sort: 'desc' }]);
    expect(api.getDisplayedRows().map((n) => n.data.id)).toEqual([4, 1, 2, 3]);
    expect(api.getDataAsCsv()).toContain('4.6 (1,284)');
    api.setQuickFilter('1,284');
    expect(api.getDisplayedRows().map((n) => n.data.id)).toEqual([1]);
  });
});
