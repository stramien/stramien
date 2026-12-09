// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkVersions, readManifests, syncVersions } from '../release-versions.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const publicPackages = ['core', 'charts', 'react', 'vue', 'angular'];
const demos = ['demo-angular', 'demo-react', 'demo-vanilla', 'demo-vue'];

function readJson(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

const scratchDirs: string[] = [];

/** A minimal workspace: a private root, five public packages and four private demos. */
function makeWorkspace({ packageVersion = '0.21.0', otherVersion = '0.20.0' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'stramien-release-'));
  scratchDirs.push(root);
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - "packages/*"\n  - "apps/*"\n');
  writeJson(join(root, 'package.json'), {
    name: 'stramien-monorepo',
    private: true,
    version: otherVersion,
  });
  for (const pkg of publicPackages) {
    writeJson(join(root, 'packages', pkg, 'package.json'), {
      name: `@stramien/${pkg}`,
      version: packageVersion,
      ...(pkg === 'core' ? {} : { peerDependencies: { '@stramien/core': 'workspace:^' } }),
    });
  }
  for (const demo of demos) {
    writeJson(join(root, 'apps', demo, 'package.json'), {
      name: demo,
      private: true,
      version: otherVersion,
      dependencies: { '@stramien/core': 'workspace:*' },
    });
  }
  return root;
}

afterEach(() => {
  for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('release configuration', () => {
  it('releases every public package in one fixed (lockstep) changesets group', () => {
    const config = readJson(join(repoRoot, '.changeset/config.json'));
    const names = readManifests(repoRoot)
      .filter((m: { manifest: { private?: boolean } }) => !m.manifest.private)
      .map((m: { manifest: { name: string } }) => m.manifest.name);
    expect(names.sort()).toEqual(publicPackages.map((p) => `@stramien/${p}`).sort());
    expect(config.fixed).toEqual([['@stramien/*']]);
    expect(config.access).toBe('public');
  });

  it('lets pnpm write every internal @stramien range, so none is hand-edited', () => {
    const angular = readJson(join(repoRoot, 'packages/angular/package.json'));
    expect(angular.peerDependencies['@stramien/charts']).toBe('workspace:^');
    expect(angular.peerDependencies['@stramien/core']).toBe('workspace:^');
  });

  it('passes the check for the current tag on the real repository', () => {
    const { version } = readJson(join(repoRoot, 'package.json'));
    expect(checkVersions(repoRoot, `v${version}`)).toEqual([]);
  });

  it('has the publish workflow run the shared version check', () => {
    const workflow = readFileSync(join(repoRoot, '.github/workflows/publish.yml'), 'utf8');
    expect(workflow).toContain('node scripts/release-versions.mjs check "$TAG_NAME"');
  });
});

describe('syncVersions', () => {
  it('copies the version changesets gave the packages to the root and the demos', () => {
    const root = makeWorkspace();
    expect(syncVersions(root)).toBe('0.21.0');
    expect(readJson(join(root, 'package.json')).version).toBe('0.21.0');
    for (const demo of demos) {
      expect(readJson(join(root, 'apps', demo, 'package.json')).version).toBe('0.21.0');
    }
    expect(checkVersions(root, 'v0.21.0')).toEqual([]);
  });

  it('keeps the rest of each manifest and its formatting', () => {
    const root = makeWorkspace();
    syncVersions(root);
    const text = readFileSync(join(root, 'apps/demo-vue/package.json'), 'utf8');
    expect(text).toBe(
      `${JSON.stringify(
        {
          name: 'demo-vue',
          private: true,
          version: '0.21.0',
          dependencies: { '@stramien/core': 'workspace:*' },
        },
        null,
        2,
      )}\n`,
    );
  });

  it('refuses to sync when the public packages disagree', () => {
    const root = makeWorkspace();
    writeJson(join(root, 'packages/vue/package.json'), {
      name: '@stramien/vue',
      version: '0.20.1',
    });
    expect(() => syncVersions(root)).toThrow(/@stramien\/vue/);
    expect(readJson(join(root, 'package.json')).version).toBe('0.20.0');
  });
});

describe('checkVersions', () => {
  it('passes when the tag matches every manifest', () => {
    const root = makeWorkspace({ otherVersion: '0.21.0' });
    expect(checkVersions(root, 'v0.21.0')).toEqual([]);
  });

  it('fails for a tag that does not match', () => {
    const root = makeWorkspace({ otherVersion: '0.21.0' });
    const errors = checkVersions(root, 'v0.22.0');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join('\n')).toContain('packages/core/package.json');
  });

  it('fails for a tag without the v prefix', () => {
    const root = makeWorkspace({ otherVersion: '0.21.0' });
    expect(checkVersions(root, '0.21.0')).not.toEqual([]);
  });

  it('names the one manifest that was left behind (the root, after a bare changeset version)', () => {
    const root = makeWorkspace();
    for (const demo of demos) {
      const path = join(root, 'apps', demo, 'package.json');
      writeJson(path, { ...readJson(path), version: '0.21.0' });
    }
    expect(checkVersions(root, 'v0.21.0')).toEqual([
      'Tag v0.21.0 does not match package.json version 0.20.0',
    ]);
  });

  it('fails for a hand-written internal range', () => {
    const root = makeWorkspace({ otherVersion: '0.21.0' });
    const path = join(root, 'packages/angular/package.json');
    writeJson(path, {
      ...readJson(path),
      peerDependencies: { '@stramien/core': 'workspace:^', '@stramien/charts': '>=0.21.0' },
    });
    expect(checkVersions(root, 'v0.21.0')).toEqual([
      'packages/angular/package.json: peerDependencies["@stramien/charts"] is ">=0.21.0"; use "workspace:^" so pnpm writes the range on publish',
    ]);
  });
});
