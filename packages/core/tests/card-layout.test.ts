import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actionsColumn, createGrid, type GridOptions, imageColumn } from '../src/index.js';

type Row = {
  id: number;
  name: string;
  city: string;
  battery: number;
  notes: string;
  secret: string;
};

const rows = (): Row[] =>
  Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    name: `Sensor ${i + 1}`,
    city: ['Oslo', 'Rome'][i % 2]!,
    battery: (i * 17) % 100,
    notes: 'n',
    secret: 's',
  }));

let hosts: HTMLElement[] = [];
let gridWidth = 380;

beforeEach(() => {
  gridWidth = 380;
  // The grid root's width decides the layout (jsdom has no layout)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('st-grid') || this.classList.contains('st-grid-surface')
      ? gridWidth
      : 0;
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    rowSelection: 'multiple',
    cardLayout: { fields: 2 },
    columnDefs: [
      { field: 'name', pinned: 'left' },
      { field: 'city' },
      { field: 'secret', cardHidden: true },
      { field: 'battery', dataType: 'number' },
      { field: 'notes' },
    ],
    ...options,
  });
  const root = el.querySelector<HTMLElement>('.st-grid')!;
  const row = (id: number) =>
    el.querySelector<HTMLElement>(`.st-body-viewport .st-row[data-st-row-id="${id}"]`)!;
  const cell = (id: number, colId: string) =>
    row(id).querySelector<HTMLElement>(`.st-cell[data-st-col-id="${colId}"]`)!;
  return { el, api, root, row, cell };
}

describe('cardLayout', () => {
  it('shows rows as cards below the breakpoint: one zone, a title and labelled fields', () => {
    const { el, root, cell } = setup();
    expect(root.classList.contains('st-card-layout')).toBe(true);
    // Pinned columns join the one zone of the card
    expect(el.querySelectorAll('.st-body-left .st-row')).toHaveLength(0);
    expect(cell(1, 'name').classList.contains('st-card-title')).toBe(true);
    expect(cell(1, 'city').querySelector('.st-card-label')?.textContent).toBe('City');
    expect(cell(1, 'city').textContent).toBe('CityOslo');
    // cardHidden, and columns past `fields`, are left out
    expect(cell(1, 'secret').classList.contains('st-card-hidden')).toBe(true);
    expect(cell(1, 'notes').classList.contains('st-card-hidden')).toBe(true);
    expect(cell(1, 'battery').classList.contains('st-card-hidden')).toBe(false);
    // Card height: padding, title and two fields
    expect(root.style.getPropertyValue('--st-card-height')).toBe('94px');
  });

  it('keeps the card height in step with the shown fields', () => {
    const { api, root } = setup();
    expect(root.style.getPropertyValue('--st-card-height')).toBe('94px');
    api.setColumnVisible('city', false);
    // Title, battery and notes (notes moves up into the two fields)
    expect(root.style.getPropertyValue('--st-card-height')).toBe('94px');
    api.setColumnVisible('battery', false);
    api.setColumnVisible('notes', false);
    expect(root.style.getPropertyValue('--st-card-height')).toBe('46px');
  });

  it('skips fields left out of the card with the arrow keys', () => {
    const { cell } = setup();
    const start = cell(1, 'city');
    start.focus();
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    press('ArrowRight'); // secret is cardHidden: on to battery
    expect((document.activeElement as HTMLElement).dataset.stColId).toBe('battery');
    press('ArrowRight'); // notes is past `fields`: stays on battery
    expect((document.activeElement as HTMLElement).dataset.stColId).toBe('battery');
    press('ArrowLeft');
    expect((document.activeElement as HTMLElement).dataset.stColId).toBe('city');
  });

  it('puts an image column on the left and the buttons at the bottom of the card', () => {
    const { root, cell } = setup({
      columnDefs: [
        { field: 'notes', headerName: 'Photo', ...imageColumn<Row>({ src: () => '/a.png' }) },
        { field: 'name', cellSubtitle: () => 'sub', cellSubtitlePosition: 'below' },
        { field: 'city' },
        {
          colId: 'act',
          ...actionsColumn<Row>({ actions: [{ id: 'go', label: 'Go', onClick: () => {} }] }),
        },
      ],
    });
    expect(root.classList.contains('st-card-has-image')).toBe(true);
    expect(cell(1, 'notes').classList.contains('st-card-image')).toBe(true);
    expect(cell(1, 'notes').querySelector('.st-card-label')).toBeNull();
    expect(cell(1, 'name').classList.contains('st-card-title')).toBe(true);
    expect(cell(1, 'name').classList.contains('st-card-two-line')).toBe(true);
    expect(cell(1, 'act').classList.contains('st-card-actions')).toBe(true);
    // Title with a subtitle (44), one field (24), buttons (40), padding (20)
    expect(root.style.getPropertyValue('--st-card-height')).toBe('128px');
    expect(root.style.getPropertyValue('--st-card-lines')).toBe('3');
  });

  it('sorts from the Sort by bar', () => {
    const { el, api } = setup();
    const select = el.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'None',
      'Name',
      'City',
      'Secret',
      'Battery',
      'Notes',
    ]);
    select.value = 'battery';
    select.dispatchEvent(new Event('change'));
    expect(api.getSortModel()).toEqual([{ colId: 'battery', sort: 'asc' }]);
    el.querySelector<HTMLButtonElement>('.st-card-sort-dir')!.click();
    expect(api.getSortModel()).toEqual([{ colId: 'battery', sort: 'desc' }]);
  });

  it('keeps focus in the Sort by bar when a cleared sort disables the direction button', () => {
    const { el, api } = setup();
    const select = el.querySelector<HTMLSelectElement>('.st-card-sort-select')!;
    const dir = el.querySelector<HTMLButtonElement>('.st-card-sort-dir')!;
    api.setSortModel([{ colId: 'city', sort: 'asc' }]);
    expect(dir.disabled).toBe(false);
    dir.focus();
    // The sort cleared from elsewhere (the API) while the button has focus
    api.setSortModel([]);
    expect(dir.disabled).toBe(true);
    expect(document.activeElement).toBe(select);
    // Without focus on it, the button is disabled and focus stays where it is
    api.setSortModel([{ colId: 'city', sort: 'asc' }]);
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    api.setSortModel([]);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('stays a grid above the breakpoint and when off', () => {
    gridWidth = 900;
    expect(setup().root.classList.contains('st-card-layout')).toBe(false);
    gridWidth = 380;
    const off = setup({ cardLayout: false });
    expect(off.root.classList.contains('st-card-layout')).toBe(false);
    expect(off.el.querySelector('.st-card-label')).toBeNull();
  });

  it('switches back to the grid when it gets wider', () => {
    const { el, api, root } = setup();
    gridWidth = 900;
    // A full render re-checks the width (in a browser the resize observer does)
    api.setColumnDefs([{ field: 'name', pinned: 'left' }, { field: 'city' }]);
    expect(root.classList.contains('st-card-layout')).toBe(false);
    expect(el.querySelector('.st-card-sortbar')).toBeNull();
    expect(el.querySelector('.st-card-label')).toBeNull();
    expect(el.querySelectorAll('.st-body-left .st-row').length).toBeGreaterThan(0);
  });
});
