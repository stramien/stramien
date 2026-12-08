// Types for check-demo-copies.mjs, so packages/core/tests/demo-copies.test.ts typechecks under
// `pnpm typecheck:tests` (tsconfig.test.json does not allow JS).

/** Source folders of the demo apps; the first one holds the reference copy. */
export declare const DEMO_SOURCE_DIRS: readonly [string, ...string[]];

/** Files that must be byte-identical in every demo source folder. */
export declare const SHARED_DEMO_FILES: readonly string[];

/** One human-readable message per mismatch; empty when all copies match. */
export declare function findDemoCopyMismatches(root: string): string[];
