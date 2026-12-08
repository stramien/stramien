import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildHtmlTable, createGrid, type GridOptions } from '../src/index.js';

type Row = { id: number; name: string; note: string; amount: number };

const rows = (): Row[] => [
  { id: 1, name: 'Ann <admin>', note: 'line 1\nline 2', amount: 1200 },
  { id: 2, name: 'Bo & Co', note: 'ok', amount: -5 },
];

let hosts: HTMLElement[] = [];
let written: { text: string; html?: string }[] = [];
let writeTextOnly = false;

const readBlob = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

class FakeClipboardItem {
  constructor(readonly items: Record<string, Blob>) {}
}

beforeEach(() => {
  written = [];
  writeTextOnly = false;
  (globalThis as { ClipboardItem?: unknown }).ClipboardItem = FakeClipboardItem;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string) => {
        written.push({ text });
        return Promise.resolve();
      },
      write: async (items: FakeClipboardItem[]) => {
        if (writeTextOnly) throw new Error('not allowed');
        const item = items[0]!;
        written.push({
          text: await readBlob(item.items['text/plain']!),
          html: await readBlob(item.items['text/html']!),
        });
      },
    },
  });
});

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
});

/** Waits until the grid's clipboard write (and the FileReader reading it) has finished. */
const flush = async () => {
  const before = written.length;
  for (let i = 0; i < 50 && written.length === before; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  await new Promise((r) => setTimeout(r, 10));
};

function setup(options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api = createGrid<Row>(el, {
    rowData: rows(),
    getRowId: ({ data }) => String(data.id),
    cellSelection: true,
    contextMenu: true,
    columnDefs: [{ field: 'name' }, { field: 'note' }, { field: 'amount', dataType: 'number' }],
    ...options,
  });
  const copyKey = () => {
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="name"]',
    )!;
    cell.focus();
    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', metaKey: true, ctrlKey: true, bubbles: true }),
    );
  };
  return { el, api, copyKey };
}

describe('copy as an HTML table', () => {
  it('puts an escaped HTML table next to the text for a block of cells', async () => {
    const { api, copyKey } = setup();
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'amount' });
    copyKey();
    await flush();
    expect(written).toHaveLength(1);
    expect(written[0]!.text).toBe('Ann <admin>\t"line 1\nline 2"\t1200\nBo & Co\tok\t-5');
    expect(written[0]!.html).toBe(
      '<table><tr><td>Ann &lt;admin&gt;</td><td>line 1<br style="mso-data-placement:same-cell">line 2</td><td style="text-align:right">1200</td></tr>' +
        '<tr><td>Bo &amp; Co</td><td>ok</td><td style="text-align:right">-5</td></tr></table>',
    );
  });

  it('adds header cells with Copy with headers', async () => {
    const { el, api } = setup();
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'note' });
    const cell = el.querySelector<HTMLElement>(
      '.st-body-viewport .st-cell[data-st-col-id="name"]',
    )!;
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    el.querySelectorAll<HTMLButtonElement>('.st-context-menu .st-menu-item')[1]!.click();
    await flush();
    expect(written[0]!.text.split('\n')[0]).toBe('Name\tNote');
    expect(written[0]!.html).toMatch(/^<table><tr><th>Name<\/th><th>Note<\/th><\/tr>/);
  });

  it('copies one cell as text only, and falls back to text when HTML is refused', async () => {
    const { api, copyKey } = setup();
    copyKey();
    await flush();
    expect(written).toEqual([{ text: 'Ann <admin>' }]);
    writeTextOnly = true;
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'name' });
    copyKey();
    await flush();
    await flush();
    expect(written[1]).toEqual({ text: 'Ann <admin>\nBo & Co' });
  });

  it('writes text only with copyHtml: false', async () => {
    const { api, copyKey } = setup({ copyHtml: false });
    api.setCellRange({ startRowIndex: 0, endRowIndex: 1, startColId: 'name', endColId: 'name' });
    copyKey();
    await flush();
    expect(written).toEqual([{ text: 'Ann <admin>\nBo & Co' }]);
  });

  it('buildHtmlTable escapes attribute-breaking quotes too', () => {
    expect(buildHtmlTable(null, [['"x"']])).toBe('<table><tr><td>&quot;x&quot;</td></tr></table>');
  });
});
