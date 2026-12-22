import { useCallback, useMemo } from "react";
import {
  addTileToRack,
  canRefreshLinkPreviewCard,
  createFileCard,
  createLinkPreviewRefreshPatch,
  createLinkCard,
  FILE_CARD_TYPE,
  getWorkspaceActivePage,
  getRackByTileId,
  isBookmarkLinkCard,
  toPastedUrl,
  LINK_CONTENT_KIND_BOOKMARK,
  LINK_CONTENT_KIND_IMAGE,
  removeCard,
  removeTileFromRack,
  shouldRecoverLinkPreviewCard,
  addTether,
  chainTethers,
  removeTether,
  untetherTile,
  updateCards,
} from "../../lib/workspace";
import {
  CANVAS_TEXT_SOURCE_FILE,
  CANVAS_TEXT_SOURCE_LOCAL,
  CANVAS_TEXT_TITLE_MODE_CUSTOM,
  CANVAS_TEXT_TITLE_MODE_DERIVED,
  CANVAS_TEXT_VARIANT_DEFAULT,
  CANVAS_TEXT_VARIANT_STICKY,
  composeStickyNoteFileContent,
  deriveStickyNoteFileDocument,
  deriveCanvasTextTitle,
} from "../../lib/canvasText";
import { desktop } from "../../lib/desktop";
import { getUserName } from "../../lib/userName";
import {
  CODE_FILE_DEFAULT_WIDTH,
  FOLDER_STICKY_DEFAULT_WIDTH,
  STICKY_DESIGN_CODE_FILE,
  STICKY_DESIGN_FOLDER,
  STICKY_DESIGN_NOTE,
  NOTE_STICKY_DEFAULT_WIDTH,
  getNoteStickyMinHeight,
  getCodeFileHeight,
  getFolderStickyMinHeight,
  getLastStickyColor,
} from "../../tiles/sticky/model";
import { formatDropRejectionMessage, formatDropSuccessMessage } from "../import/dropMessages";
import { getImageTileSize } from "../import/imageSizing";
import { getDropSpreadCenters } from "../import/dropTileLayout";
import { getRenderableTileEntries } from "../layout/tileLayout";
import { moveStackCards, stackCards, unstackCards } from "../stack/tileStack";
import { unmergeGroup } from "../../tiles/merge/model";
import { rackTilesTogether } from "../../tiles/rack/rackTogether";
import { LINK_CARD_SIZE, LINK_LEGACY_CARD_SIZE } from "../../tiles/link/model";
import { getArticleModePatch, getStandardLinkTileSize } from "../../tiles/link/articleView";
import { getWebclipHeight } from "../../tiles/link/webclipCrop";
import { maybeRemark, NOTE_CREATE_QUIPS, TILE_CREATE_QUIPS, TILE_DELETE_QUIPS } from "../../lib/eyeCommentary";

const PREVIEW_REFRESH_CONCURRENCY = 4;
const PREVIEW_UNAVAILABLE_MESSAGE = "Link previews are temporarily unavailable.";
const GROUP_DEFAULT_WIDTH = 420;
const GROUP_DEFAULT_HEIGHT = 260;
const GROUP_PADDING_X = 56;
const GROUP_PADDING_Y = 48;

function folderNameFromPath(folderPath) {
  if (!folderPath) {
    return "No folder";
  }

  const segments = folderPath.split(/[\\/]/);
  return segments[segments.length - 1] || folderPath;
}

function updateCurrentActivePage(currentWorkspace, updater) {
  const activePage = getWorkspaceActivePage(currentWorkspace);

  return {
    ...currentWorkspace,
    activePageId: activePage.id,
    pages: currentWorkspace.pages.map((page) => (
      page.id === activePage.id
        ? updater(page)
        : page
    )),
  };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error || new Error("Unable to read pasted image."));
    reader.readAsDataURL(file);
  });
}

function getImageDimensions(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
    image.onerror = () => reject(new Error("Unable to decode pasted image."));
    image.src = src;
  });
}

function normalizeExternalUrl(value) {
  if (typeof value !== "string") {
    return "";
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return "";
  }

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    // Fall through and try an https-prefixed variant.
  }

  try {
    return new URL(`https://${trimmed}`).toString();
  } catch {
    return "";
  }
}

function getPathFileName(value) {
  const normalized = String(value ?? "").replaceAll("\\", "/").trim();
  if (!normalized) {
    return "";
  }

  const segments = normalized.split("/");
  return segments[segments.length - 1] || "";
}

function getFileExtensionLabel(fileName, fallbackExtension = "") {
  const normalizedFallback = String(fallbackExtension ?? "").trim().replace(/^\.+/, "").toLowerCase();
  const normalizedName = String(fileName ?? "").trim();
  const lastDotIndex = normalizedName.lastIndexOf(".");

  if (lastDotIndex >= 0 && lastDotIndex < normalizedName.length - 1) {
    return normalizedName.slice(lastDotIndex + 1).toLowerCase();
  }

  return normalizedFallback;
}

function nowIso() {
  return new Date().toISOString();
}

function isMarkdownFilePath(value) {
  return /\.md$/i.test(String(value ?? "").trim());
}

function fileStem(fileName) {
  return String(fileName ?? "").replace(/\.[^.]+$/, "").trim();
}

function createGroupBoundsFromEntries(entries, fallbackCenter) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return {
      x: Math.round(fallbackCenter.x - (GROUP_DEFAULT_WIDTH / 2)),
      y: Math.round(fallbackCenter.y - (GROUP_DEFAULT_HEIGHT / 2)),
      width: GROUP_DEFAULT_WIDTH,
      height: GROUP_DEFAULT_HEIGHT,
    };
  }

  const bounds = entries.reduce((currentBounds, entry) => {
    const nextRect = entry.rect ?? {
      left: entry.x,
      top: entry.y,
      right: entry.x + entry.width,
      bottom: entry.y + entry.height,
    };

    if (!currentBounds) {
      return { ...nextRect };
    }

    return {
      left: Math.min(currentBounds.left, nextRect.left),
      top: Math.min(currentBounds.top, nextRect.top),
      right: Math.max(currentBounds.right, nextRect.right),
      bottom: Math.max(currentBounds.bottom, nextRect.bottom),
    };
  }, null);

  return {
    x: Math.round(bounds.left - GROUP_PADDING_X),
    y: Math.round(bounds.top - GROUP_PADDING_Y),
    width: Math.round((bounds.right - bounds.left) + (GROUP_PADDING_X * 2)),
    height: Math.round((bounds.bottom - bounds.top) + (GROUP_PADDING_Y * 2)),
  };
}

async function readClipboardImage(clipboardData) {
  const imageItem = Array.from(clipboardData?.items ?? []).find((item) => item.type.startsWith("image/"));

  if (!imageItem) {
    return null;
  }

  const file = imageItem.getAsFile();

  if (!file) {
    return null;
  }

  const dataUrl = await readFileAsDataUrl(file);
  const dimensions = await getImageDimensions(dataUrl);

  return {
    dataUrl,
    width: dimensions.width,
    height: dimensions.height,
  };
}

async function runWithConcurrency(items, limit, worker) {
  const normalizedItems = Array.isArray(items) ? items : [];
  const concurrency = Math.max(1, Math.min(limit, normalizedItems.length || 1));
  let nextIndex = 0;

  async function consume() {
    while (nextIndex < normalizedItems.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      await worker(normalizedItems[currentIndex], currentIndex);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => consume()));
}

// Estimated footprint of a pasted link / text tile before it exists, used to
// keep its random paste spot on screen.
const PASTED_LINK_SIZE = { width: 440, height: 320 };
const PASTED_TEXT_SIZE = { width: 320, height: 160 };

export function useCanvasCommands({
  folderPath,
  canvasFilePath,
  workspace,
  getViewportCenter,
  getPastePoint,
  openFolderDialog,
  commitWorkspaceChange,
  discardWorkspaceDraft,
  createNewCalendarCard,
  createNewChecklistCard,
  createNewCodeCard,
  createNewCounterCard,
  createNewWeatherCard,
  createNewDeadlineCard,
  createNewLinkCard,
  createNewCanvasTextCard,
  createNewPaperNoteCard,
  createNewTextBoxCard,
  createNewProgressCard,
  createNewRackCard,
  createNewTableCard,
  deleteExistingCard,
  replaceWorkspaceCards,
  reorderExistingCards,
  updateExistingCard,
  updateExistingCards,
  log,
  toast,
}) {
  const queueLinkPreview = useCallback(async (card) => {
    log("info", "Fetching link preview...", { url: card.url, cardId: card.id });

    try {
      const result = await desktop.workspace.fetchLinkPreview(folderPath, card.id, card.url, card, canvasFilePath);
      if (result?.disabled === true) {
        updateExistingCard(card.id, {
          status: "error",
          previewStatus: "disabled",
          previewError: PREVIEW_UNAVAILABLE_MESSAGE,
        });
        log("warn", `Preview unavailable for "${card.url}"`, PREVIEW_UNAVAILABLE_MESSAGE);
        return;
      }
      log("success", `Preview queued for "${card.url}"`);
    } catch (previewError) {
      const message = previewError.message || "Unable to fetch preview metadata.";
      updateExistingCard(card.id, { status: "error", previewError: message });
      log("error", `Preview failed for "${card.url}"`, message);
      toast("error", `Preview failed: ${message}`);
    }
  }, [canvasFilePath, folderPath, log, toast, updateExistingCard]);

  const refreshTilePreview = useCallback(async (tile, options = {}) => {
    if (!canRefreshLinkPreviewCard(tile)) {
      return false;
    }

    const refreshPatch = createLinkPreviewRefreshPatch(tile);

    if (!refreshPatch) {
      return false;
    }

    const nextTile = {
      ...tile,
      ...refreshPatch,
    };

    updateExistingCard(tile.id, refreshPatch);

    if (!options.silent) {
      log("info", `Refreshing preview for card ${tile.id}`);
      toast("info", "Refreshing link preview...");
    }

    await queueLinkPreview(nextTile);
    return true;
  }, [log, queueLinkPreview, toast, updateExistingCard]);

  const setLinkPreviewMode = useCallback((tile, mode) => {
    if (!isBookmarkLinkCard(tile)) {
      return false;
    }

    // Every mode is sized from the standard card, so switching between
    // webclip, article and standard always returns to the same size.
    const standardSize = getStandardLinkTileSize(tile);

    if (mode === "webclip") {
      if (!tile.webclipImagePath) {
        return false;
      }

      const aspect = tile.webclipAspectRatio;
      updateExistingCard(tile.id, {
        previewMode: "webclip",
        width: standardSize.width,
        // Keeps the crop from the bottom handle, if any.
        height: aspect > 0 ? getWebclipHeight(standardSize.width, aspect, tile.webclipCropRatio) : standardSize.height,
        webclipPreviousHeight: standardSize.height,
      });
      return true;
    }

    if (mode === "article") {
      if (tile.article?.status !== "ready" || !tile.article.path) {
        return false;
      }

      updateExistingCard(tile.id, getArticleModePatch(tile));
      return true;
    }

    updateExistingCard(tile.id, {
      previewMode: "standard",
      width: standardSize.width,
      height: standardSize.height,
    });
    return true;
  }, [updateExistingCard]);

  // Reader view (right-click → Article): extracts the page's article in the
  // main process and turns the tile into an article sheet.
  const captureTileArticle = useCallback(async (tile) => {
    if (!isBookmarkLinkCard(tile) || !tile.url?.trim()) {
      return false;
    }

    updateExistingCard(tile.id, { article: { ...tile.article, status: "capturing" } });
    toast("info", "Getting the article...");

    try {
      const result = await desktop.workspace.captureArticle(folderPath, tile.url);

      if (!result?.articlePath) {
        updateExistingCard(tile.id, { article: { ...tile.article, status: "error" } });
        toast("error", "Couldn't find an article to read on this page.");
        return false;
      }

      updateExistingCard(tile.id, getArticleModePatch(tile, {
        path: result.articlePath,
        status: "ready",
        title: result.title,
        byline: result.byline,
        siteName: result.siteName,
        excerpt: result.excerpt,
        wordCount: result.wordCount,
      }));
      return true;
    } catch (error) {
      updateExistingCard(tile.id, { article: { ...tile.article, status: "error" } });
      log("error", "Article capture failed", error?.message || "Unable to read this page.");
      toast("error", "Couldn't find an article to read on this page.");
      return false;
    }
  }, [folderPath, log, toast, updateExistingCard]);

  // One-off, user-triggered capture (right-click → Webclip), distinct from the
  // automatic, queued og-image fetch above: a single on-demand screenshot, not
  // something that needs the preview job queue's concurrency/cancellation.
  const captureTileWebclip = useCallback(async (tile) => {
    if (!isBookmarkLinkCard(tile) || !tile.url?.trim()) {
      return false;
    }

    updateExistingCard(tile.id, { webclipStatus: "capturing" });
    toast("info", "Capturing webclip...");

    try {
      const result = await desktop.workspace.captureWebclip(folderPath, tile.url);

      if (!result?.webclipPath) {
        updateExistingCard(tile.id, { webclipStatus: "error" });
        toast("error", "Could not capture this site as a webclip.");
        return false;
      }

      const aspect = result.width > 0 && result.height > 0 ? result.width / result.height : null;
      const standardSize = getStandardLinkTileSize(tile);

      updateExistingCard(tile.id, {
        webclipImagePath: result.webclipPath,
        webclipAspectRatio: aspect,
        // A fresh capture is a new page: start uncropped.
        webclipCropRatio: null,
        webclipPreviousHeight: standardSize.height,
        webclipStatus: "ready",
        previewMode: "webclip",
        width: standardSize.width,
        height: aspect > 0 ? Math.round(standardSize.width / aspect) : standardSize.height,
      });
      return true;
    } catch (error) {
      updateExistingCard(tile.id, { webclipStatus: "error" });
      log("error", "Webclip capture failed", error?.message || "Unable to capture this site.");
      toast("error", "Could not capture this site as a webclip.");
      return false;
    }
  }, [folderPath, log, toast, updateExistingCard]);

  const refreshRecoverableTilePreviews = useCallback(async (tiles) => {
    const recoverableTiles = (Array.isArray(tiles) ? tiles : [])
      .filter((tile) => shouldRecoverLinkPreviewCard(tile));

    if (recoverableTiles.length === 0) {
      return 0;
    }

    const updatesById = Object.fromEntries(
      recoverableTiles.map((tile) => [tile.id, createLinkPreviewRefreshPatch(tile)]),
    );

    updateExistingCards(updatesById);
    log("info", "Refreshing failed previews", { count: recoverableTiles.length });
    toast(
      "info",
      recoverableTiles.length === 1
        ? "Refreshing 1 failed preview..."
        : `Refreshing ${recoverableTiles.length} failed previews...`,
    );

    await runWithConcurrency(recoverableTiles, PREVIEW_REFRESH_CONCURRENCY, async (tile) => {
      await queueLinkPreview({
        ...tile,
        ...updatesById[tile.id],
      });
    });

    return recoverableTiles.length;
  }, [log, queueLinkPreview, toast, updateExistingCards]);

  const openWorkspaceFolder = useCallback(async () => {
    log("info", "Opening folder picker...");

    try {
      const selectedPath = await openFolderDialog();

      if (selectedPath) {
        log("success", `Folder opened: ${selectedPath}`);
        toast("success", `Folder opened: ${folderNameFromPath(selectedPath)}`);
      } else {
        log("warn", "Folder picker dismissed");
      }

      return selectedPath;
    } catch (openError) {
      const message = openError.message || "Could not open folder.";
      log("error", "Folder open failed", message);
      toast("error", message);
      return null;
    }
  }, [log, openFolderDialog, toast]);

  const createRack = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New rack blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const rack = createNewRackCard(centerPoint);

    log("success", "New rack created on the canvas", centerPoint);
    toast("success", "Rack dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return rack;
  }, [createNewRackCard, folderPath, getViewportCenter, log, toast]);

  const createChecklist = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New checklist blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const checklist = createNewChecklistCard(centerPoint);

    log("success", "New checklist created on the canvas", centerPoint);
    toast("success", "Checklist dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return checklist;
  }, [createNewChecklistCard, folderPath, getViewportCenter, log, toast]);

  const createCalendar = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New calendar blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const now = new Date();
    const calendar = createNewCalendarCard(centerPoint, {
      title: "Calendar",
      month: now.getMonth(),
      year: now.getFullYear(),
      view: "month",
      themeId: "mist",
      heightPreset: "compact",
      width: 920,
      height: 468,
    });

    log("success", "New calendar created on the canvas", centerPoint);
    toast("success", "Calendar dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return calendar;
  }, [createNewCalendarCard, folderPath, getViewportCenter, log, toast]);

  const createCode = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New code tile blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    // Empty, "Untitled", language detected from whatever gets pasted in.
    const codeTile = createNewCodeCard(centerPoint);

    log("success", "New code tile created on the canvas", centerPoint);
    toast("success", "Code tile dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return codeTile;
  }, [createNewCodeCard, folderPath, getViewportCenter, log, toast]);

  const createCounter = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New counter blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const counter = createNewCounterCard(centerPoint, {
      title: "Bugs Found",
      value: 0,
      step: 1,
      unit: "bugs",
    });

    log("success", "New counter created on the canvas", centerPoint);
    toast("success", "Counter dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return counter;
  }, [createNewCounterCard, folderPath, getViewportCenter, log, toast]);

  const createWeather = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New weather tile blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const weather = createNewWeatherCard(centerPoint);

    log("success", "New weather tile created on the canvas", centerPoint);
    toast("success", "Weather dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return weather;
  }, [createNewWeatherCard, folderPath, getViewportCenter, log, toast]);

  const createDeadline = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New deadline blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const deadline = createNewDeadlineCard(centerPoint, {
      title: "Launch countdown",
      targetAt: "",
      timezone: "local",
      showSeconds: false,
      width: 480,
      height: 360,
    });

    log("success", "New deadline created on the canvas", centerPoint);
    toast("success", "Deadline dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return deadline;
  }, [createNewDeadlineCard, folderPath, getViewportCenter, log, toast]);

  const createTextCard = useCallback((preferredCenter = null, options = {}) => {
    if (!folderPath) {
      log("warn", "New quick text blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const note = createNewTextBoxCard(centerPoint, {
      text: typeof options?.text === "string" ? options.text : "",
      width: options?.width,
      height: options?.height,
      // Quick text from the text tool: exact top-left (caret on the click
      // point), auto or fixed width, and the last-used style.
      x: options?.x,
      y: options?.y,
      autoWidth: options?.autoWidth,
      style: options?.style,
    });

    log("success", "New quick text created on the canvas", centerPoint);
    // The text tool's click-and-type flow is about speed: no toast there.
    if (!options?.quiet) {
      toast("success", "Quick text dropped into place.");
      maybeRemark(toast, NOTE_CREATE_QUIPS, "note");
    }
    return note;
  }, [createNewTextBoxCard, folderPath, getViewportCenter, log, toast]);

  const createNote = useCallback((preferredCenter = null) => {
    return createTextCard(preferredCenter);
  }, [createTextCard]);

  const createProgress = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New progress tile blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const progress = createNewProgressCard(centerPoint, {
      title: "Feature progress",
      mode: "manual",
      value: 0,
      max: 100,
      linkedTileId: null,
    });

    log("success", "New progress tile created on the canvas", centerPoint);
    toast("success", "Progress tile dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return progress;
  }, [createNewProgressCard, folderPath, getViewportCenter, log, toast]);

  const createTable = useCallback((preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New table blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const table = createNewTableCard(centerPoint);

    log("success", "New table created on the canvas", centerPoint);
    toast("success", "Table dropped into place.");
    maybeRemark(toast, TILE_CREATE_QUIPS, "create");
    return table;
  }, [createNewTableCard, folderPath, getViewportCenter, log, toast]);

  const createTextBox = useCallback((preferredCenter = null, options = {}) => {
    return createTextCard(preferredCenter, options);
  }, [createTextCard]);

  const createSticky = useCallback((preferredCenter = null, options = {}) => {
    if (!folderPath) {
      log("warn", "New sticky note blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const sticky = createNewCanvasTextCard(centerPoint, {
      ...options,
      source: CANVAS_TEXT_SOURCE_LOCAL,
      variant: CANVAS_TEXT_VARIANT_STICKY,
      title: typeof options?.title === "string" ? options.title : "",
      titleMode: CANVAS_TEXT_TITLE_MODE_CUSTOM,
      text: typeof options?.text === "string" ? options.text : "",
      // New stickies take the colour picked last and are signed by whoever
      // made them.
      sticky: { color: getLastStickyColor(), author: getUserName(), ...options?.sticky },
    });

    log("success", "New sticky note created on the canvas", centerPoint);
    toast("success", "Sticky note dropped into place.");
    maybeRemark(toast, NOTE_CREATE_QUIPS, "note");
    return sticky;
  }, [createNewCanvasTextCard, folderPath, getViewportCenter, log, toast]);

  // A sticky in the "folder" design (tabbed, dark sheet); it picks its own
  // colour rather than the classic sticky's last one.
  const createFolderSticky = useCallback((preferredCenter = null, options = {}) => createSticky(preferredCenter, {
    width: FOLDER_STICKY_DEFAULT_WIDTH,
    height: getFolderStickyMinHeight(FOLDER_STICKY_DEFAULT_WIDTH),
    ...options,
    sticky: { design: STICKY_DESIGN_FOLDER, color: undefined, ...options?.sticky },
  }), [createSticky]);

  // A sticky in the soft "note" design (right-click > Add sticky note); like
  // the others it picks its own colour.
  const createNoteSticky = useCallback((preferredCenter = null, options = {}) => createSticky(preferredCenter, {
    width: NOTE_STICKY_DEFAULT_WIDTH,
    height: getNoteStickyMinHeight(NOTE_STICKY_DEFAULT_WIDTH),
    ...options,
    sticky: { design: STICKY_DESIGN_NOTE, color: undefined, ...options?.sticky },
  }), [createSticky]);

  // A sticky in the "code-file" design; its colour is its language.
  const createCodeFileSticky = useCallback((preferredCenter = null, options = {}) => createSticky(preferredCenter, {
    width: CODE_FILE_DEFAULT_WIDTH,
    height: getCodeFileHeight(CODE_FILE_DEFAULT_WIDTH),
    ...options,
    sticky: { design: STICKY_DESIGN_CODE_FILE, color: undefined, ...options?.sticky },
  }), [createSticky]);

  const createPaperNote = useCallback((preferredCenter = null, options = {}) => {
    if (!folderPath) {
      log("warn", "New paper note blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const note = createNewPaperNoteCard(centerPoint, options);

    log("success", "New paper note created on the canvas", centerPoint);
    toast("success", "Paper note dropped into place.");
    maybeRemark(toast, NOTE_CREATE_QUIPS, "note");
    return note;
  }, [createNewPaperNoteCard, folderPath, getViewportCenter, log, toast]);

  const resolveMarkdownSelection = useCallback(async (selectedPath) => {
    const existingItem = await desktop.workspace.getItemForFilePath(folderPath, selectedPath).catch(() => null);
    const existingPath = existingItem?.filePath || existingItem?.path || selectedPath;

    if (existingItem?.filePath && isMarkdownFilePath(existingItem.filePath)) {
      return desktop.workspace.readMarkdownFile(folderPath, existingPath);
    }

    const importedFiles = await desktop.workspace.importFiles(folderPath, [selectedPath], "");
    const importedFile = Array.isArray(importedFiles) ? importedFiles[0] : null;
    const importedPath = importedFile?.filePath || importedFile?.path || "";

    if (!importedPath || !isMarkdownFilePath(importedPath)) {
      throw new Error("Pick a Markdown file to add a file-backed note.");
    }

    return desktop.workspace.readMarkdownFile(folderPath, importedPath);
  }, [folderPath]);

  const addNoteFromVault = useCallback(async (preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "Add note from vault blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    const selectedPaths = await desktop.workspace.openFiles();
    const markdownPath = selectedPaths.find((candidate) => isMarkdownFilePath(candidate));

    if (!markdownPath) {
      toast("warn", "Pick a Markdown file.");
      return null;
    }

    try {
      const fileRecord = await resolveMarkdownSelection(markdownPath);
      const centerPoint = preferredCenter ?? getViewportCenter();
      const note = createNewCanvasTextCard(centerPoint, {
        source: CANVAS_TEXT_SOURCE_FILE,
        variant: CANVAS_TEXT_VARIANT_DEFAULT,
        titleMode: CANVAS_TEXT_TITLE_MODE_DERIVED,
        text: fileRecord.content,
        file: fileRecord,
      });

      log("success", "File-backed markdown note created", {
        centerPoint,
        relativePath: fileRecord.relativePath,
      });
      toast("success", "Markdown note added to the canvas.");
      return note;
    } catch (error) {
      const message = error?.message || "Unable to add that Markdown note.";
      log("error", "Markdown note import failed", message);
      toast("error", message);
      return null;
    }
  }, [createNewCanvasTextCard, folderPath, getViewportCenter, log, resolveMarkdownSelection, toast]);

  const convertTextCardToFile = useCallback(async (tile) => {
    if (!folderPath || !tile?.id || tile?.type !== "canvas-text" || tile?.source !== CANVAS_TEXT_SOURCE_LOCAL) {
      return null;
    }

    const suggestedName = fileStem(deriveCanvasTextTitle(tile)) || "Canvas Note";
    const nextContent = tile?.variant === CANVAS_TEXT_VARIANT_STICKY
      ? composeStickyNoteFileContent(tile.title, tile.text)
      : (tile.text ?? "");

    try {
      const fileRecord = await desktop.workspace.createMarkdownFile(folderPath, suggestedName, nextContent, "");
      const stickyDocument = tile?.variant === CANVAS_TEXT_VARIANT_STICKY
        ? deriveStickyNoteFileDocument(fileRecord.content, tile.title)
        : null;
      updateExistingCard(tile.id, {
        source: CANVAS_TEXT_SOURCE_FILE,
        file: fileRecord,
        title: stickyDocument ? stickyDocument.title : tile.title,
        text: stickyDocument ? stickyDocument.bodyText : fileRecord.content,
        titleMode: tile?.variant === CANVAS_TEXT_VARIANT_STICKY
          ? CANVAS_TEXT_TITLE_MODE_CUSTOM
          : (tile.titleMode || CANVAS_TEXT_TITLE_MODE_DERIVED),
        updatedAt: nowIso(),
      });
      toast("success", "Text card converted to a markdown file.");
      return fileRecord;
    } catch (error) {
      const message = error?.message || "Unable to convert this text card to a file.";
      log("error", "Text card conversion failed", message);
      toast("error", message);
      return null;
    }
  }, [folderPath, log, toast, updateExistingCard]);

  const swapTextCardSource = useCallback(async (tile) => {
    if (!folderPath || !tile?.id || tile?.type !== "canvas-text") {
      return null;
    }

    const selectedPaths = await desktop.workspace.openFiles();
    const markdownPath = selectedPaths.find((candidate) => isMarkdownFilePath(candidate));

    if (!markdownPath) {
      toast("warn", "Pick a Markdown file.");
      return null;
    }

    try {
      const fileRecord = await resolveMarkdownSelection(markdownPath);
      const stickyDocument = tile?.variant === CANVAS_TEXT_VARIANT_STICKY
        ? deriveStickyNoteFileDocument(fileRecord.content, tile.title)
        : null;
      updateExistingCard(tile.id, {
        source: CANVAS_TEXT_SOURCE_FILE,
        file: fileRecord,
        title: stickyDocument ? stickyDocument.title : tile.title,
        text: stickyDocument ? stickyDocument.bodyText : fileRecord.content,
        titleMode: tile?.variant === CANVAS_TEXT_VARIANT_STICKY
          ? CANVAS_TEXT_TITLE_MODE_CUSTOM
          : CANVAS_TEXT_TITLE_MODE_DERIVED,
        updatedAt: nowIso(),
      });
      toast("success", "Note source swapped.");
      return fileRecord;
    } catch (error) {
      const message = error?.message || "Unable to swap the source file.";
      log("error", "Swap source file failed", message);
      toast("error", message);
      return null;
    }
  }, [folderPath, log, resolveMarkdownSelection, toast, updateExistingCard]);

  const openTextCardSource = useCallback(async (tile) => {
    if (!folderPath || tile?.type !== "canvas-text" || tile?.source !== CANVAS_TEXT_SOURCE_FILE || !tile?.file?.relativePath) {
      return false;
    }

    const item = await desktop.workspace.getItemForFilePath(folderPath, tile.file.relativePath).catch(() => null);
    if (!item?.filePath) {
      toast("error", "Source file no longer exists.");
      return false;
    }

    await desktop.workspace.openFile(item.filePath);
    return true;
  }, [folderPath, toast]);

  const moveTiles = useCallback((tileIds, origins, delta) => {
    const updatesById = {};

    tileIds.forEach((tileId) => {
      const origin = origins[tileId];

      if (!origin) {
        return;
      }

      if (origin.containerType === "rack" || origin.containerType === "rack-preview") {
        return;
      }

      updatesById[tileId] = {
        x: origin.x + delta.x,
        y: origin.y + delta.y,
      };
    });

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => ({
      ...page,
      cards: updateCards(page.cards, updatesById),
    })));
  }, [commitWorkspaceChange]);

  const createFolderTile = useCallback((preferredCenter = null) => {
    const centerPoint = preferredCenter ?? getViewportCenter();
    const timestamp = nowIso();
    const nextGroup = {
      id: crypto.randomUUID(),
      label: "Group",
      tileIds: [],
      x: Math.round(centerPoint.x - (GROUP_DEFAULT_WIDTH / 2)),
      y: Math.round(centerPoint.y - (GROUP_DEFAULT_HEIGHT / 2)),
      width: GROUP_DEFAULT_WIDTH,
      height: GROUP_DEFAULT_HEIGHT,
      color: "",
      background: "",
      createdAt: timestamp,
      updatedAt: timestamp,
      airpaste: {
        variant: "group",
      },
    };

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => ({
      ...page,
      groups: [...(Array.isArray(page.groups) ? page.groups : []), nextGroup],
    })));

    log("success", "Created empty group", { groupId: nextGroup.id, centerPoint });
    toast("success", "Group created.");
    return nextGroup;
  }, [commitWorkspaceChange, getViewportCenter, log, toast]);

  const createFolderFromSelection = useCallback((tileIds, preferredCenter = null) => {
    const normalizedTileIds = Array.isArray(tileIds)
      ? [...new Set(tileIds.filter((tileId) => typeof tileId === "string" && tileId.trim().length > 0))]
      : [];
    const centerPoint = preferredCenter ?? getViewportCenter();

    if (normalizedTileIds.length === 0) {
      return createFolderTile(centerPoint);
    }

    let createdGroup = null;

    commitWorkspaceChange((current) => {
      const activePage = getWorkspaceActivePage(current);
      const tileById = Object.fromEntries(activePage.cards.map((card) => [card.id, card]));
      const renderableEntries = getRenderableTileEntries(activePage.cards, tileById)
        .filter((entry) => normalizedTileIds.includes(entry.tile.id));
      const bounds = createGroupBoundsFromEntries(renderableEntries, centerPoint);
      const timestamp = nowIso();

      createdGroup = {
        id: crypto.randomUUID(),
        label: normalizedTileIds.length === 1 ? "Group" : `${normalizedTileIds.length} items`,
        tileIds: normalizedTileIds,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        color: "",
        background: "",
        createdAt: timestamp,
        updatedAt: timestamp,
        airpaste: {
          variant: "group",
        },
      };

      return updateCurrentActivePage(current, (page) => ({
        ...page,
        groups: [...(Array.isArray(page.groups) ? page.groups : []), createdGroup],
      }));
    });

    if (!createdGroup) {
      return null;
    }

    log("success", "Created group from selection", {
      groupId: createdGroup.id,
      tileIds: normalizedTileIds,
      count: normalizedTileIds.length,
    });
    toast("success", normalizedTileIds.length === 1 ? "1 tile grouped." : `${normalizedTileIds.length} tiles grouped.`);
    return createdGroup;
  }, [commitWorkspaceChange, createFolderTile, getViewportCenter, log, toast]);

  // Stacks (systems/stack/tileStack.js): pile the selected tiles up, or take
  // a pile apart again. Tiles inside a rack stay where they are.
  const stackTiles = useCallback((tileIds) => {
    let created = null;

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const ids = (Array.isArray(tileIds) ? tileIds : [])
        .filter((tileId) => !getRackByTileId(page.cards, tileId));
      const result = stackCards(page.cards, ids);

      if (!result) {
        return page;
      }

      created = result;
      return { ...page, cards: result.cards };
    }));

    if (created) {
      log("success", "Stacked tiles", { stackId: created.stackId, count: tileIds.length });
    }

    return created?.stackId ?? null;
  }, [commitWorkspaceChange, log]);

  const unstackTiles = useCallback((stackId) => {
    if (!stackId) {
      return false;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const cards = unstackCards(page.cards, stackId);
      return cards === page.cards ? page : { ...page, cards };
    }));
    log("info", "Ungrouped stack", { stackId });
    return true;
  }, [commitWorkspaceChange, log]);

  const moveStack = useCallback((stackId, dx, dy) => {
    if (!stackId || (!dx && !dy)) {
      return false;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const cards = moveStackCards(page.cards, stackId, dx, dy);
      return cards === page.cards ? page : { ...page, cards };
    }));
    return true;
  }, [commitWorkspaceChange]);

  // A tile dropped on another: the two go on a new rack
  // (tiles/rack/rackTogether.js). Merged groups (tiles/merge/model.js) are
  // no longer made this way; Unmerge still splits an old one. Returns the
  // new rack's id, or null.
  const mergeTiles = useCallback((dragTileId, targetTileId) => {
    let rackId = null;

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const result = rackTilesTogether(page.cards, dragTileId, targetTileId);

      if (!result) {
        return page;
      }

      rackId = result.rackId;
      return { ...page, cards: result.cards };
    }));

    if (rackId) {
      log("success", "Racked tiles together", { rackId, dragTileId, targetTileId });
    }

    return rackId;
  }, [commitWorkspaceChange, log]);

  const unmergeTiles = useCallback((frameId) => {
    if (!frameId) {
      return false;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const cards = unmergeGroup(page.cards, frameId);
      return cards ? { ...page, cards } : page;
    }));
    log("info", "Unmerged tiles", { frameId });
    return true;
  }, [commitWorkspaceChange, log]);

  const moveGroups = useCallback((groupIds, delta) => {
    const normalizedGroupIds = Array.isArray(groupIds)
      ? [...new Set(groupIds.filter((groupId) => typeof groupId === "string" && groupId.trim().length > 0))]
      : [];

    if (normalizedGroupIds.length === 0 || (!delta?.x && !delta?.y)) {
      return;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const nextGroups = Array.isArray(page.groups) ? page.groups.map((group) => {
        if (!normalizedGroupIds.includes(group.id)) {
          return group;
        }

        return {
          ...group,
          x: group.x + delta.x,
          y: group.y + delta.y,
          updatedAt: nowIso(),
        };
      }) : [];

      const movedTileIdSet = new Set(
        nextGroups
          .filter((group) => normalizedGroupIds.includes(group.id))
          .flatMap((group) => Array.isArray(group.tileIds) ? group.tileIds : []),
      );
      const nextCards = page.cards.map((card) => (
        movedTileIdSet.has(card.id)
          ? {
            ...card,
            x: card.x + delta.x,
            y: card.y + delta.y,
            updatedAt: nowIso(),
          }
          : card
      ));

      return {
        ...page,
        cards: nextCards,
        groups: nextGroups,
      };
    }));
  }, [commitWorkspaceChange]);

  const deleteGroups = useCallback((groupIds) => {
    const normalizedGroupIds = Array.isArray(groupIds)
      ? [...new Set(groupIds.filter((groupId) => typeof groupId === "string" && groupId.trim().length > 0))]
      : [];

    if (normalizedGroupIds.length === 0) {
      return;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => ({
      ...page,
      groups: (Array.isArray(page.groups) ? page.groups : []).filter((group) => !normalizedGroupIds.includes(group.id)),
    })));

    log("info", "Deleted selected groups", { groupIds: normalizedGroupIds, count: normalizedGroupIds.length });
    toast("success", normalizedGroupIds.length === 1 ? "Group deleted." : `${normalizedGroupIds.length} groups deleted.`);
  }, [commitWorkspaceChange, log, toast]);

  const bringTilesToFront = useCallback((tileIds) => {
    const rootTileIds = tileIds.filter((tileId) => (
      !getRackByTileId(workspace.cards, tileId)
    ));

    if (rootTileIds.length > 0) {
      reorderExistingCards(rootTileIds);
    }
  }, [reorderExistingCards, workspace.cards]);

  const addTileToRackCommand = useCallback((tileId, rackId, slotIndex = null) => {
    let nextRackCard = null;

    commitWorkspaceChange((current) => {
      const activePage = getWorkspaceActivePage(current);
      const result = addTileToRack(activePage.cards, tileId, rackId, slotIndex);

      if (!result?.rackCard) {
        return current;
      }

      nextRackCard = result.rackCard;
      return updateCurrentActivePage(current, (page) => ({
        ...page,
        cards: result.cards,
      }));
    });

    if (!nextRackCard) {
      return null;
    }

    log("success", "Tile attached to rack", { tileId, rackId, slotIndex });
    toast("success", "Tile mounted on rack.");
    return nextRackCard;
  }, [commitWorkspaceChange, log, toast]);

  const addTilesToRackCommand = useCallback((tileIds, rackId, slotIndex = null, tier = null) => {
    const normalizedTileIds = Array.isArray(tileIds)
      ? [...new Set(tileIds.filter(Boolean))]
      : [];

    if (!rackId || normalizedTileIds.length === 0) {
      return null;
    }

    let nextRackCard = null;

    commitWorkspaceChange((current) => {
      const activePage = getWorkspaceActivePage(current);
      let nextCards = activePage.cards;

      // Several tiles go in side by side, from the slot onward.
      normalizedTileIds.forEach((tileId, offset) => {
        const result = addTileToRack(
          nextCards,
          tileId,
          rackId,
          Number.isFinite(slotIndex) ? slotIndex + offset : null,
          Number.isFinite(tier) ? tier : null,
        );

        if (result?.rackCard) {
          nextCards = result.cards;
          nextRackCard = result.rackCard;
        }
      });

      return nextRackCard
        ? updateCurrentActivePage(current, (page) => ({
          ...page,
          cards: nextCards,
        }))
        : current;
    });

    if (!nextRackCard) {
      return null;
    }

    // No toast: the tile landing on the shelf is the feedback.
    log("success", "Tiles attached to rack", { rackId, tileIds: normalizedTileIds, slotIndex, tier });
    return nextRackCard;
  }, [commitWorkspaceChange, log]);

  const removeTileFromRackCommand = useCallback((tileId, rackId, dropPosition) => {
    const result = removeTileFromRack(workspace.cards, tileId, rackId, dropPosition);

    if (!result?.tile) {
      return null;
    }

    replaceWorkspaceCards(result.cards);
    log("info", "Tile detached from rack", { tileId, rackId, dropPosition });
    return result.tile;
  }, [log, replaceWorkspaceCards, workspace.cards]);

  const deleteTile = useCallback((tile) => {
    if (!tile?.id) {
      return;
    }

    try {
      deleteExistingCard(tile.id);
      log("info", `Deleted card ${tile.id}`);
      toast("success", "Tile deleted.");
      maybeRemark(toast, TILE_DELETE_QUIPS, "delete");
    } catch (deleteError) {
      const message = deleteError?.message || "Unable to delete this tile.";
      log("error", `Failed to delete card ${tile.id}`, message);
      toast("error", message);
    }
  }, [deleteExistingCard, log, toast]);

  const deleteTiles = useCallback((tileIds) => {
    const normalizedIds = Array.isArray(tileIds)
      ? [...new Set(tileIds.filter(Boolean))]
      : [];

    if (normalizedIds.length === 0) {
      return;
    }

    try {
      commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => ({
        ...page,
        cards: normalizedIds.reduce((nextCards, tileId) => removeCard(nextCards, tileId), page.cards),
      })));
      if (folderPath) {
        normalizedIds.forEach((tileId) => {
          void desktop.workspace.cancelLinkPreview(folderPath, tileId).catch(() => {});
        });
      }

      log("info", "Deleted selected tiles", {
        tileIds: normalizedIds,
        count: normalizedIds.length,
      });
      toast("success", normalizedIds.length === 1 ? "Tile deleted." : `${normalizedIds.length} tiles deleted.`);
      maybeRemark(toast, TILE_DELETE_QUIPS, "delete");
    } catch (deleteError) {
      const message = deleteError?.message || "Unable to delete these tiles.";
      log("error", "Failed to delete selected tiles", message);
      toast("error", message);
    }
  }, [commitWorkspaceChange, folderPath, log, toast]);

  // Tethers are made and cut on the canvas itself (drag tile to tile, click
  // a line), so they stay quiet: no toasts.
  const createTether = useCallback((a, b) => {
    let created = false;

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => {
      const nextPage = addTether(page, a, b);
      created = Boolean(nextPage);
      return nextPage ?? page;
    }));

    if (created) {
      log("info", "Tethered tiles", { a, b });
    }

    return created;
  }, [commitWorkspaceChange, log]);

  const cutTether = useCallback((tetherId) => {
    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => removeTether(page, tetherId)));
    log("info", "Cut tether", { tetherId });
  }, [commitWorkspaceChange, log]);

  // Radial menu: link the selected tiles one after another.
  const tetherSelectedTiles = useCallback((tileIds) => {
    const normalizedIds = Array.isArray(tileIds) ? [...new Set(tileIds.filter(Boolean))] : [];

    if (normalizedIds.length < 2) {
      toast("warn", "Select at least 2 tiles to tether.");
      return;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => chainTethers(page, normalizedIds)));
    log("info", "Tethered tiles", { tileIds: normalizedIds });
  }, [commitWorkspaceChange, log, toast]);

  const untetherTileCommand = useCallback((tileId) => {
    if (!tileId) {
      return;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => untetherTile(page, tileId)));
    log("info", "Cut all tethers of tile", { tileId });
  }, [commitWorkspaceChange, log]);

  // Where the tether simulation left tiles once everything settled:
  // { [tileId]: { x, y } } (top-left, world px).
  const setTilePositions = useCallback((positionsById) => {
    if (!positionsById || Object.keys(positionsById).length === 0) {
      return;
    }

    commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => ({
      ...page,
      cards: updateCards(page.cards, positionsById),
    })));
  }, [commitWorkspaceChange]);

  const updateTileFromMediaLoad = useCallback((tile, mediaWidth, mediaHeight) => {
    const isAtDefaultLinkSize = Number.isFinite(tile?.width) && Number.isFinite(tile?.height)
      && [LINK_CARD_SIZE, LINK_LEGACY_CARD_SIZE].some((size) => (
        Math.abs(tile.width - size.width) <= 1 && Math.abs(tile.height - size.height) <= 1
      ));

    // A video link (YouTube...) still at the default box is cut to 16:9 at
    // its own width, so the picture fills it instead of floating in a tall
    // empty frame. Once resized by hand it is left alone; inside the box the
    // frame letterboxes to the real aspect ratio (--video-media-aspect in
    // LinkTile.jsx).
    if (tile?.id && tile?.type === "link" && tile?.contentType === "video") {
      if (isAtDefaultLinkSize) {
        updateExistingCard(tile.id, { height: Math.round((tile.width * 9) / 16) });
      }

      return;
    }

    if (
      !tile?.id
      || tile?.type !== "link"
      // A noted tile is the image plus its note; its size follows the note.
      || tile?.note?.open === true
      // Pasted/dropped images are expected to resize to their real aspect
      // ratio right away. For a fetched preview thumbnail, only do this
      // once, while the tile is still at the untouched default size --
      // otherwise a later preview refresh (retryTilePreview) could silently
      // snap a tile the person deliberately resized back to "fit the image".
      || (tile?.contentKind !== LINK_CONTENT_KIND_IMAGE && !isAtDefaultLinkSize)
      || !Number.isFinite(mediaWidth)
      || !Number.isFinite(mediaHeight)
      || mediaWidth <= 0
      || mediaHeight <= 0
    ) {
      return;
    }

    const nextSize = getImageTileSize(mediaWidth, mediaHeight);

    if (
      Math.abs(tile.width - nextSize.width) <= 1
      && Math.abs(tile.height - nextSize.height) <= 1
    ) {
      return;
    }

    updateExistingCard(tile.id, {
      width: nextSize.width,
      height: nextSize.height,
      mediaAspectRatio: mediaWidth / mediaHeight,
    });
  }, [updateExistingCard]);

  const retryTilePreview = useCallback((tile) => {
    void refreshTilePreview(tile);
  }, [refreshTilePreview]);

  const openTileLink = useCallback(async (tile) => {
    if (tile?.type === FILE_CARD_TYPE) {
      const relativePath = tile.file?.relativePath ?? "";

      if (!folderPath || !relativePath) {
        throw new Error("Invalid file");
      }

      const item = await desktop.workspace.getItemForFilePath(folderPath, relativePath);

      if (!item?.filePath) {
        throw new Error("File no longer exists");
      }

      await desktop.workspace.openFile(item.filePath);
      return;
    }

    if (!tile?.url) {
      return;
    }

    const externalUrl = normalizeExternalUrl(tile.url);

    if (!externalUrl) {
      throw new Error("Invalid link");
    }

    await desktop.shell.openExternal(externalUrl);
  }, [folderPath]);

  const pasteFromClipboard = useCallback(async (event) => {
    if (!folderPath) {
      const clipboardItems = Array.from(event.clipboardData?.items ?? []);

      if (!event.clipboardData?.getData("text/plain")?.trim() && !clipboardItems.some((item) => item.type.startsWith("image/"))) {
        return;
      }

      event.preventDefault();
      log("warn", "Paste blocked because no folder is open");
      toast("warn", "Open a folder first so AirPaste knows where to save the board.");
      return;
    }

    // Pastes scatter at random inside the middle of the view rather than all
    // landing on its exact centre (systems/canvas/pastePlacement.js). The
    // sizes are close enough to keep the tile on screen; links and text are
    // estimated before their tile exists.
    const pastePoint = (size) => getPastePoint?.(size) ?? getViewportCenter();
    const clipboardData = event.clipboardData;
    const rawText = clipboardData?.getData("text/plain") ?? "";
    const text = rawText.trim();

    try {
      const pastedImage = await readClipboardImage(clipboardData);

      if (pastedImage?.dataUrl) {
        event.preventDefault();

        const imageTileSize = getImageTileSize(pastedImage.width, pastedImage.height);
        const centerPoint = pastePoint(imageTileSize);
        createNewLinkCard("", centerPoint, {
          contentKind: LINK_CONTENT_KIND_IMAGE,
          title: "Pasted image",
          description: "",
          image: pastedImage.dataUrl,
          siteName: "Image",
          status: "ready",
          mediaAspectRatio: pastedImage.width > 0 && pastedImage.height > 0
            ? (pastedImage.width / pastedImage.height)
            : null,
          width: imageTileSize.width,
          height: imageTileSize.height,
          asset: null,
          exactCenter: true,
        });

        log("success", "Pasted image into canvas view", {
          width: pastedImage.width,
          height: pastedImage.height,
          centerPoint,
        });
        toast("success", "Image dropped into view.");
        return;
      }
    } catch (pasteError) {
      event.preventDefault();
      const message = pasteError?.message || "Unable to paste that image.";
      log("error", "Image paste failed", message);
      toast("error", message);
      return;
    }

    if (!text) {
      return;
    }

    event.preventDefault();

    // Also a bare address like "amazon.co.uk/dp/..." (no https://).
    const pastedUrl = toPastedUrl(text);

    if (pastedUrl) {
      const centerPoint = pastePoint(PASTED_LINK_SIZE);
      log("info", "Pasted URL into canvas view", { url: pastedUrl, centerPoint });
      const tile = createNewLinkCard(pastedUrl, centerPoint, { exactCenter: true });
      toast("info", "Ahh, what a boring link. Fine. I will stare into it for you.", {
        source: "eye",
        presentation: "oracle",
        rays: true,
        wordByWord: true,
        durationMs: 5200,
      });
      void queueLinkPreview(tile);
      return;
    }

    const centerPoint = pastePoint(PASTED_TEXT_SIZE);
    const textTile = createTextCard(centerPoint, { text: rawText });
    if (textTile) {
      log("success", "Pasted text into canvas view", {
        characterCount: rawText.length,
        centerPoint,
      });
    }
  }, [
    createTextCard,
    createNewLinkCard,
    folderPath,
    getPastePoint,
    getViewportCenter,
    log,
    queueLinkPreview,
    toast,
  ]);

  const createLinkFromClipboard = useCallback(async (preferredCenter = null) => {
    if (!folderPath) {
      log("warn", "New link blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return null;
    }

    let clipboardText = "";

    try {
      clipboardText = await navigator.clipboard?.readText?.() ?? "";
    } catch (clipboardError) {
      const message = clipboardError?.message || "Could not read the clipboard.";
      log("warn", "Clipboard read failed for link creation", message);
      toast("warn", message);
      return null;
    }

    const clipboardUrl = toPastedUrl(clipboardText);

    if (!clipboardUrl) {
      toast("warn", "Copy a URL first, then try Link.");
      return null;
    }

    const centerPoint = preferredCenter ?? getViewportCenter();
    const tile = createNewLinkCard(clipboardUrl, centerPoint);
    toast("info", "Ahh, what a boring link. Fine. I will stare into it for you.", {
      source: "eye",
      presentation: "oracle",
      rays: true,
      wordByWord: true,
      durationMs: 5200,
    });
    void queueLinkPreview(tile);
    return tile;
  }, [createNewLinkCard, folderPath, getViewportCenter, log, queueLinkPreview, toast]);

  const importResolvedDrop = useCallback(async (resolvedDrop, dropWorldPoint) => {
    if (!folderPath) {
      log("warn", "Drop import blocked because no folder is open");
      toast("warn", "Open a folder first.");
      return {
        createdImageCount: 0,
        createdFileCount: 0,
        createdBookmarkCount: 0,
        rejectedItems: resolvedDrop?.rejectedItems ?? [],
      };
    }

    if (!canvasFilePath) {
      const message = "Drop import failed because the active canvas could not be resolved.";
      log("error", "Drop import failed", message);
      toast("error", message);
      return {
        createdImageCount: 0,
        createdFileCount: 0,
        createdBookmarkCount: 0,
        rejectedItems: resolvedDrop?.rejectedItems ?? [],
      };
    }

    const acceptedItems = Array.isArray(resolvedDrop?.acceptedItems) ? resolvedDrop.acceptedItems : [];
    const dropCenters = getDropSpreadCenters(dropWorldPoint ?? getViewportCenter(), acceptedItems.length);
    const rejectedItems = [...(resolvedDrop?.rejectedItems ?? [])];
    const createdCards = [];
    const previewQueue = [];
    let createdImageCount = 0;
    let createdFileCount = 0;
    let createdBookmarkCount = 0;

    for (let index = 0; index < acceptedItems.length; index += 1) {
      const entry = acceptedItems[index];
      const preferredCenter = dropCenters[index] ?? getViewportCenter();

      if (entry.intent === "import-image") {
        try {
          const importedAsset = await desktop.workspace.importImageAsset(
            folderPath,
            {
              fileName: entry.item.name,
              mimeType: entry.item.mimeType,
              sourcePath: entry.item.sourcePath,
              sizeBytes: entry.item.sizeBytes,
            },
          );
          const nextSize = getImageTileSize(importedAsset.width, importedAsset.height);

          createdCards.push(createLinkCard(workspace.cards.concat(createdCards), workspace.viewport, "", preferredCenter, {
            contentKind: LINK_CONTENT_KIND_IMAGE,
            title: importedAsset.fileName || entry.item.name,
            description: "",
            image: importedAsset.relativePath,
            siteName: "Image",
            status: "ready",
            width: nextSize.width,
            height: nextSize.height,
            asset: importedAsset,
          }));
          createdImageCount += 1;
        } catch (importError) {
          const detail = importError?.message || `Unable to import "${entry.item.name}".`;
          rejectedItems.push({
            item: entry.item,
            reason: "asset-import-failed",
            detail,
          });
          log("error", "Image import failed", detail);
        }

        continue;
      }

      if (entry.intent === "import-file") {
        try {
          const importedFiles = await desktop.workspace.importFiles(folderPath, [entry.item.sourcePath], "");
          const importedFile = Array.isArray(importedFiles) ? importedFiles[0] : null;
          const relativePath = importedFile?.path ?? "";
          const fileName = getPathFileName(importedFile?.filePath || relativePath || entry.item.name) || entry.item.name;
          const extension = getFileExtensionLabel(fileName, entry.item.extension);

          if (!relativePath) {
            throw new Error(`Unable to import "${entry.item.name}".`);
          }

          createdCards.push(createFileCard(workspace.cards.concat(createdCards), workspace.viewport, preferredCenter, {
            title: fileName,
            file: {
              relativePath,
              fileName,
              extension,
              mimeType: entry.item.mimeType,
              sizeBytes: entry.item.sizeBytes,
            },
          }));
          createdFileCount += 1;
        } catch (importError) {
          const detail = importError?.message || `Unable to import "${entry.item.name}".`;
          rejectedItems.push({
            item: entry.item,
            reason: "file-import-failed",
            detail,
          });
          log("error", "File import failed", detail);
        }

        continue;
      }

      if (entry.intent === "create-bookmark") {
        const tile = createLinkCard(workspace.cards.concat(createdCards), workspace.viewport, entry.item.url, preferredCenter, {
          contentKind: LINK_CONTENT_KIND_BOOKMARK,
        });
        createdCards.push(tile);
        previewQueue.push(tile);
        createdBookmarkCount += 1;
      }
    }

    if (createdCards.length > 0) {
      commitWorkspaceChange((current) => updateCurrentActivePage(current, (page) => ({
        ...page,
        cards: [...page.cards, ...createdCards],
      })));
      previewQueue.forEach((tile) => {
        void queueLinkPreview(tile);
      });
    }

    const successMessage = formatDropSuccessMessage(createdImageCount, createdFileCount, createdBookmarkCount);

    if (successMessage) {
      log("success", "Drop import completed", {
        createdImageCount,
        createdFileCount,
        createdBookmarkCount,
      });
      toast("success", successMessage);
    }

    const rejectionMessage = formatDropRejectionMessage(rejectedItems);

    if (rejectionMessage) {
      log("warn", "Drop import completed with rejections", rejectionMessage);
      toast(createdImageCount + createdFileCount + createdBookmarkCount > 0 ? "warn" : "error", rejectionMessage);
    }

    return {
      createdImageCount,
      createdFileCount,
      createdBookmarkCount,
      rejectedItems,
    };
  }, [
    canvasFilePath,
    commitWorkspaceChange,
    folderPath,
    getViewportCenter,
    log,
    queueLinkPreview,
    toast,
    workspace.cards,
    workspace.viewport,
  ]);

  const replaceTiles = useCallback((tiles) => {
    replaceWorkspaceCards(tiles);
  }, [replaceWorkspaceCards]);

  const commitCurrentWorkspace = useCallback(() => {
    commitWorkspaceChange((current) => current);
  }, [commitWorkspaceChange]);

  const cancelPendingWorkspaceChange = useCallback(() => {
    discardWorkspaceDraft();
  }, [discardWorkspaceDraft]);

  return useMemo(() => ({
    createCalendar,
    createChecklist,
    createCode,
    createCounter,
    createWeather,
    createDeadline,
    createNote,
    createTextCard,
    createProgress,
    createRack,
    createTable,
    createTextBox,
    createSticky,
    createFolderSticky,
    createCodeFileSticky,
    createNoteSticky,
    createPaperNote,
    addNoteFromVault,
    convertTextCardToFile,
    openTextCardSource,
    swapTextCardSource,
    createLinkFromClipboard,
    createFolderTile,
    createFolderFromSelection,
    stackTiles,
    unstackTiles,
    moveStack,
    mergeTiles,
    unmergeTiles,
    addTileToRack: addTileToRackCommand,
    addTilesToRack: addTilesToRackCommand,
    removeTileFromRack: removeTileFromRackCommand,
    deleteTile,
    deleteTiles,
    deleteGroups,
    tetherSelectedTiles,
    untetherTile: untetherTileCommand,
    createTether,
    cutTether,
    setTilePositions,
    openTileLink,
    openWorkspaceFolder,
    pasteFromClipboard,
    queueLinkPreview,
    moveTiles,
    moveGroups,
    bringTilesToFront,
    cancelPendingWorkspaceChange,
    commitCurrentWorkspace,
    replaceTiles,
    importResolvedDrop,
    refreshRecoverableTilePreviews,
    refreshTilePreview,
    retryTilePreview,
    updateTileFromMediaLoad,
    captureTileWebclip,
    captureTileArticle,
    setLinkPreviewMode,
  }), [
    addTileToRackCommand,
    addTilesToRackCommand,
    createCalendar,
    createChecklist,
    createCode,
    createCounter,
    createWeather,
    createDeadline,
    createNote,
    createTextCard,
    createProgress,
    createRack,
    createTable,
    createTextBox,
    createSticky,
    createFolderSticky,
    createCodeFileSticky,
    createNoteSticky,
    createPaperNote,
    addNoteFromVault,
    convertTextCardToFile,
    openTextCardSource,
    swapTextCardSource,
    createLinkFromClipboard,
    createFolderTile,
    createFolderFromSelection,
    stackTiles,
    unstackTiles,
    moveStack,
    mergeTiles,
    unmergeTiles,
    deleteTile,
    deleteTiles,
    deleteGroups,
    tetherSelectedTiles,
    untetherTileCommand,
    createTether,
    cutTether,
    setTilePositions,
    openTileLink,
    openWorkspaceFolder,
    pasteFromClipboard,
    importResolvedDrop,
    queueLinkPreview,
    moveTiles,
    moveGroups,
    bringTilesToFront,
    cancelPendingWorkspaceChange,
    commitCurrentWorkspace,
    replaceTiles,
    removeTileFromRackCommand,
    refreshRecoverableTilePreviews,
    refreshTilePreview,
    retryTilePreview,
    updateTileFromMediaLoad,
    captureTileWebclip,
    captureTileArticle,
    setLinkPreviewMode,
  ]);
}
