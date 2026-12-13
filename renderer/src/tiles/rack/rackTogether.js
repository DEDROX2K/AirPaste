import { addTileToRack, canAttachTileToRack, normalizeCard } from "../../lib/workspace";
import { canMergeCard } from "../merge/model";
import { createRackCard } from "./model";

// Dropping one tile on another puts the two on a new rack, on the canvas and
// on Home's board alike (in place of the old merged groups, which are no
// longer made). Only loose tiles: not on a rack, in a pile or in a merged
// group, and not a rack themselves.
export function canRackTogether(drag, target) {
  const isLoose = (card) => canMergeCard(card) && canAttachTileToRack(card) && !card.mergeId;
  return Boolean(drag && target && drag.id !== target.id && isLoose(drag) && isLoose(target));
}

// The new rack holds the target then the dragged tile, centred where the
// target stood with its shelf at the target's bottom edge. Returns
// { cards, rackId } or null when the two can't go on a rack together.
export function rackTilesTogether(cards, dragId, targetId) {
  const drag = cards.find((card) => card.id === dragId);
  const target = cards.find((card) => card.id === targetId);
  if (!canRackTogether(drag, target)) return null;

  const rack = createRackCard(cards, { x: 0, y: 0, zoom: 1 }, null, {});
  let next = [...cards, rack];
  for (const tileId of [target.id, drag.id]) {
    const result = addTileToRack(next, tileId, rack.id);
    if (!result) return null;
    next = result.cards;
  }

  const filled = next.find((card) => card.id === rack.id);
  const x = target.x + (target.width / 2) - (filled.width / 2);
  const y = target.y + target.height - filled.height;
  next = next.map((card) => (card.id === rack.id ? normalizeCard({ ...card, x, y }) : card));
  return { cards: next, rackId: rack.id };
}
