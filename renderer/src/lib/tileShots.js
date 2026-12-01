import { useEffect, useState, useSyncExternalStore } from "react";
import { desktop } from "./desktop";

// Real screenshots of tiles, for Home. While a canvas is open, tiles that sit
// fully in view, uncovered, idle and sharp enough are captured exactly as
// they're drawn (main/ipc/assets.js captureTileShot) into
// .airpaste/previews/tile-shots/<tileId>.jpg. Home shows the screenshot
// wherever it shows that tile, and falls back to the drawn face for tiles
// that haven't been captured yet.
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

export function peekTileShot(folderPath, tileId) {
  return shots.get(shotKey(folderPath, tileId));
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// The saved screenshot for a tile: undefined while unknown, null if none.
export function useTileShot(folderPath, tileId) {
  useSyncExternalStore(subscribe, () => revision);
  useEffect(() => {
    if (folderPath && tileId) requestTileShots(folderPath, [tileId]);
  }, [folderPath, tileId]);
  return folderPath && tileId ? shots.get(shotKey(folderPath, tileId)) : null;
}

// Whether every one of these tiles' shots is known yet (for lists that
// filter on having a shot).
export function useTileShotsReady(folderPath, tileIds) {
  const [, setTick] = useState(0);
  useSyncExternalStore(subscribe, () => revision);
  useEffect(() => {
    if (folderPath && tileIds?.length) requestTileShots(folderPath, tileIds);
    setTick((tick) => tick + 1);
  }, [folderPath, tileIds]);
  if (!folderPath || !tileIds) return false;
  return tileIds.every((id) => shots.has(shotKey(folderPath, id)));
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
function planShot(card, folderPath) {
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
  const known = peekTileShot(folderPath, card.id);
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
export function useTileShotCapture({ enabled, folderPath, cards, subscribeViewportTransform }) {
  useEffect(() => {
    if (!enabled || !folderPath || !Array.isArray(cards) || cards.length === 0 || typeof window === "undefined") {
      return undefined;
    }
    if (!window.airpaste?.captureTileShot) {
      return undefined;
    }

    const candidates = cards.filter((card) => card?.id && !card.stack?.id && !card.parentRackId);
    requestTileShots(folderPath, candidates.map((card) => card.id));

    let timer = 0;
    let cancelled = false;
    let running = false;

    const schedule = (delay = IDLE_MS) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(runPass, delay);
    };

    async function runPass() {
      if (cancelled || running) return;
      if (document.visibilityState !== "visible" || !document.hasFocus()) {
        schedule(IDLE_MS * 2);
        return;
      }

      running = true;
      let taken = 0;
      try {
        for (const card of candidates) {
          if (cancelled || taken >= SHOTS_PER_PASS) break;
          const plan = planShot(card, folderPath);
          if (!plan) continue;
          const result = await desktop.workspace.captureTileShot(folderPath, card.id, plan.rect, plan.meta);
          if (cancelled) return;
          if (result?.saved && result.shot) {
            shots.set(shotKey(folderPath, card.id), result.shot);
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
  }, [cards, enabled, folderPath, subscribeViewportTransform]);
}
