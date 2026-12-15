/**
 * The filter panel's set checkboxes with server-side rows: the server holds the rows, so the
 * loaded page may lack values the column's `filterValues` lists.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { type ColDef, createGrid, type GridApi } from '../src/index.js';

type User = { id: number; plan: string };

const hosts: HTMLElement[] = [];
const apis: GridApi<User>[] = [];
afterEach(() => {
  for (const api of apis.splice(0)) api.destroy();
  for (const el of hosts.splice(0)) el.remove();
});

const tick = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
};

// The loaded page has free users only
const page: User[] = [
  { id: 1, plan: 'Free' },
  { id: 2, plan: 'Free' },
];

async function setup(filterValues: ColDef<User>['filterValues']) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<User>(el, {
    rowModelType: 'serverSide',
    serverSideDatasource: { getRows: async () => ({ rows: page, totalRows: page.length }) },
    getRowId: ({ data }) => String(data.id),
    columnDefs: [{ field: 'id' }, { field: 'plan', filter: 'set', filterValues }],
    filterPanel: { columns: ['plan'] },
  });
  apis.push(api);
  await tick();
  return el;
}

/** The panel's checkbox values for the plan column, and whether any shows a count. */
function panelValues(el: HTMLElement) {
  const labels = [...el.querySelectorAll('.st-filter-panel .st-filter-value')];
  return {
    keys: labels.map((l) => l.querySelector('input')!.value),
    counts: labels.filter((l) => l.querySelector('.st-filter-value-count')).length,
  };
}

describe('filter panel with server-side rows', () => {
  it('lists every value of an array filterValues, without counts', async () => {
    const el = await setup(['Free', 'Certificate', 'Guided']);
    const { keys, counts } = panelValues(el);
    expect([...keys].sort()).toEqual(['Certificate', 'Free', 'Guided']);
    expect(counts).toBe(0);
  });

  it('passes the loaded values to a filterValues function', async () => {
    const seen: string[][] = [];
    const el = await setup(({ values }) => {
      seen.push([...values]);
      return [...values, 'Guided'];
    });
    expect(seen.at(-1)).toEqual(['Free']);
    expect([...panelValues(el).keys].sort()).toEqual(['Free', 'Guided']);
  });

  it('lists the loaded values without filterValues', async () => {
    const el = await setup(undefined);
    expect(panelValues(el).keys).toEqual(['Free']);
  });
});
