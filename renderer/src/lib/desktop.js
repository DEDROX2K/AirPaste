const airpasteBridge = window.airpaste ?? {};
const electronBridge = window.electronAPI ?? {};

// Mirrors main/ipc/workspace.js's *_MESSAGE_PREFIX constants -- a structured
// error's extra fields don't survive the IPC boundary, so the main process
// folds them into the error message behind one of these prefixes.
const SYNC_PENDING_MESSAGE_PREFIX = "DOME_SYNC_PENDING:";
const CANVAS_CONFLICT_MESSAGE_PREFIX = "CANVAS_CONFLICT:";

function parsePrefixedErrorPayload(error, prefix) {
  const message = String(error?.message ?? "");
  const markerIndex = message.indexOf(prefix);
  if (markerIndex === -1) {
    return null;
  }
  const jsonText = message.slice(markerIndex + prefix.length).split("\n")[0];
  try {
    return JSON.parse(jsonText);
  } catch {
    return {};
  }
}

// Returns { pending: string[] } if `error` came from a loadWorkspace call
// that found the Dome's files still mid-sync, or null for any other error.
export function parseDomeSyncPendingError(error) {
  const parsed = parsePrefixedErrorPayload(error, SYNC_PENDING_MESSAGE_PREFIX);
  return parsed ? { pending: Array.isArray(parsed.pending) ? parsed.pending : [] } : null;
}

// Returns { updatedAt } if `error` came from a saveCanvas call that found the
// file changed on disk since the caller last synced with it, or null
// otherwise.
export function parseCanvasConflictError(error) {
  const parsed = parsePrefixedErrorPayload(error, CANVAS_CONFLICT_MESSAGE_PREFIX);
  return parsed ? { updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null } : null;
}

async function invokeWithFallback(invoke, fallbackValue) {
  try {
    return await invoke();
  } catch (error) {
    const message = String(error?.message ?? "");
    if (message.includes("No handler registered")) {
      return typeof fallbackValue === "function" ? fallbackValue() : fallbackValue;
    }
    throw error;
  }
}

export const desktop = {
  dome: {
    listDomes: (...args) => invokeWithFallback(
      () => airpasteBridge.listDomes?.(...args) ?? Promise.resolve({ activeDomeId: null, recentDomes: [] }),
      { activeDomeId: null, recentDomes: [] },
    ),
    getActiveDome: (...args) => invokeWithFallback(
      () => airpasteBridge.getActiveDome?.(...args) ?? Promise.resolve(null),
      null,
    ),
    createDome: (...args) => invokeWithFallback(
      () => airpasteBridge.createDome?.(...args) ?? Promise.resolve(null),
      null,
    ),
    openDome: (...args) => invokeWithFallback(
      () => airpasteBridge.openDome?.(...args) ?? Promise.resolve(null),
      null,
    ),
    switchDome: (...args) => invokeWithFallback(
      () => airpasteBridge.switchDome?.(...args) ?? Promise.resolve(null),
      null,
    ),
    removeDome: (...args) => invokeWithFallback(
      () => airpasteBridge.removeDome?.(...args) ?? Promise.resolve({ activeDomeId: null, recentDomes: [] }),
      { activeDomeId: null, recentDomes: [] },
    ),
    revealDome: (...args) => invokeWithFallback(
      () => airpasteBridge.revealDome?.(...args) ?? Promise.resolve({ opened: false }),
      { opened: false },
    ),
  },
  workspace: {
    openFolder: (...args) => airpasteBridge.openFolder?.(...args) ?? Promise.resolve(null),
    openFiles: (...args) => airpasteBridge.openFiles?.(...args) ?? Promise.resolve([]),
    createWorkspace: (...args) => airpasteBridge.createWorkspace?.(...args) ?? Promise.resolve(null),
    loadWorkspace: (...args) => airpasteBridge.loadWorkspace?.(...args) ?? Promise.resolve(null),
    saveWorkspace: (...args) => airpasteBridge.saveWorkspace?.(...args) ?? Promise.resolve(null),
    listFiles: (...args) => airpasteBridge.listFiles?.(...args) ?? Promise.resolve([]),
    createCanvas: (...args) => airpasteBridge.createCanvas?.(...args) ?? Promise.resolve(null),
    ensureHomeBoard: (folderPath) => airpasteBridge.ensureHomeBoard?.(folderPath) ?? Promise.resolve(null),
    createFolder: (...args) => airpasteBridge.createFolder?.(...args) ?? Promise.resolve(null),
    getHomeData: (...args) => airpasteBridge.getHomeData?.(...args) ?? Promise.resolve(null),
    getRecentItems: (...args) => airpasteBridge.getRecentItems?.(...args) ?? Promise.resolve([]),
    getStarredItems: (...args) => airpasteBridge.getStarredItems?.(...args) ?? Promise.resolve([]),
    loadCanvas: (...args) => airpasteBridge.loadCanvas?.(...args) ?? Promise.resolve(null),
    loadCanvasPreview: (filePath) => airpasteBridge.loadCanvasPreview?.(filePath)
      ?? airpasteBridge.loadCanvas?.(filePath, { recordRecent: false })
      ?? Promise.resolve(null),
    saveCanvas: (filePath, data, options = null) =>
      airpasteBridge.saveCanvas?.(filePath, data, options) ?? Promise.resolve(null),
    listCanvasHistory: (...args) => airpasteBridge.listCanvasHistory?.(...args) ?? Promise.resolve([]),
    restoreCanvasHistoryEntry: (...args) =>
      airpasteBridge.restoreCanvasHistoryEntry?.(...args) ?? Promise.resolve(null),
    renameFile: (...args) => airpasteBridge.renameFile?.(...args) ?? Promise.resolve(null),
    renameEntry: (...args) => airpasteBridge.renameEntry?.(...args) ?? Promise.resolve(null),
    deleteFile: (...args) => airpasteBridge.deleteFile?.(...args) ?? Promise.resolve({ deleted: false }),
    deleteEntry: (...args) => airpasteBridge.deleteEntry?.(...args) ?? Promise.resolve({ deleted: false }),
    markItemStarred: (...args) => airpasteBridge.markItemStarred?.(...args) ?? Promise.resolve(null),
    recordRecentItem: (...args) => airpasteBridge.recordRecentItem?.(...args) ?? Promise.resolve([]),
    getItemForFilePath: (...args) => airpasteBridge.getItemForFilePath?.(...args) ?? Promise.resolve(null),
    loadUiState: (...args) => airpasteBridge.loadUiState?.(...args) ?? Promise.resolve(null),
    saveUiState: (...args) => airpasteBridge.saveUiState?.(...args) ?? Promise.resolve(null),
    readMarkdownFile: (...args) => airpasteBridge.readMarkdownFile?.(...args) ?? Promise.resolve(null),
    writeMarkdownFile: (...args) => airpasteBridge.writeMarkdownFile?.(...args) ?? Promise.resolve(null),
    createMarkdownFile: (...args) => airpasteBridge.createMarkdownFile?.(...args) ?? Promise.resolve(null),
    watchMarkdownFile: (...args) => airpasteBridge.watchMarkdownFile?.(...args) ?? Promise.resolve({ watching: false }),
    unwatchMarkdownFile: (...args) => airpasteBridge.unwatchMarkdownFile?.(...args) ?? Promise.resolve({ watching: false }),
    fetchLinkPreview: (...args) => airpasteBridge.fetchLinkPreview?.(...args) ?? Promise.resolve({ queued: false }),
    cancelLinkPreview: (...args) => airpasteBridge.cancelLinkPreview?.(...args) ?? Promise.resolve({ cancelled: false }),
    importImageAsset: (...args) => airpasteBridge.importImageAsset?.(...args) ?? Promise.resolve(null),
    importFiles: (...args) => airpasteBridge.importFiles?.(...args) ?? Promise.resolve([]),
    getDroppedFilePath: (file) => airpasteBridge.getDroppedFilePath?.(file) ?? "",
    resolveAssetUrl: (folderPath, relativePath, options = null) =>
      airpasteBridge.resolveAssetUrl?.(folderPath, relativePath, options) ?? Promise.resolve(""),
    copyImageToClipboard: (source) =>
      airpasteBridge.copyImageToClipboard?.(source) ?? Promise.reject(new Error("Copying images needs the desktop app.")),
    writeClipboardPng: (pngBytes) =>
      airpasteBridge.writeClipboardPng?.(pngBytes) ?? Promise.reject(new Error("Copying images needs the desktop app.")),
    captureCanvasThumbnail: (folderPath, canvasFilePath, rect, devicePixelRatio = 1) =>
      airpasteBridge.captureCanvasThumbnail?.(folderPath, canvasFilePath, rect, devicePixelRatio) ?? Promise.resolve({ thumbnailPath: "" }),
    saveCanvasThumbnail: (folderPath, canvasFilePath, dataUrl) =>
      airpasteBridge.saveCanvasThumbnail?.(folderPath, canvasFilePath, dataUrl) ?? Promise.resolve({ thumbnailPath: "" }),
    captureTileShot: (folderPath, tileId, rect, meta) =>
      airpasteBridge.captureTileShot?.(folderPath, tileId, rect, meta) ?? Promise.resolve({ saved: false }),
    getTileShots: (folderPath, tileIds) =>
      airpasteBridge.getTileShots?.(folderPath, tileIds) ?? Promise.resolve({}),
    captureWebclip: (folderPath, url) =>
      airpasteBridge.captureWebclip?.(folderPath, url) ?? Promise.resolve({ webclipPath: "" }),
    captureArticle: (folderPath, url) =>
      airpasteBridge.captureArticle?.(folderPath, url) ?? Promise.resolve({ articlePath: "" }),
    readArticle: (folderPath, articlePath) =>
      airpasteBridge.readArticle?.(folderPath, articlePath) ?? Promise.resolve(null),
    // Canvas sharing (main/ipc/share.js): one ".airpaste-share" file per
    // canvas, carrying its tiles, pages and local files.
    exportCanvasShare: (folderPath, canvasFilePath, suggestedName = "") =>
      airpasteBridge.exportCanvasShare?.(folderPath, canvasFilePath, suggestedName) ?? Promise.resolve({ canceled: true }),
    importCanvasShare: (folderPath, bundlePath = null, targetFolderPath = "") =>
      airpasteBridge.importCanvasShare?.(folderPath, bundlePath, targetFolderPath) ?? Promise.resolve({ canceled: true }),
    takePendingShareFiles: () => airpasteBridge.takePendingShareFiles?.() ?? Promise.resolve([]),
    onShareFilesOpened: (listener) => airpasteBridge.onShareFilesOpened?.(listener) ?? (() => { }),
    getPreviewCapabilities: (...args) =>
      airpasteBridge.getPreviewCapabilities?.(...args) ?? Promise.resolve({ enabled: true }),
    openFile: (...args) => airpasteBridge.openFile?.(...args) ?? Promise.resolve({ opened: false }),
    revealPath: (...args) => airpasteBridge.revealPath?.(...args) ?? Promise.resolve({ opened: false }),
    getLastFolder: (...args) => airpasteBridge.getLastFolder?.(...args) ?? Promise.resolve(null),
    restoreLastWorkspace: async () => {
      const folderPath = await airpasteBridge.getLastFolder?.();
      if (folderPath) {
        const payload = await airpasteBridge.loadWorkspace?.(folderPath);
        return payload;
      }
      return null;
    },
    onPreviewUpdated: (listener) => airpasteBridge.onPreviewUpdated?.(listener) ?? (() => { }),
    onMarkdownFileChanged: (listener) => airpasteBridge.onMarkdownFileChanged?.(listener) ?? (() => { }),
  },
  shell: {
    openExternal: (url) => airpasteBridge.openExternal?.(url) ?? Promise.resolve({ opened: false }),
    getUserName: () => airpasteBridge.getUserName?.() ?? Promise.resolve(""),
  },
  window: {
    minimize: () => electronBridge.minimize?.(),
    maximize: () => electronBridge.maximize?.(),
    close: () => electronBridge.close?.(),
    // "light" | "dark": tints the native window buttons (Windows) to the bar.
    setControlsTone: (tone) => electronBridge.setControlsTone?.(tone),
    // Full screen while Constellation is open (restored on exit).
    enterImmersive: () => electronBridge.enterImmersive?.(),
    exitImmersive: () => electronBridge.exitImmersive?.(),
    onPrepareClose: (listener) => electronBridge.onPrepareClose?.(listener) ?? (() => { }),
    notifyReadyToClose: () => electronBridge.notifyReadyToClose?.(),
    resizeStart: (direction) => electronBridge.resizeStart?.(direction),
    resizeMove: (deltaX, deltaY) => electronBridge.resizeMove?.(deltaX, deltaY),
    resizeEnd: () => electronBridge.resizeEnd?.(),
    moveStart: () => electronBridge.moveStart?.(),
    moveEnd: () => electronBridge.moveEnd?.(),
    usesCustomTitlebar: electronBridge.usesCustomTitlebar === true,
    usesCustomWindowResize: electronBridge.usesCustomWindowResize === true,
    // False while an older main/preload (e.g. not restarted after an update)
    // is running: the titlebar then falls back to a native drag region.
    usesCustomWindowMove: typeof electronBridge.moveStart === "function",
  },
};
