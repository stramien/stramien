#!/usr/bin/env node
// Checks the published shape of every @stramien package, on the tarballs pnpm would publish.
// Run after `pnpm build`. For each package it:
//   1. packs it with `pnpm pack`, which rewrites workspace: ranges and honours publishConfig.directory;
//   2. fails if the packed package.json still contains a workspace: range;
//   3. runs publint on the tarball;
//   4. runs @arethetypeswrong/cli on the tarball with the esm-only profile (the packages ship ESM only);
//   5. installs the extracted tarballs into a scratch node_modules and checks that require() resolves
//      every JS entry in the export map, then require()s the entries that need no peer dependencies;
//   6. checks the docs in the installed packages (check-package-docs.mjs): each package has its
//      README, llms.txt, CHANGELOG.md and docs, and every link in them reaches a file and heading
//      that is there, so an install from a mirror can be read without the repository.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackageDocs } from './check-package-docs.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packages = ['core', 'charts', 'react', 'vue', 'angular'];
// ng-packagr writes extensionless relative imports in its .d.ts files (`export * from './public-api'`),
// which TypeScript's node16 resolution rejects. Angular apps resolve types with `bundler` resolution,
// where they work, so that one rule is ignored for the Angular package only.
const attwIgnoredRules = { angular: ['internal-resolution-error'] };
// Entries that load without React, Vue, Angular or a DOM, so require() can run them fully on Node 22+.
const loadableEntries = [
  '@stramien/core',
  '@stramien/core/locales',
  '@stramien/core/internal',
  '@stramien/core/modular',
];

const work = mkdtempSync(join(tmpdir(), 'stramien-pack-'));
const failures = [];

function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio: 'pipe', ...options });
}

function check(label, fn) {
  try {
    fn();
    console.log(`ok   ${label}`);
  } catch (error) {
    const output = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
    failures.push(label);
    console.error(`FAIL ${label}\n${output || error.message}\n`);
  }
}

try {
  const tarballDir = join(work, 'tarballs');
  const consumer = join(work, 'consumer');
  mkdirSync(tarballDir);
  mkdirSync(join(consumer, 'node_modules', '@stramien'), { recursive: true });

  for (const pkg of packages) {
    const name = `@stramien/${pkg}`;
    const before = new Set(readdirSync(tarballDir));
    run('pnpm', ['pack', '--pack-destination', tarballDir], { cwd: join(root, 'packages', pkg) });
    const tarballName = readdirSync(tarballDir).find((file) => !before.has(file));
    if (!tarballName) throw new Error(`pnpm pack produced no tarball for ${name}`);
    const tarball = join(tarballDir, tarballName);

    const extracted = join(work, 'extracted', pkg);
    mkdirSync(extracted, { recursive: true });
    run('tar', ['-xzf', tarball, '-C', extracted]);
    const packageDir = join(extracted, 'package');
    const manifestText = readFileSync(join(packageDir, 'package.json'), 'utf8');
    const manifest = JSON.parse(manifestText);

    check(`${name}: packed package.json has no workspace: ranges`, () => {
      const leftovers = manifestText.match(/"[^"]+":\s*"workspace:[^"]*"/g);
      if (leftovers) throw new Error(`Unrewritten ranges: ${leftovers.join(', ')}`);
    });

    if (pkg !== 'core') {
      // A caret peer lets the app's own @stramien/core satisfy it, so only one copy is installed
      check(`${name}: @stramien/core is a caret peer, not a dependency`, () => {
        const peer = manifest.peerDependencies?.['@stramien/core'];
        if (manifest.dependencies?.['@stramien/core']) {
          throw new Error('@stramien/core is listed under dependencies');
        }
        if (!peer?.startsWith('^')) throw new Error(`Expected a caret peer range, got ${peer}`);
      });
    }

    // Internal peers come from workspace:^, so they pin the release line this package was built with
    // (^0.20.0 cannot pull in a breaking 0.21 or 1.x of another @stramien package)
    check(`${name}: @stramien/* peers are caret ranges on the same version`, () => {
      for (const [dep, range] of Object.entries(manifest.peerDependencies ?? {})) {
        if (dep.startsWith('@stramien/') && range !== `^${manifest.version}`) {
          throw new Error(`${dep} is "${range}", expected "^${manifest.version}"`);
        }
      }
    });

    check(`${name}: publint`, () => {
      run('pnpm', ['exec', 'publint', 'run', tarball, '--strict']);
    });

    // CSS files and package.json are not TypeScript entry points, so attw has nothing to check there
    const nonTypeEntries = Object.keys(manifest.exports ?? {}).filter(
      (subpath) => subpath.endsWith('.css') || subpath === './package.json',
    );
    check(`${name}: are the types wrong (esm-only)`, () => {
      const args = ['exec', 'attw', tarball, '--profile', 'esm-only', '--no-emoji', '--no-color'];
      if (nonTypeEntries.length > 0) args.push('--exclude-entrypoints', ...nonTypeEntries);
      if (attwIgnoredRules[pkg]) args.push('--ignore-rules', ...attwIgnoredRules[pkg]);
      run('pnpm', args);
    });

    cpSync(packageDir, join(consumer, 'node_modules', '@stramien', pkg), { recursive: true });
  }

  check('docs ship in every package and their links resolve in node_modules', () => {
    const errors = checkPackageDocs(join(consumer, 'node_modules', '@stramien'));
    if (errors.length > 0) throw new Error(errors.join('\n'));
  });

  const requireFromConsumer = createRequire(join(consumer, 'index.cjs'));
  for (const pkg of packages) {
    const manifest = JSON.parse(
      readFileSync(join(consumer, 'node_modules', '@stramien', pkg, 'package.json'), 'utf8'),
    );
    for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
      if (typeof target !== 'object' || subpath === './package.json') continue;
      const specifier =
        subpath === '.' ? `@stramien/${pkg}` : `@stramien/${pkg}/${subpath.slice(2)}`;
      check(`${specifier}: require.resolve()`, () => {
        requireFromConsumer.resolve(specifier);
      });
    }
  }

  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major > 22 || (major === 22 && minor >= 12)) {
    for (const specifier of loadableEntries) {
      check(`${specifier}: require() loads the ESM build`, () => {
        const loaded = requireFromConsumer(specifier);
        if (Object.keys(loaded).length === 0) throw new Error('require() returned no exports');
      });
    }
  } else {
    console.log(`skip require() of ESM entries: Node ${process.versions.node} lacks require(esm)`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n${failures.length} package check(s) failed.`);
  process.exit(1);
}
console.log('\nAll package checks passed.');
