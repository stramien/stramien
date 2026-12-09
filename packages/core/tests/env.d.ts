// Minimal declarations for the Node built-ins the tests use, for `pnpm typecheck:tests`
// (tsconfig.test.json). @types/node is not a dependency of this repo, so this covers only what the
// tests call, with the same signatures as Node. Swap it for @types/node if that gets added.
// This is a global script: keep it free of top-level imports and exports, or the module blocks
// below turn into augmentations of modules that do not exist.

interface StramienTestProcess {
  /** Environment variables, as in Node: assignable and deletable. */
  env: Record<string, string | undefined>;
  cwd(): string;
  on(event: string | symbol, listener: (...args: unknown[]) => void): StramienTestProcess;
  off(event: string | symbol, listener: (...args: unknown[]) => void): StramienTestProcess;
}

declare const process: StramienTestProcess;

/** CommonJS-style directory of the current test file; vitest provides it in ESM tests too. */
declare const __dirname: string;

declare module 'node:fs' {
  type PathLike = string | URL;
  type Utf8 = 'utf8' | 'utf-8';
  export function readFileSync(path: PathLike, options: Utf8 | { encoding: Utf8 }): string;
  export function readFileSync(path: PathLike): Uint8Array;
  export function existsSync(path: PathLike): boolean;
  export function statSync(path: PathLike): { isDirectory(): boolean; isFile(): boolean };
  export function readdirSync(path: PathLike): string[];
  export function writeFileSync(path: PathLike, data: string | Uint8Array): void;
  export function mkdtempSync(prefix: string): string;
  export function cpSync(
    source: PathLike,
    destination: PathLike,
    options?: { recursive?: boolean; force?: boolean },
  ): void;
  export function rmSync(path: PathLike, options?: { recursive?: boolean; force?: boolean }): void;
}

declare module 'node:os' {
  export function tmpdir(): string;
}

declare module 'node:path' {
  export const sep: string;
  export function resolve(...paths: string[]): string;
  export function join(...paths: string[]): string;
  export function dirname(path: string): string;
  export function basename(path: string, suffix?: string): string;
  export function extname(path: string): string;
  export function relative(from: string, to: string): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
  export function pathToFileURL(path: string): URL;
}

/** Stylesheets the browser tests import for their side effect; vite injects them. */
declare module '*.css';
