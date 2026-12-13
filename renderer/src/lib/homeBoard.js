import {
  CANVAS_FOLDER_CARD_SIZE,
  CANVAS_FOLDER_CARD_TYPE,
  RACK_CARD_TYPE,
  addTileToRack,
  getWorkspaceActivePage,
  normalizeCard,
  removeTileFromRack,
} from "./workspace";
import { createRackCard } from "../tiles/rack/model";
import { buildHomeEntries, canvasLayoutKey } from "./homeLayout";

// Home's Files view is a canvas (home/HomeBoard.jsx) holding one
// canvas-folder tile per canvas file in the workspace, plus any racks the
// user puts them on. This keeps that board in step with the files:
// - a new canvas gets a folder in the first free spot (row by row, with
//   room around it -- never packed tight);
// - a deleted canvas loses its folder (and its rack slot);
// - a renamed canvas's folder shows the new name.
// The first time, the board is laid out from Home's old order, and each old
// group becomes a real rack holding its canvases.
//
// It reads as a grid, not a free canvas: folders and racks flow into rows
// (layoutBoardGrid), in the order they sit -- so dropping a folder between
// two others moves it there and the rest reflow -- and the view only
// scrolls up and down (scaled to fit the columns, no sideways pan).

// Room above the first row for the tiles peeking out of its folders, clear
// of the soft fade at the board's top edge (HomeBoard.css).
const ORIGIN = Object.freeze({ x: 60, y: 110 });
const GAP_X = 96;
const GAP_Y = 120;
const COLUMNS = 4;
const STEP_X = CANVAS_FOLDER_CARD_SIZE.width + GAP_X;
const STEP_Y = CANVAS_FOLDER_CARD_SIZE.height + GAP_Y;
const MAX_SPOTS = 20000;
// A free spot keeps this much air around what's already there.
const CLEARANCE = 32;

function overlaps(a, b) {
  return a.x < b.x + b.width + CLEARANCE
    && b.x < a.x + a.width + CLEARANCE
    && a.y < b.y + b.height + CLEARANCE
    && b.y < a.y + a.height + CLEARANCE;
}

// First grid spot, row by row, where a width x height box touches nothing
// on the board (tiles on a rack are drawn by the rack, so they don't count).
export function findFreeBoardSpot(cards, width = CANVAS_FOLDER_CARD_SIZE.width, height = CANVAS_FOLDER_CARD_SIZE.height) {
  const placed = cards.filter((card) => !card.parentRackId);
  for (let index = 0; index < MAX_SPOTS; index += 1) {
    const box = {
      x: ORIGIN.x + (index % COLUMNS) * STEP_X,
      y: ORIGIN.y + Math.floor(index / COLUMNS) * STEP_Y,
      width,
      height,
    };
    if (!placed.some((card) => overlaps(box, card))) {
      return box;
    }
  }
  return { x: ORIGIN.x, y: ORIGIN.y, width, height };
}

function createFolderCard(item, position) {
  const timestamp = new Date().toISOString();
  return normalizeCard({
    id: `folder-${crypto.randomUUID()}`,
    type: CANVAS_FOLDER_CARD_TYPE,
    canvasKey: canvasLayoutKey(item),
    title: item.name ?? "",
    x: position.x,
    y: position.y,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
}

function placeFolder(cards, item) {
  return [...cards, createFolderCard(item, findFreeBoardSpot(cards))];
}

// A group from Home's old layout, as a rack holding its canvases' folders.
function placeRack(cards, group, items) {
  let next = cards;
  const folders = items.map((item) => createFolderCard(item, { x: 0, y: 0 }));
  next = [...next, ...folders];

  const rack = createRackCard(next, { x: 0, y: 0, zoom: 1 }, null, { title: group.name });
  next = [...next, rack];
  folders.forEach((folder) => {
    const result = addTileToRack(next, folder.id, rack.id);
    if (result) next = result.cards;
  });

  // Now it has its real size: put it in the first spot it fits.
  const filled = next.find((card) => card.id === rack.id);
  const others = next.filter((card) => card.id !== rack.id);
  const spot = findFreeBoardSpot(others, filled.width, filled.height);
  return next.map((card) => (card.id === rack.id ? normalizeCard({ ...card, x: spot.x, y: spot.y }) : card));
}

function removeFolder(cards, folder) {
  let next = cards;
  if (folder.parentRackId) {
    const result = removeTileFromRack(next, folder.id, folder.parentRackId);
    if (result) next = result.cards;
  }
  return next.filter((card) => card.id !== folder.id);
}

// Screen width per grid column (folder plus gap), like Home's old grid.
const SCREEN_COLUMN_PX = 290;

// The grid that fits a board this many screen px wide: 2 to 6 columns, and
// the zoom that makes exactly that many columns fill the width.
export function getBoardFit(width) {
  const safeWidth = Math.max(320, width || 0);
  const columns = Math.max(2, Math.min(6, Math.floor((safeWidth + 40) / SCREEN_COLUMN_PX)));
  const worldWidth = ORIGIN.x * 2 + columns * CANVAS_FOLDER_CARD_SIZE.width + (columns - 1) * GAP_X;
  return { columns, zoom: Math.round((safeWidth / worldWidth) * 10000) / 10000 };
}

// How many grid spaces a rack holding `count` folders takes: one for one,
// then one more for every two (2 and 3 take two, 4 and 5 take three...), so
// racked folders stay a fair size. Never wider than the grid.
export function getRackGridSpan(count, columns = COLUMNS) {
  const span = count <= 1 ? 1 : Math.ceil((count + 1) / 2);
  return Math.max(1, Math.min(columns, span));
}

// Width of `span` grid spaces, from the first one's left edge to the last
// one's right edge (no gap after).
function getSpanWidth(span) {
  return (span * STEP_X) - GAP_X;
}

// The scale a rack is drawn at on the board so it exactly fills its grid
// spaces (RackTile applies it; card.x / y stay its top-left corner).
function getRackBoardScale(card, columns) {
  const span = getRackGridSpan(card.tileIds?.length ?? 0, columns);
  const scale = getSpanWidth(span) / Math.max(1, card.width);
  return Math.round(Math.min(2, Math.max(0.3, scale)) * 10000) / 10000;
}

function isRack(card) {
  return card.type === RACK_CARD_TYPE;
}

// The on-board height of a folder or rack (a rack is drawn scaled).
function boardHeight(card) {
  return card.height * (isRack(card) ? (card.boardScale ?? 1) : 1);
}

// Folders and racks (not tiles on a rack) flowed into rows of `columns`,
// keeping the order they sit in: rows by where their bottoms are (a tall
// rack and the folders beside it share a row), left to right within a row.
// A folder takes one grid space; a rack takes getRackGridSpan spaces and is
// scaled to fill them exactly. Each row's items stand on the same baseline.
export function layoutBoardGrid(cards, columns) {
  const placed = cards.filter((card) => !card.parentRackId);
  if (placed.length === 0) return cards;

  // Racks first take the scale that fills their spaces.
  const scales = new Map();
  placed.filter(isRack).forEach((card) => scales.set(card.id, getRackBoardScale(card, columns)));

  const tolerance = CANVAS_FOLDER_CARD_SIZE.height / 2;
  const byBottom = [...placed].sort((a, b) => (a.y + boardHeight(a)) - (b.y + boardHeight(b)) || a.x - b.x);
  const rows = [];
  byBottom.forEach((card) => {
    const bottom = card.y + boardHeight(card);
    const row = rows[rows.length - 1];
    if (row && Math.abs(bottom - row.bottom) <= tolerance) {
      row.cards.push(card);
    } else {
      rows.push({ bottom, cards: [card] });
    }
  });
  const order = rows.flatMap((row) => row.cards.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id)));

  const positions = new Map();
  let line = [];
  let column = 0;
  let top = ORIGIN.y;
  const shownHeight = (card) => card.height * (scales.get(card.id) ?? 1);
  const flush = () => {
    if (line.length === 0) return;
    const height = Math.max(...line.map((entry) => shownHeight(entry.card)));
    line.forEach((entry) => {
      positions.set(entry.card.id, {
        x: ORIGIN.x + entry.column * STEP_X,
        y: top + height - shownHeight(entry.card),
      });
    });
    top += height + GAP_Y;
    line = [];
    column = 0;
  };
  order.forEach((card) => {
    const span = isRack(card)
      ? getRackGridSpan(card.tileIds?.length ?? 0, columns)
      : Math.min(columns, Math.max(1, Math.ceil((card.width + GAP_X) / STEP_X)));
    if (column > 0 && column + span > columns) flush();
    line.push({ card, column });
    column += span;
  });
  flush();

  let moved = false;
  const next = cards.map((card) => {
    const spot = positions.get(card.id);
    if (!spot) return card;
    const scale = scales.get(card.id);
    const scaleChanged = scale !== undefined && Math.abs(scale - (card.boardScale ?? 1)) > 0.0001;
    if (!scaleChanged && Math.abs(spot.x - card.x) < 0.5 && Math.abs(spot.y - card.y) < 0.5) return card;
    moved = true;
    return normalizeCard({ ...card, x: spot.x, y: spot.y, ...(scale !== undefined ? { boardScale: scale } : {}) });
  });
  return moved ? next : cards;
}

// The bottom of what's on the board, in board px (where scrolling stops).
export function getBoardContentBottom(cards) {
  let bottom = 0;
  (cards ?? []).forEach((card) => {
    if (!card.parentRackId) bottom = Math.max(bottom, card.y + boardHeight(card));
  });
  return bottom + ORIGIN.y;
}

// The board's view: fitted zoom, no sideways pan, never above the top.
function normalizeBoardViewport(viewport, zoom) {
  const y = Number.isFinite(viewport?.y) ? Math.min(0, viewport.y) : 0;
  return { x: 0, y, zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1 };
}

// The board with its folders matched to `canvases` (Home's canvas items),
// laid out as a grid of `columns`, or null when nothing needs to change.
// `layout` is Home's old layout (order + groups), only read the first time.
export function reconcileHomeBoard(workspace, canvases, layout = null, options = {}) {
  if (!workspace || !Array.isArray(canvases)) return null;

  const page = getWorkspaceActivePage(workspace);
  const itemByKey = new Map();
  canvases.forEach((item) => {
    const key = canvasLayoutKey(item);
    if (key && !itemByKey.has(key)) itemByKey.set(key, item);
  });

  let cards = Array.isArray(page.cards) ? page.cards : [];
  let changed = false;
  const shown = new Set();

  cards
    .filter((card) => card.type === CANVAS_FOLDER_CARD_TYPE)
    .forEach((folder) => {
      const item = itemByKey.get(folder.canvasKey);
      if (!item || shown.has(folder.canvasKey)) {
        cards = removeFolder(cards, folder);
        changed = true;
        return;
      }
      shown.add(folder.canvasKey);
      if (item.name && folder.title !== item.name) {
        cards = cards.map((card) => (card.id === folder.id ? normalizeCard({ ...card, title: item.name }) : card));
        changed = true;
      }
    });

  const missing = [...itemByKey.values()].filter((item) => !shown.has(canvasLayoutKey(item)));
  const seeded = workspace.airpaste?.homeBoardSeeded === true;

  if (!seeded) {
    const entries = buildHomeEntries(missing, {
      order: Array.isArray(layout?.order) ? layout.order : [],
      groups: Array.isArray(layout?.groups) ? layout.groups : [],
    });
    entries.forEach((entry) => {
      cards = entry.type === "group"
        ? placeRack(cards, entry.group, entry.items)
        : placeFolder(cards, entry.item);
    });
    changed = true;
  } else if (missing.length > 0) {
    missing.forEach((item) => {
      cards = placeFolder(cards, item);
    });
    changed = true;
  }

  const columns = Number.isFinite(options.columns) ? Math.max(1, options.columns) : COLUMNS;
  const gridded = layoutBoardGrid(cards, columns);
  if (gridded !== cards) {
    cards = gridded;
    changed = true;
  }

  const viewport = normalizeBoardViewport(page.viewport, options.zoom);
  const viewportChanged = viewport.x !== page.viewport?.x
    || viewport.y !== page.viewport?.y
    || Math.abs(viewport.zoom - (page.viewport?.zoom ?? 0)) > 0.0005;

  if (!changed && !viewportChanged) return null;

  return {
    ...workspace,
    airpaste: { ...(workspace.airpaste ?? {}), homeBoardSeeded: true },
    pages: workspace.pages.map((candidate) => (
      candidate.id === page.id ? { ...candidate, cards, viewport: viewportChanged ? viewport : candidate.viewport } : candidate
    )),
  };
}
