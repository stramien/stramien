import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleCss } from '../../../scripts/bundle-css.mjs';
import {
  badgeColumn,
  booleanColumn,
  type ColumnDefItem,
  createBuiltInColumnTypes,
  createGrid,
  type GridApi,
  type GridOptions,
} from '../src/index.js';

/*
 * U4: a badge wider than its cell was cut off flat by the cell's overflow, mid-glyph and
 * without its rounded end ("In prog"). The pill now shrinks to the cell and its text, in an
 * inner .st-badge-text, ends in an ellipsis ("In pr…"). jsdom does not lay out, so these
 * tests check the markup, the CSS rules and the auto-size measurement with stubbed sizes;
 * the look is checked in a browser separately.
 */

type Row = { id: number; status: string; done: boolean };

const rows = (): Row[] => [
  { id: 1, status: 'In progress', done: true },
  { id: 2, status: 'Review', done: false },
];

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

function setup(columnDefs: ColumnDefItem<Row>[], options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs,
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    ...options,
  });
  const cell = (id: number, colId: string) =>
    el.querySelector<HTMLElement>(
      `.st-body-viewport .st-row[data-st-row-id="${id}"] .st-cell[data-st-col-id="${colId}"]`,
    )!;
  return { el, api, cell };
}

describe('badge markup', () => {
  it('puts the badge text in an inner .st-badge-text, after the dot', () => {
    const { cell } = setup([
      { field: 'status', ...badgeColumn<Row>({ dot: true, map: { Review: 'purple' } }) },
    ]);
    const pill = cell(1, 'status').querySelector<HTMLElement>('.st-badge')!;
    expect(pill).not.toBeNull();
    const children = [...pill.childNodes];
    expect(children).toHaveLength(2);
    expect((children[0] as HTMLElement).className).toBe('st-badge-dot');
    const text = children[1] as HTMLElement;
    expect(text.className).toBe('st-badge-text');
    expect(text.textContent).toBe('In progress');
    expect(pill.textContent).toBe('In progress');
    expect(cell(2, 'status').querySelector('.st-badge > .st-badge-text')?.textContent).toBe(
      'Review',
    );
  });

  it('uses the inner text span without a dot and for a mapped label', () => {
    const { cell } = setup([
      {
        field: 'status',
        ...badgeColumn<Row>({ map: { 'In progress': { tone: 'info', label: 'Doing' } } }),
      },
    ]);
    const pill = cell(1, 'status').querySelector<HTMLElement>('.st-badge')!;
    expect(pill.children).toHaveLength(1);
    expect(pill.querySelector(':scope > .st-badge-text')?.textContent).toBe('Doing');
  });

  it("booleanColumn's pill style uses the same inner text span", () => {
    const { cell } = setup([
      { field: 'done', ...booleanColumn<Row>({ style: 'pill', trueLabel: 'Finished' }) },
    ]);
    const pill = cell(1, 'done').querySelector<HTMLElement>('.st-badge')!;
    expect(pill.querySelector(':scope > .st-badge-text')?.textContent).toBe('Finished');
    expect(cell(2, 'done').querySelector('.st-badge > .st-badge-text')?.textContent).toBe('No');
  });
});

describe('badge column minimum width', () => {
  it('badgeColumn() sets a default minWidth of 96, so fitting does not squeeze badges', () => {
    expect(badgeColumn().minWidth).toBe(96);
    const { api } = setup([{ field: 'status', width: 60, ...badgeColumn<Row>() }]);
    const col = api.getColumns().find((c) => c.colId === 'status')!;
    expect(col.minWidth).toBe(96);
    expect(col.width).toBe(96);
  });

  it("applies to the built-in 'badge' column type", () => {
    const { api } = setup([{ field: 'status', type: 'badge' }], {
      columnTypes: createBuiltInColumnTypes<Row>(),
    });
    expect(api.getColumns().find((c) => c.colId === 'status')?.minWidth).toBe(96);
  });

  it('an explicit minWidth after the spread wins', () => {
    const { api } = setup([{ field: 'status', ...badgeColumn<Row>(), minWidth: 72 }]);
    expect(api.getColumns().find((c) => c.colId === 'status')?.minWidth).toBe(72);
  });
});

describe('auto-size of badge columns', () => {
  it('counts the text a shrunken badge cuts off', () => {
    const { el, api } = setup([{ field: 'status', width: 100, ...badgeColumn<Row>() }]);
    const cells = el.querySelectorAll<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="status"]',
    );
    expect(cells.length).toBe(2);
    // Auto-size lays each cell out at max-content, where the badge (max-inline-size: 100% of
    // the cell) is no longer squeezed: the first cell then reports its full text, 150px. At
    // its column width the pill fits the cell, so the cell reports only 100px.
    const sizes = [150, 120];
    cells.forEach((c, i) => {
      c.getBoundingClientRect = () => {
        const width = c.style.getPropertyValue('width') === 'max-content' ? sizes[i]! : 100;
        return {
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: width,
          bottom: 20,
          width,
          height: 20,
        } as DOMRect;
      };
    });
    api.autoSizeColumn('status');
    // The widest unsqueezed cell, plus the pixel against rounding
    expect(api.getColumns().find((c) => c.colId === 'status')?.width).toBe(151);
  });

  it('shows the full badge text as a tooltip when it is cut off', () => {
    const { cell } = setup([{ field: 'status', ...badgeColumn<Row>() }]);
    const text = cell(1, 'status').querySelector<HTMLElement>('.st-badge-text')!;
    Object.defineProperty(text, 'scrollWidth', { configurable: true, value: 90 });
    Object.defineProperty(text, 'clientWidth', { configurable: true, value: 40 });
    text.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(text.title).toBe('In progress');
  });
});

/* ---- CSS rules ---- */

const here = dirname(fileURLToPath(import.meta.url));
const css = bundleCss(resolve(here, '../src/styles/st-grid.css')).replace(/\/\*[\s\S]*?\*\//g, '');

/** Merged declarations of every rule whose selector list contains exactly `selector`. */
function declarationsOf(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (let m = re.exec(css); m; m = re.exec(css)) {
    const selectors = m[1]!.split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (!selectors.includes(selector)) continue;
    for (const part of m[2]!.split(';')) {
      const colon = part.indexOf(':');
      if (colon < 0) continue;
      out.set(
        part.slice(0, colon).trim(),
        part
          .slice(colon + 1)
          .trim()
          .replace(/\s+/g, ' '),
      );
    }
  }
  return out;
}

describe('badge CSS', () => {
  it('lets the pill shrink to the cell and clip inside its own rounded box', () => {
    const d = declarationsOf('.st-badge');
    expect(d.get('max-inline-size')).toBe('100%');
    expect(d.get('min-inline-size')).toBe('0');
    expect(d.get('overflow')).toBe('hidden');
    expect(d.get('border-radius')).toBe('999px');
  });

  it('ends the badge text in an ellipsis', () => {
    const d = declarationsOf('.st-badge-text');
    expect(d.get('min-inline-size')).toBe('0');
    expect(d.get('overflow')).toBe('hidden');
    expect(d.get('text-overflow')).toBe('ellipsis');
    expect(d.get('white-space')).toBe('nowrap');
  });

  it('keeps the dot at its size when the pill shrinks', () => {
    expect(declarationsOf('.st-badge-dot').get('flex-shrink')).toBe('0');
  });
});

describe('badgeColumn with a function map', () => {
  // Rows of their own, with an audit action to map to a tone
  type Row = { id: number; name: string; action: string };

  const makeRows = (from: number, count: number): Row[] =>
    Array.from({ length: count }, (_, i) => ({
      id: from + i,
      name: `Row ${from + i}`,
      action: i % 2 ? 'delete.user' : 'create.user',
    }));

  it('derives the tone from the value and row, falling back to defaultTone', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    createGrid<Row>(el, {
      columnDefs: [
        {
          field: 'action',
          ...badgeColumn<Row>({
            map: (value, data) =>
              value.startsWith('delete')
                ? { tone: 'danger', label: `${value} #${data.id}` }
                : undefined,
            defaultTone: 'info',
          }),
        },
      ],
      rowData: makeRows(0, 2),
      getRowId: ({ data }) => String(data.id),
    });
    const badges = [...el.querySelectorAll<HTMLElement>('.st-badge')];
    expect(badges.map((b) => [b.dataset.tone, b.textContent])).toEqual([
      ['info', 'create.user'],
      ['danger', 'delete.user #1'],
    ]);
  });

  it('ignores inherited object keys in an object map', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    createGrid<{ id: number; s: string }>(el, {
      columnDefs: [{ field: 's', ...badgeColumn({ map: { ok: 'success' } }) }],
      rowData: [{ id: 0, s: 'constructor' }],
    });
    expect(el.querySelector<HTMLElement>('.st-badge')?.dataset.tone).toBe('neutral');
  });
});
