# Tile System Rules

## Naming
- Everything on the canvas is a **tile**.
- Folders are **container tiles**.
- Node groups represent **systems or behaviors**, not random objects unless a real object tile is needed.
- Page links are **navigation tiles**.
- Specialized tiles should use explicit names: `game`, `3d-model`, `physics-item`, and similar.

## Architecture
- Every tile must be registered in the central tile registry.
- Shared frame, chrome, and common affordances belong in `TileShell`.
- Tile-specific rendering and behavior stay inside the tile's own module.
- Capabilities should drive behavior instead of scattered hardcoded conditionals.

## Data
- Every tile needs a stable `type`.
- Each tile should define a clear data shape or schema.
- Persist only durable tile state.
- Keep runtime-only state separate from saved state, especially for physics, live sims, and temporary UI.

## Text
- Any free-form note text (a tile's body) uses the shared note editor: `NoteTextEditor` / `NoteTextView`. Follow `docs/rules/text-editing-rules.md`. No per-tile textareas or contentEditables for note text.

## Interaction
- All tiles support drag and select by default.
- Hover, focus, press, and selection states should feel consistent across tiles.
- Container behaviors like folders, racks, and groups should be reusable primitives.

## States (hover, focus, selected, dragging, merge target)
- One shared layer draws every tile's states: "Standard tile states" at the end of `renderer/src/components/TilePolish.css`. Do not add per-tile hover/selected shadows, lifts (translate/scale) or rings.
- Resting tiles have no shadow. Hover fades in `.card::before` (`--tile-shadow-hover`); selected, dragging and editing fade in `.card::after` (`--tile-shadow-selected`). Each shadow is painted once; states only change opacity.
- To colour a tile's states, override `--tile-shadow-hover` / `--tile-shadow-selected` on its class. Use `--tile-radius` if the tile's corner differs from `--ap-tile-radius`.
- A selection ring is parked, off: give `--tile-ring-hover` / `--tile-ring-selected` a colour to bring it back. Tiles whose outline is not a rectangle draw their own ring from the same tokens and skip the box shadows.
- Corners are squircles app-wide (`design/shape.css`); radii come from `--ap-radius-xs/sm/md/lg/xl` in `design/tokens.css`.

## Resize handles
- One look for every resizable tile: a thin frame with a black dot on the left and right edges (`design/resizeHandles.css`). Render `<span class="ap-resize-frame" />` and handles with `ap-resize-handle ap-resize-handle--{w|e|nw|ne|sw|se}` inside the tile's positioned root; don't style handles per tile.
- The side dots (`w`/`e`, `dirY: 0`) change the width; an aspect-locked tile scales its height with it and stays vertically centred. Corners are invisible grab areas and keep working.
- Per tile, tune with `--ap-resize-gap`, `--ap-resize-radius` and `--ap-resize-top` (see the stylesheet).

## Icons
- Icons come from `components/ui/icons.jsx`: Kubai Icons (`kubai-icons-react`, MIT, https://icons.kubai.design), Two-tone style. Glyphs Two-tone lacks (plus, x, check, chevrons, hand...) use the Line set in its `line-duo` variant. To add one, import it by slug from `kubai-icons-react/duotone/icons/<slug>` (or `/line/icons/<slug>`) in `icons.jsx` and export it there. Don't import an icon package anywhere else.
- Icons animate when their button (the parent element, or the closest `[data-kubai-trigger]`) is hovered.
- The app talks through icons: every button and menu item gets an icon. Pair it with a short label when the icon alone could be misread; icon-only buttons need `aria-label` and `title`.

## Performance
- Heavy tiles such as 3D, game, and physics tiles must be lazy-loaded.
- Animations should pause when tiles are offscreen.
- Avoid unnecessary React re-renders during drag and gesture updates.
- Do not hide or remove tile images as a performance optimization path; degrade effects/motion first, never content.
- If visual style constraints require shadowless cards, enforce shadow removal without touching image visibility.