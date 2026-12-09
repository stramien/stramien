// Types for size-probe.mjs, so packages/core/tests/bundle-probe.test.ts typechecks under
// `pnpm typecheck:tests` (tsconfig.test.json does not allow JS).

/** Absolute path of the repository root. */
export declare const repoRoot: string;

/** Absolute path of packages/core/src. */
export declare const coreSrcDir: string;

/** Marker string -> the one .ts file under packages/core/src (forward slashes) that contains it. */
export declare const MARKERS: Readonly<Record<string, string>>;

/** Markers of opt-in modules -> the modular entry's export of the module that brings each in. */
export declare const OPT_IN_MARKERS: Readonly<Record<string, string>>;

/** Draft markers that code staying in the core also contains, with the reason. */
export declare const REJECTED_MARKERS: Readonly<Record<string, string>>;

export interface SizeProbe {
  /** Label, as in .size-limit.json. */
  name: string;
  /** Source entry, relative to the repo root. */
  entry: string;
  /** Export list the probe module re-exports from the entry, such as `{ createGrid }`. */
  imports: string;
}

/** The bundles the probe measures by default. */
export declare const PROBES: readonly SizeProbe[];

export interface ProbeResult {
  esbuildVersion: string;
  minBytes: number;
  gzipBytes: number;
  brotliBytes: number;
  /** Requested marker -> whether the minified bundle contains it. */
  markers: Record<string, boolean>;
}

/** The esbuild tsup uses, resolved through tsup's own dependencies. */
export declare function loadEsbuild(): { version: string };

/** The .ts files under `srcDir` (relative, forward slashes, sorted) that contain `marker`. */
export declare function findMarkerFiles(marker: string, srcDir?: string): string[];

/** Bundles `imports` from `entry` with esbuild (bundle, minify, esm) and measures the result. */
export declare function probeBundle(options: {
  entry: string;
  imports: string;
  markers?: readonly string[];
}): Promise<ProbeResult>;
