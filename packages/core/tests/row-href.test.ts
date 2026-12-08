import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGrid, type GridApi, type GridOptions } from '../src/index.js';
import { isSafeImageUrl, isSafeNavigationUrl } from '../src/values/url-safety.js';

// getRowHref URLs reach an <a href> and window.open, so the grid only uses safe ones:
// relative, http(s), mailto, tel and the schemes in allowedUrlSchemes.

type Row = { id: number; name: string; url: string };

let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
  vi.restoreAllMocks();
});

function setup(urls: string[], options: Partial<GridOptions<Row>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  const api: GridApi<Row> = createGrid<Row>(el, {
    columnDefs: [{ field: 'name' }, { field: 'url' }],
    rowData: urls.map((url, i) => ({ id: i + 1, name: `row ${i + 1}`, url })),
    getRowId: ({ data }) => String(data.id),
    getRowHref: ({ data }) => data.url,
    ...options,
  });
  const cell = (id: number, col: string) =>
    el.querySelector<HTMLElement>(`.st-row[data-st-row-id="${id}"] [data-st-col-id="${col}"]`)!;
  const link = (id: number) => cell(id, 'name').querySelector<HTMLAnchorElement>('a.st-row-link');
  return { el, api, cell, link };
}

describe('getRowHref URL safety', () => {
  it('renders no link for a javascript: URL', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { link, el } = setup(['javascript:alert(1)', 'https://x.test/']);
    expect(link(1)).toBeNull();
    expect(link(2)?.getAttribute('href')).toBe('https://x.test/');
    const hrefs = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs.some((h) => h?.toLowerCase().includes('javascript'))).toBe(false);
  });

  it('rejects disguised javascript: URLs', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { link } = setup([
      ' JavaScript:alert(1)',
      '\u0001javascript:alert(1)',
      'java\tscript:alert(1)',
      'jav\nascript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<script>alert(1)</script>',
    ]);
    for (let id = 1; id <= 6; id++) expect(link(id)).toBeNull();
  });

  it('does not open a rejected URL on Ctrl/Cmd-click, middle-click or Enter', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { cell } = setup(['javascript:alert(1)']);
    cell(1, 'url').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    cell(1, 'url').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    const c = cell(1, 'name');
    c.focus();
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps relative, http(s), mailto and tel URLs', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const urls = [
      '/devices/1',
      'devices/2',
      '?id=3',
      '#row-4',
      '//cdn.test/5',
      'http://x.test/6',
      'HTTPS://x.test/7',
      'mailto:a@b.test',
      'tel:+31201234567',
    ];
    const { link } = setup(urls);
    for (const [i, url] of urls.entries()) expect(link(i + 1)?.getAttribute('href')).toBe(url);
    expect(warn).not.toHaveBeenCalled();
  });

  it('rejects other schemes unless allowedUrlSchemes lists them', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const blocked = setup(['myapp://item/1']);
    expect(blocked.link(1)).toBeNull();

    const allowed = setup(['myapp://item/1', 'MyApp:item/2', 'javascript:alert(1)'], {
      allowedUrlSchemes: ['MYAPP'],
    });
    expect(allowed.link(1)?.getAttribute('href')).toBe('myapp://item/1');
    expect(allowed.link(2)?.getAttribute('href')).toBe('MyApp:item/2');
    expect(allowed.link(3)).toBeNull();
    allowed.cell(1, 'url').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    expect(open).toHaveBeenLastCalledWith('myapp://item/1', '_blank', 'noopener');
  });

  it('accepts schemes written with a trailing colon', () => {
    const { link } = setup(['myapp://item/1'], { allowedUrlSchemes: ['myapp:'] });
    expect(link(1)?.getAttribute('href')).toBe('myapp://item/1');
  });

  it('applies allowedUrlSchemes set through updateOptions', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, link } = setup(['myapp://item/1']);
    expect(link(1)).toBeNull();
    api.updateOptions({ allowedUrlSchemes: ['myapp'] });
    expect(link(1)?.getAttribute('href')).toBe('myapp://item/1');
    api.updateOptions({ allowedUrlSchemes: undefined });
    expect(link(1)).toBeNull();
  });

  it('warns once per grid about rejected URLs', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = setup(['javascript:alert(1)', 'vbscript:x']);
    api.refreshCells({ force: true });
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes('getRowHref'));
    expect(calls).toHaveLength(1);
    expect(String(calls[0]![0])).toContain('allowedUrlSchemes');
  });
});

describe('url-safety helpers', () => {
  it('isSafeNavigationUrl allows relative, http(s), mailto, tel and listed schemes', () => {
    for (const url of ['/a', 'a/b', '', '//x.test', 'https://x.test', 'mailto:a@b', 'tel:1']) {
      expect(isSafeNavigationUrl(url)).toBe(true);
    }
    for (const url of ['javascript:x', ' javascript:x', 'data:text/html,x', 'myapp:x']) {
      expect(isSafeNavigationUrl(url)).toBe(false);
    }
    expect(isSafeNavigationUrl('myapp:x', ['MyApp:'])).toBe(true);
    expect(isSafeNavigationUrl('javascript:x', ['myapp'])).toBe(false);
  });

  it('isSafeImageUrl allows relative, http(s) and data:image URLs only', () => {
    for (const url of ['/a.png', 'https://x.test/a.png', 'data:image/png;base64,AA']) {
      expect(isSafeImageUrl(url)).toBe(true);
    }
    for (const url of ['javascript:x', 'data:text/html,x', 'mailto:a@b', '\u0001javascript:x']) {
      expect(isSafeImageUrl(url)).toBe(false);
    }
  });
});
