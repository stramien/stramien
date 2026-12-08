#!/usr/bin/env node
// Prints the coverage of each package as a Markdown table, from the coverage/coverage-summary.json
// that `pnpm test:coverage` writes. CI appends it to the job summary. The thresholds themselves
// live in vitest.config.ts (coverage.thresholds); this script only reports.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const summaryPath = resolve(root, 'coverage/coverage-summary.json');
const metrics = ['lines', 'statements', 'branches', 'functions'];

if (!existsSync(summaryPath)) {
  // No report is written when a test fails, so say so instead of failing a second time
  console.log('No coverage report found (coverage/coverage-summary.json). Did the tests fail?');
  process.exit(0);
}

const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
const packages = new Map();

for (const [file, counts] of Object.entries(summary)) {
  if (file === 'total') continue;
  // packages/<name>/...; packages/angular/charts belongs to the angular package
  const name = relative(root, file).split(/[\\/]/)[1] ?? 'other';
  if (!packages.has(name)) {
    packages.set(name, Object.fromEntries(metrics.map((m) => [m, { covered: 0, total: 0 }])));
  }
  const totals = packages.get(name);
  for (const metric of metrics) {
    totals[metric].covered += counts[metric].covered;
    totals[metric].total += counts[metric].total;
  }
}

const pct = ({ covered, total }) => (total === 0 ? '100.00' : ((100 * covered) / total).toFixed(2));
const rows = [...packages.entries()].sort(([a], [b]) => a.localeCompare(b));

console.log('### Coverage\n');
console.log(`| Package | ${metrics.map((m) => m[0].toUpperCase() + m.slice(1)).join(' | ')} |`);
console.log(`| --- | ${metrics.map(() => '---:').join(' | ')} |`);
for (const [name, totals] of rows) {
  console.log(`| ${name} | ${metrics.map((m) => `${pct(totals[m])}%`).join(' | ')} |`);
}
console.log(`| **all** | ${metrics.map((m) => `**${pct(summary.total[m])}%**`).join(' | ')} |`);
console.log('\nThresholds: `coverage.thresholds` in vitest.config.ts.');
