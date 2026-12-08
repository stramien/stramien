// Guards the Angular toolchain: the adapter must be built and tested on a supported Angular major,
// and its @angular/* peer range must be bounded to the majors that were actually tested.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VERSION } from '@angular/core';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const readJson = (path: string) => JSON.parse(readFileSync(resolve(here, path), 'utf8'));
const adapterPkg = readJson('../package.json');
const demoPkg = readJson('../../../apps/demo-angular/package.json');

// The oldest Angular major the adapter may be built and tested on: the current major at the last
// toolchain upgrade. Raise it with each upgrade so the toolchain never drifts back to an EOL major.
const MIN_TOOLCHAIN_MAJOR = 22;

const majorOf = (range: string): number => Number(/(\d+)/.exec(range)?.[1]);

describe('Angular toolchain', () => {
  it('builds and tests the adapter on a supported Angular major', () => {
    expect(Number(VERSION.major)).toBeGreaterThanOrEqual(MIN_TOOLCHAIN_MAJOR);
  });

  it('pins every @angular/* devDependency and ng-packagr to the installed major', () => {
    const major = Number(VERSION.major);
    const dev: Record<string, string> = adapterPkg.devDependencies;
    const angular = Object.entries(dev).filter(
      ([name]) => name.startsWith('@angular/') || name === 'ng-packagr',
    );
    expect(angular.length).toBeGreaterThan(0);
    for (const [name, range] of angular) expect([name, majorOf(range)]).toEqual([name, major]);
  });

  it('builds the demo on the same Angular major as the adapter', () => {
    const major = Number(VERSION.major);
    const deps: Record<string, string> = { ...demoPkg.dependencies, ...demoPkg.devDependencies };
    const angular = Object.entries(deps).filter(([name]) => name.startsWith('@angular/'));
    expect(angular.length).toBeGreaterThan(0);
    for (const [name, range] of angular) expect([name, majorOf(range)]).toEqual([name, major]);
  });

  it('bounds the @angular/* peer range above by the major it is built with', () => {
    const major = Number(VERSION.major);
    const peers: Record<string, string> = adapterPkg.peerDependencies;
    const angular = Object.entries(peers).filter(([name]) => name.startsWith('@angular/'));
    expect(angular.map(([name]) => name).sort()).toEqual(['@angular/common', '@angular/core']);
    for (const [name, range] of angular) {
      expect([name, range]).toEqual([
        name,
        expect.stringMatching(new RegExp(`^>=\\d+\\.0\\.0 <${major + 1}\\.0\\.0$`)),
      ]);
    }
  });
});
