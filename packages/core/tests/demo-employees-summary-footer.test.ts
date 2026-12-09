import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(__dirname, '../../..');
const read = (path: string): string => readFileSync(resolve(repoRoot, path), 'utf8');

/** The four files that define the Employees tab columns. */
const EMPLOYEE_FILES = [
  'apps/demo-vanilla/src/main.ts',
  'apps/demo-react/src/App.tsx',
  'apps/demo-vue/src/App.vue',
  'apps/demo-angular/src/app/app.component.ts',
];

/** The source of the first column definition object that starts with `field: '<field>'`. */
function columnDef(source: string, field: string): string {
  const start = source.indexOf(`field: '${field}',`);
  if (start < 0) throw new Error(`no column with field '${field}'`);
  const open = source.lastIndexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open, i + 1);
  }
  throw new Error(`unterminated column '${field}'`);
}

describe('Employees summary footer has no truncated row count (U16)', () => {
  for (const file of EMPLOYEE_FILES) {
    describe(file, () => {
      const source = read(file);

      it('keeps the summary label in the wide Employee column', () => {
        expect(source).toMatch(/label: 'Summary',\s*labelColId: 'name'/);
      });

      it('does not aggregate a row count into the 82px ID column', () => {
        const id = columnDef(source, 'id');
        expect(id).toContain('width: 82');
        expect(id).not.toContain('aggFunc');
        expect(id).not.toContain('summaryFormatter');
      });
    });
  }
});
