import { describe, expect, it } from 'vitest';
import { type GridOptions, toneColumn } from '../src/index.js';
import { mountGrid } from './helpers.js';

type Device = { id: number; name: string; battery: number; margin: number; state: string };

const devices = (): Device[] => [
  { id: 1, name: 'Sensor A', battery: 8, margin: -120, state: 'offline' },
  { id: 2, name: 'Sensor B', battery: 22, margin: 0, state: 'online' },
  { id: 3, name: 'Sensor C', battery: 80, margin: 340, state: 'idle' },
];

function setup(options: Partial<GridOptions<Device>>) {
  const { el, api } = mountGrid<Device>({
    rowData: devices(),
    getRowId: ({ data }) => String(data.id),
    columnDefs: [],
    ...options,
  });
  const cell = (id: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, cell };
}

describe('cellTone', () => {
  it('marks cells with the tone a function returns, and follows data changes', () => {
    const { api, cell } = setup({
      columnDefs: [
        {
          field: 'battery',
          cellTone: ({ value }) => ((value as number) < 15 ? 'danger' : undefined),
        },
      ],
    });
    expect(cell(1, 'battery').dataset.stTone).toBe('danger');
    expect(cell(2, 'battery').dataset.stTone).toBeUndefined();
    api.applyTransaction({
      update: [{ id: 1, name: 'Sensor A', battery: 60, margin: -120, state: 'offline' }],
    });
    expect(cell(1, 'battery').dataset.stTone).toBeUndefined();
    api.applyTransaction({
      update: [{ id: 2, name: 'Sensor B', battery: 3, margin: 0, state: 'online' }],
    });
    expect(cell(2, 'battery').dataset.stTone).toBe('danger');
  });

  it('takes a fixed tone and the dot style, and keeps the dot out of the cell text', () => {
    const { cell, api } = setup({
      columnDefs: [{ field: 'name', cellTone: 'info', cellToneStyle: 'dot' }],
    });
    const c = cell(1, 'name');
    expect(c.dataset.stTone).toBe('info');
    expect(c.dataset.stToneStyle).toBe('dot');
    expect(c.textContent).toBe('Sensor A');
    expect(api.getDataAsCsv()).not.toContain('•');
  });
});

describe('toneColumn', () => {
  const tone = (opts: Parameters<typeof toneColumn>[0], value: unknown) => {
    const def = toneColumn<Device>(opts);
    const fn = def.cellTone as (p: { value: unknown }) => string | undefined;
    return fn({ value });
  };

  it('picks the nearest threshold below and above', () => {
    const opts = { below: { 30: 'warning', 15: 'danger' } } as const;
    expect(tone(opts, 8)).toBe('danger');
    expect(tone(opts, 15)).toBe('warning');
    expect(tone(opts, 29.9)).toBe('warning');
    expect(tone(opts, 30)).toBeUndefined();
    const high = { above: { 90: 'warning', 95: 'danger' } } as const;
    expect(tone(high, 96)).toBe('danger');
    expect(tone(high, 95)).toBe('warning');
    expect(tone(high, 90)).toBeUndefined();
  });

  it('colors by sign and by text value, and ignores empty values', () => {
    const opts = {
      negative: 'danger',
      positive: 'success',
      zero: 'neutral',
      map: { offline: 'danger', online: 'success' },
    } as const;
    expect(tone(opts, -1)).toBe('danger');
    expect(tone(opts, 2)).toBe('success');
    expect(tone(opts, 0)).toBe('neutral');
    expect(tone(opts, '12')).toBe('success');
    expect(tone(opts, 'offline')).toBe('danger');
    expect(tone(opts, 'constructor')).toBeUndefined();
    expect(tone(opts, null)).toBeUndefined();
    expect(tone(opts, '')).toBeUndefined();
    expect(toneColumn({ style: 'dot', negative: 'danger' }).cellToneStyle).toBe('dot');
  });

  it('renders in a grid with thresholds', () => {
    const { cell } = setup({
      columnDefs: [
        { field: 'battery', ...toneColumn({ below: { 15: 'danger', 30: 'warning' } }) },
        { field: 'margin', ...toneColumn({ negative: 'danger', positive: 'success' }) },
      ],
    });
    expect(
      [1, 2, 3].map((id) => [
        cell(id, 'battery').dataset.stTone,
        cell(id, 'margin').dataset.stTone,
      ]),
    ).toEqual([
      ['danger', 'danger'],
      ['warning', undefined],
      [undefined, 'success'],
    ]);
  });
});
