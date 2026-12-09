import type { GridApi } from '../api/types.js';
import type { OptionKey } from './grid-module.js';
import { optionValidationEnabled } from './validate-options.js';

/**
 * What a grid does when a feature's module is absent (finding C77).
 *
 * `createGrid` runs every module, so nothing here applies to it. A grid made by
 * `createGridCore` from `@stramien/core/modular` runs only the modules it is given. Its
 * `GridApi` and `GridOptions` types stay whole, so app code can call a method or set an
 * option whose module the grid was created without. These tables say which module a method
 * or an option belongs to, so the grid can answer such a call with a stub and warn about such
 * an option, instead of failing with "api.x is not a function" or ignoring the option in
 * silence.
 *
 * The tables live in the core, not in the modules, because an absent module is not in the
 * bundle to say what it owns. Each step that moves a feature into a module adds its methods
 * and options here; modular.test.ts checks that the tables and the modules' own `optionKeys`
 * agree.
 */

/** The name of a `GridApi` method. */
export type ApiMethodName = keyof GridApi<unknown>;

/**
 * The api methods a module owns: method name -> id of the module. Only methods that a module
 * contributes belong here; methods the core builds itself never do. When the module is absent,
 * createApi fills the method with a stub (see fillMissingFeatures).
 */
export const MODULE_METHODS = {
  getDataAsExcel: 'excelExport',
  exportDataAsExcel: 'excelExport',
} as const satisfies Partial<Record<ApiMethodName, string>>;

/** The api methods listed in {@link MODULE_METHODS}. */
export type ModuleMethodName = keyof typeof MODULE_METHODS;

/**
 * A neutral value for a method that returns `R`: a value of `R`, or null (a Blob nobody built),
 * or for a promise a promise of null.
 */
type Neutral<R> = R | null | (R extends Promise<unknown> ? Promise<null> : never);

/**
 * What the stub of each method in `M` that returns something gives: the neutral value (null,
 * false, undefined, [] or Promise.resolve(null)). Typed so that a module-owned method with a
 * result does not compile without its neutral value; a method that returns nothing needs none.
 * A method returning `Promise<void>` returns something: its stub's promise resolves to null.
 */
export type NeutralResults<M extends ApiMethodName> = {
  [K in M as ReturnType<GridApi<unknown>[K]> extends void ? never : K]: () => Neutral<
    ReturnType<GridApi<unknown>[K]>
  >;
};

/** The neutral value of each module-owned method that returns something. */
export const NEUTRAL_RESULTS: NeutralResults<ModuleMethodName> = {
  getDataAsExcel: () => null,
  exportDataAsExcel: () => Promise.resolve(null),
};

/**
 * The options a module owns: option key -> id of the module. The same keys as each module's
 * `optionKeys`. When the module is absent, setting one of them warns (see missingOptionModule).
 */
export const MODULE_OPTIONS: Partial<Record<OptionKey, string>> = {
  excelExport: 'excelExport',
};

/**
 * Fills `api` with a stub for every method in `methods` whose module is absent (`hasModule` is
 * false for its id) and that `api` does not have yet. A stub does nothing but return the
 * method's neutral value from `results` (undefined when it has none). In development, its first
 * call on this grid logs one warning that names the module. Call it before guardApi wraps the
 * api, so the stubs are guarded like every other method.
 *
 * `methods` and `results` default to the grid's own tables; tests pass their own.
 */
export function fillMissingFeatures(
  api: object,
  hasModule: (id: string) => boolean,
  methods: Partial<Record<string, string>> = MODULE_METHODS,
  results: Partial<Record<string, () => unknown>> = NEUTRAL_RESULTS,
): void {
  const target = api as Record<string, unknown>;
  /** The stubs that have warned on this grid: one warning per method and grid. */
  const warned = new Set<string>();
  for (const [name, id] of Object.entries(methods)) {
    if (id === undefined || hasModule(id) || name in target) continue;
    const result = results[name];
    target[name] = () => {
      if (!warned.has(name) && optionValidationEnabled()) {
        warned.add(name);
        console.warn(
          `[stramien] api.${name}() needs the "${id}" module, which this grid was created without: pass it to createGridCore in the modules list. The call does nothing.`,
        );
      }
      return result?.();
    };
  }
}

/**
 * The id of the absent module that owns option `key`, or undefined when the option belongs to
 * no module or its module is present. validate-options warns about an option of an absent
 * module that is set.
 *
 * `options` defaults to the grid's own table; tests pass their own.
 */
export function missingOptionModule(
  key: string,
  hasModule: (id: string) => boolean,
  options: Partial<Record<string, string>> = MODULE_OPTIONS,
): string | undefined {
  const id = Object.hasOwn(options, key) ? options[key] : undefined;
  return id !== undefined && !hasModule(id) ? id : undefined;
}
