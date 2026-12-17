# @stramien/angular

Angular adapter (v18 to v22: standalone components, signals, works without zone.js) for [Stramien](https://github.com/stramien/stramien).

## Install

```bash
pnpm add @stramien/angular @stramien/core
```

## Usage

Add the grid styles once, globally, in your application's `styles.css` (component `.ts`
files cannot import CSS with the Angular CLI builder):

```css
@import "@stramien/core/styles.css";
```

```ts
import { Component, signal } from '@angular/core';
import type { ColDef } from '@stramien/core';
import { StCellDirective, StDetailDirective, StramienGridComponent } from '@stramien/angular';

interface Person {
  id: number;
  name: string;
  status: string;
  notes: string;
}

@Component({
  selector: 'app-example',
  standalone: true,
  imports: [StramienGridComponent, StCellDirective, StDetailDirective],
  template: `
    <stramien-grid
      [rowData]="rows()"
      [columnDefs]="columns"
      [getRowId]="rowId"
      [masterDetail]="true"
      [globalSearch]="true"
    >
      <ng-template stCell="status" let-status>
        <span>{{ status }}</span>
      </ng-template>
      <ng-template [stDetail]="rows()" let-row>
        <div>{{ row.notes }}</div>
      </ng-template>
    </stramien-grid>
  `,
})
export class ExampleComponent {
  readonly rows = signal<Person[]>([]);
  readonly columns: ColDef<Person>[] = [{ field: 'name' }, { field: 'status' }];
  readonly rowId = ({ data }: { data: Person }) => String(data.id);
}
```

### Height

`<stramien-grid>` fills its parent's height by default. Give it a height of your own (for example `.grid { height: 60vh }` on `<stramien-grid class="grid">`) and that height wins, or use `heightMode="content"` to make it as tall as its rows.

### How inputs are applied

- Only inputs that are bound and whose value changed are sent to the grid. Unbound inputs
  (`theme`, `density`, `loading`, …) use the grid's defaults and never overwrite values set
  through the API (`api.setTheme(...)`, rows added with `api.applyTransaction(...)`).
- `getApi()` already returns the API inside a `(gridReady)` handler.
- Adding or removing `stCell` / `stDetail` templates re-renders the cells that use them.
- Typed cell templates: `<ng-template stCell="device" [stCellRows]="devices()" let-row="data">` types `row` as the row type, so strict templates check `row.name` without `$any()`. The context also has `subtitle` (the column's `cellSubtitle`), e.g. `let-sub="subtitle"`.
- Custom cell editors: `<ng-template stEditor="tags" let-p>` registers an editor named `tags` for `cellEditor: 'tags'` (also from the per-row function form). The context has `value`, `setValue(value)` and `stopEditing(cancel?)`. Import `StEditorDirective`. Components work too, through `[cellEditors]="{ tags: TagsEditorComponent }"`. See the [guide](../core/docs/guides.md#custom-cell-editors).

### Component cell renderers

A component used as `cellRenderer` receives the cell parameters as `params`, declared
either as an input (`params = input<CellRendererParams<Row>>()`) or as a plain field.

Every option, api method and event is in the [API reference](../core/docs/api.md) of `@stramien/core`.

## Smaller bundles

`StramienGridComponent` from `@stramien/angular` includes every grid feature. `StramienGridComponent` from `@stramien/angular/modular` is the same component with a `modules` input: it includes only the feature modules you pass, and your bundler leaves the rest out. Import the directives (`StCellDirective`, ...) from the same entry.

```ts
import { Component } from '@angular/core';
import {
  cellEditingModule,
  paginationModule,
  StCellDirective,
  StramienGridComponent,
} from '@stramien/angular/modular';

@Component({
  selector: 'app-orders',
  imports: [StramienGridComponent, StCellDirective],
  template: `<stramien-grid [rowData]="rows" [columnDefs]="columns" [pagination]="true" [modules]="modules" />`,
})
export class OrdersComponent {
  readonly modules = [cellEditingModule, paginationModule];
  // ...
}
```

The modular entry also exports everything `@stramien/core/modular` exports: the 18 modules, `createGridCore`, and the types and helpers. See [Smaller bundles](../core/README.md#smaller-bundles) in the core README for what each module adds and what works without any.

`modules` is read once, when the grid is created. To switch modules, create the component again (for example inside `@if`).

## Documentation

The grid's documentation ships in @stramien/core and matches the installed version: [feature guides](../core/docs/guides.md), [API reference](../core/docs/api.md), [theming](../core/docs/theming.md), and [llms.txt](../core/llms.txt), a map for coding agents. This package has its own [llms.txt](./llms.txt) and [CHANGELOG.md](./CHANGELOG.md).

## License

MIT © 2026 Erik-Jan van Baaren
