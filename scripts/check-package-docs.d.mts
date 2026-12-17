// Types for check-package-docs.mjs, so its test typechecks under `pnpm typecheck:tests`
// (tsconfig.test.json does not allow JS).

/** The files each package must ship, relative to its root. */
export declare const REQUIRED_DOCS: Record<string, readonly string[]>;
/** The anchor a heading gets on GitHub and npm. */
export declare function headingSlug(heading: string): string;
/** Every anchor in a markdown file. */
export declare function anchorsOf(markdown: string): Set<string>;
/** Every link target in a markdown (or llms.txt) file. */
export declare function linksOf(markdown: string): string[];
/** One message per problem in the docs of the packages in `scopeDir`; empty when they are fine. */
export declare function checkPackageDocs(
  scopeDir: string,
  options?: { requireFiles?: boolean },
): string[];
