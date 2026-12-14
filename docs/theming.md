# Theming, CSS layers & accessibility

## Importing styles

Import the base stylesheet once in your app entry point:

```ts
import '@stramien/core/styles.css';
```

All built-in styles live inside two CSS cascade layers:

```css
@layer stramien.base, stramien.theme;
```

Because unlayered author CSS always takes precedence over `@layer` rules, any custom classes or overrides in your app CSS work cleanly without `!important`.

### Overriding the grid's few `!important` rules

A handful of grid rules use `!important`: the card pictures (to beat the inline size of the image column), the invalid editor's border (to beat the editor's focus border), the print palette (to beat app themes) and a few structural rules such as `[hidden]` and the drag cursor. For `!important` the layer order is reversed: an `!important` inside a layer beats an `!important` outside any layer. Where such a value is meant to be themed it reads a token, so set the token instead:

- `--st-card-image-size` (default `76px`): the picture of a list card (`cardLayout`, `layout: 'list'`).
- `--st-danger`: the border of an editor with an invalid value.
- The `-light` tokens: the print palette (see [Printing](#printing)).

For anything else, put your overrides in a layer of your own that comes before Stramien's. Declare the order before the grid's stylesheet is imported, because a layer's place is fixed where it first appears:

```css
/* app.css, imported before @stramien/core/styles.css */
@layer my-overrides, stramien;

@layer my-overrides {
  .st-grid.st-row-dragging-active {
    cursor: move !important;
  }
}
```

Normal declarations in `my-overrides` lose to Stramien's (an earlier layer is weaker), so use this layer only for the `!important` ones.

---

## Light, dark & compact modes

Set `theme` and `density` via options/props/inputs or imperatively via `api.setTheme(...)` and `api.setDensity(...)`:

- **`theme`**: `'auto'` (default, follows the OS through `prefers-color-scheme`), `'light'`, `'dark'`, or `'inherit'` (follows the `color-scheme` of the page, see below)
- **`density`**: `'default'` (`40px` rows), `'compact'` (`30px` rows, smaller text, tighter padding) or `'comfortable'` (`44px` rows, larger text, more padding)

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

The guard rolls the grid's own elements (the root and everything with an `st-` class) back to the grid's styles, so the reset no longer reaches them. Charts from `@stramien/charts` are guarded the same way, also outside a grid: the chart root, the chart panel and their `st-` elements. What you render inside cells keeps the reset. The guard has the specificity of one class, so your own CSS, utility classes and `cellClass` after it still win. If your CSS uses `@tailwind base;` directives, switch to the three imports above: CSS `@import` has to come before other rules, so the guard can't go between the directives.

## Content Security Policy

The grid works under a strict Content Security Policy, with nothing loosened for it:

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self';
  require-trusted-types-for 'script'
```

- **`style-src`**: load the stylesheets (`@stramien/core/styles.css`, `@stramien/core/reset-guard.css`, `@stramien/charts/styles.css`) as files, through your bundler or a `<link>`, so `style-src 'self'` covers them. The inline styles the grid sets at runtime (column widths, row positions, pinned offsets) go through the CSSOM (`element.style`), which CSP does not block, so `'unsafe-inline'` is not needed.
- **`img-src`**: the stylesheets load no images. The select chevron and the checkbox check and dash are drawn with CSS gradients and clip paths, not `data:` URLs, so `img-src` needs neither `data:` nor any other source for the grid. Images you show in cells (image columns, your own renderers) follow your policy as usual.
- **`script-src`**: the grid uses no `eval`, `new Function` or inline scripts.
- **Trusted Types**: the grid and the charts build their DOM with `createElement`, `textContent` and `replaceChildren`, never by assigning HTML strings, so they run under `require-trusted-types-for 'script'` without a policy. A string returned by a `cellRenderer` is shown as text, not parsed as HTML.

Three things outside the core grid need more than the policy above:

- **Chart PNG export** (`exportPng`) draws the chart's SVG into a canvas through a `blob:` URL, so it needs `img-src 'self' blob:`. SVG and CSV export only download a file and need nothing.
- **Angular** adds the `<stramien-grid>` component's few host styles as a `<style>` element, like every Angular component. Give Angular your nonce (`ngCspNonce` on the root element or the `CSP_NONCE` provider) as its CSP guide describes.
- **Server-side rendering**: the React and Vue wrappers set a `style` on their own wrapper element. In the browser that goes through the CSSOM, but server-rendered HTML carries it as a `style` attribute, which a policy without `'unsafe-inline'` (or a `style-src-attr` that allows it) ignores.

## CSS custom properties

Override any `--st-*` token on `.st-grid` or a descendant selector such as `.my-wrapper .st-grid` to match your brand palette. The grid declares every token that has a default on `.st-grid` itself, so a value set for one of those on `:root`, `body` or the wrapper element does not reach it. Light/dark pairs resolve automatically via CSS `light-dark()` with a `@media (prefers-color-scheme: dark)` fallback.

Colours come in pairs. `--st-accent-light` and `--st-accent-dark` hold the two values, and the grid resolves them into `--st-accent`, which is the token the components read. Set the pair to change a colour for each theme, or the resolved token for one colour in both. Two resolved tokens have a different name than their pair: `--st-border-light` / `--st-border-dark` resolve into `--st-border-color`, and `--st-shadow-light` / `--st-shadow-dark` into `--st-shadow-color`.

### Color tokens

| Token | Light Default | Dark Default | Usage |
| --- | --- | --- | --- |
| `--st-bg-light` / `--st-bg-dark` | `#ffffff` | `#11161f` | Grid outer background |
| `--st-surface-light` / `--st-surface-dark` | `#f8fafc` | `#18202c` | Header, toolbar, footer, and detail panel surface |
| `--st-surface-elevated-light` / `--st-surface-elevated-dark` | `#ffffff` | `#1f2937` | Popovers, menus, and (through `--st-control-bg`) buttons and chips |
| `--st-row-odd-light` / `--st-row-odd-dark` | `#ffffff` | `#11161f` | Odd row background |
| `--st-row-even-light` / `--st-row-even-dark` | `#fafbfc` | `#141a24` | Even row background |
| `--st-row-hover-light` / `--st-row-hover-dark` | `#f1f5f9` | `#1e293b` | Row hover highlight |
| `--st-row-selected-light` / `--st-row-selected-dark` | `#eff6ff` | `#172554` | Selected row background |
| `--st-row-selected-hover-light` / `--st-row-selected-hover-dark` | `#dbeafe` | `#1d3178` | Selected + hovered row background |
| `--st-border-light` / `--st-border-dark` | `#e2e8f0` | `#2a3444` | Cell and row borders |
| `--st-border-strong-light` / `--st-border-strong-dark` | `#cbd5e1` | `#3b475c` | Pinned zone dividers and inputs |
| `--st-text-primary-light` / `--st-text-primary-dark` | `#0f172a` | `#f1f5f9` | Primary cell & header text |
| `--st-text-secondary-light` / `--st-text-secondary-dark` | `#475569` | `#94a3b8` | Muted labels, group headers, icons, unchecked checkbox edges |
| `--st-accent-light` / `--st-accent-dark` | `#2563eb` | `#60a5fa` | Focus rings, active sort/filter, checked checkboxes |
| `--st-accent-subtle-light` / `--st-accent-subtle-dark` | `rgba(37, 99, 235, 0.12)` | `rgba(96, 165, 250, 0.18)` | Active pill/badge tint |
| `--st-on-accent-light` / `--st-on-accent-dark` | `#ffffff` | `#0b1220` | Text on a solid accent fill (primary buttons, solid primary action buttons) |
| `--st-on-danger-light` / `--st-on-danger-dark` | `#ffffff` | `#0b1220` | Text on a solid danger fill (solid danger action buttons, the editor's error tooltip) |
| `--st-success-light` / `--st-success-dark` | `#166534` | `#4ade80` | Success badges, true booleans, the "up" flash |
| `--st-info-light` / `--st-info-dark` | `#1e40af` | `#a5cdfd` | Info badges |
| `--st-warning-light` / `--st-warning-dark` | `#92400e` | `#fbbf24` | Warning badges |
| `--st-danger-light` / `--st-danger-dark` | `#991b1b` | `#fdb4b4` | Danger badges, invalid editors, the "down" flash, danger actions |
| `--st-purple-light` / `--st-purple-dark` | `#6d28d9` | `#ddc0fe` | Purple badges |
| `--st-rating-color-light` / `--st-rating-color-dark` | `#b45309` | `#f59e0b` | Filled rating stars |
| `--st-shadow-light` / `--st-shadow-dark` | `rgba(15, 23, 42, 0.1)` | `rgba(0, 0, 0, 0.45)` | Popover, menu and drawer shadows and the pinned column edge, through `--st-shadow-color` |
| `--st-scrollbar-thumb-light` / `--st-scrollbar-thumb-dark` | `#64748b` | `#7c8ea6` | Scrollbar thumb of the body and the horizontal scrollbar |
| `--st-scrollbar-track` | `transparent` | `transparent` | Scrollbar track (one value for both themes) |

Each pair resolves to the token without the suffix (`--st-accent`, `--st-on-accent`, `--st-danger` and so on), except `--st-border-color` and `--st-shadow-color` as described above. With the defaults, badge text reaches at least 4.5:1 on every row state, including a selected row under the mouse, and so does text on solid fills in both themes. In dark mode the accent and danger fills are light, so the text on them is dark. If you change `--st-accent` or `--st-danger`, check the text on it and set `--st-on-accent` or `--st-on-danger` to match.

Checkboxes (the selection column, editable checkbox cells, the filter panel and the set lists in popovers) are drawn by the theme rather than the browser: an unchecked box is a transparent square with a `--st-text-secondary` edge, a checked or indeterminate box is filled with `--st-accent` and its check or dash is drawn in `--st-on-accent`.

| Token | Default | Usage |
| --- | --- | --- |
| `--st-control-bg` | `var(--st-surface-elevated)` | Fill of toolbar buttons, group chips, page buttons and popover buttons. It follows the elevated surface, so in dark mode buttons sit raised above the toolbar while inputs stay on `--st-bg`. |
| `--st-accent-text` | `color-mix(in srgb, var(--st-accent) 80%, var(--st-text-primary))` | Accent text on the `--st-accent-subtle` tint: the multi-sort order bubble, the floating filter summary chip, pressed toolbar and layout buttons and the checked option in a select. It follows `--st-accent`, moved a fifth of the way to the text colour, so it reaches 4.5:1 on the tint in both themes. |
| `--st-find-active` / `--st-find-active-text` | unset (`#ea580c` / `#0f172a`) | The active find match |
| `--st-find-ring` | unset (`--st-find-active` mixed 20% toward `--st-text-primary`) | Ring around the cell of the active find match. The default reaches 3:1 on every row state in both themes. |
| `--st-find-match` / `--st-find-match-text` | unset (`#fde68a` / `#0f172a`) | Other find matches |
| `--st-range-bg` / `--st-range-border` | unset (`--st-accent-subtle` / `--st-accent`) | Selected cell range fill and outline, and the fill handle |
| `--st-active-cell-ring` | unset (`1px solid var(--st-accent)`) | Outline of the active cell (`.st-cell-active`) when it does not have keyboard focus. Keyboard focus draws `--st-focus-ring` instead. |
| `--st-scrim-color` | unset (`rgba(15, 23, 42, 0.4)`) | Tint over the rest of the grid while the narrow filter drawer is open (`.st-filter-scrim`). One value for both themes. |

### Typography & sizing tokens

| Token | Default | Description |
| --- | --- | --- |
| `--st-font-family` | unset (inherits the page font) | Grid font. Set it to use a different font than the host page. |
| `--st-font-size` | `13.5px` | Cell text size (`12.5px` in compact, `14px` in comfortable density) |
| `--st-header-font-size` | `12.5px` | Header text size |
| `--st-ui-font-size` | `calc(var(--st-font-size) - 0.5px)` | Toolbar, popover, menu, filter panel and pager text. It follows `--st-font-size`, so density and a themed cell size move it too; set it to size that text on its own. In-cell renderers (badges, bars, ratings, action buttons) size in `em` from the cell text. |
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
| `--st-card-image-size` | unset (`76px`) | Picture size in a list card (`cardLayout`, `layout: 'list'`) |

The grid sets a few `--st-*` properties inline on its own elements, from options or measurements, so a stylesheet cannot change them: `--st-tree-indent` (from `treeIndentPx`), `--st-gallery-image-height` (from `galleryLayout.imageHeight`), and `--st-tree-level`, `--st-gallery-cols`, `--st-card-height`, `--st-card-lines`, `--st-rating-fill`, `--st-sticky-top`, `--st-sticky-inset` and `--st-header-stack-height`. Change the option instead.

### Row backgrounds from data

To color rows by their data (overdue, archived, mine), give them a class with `getRowClass` or `rowClassRules`, and set the row tokens in that class rather than `background`. Hover and selected rows then keep their own colors:

```css
.row-overdue {
  --st-row-odd: color-mix(in srgb, var(--st-danger) 8%, var(--st-surface-elevated));
  --st-row-even: color-mix(in srgb, var(--st-danger) 11%, var(--st-surface-elevated));
}
```

The semantic tokens (`--st-danger`, `--st-warning`, `--st-success`, `--st-info`) follow the light or dark theme, so the tint works in both.

### Cell, menu, editor and status classes

These classes come from the grid and are styled from the tokens above, so a theme that sets the tokens restyles them too. Target them in your own CSS for anything more.

| Class or attribute | What it is | Default look |
| --- | --- | --- |
| `.st-cell-active` | The body cell where typing, paste and Delete act, after a click as well as after keyboard moves | A `--st-active-cell-ring` outline inside the cell, except while the cell is being edited. With keyboard focus it gets the thicker `--st-focus-ring`. Inside a selected range it is the range's active (focused) cell and has the `--st-bg` background: the anchor after a mouse drag, the moving end after Shift+Arrow. |
| `.st-cell-context-target` | The cell a context menu was opened on, while the menu is open | `--st-focus-ring` outline and an `--st-accent-subtle` tint |
| `[role="menuitemradio"][aria-checked="true"]`, `[role="menuitemcheckbox"][aria-checked="true"]` | The current choice in a menu (pin side, aggregation) | Accent text and a ✓ at the end of the line. The check is text, so forced colors keeps it, and screen readers skip it because `aria-checked` already gives the state. |
| `.st-menu-item-label`, `.st-menu-item-note` | A column menu item's label, and the reason a disabled item can't be used | The note is a second line in `--st-text-secondary`. In a disabled item only the label and check are dimmed, so the note stays readable. |
| `.st-menu-list` | A menu's list of items. The context menu focuses it when no item can take focus | `--st-focus-ring` on keyboard focus |
| `.st-large-editor-footer`, `.st-large-editor-hint`, `.st-large-editor-counter` | The line under the `largeText` editor: which key saves, and the character count when `maxLength` is set | `--st-text-secondary` text, the counter at the end of the line |
| `.st-filter-scrim` | The layer behind the narrow filter drawer. A tap on it closes the drawer | `--st-scrim-color`, between the sticky header and the drawer |
| `.st-filter-panel-footer`, `.st-filter-panel-footer-clear`, `.st-filter-panel-show` | The drawer's footer with Clear All and Show rows. Hidden in sidebar mode | `--st-surface`, at the bottom of the drawer. Show rows is a primary button (`--st-accent` / `--st-on-accent`). |
| `.st-status-strip` | The strip between the rows and the pager that holds the selection summary (`cellSelectionSummary`) | `--st-surface`, one line tall even when no cells are selected, so the rows don't move as the summary comes and goes |
| `.st-range-summary`, `.st-range-summary-item`, `-label`, `-value` | Sum, Avg, Min, Max and Count of the selected cells, in the strip | Labels in `--st-text-secondary`, values in semibold with tabular figures |

A part the grid hides carries the `hidden` attribute, and the grid's `.st-grid [hidden] { display: none !important }` rule keeps it hidden whatever `display` your CSS gives the class.

## Custom brand example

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

The four demos have two light and two dark custom themes (`Nordic Teal`, `Blueprint`, `Trading Desk` and `Midnight Plum` in the theme menu). Their CSS, in `apps/demo-vanilla/src/styles.css`, includes row heights scoped with `:not([data-st-density="compact"])`, vertical cell hairlines, and monospace numeric columns.

## Printing

Printing a page with a grid prints the rows the grid has rendered: the rows in view plus a few above and below, not every row of a long or paginated grid. Use CSV or Excel export (`exportDataAsCsv`, `exportDataAsExcel`, or the toolbar's export buttons) for the full data. In print:

- the toolbar, pagination, horizontal scrollbar, header filter and menu buttons, resize handles, loading bar, status strip (selection summary) and filter drawer scrim are left out, and so are the active-cell and context-menu outlines;
- the grid and its body grow to their rows instead of clipping them to the scroll box, starting at the first rendered row. This also lifts the `maxHeight` cap of `heightMode: 'content'`;
- the light palette is used, also with `theme: 'dark'` or a dark app theme, because browsers leave out background colours when printing. The values come from the `-light` tokens (`--st-text-primary-light` and so on), so set those to style the printout.

The grid's container is yours: if it has a fixed height, give it `height: auto` in your own `@media print` block. An expanded detail row (`masterDetail`) keeps the position it had on screen, so in a grid scrolled down from the top it can print out of place; scroll the grid to the top before printing.

## Right-to-left languages

Right-to-left layouts (`dir="rtl"`) are not supported yet. Most spacing uses logical properties (`padding-inline-start`, `inset-inline-end`, `text-align: start`), but horizontal scrolling, pinned columns, column resizing and the drag indicators assume left to right.

---

## Responsive & touch support

- **Pinned columns on narrow screens (`responsivePinning`):** When pinned columns would leave less than `220px` for the scrolling center, they move into the scrolling area for as long as the grid is that narrow, so every column can still be reached. When the grid widens again (watched with `ResizeObserver`), the columns are pinned again; the saved column state does not change. Turn it off with `responsivePinning: false` or tune `responsivePinning: { minCenterWidth: 260 }`.
- **Narrow grids (`.st-narrow`, 600px or less):** The grid adds the `st-narrow` class to its root when it is 600px wide or less, which switches to a compact toolbar, full-width search box, wrapped toolbar controls, tighter pagination, tighter detail panel padding, and a group/pivot bar that stays on one row and scrolls sideways instead of wrapping each zone onto its own line. Target `.st-grid.st-narrow` to adjust the narrow layout.
- **Width from the container:** `.st-grid` sets `contain: inline-size`, so the columns never hold its container open: in a flex row or a `1fr` grid track the grid narrows with the window. A container that takes its width from its content (a `<dialog>`, an inline-block, an absolutely positioned box) needs a `width`, or the grid collapses to its border. See [Column widths](./guides.md#15-column-widths).
- **Touch devices (`@media (hover: none)`):** Column header filter and menu buttons stay visible, so they can be tapped without hovering. They sit in the header's flex row next to the label, so a long label ends in an ellipsis before the icons and the sort indicator stays visible. In a column narrower than 120px (the renderer marks its header cell `.st-header-narrow`) the filter button folds into the column menu, which has Filter… and Clear Filter, and the multi-sort badge is left out, so the label keeps room; the menu button then takes the filter button's accent colours while the column is filtered. Popovers clamp to `min(300px, calc(100vw - 24px))`.
- **Header layout:** The sort indicator (`.st-sort-indicator`) and multi-sort badge (`.st-sort-order`) follow the header label; in right-aligned headers they come before it, so the label lines up with the values. On hover-capable devices the filter and menu buttons (`.st-header-actions`) are hidden and take no room until the header is hovered or focused, the column is filtered, or one of the buttons has its popover open (it then carries `aria-expanded="true"`); then they join the flex row as on touch screens.
- **Touch targets (`@media (pointer: coarse)`):** Search, find, floating-filter, popover, page-size and cell-editor inputs use 16px text, so iOS Safari does not zoom the page when one is focused. The find, pager and filter drawer close buttons, the popover action buttons and those inputs are at least 40px tall, and the floating filter row grows to fit them. Header filter and menu buttons are 28px with a gap between them, the selection and checkbox-cell checkboxes (`.st-checkbox`) keep their look but take taps in an invisible 28px square around them, and the fill handle's invisible 28px square grows inward from the cell corner. The rules set `min-height`/`min-width`, so a theme that wants other sizes on touch overrides them inside its own `@media (pointer: coarse)` block.

---

## Keyboard shortcuts & accessibility

Stramien implements the WAI-ARIA `grid` pattern (`role="grid"`, or `treegrid` with tree data or row grouping, `row`, `columnheader`, `gridcell`, `aria-rowcount`, `aria-colcount`, `aria-sort`, `aria-selected`, `aria-expanded`), with one roving tab stop for the header row and one for the body; the arrow keys move within them. Row checkboxes, detail toggles and the header's sort, filter, menu, select-all and expand-all controls are not tab stops of their own: the keys in the table below reach them. The inputs of the floating filter row are still ordinary tab stops.

A column header's accessible name is its `headerName` alone (the field or column id when the header is empty); its filter and menu buttons keep their own labels. The floating filter row is a grid row of its own, counted in `aria-rowcount`. Rows carry `aria-selected` only when `rowSelection` is set, and the grid gets `aria-multiselectable="true"` with `rowSelection: 'multiple'` or `cellSelection`. Each body row is one element that holds all its cells, pinned ones included: the pinned cells sit in sticky segments at its ends (`.st-row-pinned-left`, `.st-row-pinned-right`), with the scrolling cells between them (`.st-row-center`). An open detail panel is a row with one cell.

Every focusable part of the grid (cells, headers, buttons, menu items, inputs, selects and checkboxes) shows the `--st-focus-ring` outline on keyboard focus. In forced colors mode (Windows high contrast) the focus outlines take the system colors, selected rows get a `Highlight` outline because their background is painted away, and checkboxes fall back to the native control. So do the selects that draw their own chevron (the CSS gradients would be painted away too); where the browser shows the branded picker, its text icon stays.

| Shortcut | Action |
| --- | --- |
| `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` | Move focus across body cells and header cells |
| `Enter` / `Space` on a header cell | Sort a sortable column (hold `Shift` to add it to the sort) |
| `Alt + ArrowDown` on a header cell (or one of its buttons) | Open the column menu: sort, filter, move, pin, size, hide and group, as far as the column allows, plus **Expand All** / **Collapse All** on the tree column when `treeExpandAllControl` puts its chevron in the header |
| `Escape` or `Tab` in a menu (column menu, group bar aggregation menu); `Escape`, or `Tab` / `Shift + Tab` past its last / first control, in the filter, the column chooser or the group bar's add menu | Close it and put focus back on the button or header cell it was opened from. Focus moving elsewhere in the page also closes it, and stays where it went |
| `Alt + ArrowLeft` / `Alt + ArrowRight` on a header cell | Make a resizable column 10px narrower / wider (50px with `Shift`), within its `minWidth` and `maxWidth`; screen readers hear the new width |
| `Space` / `Enter` on the selection column header | Toggle select-all |
| `Enter` / `Space` on a detail-chevron cell | Open or close the row's detail panel |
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
