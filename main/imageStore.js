// Tile pictures live in <workspace>/.airpaste/images, not inside canvas files.
//
// Link previews used to be kept inline as data: URLs, which made canvas files
// tens of megabytes: every autosave rewrote all of it and froze the app. A
// picture is now one file named by its content hash, and the tile holds a
// short "airpaste-image://local/<name>" URL that the app serves from disk.
// The stored bytes are exactly the original ones.

const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const SCHEME = "airpaste-image";
const PREFIX = `${SCHEME}://local/`;
const IMAGE_DIR_SEGMENTS = Object.freeze([".airpaste", "images"]);
// Smaller pictures (favicons, avatars) cost nothing inline.
const MIN_DATA_URL_LENGTH = 16 * 1024;
const DATA_HEADER = /^data:image\/(png|jpeg|jpg|gif|webp|avif|bmp|svg\+xml);base64,/i;
const NAME_PATTERN = /^[a-f0-9]{40}\.(png|jpg|gif|webp|avif|bmp|svg)$/;
const MIME_BY_EXT = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
});

// Workspaces opened this session: a picture URL carries no folder, so this is
// where it is looked up.
const knownRoots = new Set();

function registerRoot(root) {
  if (root) knownRoots.add(path.resolve(root));
}

function nameFromUrl(value) {
  if (typeof value !== "string" || !value.startsWith(PREFIX)) return "";
  const name = value.slice(PREFIX.length).split(/[?#]/)[0];
  return NAME_PATTERN.test(name) ? name : "";
}

function imagePath(root, name) {
  return path.join(root, ...IMAGE_DIR_SEGMENTS, name);
}

async function statFile(filePath) {
  return fs.stat(filePath).catch(() => null);
}

/** The picture file behind a name, or "" if no open workspace has it. */
async function findImageFile(name) {
  if (!NAME_PATTERN.test(name)) return "";
  for (const root of knownRoots) {
    const candidate = imagePath(root, name);
    if ((await statFile(candidate))?.isFile()) return candidate;
  }
  return "";
}

async function writeOnce(target, bytes) {
  const existing = await statFile(target);
  if (existing?.size === bytes.length) return;
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, bytes);
    await fs.rename(temp, target);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}

async function storeDataUrl(root, dataUrl) {
  const header = DATA_HEADER.exec(dataUrl.slice(0, 64));
  const bytes = Buffer.from(dataUrl.slice(header[0].length), "base64");
  if (!bytes.length) return dataUrl;
  const type = header[1].toLowerCase();
  const ext = type === "jpeg" ? "jpg" : type === "svg+xml" ? "svg" : type;
  const name = `${createHash("sha1").update(bytes).digest("hex")}.${ext}`;
  await writeOnce(imagePath(root, name), bytes);
  return `${PREFIX}${name}`;
}

// A tile moved over from another workspace brings its picture with it.
async function adoptImage(root, url) {
  const name = nameFromUrl(url);
  if (!name) return url;
  const target = imagePath(root, name);
  if (!(await statFile(target))) {
    const source = await findImageFile(name);
    if (source) await writeOnce(target, await fs.readFile(source));
  }
  return url;
}

function isInlinePicture(value) {
  return value.length >= MIN_DATA_URL_LENGTH && DATA_HEADER.test(value.slice(0, 64));
}

// Copy-on-write walk: untouched branches are returned as they are, so callers
// can tell by identity whether anything changed.
async function mapStrings(value, mapString) {
  if (typeof value === "string") return mapString(value);
  if (!value || typeof value !== "object") return value;
  let copy = null;
  for (const key of Object.keys(value)) {
    const next = await mapString.walk(value[key]);
    if (next !== value[key]) {
      copy ??= Array.isArray(value) ? value.slice() : { ...value };
      copy[key] = next;
    }
  }
  return copy ?? value;
}

function walker(transform) {
  const done = new Map(); // the same picture is often referenced twice
  const mapString = (text) => {
    if (!done.has(text)) done.set(text, transform(text));
    return done.get(text);
  };
  mapString.walk = (value) => mapStrings(value, mapString);
  return mapString.walk;
}

/** Moves every inline picture in `value` to a file under `root`. */
async function externalizeImages(root, value) {
  registerRoot(root);
  return walker(async (text) => {
    try {
      if (isInlinePicture(text)) return await storeDataUrl(root, text);
      if (text.startsWith(PREFIX)) return await adoptImage(root, text);
    } catch (error) {
      // Keeping the picture inline is always safe; losing it is not.
      console.warn("[images] could not store picture", error?.message || error);
    }
    return text;
  })(value);
}

/** The reverse, for files that leave the workspace (shared canvases). */
async function inlineImages(value) {
  return walker(async (text) => {
    const name = nameFromUrl(text);
    if (!name) return text;
    const file = await findImageFile(name);
    if (!file) return text;
    const mime = MIME_BY_EXT[path.extname(name).slice(1)];
    return `data:${mime};base64,${(await fs.readFile(file)).toString("base64")}`;
  })(value);
}

module.exports = {
  MIME_BY_EXT,
  PREFIX,
  SCHEME,
  externalizeImages,
  findImageFile,
  inlineImages,
  nameFromUrl,
  registerRoot,
};
