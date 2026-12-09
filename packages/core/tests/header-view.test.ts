import { afterEach, describe, expect, it } from 'vitest';
import { createGrid } from '../src/index.js';

let hosts: HTMLElement[] = [];

function host(): HTMLDivElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  hosts.push(el);
  return el;
}

afterEach(() => {
  for (const el of hosts) el.remove();
  hosts = [];
});

describe('column resize', () => {
  it('stops resizing when the pointer is cancelled', () => {
    const el = host();
    const api = createGrid(el, { columnDefs: [{ field: 'a', width: 100 }], rowData: [{ a: 1 }] });
    const handle = el.querySelector('.st-resize-handle') as HTMLElement;
    const ev = (type: string, clientX: number) =>
      new MouseEvent(type, { clientX, bubbles: true, cancelable: true });
    handle.dispatchEvent(ev('pointerdown', 0));
    window.dispatchEvent(ev('pointercancel', 0));
    window.dispatchEvent(ev('pointermove', 80));
    window.dispatchEvent(ev('pointerup', 120));
    expect(api.getColumns().find((c) => c.colId === 'a')?.width).toBe(100);
    api.destroy();
  });
});
