#!/usr/bin/env node
// Bundle probe for @stramien/core (C77). Bundles a SOURCE entry, never dist, with the esbuild that
// tsup already brings into node_modules (nothing is downloaded), so it needs no build and never
// skips. For each probe it writes a one-line module in os.tmpdir() that re-exports the probed names
// from the entry, bundles it with --bundle --minify --format=esm, and reports the minified, gzip and
// brotli bytes and which marker strings the bundle contains.
//
//   node scripts/size-probe.mjs                      every probe in PROBES
//   node scripts/size-probe.mjs --entry packages/core/src/index.ts --import "{ createGrid }"
//   node scripts/size-probe.mjs --json               the same numbers as JSON
//
// A marker is a string literal that only one optional feature's source file contains. When a
// feature becomes an opt-in module, its marker must be absent from a bundle that leaves the module
// out and present in the full one. bundle-probe.test.ts checks the two preconditions that keep this
// from passing vacuously: each marker occurs in exactly one .ts file under packages/core/src (the one
// named in MARKERS), and today's createGrid bundle contains it. One opt-in marker is the exception
// (getRowsAfter, see OPT_IN_MARKERS): a type also names it, so it is not in MARKERS, and its
// absence from the minimal bundle is what shows it can be absent.
//
// The numbers are not size-limit's. size-limit (.size-limit.json) bundles dist with rolldown, does
// not define process.env.NODE_ENV, and reports brotli by default. This probe bundles source with
// esbuild and defines process.env.NODE_ENV as "production" explicitly (esbuild would also do that by
// itself for a minified browser build), so validate-options' development checks are dropped. Compare
// probe numbers with probe numbers, and set size-limit limits from size-limit's own output.
//
// Baseline at T01 (esbuild 0.28.2, createGrid from src/index.ts): 459,614 B min, 128,676 B gzip,
// 107,585 B brotli; size-limit on dist reported 103.08 kB brotli for the same import, over its
// 96 kB limit. The same probe on earlier source: main at 0.20.0 (C77's measurement) 340.11 kB min,
// 93.23 kB gzip; tag pre-split 415.99 kB min, 117.18 kB gzip.
// At T02 (the module registry and the GridCore/StramienGridCore split, no feature moved yet):
// 461,910 B min, 129,439 B gzip, 108,192 B brotli, all eight markers present.
// At T03 (the modular entry and the absent-module stubs, every feature still in the core):
// createGrid 462,707 B min, 129,797 B gzip, 108,218 B brotli; createGridCore from the modular
// entry with no modules 462,651 B min, 129,612 B gzip, 108,425 B brotli. All eight markers are
// present in both, because no feature has moved into a module yet.
// At T04 (Excel export is the first opt-in module): createGrid 464,294 B min, 130,102 B gzip,
// 108,715 B brotli (+0.23% gzip over T03, from the module indirection); createGridCore with no
// modules 450,497 B min, 125,269 B gzip, 104,751 B brotli, with xl/worksheets absent.
// At T05 (pivot mode and the group bar are opt-in modules): createGrid 466,340 B min, 130,895 B
// gzip, 109,219 B brotli (+0.61% gzip over T04, from the module indirection and the absent-module
// handling); createGridCore with no modules 439,190 B min, 121,865 B gzip, 101,999 B brotli, with
// xl/worksheets, __st_pivot_count__ and st-group-bar-zone absent.
// At T06 (cell selection and the fill handle are opt-in modules): createGrid 467,538 B min,
// 131,566 B gzip, 109,806 B brotli (+0.51% gzip over T05, from the module indirection and the
// new hook kinds); createGridCore with no modules 422,154 B min, 117,174 B gzip, 98,409 B brotli,
// with st-fill-handle-cell absent too.
// At T10 (every optional feature is an opt-in module): createGrid 476,262 B min, 135,821 B gzip,
// 112,274 B brotli (+5.55% gzip over T01, +3.23% over T06); createGridCore with no modules
// 309,513 B min, 86,265 B gzip, 73,621 B brotli, with every opt-in marker absent; createGridCore
// with the typical modules (cell selection, context and column menus, the filter UI, cell
// editing) 385,032 B min, 107,843 B gzip, 90,683 B brotli. size-limit on dist reported 107.88 kB
// for createGrid, 71.1 kB with no modules and 87.28 kB with the typical modules;
// .size-limit.json set all three limits about 3% above (111, 73.5 and 90 kB). Date fields in the
// grid's locale, their calendar and the time of date filters took createGrid to 112.01 kB and the
// typical modules to 91.53 kB; their limits went to 113 and 92.5 kB, agreed with the maintainer.
// createGrid since tag pre-split: 415,987 B to 476,262 B min (+14.5%), 117,182 B to 135,821 B
// gzip (+15.9%). Of that, pre-split to T01 is +43.6 kB min and +11.5 kB gzip, spread over the
// renderer and st-grid split commits (each view, controller and port added 0.5 to 3 kB min:
// their member and port property names survive minification); T01 to T10 is +16.6 kB min and
// +7.1 kB gzip, from the module registry, the module hooks and the absent-module tables.
// createGrid is what the Angular, React and Vue wrappers ship.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const coreSrcDir = join(repoRoot, 'packages', 'core', 'src');

/**
 * Marker string -> the one source file (relative to packages/core/src, with forward slashes) that
 * contains it. Only .ts files count: the same class names also occur in the stylesheets (styles/),
 * which are not part of the JS bundle. When a later step moves a feature file, update its path here.
 */
export const MARKERS = {
  'xl/worksheets': 'export/xlsx-writer.ts',
  'st-fill-handle-cell': 'renderer/fill-handle-view.ts',
  'st-group-bar-zone': 'renderer/group-bar-view.ts',
  'st-context-menu': 'renderer/context-menu-view.ts',
  '--st-gallery-cols': 'renderer/card-layout.ts',
  'st-find-box': 'renderer/find-view.ts',
  __st_pivot_count__: 'pipeline/pivot.ts',
  'st-sparkline': 'columns/column-types.ts',
  'st-row-drop-line': 'renderer/row-drag.ts',
  'st-detail-default-grid': 'renderer/master-detail-view.ts',
  'st-page-size-select': 'renderer/pagination-view.ts',
  'st-filter-condition': 'renderer/filter-popover.ts',
  'st-floating-summary-clear': 'renderer/floating-filter-row.ts',
  'st-filter-scrim': 'renderer/filter-panel-host.ts',
  'st-large-editor-footer': 'renderer/cell-editor.ts',
};

/**
 * Markers of features that are opt-in modules -> the modular entry's export of the module that
 * brings each one in. bundle-probe.test.ts checks that each is absent from createGridCore with no
 * modules and present once its module is imported. Each step that moves a feature into a module
 * adds its marker here. A marker that is not also in MARKERS occurs in more than one source file,
 * but only in one as code: getRowsAfter is also a member of the CursorDatasource type in
 * api/types.ts, which no bundle contains, so only the server-side loader puts it in a bundle.
 */
export const OPT_IN_MARKERS = {
  'xl/worksheets': 'excelExportModule',
  __st_pivot_count__: 'pivotModule',
  'st-group-bar-zone': 'groupBarModule',
  'st-fill-handle-cell': 'fillHandleModule',
  'st-context-menu': 'contextMenuModule',
  '--st-gallery-cols': 'cardLayoutModule',
  'st-row-drop-line': 'rowDragModule',
  'st-detail-default-grid': 'masterDetailModule',
  'st-find-box': 'findModule',
  getRowsAfter: 'serverSideModule',
  'st-page-size-select': 'paginationModule',
  'st-filter-condition': 'filterPopoverModule',
  'st-floating-summary-clear': 'floatingFiltersModule',
  'st-filter-scrim': 'filterPanelModule',
  'st-large-editor-footer': 'cellEditingModule',
  'st-sparkline': 'inferColumnsModule',
};

/**
 * Markers from the first draft that can never be absent, because code that stays in the core also
 * contains them. Kept here so nobody adds them back. bundle-probe.test.ts checks that each still
 * occurs in more than one file; if a later step moves the code out of the core so that one no
 * longer does (st-group-bar when the group bar's shell element moves into its module), delete the
 * entry here rather than changing the test.
 */
export const REJECTED_MARKERS = {
  pivot: 'locale-text, column-controller, normalize-state and many other core files contain it',
  sparkline: "validate-options' BUILT_IN_TYPE_NAMES and infer-columns contain it",
  'st-group-bar':
    'both group bar files contain it (the view and features/group-bar.ts, which creates the bar element); st-group-bar-zone is the group bar marker',
};

/**
 * The bundles the probe measures by default. `entry` is relative to the repo root; `imports` is the
 * export list the probe module re-exports from it. .size-limit.json has an entry with the same
 * name and import for each, on the built file (bundle-probe.test.ts checks that they agree).
 */
export const PROBES = [
  {
    name: '@stramien/core: createGrid',
    entry: 'packages/core/src/index.ts',
    imports: '{ createGrid }',
  },
  {
    name: '@stramien/core/modular: createGridCore (no modules)',
    entry: 'packages/core/src/modular.ts',
    imports: '{ createGridCore }',
  },
  {
    // A typical app: cell selection, both menus, the filter UI and cell editing, and nothing else
    name: '@stramien/core/modular: createGridCore + typical modules',
    entry: 'packages/core/src/modular.ts',
    imports:
      '{ createGridCore, cellSelectionModule, contextMenuModule, columnMenuModule, filterPopoverModule, floatingFiltersModule, filterPanelModule, cellEditingModule }',
  },
];

/** The esbuild tsup uses to build the packages, resolved through tsup's own dependencies. */
export function loadEsbuild() {
  const requireFromRoot = createRequire(join(repoRoot, 'package.json'));
  return createRequire(requireFromRoot.resolve('tsup/package.json'))('esbuild');
}

/** Every .ts file under `dir` (recursive), except tests and declaration files. */
function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.d.ts')
    ) {
      files.push(path);
    }
  }
  return files;
}

/**
 * The .ts files under packages/core/src (relative, forward slashes, sorted) whose text contains
 * `marker`.
 */
export function findMarkerFiles(marker, srcDir = coreSrcDir) {
  return sourceFiles(srcDir)
    .filter((file) => readFileSync(file, 'utf8').includes(marker))
    .map((file) => relative(srcDir, file).split(sep).join('/'))
    .sort();
}

/**
 * Bundles `imports` from `entry` (absolute, or relative to the repo root) and measures the result.
 * Resolves to `{ esbuildVersion, minBytes, gzipBytes, brotliBytes, markers }`, where `markers` maps
 * each requested marker (by default those of MARKERS and OPT_IN_MARKERS) to whether the minified
 * bundle contains it.
 */
export async function probeBundle({
  entry,
  imports,
  markers = [...new Set([...Object.keys(MARKERS), ...Object.keys(OPT_IN_MARKERS)])],
}) {
  const esbuild = loadEsbuild();
  const entryPath = resolve(repoRoot, entry);
  const workDir = mkdtempSync(join(tmpdir(), 'stramien-size-probe-'));
  try {
    const probeFile = join(workDir, 'probe.mjs');
    // Re-exporting keeps the names alive, the way an app that uses them would
    const specifier = JSON.stringify(entryPath.split(sep).join('/'));
    writeFileSync(probeFile, `export ${imports} from ${specifier};\n`);
    const result = await esbuild.build({
      entryPoints: [probeFile],
      bundle: true,
      minify: true,
      format: 'esm',
      platform: 'browser',
      define: { 'process.env.NODE_ENV': '"production"' },
      write: false,
      logLevel: 'silent',
    });
    const code = result.outputFiles[0].contents;
    const text = new TextDecoder().decode(code);
    return {
      esbuildVersion: esbuild.version,
      minBytes: code.byteLength,
      gzipBytes: gzipSync(code, { level: 9 }).byteLength,
      brotliBytes: brotliCompressSync(code, {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).byteLength,
      markers: Object.fromEntries(markers.map((marker) => [marker, text.includes(marker)])),
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const args = { json: false, entry: undefined, imports: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') args.json = true;
    else if (arg === '--entry') args.entry = argv[++i];
    else if (arg === '--import') args.imports = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (args.imports && !args.entry) throw new Error('--import needs --entry');
  return args;
}

const kB = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const probes = args.entry
    ? [{ name: args.entry, entry: args.entry, imports: args.imports ?? '*' }]
    : PROBES;
  const results = [];
  for (const probe of probes) {
    const imports = probe.imports === '*' ? '* as probed' : probe.imports;
    results.push({ ...probe, ...(await probeBundle({ entry: probe.entry, imports })) });
  }
  if (args.json) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }
  for (const result of results) {
    console.log(`${result.name} (esbuild ${result.esbuildVersion})`);
    console.log(`  ${result.imports} from ${result.entry}`);
    console.log(
      `  min ${kB(result.minBytes)}  gzip ${kB(result.gzipBytes)}  brotli ${kB(result.brotliBytes)}`,
    );
    for (const [marker, present] of Object.entries(result.markers)) {
      console.log(`  ${present ? 'present' : 'absent '}  ${marker}`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
