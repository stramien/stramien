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

describe('horizontal scroll sync', () => {
  it('does not yank bodyCenterEl backwards when hScroll echoes a previous scrollLeft', () => {
    const el = host();
    const api = createGrid(el, {
      columnDefs: [
        { field: 'a', width: 300 },
        { field: 'b', width: 300 },
        { field: 'c', width: 300 },
      ],
      rowData: [{ a: 1, b: 2, c: 3 }],
    });

    const bodyCenter = el.querySelector('.st-body-center') as HTMLDivElement;
    const hScroll = el.querySelector('.st-hscroll-viewport') as HTMLDivElement;
    const hScrollRoot = el.querySelector('.st-hscroll') as HTMLDivElement;
    const headerCenter = el.querySelector('.st-header-root .st-zone-center') as HTMLDivElement;
    hScrollRoot.hidden = false;

    // Frame 1: user swipes bodyCenter to 50px
    bodyCenter.scrollLeft = 50;
    bodyCenter.dispatchEvent(new Event('scroll'));
    expect(hScroll.scrollLeft).toBe(50);
    expect(headerCenter.scrollLeft).toBe(50);

    // Frame 2: finger already moved bodyCenter to 120px when hScroll's delayed event from 50px fires
    bodyCenter.scrollLeft = 120;
    hScroll.dispatchEvent(new Event('scroll'));

    // Must NOT yank bodyCenter back to 50px!
    expect(bodyCenter.scrollLeft).toBe(120);

    // Frame 2 body scroll syncs cleanly to 120px
    bodyCenter.dispatchEvent(new Event('scroll'));
    expect(hScroll.scrollLeft).toBe(120);
    expect(headerCenter.scrollLeft).toBe(120);

    // User grabbing the bottom scrollbar directly still scrolls the body
    hScroll.dispatchEvent(new Event('pointerdown'));
    hScroll.scrollLeft = 200;
    hScroll.dispatchEvent(new Event('scroll'));
    expect(bodyCenter.scrollLeft).toBe(200);
    expect(headerCenter.scrollLeft).toBe(200);

    api.destroy();
  });
});
