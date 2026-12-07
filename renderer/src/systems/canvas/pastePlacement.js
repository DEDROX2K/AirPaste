// Where a pasted item lands: a random spot inside an invisible zone in the
// middle of the view, so repeated pastes scatter instead of piling up on the
// exact centre. The zone is the visible world rect inset by ZONE_INSET of its
// size on every side; the item's own half-size is kept inside it, so it never
// lands half off-screen. When the item is bigger than the zone, it centres.

export const PASTE_ZONE_INSET = 0.18;

export function getPasteZone(visibleRect, inset = PASTE_ZONE_INSET) {
  if (!visibleRect) {
    return null;
  }

  const width = visibleRect.right - visibleRect.left;
  const height = visibleRect.bottom - visibleRect.top;

  if (!(width > 0) || !(height > 0)) {
    return null;
  }

  return {
    left: visibleRect.left + width * inset,
    top: visibleRect.top + height * inset,
    right: visibleRect.right - width * inset,
    bottom: visibleRect.bottom - height * inset,
  };
}

function pickAxis(min, max, half, random) {
  const lo = min + half;
  const hi = max - half;

  if (hi <= lo) {
    return (min + max) / 2;
  }

  return lo + (hi - lo) * random();
}

// Returns the world point the item's centre should go to.
export function pickPastePoint(visibleRect, size = {}, random = Math.random, inset = PASTE_ZONE_INSET) {
  const zone = getPasteZone(visibleRect, inset);

  if (!zone) {
    return null;
  }

  const halfW = Math.max(0, Number(size.width) || 0) / 2;
  const halfH = Math.max(0, Number(size.height) || 0) / 2;

  return {
    x: Math.round(pickAxis(zone.left, zone.right, halfW, random)),
    y: Math.round(pickAxis(zone.top, zone.bottom, halfH, random)),
  };
}
