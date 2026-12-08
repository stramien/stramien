import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SHOWCASES, showcaseOptions } from '../../../apps/demo-vanilla/src/showcases';
import { createGrid, type GridOptions } from '../src/index.js';

const repoRoot = resolve(__dirname, '../../..');

const SHOWCASE_COPIES = [
  'apps/demo-vanilla/src/showcases.ts',
  'apps/demo-react/src/showcases.ts',
  'apps/demo-vue/src/showcases.ts',
  'apps/demo-angular/src/app/showcases.ts',
];

const showcase = (id: string) => {
  const sc = SHOWCASES.find((s) => s.id === id);
  if (!sc) throw new Error(`no showcase ${id}`);
  return sc;
};

let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const h of hosts) h.remove();
  hosts = [];
});

describe('demo showcases follow the current grid API', () => {
  it('the Pivot tip names the column that holds the groups once the Pivot switch is off', () => {
    const sc = showcase('pivot');
    const el = document.createElement('div');
    document.body.appendChild(el);
    hosts.push(el);
    const api = createGrid(el, showcaseOptions(sc) as GridOptions<unknown>);
    api.setPivotMode(false);

    const first = el.querySelector<HTMLElement>('.st-header-cell[data-st-col-id]');
    const header = first?.querySelector('.st-header-label')?.textContent ?? '';
    const treeCell = el.querySelector<HTMLElement>('.st-row-tree-group .st-tree-cell');
    // The automatic group column comes first and holds the region keys
    expect(header).not.toBe('');
    expect(treeCell?.dataset.stColId).toBe(first?.dataset.stColId);
    expect(treeCell?.textContent).toMatch(/EMEA|Americas|APAC/);

    const switchTip = sc.tryThis.find((t) => t.includes('Pivot switch off'));
    expect(switchTip).toBeDefined();
    expect(switchTip).toContain(header);
    api.destroy();
  });

  it('no copy still says only a field (not a valueGetter) gets a group total', () => {
    for (const file of SHOWCASE_COPIES) {
      const text = readFileSync(resolve(repoRoot, file), 'utf8');
      expect(text, file).not.toContain('(not a valueGetter)');
    }
  });

  it('the Tasks columns fit a desktop page without scrolling sideways', () => {
    const cols = showcase('tasks').createOptions().columnDefs ?? [];
    const total = cols.reduce(
      (sum, c) => sum + ('width' in c && typeof c.width === 'number' ? c.width : 0),
      0,
    );
    expect(total).toBeLessThanOrEqual(1074);
  });
});
