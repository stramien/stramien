/**
 * Type tests for the generic Vue StramienGrid (finding C95). Not run by vitest: checked with
 * `pnpm exec tsc --noEmit -p packages/vue/tests/types/tsconfig.json`.
 *
 * vue-tsc checks a template by constructing the component with the bound props
 * (`new StramienGrid({ ... })`) and reading `$props`, `$slots` and `$emit` from that instance, so
 * the same construct call is used here to stand in for a template.
 */
import { createApp, defineComponent, h, ref } from 'vue';
import {
  type ColumnDefItem,
  type GridApi,
  StramienGrid,
  type StramienGridEmits,
  type StramienGridInstance,
  type StramienGridProps,
  type StramienGridSlots,
} from '../../src/index.js';

interface Row {
  id: string;
  name: string;
  salary: number;
}

interface Other {
  code: number;
}

declare const rows: Row[];
declare const otherCols: ColumnDefItem<Other>[];

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function assertType<_T extends true>(): void {}

// --- The row type is inferred from rowData -------------------------------------------------

const grid = new StramienGrid({ rowData: rows });
assertType<Equal<ReturnType<typeof grid.getApi>, GridApi<Row> | null>>();
assertType<Equal<typeof grid.$props.rowData, Row[] | undefined>>();

// --- Column definitions are typed for the row ------------------------------------------------

new StramienGrid({
  rowData: rows,
  columnDefs: [{ field: 'name', valueGetter: (p) => p.data.name.toUpperCase() }],
});
new StramienGrid({
  rowData: rows,
  columnDefs: [
    {
      field: 'name',
      // @ts-expect-error `nmae` is not a field of Row
      valueGetter: (p) => p.data.nmae,
    },
  ],
});
// @ts-expect-error column definitions for another row type
new StramienGrid({ rowData: rows, columnDefs: otherCols });

// --- Callbacks get the row type ------------------------------------------------------------

new StramienGrid({ rowData: rows, getRowId: (p) => p.data.id });
// @ts-expect-error `nmae` is not a field of Row
new StramienGrid({ rowData: rows, getRowId: (p) => p.data.nmae });
new StramienGrid({ rowData: rows, getRowClass: (p) => (p.data?.salary ? 'paid' : undefined) });

// --- Event payloads are typed (`@cell-clicked` binds `onCellClicked`) ------------------------

new StramienGrid({ rowData: rows, onCellClicked: (e) => e.data.salary.toFixed(0) });
// @ts-expect-error `nmae` is not a field of Row
new StramienGrid({ rowData: rows, onCellClicked: (e) => e.data.nmae });
new StramienGrid({
  rowData: rows,
  onGridReady: (e) => {
    assertType<Equal<typeof e.api, GridApi<Row>>>();
  },
});
assertType<Equal<Parameters<StramienGridEmits<Row>['selectionChanged']>[0]['api'], GridApi<Row>>>();
grid.$emit('rowClicked', {} as Parameters<StramienGridEmits<Row>['rowClicked']>[0]);

// --- Scoped slots are typed ----------------------------------------------------------------

type GridSlots = typeof grid.$slots;

const cellSlot: GridSlots['cell-status'] = (p) => `${p.data.name}: ${p.value}`;
// @ts-expect-error `nmae` is not a field of Row
const badCellSlot: GridSlots['cell-status'] = (p) => p.data.nmae;

const editorSlot: GridSlots['editor-salary'] = (p) => {
  p.setValue(p.data.salary + 1);
  return null;
};
// @ts-expect-error `nmae` is not a field of Row
const badEditorSlot: GridSlots['editor-salary'] = (p) => p.data.nmae;

const detailSlot: GridSlots['detail'] = (p) => p.data.name;
// @ts-expect-error `nmae` is not a field of Row
const badDetailSlot: GridSlots['detail'] = (p) => p.data.nmae;

const slotsForRow: StramienGridSlots<Row> = { 'cell-name': cellSlot, detail: detailSlot };
void [badCellSlot, editorSlot, badEditorSlot, badDetailSlot, slotsForRow];

// --- Without rowData (server-side) the default row type is used ----------------------------

const serverGrid = new StramienGrid({ rowModelType: 'serverSide' });
assertType<Equal<ReturnType<typeof serverGrid.getApi>, GridApi<Record<string, unknown>> | null>>();

// --- Props type, template refs, registration and render functions still work ---------------

const props: StramienGridProps<Row> = { rowData: rows, pagination: true };
new StramienGrid({ ...props, class: 'my-grid', key: 'a' });

const gridRef = ref<InstanceType<typeof StramienGrid<Row>>>();
// Without a row type, a ref's instance is loosely typed (as before)
// biome-ignore lint/suspicious/noExplicitAny: asserts the loose fallback type
assertType<Equal<InstanceType<typeof StramienGrid>, StramienGridInstance<any>>>();
const refApi: GridApi<Row> | null | undefined = gridRef.value?.getApi();
const instance: StramienGridInstance<Row> | undefined = gridRef.value;
void [refApi, instance];

createApp({}).component('StramienGrid', StramienGrid);
defineComponent({ components: { StramienGrid }, render: () => null });

h(StramienGrid, { rowData: rows, theme: 'dark', onGridReady: () => {} });
// Render functions keep the loose (`any`) row type they had before: h() cannot infer TData
h(StramienGrid, { rowData: rows, getRowId: (p) => p.data.id, onCellClicked: (e) => e.data.name });
h(StramienGrid, { rowData: rows }, { 'cell-name': () => h('b', 'x'), detail: () => 'detail' });
