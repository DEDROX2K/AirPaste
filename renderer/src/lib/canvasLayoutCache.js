// A small per-canvas sketch of where its tiles are (ids, positions, sizes,
// page names, viewport), kept in localStorage so a canvas tab can draw
// loading tiles in the right places the instant it opens, while the real
// file (often tens of MB of embedded images, on a cloud drive) is still
// being read. Written whenever a canvas loads or saves; purely a display
// hint, never used as canvas data.

const KEY_PREFIX = "airpaste:canvas-layout:v1:";
const INDEX_KEY = "airpaste:canvas-layout:v1:index";
const MAX_CANVASES = 60;
const MAX_TILES_PER_PAGE = 800;

function storage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function keyFor(filePath) {
  return `${KEY_PREFIX}${String(filePath ?? "").toLowerCase()}`;
}

function finite(value, fallback) {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : fallback;
}

function sketchPage(page) {
  const tiles = Array.isArray(page?.tiles) ? page.tiles : Array.isArray(page?.cards) ? page.cards : [];
  return {
    id: page?.id ?? "",
    name: page?.name ?? "",
    viewport: page?.viewport ?? null,
    tiles: tiles
      // Rack children are laid out inside their rack, not at their own x/y.
      .filter((tile) => tile && tile.id && !tile.parentRackId && Number.isFinite(tile.x) && Number.isFinite(tile.y))
      .slice(0, MAX_TILES_PER_PAGE)
      .map((tile) => [tile.id, finite(tile.x, 0), finite(tile.y, 0), finite(tile.width, 240), finite(tile.height, 160)]),
  };
}

function readIndex(store) {
  try {
    const parsed = JSON.parse(store.getItem(INDEX_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function rememberCanvasLayout(filePath, workspace) {
  const store = storage();
  if (!store || !filePath || !Array.isArray(workspace?.pages)) return;

  const key = keyFor(filePath);
  const sketch = {
    activePageId: workspace.activePageId ?? null,
    pages: workspace.pages.map(sketchPage),
  };

  try {
    store.setItem(key, JSON.stringify(sketch));
    const index = [key, ...readIndex(store).filter((entry) => entry !== key)];
    index.slice(MAX_CANVASES).forEach((stale) => store.removeItem(stale));
    store.setItem(INDEX_KEY, JSON.stringify(index.slice(0, MAX_CANVASES)));
  } catch {
    // Storage full or unavailable: the canvas just opens without loading
    // tiles, as it did before.
  }
}

// { activePageId, pages: [{ id, name, viewport, tiles: [{ id, x, y, width, height }] }] } or null.
export function recallCanvasLayout(filePath) {
  const store = storage();
  if (!store || !filePath) return null;

  try {
    const raw = store.getItem(keyFor(filePath));
    if (!raw) return null;
    const sketch = JSON.parse(raw);
    if (!Array.isArray(sketch?.pages) || sketch.pages.length === 0) return null;
    return {
      activePageId: sketch.activePageId ?? null,
      pages: sketch.pages.map((page) => ({
        id: page.id,
        name: page.name,
        viewport: page.viewport ?? null,
        tiles: (Array.isArray(page.tiles) ? page.tiles : []).map(([id, x, y, width, height]) => ({
          id, x, y, width, height,
        })),
      })),
    };
  } catch {
    return null;
  }
}
