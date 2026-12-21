const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("airpaste", {
  openFolder: () => ipcRenderer.invoke("airpaste:openFolder"),
  openFiles: () => ipcRenderer.invoke("airpaste:openFiles"),
  listDomes: () => ipcRenderer.invoke("airpaste:listDomes"),
  getActiveDome: () => ipcRenderer.invoke("airpaste:getActiveDome"),
  createDome: (parentFolderPath, name) => ipcRenderer.invoke("airpaste:createDome", parentFolderPath, name),
  openDome: () => ipcRenderer.invoke("airpaste:openDome"),
  switchDome: (domeId) => ipcRenderer.invoke("airpaste:switchDome", domeId),
  removeDome: (domeId) => ipcRenderer.invoke("airpaste:removeDome", domeId),
  revealDome: (domePath) => ipcRenderer.invoke("airpaste:revealDome", domePath),
  createWorkspace: (folderPath) => ipcRenderer.invoke("airpaste:createWorkspace", folderPath),
  loadWorkspace: (folderPath, options = null) => ipcRenderer.invoke("airpaste:loadWorkspace", folderPath, options),
  saveWorkspace: (folderPath, data) => ipcRenderer.invoke("airpaste:saveWorkspace", folderPath, data),
  listFiles: (folderPath) => ipcRenderer.invoke("airpaste:listFiles", folderPath),
  getHomeData: (folderPath, currentFolderPath) =>
    ipcRenderer.invoke("airpaste:getHomeData", folderPath, currentFolderPath),
  getRecentItems: (folderPath) => ipcRenderer.invoke("airpaste:getRecentItems", folderPath),
  getStarredItems: (folderPath) => ipcRenderer.invoke("airpaste:getStarredItems", folderPath),
  createCanvas: (folderPath, name, targetFolderPath) =>
    ipcRenderer.invoke("airpaste:createCanvas", folderPath, name, targetFolderPath),
  ensureHomeBoard: (folderPath) => ipcRenderer.invoke("airpaste:ensureHomeBoard", folderPath),
  createFolder: (folderPath, name, targetFolderPath) =>
    ipcRenderer.invoke("airpaste:createFolder", folderPath, name, targetFolderPath),
  loadCanvas: (filePath, options = null) =>
    ipcRenderer.invoke("airpaste:loadCanvas", filePath, options),
  loadCanvasPreview: (filePath) => ipcRenderer.invoke("airpaste:loadCanvasPreview", filePath),
  saveCanvas: (filePath, data, options = null) =>
    ipcRenderer.invoke("airpaste:saveCanvas", filePath, data, options),
  listCanvasHistory: (filePath) => ipcRenderer.invoke("airpaste:listCanvasHistory", filePath),
  restoreCanvasHistoryEntry: (filePath, entryId) =>
    ipcRenderer.invoke("airpaste:restoreCanvasHistoryEntry", filePath, entryId),
  renameFile: (folderPath, filePath, name) =>
    ipcRenderer.invoke("airpaste:renameFile", folderPath, filePath, name),
  renameEntry: (folderPath, filePath, name) =>
    ipcRenderer.invoke("airpaste:renameEntry", folderPath, filePath, name),
  deleteFile: (folderPath, filePath) =>
    ipcRenderer.invoke("airpaste:deleteFile", folderPath, filePath),
  deleteEntry: (folderPath, filePath) =>
    ipcRenderer.invoke("airpaste:deleteEntry", folderPath, filePath),
  markItemStarred: (folderPath, filePath, starred) =>
    ipcRenderer.invoke("airpaste:markItemStarred", folderPath, filePath, starred),
  recordRecentItem: (folderPath, filePath) =>
    ipcRenderer.invoke("airpaste:recordRecentItem", folderPath, filePath),
  getItemForFilePath: (folderPath, filePath) =>
    ipcRenderer.invoke("airpaste:getItemForFilePath", folderPath, filePath),
  loadUiState: (folderPath) => ipcRenderer.invoke("airpaste:loadUiState", folderPath),
  saveUiState: (folderPath, partialState) =>
    ipcRenderer.invoke("airpaste:saveUiState", folderPath, partialState),
  readMarkdownFile: (folderPath, filePath) =>
    ipcRenderer.invoke("airpaste:readMarkdownFile", folderPath, filePath),
  writeMarkdownFile: (folderPath, filePath, content) =>
    ipcRenderer.invoke("airpaste:writeMarkdownFile", folderPath, filePath, content),
  createMarkdownFile: (folderPath, name, content = "", targetFolderPath = "") =>
    ipcRenderer.invoke("airpaste:createMarkdownFile", folderPath, name, content, targetFolderPath),
  watchMarkdownFile: (filePath) =>
    ipcRenderer.invoke("airpaste:watchMarkdownFile", filePath),
  unwatchMarkdownFile: (filePath) =>
    ipcRenderer.invoke("airpaste:unwatchMarkdownFile", filePath),
  openExternal: (url) => ipcRenderer.invoke("airpaste:openExternal", url),
  getUserName: () => ipcRenderer.invoke("airpaste:getUserName"),
  openFile: (filePath) => ipcRenderer.invoke("airpaste:openFile", filePath),
  revealPath: (filePath) => ipcRenderer.invoke("airpaste:revealPath", filePath),
  fetchLinkPreview: (folderPath, cardId, url, cardSnapshot, canvasFilePath = "") =>
    ipcRenderer.invoke("airpaste:fetchLinkPreview", folderPath, cardId, url, cardSnapshot, canvasFilePath),
  cancelLinkPreview: (folderPath, cardId) =>
    ipcRenderer.invoke("airpaste:cancelLinkPreview", folderPath, cardId),
  importImageAsset: (folderPath, payload) =>
    ipcRenderer.invoke("airpaste:importImageAsset", folderPath, payload),
  importFiles: (folderPath, sourcePaths, targetFolderPath) =>
    ipcRenderer.invoke("airpaste:importFiles", folderPath, sourcePaths, targetFolderPath),
  getDroppedFilePath: (file) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },
  resolveAssetUrl: (folderPath, relativePath, options) =>
    ipcRenderer.invoke("airpaste:resolveAssetUrl", folderPath, relativePath, options),
  copyImageToClipboard: (source) => ipcRenderer.invoke("airpaste:copyImageToClipboard", source),
  writeClipboardPng: (pngBytes) => ipcRenderer.invoke("airpaste:writeClipboardPng", pngBytes),
  captureCanvasThumbnail: (folderPath, canvasFilePath, rect, devicePixelRatio = 1) =>
    ipcRenderer.invoke("airpaste:captureCanvasThumbnail", folderPath, canvasFilePath, rect, devicePixelRatio),
  saveCanvasThumbnail: (folderPath, canvasFilePath, dataUrl) =>
    ipcRenderer.invoke("airpaste:saveCanvasThumbnail", folderPath, canvasFilePath, dataUrl),
  captureTileShot: (folderPath, tileId, rect, meta) =>
    ipcRenderer.invoke("airpaste:captureTileShot", folderPath, tileId, rect, meta),
  getTileShots: (folderPath, tileIds) =>
    ipcRenderer.invoke("airpaste:getTileShots", folderPath, tileIds),
  captureWebclip: (folderPath, url) =>
    ipcRenderer.invoke("airpaste:captureWebclip", folderPath, url),
  captureArticle: (folderPath, url) =>
    ipcRenderer.invoke("airpaste:captureArticle", folderPath, url),
  readArticle: (folderPath, articlePath) =>
    ipcRenderer.invoke("airpaste:readArticle", folderPath, articlePath),
  exportCanvasShare: (folderPath, canvasFilePath, suggestedName = "") =>
    ipcRenderer.invoke("airpaste:exportCanvasShare", folderPath, canvasFilePath, suggestedName),
  importCanvasShare: (folderPath, bundlePath = null, targetFolderPath = "") =>
    ipcRenderer.invoke("airpaste:importCanvasShare", folderPath, bundlePath, targetFolderPath),
  takePendingShareFiles: () => ipcRenderer.invoke("airpaste:takePendingShareFiles"),
  onShareFilesOpened: (listener) => {
    const handler = () => listener();
    ipcRenderer.on("airpaste:shareFilesOpened", handler);
    return () => ipcRenderer.removeListener("airpaste:shareFilesOpened", handler);
  },
  getPreviewCapabilities: () => ipcRenderer.invoke("airpaste:getPreviewCapabilities"),
  getLastFolder: () => ipcRenderer.invoke("airpaste:getLastFolder"),
  onPreviewUpdated: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("airpaste:previewUpdated", handler);
    return () => ipcRenderer.removeListener("airpaste:previewUpdated", handler);
  },
  onMarkdownFileChanged: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("airpaste:markdownFileChanged", handler);
    return () => ipcRenderer.removeListener("airpaste:markdownFileChanged", handler);
  },
});

// Graphics mode from main (main/graphics.js): "lite" on software
// compositing or after a GPU crash. Set straight on <html> so CSS and any
// component can read it without waiting for React to subscribe.
ipcRenderer.on("graphics:mode", (_event, info) => {
  const root = globalThis.document?.documentElement;

  if (root && info?.mode) {
    root.dataset.graphics = info.mode;
  }
});

contextBridge.exposeInMainWorld("electronAPI", {
  minimize: () => ipcRenderer.send("window:minimize"),
  maximize: () => ipcRenderer.send("window:maximize"),
  close: () => ipcRenderer.send("window:close"),
  setControlsTone: (tone) => ipcRenderer.send("window:setControlsTone", { tone }),
  enterImmersive: () => ipcRenderer.send("window:enterImmersive"),
  exitImmersive: () => ipcRenderer.send("window:exitImmersive"),
  resizeStart: (direction) => ipcRenderer.send("window:resizeStart", { direction }),
  resizeMove: (deltaX, deltaY) => ipcRenderer.send("window:resizeMove", { deltaX, deltaY }),
  resizeEnd: () => ipcRenderer.send("window:resizeEnd"),
  moveStart: () => ipcRenderer.send("window:moveStart"),
  moveEnd: () => ipcRenderer.send("window:moveEnd"),
  onPrepareClose: (listener) => {
    const handler = () => listener();
    ipcRenderer.on("window:prepare-close", handler);
    return () => ipcRenderer.removeListener("window:prepare-close", handler);
  },
  notifyReadyToClose: () => ipcRenderer.send("window:ready-to-close"),
  usesCustomTitlebar: true,
  usesCustomWindowResize: false,
});
