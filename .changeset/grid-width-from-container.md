---
"@stramien/core": minor
---

The grid takes its width from its container (`contain: inline-size`), so it narrows in flex rows and `1fr` grid tracks; a container sized by its content needs a width. Columns fit again when the room for them changes while the grid keeps its width. Each body row is one element that holds its pinned cells in sticky segments (`.st-row-pinned-left`, `.st-row-pinned-right`) instead of one element per zone, so the grid's ARIA structure passes axe's `aria-required-children` check, also with pinned columns, row selection, row numbers, master-detail and row grouping. `GridModule` without a row type fits grids of every row type.
