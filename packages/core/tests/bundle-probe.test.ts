// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import {
  findMarkerFiles,
  MARKERS,
  OPT_IN_MARKERS,
  PROBES,
  type ProbeResult,
  probeBundle,
  REJECTED_MARKERS,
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
