import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Package shape checks that do not need a build (findings C93 and C124). The tarball-level
 * checks (publint, attw, require() of each entry) live in scripts/check-packages.mjs and run in CI.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

type Manifest = {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  exports?: Record<string, string | Record<string, string>>;
};

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(resolve(root, relativePath), 'utf8')) as T;
}

const manifest = (pkg: string) => readJson<Manifest>(`packages/${pkg}/package.json`);

describe('@stramien/core is a peer dependency of the packages built on it (C93)', () => {
  for (const pkg of ['charts', 'react', 'vue', 'angular']) {
    it(`${pkg} declares core as a workspace:^ peer and a workspace:* devDependency`, () => {
      const m = manifest(pkg);
      expect(m.dependencies?.['@stramien/core']).toBeUndefined();
      expect(m.peerDependencies?.['@stramien/core']).toBe('workspace:^');
      expect(m.devDependencies?.['@stramien/core']).toBe('workspace:*');
    });
  }

  it('angular no longer allow-lists core as a non-peer dependency for ng-packagr', () => {
    const ngPackage = readJson<{ allowedNonPeerDependencies?: string[] }>(
      'packages/angular/ng-package.json',
    );
    expect(ngPackage.allowedNonPeerDependencies ?? []).not.toContain('@stramien/core');
  });
});

describe('export maps resolve for require() and default-condition tooling (C124)', () => {
  for (const pkg of ['core', 'charts', 'react', 'vue']) {
    it(`${pkg}: every JS subpath lists types, import, default in that order`, () => {
      const exportsMap = manifest(pkg).exports ?? {};
      const objectEntries = Object.entries(exportsMap).filter(
        (entry): entry is [string, Record<string, string>] => typeof entry[1] === 'object',
      );
      expect(objectEntries.length).toBeGreaterThan(0);
      for (const [subpath, conditions] of objectEntries) {
        expect(Object.keys(conditions), subpath).toEqual(['types', 'import', 'default']);
        expect(conditions.default, subpath).toBe(conditions.import);
      }
    });
  }
});
