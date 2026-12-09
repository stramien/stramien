#!/usr/bin/env node
// Tests the adapters on the lowest framework versions their peer ranges promise. CI runs it in
// the min-versions jobs of .github/workflows/ci.yml; the other jobs test the locked versions.
//
//   node scripts/version-matrix.mjs apply-floor
//     Write pnpm overrides to the root package.json that pin react, react-dom and vue to the floor
//     of the peer ranges in packages/react and packages/vue. Run `pnpm install
//     --no-frozen-lockfile` after it. It edits package.json: locally, undo it with
//     `git checkout package.json pnpm-lock.yaml` and a frozen install.
//   node scripts/version-matrix.mjs check-floor
//     Fail unless react, react-dom and vue resolve to the floor from packages/react, packages/vue
//     and packages/charts, so an override pnpm ignored cannot pass on the locked versions.
//   node scripts/version-matrix.mjs angular-floor [--keep]
//     Pack @stramien/core, charts and angular (build them first), install the tarballs with npm
//     into a scratch app on the floor of the @angular/core peer range and `ng build` it. That runs
//     that Angular release's linker on the partial-compiled adapter and type-checks a strict
//     template against the adapter's .d.ts files. `--keep` keeps the scratch directory.
//
// The floor of a range is the newest release of its lowest major when the range starts at a
// major (`^18.0.0 || ^19.0.0` tests the latest React 18), and the newest patch of its lowest minor
// when it starts at a minor (`^3.3.0` tests the latest Vue 3.3). Node built-ins only: semver is
// not a dependency, so the range parser below handles the forms package.json peers use (^, ~, >=,
// <, x-ranges, hyphen ranges, exact versions and ||).
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} text */
function parseVersion(text) {
  const match = /^v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(?:-[\w.]+)?$/.exec(text);
  if (!match) return null;
  return [match[1], match[2], match[3]].map((part) =>
    part === undefined || !/^\d+$/.test(part) ? 0 : Number(part),
  );
}

/** @param {number[]} a @param {number[]} b */
function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Splits a range into its `||` alternatives, each a list of comparators such as `>=18.0.0`. */
function alternatives(range) {
  return range.split('||').map((alternative) =>
    alternative
      .trim()
      .replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1')
      .split(/\s+/)
      .filter(Boolean),
  );
}

/**
 * Returns the lowest version a semver range allows, as `major.minor.patch`.
 * @param {string} range For example `>=18.0.0`, `^18 || ^19` or `>=18 <22`.
 * @returns {string}
 */
export function lowerBound(range) {
  let lowest = null;
  for (const comparators of alternatives(range)) {
    let low = null;
    for (const comparator of comparators) {
      if (comparator.startsWith('<') || comparator === '-') continue;
      if (comparator.startsWith('>') && !comparator.startsWith('>=')) {
        throw new Error(`"${range}": exclusive lower bounds (>) are not supported, use >=`);
      }
      const version = parseVersion(comparator.replace(/^(>=|=|\^|~)/, ''));
      if (version && (!low || compareVersions(version, low) > 0)) low = version;
      // In a hyphen range (1.2 - 2) only the first version is a lower bound
      if (comparators[1] === '-') break;
    }
    if (!low) throw new Error(`"${range}" has no lower bound`);
    if (!lowest || compareVersions(low, lowest) < 0) lowest = low;
  }
  return lowest.join('.');
}

/**
 * Whether every alternative of a range has an upper bound, so the range cannot match a future,
 * untested major.
 * @param {string} range
 * @returns {boolean}
 */
export function isBounded(range) {
  return alternatives(range).every((comparators) =>
    comparators.some(
      (comparator) =>
        comparator.startsWith('<') ||
        comparator === '-' ||
        ((comparator.startsWith('^') || comparator.startsWith('~')) &&
          parseVersion(comparator.slice(1)) !== null) ||
        (/^=?v?\d/.test(comparator) && parseVersion(comparator.replace(/^=/, '')) !== null),
    ),
  );
}

/**
 * The install spec CI tests for a peer range: the newest release of the lowest major when the
 * range starts at `x.0.0`, otherwise the newest patch of the lowest minor.
 * @param {string} range
 * @returns {string} `^18.0.0` or `~3.3.0`.
 */
export function floorSpec(range) {
  const [major, minor, patch] = lowerBound(range).split('.').map(Number);
  return minor === 0 && patch === 0 ? `^${major}.0.0` : `~${major}.${minor}.0`;
}

/**
 * Whether an installed version is on the line `floorSpec` selects.
 * @param {string} version An installed version such as `18.3.1`.
 * @param {string} spec A spec from `floorSpec`.
 * @returns {boolean}
 */
export function satisfiesFloor(version, spec) {
  const installed = parseVersion(version);
  const floor = parseVersion(spec.slice(1));
  if (!installed || !floor) return false;
  if (installed[0] !== floor[0]) return false;
  return spec.startsWith('^') || installed[1] === floor[1];
}

function readManifest(path) {
  return JSON.parse(readFileSync(join(root, path), 'utf8'));
}

function peerRange(pkg, dep) {
  const range = readManifest(`packages/${pkg}/package.json`).peerDependencies?.[dep];
  if (!range) throw new Error(`packages/${pkg}/package.json has no ${dep} peer`);
  return range;
}

/** The react, react-dom and vue install specs, from the adapters' peer ranges. */
function frameworkFloors() {
  const react = floorSpec(peerRange('react', 'react'));
  return {
    react,
    'react-dom': floorSpec(peerRange('react', 'react-dom')),
    vue: floorSpec(peerRange('vue', 'vue')),
  };
}

function applyFloor() {
  const floors = frameworkFloors();
  const manifest = readManifest('package.json');
  manifest.pnpm = { ...manifest.pnpm, overrides: { ...manifest.pnpm?.overrides, ...floors } };
  writeFileSync(join(root, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`pnpm overrides: ${JSON.stringify(floors)}`);
  console.log('Now run: pnpm install --no-frozen-lockfile');
}

function checkFloor() {
  const floors = frameworkFloors();
  const consumers = {
    react: ['react', 'react-dom'],
    vue: ['vue'],
    charts: ['react', 'react-dom', 'vue'],
  };
  let failed = false;
  for (const [pkg, deps] of Object.entries(consumers)) {
    const requireFromPackage = createRequire(join(root, 'packages', pkg, 'package.json'));
    for (const dep of deps) {
      const { version } = JSON.parse(
        readFileSync(requireFromPackage.resolve(`${dep}/package.json`), 'utf8'),
      );
      const ok = satisfiesFloor(version, floors[dep]);
      failed ||= !ok;
      console.log(
        `${ok ? 'ok  ' : 'FAIL'} packages/${pkg}: ${dep}@${version} (floor ${floors[dep]})`,
      );
    }
  }
  return failed ? 1 : 0;
}

const angularApp = {
  'angular.json': {
    version: 1,
    cli: { analytics: false, cache: { enabled: false } },
    projects: {
      app: {
        projectType: 'application',
        root: '',
        sourceRoot: 'src',
        architect: {
          build: {
            builder: '@angular/build:application',
            options: {
              outputPath: 'dist',
              index: 'src/index.html',
              browser: 'src/main.ts',
              tsConfig: 'tsconfig.json',
              styles: ['node_modules/@stramien/core/dist/styles.css'],
              // Critical CSS inlining (critters) failed in an Angular 18 build with
              // "link.parentNode.insertBefore is not a function". It has nothing to do with the
              // adapter, so it is off
              optimization: {
                scripts: true,
                styles: { minify: true, inlineCritical: false },
                fonts: false,
              },
            },
          },
        },
      },
    },
  },
  // What `ng new` generates, with strict templates so the adapter's input and template context
  // types are checked
  'tsconfig.json': {
    compilerOptions: {
      strict: true,
      noImplicitOverride: true,
      skipLibCheck: true,
      isolatedModules: true,
      experimentalDecorators: true,
      moduleResolution: 'bundler',
      target: 'ES2022',
      module: 'ES2022',
      lib: ['ES2022', 'dom'],
    },
    files: ['src/main.ts'],
    angularCompilerOptions: {
      strictInjectionParameters: true,
      strictInputAccessModifiers: true,
      strictTemplates: true,
    },
  },
  'src/index.html':
    '<!doctype html>\n<html lang="en">\n<body><app-root></app-root></body>\n</html>\n',
  'src/main.ts': `import { Component, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import {
  type ColDef,
  type GridReadyEvent,
  StCellDirective,
  StramienGridComponent,
} from '@stramien/angular';
import { StramienChartComponent } from '@stramien/angular/charts';
import {
  paginationModule,
  StramienGridComponent as ModularGridComponent,
} from '@stramien/angular/modular';

interface Row {
  name: string;
  amount: number;
}

// The modular entry's component, in its own component: both use the stramien-grid selector
@Component({
  selector: 'app-modular-grid',
  standalone: true,
  imports: [ModularGridComponent],
  template: \`
    <stramien-grid [rowData]="rows" [columnDefs]="columns" [pagination]="true" [modules]="modules" />
  \`,
})
class ModularGridHost {
  readonly rows: Row[] = [{ name: 'C', amount: 3 }];
  readonly columns: ColDef<Row>[] = [{ field: 'name' }, { field: 'amount' }];
  readonly modules = [paginationModule];
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [StramienGridComponent, StCellDirective, StramienChartComponent, ModularGridHost],
  template: \`
    <stramien-grid [rowData]="rows()" [columnDefs]="columns" (gridReady)="onReady($event)">
      <ng-template stCell="name" let-value let-row="data">
        {{ value }} ({{ row.amount }})
      </ng-template>
    </stramien-grid>
    <stramien-chart type="column" category="name" [values]="['amount']" [data]="rows()" />
    <app-modular-grid />
  \`,
})
class AppComponent {
  readonly rows = signal<Row[]>([
    { name: 'A', amount: 1 },
    { name: 'B', amount: 2 },
  ]);
  readonly columns: ColDef<Row>[] = [{ field: 'name' }, { field: 'amount' }];
  ready = false;

  onReady(event: GridReadyEvent<Row>): void {
    this.ready = event.api !== undefined;
  }
}

bootstrapApplication(AppComponent).catch((error: unknown) => console.error(error));
`,
};

function run(command, args, options = {}) {
  console.log(`$ ${command} ${args.join(' ')}`);
  execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });
}

function angularFloor(argv) {
  const range = peerRange('angular', '@angular/core');
  const spec = floorSpec(range);
  const work = mkdtempSync(join(tmpdir(), 'stramien-angular-floor-'));
  try {
    const tarballDir = join(work, 'tarballs');
    mkdirSync(tarballDir);
    const tarballs = {};
    for (const pkg of ['core', 'charts', 'angular']) {
      const before = new Set(readdirSync(tarballDir));
      run('pnpm', ['pack', '--pack-destination', tarballDir], { cwd: join(root, 'packages', pkg) });
      const file = readdirSync(tarballDir).find((name) => !before.has(name));
      if (!file) throw new Error(`pnpm pack produced no tarball for @stramien/${pkg}`);
      tarballs[`@stramien/${pkg}`] = `file:${join(tarballDir, file)}`;
    }

    const app = join(work, 'app');
    const angular = (names) => Object.fromEntries(names.map((name) => [`@angular/${name}`, spec]));
    const files = {
      ...angularApp,
      // TypeScript, rxjs, tslib and zone.js are left to npm, which installs the versions the
      // Angular release's own peer ranges ask for
      'package.json': {
        name: 'stramien-angular-floor',
        private: true,
        dependencies: {
          ...angular(['common', 'compiler', 'core', 'platform-browser']),
          ...tarballs,
        },
        devDependencies: angular(['build', 'cli', 'compiler-cli']),
      },
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(app, path)), { recursive: true });
      const text = typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`;
      writeFileSync(join(app, path), text);
    }

    console.log(
      `\nScratch app on @angular/*@${spec} (floor of the "${range}" peer range) in ${app}`,
    );
    run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: app });
    const requireFromApp = createRequire(join(app, 'package.json'));
    const installed = (name) =>
      JSON.parse(readFileSync(requireFromApp.resolve(`${name}/package.json`), 'utf8')).version;
    const core = installed('@angular/core');
    const tooling = ['@angular/build', 'typescript'].map((name) => `${name} ${installed(name)}`);
    console.log(`@angular/core ${core}, ${tooling.join(', ')}`);
    if (!satisfiesFloor(core, spec))
      throw new Error(`npm installed @angular/core ${core}, expected ${spec}`);
    run(join(app, 'node_modules', '.bin', 'ng'), ['build'], {
      cwd: app,
      env: { ...process.env, NG_CLI_ANALYTICS: 'false' },
    });
    console.log(`\nThe adapter builds in an Angular ${core} app.`);
  } finally {
    if (argv.includes('--keep')) console.log(`Kept ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
  return 0;
}

function main(argv) {
  const [command] = argv;
  if (command === 'apply-floor') return applyFloor() ?? 0;
  if (command === 'check-floor') return checkFloor();
  if (command === 'angular-floor') return angularFloor(argv);
  console.error(
    'Usage: node scripts/version-matrix.mjs apply-floor | check-floor | angular-floor [--keep]',
  );
  return 1;
}

// Node resolves symlinks in import.meta.url, so compare with the real path of the script argument
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
