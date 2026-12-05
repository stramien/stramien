# Theming, CSS Layers & Accessibility

## Importing Styles

Import the base stylesheet once in your app entry point:

```ts
import '@stramien/core/styles.css';
```

All built-in styles live inside two CSS cascade layers:

```css
@layer stramien.base, stramien.theme;
```

Because unlayered author CSS always takes precedence over `@layer` rules, any custom classes or overrides in your app CSS work cleanly without `!important`.

---

## Light, Dark & Compact Modes

Set `theme` and `density` via options/props/inputs or imperatively via `api.setTheme(...)` and `api.setDensity(...)`:

- **`theme`**: `'auto'` (default — follows OS `prefers-color-scheme`), `'light'`, `'dark'`, or `'inherit'` (follows the `color-scheme` of the page, see below)
- **`density`**: `'default'` (`40px` rows) or `'compact'` (`30px` rows, tighter padding)

```html
<!-- Angular -->
<stramien-grid [rowData]="rows()" [columnDefs]="cols" theme="dark" density="compact" />
```

```tsx
// React
<StramienGrid rowData={rows} columnDefs={cols} theme="dark" density="compact" />
```

---

### Following your app's own light/dark switch

Apps with their own theme toggle usually set `color-scheme` on `<html>` (or on a wrapper) when they switch. With `theme: 'inherit'` the grid follows that, not the operating system:

```css
html[data-theme="dark"] { color-scheme: dark; }
html[data-theme="light"] { color-scheme: light; }
```

```tsx
<StramienGrid rowData={rows} columnDefs={cols} theme="inherit" />
```

To match your app's colours too, point the tokens at your own variables in unlayered CSS (see below), for example `.st-grid { --st-bg: var(--app-bg); --st-accent: var(--app-accent); }`. Per-profile values work the same way: `[data-theme="ocean"] .st-grid { … }`.

## Using Stramien with Tailwind CSS (or another CSS reset)

Tailwind's preflight resets buttons, inputs and borders inside `@layer base`. Cascade layers rank by the order they are first declared, not by selector specificity, so when that layer is declared after Stramien's, preflight wins and the grid's buttons and inputs lose their borders and padding. Declare the order once, before both stylesheets:

```css
/* app.css */
@layer theme, base, stramien, components, utilities;
@import "tailwindcss";
@import "@stramien/core/styles.css";
```

Stramien's layers (`stramien.base`, `stramien.theme`) then sit above Tailwind's reset but below its utilities, so utility classes on your own elements still win. The same applies to any reset or design system that uses cascade layers.

### Tailwind CSS 3 and other resets outside a layer

Tailwind 3's preflight, normalize.css and most hand-written resets are not in a cascade layer. CSS outside a layer beats CSS in any layer, whatever the order, so declaring a layer order doesn't help. Import `@stramien/core/reset-guard.css` right after the reset instead:

```css
/* app.css (Tailwind 3) */
@import "tailwindcss/base";
@import "@stramien/core/reset-guard.css";
@import "tailwindcss/components";
@import "tailwindcss/utilities";
```

```ts
// main.ts
import '@stramien/core/styles.css';
import './app.css';
```

The guard rolls the grid's own elements (the root and everything with an `st-` class) back to the grid's styles, so the reset no longer reaches them. What you render inside cells keeps the reset. The guard has the specificity of one class, so your own CSS, utility classes and `cellClass` after it still win. If your CSS uses `@tailwind base;` directives, switch to the three imports above: CSS `@import` has to come before other rules, so the guard can't go between the directives.

## CSS Custom Properties

Override any `--st-*` token on `.st-grid` (or a wrapper class) to match your brand palette. Light/dark pairs resolve automatically via CSS `light-dark()` with a `@media (prefers-color-scheme: dark)` fallback.

### Color Tokens

| Token | Light Default | Dark Default | Usage |
| --- | --- | --- | --- |
| `--st-bg-light` / `--st-bg-dark` | `#ffffff` | `#11161f` | Grid outer background |
| `--st-surface-light` / `--st-surface-dark` | `#f8fafc` | `#18202c` | Header, toolbar, footer, and detail panel surface |
| `--st-surface-elevated-light` / `--st-surface-elevated-dark` | `#ffffff` | `#1f2937` | Popovers, inputs, and buttons |
| `--st-row-odd-light` / `--st-row-odd-dark` | `#ffffff` | `#11161f` | Odd row background |
| `--st-row-even-light` / `--st-row-even-dark` | `#fafbfc` | `#141a24` | Even row background |
| `--st-row-hover-light` / `--st-row-hover-dark` | `#f1f5f9` | `#1e293b` | Row hover highlight |
| `--st-row-selected-light` / `--st-row-selected-dark` | `#eff6ff` | `#172554` | Selected row background |
| `--st-row-selected-hover-light` / `--st-row-selected-hover-dark` | `#dbeafe` | `#1e3a8a` | Selected + hovered row background |
| `--st-border-light` / `--st-border-dark` | `#e2e8f0` | `#2a3444` | Cell and row borders |
| `--st-border-strong-light` / `--st-border-strong-dark` | `#cbd5e1` | `#3b475c` | Pinned zone dividers and inputs |
| `--st-text-primary-light` / `--st-text-primary-dark` | `#0f172a` | `#f1f5f9` | Primary cell & header text |
| `--st-text-secondary-light` / `--st-text-secondary-dark` | `#475569` | `#94a3b8` | Muted labels, group headers, icons |
| `--st-accent-light` / `--st-accent-dark` | `#2563eb` | `#60a5fa` | Focus rings, active sort/filter, checkboxes |
| `--st-accent-subtle-light` / `--st-accent-subtle-dark` | `rgba(37, 99, 235, 0.12)` | `rgba(96, 165, 250, 0.18)` | Active pill/badge tint |

### Typography & Sizing Tokens

| Token | Default | Description |
| --- | --- | --- |
| `--st-font-family` | unset (inherits the page font) | Grid font. Set it to use a different font than the host page. |
| `--st-font-size` | `13.5px` | Cell text size |
| `--st-header-font-size` | `12.5px` | Header text size |
| `--st-row-height` | `40px` | Default row height (`30px` in compact, `44px` in comfortable density). Virtual scrolling reads the effective value, so overriding it in a theme is safe. |
| `--st-header-height` | `42px` | Leaf header row height |
| `--st-floating-filter-height` | `36px` | Floating filter row height |
| `--st-cell-padding-x` | `12px` | Horizontal cell padding |
| `--st-border-radius` | `10px` | Outer grid border radius |
| `--st-focus-ring` | `2px solid var(--st-accent)` | Keyboard focus outline |
| `--st-header-group-font-size` | `11px` | Column group header text size |
| `--st-header-group-text-transform` | `uppercase` | Column group header case; `none` keeps the header names as written |
| `--st-header-group-letter-spacing` | `0.04em` | Column group header letter spacing |
| `--st-detail-label-text-transform` | `uppercase` | Labels of the default detail panel |
| `--st-detail-label-letter-spacing` | `0.03em` | Letter spacing of those labels |

### Row backgrounds from data

To color rows by their data (overdue, archived, mine), give them a class with `getRowClass` or `rowClassRules`, and set the row tokens in that class rather than `background`. Hover and selected rows then keep their own colors:

```css
.row-overdue {
  --st-row-odd: color-mix(in srgb, var(--st-danger) 8%, var(--st-surface-elevated));
  --st-row-even: color-mix(in srgb, var(--st-danger) 11%, var(--st-surface-elevated));
}
```

The semantic tokens (`--st-danger`, `--st-warning`, `--st-success`, `--st-info`) follow the light or dark theme, so the tint works in both.

## Custom Brand Example

Because `@stramien/core/styles.css` lives inside `@layer stramien.base, stramien.theme`, unlayered CSS rules in your app override any `--st-*` token or structural selector cleanly without `!important`. When forcing a light or dark scheme on a custom theme wrapper, pair `color-scheme` with explicit `background-color`, `color`, and `accent-color` declarations on `.st-grid` so inherited color properties re-resolve cleanly:

```css
.my-brand-grid .st-grid {
  color-scheme: only dark;
  --st-bg: #12101d;
  --st-surface: #1a162b;
  --st-row-odd: #12101d;
  --st-row-even: #161324;
  --st-row-hover: #241e3b;
  --st-border-color: #2c2545;
  --st-text-primary: #f4f1fc;
  --st-text-secondary: #a89ec8;
  --st-accent: #a855f7;
  --st-border-radius: 14px;
  background-color: var(--st-bg);
  color: var(--st-text-primary);
  accent-color: var(--st-accent);
}
```

See the four live playgrounds (`Nordic Teal`, `Blueprint`, `Trading Desk`, and `Midnight Plum` in the Theme switcher) for complete light and dark custom theme examples—including custom row heights scoped with `:not([data-st-density="compact"])`, vertical cell hairlines, and monospace numeric columns.

---

## Responsive & Touch Support

- **Automatic pinned-column collapse (`responsivePinning`):** On narrow viewports where pinned columns would leave less than `220px` for the scrollable center zone, left/right pinned columns temporarily fold into the center scroll area so every column remains reachable. Widening the container restores pinning automatically via `ResizeObserver` without altering saved column state. Opt out with `responsivePinning: false` or tune `responsivePinning: { minCenterWidth: 260 }`.
- **Narrow grids (`.st-narrow`, 600px or less):** The grid adds the `st-narrow` class to its root when it is 600px wide or less, which switches to a compact toolbar, full-width search box, wrapped toolbar controls, tighter pagination and tighter detail panel padding. Target `.st-grid.st-narrow` to adjust the narrow layout. (A CSS container query is not used, because the inline-size containment it needs would collapse the grid to zero width inside shrink-to-fit parents.)
- **Touch devices (`@media (hover: none)`):** Column header filter and menu buttons remain visible and tappable without requiring pointer hover, and popovers clamp to `min(300px, calc(100vw - 24px))`.

---

## Keyboard Shortcuts & Accessibility

Stramien implements the WAI-ARIA `grid` pattern (`role="grid"`, `row`, `columnheader`, `gridcell`, `aria-rowcount`, `aria-colcount`, `aria-sort`, `aria-selected`, `aria-expanded`, and roving `tabindex`).

| Shortcut | Action |
| --- | --- |
| `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` | Move cell focus across body rows and header row |
| `Home` / `End` | Jump to first / last column in the current row |
| `Cmd/Ctrl + Home` / `Cmd/Ctrl + End` | Jump to first cell / last cell of the displayed rows |
| `PageUp` / `PageDown` | Navigate to previous / next page (when paginated) |
| `Space` | Toggle row selection (hold `Shift` for range select) |
| `Enter` / `F2` / Double-click | Start inline editing on an editable cell |
| `Enter` / `Tab` / `Shift + Tab` (while editing) | Commit edit (and move to next/previous editable cell on `Tab`) |
| `Escape` (while editing) | Cancel edit and restore original value |
| `Escape` (in Global Search) | Clear search query |
| `Cmd/Ctrl + C` | Copy selected rows (or focused cell) as TSV to clipboard |
| `Cmd/Ctrl + Z` | Undo last cell edit |
| `Cmd/Ctrl + Shift + Z` / `Ctrl + Y` | Redo undone cell edit |
| `Shift + Click` on column header | Multi-column sort |
| Column menu → Move Left / Move Right | Move the column one place (the new position is announced) |
| `Escape` (while dragging a column) | Cancel the move |
