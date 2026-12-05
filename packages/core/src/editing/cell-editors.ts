import type {
  CellEditorOption,
  CellEditorParams,
  CellEditorSelectorParams,
  CellEditorSpec,
  CellEditorType,
  ComponentMountAdapter,
  GridApi,
  ResolvedColDef,
  RowNode,
} from '../api/types.js';
import { getRawCellValue, resolveColumnFilterType } from '../pipeline/filter-engine.js';

const BUILT_IN_EDITORS: ReadonlySet<string> = new Set<CellEditorType>([
  'text',
  'largeText',
  'number',
  'select',
  'date',
  'checkbox',
]);

export type ResolvedCellEditor =
  | { kind: 'builtin'; type: CellEditorType; params: CellEditorParams }
  | {
      kind: 'custom';
      /** Name the editor was chosen by, if any. */
      name: string | undefined;
      /** The component or vanilla factory; `undefined` for adapter-only names (templates). */
      component: unknown;
      /** Whether the framework adapter mounts it (otherwise it is a vanilla factory). */
      viaAdapter: boolean;
      params: CellEditorParams;
    };

export interface ResolveCellEditorContext {
  // biome-ignore lint/suspicious/noExplicitAny: shared by grids of any row type
  api: GridApi<any>;
  registry?: Record<string, unknown>;
  mountAdapter?: ComponentMountAdapter;
}

/** Editor used when a column does not name one, based on its `dataType` and filter. */
export function defaultEditorType<TData>(col: ResolvedColDef<TData, unknown>): CellEditorType {
  if (col.dataType === 'number') return 'number';
  if (col.dataType === 'date') return 'date';
  if (col.dataType === 'boolean') return 'checkbox';
  return resolveColumnFilterType(col) === 'set' ? 'select' : 'text';
}

const warned = new Set<string>();
function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[stramien] ${message}`);
}

/**
 * Resolves the editor and editor params of one cell: runs the function forms of
 * `cellEditor` and `cellEditorParams` for the row and looks up named custom editors.
 */
export function resolveCellEditor<TData>(
  node: RowNode<TData>,
  col: ResolvedColDef<TData, unknown>,
  ctx: ResolveCellEditorContext,
): ResolvedCellEditor {
  let selectorParams: CellEditorSelectorParams<TData, unknown> | undefined;
  const getSelectorParams = () => {
    selectorParams ??= {
      value: getRawCellValue(node, col, ctx.api),
      data: node.data,
      node,
      colDef: col,
      api: ctx.api,
    };
    return selectorParams;
  };

  const rawSpec = col.cellEditor;
  const spec: CellEditorSpec | null | undefined =
    typeof rawSpec === 'function' ? rawSpec(getSelectorParams()) : rawSpec;

  const rawParams = col.cellEditorParams;
  const params: CellEditorParams =
    (typeof rawParams === 'function' ? rawParams(getSelectorParams()) : rawParams) ?? {};

  if (spec == null) return { kind: 'builtin', type: defaultEditorType(col), params };

  if (typeof spec === 'string') {
    if (BUILT_IN_EDITORS.has(spec)) {
      return { kind: 'builtin', type: spec as CellEditorType, params };
    }
    const component = ctx.registry?.[spec];
    if (ctx.mountAdapter?.canMountEditor?.(component, spec)) {
      return { kind: 'custom', name: spec, component, viaAdapter: true, params };
    }
    if (typeof component === 'function') {
      return { kind: 'custom', name: spec, component, viaAdapter: false, params };
    }
    warnOnce(
      `name:${spec}`,
      `Unknown cell editor "${spec}" (column "${col.colId}"). Register it in the cellEditors option; using the default editor.`,
    );
    return { kind: 'builtin', type: defaultEditorType(col), params };
  }

  if (typeof spec === 'object' && 'component' in spec) {
    const component = spec.component;
    if (ctx.mountAdapter?.canMountEditor?.(component, undefined)) {
      return { kind: 'custom', name: undefined, component, viaAdapter: true, params };
    }
    if (typeof component === 'function') {
      return { kind: 'custom', name: undefined, component, viaAdapter: false, params };
    }
  }

  warnOnce(
    `col:${col.colId}`,
    `Unsupported cellEditor on column "${col.colId}"; using the default editor.`,
  );
  return { kind: 'builtin', type: defaultEditorType(col), params };
}

export interface NormalizedEditorOption {
  value: unknown;
  label: string;
}

/** `select` options as value/label pairs. */
export function normalizeEditorOptions(
  values: CellEditorParams['values'],
): NormalizedEditorOption[] {
  if (!values) return [];
  return values.map((v) =>
    typeof v === 'object' && v !== null
      ? {
          value: (v as CellEditorOption).value,
          label: (v as CellEditorOption).label ?? String((v as CellEditorOption).value ?? ''),
        }
      : { value: v, label: String(v) },
  );
}

/** Whether a value counts as checked for a checkbox cell. */
export function isCheckedValue(value: unknown): boolean {
  return value === true || value === 'true';
}
