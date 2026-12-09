import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid } from '../src/index.js';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

type Row = { id: string; department: string; team: string; path: string[] };

const rows = (): Row[] => [
  { id: '1', department: 'Eng', team: 'Core', path: ['VP'] },
  { id: '2', department: 'Eng', team: 'Web', path: ['VP', 'Lead'] },
  { id: '3', department: 'Ops', team: 'Infra', path: ['VP', 'Lead', 'Team'] },
];

const TREE_WARNING = 'Stramien: row grouping (ColDef.rowGroup) is ignored while treeData is on.';

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts) host.remove();
  hosts = [];
  vi.restoreAllMocks();
});

/** A grid grouped by department and team, as the demos' "grouped" dataset leaves it. */
function groupedGrid() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const api = createGrid<Row>(host, {
    columnDefs: [
      { field: 'id' },
      { field: 'department', enableRowGroup: true },
      { field: 'team', enableRowGroup: true },
    ],
    rowData: rows(),
  });
  api.setRowGroupColumns(['department', 'team']);
  return api;
}

const treeOptions = {
  treeData: true,
  getDataPath: (data: Row) => data.path,
  rowData: rows(),
};

describe('leaving the grouped dataset for Org Tree (T20)', () => {
  it('warns when treeData turns on while the grouping is still set', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = groupedGrid();
    api.updateOptions(treeOptions);
    api.setRowGroupColumns([]);
    expect(warn).toHaveBeenCalledWith(TREE_WARNING);
  });

  it('does not warn when the grouping is cleared before the new options go out', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const api = groupedGrid();
    api.setRowGroupColumns([]);
    api.updateOptions(treeOptions);
    expect(warn).not.toHaveBeenCalledWith(TREE_WARNING);
  });
});

/** The source of the block that opens at the first `{` after `marker`. */
function blockAfter(source: string, marker: string): string {
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`no ${marker}`);
  const open = source.indexOf('{', start + marker.length);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open, i + 1);
  }
  throw new Error(`unterminated block after ${marker}`);
}

/**
 * Each framework demo's dataset-change handler, and the call in it that hands the grid its new
 * rows (the adapter pushes the new options, treeData included, after that).
 */
const HANDLERS = [
  {
    file: 'apps/demo-react/src/App.tsx',
    marker: 'const handleDatasetChange = (mode: DatasetMode) =>',
    rowsCall: 'setEmployees(',
  },
  {
    file: 'apps/demo-vue/src/App.vue',
    marker: 'function onDatasetChange(e: Event): void',
    rowsCall: 'employees.value =',
  },
  {
    file: 'apps/demo-angular/src/app/app.component.ts',
    marker: 'onDatasetChange(event: Event): void',
    rowsCall: 'this.employees.set(',
  },
];

describe('framework demos clear the dataset grouping before the new options go out (T20)', () => {
  for (const { file, marker, rowsCall } of HANDLERS) {
    describe(file, () => {
      const source = read(file);
      const handler = blockAfter(source, marker);

      it('clears the grouping synchronously in the handler, before the new rows', () => {
        const clear = handler.search(/\?\.setRowGroupColumns\(\[\]\)/);
        expect(clear).toBeGreaterThan(-1);
        expect(clear).toBeLessThan(handler.indexOf(rowsCall));
      });

      it('never clears the grouping in a deferred call', () => {
        // The deferred call (React effect, Vue post-flush watcher, Angular afterNextRender)
        // runs after the adapter pushed treeData, which is too late to clear the grouping
        expect(source).not.toMatch(/setRowGroupColumns\([^)]*\?\s*DATASET_GROUP_BY\s*:\s*\[\]\)/);
      });
    });
  }
});
