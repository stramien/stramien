/**
 * Type-level tests for the public API. Nothing here runs: the file passes when it
 * typechecks, so an `@ts-expect-error` line that stops erroring fails too. Check with
 * `pnpm exec tsc --noEmit -p packages/core/tests/types/tsconfig.json`.
 */
import {
  type CellRenderer,
  type ColDef,
  type ColumnDefItem,
  colDef,
  createGrid,
  currencyColumn,
  type DetailCellRenderer,
  type GridApi,
  type GridOptions,
  type GridState,
  inferColumnDefs,
  type PartialGridState,
  percentColumn,
  type ServerSideDatasource,
} from '../../src/index.js';
import {
  createGridCore,
  type GridApi as ModularGridApi,
  type GridOptions as ModularGridOptions,
} from '../../src/modular.js';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

interface Sale {
  id: number;
  region: string;
  revenue: number;
  share: number;
  address: { city: string };
}

declare const el: HTMLElement;
declare const ds: ServerSideDatasource<Sale>;
declare const rows: Sale[];

// C97: the server-side row model needs no rowData.
createGrid<Sale>(el, {
  rowModelType: 'serverSide',
  serverSideDatasource: ds,
  columnDefs: [{ field: 'id' }],
});
export const serverOptions: GridOptions<Sale> = {
  rowModelType: 'serverSide',
  serverSideDatasource: ds,
};

// C128: a ColDef<Row>[] annotation (as in the React and Angular READMEs) takes the presets.
export const readmeColumns: ColDef<Sale>[] = [
  { field: 'id' },
  { field: 'revenue', ...currencyColumn<Sale>({ currency: 'EUR' }) },
  { field: 'revenue', ...currencyColumn({ currency: 'EUR' }) },
  { field: 'share', ...percentColumn<Sale>() },
];

// C134: `field` keeps the keys of TData (for autocompletion) and still takes dot-paths.
type LiteralMembers<T> = T extends string ? (string extends T ? never : T) : never;
export type FieldKeepsKeys = Expect<
  Equal<
    LiteralMembers<Exclude<ColDef<Sale>['field'], undefined>>,
    Exclude<keyof Sale, symbol | number>
  >
>;
export const dotPath: ColDef<Sale> = { field: 'address.city' };

// C134: colDef<TData>() infers the value type from the field.
const col = colDef<Sale>();
export const revenue = col('revenue', { valueFormatter: (p) => p.value.toFixed(2) });
export type RevenueValue = Expect<Equal<typeof revenue, ColDef<Sale, number>>>;
export const region = col('region', {
  valueFormatter: (p) => p.value.toUpperCase(),
  valueGetter: (p) => p.data.region,
});
export const bare = col('id');
export const withPreset = col('revenue', { ...currencyColumn<Sale>({ currency: 'EUR' }) });
// @ts-expect-error region is a string, so its formatter gets a string
col('region', { valueFormatter: (p) => p.value.toFixed(2) });
// @ts-expect-error 'naem' is not a field of Sale
col('naem');
// @ts-expect-error the field is the first argument, not part of the definition
col('id', { field: 'region' });
export const helperColumns: ColDef<Sale>[] = [revenue, region, bare, withPreset];
export const helperOptions: GridOptions<Sale> = {
  rowData: rows,
  columnDefs: [revenue, region, { headerName: 'Group', children: [bare] }],
};

// inferColumnDefs returns columns the grid takes for the same row type.
export const inferred: ColumnDefItem<Sale>[] = inferColumnDefs(rows);
export const inferredOptions: GridOptions<Sale> = {
  rowData: rows,
  columnDefs: inferColumnDefs(rows),
};

// C135: no shipped code reads a renderer name, so strings are not renderers.
// @ts-expect-error strings are not cell renderers
export const namedRenderer: CellRenderer<Sale> = 'myRenderer';
// @ts-expect-error strings are not detail renderers
export const namedDetail: DetailCellRenderer<Sale> = 'myDetail';
export const stringColumn: ColDef<Sale> = {
  field: 'id',
  // @ts-expect-error strings are not cell renderers
  cellRenderer: 'agGroupCellRenderer',
};
export const fnRenderer: ColDef<Sale> = { field: 'id', cellRenderer: (p) => String(p.value) };

// A restored state may give the page size or the page alone (initialState, applyState);
// getState() still gives both.
export const pageSizeOnly: GridOptions<Sale> = {
  rowData: rows,
  initialState: { pagination: { pageSize: 50 } },
};
declare const api: GridApi<Sale>;
api.applyState({ pagination: { currentPage: 2 } });
export const restored: PartialGridState = { pagination: { pageSize: 50 } };
export type FullPagination = Expect<
  Equal<NonNullable<GridState['pagination']>, { currentPage: number; pageSize: number }>
>;
// @ts-expect-error the page size is a number
api.applyState({ pagination: { pageSize: '50' } });

// C77: `@stramien/core/modular` gets its own bundled .d.ts, so its GridApi and GridOptions must
// stay interchangeable with the root entry's: an api from createGridCore goes where code
// typed against `@stramien/core` expects one, and back.
type Assignable<A, B> = [A] extends [B] ? true : false;
export type ModularApiToRoot = Expect<Assignable<ModularGridApi<Sale>, GridApi<Sale>>>;
export type RootApiToModular = Expect<Assignable<GridApi<Sale>, ModularGridApi<Sale>>>;
export type ModularOptionsToRoot = Expect<Assignable<ModularGridOptions<Sale>, GridOptions<Sale>>>;
export type RootOptionsToModular = Expect<Assignable<GridOptions<Sale>, ModularGridOptions<Sale>>>;
export const modularApi: GridApi<Sale> = createGridCore<Sale>(el, serverOptions);
export const modularApiNoModules: ModularGridApi<Sale> = createGridCore(el, {
  rowData: rows,
  columnDefs: [{ field: 'region' }],
});
export const modularApiEmptyModules: GridApi<Sale> = createGridCore<Sale>(el, pageSizeOnly, []);
