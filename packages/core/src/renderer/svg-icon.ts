/**
 * The renderer's inline SVG icons, built with `createElementNS` rather than an HTML string,
 * so the grid writes to no HTML sink and runs under a Trusted Types CSP
 * (`require-trusted-types-for 'script'`).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

type SvgAttrs = Readonly<Record<string, string | number>>;

/** One shape inside an icon: its tag and attributes. */
export type SvgIconShape = readonly [tag: 'path' | 'circle', attrs: SvgAttrs];

/** An icon: the `<svg>` element's attributes and the shapes it holds. */
export interface SvgIconSpec {
  readonly attrs: SvgAttrs;
  readonly shapes: readonly SvgIconShape[];
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: SvgAttrs,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
}

/** A new `<svg>` element for `spec`; every call returns a fresh element. */
export function svgIcon(spec: SvgIconSpec): SVGSVGElement {
  const svg = svgElement('svg', spec.attrs);
  for (const [tag, attrs] of spec.shapes) svg.appendChild(svgElement(tag, attrs));
  return svg;
}

const dot = (cx: number, cy: number, r: number): SvgIconShape => [
  'circle',
  { cx, cy, r, fill: 'currentColor' },
];

export const SEARCH_ICON: SvgIconSpec = {
  attrs: { class: 'st-search-icon', viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': 'true' },
  shapes: [
    [
      'path',
      {
        d: 'M9 3.5a5.5 5.5 0 1 0 3.47 9.77l3.63 3.63a.75.75 0 1 0 1.06-1.06l-3.63-3.63A5.5 5.5 0 0 0 9 3.5ZM5 9a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z',
        fill: 'currentColor',
      },
    ],
  ],
};

export const FILTER_ICON: SvgIconSpec = {
  attrs: { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
  shapes: [
    [
      'path',
      {
        d: 'M2 3.25A.75.75 0 0 1 2.75 2.5h10.5a.75.75 0 0 1 .58 1.22L9.75 8.75v3.75a.75.75 0 0 1-1.15.63l-2-1.25a.75.75 0 0 1-.35-.63V8.75L2.17 3.72A.75.75 0 0 1 2 3.25Z',
        fill: 'currentColor',
      },
    ],
  ],
};

export const MENU_ICON: SvgIconSpec = {
  attrs: { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
  shapes: [dot(8, 3.5, 1.25), dot(8, 8, 1.25), dot(8, 12.5, 1.25)],
};

export const DRAG_ICON: SvgIconSpec = {
  attrs: { width: 12, height: 14, viewBox: '0 0 12 14', fill: 'none', 'aria-hidden': 'true' },
  shapes: [
    dot(4, 3, 1.2),
    dot(8, 3, 1.2),
    dot(4, 7, 1.2),
    dot(8, 7, 1.2),
    dot(4, 11, 1.2),
    dot(8, 11, 1.2),
  ],
};

export const CHEVRON_ICON: SvgIconSpec = {
  attrs: { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
  shapes: [
    [
      'path',
      {
        d: 'M6 3.75 10.25 8 6 12.25',
        stroke: 'currentColor',
        'stroke-width': 1.75,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
    ],
  ],
};

const stroked = (d: string): SvgIconShape => [
  'path',
  {
    d,
    stroke: 'currentColor',
    'stroke-width': 1.5,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  },
];

/** Two chevrons towards the left edge: collapse a panel on the left. */
export const COLLAPSE_ICON: SvgIconSpec = {
  attrs: { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
  shapes: [stroked('M7.5 4 3.5 8l4 4M12.5 4l-4 4 4 4')],
};

export const CALENDAR_ICON: SvgIconSpec = {
  attrs: { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
  shapes: [
    stroked(
      'M3 3.5h10a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1ZM2 7h12M5 2v3M11 2v3',
    ),
  ],
};
