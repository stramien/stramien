/**
 * The grid under a Trusted Types CSP, in a real browser (`pnpm test:browser`). jsdom has no
 * Trusted Types, so only Chromium can show that the grid never hands a string to an HTML sink
 * (C7, renderer-25): with `require-trusted-types-for 'script'` such an assignment throws a
 * TypeError, and the grid's shell was built that way once. `img-src 'self'` checks that the
 * stylesheet needs no data: URLs (css-10).
 *
 * The CSP must apply to the realm the grid runs in, so the grid and its stylesheet load inside
 * a child iframe whose document carries the policy in a meta tag. They come from the source
 * through the Vitest server, the same modules the other browser tests use.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { GridApi } from '../../src/index.js';

const CSP = "require-trusted-types-for 'script'; img-src 'self'";

interface FrameWindow extends Window {
  __violations: string[];
  __errors: string[];
  __api?: GridApi<Record<string, unknown>>;
  __failure?: string;
  __sinkGuarded?: boolean;
}

const frames: HTMLIFrameElement[] = [];

afterEach(() => {
  for (const frame of frames.splice(0)) {
    (frame.contentWindow as FrameWindow | null)?.__api?.destroy();
    frame.remove();
  }
});

/**
 * Loads a page with the CSP and mounts a grid with most features on. Resolves once the grid
 * exists or createGrid threw (`__failure`).
 */
async function loadFrame(): Promise<{ win: FrameWindow; doc: Document }> {
  const frame = document.createElement('iframe');
  frame.style.width = '1000px';
  frame.style.height = '600px';
  frame.srcdoc = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="${CSP}">
</head><body style="margin:0"><div id="host" style="width:960px;height:520px"></div>
<script type="module">
window.__violations = [];
window.__errors = [];
document.addEventListener('securitypolicyviolation', (e) => {
  window.__violations.push(e.violatedDirective + ' ' + e.blockedURI + ' ' + (e.sample || ''));
});
window.addEventListener('error', (e) => window.__errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason)));
// The control: a plain string into an HTML sink must throw here
try { document.createElement('div').innerHTML = '<b>x</b>'; } catch (e) { window.__sinkGuarded = e instanceof TypeError; }
try {
  await import('/packages/core/src/styles/st-grid.css');
  const { createGrid } = await import('/packages/core/src/index.ts');
  const teams = ['Core', 'Web', 'Data', 'Ops'];
  const rowData = Array.from({ length: 120 }, (_, i) => ({
    id: i + 1, name: 'Person ' + (i + 1), team: teams[i % 4], age: 20 + (i % 40),
    path: i < 4 ? [teams[i]] : [teams[i % 4], 'Person ' + (i + 1)],
  }));
  window.__api = createGrid(document.getElementById('host'), {
    rowData,
    getRowId: ({ data }) => String(data.id),
    columnDefs: [
      { field: 'name', filter: 'text', floatingFilter: true },
      { field: 'team', filter: 'set', floatingFilter: true, enableRowGroup: true },
      { field: 'age', filter: 'number', dataType: 'number' },
      { field: 'id', pinned: 'right', width: 80 },
    ],
    rowSelection: { mode: 'multiple', checkboxes: true, headerCheckbox: true },
    globalSearch: true,
    find: true,
    pagination: true,
    paginationPageSize: 20,
    paginationPageSizeSelector: [20, 50],
    rowGroupPanelShow: 'always',
    masterDetail: true,
    detailCellRenderer: ({ data, eDetailPanel }) => {
      const p = document.createElement('p');
      p.textContent = 'Detail of ' + data.name;
      eDetailPanel.appendChild(p);
    },
    filterPanel: true,
    contextMenu: true,
    columnChooser: true,
    csvExport: true,
    cellSelection: true,
  });
} catch (e) {
  window.__failure = String(e);
}
</script></body></html>`;
  document.body.appendChild(frame);
  frames.push(frame);
  const win = frame.contentWindow as FrameWindow;
  await expect
    .poll(() => win.__api !== undefined || win.__failure !== undefined, { timeout: 10_000 })
    .toBe(true);
  return { win, doc: frame.contentDocument! };
}

function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`No element matches ${selector}`);
  return el;
}

describe('Trusted Types and img-src CSP', () => {
  it('renders and works with every string-to-HTML sink blocked', async () => {
    const { win, doc } = await loadFrame();
    // The premise: the policy is enforced in this frame
    expect(win.__sinkGuarded).toBe(true);
    expect(win.__failure).toBeUndefined();
    const api = win.__api!;

    await expect
      .poll(() => doc.querySelectorAll('.st-body-center .st-row').length)
      .toBeGreaterThan(0);
    expect(doc.querySelectorAll('.st-menu-btn').length).toBeGreaterThan(0);
    expect(doc.querySelectorAll('svg').length).toBeGreaterThan(0);
    // The stylesheet is applied in the frame
    const gridStyle = getComputedStyle(q(doc, '.st-grid'));
    expect(gridStyle.getPropertyValue('--st-bg').trim()).not.toBe('');
    expect(getComputedStyle(q(doc, '.st-sr-only')).position).toBe('absolute');

    const header = (colId: string) => q(doc, `.st-header-cell[data-st-col-id="${colId}"]`);
    const popover = () => q(doc, '.st-popover');

    // Text filter popover, then apply it
    q<HTMLButtonElement>(header('name'), '.st-filter-btn').click();
    const input = q<HTMLInputElement>(popover(), 'input.st-popover-input');
    input.value = 'Person 1';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    q<HTMLFormElement>(popover(), 'form').requestSubmit();
    await expect.poll(() => api.getFilterModel().name).toBeTruthy();
    api.setFilterModel({});

    // Set filter popover
    q<HTMLButtonElement>(header('team'), '.st-filter-btn').click();
    await expect
      .poll(() => popover().querySelectorAll('input[type="checkbox"]').length)
      .toBeGreaterThan(1);
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Column menu
    q<HTMLButtonElement>(header('age'), '.st-menu-btn').click();
    await expect
      .poll(() => popover().querySelectorAll('[role="menuitem"]').length)
      .toBeGreaterThan(0);
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Cell context menu
    const cell = q(doc, '.st-body-center .st-cell[data-st-col-id="name"]');
    cell.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 300,
        clientY: 200,
      }),
    );
    await expect
      .poll(() => doc.querySelectorAll('.st-context-menu [role="menuitem"]').length)
      .toBeGreaterThan(0);
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Detail row
    q<HTMLButtonElement>(doc, '.st-detail-toggle-btn').click();
    await expect.poll(() => doc.body.textContent).toContain('Detail of Person 1');

    // Paging and page size
    api.goToNextPage();
    await expect.poll(() => doc.body.textContent).toContain('Person 21');
    const pageSize = q<HTMLSelectElement>(doc, '.st-page-size-select');
    pageSize.value = '50';
    pageSize.dispatchEvent(new Event('change', { bubbles: true }));

    // Grouping (group bar chip), the search, the filter panel and the column chooser
    api.setRowGroupColumns(['team']);
    await expect.poll(() => doc.querySelectorAll('.st-group-chip').length).toBeGreaterThan(0);
    api.setRowGroupColumns([]);
    const search = q<HTMLInputElement>(doc, '.st-search-input');
    search.value = 'Person 7';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    // The filter panel toggles (a sidebar at this width, open from the start)
    const panelBtn = q<HTMLButtonElement>(doc, '.st-filter-panel-btn');
    const expanded = panelBtn.getAttribute('aria-expanded');
    panelBtn.click();
    await expect
      .poll(() => q(doc, '.st-filter-panel-btn').getAttribute('aria-expanded'))
      .not.toBe(expanded);
    q<HTMLButtonElement>(doc, '.st-filter-panel-btn').click();
    q<HTMLButtonElement>(doc, '.st-column-chooser-btn').click();
    await expect
      .poll(() => popover().querySelectorAll('input[type="checkbox"]').length)
      .toBeGreaterThan(0);
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // Tree data with the expand-all control
    api.updateOptions({
      treeData: true,
      getDataPath: (d: Record<string, unknown>) => d.path as string[],
      treeExpandAllControl: 'header',
      masterDetail: false,
      pagination: false,
    });
    q<HTMLButtonElement>(doc, '.st-tree-expand-all-btn').click();

    await new Promise((r) => setTimeout(r, 50));
    expect(win.__errors).toEqual([]);
    // Only the control's own assignment was reported: the listener works, the grid never
    // tripped the policy, and no image was blocked by img-src
    expect(win.__violations).toHaveLength(1);
    expect(win.__violations[0]).toContain('<b>x</b>');
  });
});
