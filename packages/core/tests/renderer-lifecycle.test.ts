import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ComponentMountAdapter,
  createGrid,
  type GridApi,
  type GridOptions,
  type MountedComponentHandle,
} from '../src/index.js';

type Row = { id: number; name: string; qty: number };

// jsdom has no PointerEvent
if (typeof PointerEvent === 'undefined') {
  (globalThis as { PointerEvent?: unknown }).PointerEvent = class extends MouseEvent {};
}

let hosts: HTMLElement[] = [];
/** Scheduled animation frames by id; a cancelled frame is removed. */
let frames: Map<number, FrameRequestCallback>;
let nextFrame = 1;

beforeEach(() => {
  frames = new Map();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const id = nextFrame++;
    frames.set(id, cb);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Runs the frames scheduled so far (not the ones they schedule). */
function flushFrames() {
  const due = [...frames.entries()];
  frames.clear();
  for (const [, cb] of due) cb(0);
}

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    rowData: [
      { id: 1, name: 'Ada', qty: 3 },
      { id: 2, name: 'Grace', qty: 1 },
      { id: 3, name: 'Linus', qty: 7 },
    ],
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'id', width: 100 },
      { field: 'name', width: 100, resizable: true },
      { field: 'qty', width: 100 },
    ],
    ...options,
  });
  return { el, api };
}

/** A pointer event; the jsdom stand-in for PointerEvent does not keep `pointerType`. */
const pointer = (type: string, clientX: number, extra: PointerEventInit = {}) => {
  const { pointerType = 'mouse', ...rest } = extra;
  const e = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY: 5,
    ...rest,
  });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  return e;
};

const header = (el: HTMLElement, colId: string) =>
  el.querySelector<HTMLElement>(`.st-header-root .st-header-cell[data-st-col-id="${colId}"]`)!;

describe('renderer lifecycle: gestures end with destroy()', () => {
  it('a column resize in progress fires no callback after destroy and leaves no frame', () => {
    const onColumnResized = vi.fn();
    const { el, api } = setup({ onColumnResized });
    const handle = header(el, 'name').querySelector<HTMLElement>('.st-resize-handle')!;
    handle.dispatchEvent(pointer('pointerdown', 200));
    window.dispatchEvent(pointer('pointermove', 230));
    expect(frames.size).toBeGreaterThan(0);
    onColumnResized.mockClear();

    api.destroy();

    expect(frames.size).toBe(0);
    flushFrames();
    window.dispatchEvent(pointer('pointermove', 260));
    window.dispatchEvent(pointer('pointerup', 260));
    expect(onColumnResized).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  it('a column drag in progress fires no callback after destroy and stops its scroll loop', () => {
    const onColumnMoved = vi.fn();
    const { el, api } = setup({ onColumnMoved });
    header(el, 'id').dispatchEvent(pointer('pointerdown', 10));
    window.dispatchEvent(pointer('pointermove', 30));
    window.dispatchEvent(pointer('pointermove', 290));
    expect(el.querySelector('.st-column-drag-ghost')).not.toBeNull();
    expect(frames.size).toBeGreaterThan(0);

    api.destroy();

    // The auto-scroll loop is cancelled, not left to reschedule itself every frame
    expect(frames.size).toBe(0);
    window.dispatchEvent(pointer('pointermove', 295));
    window.dispatchEvent(pointer('pointerup', 290));
    expect(onColumnMoved).not.toHaveBeenCalled();
    expect(frames.size).toBe(0);
  });

  it('a touch hold on a header that is still pending does not start a drag after destroy', () => {
    // Timers only: the frames stay with the spies above
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const onColumnMoved = vi.fn();
    const { el, api } = setup({ onColumnMoved });
    header(el, 'id').dispatchEvent(pointer('pointerdown', 10, { pointerType: 'touch' }));
    api.destroy();
    vi.advanceTimersByTime(1000);
    expect(frames.size).toBe(0);
    window.dispatchEvent(pointer('pointerup', 290));
    expect(onColumnMoved).not.toHaveBeenCalled();
  });

  it('a row drag in progress fires no callback after destroy and stops its scroll loop', () => {
    const onRowDragEnd = vi.fn();
    const { el, api } = setup({
      columnDefs: [{ colId: 'drag', rowDrag: true, headerName: '', width: 44 }, { field: 'name' }],
      rowDragManaged: true,
      onRowDragEnd,
    });
    const grip = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-row[data-st-row-id="1"] .st-row-drag-handle',
    )!;
    grip.dispatchEvent(pointer('pointerdown', 10, { clientY: 10 }));
    window.dispatchEvent(pointer('pointermove', 10, { clientY: 200 }));
    expect(el.querySelector('.st-row-drag-ghost')).not.toBeNull();

    api.destroy();

    expect(frames.size).toBe(0);
    window.dispatchEvent(pointer('pointerup', 10, { clientY: 200 }));
    expect(onRowDragEnd).not.toHaveBeenCalled();
  });

  it('every window and document listener the grid adds is removed by destroy', () => {
    const added: { target: EventTarget; type: string; signal?: AbortSignal }[] = [];
    const spy = (owner: EventTarget) => {
      const original = owner.addEventListener;
      vi.spyOn(owner, 'addEventListener').mockImplementation(function (
        this: EventTarget,
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        // jsdom's selector engine (nwsapi) adds document listeners of its own
        if ((this === window || this === document) && !new Error().stack?.includes('nwsapi')) {
          added.push({
            target: this,
            type,
            signal: typeof options === 'object' ? options.signal : undefined,
          });
        }
        return original.call(this, type, listener, options);
      });
    };
    // jsdom's window has its own addEventListener; the document uses EventTarget's
    spy(EventTarget.prototype);
    if (Object.hasOwn(window, 'addEventListener')) spy(window);

    // Content height scrolls with the page: window scroll and resize listeners
    const { el, api } = setup({ heightMode: 'content' });
    // A resize and a column drag, both left in progress
    header(el, 'name')
      .querySelector<HTMLElement>('.st-resize-handle')!
      .dispatchEvent(pointer('pointerdown', 200));
    header(el, 'id').dispatchEvent(pointer('pointerdown', 10));
    window.dispatchEvent(pointer('pointermove', 290));

    expect(added.length).toBeGreaterThan(0);
    api.destroy();
    const leftOver = added
      .filter((a) => !a.signal?.aborted)
      .map((a) => `${a.target === window ? 'window' : 'document'}:${a.type}`);
    expect(leftOver).toEqual([]);
  });
});

describe('renderer lifecycle: component destroy errors are logged', () => {
  // A framework component as the adapter sees it: an object only the adapter knows
  const FRAMEWORK = { framework: true };

  function adapterWithThrowingRow(throwFor: string) {
    const destroyed: string[] = [];
    const adapter: ComponentMountAdapter = {
      canMount: (renderer) => renderer === FRAMEWORK,
      mount: (_container, _renderer, params): MountedComponentHandle => {
        const rowId = params.node.id;
        return {
          destroy: () => {
            if (rowId === throwFor) throw new Error(`boom ${rowId}`);
            destroyed.push(rowId);
          },
        };
      },
    };
    return { adapter, destroyed };
  }

  it('logs a throwing cell component destroy with its row and column, and destroys the rest', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { adapter, destroyed } = adapterWithThrowingRow('2');
    const { api } = setup({
      componentMountAdapter: adapter,
      columnDefs: [{ field: 'id' }, { field: 'name', cellRenderer: FRAMEWORK }],
    });

    expect(() => api.destroy()).not.toThrow();

    expect(destroyed.sort()).toEqual(['1', '3']);
    expect(error).toHaveBeenCalledTimes(1);
    const args = error.mock.calls[0]!;
    const text = args.map((a) => (a instanceof Error ? a.message : JSON.stringify(a))).join(' ');
    expect(text).toContain('"rowId":"2"');
    expect(text).toContain('"colId":"name"');
    expect(args.some((a) => a instanceof Error && a.message === 'boom 2')).toBe(true);
  });

  it('logs a throwing cell component destroy when its row leaves the data', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { adapter, destroyed } = adapterWithThrowingRow('2');
    const { api } = setup({
      componentMountAdapter: adapter,
      columnDefs: [{ field: 'id' }, { field: 'name', cellRenderer: FRAMEWORK }],
    });

    api.setRowData([{ id: 1, name: 'Ada', qty: 3 }]);

    expect(destroyed).toContain('3');
    expect(error).toHaveBeenCalled();
    expect(error.mock.calls.flat().some((a) => a instanceof Error && a.message === 'boom 2')).toBe(
      true,
    );
  });
  it('logs a throwing editor destroy with its row and column', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const adapter: ComponentMountAdapter = {
      canMount: () => false,
      mount: () => ({ destroy: () => {} }),
      canMountEditor: (editor) => editor === 'framework-editor',
      mountEditor: () => ({
        destroy: () => {
          throw new Error('editor boom');
        },
      }),
    };
    const { api } = setup({
      componentMountAdapter: adapter,
      columnDefs: [
        { field: 'id' },
        { field: 'name', editable: true, cellEditor: { component: 'framework-editor' } },
      ],
    });
    api.startEditingCell({ rowId: '1', colId: 'name' });
    api.stopEditing(true);

    expect(error).toHaveBeenCalledTimes(1);
    const [, context, err] = error.mock.calls[0]!;
    expect(context).toEqual({ rowId: '1', colId: 'name' });
    expect((err as Error).message).toBe('editor boom');
    api.destroy();
  });

  it('logs a throwing detail component destroy with its row', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const adapter: ComponentMountAdapter = {
      canMount: () => false,
      mount: () => ({ destroy: () => {} }),
      canMountDetail: (renderer) => renderer === 'framework-detail',
      mountDetail: () => ({
        destroy: () => {
          throw new Error('detail boom');
        },
      }),
    };
    const { api } = setup({
      componentMountAdapter: adapter,
      masterDetail: true,
      detailCellRenderer: 'framework-detail' as never,
    });
    api.setRowExpanded('2', true);

    expect(() => api.destroy()).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);
    const [, context, err] = error.mock.calls[0]!;
    expect(context).toEqual({ rowId: '2' });
    expect((err as Error).message).toBe('detail boom');
  });
});
