// Types for bundle-css.mjs, so the tests that read a stylesheet through it typecheck under
// `pnpm typecheck:tests` (tsconfig.test.json does not allow JS).

/** The text of `entry` with every relative `@import` line replaced by the imported file's text. */
export declare function bundleCss(entry: string, chain?: readonly string[]): string;
