---
"@stramien/core": minor
---

The grid takes its width from its container (`contain: inline-size`), so it narrows in flex rows and `1fr` grid tracks; a container sized by its content needs a width. Columns fit again when the room for them changes while the grid keeps its width. The grid's ARIA structure passes axe's `aria-required-children` check again. `GridModule` without a row type fits grids of every row type.
