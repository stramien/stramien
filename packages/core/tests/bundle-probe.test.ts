// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  findMarkerFiles,
  MARKERS,
  OPT_IN_MARKERS,
  PROBES,
  type ProbeResult,
  probeBundle,
  REJECTED_MARKERS,
  repoRoot,
} from '../../../scripts/size-probe.mjs';

/**
 * C77: scripts/size-probe.mjs bundles source entries with the repo's esbuild and reports whether
 * each feature's marker string survives tree-shaking. A marker only proves something when it can
 * be absent, so these tests check the preconditions: each marker occurs in exactly one source file
 * (the feature's own), the full createGrid bundle contains it, and the probe does report a marker
 * as absent from a real bundle that leaves the feature out. The probe bundles source, so it needs
 * no dist build and never skips. Sizes are reported, not limited here; .size-limit.json does that.
 */

const markers = Object.entries(MARKERS);
const fullProbe = PROBES.find((probe) => probe.name === '@stramien/core: createGrid')!;

let full: ProbeResult;
let locales: ProbeResult;

beforeAll(async () => {
  [full, locales] = await Promise.all([
    probeBundle(fullProbe),
    // A real bundle without any feature code: the locale tables only
    probeBundle({ entry: 'packages/core/src/locales.ts', imports: '* as locales' }),
  ]);
}, 60_000);

describe('size probe markers', () => {
  it.each(markers)('%s occurs in exactly one source file, %s', (marker, file) => {
    expect(findMarkerFiles(marker)).toEqual([file]);
  });

  it.each(markers)('%s is present in the full createGrid bundle', (marker) => {
    expect(full.markers[marker]).toBe(true);
  });

  it.each(markers)('%s is reported absent from a bundle without the feature', (marker) => {
    expect(locales.markers[marker]).toBe(false);
  });

  it.each(Object.keys(REJECTED_MARKERS))(
    'draft marker %s occurs in more than one source file, so it cannot be absent',
    (marker) => {
      expect(findMarkerFiles(marker).length).toBeGreaterThan(1);
    },
  );
});

describe('opt-in modules leave their feature out of the modular bundle', () => {
  const modularProbe = PROBES.find(
    (probe) => probe.name === '@stramien/core/modular: createGridCore (no modules)',
  )!;
  const optIn = Object.entries(OPT_IN_MARKERS);
  let minimal: ProbeResult;

  beforeAll(async () => {
    minimal = await probeBundle(modularProbe);
  }, 60_000);

  it.each(optIn)('%s is absent from createGridCore with no modules', (marker) => {
    expect(minimal.markers[marker]).toBe(false);
  });

  it.each(optIn)(
    '%s is present once %s is imported',
    async (marker, moduleExport) => {
      const withModule = await probeBundle({
        entry: modularProbe.entry,
        imports: `{ createGridCore, ${moduleExport} }`,
        markers: [marker],
      });
      expect(withModule.markers[marker]).toBe(true);
    },
    60_000,
  );

  it.each(optIn)('%s stays in the full createGrid bundle', (marker) => {
    expect(full.markers[marker]).toBe(true);
  });

  it('the minimal bundle is smaller than the full one', () => {
    expect(minimal.minBytes).toBeLessThan(full.minBytes);
  });

  // T10: so every marker is checked absent from the minimal bundle and present in the full one
  it('every marker is the marker of an opt-in module', () => {
    for (const marker of Object.keys(MARKERS)) {
      expect(Object.hasOwn(OPT_IN_MARKERS, marker), marker).toBe(true);
    }
  });
});

describe('the typical modules bundle', () => {
  const typicalProbe = PROBES.find(
    (probe) => probe.name === '@stramien/core/modular: createGridCore + typical modules',
  )!;
  /** The names the probe imports, such as createGridCore and cellSelectionModule. */
  const imported = new Set(
    typicalProbe.imports
      .replace(/[{}]/g, '')
      .split(',')
      .map((name) => name.trim()),
  );
  let typical: ProbeResult;
  let minimal: ProbeResult;

  beforeAll(async () => {
    [typical, minimal] = await Promise.all([
      probeBundle(typicalProbe),
      probeBundle(PROBES.find((probe) => probe.name.endsWith('createGridCore (no modules)'))!),
    ]);
  }, 60_000);

  it.each(Object.entries(OPT_IN_MARKERS))(
    '%s is in it exactly when %s is one of its modules',
    (marker, moduleExport) => {
      expect(typical.markers[marker]).toBe(imported.has(moduleExport));
    },
  );

  it('is larger than the minimal bundle and smaller than the full one', () => {
    expect(typical.minBytes).toBeGreaterThan(minimal.minBytes);
    expect(typical.minBytes).toBeLessThan(full.minBytes);
  });
});

describe('.size-limit.json', () => {
  interface SizeLimitEntry {
    name: string;
    path: string;
    import: string;
    limit: string;
  }
  const entries: SizeLimitEntry[] = JSON.parse(
    readFileSync(join(repoRoot, '.size-limit.json'), 'utf8'),
  );

  it.each(PROBES.map((probe) => [probe.name, probe] as const))(
    'has an entry for the probe %s, with the same import of the built file',
    (name, probe) => {
      const entry = entries.find((candidate) => candidate.name === name);
      expect(entry).toBeDefined();
      expect(entry!.import).toBe(probe.imports);
      expect(entry!.path).toBe(probe.entry.replace('/src/', '/dist/').replace(/\.ts$/, '.js'));
      expect(entry!.limit).toMatch(/^\d+(\.\d+)? kB$/);
    },
  );
});

describe('size probe numbers', () => {
  it('measures the createGrid bundle with the esbuild tsup uses', () => {
    expect(full.esbuildVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(full.minBytes).toBeGreaterThan(0);
    expect(full.gzipBytes).toBeGreaterThan(0);
    expect(full.gzipBytes).toBeLessThan(full.minBytes);
    expect(full.brotliBytes).toBeLessThan(full.minBytes);
  });

  it('measures a smaller bundle for a smaller entry', () => {
    expect(locales.minBytes).toBeLessThan(full.minBytes);
  });
});
