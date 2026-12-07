// An imported video file (.mp4, .webm, .mov, ...) plays in place in the
// video tile (components/tiles/VideoTile.jsx) instead of showing as a
// default file. The tile takes the video's own proportions once its
// metadata loads; until then it is 16:9.

export const VIDEO_FILE_EXTENSIONS = Object.freeze(["mp4", "m4v", "webm", "mov", "ogv"]);

export const VIDEO_TILE_MIN_WIDTH = 200;
export const VIDEO_TILE_MAX_WIDTH = 1600;
export const VIDEO_TILE_DEFAULT_WIDTH = 480;
export const VIDEO_TILE_DEFAULT_ASPECT = 16 / 9;
// Keeps an extreme aspect ratio from making an unusable sliver.
const MIN_ASPECT = 0.3;
const MAX_ASPECT = 4;

export function isVideoFileExtension(extension) {
  const normalized = String(extension ?? "").trim().replace(/^\.+/, "").toLowerCase();
  return VIDEO_FILE_EXTENSIONS.includes(normalized);
}

// An imported file card (type "file") that is a video.
export function isVideoFileCard(card) {
  if (card?.type !== "file") {
    return false;
  }

  return isVideoFileExtension(card.file?.extension || String(card.file?.fileName ?? "").split(".").pop());
}

// width / height, or null when unknown or not a usable number.
export function normalizeVideoAspectRatio(value) {
  return Number.isFinite(value) && value > 0
    ? Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, Number(value)))
    : null;
}

export function clampVideoTileWidth(width) {
  return Math.round(Math.max(
    VIDEO_TILE_MIN_WIDTH,
    Math.min(VIDEO_TILE_MAX_WIDTH, Number.isFinite(width) ? width : VIDEO_TILE_DEFAULT_WIDTH),
  ));
}

export function getVideoTileHeight(width, aspectRatio) {
  return Math.round(width / (normalizeVideoAspectRatio(aspectRatio) ?? VIDEO_TILE_DEFAULT_ASPECT));
}

// "83.4" -> "1:23"; an hour or more -> "1:02:03".
export function formatVideoTime(seconds) {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = String(total % 60).padStart(2, "0");

  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}` : `${minutes}:${secs}`;
}
