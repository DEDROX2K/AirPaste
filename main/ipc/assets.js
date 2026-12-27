const { clipboard, ipcMain, nativeImage, net, protocol } = require("electron");
const fs = require("node:fs/promises");
const { createReadStream } = require("node:fs");
const { Readable } = require("node:stream");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const workspaceService = require("../../workspace-service");
const imageStore = require("../imageStore");
const context = require("../context");
const { pathExists } = require("../fsUtils");
const { withWorkspaceQueue } = require("../workspaceQueue");
const { captureFullPageScreenshot, extractReadableArticle } = require("../../preview/resolvers/generic");

const ASSET_PREVIEW_DIR_SEGMENTS = Object.freeze([".airpaste", "previews", "asset-lod"]);
const CANVAS_THUMB_DIR_SEGMENTS = Object.freeze([".airpaste", "previews", "canvas-thumbs"]);
const WEBCLIP_DIR_SEGMENTS = Object.freeze([".airpaste", "previews", "webclip"]);
const ARTICLE_DIR_SEGMENTS = Object.freeze([".airpaste", "articles"]);
const ASSET_PREVIEW_TIER_WIDTHS = Object.freeze({
  thumbnail: 256,
  medium: 768,
  high: 1536,
  original: Infinity,
});
const CANVAS_THUMB_JPEG_QUALITY = 68;
const TILE_SHOT_DIR_SEGMENTS = Object.freeze([".airpaste", "previews", "tile-shots"]);
const TILE_SHOT_MAX_WIDTH = 720;
const TILE_SHOT_JPEG_QUALITY = 88;

// Tile ids are UUIDs; anything else is reduced to a safe file name.
function tileShotId(tileId) {
  const id = String(tileId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  return id || "";
}
const ASSET_PROTOCOL_SCHEME = "airpaste-asset";
// Longest edge a tile picture is decoded at on screen. A tile is a few hundred
// pixels wide; full-size originals cost hundreds of MB of bitmap memory.
const SCREEN_IMAGE_MAX_EDGE = 1280;
const SCREEN_IMAGE_JPEG_QUALITY = 90;
const MAX_RESOLVED_ASSET_URLS = 4000;

const resolvedAssetUrlRegistry = new Map();

function normalizeRel(value, fallback = "") {
  const normalized = String(value ?? "")
    .replaceAll("\\", "/")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/");
  if (!normalized || normalized === ".") {
    return fallback;
  }
  return normalized;
}

function canvasThumbIdFromRelativePath(relativePath) {
  const normalized = normalizeRel(relativePath, "");
  return createHash("sha1").update(normalized).digest("hex").slice(0, 20);
}

function webclipIdFromUrl(url) {
  return createHash("sha1").update(String(url ?? "")).digest("hex").slice(0, 20);
}

function isLikelyImageAsset(assetPath) {
  const ext = path.extname(String(assetPath ?? "")).toLowerCase().replace(/^\./, "");
  return ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"].includes(ext);
}

function normalizeAssetPreviewOptions(options = null) {
  const safe = options && typeof options === "object" ? options : {};
  const requestedTier = typeof safe.previewTier === "string" ? safe.previewTier.trim().toLowerCase() : "original";
  const previewTier = Object.prototype.hasOwnProperty.call(ASSET_PREVIEW_TIER_WIDTHS, requestedTier)
    ? requestedTier
    : "original";
  const devicePixelRatio = Number.isFinite(safe.devicePixelRatio)
    ? Math.max(1, Math.min(2, Number(safe.devicePixelRatio)))
    : 1;

  return {
    previewTier,
    devicePixelRatio,
  };
}

function getAssetPreviewTargetWidth(imageWidth, options) {
  const tierWidth = ASSET_PREVIEW_TIER_WIDTHS[options.previewTier] ?? Infinity;

  if (!Number.isFinite(tierWidth)) {
    return imageWidth;
  }

  return Math.max(64, Math.round(Math.min(imageWidth, tierWidth * options.devicePixelRatio)));
}

async function resolveAssetVariantPath(folderPath, assetPath, options) {
  if (!folderPath || !assetPath || !isLikelyImageAsset(assetPath) || options.previewTier === "original") {
    return assetPath;
  }

  const image = nativeImage.createFromPath(assetPath);

  if (image.isEmpty()) {
    return assetPath;
  }

  const imageSize = image.getSize();
  const imageWidth = Number.isFinite(imageSize?.width) ? imageSize.width : 0;
  if (imageWidth <= 0) {
    return assetPath;
  }

  const targetWidth = getAssetPreviewTargetWidth(imageWidth, options);
  if (targetWidth >= imageWidth) {
    return assetPath;
  }

  const sourceStat = await fs.stat(assetPath).catch(() => null);
  const sourceMtimeToken = Number.isFinite(sourceStat?.mtimeMs)
    ? Math.round(sourceStat.mtimeMs)
    : 0;
  const variantDir = path.join(folderPath, ...ASSET_PREVIEW_DIR_SEGMENTS);
  await fs.mkdir(variantDir, { recursive: true });

  const sourceHash = createHash("sha1")
    .update(path.resolve(assetPath).toLowerCase())
    .digest("hex")
    .slice(0, 16);
  const variantName = `${sourceHash}-${sourceMtimeToken}-${targetWidth}.png`;
  const variantPath = path.join(variantDir, variantName);

  if (!(await pathExists(variantPath))) {
    const resizedImage = image.resize({
      width: targetWidth,
      quality: "good",
    });
    const variantBuffer = resizedImage.toPNG();
    await fs.writeFile(variantPath, variantBuffer);
  }

  return variantPath;
}

function registerResolvedAssetUrl(assetPath) {
  const resolvedAssetPath = path.resolve(String(assetPath ?? ""));
  if (!resolvedAssetPath) {
    return "";
  }

  const assetId = createHash("sha1")
    .update(resolvedAssetPath.toLowerCase())
    .digest("hex");
  resolvedAssetUrlRegistry.set(assetId, resolvedAssetPath);

  while (resolvedAssetUrlRegistry.size > MAX_RESOLVED_ASSET_URLS) {
    const oldestAssetId = resolvedAssetUrlRegistry.keys().next().value;
    if (!oldestAssetId) {
      break;
    }
    resolvedAssetUrlRegistry.delete(oldestAssetId);
  }

  return `${ASSET_PROTOCOL_SCHEME}://${assetId}`;
}

function hasTransparency(image) {
  const bitmap = image.toBitmap();
  for (let index = 3; index < bitmap.length; index += 4) {
    if (bitmap[index] < 255) return true;
  }
  return false;
}

const screenImageJobs = new Map();

// The file to put on screen for a stored picture: a smaller cached copy when
// the original is big, else the original. nativeImage only decodes PNG and
// JPEG, so GIF, WebP and the rest are always served as they are.
async function createScreenImage(original) {
  const ext = path.extname(original).toLowerCase();
  if (ext !== ".png" && ext !== ".jpg") return original;

  const variantBase = path.join(
    path.dirname(path.dirname(original)),
    "previews",
    "image-screen",
    path.basename(original, ext),
  );
  for (const candidate of [`${variantBase}.jpg`, `${variantBase}.png`]) {
    if (await pathExists(candidate)) return candidate;
  }

  const image = nativeImage.createFromBuffer(await fs.readFile(original));
  if (image.isEmpty()) return original;
  const { width, height } = image.getSize();
  if (Math.max(width, height) <= SCREEN_IMAGE_MAX_EDGE) return original;

  const resized = image.resize({
    ...(width >= height ? { width: SCREEN_IMAGE_MAX_EDGE } : { height: SCREEN_IMAGE_MAX_EDGE }),
    quality: "best",
  });
  const keepPng = ext === ".png" && hasTransparency(resized);
  const target = `${variantBase}.${keepPng ? "png" : "jpg"}`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, keepPng ? resized.toPNG() : resized.toJPEG(SCREEN_IMAGE_JPEG_QUALITY));
  return target;
}

function screenImageFor(original) {
  if (!screenImageJobs.has(original)) {
    screenImageJobs.set(original, createScreenImage(original)
      .catch(() => original)
      .finally(() => screenImageJobs.delete(original)));
  }
  return screenImageJobs.get(original);
}

function registerProtocolScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: imageStore.SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
    },
    {
      scheme: ASSET_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        // Video tiles play imported files straight from disk.
        stream: true,
      },
    },
  ]);
}

const MEDIA_CONTENT_TYPES = Object.freeze({
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
});

// A byte range of an asset as a 206 response. <video> needs this (with
// Content-Range) to seek; a plain file fetch answers 200 without it, which
// the media player treats as unseekable.
async function serveAssetRange(assetPath, rangeHeader) {
  const { size } = await fs.stat(assetPath);
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  let start = match && match[1] !== "" ? Number(match[1]) : NaN;
  let end = match && match[2] !== "" ? Number(match[2]) : NaN;

  if (Number.isNaN(start) && !Number.isNaN(end)) {
    // "bytes=-500": the last 500 bytes.
    start = Math.max(0, size - end);
    end = size - 1;
  } else {
    end = Number.isNaN(end) ? size - 1 : Math.min(end, size - 1);
  }

  if (!match || Number.isNaN(start) || start > end || start >= size) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }

  const ext = path.extname(assetPath).toLowerCase().replace(/^\./, "");
  const stream = createReadStream(assetPath, { start, end });
  return new Response(Readable.toWeb(stream), {
    status: 206,
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Content-Type": MEDIA_CONTENT_TYPES[ext],
    },
  });
}

function registerProtocolHandler() {
  protocol.handle(imageStore.SCHEME, async (request) => {
    try {
      const original = await imageStore.findImageFile(imageStore.nameFromUrl(request.url));
      if (!original) return new Response("Picture not found.", { status: 404 });
      const file = await screenImageFor(original);
      const ext = path.extname(file).slice(1).toLowerCase();
      return new Response(await fs.readFile(file), {
        headers: {
          "content-type": imageStore.MIME_BY_EXT[ext],
          // Named by content hash, so it can never change.
          "cache-control": "public, max-age=31536000, immutable",
          "access-control-allow-origin": "*",
        },
      });
    } catch {
      return new Response("Invalid picture URL.", { status: 400 });
    }
  });

  protocol.handle(ASSET_PROTOCOL_SCHEME, async (request) => {
    try {
      const requestUrl = new URL(request.url);
      const assetId = String(requestUrl.host || "").trim();
      const assetPath = resolvedAssetUrlRegistry.get(assetId);
      if (!assetPath) {
        return new Response("Asset not found.", { status: 404 });
      }
      const range = request.headers.get("range");
      if (range && MEDIA_CONTENT_TYPES[path.extname(assetPath).toLowerCase().replace(/^\./, "")]) {
        return serveAssetRange(assetPath, range);
      }
      return net.fetch(pathToFileURL(assetPath).toString());
    } catch {
      return new Response("Invalid asset URL.", { status: 400 });
    }
  });
}

const MAX_CLIPBOARD_IMAGE_BYTES = 64 * 1024 * 1024;

// The bytes behind an image a tile shows: an app asset (airpaste-asset://),
// an embedded data: URL, or a remote http(s) image (fetched here, where the
// page's CORS rules don't apply).
async function readImageSourceBytes(source) {
  const value = String(source ?? "").trim();
  if (!value) throw new Error("No image to copy.");

  if (value.startsWith("data:")) {
    const match = value.match(/^data:image\/[a-z0-9.+-]+(;[^,]*)?,(.*)$/is);
    if (!match) throw new Error("Not an image.");
    const isBase64 = /;base64/i.test(match[1] || "");
    return isBase64 ? Buffer.from(match[2], "base64") : Buffer.from(decodeURIComponent(match[2]), "utf8");
  }

  // Copying a picture always uses the full-size original.
  if (value.startsWith(imageStore.PREFIX)) {
    const original = await imageStore.findImageFile(imageStore.nameFromUrl(value));
    if (!original) throw new Error("Image file not found.");
    return fs.readFile(original);
  }

  const url = new URL(value);
  if (url.protocol === `${ASSET_PROTOCOL_SCHEME}:`) {
    const assetPath = resolvedAssetUrlRegistry.get(String(url.host || "").trim());
    if (!assetPath) throw new Error("Image file not found.");
    return fs.readFile(assetPath);
  }

  if (url.protocol === "http:" || url.protocol === "https:") {
    const response = await net.fetch(url.toString());
    if (!response.ok) throw new Error(`Image download failed (${response.status}).`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_CLIPBOARD_IMAGE_BYTES) throw new Error("Image is too large to copy.");
    return bytes;
  }

  throw new Error("Unsupported image source.");
}

function registerIpc() {
  // Copy a tile's picture to the system clipboard as an image. nativeImage
  // decodes PNG and JPEG; anything else (WebP, AVIF, GIF, SVG...) comes back
  // as raw bytes for the renderer to re-encode as PNG (writeClipboardPng).
  ipcMain.handle("airpaste:copyImageToClipboard", async (_event, source) => {
    const bytes = await readImageSourceBytes(source);
    const image = nativeImage.createFromBuffer(bytes);
    if (!image.isEmpty()) {
      clipboard.writeImage(image);
      return { copied: true };
    }
    return { copied: false, bytes: new Uint8Array(bytes) };
  });

  ipcMain.handle("airpaste:writeClipboardPng", async (_event, pngBytes) => {
    const image = nativeImage.createFromBuffer(Buffer.from(pngBytes ?? []));
    if (image.isEmpty()) throw new Error("Could not read that image.");
    clipboard.writeImage(image);
    return { copied: true };
  });

  ipcMain.handle("airpaste:importImageAsset", async (_event, folderPath, payload) => (
    withWorkspaceQueue(folderPath, async () => (
      workspaceService.importImageAsset(folderPath, payload)
    ))
  ));

  ipcMain.handle("airpaste:resolveAssetUrl", async (_event, folderPath, relativePath, options = null) => {
    const assetPath = workspaceService.resolveWorkspaceAssetPath(folderPath, relativePath);

    if (!assetPath) {
      return "";
    }

    const normalizedOptions = normalizeAssetPreviewOptions(options);
    const resolvedPath = await resolveAssetVariantPath(folderPath, assetPath, normalizedOptions);
    return registerResolvedAssetUrl(resolvedPath);
  });

  ipcMain.handle("airpaste:captureCanvasThumbnail", async (_event, folderPath, canvasFilePath, rect, devicePixelRatio = 1) => {
    try {
      const mainWindow = context.mainWindow;
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { thumbnailPath: "" };
      }

      if (!folderPath || !canvasFilePath || !rect || typeof rect !== "object") {
        return { thumbnailPath: "" };
      }

      const relativeCanvasPath = normalizeRel(path.relative(folderPath, canvasFilePath), "");
      if (!relativeCanvasPath) {
        return { thumbnailPath: "" };
      }

      const thumbId = canvasThumbIdFromRelativePath(relativeCanvasPath);
      const thumbDir = path.join(folderPath, ...CANVAS_THUMB_DIR_SEGMENTS);
      await fs.mkdir(thumbDir, { recursive: true });

      const normalizedDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
      const captureRect = {
        x: Math.max(0, Math.floor(Number(rect.x || 0) * normalizedDpr)),
        y: Math.max(0, Math.floor(Number(rect.y || 0) * normalizedDpr)),
        width: Math.max(0, Math.floor(Number(rect.width || 0) * normalizedDpr)),
        height: Math.max(0, Math.floor(Number(rect.height || 0) * normalizedDpr)),
      };

      if (captureRect.width < 32 || captureRect.height < 32) {
        return { thumbnailPath: "" };
      }

      const image = await mainWindow.webContents.capturePage(captureRect);
      const outPath = path.join(thumbDir, `${thumbId}.jpg`);
      await fs.writeFile(outPath, image.toJPEG(CANVAS_THUMB_JPEG_QUALITY));

      const relativeThumbPath = normalizeRel(path.relative(folderPath, outPath), "");
      return { thumbnailPath: relativeThumbPath };
    } catch {
      return { thumbnailPath: "" };
    }
  });

  // Saves a thumbnail the renderer drew itself (renderer/src/lib/
  // canvasThumbnailRender.js) as a JPEG data URL, at the same path the
  // screen capture above uses.
  ipcMain.handle("airpaste:saveCanvasThumbnail", async (_event, folderPath, canvasFilePath, dataUrl) => {
    try {
      const match = typeof dataUrl === "string" ? /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl) : null;
      if (!folderPath || !canvasFilePath || !match) {
        return { thumbnailPath: "" };
      }

      const relativeCanvasPath = normalizeRel(path.relative(folderPath, canvasFilePath), "");
      if (!relativeCanvasPath || relativeCanvasPath.startsWith("..")) {
        return { thumbnailPath: "" };
      }

      const thumbDir = path.join(folderPath, ...CANVAS_THUMB_DIR_SEGMENTS);
      await fs.mkdir(thumbDir, { recursive: true });
      const outPath = path.join(thumbDir, `${canvasThumbIdFromRelativePath(relativeCanvasPath)}.jpg`);
      await fs.writeFile(outPath, Buffer.from(match[1], "base64"));
      return { thumbnailPath: normalizeRel(path.relative(folderPath, outPath), "") };
    } catch {
      return { thumbnailPath: "" };
    }
  });

  // A real screenshot of one tile as it's drawn on the canvas, taken by the
  // renderer (lib/tileShots.js) only while the tile sits fully in view,
  // uncovered and idle. Home shows these instead of redrawing the tile.
  // `rect` is in CSS px; capturePage wants DIPs (CSS px x page zoom).
  ipcMain.handle("airpaste:captureTileShot", async (_event, folderPath, tileId, rect, meta = null) => {
    try {
      const mainWindow = context.mainWindow;
      const safeId = tileShotId(tileId);
      if (!mainWindow || mainWindow.isDestroyed() || !folderPath || !safeId || !rect || typeof rect !== "object") {
        return { saved: false };
      }

      const zoom = mainWindow.webContents.getZoomFactor() || 1;
      const captureRect = {
        x: Math.max(0, Math.round(Number(rect.x || 0) * zoom)),
        y: Math.max(0, Math.round(Number(rect.y || 0) * zoom)),
        width: Math.round(Number(rect.width || 0) * zoom),
        height: Math.round(Number(rect.height || 0) * zoom),
      };
      if (captureRect.width < 24 || captureRect.height < 24) {
        return { saved: false };
      }

      let image = await mainWindow.webContents.capturePage(captureRect);
      if (image.isEmpty()) {
        return { saved: false };
      }
      const size = image.getSize();
      if (size.width > TILE_SHOT_MAX_WIDTH) {
        image = image.resize({ width: TILE_SHOT_MAX_WIDTH, quality: "best" });
      }

      const dir = path.join(folderPath, ...TILE_SHOT_DIR_SEGMENTS);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `${safeId}.jpg`), image.toJPEG(TILE_SHOT_JPEG_QUALITY));
      const record = {
        sig: typeof meta?.sig === "string" ? meta.sig : "",
        scale: Number.isFinite(meta?.scale) ? meta.scale : 1,
        radius: Number.isFinite(meta?.radius) ? meta.radius : 0,
        aspect: Number.isFinite(meta?.aspect) && meta.aspect > 0 ? meta.aspect : size.width / Math.max(1, size.height),
        capturedAt: new Date().toISOString(),
      };
      await fs.writeFile(path.join(dir, `${safeId}.json`), JSON.stringify(record), "utf8");
      return { saved: true, shot: { ...record, url: registerResolvedAssetUrl(path.join(dir, `${safeId}.jpg`)) } };
    } catch {
      return { saved: false };
    }
  });

  // The saved tile screenshots for these tile ids: { [tileId]: shot | null }.
  ipcMain.handle("airpaste:getTileShots", async (_event, folderPath, tileIds) => {
    const result = {};
    if (!folderPath || !Array.isArray(tileIds)) {
      return result;
    }

    const dir = path.join(folderPath, ...TILE_SHOT_DIR_SEGMENTS);
    await Promise.all(tileIds.slice(0, 500).map(async (tileId) => {
      const safeId = tileShotId(tileId);
      if (!safeId) return;
      try {
        const record = JSON.parse(await fs.readFile(path.join(dir, `${safeId}.json`), "utf8"));
        const imagePath = path.join(dir, `${safeId}.jpg`);
        result[tileId] = (await pathExists(imagePath)) ? { ...record, url: registerResolvedAssetUrl(imagePath) } : null;
      } catch {
        result[tileId] = null;
      }
    }));
    return result;
  });

  ipcMain.handle("airpaste:importFiles", async (_event, folderPath, sourcePaths, targetFolderPath = "") => (
    withWorkspaceQueue(folderPath, () => workspaceService.importFiles(folderPath, sourcePaths, targetFolderPath))
  ));

  ipcMain.handle("airpaste:captureWebclip", async (_event, folderPath, url) => {
    try {
      const trimmedUrl = typeof url === "string" ? url.trim() : "";
      if (!folderPath || !trimmedUrl) {
        return { webclipPath: "" };
      }

      const captured = await captureFullPageScreenshot(trimmedUrl);
      if (!captured?.buffer) {
        return { webclipPath: "" };
      }

      const webclipDir = path.join(folderPath, ...WEBCLIP_DIR_SEGMENTS);
      await fs.mkdir(webclipDir, { recursive: true });

      const outPath = path.join(webclipDir, `${webclipIdFromUrl(trimmedUrl)}.jpg`);
      await fs.writeFile(outPath, captured.buffer);

      const relativeWebclipPath = normalizeRel(path.relative(folderPath, outPath), "");
      return {
        webclipPath: relativeWebclipPath,
        width: captured.width,
        height: captured.height,
      };
    } catch {
      return { webclipPath: "" };
    }
  });

  // Reader view: the article's clean text is saved next to the canvas so it
  // reads offline; the card keeps only the path and a summary.
  ipcMain.handle("airpaste:captureArticle", async (_event, folderPath, url) => {
    try {
      const trimmedUrl = typeof url === "string" ? url.trim() : "";
      if (!folderPath || !/^https?:\/\//i.test(trimmedUrl)) {
        return { articlePath: "" };
      }

      const article = await extractReadableArticle(trimmedUrl);
      if (!article) {
        return { articlePath: "" };
      }

      const articleDir = path.join(folderPath, ...ARTICLE_DIR_SEGMENTS);
      await fs.mkdir(articleDir, { recursive: true });

      const outPath = path.join(articleDir, `${webclipIdFromUrl(trimmedUrl)}.json`);
      await fs.writeFile(outPath, JSON.stringify({
        ...article,
        sourceUrl: trimmedUrl,
        capturedAt: new Date().toISOString(),
      }), "utf8");

      return {
        articlePath: normalizeRel(path.relative(folderPath, outPath), ""),
        title: article.title,
        byline: article.byline,
        siteName: article.siteName,
        excerpt: article.excerpt,
        wordCount: article.wordCount,
      };
    } catch {
      return { articlePath: "" };
    }
  });

  ipcMain.handle("airpaste:readArticle", async (_event, folderPath, articlePath) => {
    if (!folderPath || typeof articlePath !== "string" || !articlePath) {
      return null;
    }

    // Only files in the canvas folder's article store can be read.
    const articleDir = path.resolve(folderPath, ...ARTICLE_DIR_SEGMENTS);
    const resolvedPath = path.resolve(folderPath, articlePath);
    if (path.dirname(resolvedPath) !== articleDir || path.extname(resolvedPath) !== ".json") {
      return null;
    }

    try {
      return JSON.parse(await fs.readFile(resolvedPath, "utf8"));
    } catch {
      return null;
    }
  });
}

module.exports = {
  registerIpc,
  registerProtocolHandler,
  registerProtocolScheme,
};
