// Resizing a pasted / dropped image tile (the link tile with
// contentKind "image"). The picture keeps its proportions: the handles change
// the width and the height follows.

export const IMAGE_TILE_MIN_WIDTH = 48;
export const IMAGE_TILE_MAX_WIDTH = 6000;

// Handle directions: dirX -1 / 1 is the left / right edge, dirY -1 / 1 the
// top / bottom edge, 0 a side handle.
export const IMAGE_RESIZE_HANDLES = Object.freeze([
  { key: "nw", dirX: -1, dirY: -1 },
  { key: "ne", dirX: 1, dirY: -1 },
  { key: "sw", dirX: -1, dirY: 1 },
  { key: "se", dirX: 1, dirY: 1 },
  { key: "w", dirX: -1, dirY: 0 },
  { key: "e", dirX: 1, dirY: 0 },
]);

// width / height of the picture: its recorded ratio, else the tile's own.
export function getImageTileRatio(card) {
  if (Number.isFinite(card?.mediaAspectRatio) && card.mediaAspectRatio > 0) {
    return card.mediaAspectRatio;
  }

  return card?.width > 0 && card?.height > 0 ? card.width / card.height : 1;
}

// The tile's box after dragging `handle` by (dx, dy) canvas px from `start`
// ({ x, y, width, height }). A corner follows whichever of the two drags
// asks for the bigger change; the opposite corner / edge stays put (a side
// handle keeps the tile centred vertically).
export function getImageResizeBox(start, handle, dx, dy, ratio) {
  const fromX = start.width + (handle.dirX * dx);
  const fromY = handle.dirY === 0 ? fromX : (start.height + (handle.dirY * dy)) * ratio;
  const asked = Math.abs(fromX - start.width) >= Math.abs(fromY - start.width) ? fromX : fromY;
  const width = Math.round(Math.min(IMAGE_TILE_MAX_WIDTH, Math.max(IMAGE_TILE_MIN_WIDTH, asked)));
  const height = Math.max(1, Math.round(width / ratio));

  return {
    width,
    height,
    x: handle.dirX < 0 ? start.x + (start.width - width) : start.x,
    y: handle.dirY < 0 ? start.y + (start.height - height)
      : handle.dirY === 0 ? Math.round(start.y + ((start.height - height) / 2)) : start.y,
  };
}
