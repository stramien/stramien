import type { GridFocusPosition } from '../a11y/keyboard-nav.js';
import type {
  CellEditorComponentParams,
  CellEditorType,
  MountedComponentHandle,
  ResolvedColDef,
  RowNode,
  VanillaCellEditorInstance,
} from '../api/types.js';
import { normalizeEditorOptions } from '../editing/cell-editors.js';
import { BLANK_SET_KEY, getRawCellValue, sameCellValue } from '../pipeline/filter-engine.js';
import type { CheckboxCellPort } from './checkbox-cells.js';
import { DateField } from './date-field.js';
import type { RendererCallbacks } from './dom-renderer.js';
import { capEditorValues, toEditorInputValue } from './dom-utils.js';
import type { CellEditorSlot, EditingCell, SuspendedEdit } from './render-types.js';
import type { RendererContext } from './renderer-context.js';

/** The body cells the cell editor works on; BodyView and BodyCells own them. */
export interface BodyCellPort<TData> {
  /** The rendered body cell of `rowId` and `colId`, or null when it is not rendered. */
  findBodyCell(rowId: string, colId: string): HTMLDivElement | null;
  /** Renders the cell's content (value, renderer, find marks, fill handle) again. */
  populateBodyCellContent(
    cell: HTMLDivElement,
    node: RowNode<TData>,
    col: ResolvedColDef<TData, unknown>,
    handleKey: string,
  ): void;
  /** Renders the displayed row at `rowIndex` when it is outside the virtual window. */
  ensureRowRendered(rowIndex: number): void;
  /** Whether the cell of `node` at flat column `flatIndex` is covered by a spanning cell. */
  isCellCovered(node: RowNode<TData>, flatIndex: number): boolean;
  /** Moves focus to the body cell at `pos`. */
  focusGridCell(pos: GridFocusPosition): void;
  readonly bodyViewportEl: HTMLElement;
  readonly bodyCenterEl: HTMLElement;
  /** Mounted cell components by handle key (`rowId` U+0001 `colId`). */
  readonly mountedHandleMap: Pick<Map<string, MountedComponentHandle>, 'get' | 'delete'>;
}

/** What the cell editor needs from the grid. */
export interface CellEditorDeps<TData>
  extends Pick<
      RendererCallbacks<TData>,
      | 'isCellEditable'
      | 'resolveCellEditor'
      | 'onCommitCellEdit'
      | 'getApi'
      | 'getDisplayedColumnsFlat'
      | 'getDisplayedRows'
      | 'getMountAdapter'
    >,
    BodyCellPort<TData> {
  /** The values a select editor without `values` offers (the column's own). */
  getDistinctValues(colId: string): readonly string[];
  checkbox: CheckboxCellPort<TData>;
}

/**
 * Cell editing in the body: the built-in editors (text, number, date, select, large text),
 * custom and framework editors, commit and cancel, Tab to the next editable cell, and
 * suspending an edit whose cell is re-rendered and resuming it afterwards.
 */
export class CellEditorController<TData> implements CellEditorSlot {
  private readonly t: RendererContext<TData>['t'];
  private readonly announce: RendererContext<TData>['announce'];
  private readonly safeDestroy: RendererContext<TData>['safeDestroy'];
  private readonly isDestroyed: RendererContext<TData>['isDestroyed'];
  private readonly rootEl: HTMLDivElement;
  private readonly anchorName: string;
  private editingCell: EditingCell | null = null;

  constructor(
    ctx: Pick<
      RendererContext<TData>,
      't' | 'announce' | 'safeDestroy' | 'isDestroyed' | 'rootEl' | 'anchorName'
    >,
    private readonly deps: CellEditorDeps<TData>,
  ) {
    this.t = ctx.t;
    this.announce = ctx.announce;
    this.safeDestroy = ctx.safeDestroy;
    this.isDestroyed = ctx.isDestroyed;
    this.rootEl = ctx.rootEl;
    this.anchorName = ctx.anchorName;
  }

  /** The edit in progress, or null. */
  get current(): EditingCell | null {
    return this.editingCell;
  }

  /** Whether the cell of `rowId` and `colId` is being edited. */
  isEditing(rowId: string, colId: string): boolean {
    return this.editingCell?.rowId === rowId && this.editingCell.colId === colId;
  }

  /** Suspends the edit in progress (see EditingCell.suspend); null when there is none. */
  suspend(): SuspendedEdit | null {
    return this.editingCell?.suspend() ?? null;
  }

  /** Opens a suspended edit again after the body re-rendered (see renderBody). */
  resumeSuspendedEdit(edit: SuspendedEdit): void {
    if (
      this.deps.findBodyCell(edit.rowId, edit.colId) &&
      this.startEditingCell(edit.rowId, edit.colId, edit)
    ) {
      return;
    }
    // The row left the rendered window (or the data set): commit as a blur would. Deferred
    // so the commit's own re-render does not run inside this one.
    if (!edit.changed) return;
    queueMicrotask(() => {
      if (this.isDestroyed()) return;
      const res = this.deps.onCommitCellEdit(
        edit.rowId,
        edit.colId,
        edit.value,
        edit.textEditorType,
      );
      if (!res.ok) this.announce(this.t('editNotSaved', { error: res.error ?? '' }));
    });
  }

  /**
   * Double-click on an editable cell: toggles a checkbox cell (unless the click was on the
   * checkbox itself, which toggles on its own), otherwise starts editing.
   */
  activateEditableCell(rowId: string, colId: string, target?: EventTarget | null): void {
    const api = this.deps.getApi();
    const node = api.getRowNode(rowId);
    const col = this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col) return;
    if (this.deps.checkbox.isCheckboxCell(node, col)) {
      if (target instanceof HTMLElement && target.closest('.st-cell-checkbox')) return;
      this.deps.checkbox.toggleCheckboxCell(rowId, colId);
      return;
    }
    this.startEditingCell(rowId, colId);
  }

  startEditingCell(rowId: string, colId: string, resume?: SuspendedEdit): boolean {
    if (this.editingCell) {
      if (this.editingCell.rowId === rowId && this.editingCell.colId === colId) return true;
      if (!this.editingCell.commit()) return false;
    }

    const api = this.deps.getApi();
    const node = api.getRowNode(rowId);
    const col = this.deps.getDisplayedColumnsFlat().find((c) => c.colId === colId);
    if (!node || !col || !this.deps.isCellEditable(node, col)) return false;

    const cellEl = this.deps.findBodyCell(rowId, colId);
    if (!cellEl) return false;
    // A cell another one spans over is not shown, so it is not edited either
    if (cellEl.classList.contains('st-cell-span-covered')) return false;

    const editor = this.deps.resolveCellEditor(node, col);
    const editorParams = editor.params;

    // Checkbox cells have no edit state: they toggle in place. Starting an edit on one
    // (API, Tab from a neighbouring editor) only moves focus to it.
    if (editor.kind === 'builtin' && editor.type === 'checkbox') {
      this.deps.focusGridCell({
        rowIndex: Number(cellEl.dataset.stRowIndex),
        colIndex: Number(cellEl.dataset.stColIndex),
      });
      return true;
    }

    const handleKey = `${rowId}\u0001${colId}`;
    const prevHandle = this.deps.mountedHandleMap.get(handleKey);
    if (prevHandle) {
      this.safeDestroy(prevHandle, 'cell', handleKey);
      this.deps.mountedHandleMap.delete(handleKey);
    }

    const rawVal = getRawCellValue(node, col, api);
    const ariaLabel = editorParams.ariaLabel ?? this.t('editCell', { column: col.headerName });
    const listeners = new AbortController();

    cellEl.classList.add('st-cell-editing');
    cellEl.replaceChildren();

    /** The editor's DOM root inside the cell; refreshing the cell is skipped once it is gone. */
    let root: HTMLElement;
    /** Current editor value; for text editors, the text still to be parsed. */
    let readValue: () => unknown;
    /** Whether the value differs from the cell value when editing started. */
    let isChanged: () => boolean;
    let textEditorType: CellEditorType | undefined;
    let focusEditor: (preventScroll: boolean) => void;
    let destroyEditor: () => void = () => {};
    /** The single built-in control, for its blur and change handling. */
    let control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null = null;
    /** Text that the number editor cannot read as a number (its value is then ''). */
    let hasBadInput: () => boolean = () => false;
    let badInputMessage = () => this.t('editorInvalidNumber');
    /** Set once the session can commit or cancel; until then a custom editor's stopEditing waits. */
    let ready = false;

    if (editor.kind === 'custom') {
      const wrapper = document.createElement('div');
      wrapper.className = 'st-cell-editor-custom';
      cellEl.appendChild(wrapper);
      root = wrapper;

      // An untouched editor resumes with the fresh value, so it never writes back stale data
      let pending: unknown = resume?.changed ? resume.value : rawVal;
      let instance: VanillaCellEditorInstance | null = null;
      let handle: { destroy(): void } | null = null;

      const params: CellEditorComponentParams<TData, unknown> = {
        value: pending,
        data: node.data,
        node,
        colDef: col,
        api,
        editorParams,
        editorName: editor.name,
        eGridCell: cellEl,
        setValue: (value) => {
          pending = value;
        },
        stopEditing: (cancelEdit = false) => {
          // Called while the editor is still being built (it found it cannot edit, say):
          // end the session once it exists
          if (!ready) {
            queueMicrotask(() => {
              if (cancelEdit) cancel();
              else commit();
            });
            return true;
          }
          if (cancelEdit) {
            cancel();
            return true;
          }
          return commit();
        },
      };

      const mountAdapter = this.deps.getMountAdapter();
      try {
        if (editor.viaAdapter && mountAdapter?.mountEditor) {
          handle = mountAdapter.mountEditor(wrapper, editor.component, params);
        } else {
          const result = (
            editor.component as (
              p: CellEditorComponentParams<TData, unknown>,
            ) => HTMLElement | VanillaCellEditorInstance
          )(params);
          instance = result instanceof HTMLElement ? { element: result } : result;
          wrapper.appendChild(instance.element);
        }
      } catch (err) {
        console.error('[stramien] A cell editor threw an error while mounting', err);
      }

      readValue = () => (instance?.getValue ? instance.getValue() : pending);
      isChanged = () => !sameCellValue(readValue(), rawVal);
      destroyEditor = () => {
        const [h, i] = [handle, instance];
        handle = null;
        instance = null;
        const key = `${rowId}\u0001${colId}`;
        if (h) this.safeDestroy(h, 'editor', key);
        if (i?.destroy) this.safeDestroy({ destroy: () => i.destroy?.() }, 'editor', key);
      };
      const focusInside = (preventScroll: boolean) => {
        if (finished) return;
        if (instance?.focus) {
          instance.focus();
          return;
        }
        wrapper
          .querySelector<HTMLElement>(
            'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])',
          )
          ?.focus({ preventScroll });
      };
      // Framework editors render on a microtask (React, Vue): try again once they have, but
      // only while focus has not moved since editing started (never pull it back from
      // somewhere the user moved it, nor from inside the editor)
      focusEditor = (preventScroll) => {
        const activeAtStart = document.activeElement;
        focusInside(preventScroll);
        const retry = () => {
          if (editorHadFocus) return;
          const active = document.activeElement;
          if (active && active !== activeAtStart && active !== cellEl && active !== document.body)
            return;
          focusInside(preventScroll);
        };
        queueMicrotask(retry);
        setTimeout(retry, 0);
      };

      let editorHadFocus = false;
      wrapper.addEventListener(
        'focusin',
        () => {
          editorHadFocus = true;
        },
        { signal: listeners.signal },
      );

      // Focus moving out of the cell commits, as a blur does for the built-in editors
      cellEl.addEventListener(
        'focusout',
        (event) => {
          const next = (event as FocusEvent).relatedTarget as Node | null;
          if (next && cellEl.contains(next)) return;
          setTimeout(() => {
            if (finished) return;
            const active = document.activeElement;
            if (active && active !== cellEl && cellEl.contains(active)) return;
            commit(undefined, true);
          }, 0);
        },
        { signal: listeners.signal },
      );
    } else {
      const editorType = editor.type;
      if (editorType === 'select') {
        const select = document.createElement('select');
        select.className = 'st-cell-editor-select';
        select.setAttribute('aria-label', ariaLabel);
        const currentStr = rawVal == null ? '' : String(rawVal);
        // Without `values` the column's own values are offered, at most SET_FILTER_LIST_CAP
        let hiddenValues = 0;
        let options: Array<{ value: unknown; label: string }>;
        if (editorParams.values) {
          options = normalizeEditorOptions(editorParams.values);
        } else {
          const capped = capEditorValues(
            this.deps.getDistinctValues(col.colId).filter((v) => v !== BLANK_SET_KEY),
            currentStr,
          );
          hiddenValues = capped.hidden;
          options = capped.values.map((v) => ({ value: v, label: v }));
        }
        let selectedIdx = options.findIndex((o) => Object.is(o.value, rawVal));
        if (selectedIdx === -1) {
          selectedIdx = options.findIndex(
            (o) => typeof o.value === 'string' && o.value === currentStr,
          );
        }
        if (selectedIdx === -1) {
          // Includes '' for empty cells, so opening and leaving the editor writes nothing
          options.unshift({ value: currentStr, label: currentStr });
          selectedIdx = 0;
        }
        options.forEach((opt, idx) => {
          const el = document.createElement('option');
          el.value = opt.value == null ? '' : String(opt.value);
          el.textContent = opt.label;
          el.selected = idx === selectedIdx;
          select.appendChild(el);
        });
        if (hiddenValues > 0) {
          // Says the list is cut off; it is last and disabled, so it is never chosen and the
          // option indexes still match `options`
          const note = document.createElement('option');
          note.className = 'st-cell-editor-select-more';
          note.disabled = true;
          note.value = '';
          note.textContent = this.t('cellEditorMoreValues', { count: hiddenValues });
          select.appendChild(note);
        }
        const initialIdx = selectedIdx;
        if (resume?.changed) {
          const resumeIdx = options.findIndex((o) => Object.is(o.value, resume.value));
          if (resumeIdx !== -1) select.selectedIndex = resumeIdx;
        }
        const selected = () => options[select.selectedIndex] ?? options[initialIdx]!;
        readValue = () => selected().value;
        isChanged = () => select.selectedIndex !== initialIdx;
        control = select;
        root = select;
        // Plain string options go through valueParser like typed text; typed options do not
        const updateTextType = () => {
          textEditorType = typeof selected().value === 'string' ? 'select' : undefined;
        };
        updateTextType();
        select.addEventListener('change', updateTextType, { signal: listeners.signal });
      } else if (editorType === 'largeText') {
        // The cell keeps showing its text; the text box opens in a panel over it, as wide as
        // the cell or wider, since a cell is too small (and clipped) for several lines
        const shown = document.createElement('span');
        shown.className = 'st-cell-content';
        shown.textContent = toEditorInputValue(rawVal, 'text');
        const panel = document.createElement('div');
        panel.className = 'st-cell-editor-large';
        const area = document.createElement('textarea');
        area.className = 'st-cell-editor-textarea';
        area.rows = Math.max(2, Math.round(Number(editorParams.rows) || 6));
        if (typeof editorParams.maxLength === 'number' && editorParams.maxLength > 0) {
          area.maxLength = editorParams.maxLength;
        }
        if (editorParams.placeholder) area.placeholder = editorParams.placeholder;
        area.value = toEditorInputValue(rawVal, 'text');
        area.setAttribute('aria-label', ariaLabel);
        const initialText = area.value;
        if (resume?.changed && typeof resume.value === 'string') area.value = resume.value;
        readValue = () => area.value;
        isChanged = () => area.value !== initialText;
        textEditorType = 'text';
        panel.appendChild(area);
        // Enter saves in this multi-line box, so the footer says which key does what
        const footer = document.createElement('div');
        footer.className = 'st-large-editor-footer';
        const hint = document.createElement('span');
        hint.className = 'st-large-editor-hint';
        hint.id = `${this.anchorName.slice(2)}-large-hint`;
        hint.textContent = this.t('largeTextEditorHint');
        footer.appendChild(hint);
        const describedBy = [hint.id];
        if (area.maxLength > 0) {
          const counter = document.createElement('span');
          counter.className = 'st-large-editor-counter';
          counter.id = `${this.anchorName.slice(2)}-large-counter`;
          const max = area.maxLength;
          const updateCounter = () => {
            counter.textContent = this.t('largeTextEditorCounter', {
              count: area.value.length.toLocaleString(),
              max: max.toLocaleString(),
            });
          };
          updateCounter();
          area.addEventListener('input', updateCounter, { signal: listeners.signal });
          footer.appendChild(counter);
          describedBy.push(counter.id);
        }
        area.setAttribute('aria-describedby', describedBy.join(' '));
        panel.appendChild(footer);
        // A click on the footer or the panel's edge keeps the text box focused (a blur saves)
        panel.addEventListener(
          'mousedown',
          (e) => {
            if (e.target !== area) e.preventDefault();
          },
          { signal: listeners.signal },
        );
        this.rootEl.appendChild(panel);
        // Kept inside the grid (and the window): at least 320px wide, right-aligned to the
        // cell when it would cross the grid's right edge, and opening upward near the bottom.
        // Falls back to the window when the grid is too small to hold it.
        const place = () => {
          if (!cellEl.isConnected) return;
          const r = cellEl.getBoundingClientRect();
          const g = this.rootEl.getBoundingClientRect();
          const margin = 8;
          const winLeft = margin;
          const winRight = window.innerWidth - margin;
          const winTop = margin;
          const winBottom = window.innerHeight - margin;
          const gridLeft = Math.max(winLeft, g.left);
          const gridRight = Math.min(winRight, g.right);
          const useGridX = gridRight - gridLeft >= 200;
          const minX = useGridX ? gridLeft : winLeft;
          const maxX = useGridX ? gridRight : winRight;
          const width = Math.min(Math.max(r.width, 320), maxX - minX);
          let left = r.left;
          if (left + width > maxX) left = Math.min(r.right, maxX) - width;
          left = Math.max(minX, Math.min(left, maxX - width));
          panel.style.width = `${Math.round(width)}px`;
          panel.style.left = `${Math.round(left)}px`;
          const height = panel.offsetHeight;
          const gridTop = Math.max(winTop, g.top);
          const gridBottom = Math.min(winBottom, g.bottom);
          const useGridY = gridBottom - gridTop >= height && g.height > 0;
          const minY = useGridY ? gridTop : winTop;
          const maxY = useGridY ? gridBottom : winBottom;
          let top = r.top;
          if (top + height > maxY) top = Math.min(r.bottom, maxY) - height;
          top = Math.max(minY, top);
          panel.style.top = `${Math.round(top)}px`;
        };
        place();
        const onScroll = () => place();
        this.deps.bodyViewportEl.addEventListener('scroll', onScroll, { signal: listeners.signal });
        this.deps.bodyCenterEl.addEventListener('scroll', onScroll, { signal: listeners.signal });
        window.addEventListener('scroll', onScroll, { capture: true, signal: listeners.signal });
        window.addEventListener('resize', onScroll, { signal: listeners.signal });
        // The panel is outside the cell, so its keys are handled here: Enter saves, Shift+Enter
        // is a new line, and no key reaches the grid's own keyboard handling
        panel.addEventListener(
          'keydown',
          (e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancel();
            } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
              e.preventDefault();
              commit();
            } else if (e.key === 'Tab') {
              e.preventDefault();
              commit(e.shiftKey ? -1 : 1);
            }
            e.stopPropagation();
          },
          { signal: listeners.signal },
        );
        destroyEditor = () => panel.remove();
        control = area;
        root = shown;
      } else {
        const locale = editorType === 'date' ? api.getLocale() : undefined;
        const field = locale
          ? new DateField({
              locale,
              inputClass: 'st-cell-editor-input',
              ...(editorParams.min === undefined ? {} : { min: String(editorParams.min) }),
              ...(editorParams.max === undefined ? {} : { max: String(editorParams.max) }),
              t: this.t,
              signal: listeners.signal,
            })
          : null;
        const input = field?.input ?? document.createElement('input');
        /** The editor's value: a date field's is `YYYY-MM-DD`, not the text it shows. */
        const text: { value: string } = field ?? input;
        if (!field) {
          input.type = editorType === 'number' ? 'number' : editorType === 'date' ? 'date' : 'text';
          input.className = 'st-cell-editor-input';
        }
        text.value = toEditorInputValue(rawVal, editorType);
        if (editorParams.min !== undefined) input.min = String(editorParams.min);
        if (editorParams.max !== undefined) input.max = String(editorParams.max);
        if (editorParams.step !== undefined) input.step = String(editorParams.step);
        if (editorParams.placeholder) input.placeholder = editorParams.placeholder;
        input.setAttribute('aria-label', ariaLabel);
        const initialText = text.value;
        if (resume?.changed && typeof resume.value === 'string') text.value = resume.value;
        readValue = () => text.value;
        // Unchanged input: nothing to write (avoids e.g. '' replacing null)
        isChanged = () => text.value !== initialText;
        // A number input reports '' for text it cannot parse ('-', '1e', '12,5' in Firefox);
        // that is not the user emptying the field, so it must not commit null
        if (input.type === 'number') hasBadInput = () => input.validity.badInput;
        if (field) {
          hasBadInput = () => {
            // Enter saves before the browser reports the change
            field.settle();
            return field.incomplete;
          };
          badInputMessage = () => field.hint;
        }
        textEditorType = editorType;
        control = input;
        root = field?.el ?? input;
      }
      cellEl.appendChild(root);
      const builtIn = control;
      focusEditor = (preventScroll) => {
        builtIn.focus({ preventScroll });
        if (builtIn instanceof HTMLTextAreaElement) {
          builtIn.setSelectionRange(builtIn.value.length, builtIn.value.length);
          return;
        }
        if (
          !resume &&
          builtIn instanceof HTMLInputElement &&
          (builtIn.type === 'text' || builtIn.type === 'number')
        ) {
          builtIn.select();
        }
      };
    }

    let errorEl: HTMLDivElement | null = null;
    const showError = (msg: string) => {
      root.classList.add('st-cell-editor-invalid');
      if (!errorEl) {
        errorEl = document.createElement('div');
        errorEl.className = 'st-cell-editor-error';
        errorEl.setAttribute('role', 'alert');
        cellEl.appendChild(errorEl);
      }
      errorEl.textContent = msg;
    };

    let finished = false;
    let committing = false;

    /** Ends the session: removes listeners and the editor, and re-renders the cell. */
    const finish = (refresh: boolean) => {
      finished = true;
      this.editingCell = null;
      listeners.abort();
      destroyEditor();
      cellEl.classList.remove('st-cell-editing');
      if (refresh) {
        cellEl.replaceChildren();
        const latestNode = api.getRowNode(rowId) ?? node;
        this.deps.populateBodyCellContent(cellEl, latestNode, col, handleKey);
      }
    };

    const focusAfterEdit = () => {
      const target = cellEl.isConnected ? cellEl : this.deps.findBodyCell(rowId, colId);
      if (target) {
        target.tabIndex = 0;
        target.focus({ preventScroll: true });
      }
    };

    const cancel = () => {
      if (finished) return;
      finish(true);
      cellEl.tabIndex = 0;
      cellEl.focus({ preventScroll: true });
    };

    const suspend = (): SuspendedEdit | null => {
      if (finished) return null;
      const snapshot: SuspendedEdit = {
        rowId,
        colId,
        value: readValue(),
        textEditorType,
        // Unreadable number text cannot be carried over; resume with the cell value instead
        changed: isChanged() && !hasBadInput(),
        focused: cellEl.contains(document.activeElement) && document.activeElement !== cellEl,
      };
      finished = true;
      this.editingCell = null;
      listeners.abort();
      destroyEditor();
      // A commit in flight re-renders the body itself; nothing to restore afterwards
      if (committing) return null;
      return snapshot;
    };

    const commit = (moveNext?: 1 | -1, fromBlur = false): boolean => {
      if (finished) return true;
      if (hasBadInput()) {
        showError(badInputMessage());
        focusEditor(true);
        return false;
      }
      if (isChanged()) {
        committing = true;
        let res: ReturnType<RendererCallbacks<TData>['onCommitCellEdit']>;
        try {
          res = this.deps.onCommitCellEdit(rowId, colId, readValue(), textEditorType);
        } finally {
          committing = false;
        }
        if (!res.ok) {
          if (finished) return false;
          showError(res.error);
          focusEditor(true);
          return false;
        }
      }
      // Refresh this cell's DOM if the commit did not already re-render it
      finish(cellEl.isConnected && cellEl.contains(root));
      if (moveNext) {
        // No further editable cell (or it could not be shown): keep focus in the grid
        if (!this.moveEditToAdjacentCell(rowId, colId, moveNext)) focusAfterEdit();
      } else if (!fromBlur) {
        // On blur, focus already moved somewhere the user chose; do not pull it back
        focusAfterEdit();
      }
      return true;
    };

    // Keys are handled on the cell, so custom editors can keep a key (e.g. Enter to add a
    // tag) by stopping its propagation
    cellEl.addEventListener(
      'keydown',
      (event: Event) => {
        const e = event as KeyboardEvent;
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancel();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          commit();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          commit(e.shiftKey ? -1 : 1);
        }
      },
      { signal: listeners.signal },
    );

    if (control) {
      control.addEventListener(
        'blur',
        (e) => {
          // Into the date field's own calendar: still editing
          const next = (e as FocusEvent).relatedTarget;
          if (next instanceof Node && root.contains(next)) return;
          if (!finished) commit(undefined, true);
        },
        { signal: listeners.signal },
      );
      if (control instanceof HTMLSelectElement) {
        // A pick from the opened list commits at once. Arrow keys and type-ahead on a closed
        // select also fire 'change' (Windows, Linux, Firefox), so a keyboard user browsing
        // the options commits with Enter, Tab or by leaving the cell instead.
        let pointerPick = false;
        control.addEventListener(
          'pointerdown',
          () => {
            pointerPick = true;
          },
          { signal: listeners.signal },
        );
        control.addEventListener(
          'change',
          () => {
            if (pointerPick) commit();
          },
          { signal: listeners.signal },
        );
      }
    }

    ready = true;
    this.editingCell = { rowId, colId, cancel, commit: () => commit(), suspend };
    if (resume && !resume.focused) return true;
    focusEditor(Boolean(resume));
    return true;
  }

  stopEditing(cancel = false): void {
    if (!this.editingCell) return;
    if (cancel) this.editingCell.cancel();
    else this.editingCell.commit();
  }

  /** Starts editing the next/previous editable cell. Returns false if there is none. */
  private moveEditToAdjacentCell(rowId: string, colId: string, dir: 1 | -1): boolean {
    const rows = this.deps.getDisplayedRows();
    const cols = this.deps.getDisplayedColumnsFlat();
    const rowIdx = rows.findIndex((r) => r.id === rowId);
    const colIdx = cols.findIndex((c) => c.colId === colId);
    if (rowIdx === -1 || colIdx === -1) return false;

    let r = rowIdx;
    let c = colIdx + dir;
    while (r >= 0 && r < rows.length) {
      while (c >= 0 && c < cols.length) {
        const candidateRow = rows[r]!;
        const candidateCol = cols[c]!;
        if (
          this.deps.isCellEditable(candidateRow, candidateCol) &&
          !this.deps.isCellCovered(candidateRow, c)
        ) {
          // The next row may be outside the virtual window; render it first
          this.deps.ensureRowRendered(r);
          return this.startEditingCell(candidateRow.id, candidateCol.colId);
        }
        c += dir;
      }
      r += dir;
      c = dir > 0 ? 0 : cols.length - 1;
    }
    return false;
  }
}
