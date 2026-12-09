import { describe, expect, it } from 'vitest';
import type { GridOptions } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Row = { id: number; name: string; city: string };

function setup(options: Partial<GridOptions<Row>> = {}) {
  const { el, api } = mountGrid<Row>({
    rowData: [],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'name', pinned: 'left' }, { field: 'city' }],
    loading: true,
    ...options,
  });
  const skeletons = () => el.querySelectorAll('.st-skeleton-row');
  const overlay = () => el.querySelector<HTMLElement>('.st-overlay')!;
  return { el, api, skeletons, overlay };
}

describe('loading skeleton', () => {
  it('shows placeholder rows, pinned columns included, while the first rows load', () => {
    const { el, skeletons, overlay } = setup();
    expect(skeletons().length).toBeGreaterThanOrEqual(5);
    expect(
      el.querySelector('.st-skeleton-row > .st-row-pinned-left .st-skeleton-bar'),
    ).not.toBeNull();
    expect(el.querySelector('.st-skeleton-row > .st-row-center .st-skeleton-bar')).not.toBeNull();
    expect([...skeletons()].every((r) => r.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(el.querySelector('.st-body-center .st-sr-only')?.textContent).toBe('Loading…');
    expect(el.querySelector('.st-grid-surface')!.getAttribute('aria-busy')).toBe('true');
    expect(overlay().hidden).toBe(true);
  });

  it('replaces them with the rows once loaded', () => {
    const { el, api, skeletons } = setup();
    api.setRowData([
      { id: 1, name: 'Ann', city: 'Oslo' },
      { id: 2, name: 'Bo', city: 'Rome' },
    ]);
    api.setLoading(false);
    expect(skeletons()).toHaveLength(0);
    expect(el.querySelectorAll('.st-body-center .st-row')).toHaveLength(2);
    expect(el.querySelector('.st-grid-surface')!.hasAttribute('aria-busy')).toBe(false);
  });

  it('shows the empty message after loading nothing', () => {
    const { api, skeletons, overlay } = setup();
    api.setLoading(false);
    expect(skeletons()).toHaveLength(0);
    expect(overlay().hidden).toBe(false);
  });

  it('keeps the Loading… message with loadingSkeleton: false', () => {
    const { skeletons, overlay } = setup({ loadingSkeleton: false });
    expect(skeletons()).toHaveLength(0);
    expect(overlay().hidden).toBe(false);
    expect(overlay().textContent).toContain('Loading');
  });
});
