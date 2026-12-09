// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { floorSpec, isBounded, lowerBound, satisfiesFloor } from '../version-matrix.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function peers(pkg: string): Record<string, string> {
  const manifest = JSON.parse(
    readFileSync(resolve(repoRoot, 'packages', pkg, 'package.json'), 'utf8'),
  );
  return manifest.peerDependencies ?? {};
}

describe('lowerBound', () => {
  it.each([
    ['>=18.0.0', '18.0.0'],
    ['^18 || ^19', '18.0.0'],
    ['^18.0.0 || ^19.0.0', '18.0.0'],
    ['>=18 <22', '18.0.0'],
    ['>=18.0.0 <22.0.0', '18.0.0'],
    ['^19.2.0 || ^18.1.0', '18.1.0'],
    ['^3.3.0', '3.3.0'],
    ['~3.4', '3.4.0'],
    ['18.x || 19.x', '18.0.0'],
    ['20.1.2', '20.1.2'],
  ])('%s starts at %s', (range, expected) => {
    expect(lowerBound(range)).toBe(expected);
  });

  it('rejects a range without a lower bound', () => {
    expect(() => lowerBound('<19')).toThrow(/lower bound/);
    expect(() => lowerBound('*')).toThrow(/lower bound/);
  });
});

describe('floorSpec', () => {
  it('tests the newest release of the lowest major when the range starts at a major', () => {
    expect(floorSpec('^18.0.0 || ^19.0.0')).toBe('^18.0.0');
    expect(floorSpec('>=18.0.0 <22.0.0')).toBe('^18.0.0');
  });

  it('tests the newest patch of the lowest minor when the range starts at a minor', () => {
    expect(floorSpec('^3.3.0')).toBe('~3.3.0');
    expect(floorSpec('^18.1.0 || ^19')).toBe('~18.1.0');
  });
});

describe('satisfiesFloor', () => {
  it('accepts versions on the floor line and rejects others', () => {
    expect(satisfiesFloor('18.3.1', '^18.0.0')).toBe(true);
    expect(satisfiesFloor('19.1.0', '^18.0.0')).toBe(false);
    expect(satisfiesFloor('3.3.13', '~3.3.0')).toBe(true);
    expect(satisfiesFloor('3.5.13', '~3.3.0')).toBe(false);
  });
});

describe('isBounded', () => {
  it.each([
    ['^18.0.0 || ^19.0.0', true],
    ['^3.3.0', true],
    ['>=18.0.0 <22.0.0', true],
    ['~3.4', true],
    ['>=18.0.0', false],
    ['^18 || >=19', false],
    ['*', false],
  ])('%s -> %s', (range, expected) => {
    expect(isBounded(range)).toBe(expected);
  });
});

describe('framework peer ranges', () => {
  // A peer range is a support claim, and CI only tests the majors it names (see version-matrix.mjs)
  it('bounds the React and Vue peers of the adapters and charts to tested majors', () => {
    const ranges = {
      'react react': peers('react').react,
      'react react-dom': peers('react')['react-dom'],
      'charts react': peers('charts').react,
      'vue vue': peers('vue').vue,
      'charts vue': peers('charts').vue,
    };
    for (const [label, range] of Object.entries(ranges)) {
      expect(isBounded(range), `${label}: ${range}`).toBe(true);
    }
  });

  it('uses one React range and one Vue range everywhere', () => {
    expect(peers('react')['react-dom']).toBe(peers('react').react);
    expect(peers('charts').react).toBe(peers('react').react);
    expect(peers('charts').vue).toBe(peers('vue').vue);
  });

  it('keeps React 18 and Vue 3.3 as the floors CI tests', () => {
    expect(floorSpec(peers('react').react)).toBe('^18.0.0');
    expect(floorSpec(peers('vue').vue)).toBe('~3.3.0');
  });
});

describe('CI workflow', () => {
  const ci = readFileSync(resolve(repoRoot, '.github/workflows/ci.yml'), 'utf8');

  it('builds and tests on the lowest supported Node major next to the current one', () => {
    const engines = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).engines
      .node;
    const nodeFloor = lowerBound(engines).split('.')[0];
    expect(ci).toMatch(new RegExp(`node: \\[${nodeFloor}, 24\\]`));
  });

  it('runs the React/Vue floor tests and the Angular floor build', () => {
    expect(ci).toContain('node scripts/version-matrix.mjs apply-floor');
    expect(ci).toContain('node scripts/version-matrix.mjs check-floor');
    expect(ci).toContain('node scripts/version-matrix.mjs angular-floor');
  });
});
