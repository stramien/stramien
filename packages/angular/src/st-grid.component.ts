import {
  ApplicationRef,
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  contentChild,
  contentChildren,
  DestroyRef,
  type ElementRef,
  EnvironmentInjector,
  effect,
  inject,
  input,
  output,
  type TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
import {
  type CellClickedEvent,
  type CellContextMenuEvent,
  type CellSelectionChangedEvent,
  type CellValueChangedEvent,
  type ColDef,
  type ColumnDefItem,
  type ColumnMovedEvent,
  type ColumnPinnedEvent,
  type ColumnResizedEvent,
  type ColumnTypeDef,
  type ColumnVisibilityChangedEvent,
  type CsvExportParams,
  type CursorDatasource,
  createGrid,
  type DetailCellRenderer,
  type ExcelExportParams,
  type FilterChangedEvent,
  type FilterModel,
  type FindChangedEvent,
  type GlobalSearchConfig,
  type GridApi,
  type GridDensity,
  type GridOptions,
  type GridPlugin,
  type GridReadyEvent,
  type GridThemeMode,
  type LocaleTextChangedEvent,
  type ModelUpdatedEvent,
  type PaginationChangedEvent,
  type PartialGridState,
  type PinnedSummaryConfig,
  type PivotChangedEvent,
  type ResponsivePinningConfig,
  type RowClickedEvent,
  type RowDetailToggledEvent,
  type RowDragEndEvent,
  type RowModelType,
  type RowNode,
  type RowSelectionConfig,
  type RowsNearEndEvent,
  type SelectionChangedEvent,
  type ServerSideDatasource,
  type SortChangedEvent,
  type SortModelItem,
  type StateChangedEvent,
  type ThemeChangedEvent,
  type TreeExpansionChangedEvent,
  type TreeNodeToggledEvent,
  type VirtualizationConfig,
} from '@stramien/core';
import { AngularMountAdapter } from './angular-mount-adapter';
import { StCellDirective, type StCellTemplateContext } from './st-cell.directive';
import { StDetailDirective } from './st-detail.directive';
import { StEditorDirective, type StEditorTemplateContext } from './st-editor.directive';

@Component({
  selector: 'stramien-grid',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #gridHost class="st-grid-angular-host"></div>`,
  // Content height: the host follows the grid instead of filling its container
  host: { '[class.st-grid-content-height]': "heightMode() === 'content'" },
  // In a cascade layer, so a height the app gives <stramien-grid> (unlayered CSS) always wins,
  // although component styles are added after the app's
  styles: `
    @layer stramien.base {
      :host {
        display: block;
        width: 100%;
        height: 100%;
      }
      .st-grid-angular-host {
        width: 100%;
        height: 100%;
      }
      :host(.st-grid-content-height),
      :host(.st-grid-content-height) .st-grid-angular-host {
        height: auto;
      }
    }
  `,
})
export class StramienGridComponent<TData = Record<string, unknown>> {
  private readonly appRef = inject(ApplicationRef);
  private readonly envInjector = inject(EnvironmentInjector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly gridHost = viewChild.required<ElementRef<HTMLElement>>('gridHost');
  private readonly cellTemplates = contentChildren(StCellDirective);
  private readonly editorTemplates = contentChildren(StEditorDirective);
  private readonly detailTemplate = contentChild(StDetailDirective);

  // Inputs
  readonly rowData = input<TData[]>([]);
  /** Left out: the grid picks columns from the data. */
  readonly columnDefs = input<ColumnDefItem<TData>[] | undefined>(undefined);
  readonly defaultColDef = input<Partial<ColDef<TData, any>> | undefined>(undefined);
  readonly columnTypes = input<Record<string, ColumnTypeDef<TData>> | undefined>(undefined);
  readonly getRowId = input<((params: { data: TData; index: number }) => string) | undefined>(
    undefined,
  );
  readonly rowModelType = input<RowModelType | undefined>(undefined);
  readonly serverSideDatasource = input<
    ServerSideDatasource<TData> | CursorDatasource<TData> | null | undefined
  >(undefined);
  readonly masterDetail = input<boolean | undefined>(undefined);
  readonly rowNumbers = input<GridOptions<TData>['rowNumbers']>(undefined);
  readonly findSearchValue = input<string | undefined>(undefined);
  readonly find = input<GridOptions<TData>['find']>(undefined);
  readonly isRowMaster = input<((data: TData, node: RowNode<TData>) => boolean) | undefined>(
    undefined,
  );
  readonly detailRowHeight = input<number | undefined>(undefined);
  readonly detailCellRenderer = input<DetailCellRenderer<TData> | undefined>(undefined);
  readonly expandOnRowClick = input<boolean | undefined>(undefined);
  readonly treeData = input<boolean | undefined>(undefined);
  readonly getDataPath = input<((data: TData) => string[]) | undefined>(undefined);
  readonly treeColumnId = input<string | undefined>(undefined);
  readonly autoGroupColumn = input<GridOptions<TData>['autoGroupColumn']>(undefined);
  readonly groupDefaultExpanded = input<number | undefined>(undefined);
  readonly treeShowChildCount = input<boolean | undefined>(undefined);
  readonly treeIndentPx = input<number | undefined>(undefined);
  readonly treeToggleLabel = input<GridOptions<TData>['treeToggleLabel']>(undefined);
  readonly treeExpandAllControl = input<GridOptions<TData>['treeExpandAllControl']>(undefined);
  readonly groupHideGroupedColumns = input<boolean | undefined>(undefined);
  readonly pivotMode = input<boolean | undefined>(undefined);
  readonly pivotRowTotals = input<'before' | 'after' | undefined>(undefined);
  readonly pivotMaxColumns = input<number | undefined>(undefined);
  readonly rowGroupPanelShow = input<GridOptions<TData>['rowGroupPanelShow']>(undefined);
  readonly pivotPanelShow = input<GridOptions<TData>['pivotPanelShow']>(undefined);
  readonly pinnedTopRowData = input<TData[] | undefined>(undefined);
  readonly pinnedBottomRowData = input<TData[] | undefined>(undefined);
  readonly pinnedBottomSummary = input<boolean | PinnedSummaryConfig | undefined>(undefined);
  readonly globalSearch = input<boolean | GlobalSearchConfig | undefined>(undefined);
  readonly quickFilterText = input<string | undefined>(undefined);
  readonly columnChooser = input<boolean | undefined>(undefined);
  readonly csvExport = input<boolean | CsvExportParams | undefined>(undefined);
  readonly excelExport = input<boolean | ExcelExportParams | undefined>(undefined);
  readonly rowSelection = input<
    'single' | 'multiple' | RowSelectionConfig<TData> | false | undefined
  >(undefined);
  readonly pagination = input<boolean | undefined>(undefined);
  readonly paginationPageSize = input<number | undefined>(undefined);
  readonly paginationPageSizeSelector = input<number[] | false | undefined>(undefined);
  readonly virtualization = input<boolean | VirtualizationConfig | undefined>(undefined);
  readonly responsivePinning = input<boolean | ResponsivePinningConfig | undefined>(undefined);
  /** Custom cell editors by name (Angular components); see also `<ng-template stEditor>`. */
  readonly cellEditors = input<Record<string, unknown> | undefined>(undefined);
  readonly singleClickEdit = input<boolean | undefined>(undefined);
  readonly undoRedoCellEditing = input<boolean | undefined>(undefined);
  readonly undoRedoCellEditingLimit = input<number | undefined>(undefined);
  readonly initialState = input<PartialGridState | undefined>(undefined);
  readonly initialSortModel = input<SortModelItem[] | undefined>(undefined);
  readonly initialFilterModel = input<FilterModel | undefined>(undefined);
  readonly heightMode = input<'fill' | 'content' | undefined>(undefined);
  readonly maxHeight = input<string | undefined>(undefined);
  readonly stickyHeader = input<boolean | { top?: string } | undefined>(undefined);
  readonly rowHeight = input<number | undefined>(undefined);
  readonly fitColumns = input<boolean | undefined>(undefined);
  readonly getRowHeight = input<GridOptions<TData>['getRowHeight']>(undefined);
  readonly getRowHref = input<GridOptions<TData>['getRowHref']>(undefined);
  readonly allowedUrlSchemes = input<string[] | undefined>(undefined);
  readonly getRowClass = input<GridOptions<TData>['getRowClass']>(undefined);
  readonly isExternalFilterPresent =
    input<GridOptions<TData>['isExternalFilterPresent']>(undefined);
  readonly doesExternalFilterPass = input<GridOptions<TData>['doesExternalFilterPass']>(undefined);
  readonly rowClassRules = input<GridOptions<TData>['rowClassRules']>(undefined);
  readonly truncatedTextTooltip = input<boolean | undefined>(undefined);
  readonly contextMenu = input<boolean | undefined>(undefined);
  readonly columnMenuInsights = input<boolean | undefined>(undefined);
  readonly copyHtml = input<boolean | undefined>(undefined);
  /** Prefix formula-like text with `'` on copy (see `GridOptions.clipboardSanitizeFormulas`). */
  readonly clipboardSanitizeFormulas = input<boolean | undefined>(undefined);
  readonly searchSyntax = input<boolean | undefined>(undefined);
  /** BCP 47 locale for typed numbers in filters, search and paste (see `GridOptions.locale`). */
  readonly locale = input<string | undefined>(undefined);
  readonly cellSelectionSummary = input<boolean | undefined>(undefined);
  readonly loadingSkeleton = input<boolean | undefined>(undefined);
  readonly animateRows = input<boolean | undefined>(undefined);
  readonly rowDragManaged = input<boolean | undefined>(undefined);
  readonly cardLayout = input<GridOptions<TData>['cardLayout']>(undefined);
  readonly layout = input<GridOptions<TData>['layout']>(undefined);
  readonly galleryLayout = input<GridOptions<TData>['galleryLayout']>(undefined);
  readonly layoutToggle = input<GridOptions<TData>['layoutToggle']>(undefined);
  readonly filterPanel = input<GridOptions<TData>['filterPanel']>(undefined);
  readonly getContextMenuItems = input<GridOptions<TData>['getContextMenuItems']>(undefined);
  readonly asyncTransactionWaitMillis = input<number | undefined>(undefined);
  readonly rowsNearEndThreshold = input<number | undefined>(undefined);
  readonly headerHeight = input<number | undefined>(undefined);
  // Unbound inputs stay undefined so the grid's own defaults (and values set through the
  // API, e.g. api.setTheme) are not overwritten when another input changes
  readonly theme = input<GridThemeMode | undefined>(undefined);
  readonly density = input<GridDensity | undefined>(undefined);
  readonly enableCellChangeFlash = input<boolean | undefined>(undefined);
  readonly ariaLabel = input<string | undefined>(undefined);
  readonly noRowsMessage = input<string | undefined>(undefined);
  readonly noMatchingRowsMessage = input<string | undefined>(undefined);
  readonly localeText = input<GridOptions<TData>['localeText']>(undefined);
  readonly cellSelection = input<GridOptions<TData>['cellSelection']>(undefined);
  readonly loading = input<boolean | undefined>(undefined);
  readonly plugins = input<GridPlugin<TData>[] | undefined>(undefined);

  // Outputs
  readonly gridReady = output<GridReadyEvent<TData>>();
  readonly rowClicked = output<RowClickedEvent<TData>>();
  readonly cellClicked = output<CellClickedEvent<TData>>();
  readonly cellContextMenu = output<CellContextMenuEvent<TData>>();
  readonly cellValueChanged = output<CellValueChangedEvent<TData, any>>();
  readonly selectionChanged = output<SelectionChangedEvent<TData>>();
  readonly sortChanged = output<SortChangedEvent<TData>>();
  readonly filterChanged = output<FilterChangedEvent<TData>>();
  readonly columnResized = output<ColumnResizedEvent<TData>>();
  readonly columnMoved = output<ColumnMovedEvent<TData>>();
  readonly columnPinned = output<ColumnPinnedEvent<TData>>();
  readonly columnVisibilityChanged = output<ColumnVisibilityChangedEvent<TData>>();
  readonly paginationChanged = output<PaginationChangedEvent<TData>>();
  readonly stateChanged = output<StateChangedEvent<TData>>();
  readonly rowDetailToggled = output<RowDetailToggledEvent<TData>>();
  readonly treeNodeToggled = output<TreeNodeToggledEvent<TData>>();
  readonly treeExpansionChanged = output<TreeExpansionChangedEvent<TData>>();
  readonly pivotChanged = output<PivotChangedEvent<TData>>();
  readonly findChanged = output<FindChangedEvent<TData>>();
  readonly cellSelectionChanged = output<CellSelectionChangedEvent<TData>>();
  readonly rowsNearEnd = output<RowsNearEndEvent<TData>>();
  readonly rowDragEnd = output<RowDragEndEvent<TData>>();
  readonly modelUpdated = output<ModelUpdatedEvent<TData>>();
  readonly themeChanged = output<ThemeChangedEvent<TData>>();
  readonly localeTextChanged = output<LocaleTextChangedEvent<TData>>();

  private api: GridApi<TData> | null = null;
  private readonly mountAdapter = new AngularMountAdapter(this.appRef, this.envInjector);
  /** Input-derived options as last sent to the grid; only differences are sent later. */
  private sentOptions: Partial<GridOptions<TData>> = {};
  private templateSignature: unknown[] = [];

  /** Output bridges; created once so they never count as changed options. */
  private readonly eventOptions: Partial<GridOptions<TData>> = {
    componentMountAdapter: this.mountAdapter,
    onGridReady: (e) => {
      // Fires synchronously inside createGrid: expose the API before handlers run
      this.api = e.api;
      this.gridReady.emit(e);
    },
    onRowClicked: (e) => this.rowClicked.emit(e),
    onCellClicked: (e) => this.cellClicked.emit(e),
    onCellContextMenu: (e) => this.cellContextMenu.emit(e),
    onCellValueChanged: (e) => this.cellValueChanged.emit(e),
    onSelectionChanged: (e) => this.selectionChanged.emit(e),
    onSortChanged: (e) => this.sortChanged.emit(e),
    onFilterChanged: (e) => this.filterChanged.emit(e),
    onColumnResized: (e) => this.columnResized.emit(e),
    onColumnMoved: (e) => this.columnMoved.emit(e),
    onColumnPinned: (e) => this.columnPinned.emit(e),
    onColumnVisibilityChanged: (e) => this.columnVisibilityChanged.emit(e),
    onPaginationChanged: (e) => this.paginationChanged.emit(e),
    onStateChanged: (e) => this.stateChanged.emit(e),
    onRowDetailToggled: (e) => this.rowDetailToggled.emit(e),
    onTreeNodeToggled: (e) => this.treeNodeToggled.emit(e),
    onTreeExpansionChanged: (e) => this.treeExpansionChanged.emit(e),
    onPivotChanged: (e) => this.pivotChanged.emit(e),
    onFindChanged: (e) => this.findChanged.emit(e),
    onCellSelectionChanged: (e) => this.cellSelectionChanged.emit(e),
    onRowsNearEnd: (e) => this.rowsNearEnd.emit(e),
    onRowDragEnd: (e) => this.rowDragEnd.emit(e),
    onModelUpdated: (e) => this.modelUpdated.emit(e),
    onThemeChanged: (e) => this.themeChanged.emit(e),
    onLocaleTextChanged: (e) => this.localeTextChanged.emit(e),
  };

  constructor() {
    afterNextRender(() => {
      this.syncTemplateMap();
      const options = this.buildOptions();
      this.sentOptions = options;
      untracked(() => {
        this.api = createGrid<TData>(this.gridHost().nativeElement, {
          ...options,
          ...this.eventOptions,
        } as GridOptions<TData>);
      });
    });

    effect(() => {
      // Reading the inputs and content templates here makes the effect track them
      const templatesChanged = this.syncTemplateMap();
      const options = this.buildOptions();
      const api = this.api;
      if (!api) return;
      const changed = this.diffOptions(options);
      this.sentOptions = options;
      // Grid callbacks (valueFormatter, cellClass, getRowId, …) run inside these calls;
      // signals they read must not become dependencies of this effect
      untracked(() => {
        if (changed) api.updateOptions(changed);
        if (templatesChanged) api.refreshCells();
      });
    });

    this.destroyRef.onDestroy(() => {
      this.api?.destroy();
      this.api = null;
    });
  }

  private diffOptions(next: Partial<GridOptions<TData>>): Partial<GridOptions<TData>> | null {
    const prev = this.sentOptions as Record<string, unknown>;
    const changed: Record<string, unknown> = {};
    let any = false;
    for (const [key, value] of Object.entries(next)) {
      if (!Object.is(prev[key], value)) {
        changed[key] = value;
        any = true;
      }
    }
    return any ? (changed as Partial<GridOptions<TData>>) : null;
  }

  getApi(): GridApi<TData> | null {
    return this.api;
  }

  /** Updates the adapter's templates. Returns true when they differ from the last call. */
  private syncTemplateMap(): boolean {
    const map = new Map<string, TemplateRef<StCellTemplateContext<any, any>>>();
    const signature: unknown[] = [];
    for (const dir of this.cellTemplates()) {
      const colId = dir.colId();
      map.set(colId, dir.templateRef);
      signature.push(colId, dir.templateRef);
    }
    const editorMap = new Map<string, TemplateRef<StEditorTemplateContext<any, any>>>();
    for (const dir of this.editorTemplates()) {
      editorMap.set(dir.name(), dir.templateRef);
      signature.push(`editor:${dir.name()}`, dir.templateRef);
    }
    const detail = this.detailTemplate()?.templateRef ?? null;
    signature.push(detail);
    this.mountAdapter.setTemplates(map);
    this.mountAdapter.setEditorTemplates(editorMap);
    this.mountAdapter.setDetailTemplate(detail);
    const changed =
      signature.length !== this.templateSignature.length ||
      signature.some((v, i) => v !== this.templateSignature[i]);
    this.templateSignature = signature;
    return changed;
  }

  private buildOptions(): Partial<GridOptions<TData>> {
    return {
      rowData: this.rowData(),
      columnDefs: this.columnDefs(),
      defaultColDef: this.defaultColDef(),
      columnTypes: this.columnTypes(),
      getRowId: this.getRowId(),
      rowModelType: this.rowModelType(),
      serverSideDatasource: this.serverSideDatasource(),
      masterDetail: this.masterDetail(),
      rowNumbers: this.rowNumbers(),
      findSearchValue: this.findSearchValue(),
      find: this.find(),
      isRowMaster: this.isRowMaster(),
      detailRowHeight: this.detailRowHeight(),
      detailCellRenderer: this.detailCellRenderer(),
      expandOnRowClick: this.expandOnRowClick(),
      treeData: this.treeData(),
      getDataPath: this.getDataPath(),
      treeColumnId: this.treeColumnId(),
      autoGroupColumn: this.autoGroupColumn(),
      groupDefaultExpanded: this.groupDefaultExpanded(),
      treeShowChildCount: this.treeShowChildCount(),
      treeIndentPx: this.treeIndentPx(),
      treeToggleLabel: this.treeToggleLabel(),
      treeExpandAllControl: this.treeExpandAllControl(),
      groupHideGroupedColumns: this.groupHideGroupedColumns(),
      pivotMode: this.pivotMode(),
      pivotRowTotals: this.pivotRowTotals(),
      pivotMaxColumns: this.pivotMaxColumns(),
      rowGroupPanelShow: this.rowGroupPanelShow(),
      pivotPanelShow: this.pivotPanelShow(),
      pinnedTopRowData: this.pinnedTopRowData(),
      pinnedBottomRowData: this.pinnedBottomRowData(),
      pinnedBottomSummary: this.pinnedBottomSummary(),
      globalSearch: this.globalSearch(),
      quickFilterText: this.quickFilterText(),
      columnChooser: this.columnChooser(),
      csvExport: this.csvExport(),
      excelExport: this.excelExport(),
      rowSelection: this.rowSelection(),
      pagination: this.pagination(),
      paginationPageSize: this.paginationPageSize(),
      paginationPageSizeSelector: this.paginationPageSizeSelector(),
      virtualization: this.virtualization(),
      responsivePinning: this.responsivePinning(),
      cellEditors: this.cellEditors(),
      singleClickEdit: this.singleClickEdit(),
      undoRedoCellEditing: this.undoRedoCellEditing(),
      undoRedoCellEditingLimit: this.undoRedoCellEditingLimit(),
      initialState: this.initialState(),
      initialSortModel: this.initialSortModel(),
      initialFilterModel: this.initialFilterModel(),
      heightMode: this.heightMode(),
      maxHeight: this.maxHeight(),
      stickyHeader: this.stickyHeader(),
      rowHeight: this.rowHeight(),
      fitColumns: this.fitColumns(),
      getRowHeight: this.getRowHeight(),
      getRowHref: this.getRowHref(),
      allowedUrlSchemes: this.allowedUrlSchemes(),
      getRowClass: this.getRowClass(),
      isExternalFilterPresent: this.isExternalFilterPresent(),
      doesExternalFilterPass: this.doesExternalFilterPass(),
      rowClassRules: this.rowClassRules(),
      truncatedTextTooltip: this.truncatedTextTooltip(),
      contextMenu: this.contextMenu(),
      columnMenuInsights: this.columnMenuInsights(),
      copyHtml: this.copyHtml(),
      clipboardSanitizeFormulas: this.clipboardSanitizeFormulas(),
      searchSyntax: this.searchSyntax(),
      locale: this.locale(),
      cellSelectionSummary: this.cellSelectionSummary(),
      loadingSkeleton: this.loadingSkeleton(),
      animateRows: this.animateRows(),
      rowDragManaged: this.rowDragManaged(),
      cardLayout: this.cardLayout(),
      layout: this.layout(),
      galleryLayout: this.galleryLayout(),
      layoutToggle: this.layoutToggle(),
      filterPanel: this.filterPanel(),
      getContextMenuItems: this.getContextMenuItems(),
      asyncTransactionWaitMillis: this.asyncTransactionWaitMillis(),
      rowsNearEndThreshold: this.rowsNearEndThreshold(),
      headerHeight: this.headerHeight(),
      theme: this.theme(),
      density: this.density(),
      enableCellChangeFlash: this.enableCellChangeFlash(),
      ariaLabel: this.ariaLabel(),
      noRowsMessage: this.noRowsMessage(),
      noMatchingRowsMessage: this.noMatchingRowsMessage(),
      localeText: this.localeText(),
      cellSelection: this.cellSelection(),
      loading: this.loading(),
      plugins: this.plugins(),
    };
  }
}

/**
 * Grid options the component has neither an input nor an output for (an output `cellClicked`
 * wires `onCellClicked`). `_AssertNever` keeps it empty: a GridOptions key added to core fails
 * the build until the component has it. componentMountAdapter is the component's own (it mounts
 * Angular templates).
 */
type UnwiredGridOption = Exclude<
  keyof GridOptions,
  | keyof StramienGridComponent
  | `on${Capitalize<keyof StramienGridComponent & string>}`
  | 'componentMountAdapter'
>;
type _AssertNever<T extends never> = T;
type _EveryGridOptionWired = _AssertNever<UnwiredGridOption>;
