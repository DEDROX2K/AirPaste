import { useEffect, useState, useSyncExternalStore } from "react";
import { desktop } from "./desktop";

// Real screenshots of tiles, for Home. While a canvas is open, tiles that sit
// fully in view, uncovered, idle and sharp enough are captured exactly as
// they're drawn (main/ipc/assets.js captureTileShot) into
// .airpaste/previews/tile-shots/<tileId>.jpg. Home shows the screenshot
// wherever it shows that tile, and falls back to the drawn face for tiles
// that haven't been captured yet.
//
// A shot belongs to one canvas: it is stored under the canvas + tile id, since
// tile ids repeat across canvases (a duplicated canvas, pasted tiles) and one
// canvas's shot would otherwise show up as another's. Shots taken before that
// were stored under the bare tile id; they are still used when the tile
// hasn't been edited since (shotFor), until the canvas retakes them.
//
// Each shot records a signature of the tile's content (not its position), so
// a tile is captured again after it changes, or when it's seen much larger
// than its last capture.

const IDLE_MS = 1400;
const PASS_GAP_MS = 160;
const SHOTS_PER_PASS = 4;
const MIN_SCALE = 0.55;
const MIN_SCREEN_WIDTH = 110;
const RECAPTURE_SCALE_GAIN = 1.3;

const IGNORED_KEYS = new Set([
  "x", "y", "zIndex", "updatedAt", "createdAt", "stack", "rackIndex", "parentRackId",
  "status", "previewStatus", "previewDiagnostics", "lastOpenedAt",
]);

function hashString(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

// What the tile looks like, as a short string: everything but where it sits.
export function tileSignature(card) {
  if (!card || typeof card !== "object") return "";
  try {
    const json = JSON.stringify(card, (key, value) => (IGNORED_KEYS.has(key) ? undefined : value));
    return `${hashString(json)}${json.length.toString(36)}`;
  } catch {
    return "";
  }
}

// ---- Shot cache: { [folderPath::tileId]: shot | null }, shared app-wide ----

const shots = new Map();
const listeners = new Set();
let revision = 0;
const pending = new Map();
let flushTimer = 0;

function shotKey(folderPath, tileId) {
  return `${folderPath}::${tileId}`;
}

// The id a canvas's shot of a tile is stored under.
export function scopedShotId(canvasFilePath, tileId) {
  const canvas = String(canvasFilePath ?? "").replace(/\\/g, "/").toLowerCase();
  return `${hashString(canvas)}-${tileId}`;
}

// Shot taken before shots were per canvas: only trusted while the tile
// hasn't changed since (its edit time is not after the capture).
function isStaleLegacyShot(card, shot) {
  const edited = Date.parse(card?.updatedAt ?? "");
  const captured = Date.parse(shot?.capturedAt ?? "");
  return !Number.isFinite(captured) || (Number.isFinite(edited) && edited > captured + 1000);
}

// A tile's shot on its canvas: undefined while unknown, null if none.
function shotFor(folderPath, canvasFilePath, card) {
  if (!folderPath || !card?.id) return null;
  const scoped = shots.get(shotKey(folderPath, scopedShotId(canvasFilePath, card.id)));
  if (scoped) return scoped;
  const legacy = shots.get(shotKey(folderPath, card.id));
  if (scoped === undefined || legacy === undefined) return undefined;
  return legacy && !isStaleLegacyShot(card, legacy) ? legacy : null;
}

function notify() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

function flush() {
  flushTimer = 0;
  const batches = new Map();
  pending.forEach((folderPath, key) => {
    const tileId = key.slice(folderPath.length + 2);
    if (!batches.has(folderPath)) batches.set(folderPath, []);
    batches.get(folderPath).push(tileId);
  });
  pending.clear();

  batches.forEach((ids, folderPath) => {
    desktop.workspace.getTileShots(folderPath, ids)
      .then((result) => {
        ids.forEach((id) => shots.set(shotKey(folderPath, id), result?.[id] ?? null));
        notify();
      })
      .catch(() => {
        ids.forEach((id) => shots.set(shotKey(folderPath, id), null));
        notify();
      });
  });
}

// Asks for these tiles' shots (batched); they land in the cache.
export function requestTileShots(folderPath, tileIds) {
  if (!folderPath) return;
  tileIds.forEach((tileId) => {
    const key = shotKey(folderPath, tileId);
    if (!tileId || shots.has(key) || pending.has(key)) return;
    pending.set(key, folderPath);
  });
  if (pending.size && !flushTimer) {
    flushTimer = window.setTimeout(flush, 30);
  }
}

export function peekTileShot(folderPath, canvasFilePath, card) {
  return shotFor(folderPath, canvasFilePath, card);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The saved screenshot for a tile: undefined while unknown, null if none.
export function useTileShot(folderPath, canvasFilePath, card) {
  useSyncExternalStore(subscribe, () => revision);
  const tileId = card?.id;
  useEffect(() => {
    if (folderPath && tileId) requestTileShots(folderPath, [scopedShotId(canvasFilePath, tileId), tileId]);
  }, [folderPath, canvasFilePath, tileId]);
  return shotFor(folderPath, canvasFilePath, card);
}

// Whether every one of these tiles' shots is known yet (for lists that
// filter on having a shot).
export function useTileShotsReady(folderPath, canvasFilePath, tileIds) {
  const [, setTick] = useState(0);
  useSyncExternalStore(subscribe, () => revision);
  useEffect(() => {
    if (folderPath && tileIds?.length) {
      requestTileShots(folderPath, tileIds.flatMap((id) => [scopedShotId(canvasFilePath, id), id]));
    }
    setTick((tick) => tick + 1);
  }, [folderPath, canvasFilePath, tileIds]);
  if (!folderPath || !tileIds) return false;
  return tileIds.every((id) => (
    shots.has(shotKey(folderPath, scopedShotId(canvasFilePath, id))) && shots.has(shotKey(folderPath, id))
  ));
}

// ---- Capture, on the open canvas ----

const BUSY_SELECTOR = [
  ".card__image-reveal--loading",
  ".card__link-loading",
  ".card__video-loading",
  ".canvas__tile-placeholder",
  "[aria-busy='true']",
].join(",");

function findTileElement(tileId) {
  return document.querySelector(`[data-tether-tile="${CSS.escape(tileId)}"]`)?.querySelector("article.card") ?? null;
}

// A finite animation still playing (a pop-in, a move); endless ones (loading
// loops) don't count.
function isAnimating(node) {
  if (!node || typeof node.getAnimations !== "function") return false;
  return node.getAnimations().some((animation) => (
    animation.playState === "running"
    && Number.isFinite(animation.effect?.getComputedTiming?.().endTime ?? Infinity)
  ));
}

function isSettled(element) {
  // The pop-in plays on the tile's wrapper, not on the tile itself.
  if (isAnimating(element.closest("[data-tether-tile]"))) return false;
  if (element.dataset.tileState && element.dataset.tileState !== "passive") return false;
  if (element.classList.contains("card--simplified")) return false;
  if (element.dataset.previewTier === "thumbnail") return false;
  if (element.querySelector(BUSY_SELECTOR)) return false;
  if (typeof element.getAnimations === "function") {
    const moving = element.getAnimations({ subtree: true }).some((animation) => (
      animation.playState === "running"
      && Number.isFinite(animation.effect?.getComputedTiming?.().endTime ?? Infinity)
    ));
    if (moving) return false;
  }
  return true;
}

function isUncovered(element, rect) {
  const inset = Math.min(8, rect.width / 6, rect.height / 6);
  const points = [
    [rect.left + rect.width / 2, rect.top + rect.height / 2],
    [rect.left + inset, rect.top + inset],
    [rect.right - inset, rect.top + inset],
    [rect.left + inset, rect.bottom - inset],
    [rect.right - inset, rect.bottom - inset],
  ];
  return points.every(([x, y]) => {
    const top = document.elementFromPoint(x, y);
    return Boolean(top) && (top === element || element.contains(top));
  });
}

function cornerRadius(element) {
  const read = (node) => (node ? parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0 : 0);
  return read(element) || read(element.firstElementChild);
}

// The shot to take of this tile right now, or null.
function planShot(card, folderPath, canvasFilePath) {
  const element = findTileElement(card.id);
  if (!element || !isSettled(element)) return null;

  const rect = element.getBoundingClientRect();
  if (rect.width < MIN_SCREEN_WIDTH || rect.height < 24) return null;
  if (rect.left < 0 || rect.top < 0 || rect.right > window.innerWidth || rect.bottom > window.innerHeight) return null;

  // The layout box (offsetWidth/Height) ignores transforms, so it gives the
  // zoom, and a rotated tile shows up as a box of a different shape (its
  // screen box would take in the canvas round it).
  const layoutWidth = element.offsetWidth;
  const layoutHeight = element.offsetHeight;
  if (!layoutWidth || !layoutHeight) return null;
  const scale = rect.width / layoutWidth;
  if (scale < MIN_SCALE) return null;
  if (Math.abs(rect.height - layoutHeight * scale) > Math.max(3, rect.height * 0.04)) return null;

  const sig = tileSignature(card);
  const known = shots.get(shotKey(folderPath, scopedShotId(canvasFilePath, card.id)));
  if (known === undefined) return null;
  if (known && known.sig === sig && scale < (known.scale || 0) * RECAPTURE_SCALE_GAIN) return null;
  if (!isUncovered(element, rect)) return null;

  return {
    element,
    rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    meta: {
      sig,
      scale,
      radius: cornerRadius(element) / rect.width,
      aspect: rect.width / rect.height,
    },
  };
}

// Captures the open canvas's tiles in the background. `cards` are the tiles
// rendered on the canvas (root tiles); `subscribeViewportTransform` resets
// the idle wait whenever the view moves.
export function useTileShotCapture({ enabled, folderPath, canvasFilePath, cards, subscribeViewportTransform }) {
  useEffect(() => {
    if (!enabled || !folderPath || !Array.isArray(cards) || cards.length === 0 || typeof window === "undefined") {
      return undefined;
    }
    if (!window.airpaste?.captureTileShot) {
      return undefined;
    }

    const candidates = cards.filter((card) => card?.id && !card.stack?.id && !card.parentRackId);
    requestTileShots(folderPath, candidates.map((card) => scopedShotId(canvasFilePath, card.id)));

    let timer = 0;
    let cancelled = false;
    let running = false;

    const schedule = (delay = IDLE_MS) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(runPass, delay);
    };

    async function runPass() {
      if (cancelled || running || sweeping) return;
      if (document.visibilityState !== "visible" || !document.hasFocus()) {
        schedule(IDLE_MS * 2);
        return;
      }

      running = true;
      let taken = 0;
      try {
        for (const card of candidates) {
          if (cancelled || taken >= SHOTS_PER_PASS) break;
          const plan = planShot(card, folderPath, canvasFilePath);
          if (!plan) continue;
          const shotId = scopedShotId(canvasFilePath, card.id);
          const result = await desktop.workspace.captureTileShot(folderPath, shotId, plan.rect, plan.meta);
          if (cancelled) return;
          if (result?.saved && result.shot) {
            shots.set(shotKey(folderPath, shotId), result.shot);
            notify();
          }
          taken += 1;
          await new Promise((resolve) => { window.setTimeout(resolve, PASS_GAP_MS); });
        }
      } finally {
        running = false;
      }

      // More may be waiting; keep going while the view stays still.
      if (!cancelled && taken >= SHOTS_PER_PASS) schedule(IDLE_MS);
    }

    const onActivity = () => schedule();
    const unsubscribe = typeof subscribeViewportTransform === "function" ? subscribeViewportTransform(onActivity) : null;
    window.addEventListener("pointerdown", onActivity, true);
    window.addEventListener("keydown", onActivity, true);
    window.addEventListener("wheel", onActivity, { capture: true, passive: true });
    schedule();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsubscribe?.();
      window.removeEventListener("pointerdown", onActivity, true);
      window.removeEventListener("keydown", onActivity, true);
      window.removeEventListener("wheel", onActivity, { capture: true });
    };
  }, [cards, enabled, folderPath, canvasFilePath, subscribeViewportTransform]);
}

// ---- Sweep: shots of tiles that haven't been seen ----

let sweeping = false;
const SWEEP_SETTLE_MS = 650;
const SWEEP_MAX_MS = 120000;
const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// Takes shots of this canvas's tiles that have none yet (or whose content
// changed) by moving the view to each in turn, capturing everything that's
// then in view, and putting the view back. `entries` are the canvas's tile
// layout entries ({ tile, rect }); `canvas` the canvas system. Reports
// { done, total } through onProgress; stops when isCancelled() says so.
export async function sweepTileShots({ folderPath, canvasFilePath, entries, canvas, onProgress, isCancelled }) {
  if (sweeping || !folderPath || !window.airpaste?.captureTileShot) return { captured: 0, total: 0 };
  sweeping = true;
  const original = canvas.getViewportSnapshot();
  let captured = 0;
  let total = 0;
  try {
    const wanted = entries.filter((entry) => entry.tile?.id && !entry.tile.stack?.id && !entry.tile.parentRackId);
    requestTileShots(folderPath, wanted.map((entry) => scopedShotId(canvasFilePath, entry.tile.id)));
    await wait(250);

    const needsShot = (entry) => {
      const known = shots.get(shotKey(folderPath, scopedShotId(canvasFilePath, entry.tile.id)));
      return known === undefined ? false : !known || known.sig !== tileSignature(entry.tile);
    };
    let todo = wanted.filter(needsShot);
    total = todo.length;
    const started = Date.now();

    while (todo.length > 0 && !isCancelled() && Date.now() - started < SWEEP_MAX_MS) {
      const target = todo[0];
      const box = canvas.getContainerRectSnapshot();
      const width = Math.max(1, target.rect.right - target.rect.left);
      const height = Math.max(1, target.rect.bottom - target.rect.top);
      const zoom = Math.min(1, (box.width * 0.7) / width, (box.height * 0.7) / height);
      const centerX = (target.rect.left + target.rect.right) / 2;
      const centerY = (target.rect.top + target.rect.bottom) / 2;
      canvas.setViewportImmediate({ x: box.width / 2 - centerX * zoom, y: box.height / 2 - centerY * zoom, zoom });

      let remaining = todo;
      for (let attempt = 0; attempt < 2 && remaining.includes(target) && !isCancelled(); attempt += 1) {
        await wait(SWEEP_SETTLE_MS);
        for (const entry of [...remaining]) {
          if (isCancelled()) break;
          const plan = planShot(entry.tile, folderPath, canvasFilePath);
          if (!plan) continue;
          const shotId = scopedShotId(canvasFilePath, entry.tile.id);
          const result = await desktop.workspace.captureTileShot(folderPath, shotId, plan.rect, plan.meta);
          if (result?.saved && result.shot) {
            shots.set(shotKey(folderPath, shotId), result.shot);
            notify();
            captured += 1;
          }
          remaining = remaining.filter((candidate) => candidate !== entry);
        }
      }
      // The target is done either way, so a tile that can't be captured
      // (covered, too big, still loading) doesn't hold the sweep up.
      todo = remaining.filter((entry) => entry !== target);
      onProgress?.({ done: total - todo.length, total });
    }
  } finally {
    canvas.setViewportImmediate(original);
    sweeping = false;
  }
  return { captured, total };
}
