import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyInPageScope } from "../systems/canvas/splitView";
import { AppContext } from "./AppContext";
import { useTabs } from "./useTabs";
import { useToast } from "../hooks/useToast";
import { maybeRemark, WORKSPACE_OPEN_QUIPS } from "../lib/eyeCommentary";
import { recallCanvasLayout, rememberCanvasLayout } from "../lib/canvasLayoutCache";
import {
  createWorkspacePage,
  removeWorkspacePage,
  createCanvasTextCard,
  createEmptyWorkspace,
  createCalendarCard,
  createChecklistCard,
  createCodeCard,
  createCounterCard,
  createWeatherCard,
  createDeadlineCard,
  createLinkCard,
  createPaperNoteCard,
  createProgressCard,
  createRackCard,
  createStickerCard,
  createTableCard,
  createTextBoxCard,
  getViewportOnlyPageChanges,
  getWorkspaceActivePage,
  isBookmarkLinkCard,
  isSameJsonValue,
  normalizeWorkspace,
  WORKSPACE_SCHEMA_VERSION,
  removeCard,
  reorderCards,
  replaceCards,
  reuseUnchangedCards,
  updateCard,
  updateCards,
  withActivePageMirror,
} from "../lib/workspace";
import { clearCanvasPathKeyedRefs, migrateCanvasPathKeyedRefs } from "../lib/canvasPathKeyedRefs";
import { desktop, parseCanvasConflictError, parseDomeSyncPendingError } from "../lib/desktop";
import { bumpCanvasThumbnailVersion } from "../lib/canvasThumbnail";
import { renderCanvasThumbnail } from "../lib/canvasThumbnailRender";
import { recordSaveSample } from "../lib/perf";
import {
  createTestingTilesWorkspace,
  isPreviewDebugModeEnabled,
  TESTING_TILES_CANVAS_FILE_NAME,
  TESTING_TILES_CANVAS_NAME,
} from "../lib/testingTiles";
import { areDrawingObjectsEqual } from "../systems/drawing/drawingTypes";

const CANVAS_SAVE_DELAY_MS = 420;
// Pan/zoom-only changes wait longer: each save still makes the main process
// rewrite the whole canvas file, so saving on every brief pause in a pan
// churns the disk (and cloud sync) for nothing. Closing the tab or window
// still flushes immediately (flushAllPendingCanvasSaves).
const CANVAS_VIEWPORT_SAVE_DELAY_MS = 2000;
const BOOT_MIN_DURATION_MS = 680;
const DEFAULT_WORKSPACE_HISTORY_LIMIT = 8;
const PREVIEW_UNAVAILABLE_MESSAGE = "Link previews are temporarily unavailable.";
const WORKSPACE_HISTORY_LIMIT_STORAGE_KEY = "airpaste.workspaceHistoryLimit";
const MIN_WORKSPACE_HISTORY_LIMIT = 1;
const MAX_WORKSPACE_HISTORY_LIMIT = 20;

function getWorkspaceHistoryLimit() {
  if (typeof window === "undefined" || !window.localStorage) {
    return DEFAULT_WORKSPACE_HISTORY_LIMIT;
  }

  const rawValue = window.localStorage.getItem(WORKSPACE_HISTORY_LIMIT_STORAGE_KEY);
  const parsedValue = Number.parseInt(rawValue ?? "", 10);

  if (!Number.isFinite(parsedValue)) {
    return DEFAULT_WORKSPACE_HISTORY_LIMIT;
  }

  return Math.max(MIN_WORKSPACE_HISTORY_LIMIT, Math.min(MAX_WORKSPACE_HISTORY_LIMIT, parsedValue));
}

function normalizeFsPath(value) {
  return String(value ?? "").replaceAll("\\", "/");
}

function isSameOrDescendantPath(targetPath, basePath) {
  const normalizedTarget = normalizeFsPath(targetPath);
  const normalizedBase = normalizeFsPath(basePath);
  return normalizedTarget === normalizedBase || normalizedTarget.startsWith(`${normalizedBase}/`);
}

// Mirrors main/share/canvasShare.js SHARE_FILE_EXTENSION.
function isShareBundlePath(value) {
  return typeof value === "string" && value.toLowerCase().endsWith(".airpaste-share");
}

function areSamePath(leftPath, rightPath) {
  const left = normalizeFsPath(leftPath).toLowerCase();
  const right = normalizeFsPath(rightPath).toLowerCase();
  return left === right;
}

function logPreviewDebug(event, payload = {}) {
  if (!isPreviewDebugModeEnabled()) {
    return;
  }

  console.debug(`[preview:renderer] ${event}`, payload);
}

function isTerminalPreviewState(card) {
  const status = typeof card?.status === "string" ? card.status.trim().toLowerCase() : "";
  const previewStatus = typeof card?.previewStatus === "string" ? card.previewStatus.trim().toLowerCase() : "";
  const diagnosticsStatus = typeof card?.previewDiagnostics?.finalPreviewStatus === "string"
    ? card.previewDiagnostics.finalPreviewStatus.trim().toLowerCase()
    : "";

  return ["ready", "fallback", "blocked", "error"].includes(status)
    || ["ready", "fallback", "blocked", "error"].includes(previewStatus)
    || ["ready", "fallback", "blocked", "error"].includes(diagnosticsStatus);
}

function areObjectsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return !a && !b;

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);

  if (keysA.length !== keysB.length) {
    return false;
  }

  return keysA.every((key) => a[key] === b[key]);
}

function areStructuredObjectsEqual(a, b) {
  if (a === b) return true;
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

// A full data compare: the old top-level `===` check failed on nested
// objects normalizeCard rebuilds every time (layout, style, items...), so
// every workspace looked changed and the store never bailed out.
function areCardsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;

  return isSameJsonValue(a, b);
}


function areDrawingsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.version !== b.version) return false;

  const aObjects = Array.isArray(a.objects) ? a.objects : [];
  const bObjects = Array.isArray(b.objects) ? b.objects : [];

  if (aObjects.length !== bObjects.length) {
    return false;
  }

  for (let index = 0; index < aObjects.length; index += 1) {
    if (!areDrawingObjectsEqual(aObjects[index], bObjects[index])) {
      return false;
    }
  }

  return true;
}

function areStructuredArraysEqual(a, b) {
  if (a === b) return true;
  return JSON.stringify(Array.isArray(a) ? a : []) === JSON.stringify(Array.isArray(b) ? b : []);
}

function areWorkspacePagesEqual(a = [], b = []) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }

  for (let index = 0; index < a.length; index += 1) {
    const leftPage = a[index];
    const rightPage = b[index];

    if (
      leftPage?.id !== rightPage?.id
      || leftPage?.name !== rightPage?.name
      || (leftPage?.icon ?? null) !== (rightPage?.icon ?? null)
      || (leftPage?.color ?? null) !== (rightPage?.color ?? null)
      || !areObjectsEqual(leftPage?.viewport, rightPage?.viewport)
      || !areObjectsEqual(leftPage?.view, rightPage?.view)
      || !areDrawingsEqual(leftPage?.drawings, rightPage?.drawings)
      || !areStructuredArraysEqual(leftPage?.edges, rightPage?.edges)
      || !areStructuredArraysEqual(leftPage?.groups, rightPage?.groups)
      || !areStructuredArraysEqual(leftPage?.tethers, rightPage?.tethers)
      || !areStructuredObjectsEqual(leftPage?.airpaste, rightPage?.airpaste)
    ) {
      return false;
    }

    const leftCards = Array.isArray(leftPage?.cards) ? leftPage.cards : [];
    const rightCards = Array.isArray(rightPage?.cards) ? rightPage.cards : [];

    if (leftCards.length !== rightCards.length) {
      return false;
    }

    for (let cardIndex = 0; cardIndex < leftCards.length; cardIndex += 1) {
      if (!areCardsEqual(leftCards[cardIndex], rightCards[cardIndex])) {
        return false;
      }
    }
  }

  return true;
}

function areWorkspacesEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;

  if (
    a.version !== b.version
    || a.name !== b.name
    || a.activePageId !== b.activePageId
    || !areWorkspacePagesEqual(a.pages, b.pages)
  ) {
    return false;
  }
  return true;
}

function mergeCanvasDirtyFields(currentFields = null, nextFields = null) {
  return {
    pages: Boolean(currentFields?.pages || nextFields?.pages),
    activePageId: Boolean(currentFields?.activePageId || nextFields?.activePageId),
    name: Boolean(currentFields?.name || nextFields?.name),
    airpaste: Boolean(currentFields?.airpaste || nextFields?.airpaste),
  };
}

function getCanvasDirtyFields(previousWorkspace, nextWorkspace) {
  if (!nextWorkspace) {
    return {
      pages: false,
      activePageId: false,
      name: false,
      airpaste: false,
    };
  }

  if (!previousWorkspace) {
    return {
      pages: true,
      activePageId: true,
      name: true,
      airpaste: true,
    };
  }

  return {
    pages: previousWorkspace.pages !== nextWorkspace.pages,
    activePageId: previousWorkspace.activePageId !== nextWorkspace.activePageId,
    name: previousWorkspace.name !== nextWorkspace.name,
    airpaste: !areStructuredObjectsEqual(previousWorkspace.airpaste, nextWorkspace.airpaste),
  };
}


function buildCanvasSavePayload(workspace, dirtyFields = null, lastSavedWorkspace = null) {
  const payload = {};

  if (dirtyFields?.pages) {
    const pageViewports = getViewportOnlyPageChanges(lastSavedWorkspace?.pages, workspace?.pages);
    if (pageViewports) {
      payload.pageViewports = pageViewports;
    } else {
      payload.pages = Array.isArray(workspace?.pages) ? workspace.pages : [];
    }
  }

  if (dirtyFields?.activePageId) {
    payload.activePageId = workspace?.activePageId ?? null;
  }

  if (dirtyFields?.name && typeof workspace?.name === "string") {
    payload.name = workspace.name;
  }

  if (dirtyFields?.airpaste) {
    payload.airpaste = workspace?.airpaste ?? null;
  }

  return payload;
}

function createWorkspaceHistory(workspace, limit = getWorkspaceHistoryLimit()) {
  return {
    past: [],
    present: normalizeWorkspace(workspace),
    future: [],
    limit,
  };
}

function normalizeWorkspaceHistory(entry) {
  if (
    entry
    && typeof entry === "object"
    && Array.isArray(entry.past)
    && entry.present
    && Array.isArray(entry.future)
  ) {
    // Every history is built from already-normalized workspaces
    // (createWorkspaceHistory, updateWorkspaceState, undo/redo), so return it
    // as-is. Re-normalizing here rebuilt the present workspace and every undo
    // snapshot -- whole canvases, embedded images included -- on each call
    // (every pan, drag and save), and gave every tile a new identity.
    const limit = Number.isFinite(entry.limit) ? Math.max(1, Math.round(entry.limit)) : getWorkspaceHistoryLimit();
    if (entry.limit === limit && entry.past.length <= limit) {
      return entry;
    }

    return {
      ...entry,
      past: entry.past.slice(-limit),
      limit,
    };
  }

  return createWorkspaceHistory(entry ?? createEmptyWorkspace());
}

function sanitizeWorkspaceForPreviewAvailability(workspace, previewEnabled) {
  const safeWorkspace = normalizeWorkspace(workspace);

  if (previewEnabled !== false) {
    return safeWorkspace;
  }

  let changed = false;
  const nextPages = safeWorkspace.pages.map((page) => {
    const nextCards = page.cards.map((card) => {
      if (!isBookmarkLinkCard(card) || card.status !== "loading") {
        return card;
      }

      changed = true;
      return {
        ...card,
        status: "error",
        previewStatus: "disabled",
        previewError: card.previewError?.trim() || PREVIEW_UNAVAILABLE_MESSAGE,
      };
    });

    return nextCards === page.cards ? page : { ...page, cards: nextCards };
  });

  if (!changed) {
    return safeWorkspace;
  }

  return {
    ...safeWorkspace,
    pages: nextPages,
  };
}

function updateActivePageDocument(currentWorkspace, updater) {
  const currentActivePage = getWorkspaceActivePage(currentWorkspace);
  const nextPages = currentWorkspace.pages.map((page) => (
    page.id === currentActivePage.id
      ? updater(page)
      : page
  ));

  return {
    ...currentWorkspace,
    activePageId: currentActivePage.id,
    pages: nextPages,
  };
}

function createHomeState() {
  return {
    workspace: null,
    currentFolderPath: "",
    folders: [],
    files: [],
    allFiles: [],
    recentItems: [],
    starredItems: [],
    uiState: null,
  };
}

function createDomesState() {
  return {
    activeDomeId: null,
    recentDomes: [],
  };
}

export function AppProvider({ children }) {
  const { activeTab, openTab, closeTabsForEntity, rebindTabEntity, showHomeTab, registerBeforeCloseTab } = useTabs();
  const { toast } = useToast();
  const [booting, setBooting] = useState(true);
  // Set while loadFolder is retrying a Dome whose files look mid-sync
  // (cloud sync client still downloading) instead of either giving up or
  // fabricating fresh defaults in their place. See loadFolder/overrideSyncWait.
  const [bootSyncPending, setBootSyncPending] = useState(null);
  const bootSyncOverrideRef = useRef(false);
  const [folderPath, setFolderPath] = useState(null);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [homeData, setHomeData] = useState(createHomeState());
  const [domesState, setDomesState] = useState(createDomesState());
  const [folderLoading, setFolderLoading] = useState(false);
  const [trackedLoadingCount, setTrackedLoadingCount] = useState(0);
  const [loadingLabel, setLoadingLabel] = useState("Loading");
  const [error, setError] = useState("");
  const [workspacesByPath, setWorkspacesByPath] = useState({});
  const [canvasClipboard, setCanvasClipboardState] = useState(null);
  const [canvasInteractionVersion, setCanvasInteractionVersion] = useState(0);
  // Canvases saveCanvas refused to overwrite because the file changed on
  // disk since this session last synced with it (another PC's edit arriving
  // via cloud sync, most often). Keyed by canvas path -> { theirUpdatedAt,
  // detectedAt }; see flushCanvasSave and resolveCanvasConflict*.
  const [canvasConflicts, setCanvasConflicts] = useState({});

  const saveTimeoutRef = useRef(null);
  const skipCanvasSaveRef = useRef({});
  const pendingCanvasSaveRef = useRef({});
  const pendingCanvasDirtyFieldsRef = useRef({});
  const canvasInteractionStateRef = useRef({});
  const lastSavedCanvasWorkspaceRef = useRef({});
  const lastObservedCanvasWorkspaceRef = useRef({});
  const workspaceDraftBaseRef = useRef({});
  const workspacesRef = useRef(workspacesByPath);
  const activeCanvasPathRef = useRef(null);
  const pageScopeRef = useRef(null);
  // Split screen / floating view: canvas a call should act on instead of the
  // active tab's (see runInCanvasScope).
  const fileScopeRef = useRef(null);
  const auxSaveTimeoutsRef = useRef({});
  const [auxCanvasPaths, setAuxCanvasPathsState] = useState([]);
  // Home's board canvas (.airpaste/home-board.canvas), while Home shows it:
  // autosaved like the canvases in a split pane or floating view.
  const [homeBoardPath, setHomeBoardPath] = useState(null);
  const canvasClipboardRef = useRef(null);
  // The on-disk updatedAt this session last synced its in-memory copy of a
  // canvas with -- from loadCanvas, or from that canvas's own previous
  // successful save. Compared against the real file on every save to detect
  // a conflict; see flushCanvasSave.
  const canvasDiskUpdatedAtRef = useRef({});
  // Tail of each canvas's queue of off-screen rewrites (rewriteCanvasFile).
  const canvasRewriteQueueRef = useRef({});
  // One-shot per-path flag: the next save for this path should snapshot
  // whatever's currently on disk into history even if the normal throttle
  // would otherwise skip it. Set by resolveCanvasConflictKeepMine, since an
  // explicit conflict override is the highest-risk overwrite there is.
  const forceHistorySnapshotRef = useRef({});
  const canvasConflictsRef = useRef(canvasConflicts);
  // In-flight loadCanvas calls by path, so opening a tab (which loads the
  // file) and the active-tab hydrate don't each read a huge file twice.
  const canvasLoadsRef = useRef({});

  const loadCanvasDoc = useCallback((filePath) => {
    const inFlight = canvasLoadsRef.current[filePath];
    if (inFlight) return inFlight;
    const load = desktop.workspace.loadCanvas(filePath)
      .then((doc) => {
        rememberCanvasLayout(doc.filePath, doc.workspace);
        return doc;
      })
      .finally(() => {
        delete canvasLoadsRef.current[filePath];
      });
    canvasLoadsRef.current[filePath] = load;
    return load;
  }, []);

  // Stable handle on every canvas-path-keyed save-tracking ref, for
  // migrateCanvasPathKeyedRefs/clearCanvasPathKeyedRefs to walk when a path
  // is renamed or deleted. The refs themselves never change identity, so
  // memoizing with an empty dependency array keeps this array reference
  // stable too.
  const canvasSaveTrackingRefs = useMemo(() => [
    pendingCanvasSaveRef,
    pendingCanvasDirtyFieldsRef,
    lastSavedCanvasWorkspaceRef,
    lastObservedCanvasWorkspaceRef,
    skipCanvasSaveRef,
    canvasInteractionStateRef,
    canvasDiskUpdatedAtRef,
    forceHistorySnapshotRef,
  ], []);

  useEffect(() => {
    workspacesRef.current = workspacesByPath;
    activeCanvasPathRef.current = activeTab?.type === "canvas" ? activeTab.entityId : null;
  }, [activeTab, workspacesByPath]);

  useEffect(() => {
    canvasConflictsRef.current = canvasConflicts;
  }, [canvasConflicts]);

  const clearCanvasConflict = useCallback((canvasPath) => {
    setCanvasConflicts((prev) => {
      if (!(canvasPath in prev)) return prev;
      const next = { ...prev };
      delete next[canvasPath];
      return next;
    });
  }, []);

  // Performs an immediate (non-debounced) save for one canvas if it has a
  // pending dirty save, regardless of whether it's the currently active tab.
  // This is the one function that must run to completion before any code
  // path discards a canvas's in-memory state (closing its tab, switching
  // domes, quitting the app) -- otherwise whatever hasn't been written to
  // disk yet is gone for good, with no history to recover it from. Mirrors
  // the debounced autosave's own save logic exactly, just parameterized by
  // path and runnable on demand instead of waiting for CANVAS_SAVE_DELAY_MS.
  const flushCanvasSave = useCallback(async (canvasPath) => {
    if (!canvasPath || !pendingCanvasSaveRef.current[canvasPath]) {
      return;
    }

    // Already known to conflict with a newer on-disk version -- don't retry
    // the same save again (it would just fail the same way every autosave
    // tick) until the user resolves it via the conflict dialog. The edits
    // stay marked pending/dirty in memory, never discarded.
    if (canvasConflictsRef.current[canvasPath]) {
      return;
    }

    const canvas = workspacesRef.current[canvasPath];
    // Never save a canvas this session hasn't loaded: there is nothing real
    // to write, only the blank placeholder normalizeWorkspaceHistory makes.
    if (!canvas?.present) {
      return;
    }
    const workspaceToSave = normalizeWorkspaceHistory(canvas).present;
    if (!workspaceToSave) {
      return;
    }

    const dirtyFields = pendingCanvasDirtyFieldsRef.current[canvasPath];
    const savePayload = buildCanvasSavePayload(
      workspaceToSave,
      dirtyFields,
      lastSavedCanvasWorkspaceRef.current[canvasPath] ?? null,
    );
    const changedKeys = Object.keys(savePayload);

    if (!changedKeys.length) {
      pendingCanvasSaveRef.current[canvasPath] = false;
      return;
    }

    const totalStart = typeof performance !== "undefined" ? performance.now() : Date.now();

    const forceHistorySnapshot = Boolean(forceHistorySnapshotRef.current[canvasPath]);
    delete forceHistorySnapshotRef.current[canvasPath];

    // `serializeMs` is the time the UI thread spends handing the payload to
    // IPC (Electron structured-clones it synchronously inside invoke). The
    // payload is not JSON.stringify'd here: that was only used to measure its
    // size and cost a second full pass over every embedded image per save.
    let serializeMs = 0;

    try {
      const savePromise = desktop.workspace.saveCanvas(canvasPath, savePayload, {
        partial: true,
        returnWorkspace: false,
        changedKeys,
        // No expectedUpdatedAt: saves are last-write-wins. The "changed
        // elsewhere" conflict prompt fired on ordinary edits (mtime drift
        // from cloud sync) and was removed; Version History still snapshots
        // what's on disk before overwriting it.
        forceHistorySnapshot,
      });
      serializeMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - totalStart;
      const saveResult = await savePromise;

      if (saveResult?.updatedAt) {
        canvasDiskUpdatedAtRef.current[canvasPath] = saveResult.updatedAt;
      }
      clearCanvasConflict(canvasPath);
      rememberCanvasLayout(canvasPath, workspaceToSave);

      const saveEnd = typeof performance !== "undefined" ? performance.now() : Date.now();
      const latestCanvas = workspacesRef.current[canvasPath];
      const latestWorkspace = normalizeWorkspaceHistory(latestCanvas).present;
      const hasNewerChanges = latestWorkspace !== workspaceToSave;
      // What's on disk now, whether or not newer edits arrived meanwhile:
      // the next save's viewport-only diff must compare against it.
      lastSavedCanvasWorkspaceRef.current[canvasPath] = workspaceToSave;

      if (hasNewerChanges) {
        pendingCanvasSaveRef.current[canvasPath] = true;
        pendingCanvasDirtyFieldsRef.current[canvasPath] = mergeCanvasDirtyFields(
          pendingCanvasDirtyFieldsRef.current[canvasPath],
          getCanvasDirtyFields(workspaceToSave, latestWorkspace),
        );
      } else {
        pendingCanvasSaveRef.current[canvasPath] = false;
        pendingCanvasDirtyFieldsRef.current[canvasPath] = {
          pages: false, activePageId: false, name: false, airpaste: false,
        };
      }

      recordSaveSample({
        path: canvasPath,
        serializeMs,
        saveMs: saveEnd - totalStart - serializeMs,
        totalMs: saveEnd - totalStart,
        status: "success",
      });
    } catch (saveError) {
      const saveEnd = typeof performance !== "undefined" ? performance.now() : Date.now();
      // Never discard the local edit on a failed save, conflict or
      // otherwise -- it stays marked dirty/pending so nothing is lost; the
      // conflict dialog (or the next autosave retry, for a transient error)
      // is what moves it forward from here.
      pendingCanvasSaveRef.current[canvasPath] = true;
      const conflict = parseCanvasConflictError(saveError);

      recordSaveSample({
        path: canvasPath,
        serializeMs,
        saveMs: saveEnd - totalStart - serializeMs,
        totalMs: saveEnd - totalStart,
        status: conflict ? "conflict" : "error",
      });

      if (conflict) {
        setCanvasConflicts((prev) => ({
          ...prev,
          [canvasPath]: { theirUpdatedAt: conflict.updatedAt, detectedAt: Date.now() },
        }));
        if (canvasPath !== activeCanvasPathRef.current) {
          const title = workspacesRef.current[canvasPath]?.present?.name || "A canvas";
          toast("warning", `"${title}" changed elsewhere and needs your attention before it can save.`);
        }
      } else {
        setError(saveError.message || "Unable to save the current canvas.");
      }
    }
  }, [clearCanvasConflict, setError, toast]);

  // Flushes every canvas with an unsaved pending change, not just the active
  // one -- used right before anything abandons in-memory workspace state
  // wholesale (switching/closing domes, quitting the app).
  const flushAllPendingCanvasSaves = useCallback(async () => {
    const pendingPaths = Object.keys(pendingCanvasSaveRef.current).filter(
      (path) => pendingCanvasSaveRef.current[path],
    );

    if (pendingPaths.length === 0) {
      return;
    }

    clearTimeout(saveTimeoutRef.current);
    await Promise.all(pendingPaths.map((path) => flushCanvasSave(path)));
  }, [flushCanvasSave]);

  // Resolves a recorded conflict by overwriting the on-disk version with
  // this session's in-memory edits. Snapshots whatever is currently on disk
  // into history first (forced, bypassing the normal throttle) so the other
  // side of the conflict is never just gone -- it can always be recovered
  // from Version History afterward.
  const resolveCanvasConflictKeepMine = useCallback(async (canvasPath) => {
    const conflict = canvasConflictsRef.current[canvasPath];
    if (!conflict) return;
    canvasDiskUpdatedAtRef.current[canvasPath] = conflict.theirUpdatedAt;
    forceHistorySnapshotRef.current[canvasPath] = true;
    // Disk holds their version, not our last save: drop the base so this
    // save sends full pages rather than a viewport-only patch onto theirs.
    delete lastSavedCanvasWorkspaceRef.current[canvasPath];
    pendingCanvasSaveRef.current[canvasPath] = true;
    // Mutate the ref directly (not just via setCanvasConflicts, which is
    // async) so flushCanvasSave's own "already conflicted, don't retry"
    // guard doesn't block the very retry this function exists to perform.
    delete canvasConflictsRef.current[canvasPath];
    clearCanvasConflict(canvasPath);
    await flushCanvasSave(canvasPath);
  }, [clearCanvasConflict, flushCanvasSave]);

  // Resolves a recorded conflict by discarding this session's in-memory
  // edits and reloading the canvas fresh from disk.
  const resolveCanvasConflictUseTheirs = useCallback(async (canvasPath) => {
    try {
      const doc = await desktop.workspace.loadCanvas(canvasPath);
      const sanitizedWorkspace = sanitizeWorkspaceForPreviewAvailability(doc.workspace, previewEnabled);
      setWorkspacesByPath((prev) => ({ ...prev, [canvasPath]: createWorkspaceHistory(sanitizedWorkspace) }));
      canvasDiskUpdatedAtRef.current[canvasPath] = doc.updatedAt;
      pendingCanvasSaveRef.current[canvasPath] = false;
      pendingCanvasDirtyFieldsRef.current[canvasPath] = {
        pages: false, activePageId: false, name: false, airpaste: false,
      };
      lastSavedCanvasWorkspaceRef.current[canvasPath] = sanitizedWorkspace;
    } finally {
      clearCanvasConflict(canvasPath);
    }
  }, [clearCanvasConflict, previewEnabled]);

  const currentEditor = useMemo(() => {
    if (!activeTab || activeTab.type !== "canvas") return { kind: "home" };
    return {
      kind: activeTab.type,
      filePath: activeTab.entityId,
      name: activeTab.title,
    };
  }, [activeTab]);

  // The active canvas tab before its file has loaded: what's remembered of
  // its layout (canvasLayoutCache), so it opens on its own pages and
  // viewport with a loading tile where each tile will appear.
  const isCanvasLoading = currentEditor.kind === "canvas" && !workspacesByPath[currentEditor.filePath];
  const loadingCanvas = useMemo(() => {
    if (!isCanvasLoading) return null;
    const layout = recallCanvasLayout(currentEditor.filePath);
    const placeholder = layout
      ? normalizeWorkspace({
        version: WORKSPACE_SCHEMA_VERSION,
        name: currentEditor.name,
        activePageId: layout.activePageId,
        pages: layout.pages.map((page) => ({
          id: page.id,
          name: page.name,
          viewport: page.viewport ?? undefined,
          cards: [],
        })),
      })
      : createEmptyWorkspace();
    const activePage = layout?.pages.find((page) => page.id === placeholder.activePageId) ?? layout?.pages[0];
    return { workspace: placeholder, tiles: activePage?.tiles ?? [] };
  }, [currentEditor.filePath, currentEditor.name, isCanvasLoading]);

  const workspace = useMemo(() => {
    if (currentEditor.kind !== "canvas") return createEmptyWorkspace();
    const present = workspacesByPath[currentEditor.filePath]?.present;
    // History entries are already normalized; only refresh the active-page
    // mirror so unchanged cards keep their identity (see withActivePageMirror).
    return present ? withActivePageMirror(present) : (loadingCanvas?.workspace ?? createEmptyWorkspace());
  }, [currentEditor, loadingCanvas, workspacesByPath]);

  const workspaceHistory = useMemo(() => {
    if (currentEditor.kind !== "canvas") return createWorkspaceHistory(createEmptyWorkspace());
    return workspacesByPath[currentEditor.filePath] ?? createWorkspaceHistory(createEmptyWorkspace());
  }, [currentEditor, workspacesByPath]);

  const activeDome = useMemo(() => (
    domesState.recentDomes.find((entry) => entry.id === domesState.activeDomeId) ?? null
  ), [domesState.activeDomeId, domesState.recentDomes]);

  const trackLoading = useCallback(async (task, label = "Loading") => {
    setTrackedLoadingCount((count) => count + 1);
    setLoadingLabel(label);

    try {
      return await task();
    } finally {
      setTrackedLoadingCount((count) => Math.max(0, count - 1));
    }
  }, []);

  const isLoading = folderLoading || trackedLoadingCount > 0;

  const applyHomeData = useCallback((payload) => {
    setHomeData({
      workspace: payload?.workspace ?? null,
      currentFolderPath: typeof payload?.currentFolderPath === "string" ? payload.currentFolderPath : "",
      folders: Array.isArray(payload?.folders) ? payload.folders : [],
      files: Array.isArray(payload?.files) ? payload.files : [],
      allFiles: Array.isArray(payload?.allFiles) ? payload.allFiles : [],
      recentItems: Array.isArray(payload?.recentItems) ? payload.recentItems : [],
      starredItems: Array.isArray(payload?.starredItems) ? payload.starredItems : [],
      uiState: payload?.uiState ?? null,
    });
  }, []);

  const clearWorkspaceState = useCallback(async () => {
    await flushAllPendingCanvasSaves().catch(() => {});
    setFolderPath(null);
    setHomeData(createHomeState());
    setWorkspacesByPath({});
    skipCanvasSaveRef.current = {};
    pendingCanvasSaveRef.current = {};
    pendingCanvasDirtyFieldsRef.current = {};
    canvasInteractionStateRef.current = {};
    lastSavedCanvasWorkspaceRef.current = {};
    lastObservedCanvasWorkspaceRef.current = {};
    workspaceDraftBaseRef.current = {};
    showHomeTab();
  }, [flushAllPendingCanvasSaves, showHomeTab]);

  const applyDomesState = useCallback((payload) => {
    setDomesState({
      activeDomeId: typeof payload?.activeDomeId === "string" ? payload.activeDomeId : null,
      recentDomes: Array.isArray(payload?.recentDomes) ? payload.recentDomes : [],
    });
  }, []);

  const refreshDomes = useCallback(async () => {
    const payload = await desktop.dome.listDomes();
    applyDomesState(payload);
    return payload;
  }, [applyDomesState]);

  const refreshHomeData = useCallback(async (targetFolderPath = folderPath, currentFolderPath = undefined) => {
    if (!targetFolderPath) return null;
    return trackLoading(async () => {
      const payload = await desktop.workspace.getHomeData(targetFolderPath, currentFolderPath);
      applyHomeData(payload);
      return payload;
    }, "Loading workspace");
  }, [applyHomeData, folderPath, trackLoading]);

  // Restores a canvas to a prior point in its version history, then reloads
  // it into any open tab. The content currently on disk is itself
  // snapshotted first (see restoreCanvasHistoryEntry), so this is never a
  // one-way door either.
  const restoreCanvasVersion = useCallback(async (canvasPath, entryId) => {
    return trackLoading(async () => {
      const doc = await desktop.workspace.restoreCanvasHistoryEntry(canvasPath, entryId);
      const sanitizedWorkspace = sanitizeWorkspaceForPreviewAvailability(doc.workspace, previewEnabled);
      setWorkspacesByPath((prev) => (
        canvasPath in prev ? { ...prev, [canvasPath]: createWorkspaceHistory(sanitizedWorkspace) } : prev
      ));
      canvasDiskUpdatedAtRef.current[canvasPath] = doc.updatedAt;
      pendingCanvasSaveRef.current[canvasPath] = false;
      clearCanvasConflict(canvasPath);
      await refreshHomeData(folderPath);
      return doc;
    }, "Restoring version");
  }, [clearCanvasConflict, folderPath, previewEnabled, refreshHomeData, trackLoading]);

  const loadFolder = useCallback(async (nextFolderPath, options = {}) => {
    if (!nextFolderPath) return null;
    setFolderLoading(true);
    setError("");
    try {
      await flushAllPendingCanvasSaves().catch(() => {});

      let allowScaffold = options.allowScaffold === true;
      // A Dome whose files are still mid-sync (e.g. Google Drive hasn't
      // finished downloading them onto this PC yet) keeps failing with a
      // "sync pending" error -- the main process already waits a few
      // seconds per attempt before reporting that, rather than overwriting
      // anything. Keep retrying here instead of giving up or silently
      // proceeding, surfacing a "still syncing" status in the meantime,
      // until it resolves on its own or the user chooses to open it as-is
      // via overrideSyncWait (which flips bootSyncOverrideRef).
      while (true) {
        try {
          await desktop.workspace.loadWorkspace(nextFolderPath, { allowScaffold });
          break;
        } catch (loadWorkspaceError) {
          const pendingInfo = parseDomeSyncPendingError(loadWorkspaceError);
          if (!pendingInfo) {
            throw loadWorkspaceError;
          }
          setBootSyncPending({ folderPath: nextFolderPath, pending: pendingInfo.pending });
          if (bootSyncOverrideRef.current) {
            allowScaffold = true;
            bootSyncOverrideRef.current = false;
          }
        }
      }

      setBootSyncPending(null);
      const payload = await desktop.workspace.getHomeData(nextFolderPath);
      setFolderPath(nextFolderPath);
      setWorkspacesByPath({});
      skipCanvasSaveRef.current = {};
      pendingCanvasSaveRef.current = {};
      pendingCanvasDirtyFieldsRef.current = {};
      canvasInteractionStateRef.current = {};
      lastSavedCanvasWorkspaceRef.current = {};
      lastObservedCanvasWorkspaceRef.current = {};
      workspaceDraftBaseRef.current = {};
      applyHomeData(payload);
      showHomeTab();
      void refreshDomes().catch(() => {});
      maybeRemark(toast, WORKSPACE_OPEN_QUIPS, "workspace-open");
      return nextFolderPath;
    } catch (loadError) {
      setBootSyncPending(null);
      setError(loadError.message || "Unable to open that folder.");
      await clearWorkspaceState();
      return null;
    } finally {
      setFolderLoading(false);
    }
  }, [applyHomeData, clearWorkspaceState, flushAllPendingCanvasSaves, refreshDomes, showHomeTab, toast]);

  // Lets the user bypass the sync-pending wait and open the Dome as-is on
  // the next retry attempt inside loadFolder's loop above (this never
  // overwrites anything itself -- it only permits the next loadWorkspace
  // call to fall back to its normal "scaffold whatever's still missing"
  // behavior, same as opening a brand-new folder).
  const overrideSyncWait = useCallback(() => {
    bootSyncOverrideRef.current = true;
  }, []);

  const openExistingWorkspace = useCallback(async () => {
    try {
      const dome = await desktop.dome.openDome();
      if (dome?.path) {
        await refreshDomes().catch(() => {});
        return loadFolder(dome.path);
      }
    } catch {
      // Fall through to legacy folder picker flow.
    }
    const selectedPath = await desktop.workspace.openFolder();
    if (!selectedPath) return null;
    return loadFolder(selectedPath);
  }, [loadFolder, refreshDomes]);

  const createNewDome = useCallback(async (name = "New Dome") => {
    const selectedParentPath = await desktop.workspace.openFolder();
    if (!selectedParentPath) return null;
    setFolderLoading(true);
    setError("");
    try {
      const dome = await desktop.dome.createDome(selectedParentPath, name);
      if (!dome?.path) return null;
      await refreshDomes().catch(() => {});
      return await loadFolder(dome.path);
    } catch (createError) {
      setError(createError.message || "Unable to create Dome in this folder.");
      await clearWorkspaceState();
      return null;
    } finally {
      setFolderLoading(false);
    }
  }, [clearWorkspaceState, loadFolder, refreshDomes]);

  const switchDome = useCallback(async (domeId) => {
    if (!domeId) return null;
    setFolderLoading(true);
    setError("");
    try {
      const dome = await desktop.dome.switchDome(domeId);
      await refreshDomes().catch(() => {});
      if (!dome?.path) return null;
      return await loadFolder(dome.path);
    } catch (switchError) {
      setError(switchError.message || "Unable to switch Dome.");
      return null;
    } finally {
      setFolderLoading(false);
    }
  }, [loadFolder, refreshDomes]);

  const removeDome = useCallback(async (domeId) => {
    const payload = await desktop.dome.removeDome(domeId);
    applyDomesState(payload);
    if (payload?.activeDomeId) {
      const active = payload.recentDomes?.find((entry) => entry.id === payload.activeDomeId);
      if (active?.path && active.path !== folderPath) {
        await loadFolder(active.path);
      }
    } else if (!payload?.activeDomeId) {
      await clearWorkspaceState();
    }
    return payload;
  }, [applyDomesState, clearWorkspaceState, folderPath, loadFolder]);

  const revealDome = useCallback(async (domePath) => {
    return desktop.dome.revealDome(domePath);
  }, []);

  const createNewWorkspace = useCallback(async () => {
    return createNewDome("New Dome");
  }, [createNewDome]);

  useEffect(() => {
    let cancelled = false;
    const bootStart = typeof performance !== "undefined" ? performance.now() : Date.now();
    let finishBootTimeout = 0;
    // A pure last-resort safety net against boot() hanging on something
    // unrelated to Dome sync (a genuine bug, a stuck IPC call) -- NOT the
    // mechanism for "files aren't synced yet" anymore. That case is instead
    // handled by loadFolder waiting for real readiness and surfacing
    // bootSyncPending so BootSplash can show status + an override, for as
    // long as it actually takes, rather than this timer silently dropping
    // the splash onto a half-loaded workspace after under two seconds.
    const BOOT_SAFETY_TIMEOUT_MS = 30000;
    const bootFallbackTimeout = window.setTimeout(() => {
      if (!cancelled) {
        setBooting(false);
      }
    }, BOOT_SAFETY_TIMEOUT_MS);

    function finishBoot() {
      window.clearTimeout(bootFallbackTimeout);
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const remainingMs = Math.max(0, BOOT_MIN_DURATION_MS - (now - bootStart));

      finishBootTimeout = window.setTimeout(() => {
        if (!cancelled) {
          setBooting(false);
        }
      }, remainingMs);
    }

    async function boot() {
      try {
        const previewCapabilities = await desktop.workspace.getPreviewCapabilities().catch(() => null);
        if (!cancelled && typeof previewCapabilities?.enabled === "boolean") {
          setPreviewEnabled(previewCapabilities.enabled);
        }

        const active = await desktop.dome.getActiveDome();
        const domes = await desktop.dome.listDomes();
        if (!cancelled) {
          applyDomesState(domes);
        }
        // Deliberately not requiring `.valid` here: a known Dome whose
        // dome.json/ui-state.json/state.json haven't finished syncing down
        // yet should still be attempted -- loadFolder will wait on it and
        // surface status rather than this silently skipping straight past
        // it to "no Dome open".
        const candidatePath = active?.path && active.exists
          ? active.path
          : await desktop.workspace.getLastFolder();
        if (!cancelled && candidatePath) {
          await loadFolder(candidatePath);
        }
      } catch (bootError) {
        if (!cancelled) setError(bootError.message || "Unable to restore previous Dome.");
      } finally {
        finishBoot();
      }
    }
    void boot();
    return () => {
      cancelled = true;
      window.clearTimeout(bootFallbackTimeout);
      window.clearTimeout(finishBootTimeout);
    };
  }, [applyDomesState, loadFolder]);

  const openCanvasFile = useCallback(async (filePath) => {
    return trackLoading(async () => {
      const doc = await loadCanvasDoc(filePath);
      const sanitizedWorkspace = sanitizeWorkspaceForPreviewAvailability(doc.workspace, previewEnabled);
      setWorkspacesByPath((prev) => ({ ...prev, [doc.filePath]: createWorkspaceHistory(sanitizedWorkspace) }));
      delete workspaceDraftBaseRef.current[doc.filePath];
      skipCanvasSaveRef.current[doc.filePath] = true;
      // This is a fresh read of what's on disk right now, so it's also a
      // fresh baseline for conflict detection -- any conflict recorded
      // against a previous session with this canvas no longer applies.
      canvasDiskUpdatedAtRef.current[doc.filePath] = doc.updatedAt;
      clearCanvasConflict(doc.filePath);
      openTab({ type: "canvas", entityId: doc.filePath, title: doc.name, filePath: doc.path });
      await refreshHomeData(folderPath);
      return doc;
    }, "Opening canvas");
  }, [clearCanvasConflict, folderPath, loadCanvasDoc, openTab, previewEnabled, refreshHomeData, trackLoading]);

  const queueTestingTilesPreviewJobs = useCallback(async (cards, canvasFilePath) => {
    if (!folderPath || !Array.isArray(cards) || cards.length === 0) {
      return [];
    }

    const pendingCards = cards.filter((card) => isBookmarkLinkCard(card) && !isTerminalPreviewState(card));

    await Promise.all(
      pendingCards.map(async (card) => {
        logPreviewDebug("job-queued", {
          canvasFilePath,
          cardId: card.id,
          url: card.url,
          status: card.status || "",
          previewStatus: card.previewStatus || "",
        });

        try {
          const response = await desktop.workspace.fetchLinkPreview(
            folderPath,
            card.id,
            card.url,
            card,
            canvasFilePath,
          );

          logPreviewDebug("job-queue-result", {
            canvasFilePath,
            cardId: card.id,
            url: card.url,
            queued: response?.queued === true,
          });
        } catch (error) {
          logPreviewDebug("job-queue-failed", {
            canvasFilePath,
            cardId: card.id,
            url: card.url,
            message: error?.message || "Unable to queue preview job",
          });
        }
      }),
    );

    return pendingCards;
  }, [folderPath]);

  const openHomeItem = useCallback(async (item) => {
    if (!item?.filePath) return null;
    if (item.type === "folder") {
      const payload = await desktop.workspace.getHomeData(folderPath, item.path);
      applyHomeData(payload);
      return item;
    }
    if (item.type === "canvas") {
      // Switch to the tab straight away, so its loading tiles show while
      // the file is read, rather than waiting on Home for the whole file.
      openTab({ type: "canvas", entityId: item.filePath, title: item.name || item.title || "Canvas", filePath: item.path });
      if (workspacesRef.current[item.filePath]) {
        await desktop.workspace.recordRecentItem(folderPath, item.filePath).catch(() => {});
        return item;
      }
      return openCanvasFile(item.filePath);
    }
    await desktop.workspace.openFile(item.filePath);
    await desktop.workspace.recordRecentItem(folderPath, item.filePath).catch(() => {});
    await refreshHomeData(folderPath);
    return item;
  }, [applyHomeData, folderPath, openCanvasFile, openTab, refreshHomeData]);

  // Home thumbnail: drawn offscreen from the canvas's own data
  // (lib/canvasThumbnailRender.js) and saved in the background, so leaving a
  // canvas shows nothing and isn't held up. The old on-screen capture had to
  // zoom the view out and hide the UI in front of you first.
  const refreshHomeDataRef = useRef(refreshHomeData);
  refreshHomeDataRef.current = refreshHomeData;

  const captureActiveCanvasThumbnail = useCallback(() => {
    if (!folderPath || currentEditor.kind !== "canvas" || !currentEditor.filePath) {
      return false;
    }

    const cards = workspace?.cards ?? [];
    const canvasFilePath = currentEditor.filePath;
    const targetFolderPath = folderPath;

    void renderCanvasThumbnail(cards, targetFolderPath)
      .then(async (dataUrl) => {
        if (!dataUrl) {
          return;
        }

        const saved = await desktop.workspace.saveCanvasThumbnail(targetFolderPath, canvasFilePath, dataUrl);

        if (saved?.thumbnailPath) {
          bumpCanvasThumbnailVersion(canvasFilePath);
          await refreshHomeDataRef.current?.(targetFolderPath);
        }
      })
      .catch(() => {
        // Keep whatever thumbnail the canvas already has.
      });

    return true;
  }, [currentEditor.filePath, currentEditor.kind, folderPath, workspace?.cards]);

  const showHome = useCallback(async () => {
    captureActiveCanvasThumbnail();
    showHomeTab();
    if (folderPath) await refreshHomeData(folderPath);
  }, [captureActiveCanvasThumbnail, folderPath, refreshHomeData, showHomeTab]);

  const handleBeforeCloseTab = useCallback(async (tab) => {
    if (!tab || tab.id !== activeTab?.id || tab.type !== "canvas") {
      return false;
    }

    // The tab closes straight away. The save starts here (it reads the
    // canvas synchronously, and closing a tab doesn't drop the canvas from
    // memory anyway) and finishes in the background along with the Home
    // refresh; waiting on both made closing a big canvas take seconds.
    const captured = captureActiveCanvasThumbnail();
    const targetFolderPath = folderPath;
    void flushAllPendingCanvasSaves()
      .catch(() => {})
      .then(() => (captured && targetFolderPath ? refreshHomeData(targetFolderPath) : null))
      .catch(() => {});

    return captured;
  }, [activeTab?.id, captureActiveCanvasThumbnail, flushAllPendingCanvasSaves, folderPath, refreshHomeData]);

  useEffect(() => {
    registerBeforeCloseTab(handleBeforeCloseTab);
    return () => registerBeforeCloseTab(null);
  }, [handleBeforeCloseTab, registerBeforeCloseTab]);

  const backfillCanvasThumbnails = useCallback(async (limit = 12) => {
    if (!folderPath) return 0;

    const canvases = homeData.allFiles.filter((item) => item.type === "canvas" && item.filePath);
    const missing = canvases.filter((item) => !item.thumbnailPath).slice(0, Math.max(0, limit));
    if (missing.length === 0) return 0;

    for (const canvasItem of missing) {
      try {
        await openCanvasFile(canvasItem.filePath);
        await showHome();
      } catch {
        // Keep going even if one capture fails.
        await showHome().catch(() => {});
      }
    }

    return missing.length;
  }, [folderPath, homeData.allFiles, openCanvasFile, showHome]);

  useEffect(() => {
    if (!folderPath || !activeTab?.entityId) {
      return undefined;
    }

    if (activeTab.type === "canvas" && workspacesByPath[activeTab.entityId]) {
      return undefined;
    }

    let cancelled = false;

    async function hydrateActiveEditor() {
      try {
        if (activeTab.type === "canvas") {
          const doc = await loadCanvasDoc(activeTab.entityId);
          if (cancelled) return;
          setWorkspacesByPath((prev) => {
            if (prev[doc.filePath]) return prev;
            const sanitizedWorkspace = sanitizeWorkspaceForPreviewAvailability(doc.workspace, previewEnabled);
            return { ...prev, [doc.filePath]: createWorkspaceHistory(sanitizedWorkspace) };
          });
          skipCanvasSaveRef.current[doc.filePath] = true;
          return;
        }

      } catch (loadError) {
        if (!cancelled) {
          setError(loadError.message || "Unable to open the selected file.");
        }
      }
    }

    void hydrateActiveEditor();

    return () => {
      cancelled = true;
    };
  }, [activeTab, folderPath, loadCanvasDoc, previewEnabled, workspacesByPath]);

  useEffect(() => {
    if (previewEnabled !== false) {
      return;
    }

    setWorkspacesByPath((current) => {
      let changed = false;
      const next = { ...current };

      for (const [filePath, historyEntry] of Object.entries(current)) {
        const history = normalizeWorkspaceHistory(historyEntry);
        const sanitizedPresent = sanitizeWorkspaceForPreviewAvailability(history.present, false);
        if (!areWorkspacesEqual(history.present, sanitizedPresent)) {
          changed = true;
          next[filePath] = {
            ...history,
            present: sanitizedPresent,
          };
        }
      }

      return changed ? next : current;
    });
  }, [previewEnabled]);

  const navigateHomeFolder = useCallback(async (nextFolderPath) => {
    if (!folderPath) return null;
    return trackLoading(async () => {
      const payload = await desktop.workspace.getHomeData(folderPath, nextFolderPath);
      applyHomeData(payload);
      return payload;
    }, "Loading folder");
  }, [applyHomeData, folderPath, trackLoading]);

  const saveHomeUiState = useCallback(async (partialState) => {
    if (!folderPath) return null;
    const nextUiState = await desktop.workspace.saveUiState(folderPath, partialState);
    setHomeData((current) => ({ ...current, uiState: nextUiState }));
    return nextUiState;
  }, [folderPath]);

  const createCanvasEntry = useCallback(async (name, targetFolderPath = homeData.currentFolderPath) => {
    if (!folderPath) return null;
    return trackLoading(async () => {
      const doc = await desktop.workspace.createCanvas(folderPath, name, targetFolderPath);
      await openCanvasFile(doc.filePath);
      return doc;
    }, "Creating canvas");
  }, [folderPath, homeData.currentFolderPath, openCanvasFile, trackLoading]);

  const openTestingTilesCanvas = useCallback(async () => {
    if (!folderPath || !isPreviewDebugModeEnabled()) {
      return null;
    }

    return trackLoading(async () => {
      const normalizedTestingPath = TESTING_TILES_CANVAS_FILE_NAME.toLowerCase();
      const existingItem = homeData.allFiles.find((item) => (
        item.type === "canvas"
        && (
          String(item.path ?? "").replaceAll("\\", "/").toLowerCase() === normalizedTestingPath
          || item.name === TESTING_TILES_CANVAS_NAME
        )
      ));

      if (existingItem?.filePath) {
        const doc = await openCanvasFile(existingItem.filePath);
        const existingCards = doc?.workspace?.pages?.flatMap((page) => page.cards ?? []) ?? [];
        await queueTestingTilesPreviewJobs(existingCards, doc?.filePath || existingItem.filePath);
        return doc;
      }

      const created = await desktop.workspace.createCanvas(folderPath, TESTING_TILES_CANVAS_NAME, "");
      const seededWorkspace = createTestingTilesWorkspace();
      await desktop.workspace.saveCanvas(created.filePath, seededWorkspace);
      const doc = await openCanvasFile(created.filePath);

      const seededCards = seededWorkspace.pages.flatMap((page) => page.cards ?? []);
      await queueTestingTilesPreviewJobs(seededCards, created.filePath);

      return doc;
    }, "Opening Testing Tiles");
  }, [folderPath, homeData.allFiles, openCanvasFile, queueTestingTilesPreviewJobs, trackLoading]);

  const createFolderEntry = useCallback(async (name, targetFolderPath = homeData.currentFolderPath) => {
    if (!folderPath) return null;
    return trackLoading(async () => {
      const folder = await desktop.workspace.createFolder(folderPath, name, targetFolderPath);
      await refreshHomeData(folderPath, targetFolderPath);
      return folder;
    }, "Creating folder");
  }, [folderPath, homeData.currentFolderPath, refreshHomeData, trackLoading]);

  // Canvas sharing (main/share/canvasShare.js). Writes one .airpaste-share
  // file with the canvas, its pages and the local files its tiles use.
  const exportCanvasShare = useCallback(async (item) => {
    const canvasPath = item?.filePath;
    if (!folderPath || !canvasPath) return null;
    try {
      // The open copy may have edits still in the autosave debounce.
      await flushCanvasSave(canvasPath).catch(() => {});
      const result = await desktop.workspace.exportCanvasShare(folderPath, canvasPath, item?.name ?? "");
      if (!result || result.canceled) return null;
      const fileName = String(result.outPath ?? "").split(/[\\/]/).pop();
      const skipped = Array.isArray(result.skippedAssets) ? result.skippedAssets.length : 0;
      toast(
        skipped > 0 ? "warning" : "success",
        skipped > 0
          ? `Saved "${fileName}". ${skipped} file${skipped === 1 ? "" : "s"} couldn't be included (missing or not shareable).`
          : `Saved "${fileName}". Send it to anyone with AirPaste to open it.`,
      );
      return result;
    } catch (shareError) {
      toast("error", `Couldn't share this canvas: ${shareError?.message ?? "unknown error"}`);
      return null;
    }
  }, [flushCanvasSave, folderPath, toast]);

  // bundlePaths: files to import; none = ask with a file picker. Opens the
  // canvas when exactly one was imported.
  const importCanvasShares = useCallback(async (bundlePaths = [null], targetFolderPath = homeData.currentFolderPath) => {
    if (!folderPath) {
      toast("warning", "Open a workspace first, then import the shared canvas.");
      return [];
    }
    const imported = [];
    await trackLoading(async () => {
      for (const bundlePath of bundlePaths) {
        try {
          const result = await desktop.workspace.importCanvasShare(folderPath, bundlePath, targetFolderPath ?? "");
          if (!result || result.canceled) continue;
          imported.push(result);
          const warnings = Array.isArray(result.warnings) ? result.warnings : [];
          toast(
            warnings.length > 0 ? "warning" : "success",
            warnings.length > 0 ? `Imported "${result.name}". ${warnings.join(" ")}` : `Imported "${result.name}".`,
          );
        } catch (shareError) {
          const fileName = typeof bundlePath === "string" ? `"${bundlePath.split(/[\\/]/).pop()}"` : "that canvas";
          toast("error", `Couldn't import ${fileName}: ${shareError?.message ?? "unknown error"}`);
        }
      }
      if (imported.length > 0) {
        await refreshHomeData(folderPath, targetFolderPath);
      }
    }, "Importing canvas");
    if (imported.length === 1) {
      await openCanvasFile(imported[0].filePath).catch(() => {});
    }
    return imported;
  }, [folderPath, homeData.currentFolderPath, openCanvasFile, refreshHomeData, toast, trackLoading]);

  const importFilesIntoFolder = useCallback(async (targetFolderPath = homeData.currentFolderPath) => {
    if (!folderPath) return [];
    const sourcePaths = await desktop.workspace.openFiles();
    if (!Array.isArray(sourcePaths) || sourcePaths.length === 0) return [];
    // Shared canvases picked here are unpacked as canvases, not copied in as
    // opaque files.
    const sharePaths = sourcePaths.filter((sourcePath) => isShareBundlePath(sourcePath));
    const plainPaths = sourcePaths.filter((sourcePath) => !isShareBundlePath(sourcePath));
    let imported = [];
    if (plainPaths.length > 0) {
      imported = await trackLoading(async () => {
        const result = await desktop.workspace.importFiles(folderPath, plainPaths, targetFolderPath);
        await refreshHomeData(folderPath, targetFolderPath);
        return result;
      }, "Importing files");
    }
    if (sharePaths.length > 0) {
      await importCanvasShares(sharePaths, targetFolderPath);
    }
    return imported;
  }, [folderPath, homeData.currentFolderPath, importCanvasShares, refreshHomeData, trackLoading]);

  // .airpaste-share files the OS asked us to open (double-click / Open
  // with), at launch or while running: import them into the active Dome.
  const importCanvasSharesRef = useRef(importCanvasShares);
  importCanvasSharesRef.current = importCanvasShares;
  useEffect(() => {
    if (!folderPath) return undefined;
    let cancelled = false;
    const drain = async () => {
      const pending = await desktop.workspace.takePendingShareFiles().catch(() => []);
      if (!cancelled && Array.isArray(pending) && pending.length > 0) {
        await importCanvasSharesRef.current(pending, "");
      }
    };
    void drain();
    const unsubscribe = desktop.workspace.onShareFilesOpened(() => void drain());
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [folderPath]);

  const renameItemEntry = useCallback(async (item, name) => {
    if (!folderPath || !item?.filePath) return null;
    return trackLoading(async () => {
      const renamed = item.type === "folder"
        ? await desktop.workspace.renameEntry(folderPath, item.filePath, name)
        : item.type === "canvas"
          ? await desktop.workspace.renameFile(folderPath, item.filePath, name)
          : await desktop.workspace.renameEntry(folderPath, item.filePath, name);

      if (item.type === "folder") {
        setWorkspacesByPath((prev) => {
          const next = { ...prev };
          for (const key of Object.keys(prev)) {
            if (!isSameOrDescendantPath(key, item.filePath)) continue;
            const replacementKey = `${renamed.filePath}${normalizeFsPath(key).slice(normalizeFsPath(item.filePath).length)}`;
            next[replacementKey] = next[key];
            delete next[key];
            if (workspaceDraftBaseRef.current[key]) {
              workspaceDraftBaseRef.current[replacementKey] = workspaceDraftBaseRef.current[key];
              delete workspaceDraftBaseRef.current[key];
            }
            migrateCanvasPathKeyedRefs(canvasSaveTrackingRefs, key, replacementKey);
          }
          return next;
        });
        setCanvasConflicts((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const key of Object.keys(prev)) {
            if (!isSameOrDescendantPath(key, item.filePath)) continue;
            const replacementKey = `${renamed.filePath}${normalizeFsPath(key).slice(normalizeFsPath(item.filePath).length)}`;
            next[replacementKey] = next[key];
            delete next[key];
            changed = true;
          }
          return changed ? next : prev;
        });
        await refreshHomeData(folderPath, renamed.path);
        return renamed;
      }

      rebindTabEntity(item.filePath, renamed.filePath, renamed.name);
      migrateCanvasPathKeyedRefs(canvasSaveTrackingRefs, item.filePath, renamed.filePath);
      setWorkspacesByPath((prev) => {
        if (!prev[item.filePath]) return prev;
        const next = { ...prev };
        next[renamed.filePath] = next[item.filePath];
        delete next[item.filePath];
        if (workspaceDraftBaseRef.current[item.filePath]) {
          workspaceDraftBaseRef.current[renamed.filePath] = workspaceDraftBaseRef.current[item.filePath];
          delete workspaceDraftBaseRef.current[item.filePath];
        }
        return next;
      });
      setCanvasConflicts((prev) => {
        if (!(item.filePath in prev)) return prev;
        const next = { ...prev };
        next[renamed.filePath] = next[item.filePath];
        delete next[item.filePath];
        return next;
      });
      await refreshHomeData(folderPath);
      return renamed;
    }, "Renaming item");
  }, [canvasSaveTrackingRefs, folderPath, rebindTabEntity, refreshHomeData, trackLoading]);

  const deleteItemEntry = useCallback(async (item) => {
    if (!folderPath || !item?.filePath) return false;
    return trackLoading(async () => {
      if (item.type === "folder") {
        await desktop.workspace.deleteEntry(folderPath, item.filePath);
        const workspaceKeys = Object.keys(workspacesRef.current).filter((key) => isSameOrDescendantPath(key, item.filePath));
        workspaceKeys.forEach((key) => closeTabsForEntity(key));
        workspaceKeys.forEach((key) => { delete workspaceDraftBaseRef.current[key]; });
        workspaceKeys.forEach((key) => clearCanvasPathKeyedRefs(canvasSaveTrackingRefs, key));
        setWorkspacesByPath((prev) => {
          const next = { ...prev };
          workspaceKeys.forEach((key) => { delete next[key]; });
          return next;
        });
        setCanvasConflicts((prev) => {
          let changed = false;
          const next = { ...prev };
          workspaceKeys.forEach((key) => {
            if (key in next) {
              delete next[key];
              changed = true;
            }
          });
          return changed ? next : prev;
        });
        await refreshHomeData(folderPath);
        return true;
      }

      if (item.type === "canvas") {
        await desktop.workspace.deleteFile(folderPath, item.filePath);
      } else {
        await desktop.workspace.deleteEntry(folderPath, item.filePath);
      }
      closeTabsForEntity(item.filePath);
      delete workspaceDraftBaseRef.current[item.filePath];
      clearCanvasPathKeyedRefs(canvasSaveTrackingRefs, item.filePath);
      setWorkspacesByPath((prev) => {
        const next = { ...prev };
        delete next[item.filePath];
        return next;
      });
      clearCanvasConflict(item.filePath);
      await refreshHomeData(folderPath);
      return true;
    }, "Deleting item");
  }, [canvasSaveTrackingRefs, clearCanvasConflict, closeTabsForEntity, folderPath, refreshHomeData, trackLoading]);

  // Edits a canvas that isn't open on screen (Serendipity's "let go"):
  // read it fresh from disk, apply `transform(workspace)`, and write it back
  // with conflict detection and a forced history snapshot so the change can
  // be undone from Version History. Any copy cached by a background tab is
  // dropped so it rehydrates from the new file rather than overwriting it.
  // `transform` returns { workspace, ...extra } (or null to skip saving);
  // the extra fields are passed back to the caller. Rewrites of the same
  // canvas run one after another: each is a separate load and save, so two
  // quick "let go"s would otherwise both read the file before either wrote.
  const rewriteCanvasFile = useCallback((canvasPath, transform) => {
    if (!canvasPath || typeof transform !== "function") return Promise.resolve(null);

    const rewrite = async () => {
      if (pendingCanvasSaveRef.current[canvasPath]) {
        await flushCanvasSave(canvasPath);
      }

      const doc = await desktop.workspace.loadCanvas(canvasPath, { recordRecent: false });
      const result = transform(normalizeWorkspace(doc.workspace));
      if (!result?.workspace) return null;

      const saveResult = await desktop.workspace.saveCanvas(canvasPath, {
        activePageId: result.workspace.activePageId,
        pages: result.workspace.pages,
      }, {
        partial: true,
        returnWorkspace: false,
        changedKeys: ["pages"],
        forceHistorySnapshot: true,
      });

      delete workspaceDraftBaseRef.current[canvasPath];
      clearCanvasPathKeyedRefs(canvasSaveTrackingRefs, canvasPath);
      if (saveResult?.updatedAt) {
        canvasDiskUpdatedAtRef.current[canvasPath] = saveResult.updatedAt;
      }
      setWorkspacesByPath((prev) => {
        if (!prev[canvasPath]) return prev;
        const next = { ...prev };
        delete next[canvasPath];
        return next;
      });
      return result;
    };

    const queued = (canvasRewriteQueueRef.current[canvasPath] ?? Promise.resolve())
      .catch(() => {})
      .then(rewrite);
    canvasRewriteQueueRef.current[canvasPath] = queued;
    return queued.finally(() => {
      if (canvasRewriteQueueRef.current[canvasPath] === queued) {
        delete canvasRewriteQueueRef.current[canvasPath];
      }
    });
  }, [canvasSaveTrackingRefs, flushCanvasSave]);

  const toggleItemStarred = useCallback(async (filePath, starred) => {
    if (!folderPath || !filePath) return null;
    const item = await desktop.workspace.markItemStarred(folderPath, filePath, starred);
    await refreshHomeData(folderPath);
    return item;
  }, [folderPath, refreshHomeData]);

  const setCanvasInteractionState = useCallback((isInteracting, options = {}) => {
    const targetPath = options?.targetPath ?? fileScopeRef.current ?? activeCanvasPathRef.current;

    if (!targetPath) {
      return;
    }

    const normalizedValue = isInteracting === true;
    const previousValue = canvasInteractionStateRef.current[targetPath] === true;

    if (previousValue === normalizedValue) {
      return;
    }

    canvasInteractionStateRef.current[targetPath] = normalizedValue;

    if (normalizedValue) {
      clearTimeout(saveTimeoutRef.current);
    }

    setCanvasInteractionVersion((currentVersion) => currentVersion + 1);
  }, []);

  const setCanvasClipboard = useCallback((payload) => {
    const nextClipboard = payload && typeof payload === "object" ? payload : null;
    canvasClipboardRef.current = nextClipboard;
    setCanvasClipboardState(nextClipboard);
    return canvasClipboardRef.current;
  }, []);

  const getCanvasClipboard = useCallback(() => canvasClipboardRef.current, []);

  const updateWorkspaceState = useCallback((updater, options = {}) => {
    const activePath = options.targetPath ?? fileScopeRef.current ?? activeCanvasPathRef.current;
    if (!activePath) return;
    // Split screen: a call made inside runInPageScope(pageId) edits that
    // page as if it were the active one. Captured now, because React may
    // run the state updater below later.
    const scopedPageId = options.targetPath ? null : pageScopeRef.current;

    setWorkspacesByPath((current) => {
      // Not loaded from disk yet: the canvas on screen is only a blank
      // placeholder. Editing it (even a pan) used to create an entry from
      // that blank, the real file's load was then dropped as "already open",
      // and autosave wrote the blank over the file. Ignore until loaded.
      if (!current[activePath]) {
        return current;
      }
      const currentHistory = normalizeWorkspaceHistory(current[activePath]);
      const currentWorkspace = currentHistory.present;
      const candidateWorkspace = scopedPageId
        ? applyInPageScope(currentWorkspace, scopedPageId, updater)
        : typeof updater === "function" ? updater(currentWorkspace) : updater;
      const nextWorkspace = options.skipNormalize
        ? (
          candidateWorkspace && typeof candidateWorkspace === "object"
            ? candidateWorkspace
            : currentWorkspace
        )
        : reuseUnchangedCards(currentWorkspace, normalizeWorkspace(candidateWorkspace));
      const committedBaseWorkspace = workspaceDraftBaseRef.current[activePath] ?? currentWorkspace;

      if (options.commitHistory) {
        delete workspaceDraftBaseRef.current[activePath];

        if (areWorkspacesEqual(committedBaseWorkspace, nextWorkspace)) {
          if (areWorkspacesEqual(currentWorkspace, committedBaseWorkspace)) {
            return current;
          }

          return {
            ...current,
            [activePath]: {
              ...currentHistory,
              present: committedBaseWorkspace,
            },
          };
        }

        return {
          ...current,
          [activePath]: {
            ...currentHistory,
            past: [...currentHistory.past, committedBaseWorkspace].slice(-currentHistory.limit),
            present: nextWorkspace,
            future: [],
          },
        };
      }

      if (areWorkspacesEqual(currentWorkspace, nextWorkspace)) {
        return current;
      }

      if (options.preserveCommitBase && !workspaceDraftBaseRef.current[activePath]) {
        workspaceDraftBaseRef.current[activePath] = currentWorkspace;
      }

      return {
        ...current,
        [activePath]: {
          ...currentHistory,
          present: nextWorkspace,
        },
      };
    });
  }, []);

  const commitWorkspaceChange = useCallback((nextWorkspace) => {
    updateWorkspaceState(nextWorkspace, { commitHistory: true });
  }, [updateWorkspaceState]);
  // Runs `fn` with workspace edits redirected to `pageId` (see
  // applyInPageScope). Used by the split screen's second pane.
  const runInPageScope = useCallback((pageId, fn) => {
    const previous = pageScopeRef.current;
    pageScopeRef.current = pageId || null;
    try {
      return fn();
    } finally {
      pageScopeRef.current = previous;
    }
  }, []);
  // Runs `fn` with workspace edits, undo/redo and the interaction flag
  // redirected to another open canvas file (and optionally one of its
  // pages). Used by a split pane or floating view showing a second file.
  const runInCanvasScope = useCallback(({ filePath = null, pageId = null } = {}, fn) => {
    const previousFile = fileScopeRef.current;
    const previousPage = pageScopeRef.current;
    fileScopeRef.current = filePath || null;
    pageScopeRef.current = pageId || null;
    try {
      return fn();
    } finally {
      fileScopeRef.current = previousFile;
      pageScopeRef.current = previousPage;
    }
  }, []);

  // Loads a canvas into memory without opening or activating its tab, for a
  // split pane / floating view. No-op when it's already loaded.
  const ensureCanvasLoaded = useCallback(async (filePath) => {
    if (!filePath || workspacesRef.current[filePath]) return;
    const doc = await loadCanvasDoc(filePath);
    const sanitizedWorkspace = sanitizeWorkspaceForPreviewAvailability(doc.workspace, previewEnabled);
    setWorkspacesByPath((prev) => (
      prev[doc.filePath] ? prev : { ...prev, [doc.filePath]: createWorkspaceHistory(sanitizedWorkspace) }
    ));
    skipCanvasSaveRef.current[doc.filePath] = true;
    canvasDiskUpdatedAtRef.current[doc.filePath] = doc.updatedAt;
  }, [loadCanvasDoc, previewEnabled]);

  // Canvases on screen besides the active tab (split pane, floating view),
  // so they autosave too.
  const setAuxCanvasPaths = useCallback((paths) => {
    const next = [...new Set((paths ?? []).filter(Boolean))].sort();
    setAuxCanvasPathsState((current) => (
      current.length === next.length && current.every((path, index) => path === next[index]) ? current : next
    ));
  }, []);
  // Edits a loaded canvas that isn't the active tab without an undo step:
  // Home's board adding / removing folders as canvases come and go.
  const updateCanvasWorkspaceForPath = useCallback((targetPath, updater) => {
    if (!targetPath) {
      return;
    }

    updateWorkspaceState(updater, { targetPath });
  }, [updateWorkspaceState]);

  const commitWorkspaceChangeForPath = useCallback((targetPath, nextWorkspace) => {
    if (!targetPath) {
      return;
    }

    updateWorkspaceState(nextWorkspace, { commitHistory: true, targetPath });
  }, [updateWorkspaceState]);

  const undoWorkspaceChange = useCallback(() => {
    const activePath = fileScopeRef.current ?? activeCanvasPathRef.current;
    if (!activePath) return;

    setWorkspacesByPath((current) => {
      const currentHistory = normalizeWorkspaceHistory(current[activePath]);

      if (currentHistory.past.length === 0) {
        return current;
      }

      delete workspaceDraftBaseRef.current[activePath];

      const previousWorkspace = currentHistory.past[currentHistory.past.length - 1];
      const nextHistory = {
        ...currentHistory,
        past: currentHistory.past.slice(0, -1),
        present: previousWorkspace,
        future: [currentHistory.present, ...currentHistory.future],
      };

      return { ...current, [activePath]: nextHistory };
    });
  }, []);

  const redoWorkspaceChange = useCallback(() => {
    const activePath = fileScopeRef.current ?? activeCanvasPathRef.current;
    if (!activePath) return;

    setWorkspacesByPath((current) => {
      const currentHistory = normalizeWorkspaceHistory(current[activePath]);

      if (currentHistory.future.length === 0) {
        return current;
      }

      delete workspaceDraftBaseRef.current[activePath];

      const [nextWorkspace, ...remainingFuture] = currentHistory.future;
      const nextHistory = {
        ...currentHistory,
        past: [...currentHistory.past, currentHistory.present].slice(-currentHistory.limit),
        present: nextWorkspace,
        future: remainingFuture,
      };

      return { ...current, [activePath]: nextHistory };
    });
  }, []);

  const discardWorkspaceDraft = useCallback(() => {
    const activePath = fileScopeRef.current ?? activeCanvasPathRef.current;
    if (!activePath) return;

    setWorkspacesByPath((current) => {
      const draftBaseWorkspace = workspaceDraftBaseRef.current[activePath];

      if (!draftBaseWorkspace) {
        return current;
      }

      delete workspaceDraftBaseRef.current[activePath];

      return {
        ...current,
        [activePath]: {
          ...normalizeWorkspaceHistory(current[activePath]),
          present: draftBaseWorkspace,
        },
      };
    });
  }, []);

  const setViewport = useCallback((nextViewport) => updateWorkspaceState((current) => {
    const activePage = getWorkspaceActivePage(current);
    const currentViewport = activePage?.viewport ?? { x: 0, y: 0, zoom: 1 };
    const normalizedViewport = {
      x: Number.isFinite(nextViewport?.x) ? nextViewport.x : currentViewport.x,
      y: Number.isFinite(nextViewport?.y) ? nextViewport.y : currentViewport.y,
      zoom: Number.isFinite(nextViewport?.zoom) ? nextViewport.zoom : currentViewport.zoom,
    };

    if (
      normalizedViewport.x === currentViewport.x
      && normalizedViewport.y === currentViewport.y
      && normalizedViewport.zoom === currentViewport.zoom
    ) {
      return current;
    }

    return {
      ...updateActivePageDocument(current, (page) => ({
        ...page,
        viewport: normalizedViewport,
      })),
    };
  }, { skipNormalize: true }), [updateWorkspaceState]);
  const setWorkspaceView = useCallback((nextView) => updateWorkspaceState((current) => {
    const activePage = getWorkspaceActivePage(current);
    return updateActivePageDocument(current, (page) => ({
      ...page,
      view: typeof nextView === "function" ? nextView(activePage.view ?? null) : nextView,
    }));
  }), [updateWorkspaceState]);
  const createNewLinkCard = useCallback((url, center = null, options = {}) => {
    const card = createLinkCard(workspace.cards, workspace.viewport, url, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewStickerCard = useCallback((options = {}) => {
    const card = createStickerCard(options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange]);
  const createNewRackCard = useCallback((center = null, options = {}) => {
    const card = createRackCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewChecklistCard = useCallback((center = null, options = {}) => {
    const card = createChecklistCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewCalendarCard = useCallback((center = null, options = {}) => {
    const card = createCalendarCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewCodeCard = useCallback((center = null, options = {}) => {
    const card = createCodeCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewCounterCard = useCallback((center = null, options = {}) => {
    const card = createCounterCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewWeatherCard = useCallback((center = null, options = {}) => {
    const card = createWeatherCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewDeadlineCard = useCallback((center = null, options = {}) => {
    const card = createDeadlineCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewPaperNoteCard = useCallback((center = null, options = {}) => {
    const card = createPaperNoteCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewProgressCard = useCallback((center = null, options = {}) => {
    const card = createProgressCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewTableCard = useCallback((center = null, options = {}) => {
    const card = createTableCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewTextBoxCard = useCallback((center = null, options = {}) => {
    const card = createTextBoxCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const createNewCanvasTextCard = useCallback((center = null, options = {}) => {
    const card = createCanvasTextCard(workspace.cards, workspace.viewport, center, options);
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: [...page.cards, card],
    })));
    return card;
  }, [commitWorkspaceChange, workspace.cards, workspace.viewport]);
  const updateExistingCard = useCallback((cardId, updates) => updateWorkspaceState((current) => updateActivePageDocument(current, (page) => ({
    ...page,
    cards: updateCard(page.cards, cardId, updates),
  }))), [updateWorkspaceState]);
  const updateExistingCards = useCallback((updatesById) => updateWorkspaceState((current) => updateActivePageDocument(current, (page) => ({
    ...page,
    cards: updateCards(page.cards, updatesById),
  }))), [updateWorkspaceState]);
  const replaceWorkspaceCards = useCallback((nextCards) => updateWorkspaceState((current) => updateActivePageDocument(current, (page) => ({
    ...page,
    cards: replaceCards(page.cards, nextCards),
  })), { preserveCommitBase: true }), [updateWorkspaceState]);
  const reorderExistingCards = useCallback((orderedIds) => updateWorkspaceState((current) => updateActivePageDocument(current, (page) => ({
    ...page,
    cards: reorderCards(page.cards, orderedIds),
  })), { preserveCommitBase: true }), [updateWorkspaceState]);
  const deleteExistingCard = useCallback((cardId) => {
    commitWorkspaceChange((current) => updateActivePageDocument(current, (page) => ({
      ...page,
      cards: removeCard(page.cards, cardId),
    })));
    if (folderPath) void desktop.workspace.cancelLinkPreview(folderPath, cardId).catch(() => {});
  }, [commitWorkspaceChange, folderPath]);

  const setActiveCanvasPage = useCallback((pageId) => updateWorkspaceState((current) => {
    if (!pageId || !current.pages.some((page) => page.id === pageId) || current.activePageId === pageId) {
      return current;
    }

    return {
      ...current,
      activePageId: pageId,
    };
  }), [updateWorkspaceState]);

  const createCanvasPage = useCallback((name = "") => {
    let nextPage = null;

    commitWorkspaceChange((current) => {
      nextPage = createWorkspacePage(name, current.pages.length);
      return {
        ...current,
        activePageId: nextPage.id,
        pages: [...current.pages, nextPage],
      };
    });

    return nextPage;
  }, [commitWorkspaceChange]);

  const renameCanvasPage = useCallback((pageId, name) => {
    if (!pageId) {
      return;
    }

    const nextName = typeof name === "string" ? name.trim() : "";
    if (!nextName) {
      return;
    }

    updateWorkspaceState((current) => ({
      ...current,
      pages: current.pages.map((page) => (
        page.id === pageId
          ? { ...page, name: nextName }
          : page
      )),
    }));
  }, [updateWorkspaceState]);

  // Sets a page's icon in the pages panel (a key from lib/pageIcons.js);
  // null puts back the default.
  // A page's look in the pages panel: an icon key (string, or null for the
  // default), or `{ color }` to set its colour mark (a CARD_COLORS id, or
  // null for none). One setter for both, as both come from the one picker.
  const setCanvasPageIcon = useCallback((pageId, icon) => {
    if (!pageId) {
      return;
    }

    const isColorPatch = icon !== null && typeof icon === "object";
    const field = isColorPatch ? "color" : "icon";
    const rawValue = isColorPatch ? icon.color : icon;
    const nextValue = typeof rawValue === "string" && rawValue.trim() ? rawValue.trim() : null;
    updateWorkspaceState((current) => ({
      ...current,
      pages: current.pages.map((page) => (
        page.id === pageId && (page[field] ?? null) !== nextValue
          ? { ...page, [field]: nextValue }
          : page
      )),
    }));
  }, [updateWorkspaceState]);

  // Undoable like any other edit (history snapshots the whole workspace).
  const deleteCanvasPage = useCallback((pageId) => {
    commitWorkspaceChange((current) => removeWorkspacePage(current, pageId));
  }, [commitWorkspaceChange]);

  const reorderCanvasPages = useCallback((pageId, targetIndex) => {
    if (!pageId || !Number.isFinite(targetIndex)) {
      return;
    }

    updateWorkspaceState((current) => {
      const currentIndex = current.pages.findIndex((page) => page.id === pageId);
      if (currentIndex === -1) {
        return current;
      }

      const normalizedTargetIndex = Math.max(0, Math.min(current.pages.length - 1, Math.round(targetIndex)));
      if (normalizedTargetIndex === currentIndex) {
        return current;
      }

      const nextPages = [...current.pages];
      const [movedPage] = nextPages.splice(currentIndex, 1);
      nextPages.splice(normalizedTargetIndex, 0, movedPage);

      return {
        ...current,
        pages: nextPages,
      };
    });
  }, [updateWorkspaceState]);

  useEffect(() => {
    const unsubscribe = desktop.workspace.onPreviewUpdated((payload) => {
      if (!payload?.card) {
        return;
      }

      if (
        folderPath
        && typeof payload.folderPath === "string"
        && payload.folderPath.trim().length > 0
        && !areSamePath(payload.folderPath, folderPath)
      ) {
        return;
      }

      const targetPath = typeof payload.canvasFilePath === "string" && payload.canvasFilePath.trim().length > 0
        ? payload.canvasFilePath
        : activeCanvasPathRef.current;

      if (!targetPath || !workspacesRef.current[targetPath]) {
        return;
      }

      // The main process wrote this canvas file itself; adopt its new
      // timestamp so our next autosave isn't mistaken for a conflict.
      if (typeof payload.diskUpdatedAt === "string" && payload.diskUpdatedAt) {
        const known = canvasDiskUpdatedAtRef.current[targetPath];
        if (!known || payload.diskUpdatedAt > known) {
          canvasDiskUpdatedAtRef.current[targetPath] = payload.diskUpdatedAt;
        }
      }

      logPreviewDebug("tile-state-updated", {
        canvasFilePath: targetPath,
        pageId: payload.pageId || "",
        cardId: payload.card.id,
        status: payload.card.status || "",
        previewStatus: payload.card.previewStatus || "",
      });

      // The preview job started from a snapshot of the card (where it was
      // pasted), so its x / y are stale if the tile was moved while the
      // preview loaded. Position is the user's: never take it from a preview.
      const previewFields = { ...payload.card };
      delete previewFields.x;
      delete previewFields.y;

      updateWorkspaceState((current) => ({
        ...current,
        pages: current.pages.map((page) => (
          ((payload.pageId && page.id === payload.pageId) || page.cards.some((card) => card.id === payload.card.id))
            ? {
              ...page,
              cards: page.cards.map((card) => (card.id === payload.card.id ? { ...card, ...previewFields } : card)),
            }
            : page
        )),
      }), { targetPath });
    });
    return unsubscribe;
  }, [folderPath, updateWorkspaceState]);

  // The autosave check for one open canvas: records what changed since it
  // was last looked at, then (re)arms its debounced save. `timers` owns the
  // canvas's pending save timeout ({ clear, set }).
  const runCanvasAutosaveCheck = useCallback((canvasPath, timers) => {
    const canvasEntry = workspacesRef.current[canvasPath];
    const workspaceToEvaluate = normalizeWorkspaceHistory(canvasEntry).present;
    const previousWorkspace = lastObservedCanvasWorkspaceRef.current[canvasPath] ?? null;
    const hasWorkspaceChanged = previousWorkspace !== workspaceToEvaluate;

    if (hasWorkspaceChanged) {
      pendingCanvasDirtyFieldsRef.current[canvasPath] = mergeCanvasDirtyFields(
        pendingCanvasDirtyFieldsRef.current[canvasPath],
        getCanvasDirtyFields(previousWorkspace, workspaceToEvaluate),
      );
      lastObservedCanvasWorkspaceRef.current[canvasPath] = workspaceToEvaluate;
      pendingCanvasSaveRef.current[canvasPath] = true;
    }

    if (skipCanvasSaveRef.current[canvasPath]) {
      skipCanvasSaveRef.current[canvasPath] = false;
      pendingCanvasSaveRef.current[canvasPath] = false;
      pendingCanvasDirtyFieldsRef.current[canvasPath] = {
        pages: false,
        activePageId: false,
        name: false,
        airpaste: false,
      };
      lastSavedCanvasWorkspaceRef.current[canvasPath] = workspaceToEvaluate;

      return undefined;
    }

    if (workspaceDraftBaseRef.current[canvasPath]) {
      return undefined;
    }

    if (!pendingCanvasSaveRef.current[canvasPath]) {
      return undefined;
    }

    if (canvasInteractionStateRef.current[canvasPath]) {
      return undefined;
    }

    const pendingDirtyFields = pendingCanvasDirtyFieldsRef.current[canvasPath];
    const isViewportOnlyChange = !pendingDirtyFields?.activePageId
      && !pendingDirtyFields?.name
      && !pendingDirtyFields?.airpaste
      && Boolean(getViewportOnlyPageChanges(
        lastSavedCanvasWorkspaceRef.current[canvasPath]?.pages,
        workspaceToEvaluate?.pages,
      ));

    timers.clear();
    timers.set(setTimeout(() => {
      if (canvasInteractionStateRef.current[canvasPath]) {
        pendingCanvasSaveRef.current[canvasPath] = true;
        return;
      }

      void flushCanvasSave(canvasPath);
    }, isViewportOnlyChange ? CANVAS_VIEWPORT_SAVE_DELAY_MS : CANVAS_SAVE_DELAY_MS));
    return undefined;
  }, [flushCanvasSave]);

  useEffect(() => {
    const activeCanvasPath = activeCanvasPathRef.current;
    if (!folderPath || !activeCanvasPath) return undefined;
    runCanvasAutosaveCheck(activeCanvasPath, {
      clear: () => clearTimeout(saveTimeoutRef.current),
      set: (timeoutId) => { saveTimeoutRef.current = timeoutId; },
    });
    return () => clearTimeout(saveTimeoutRef.current);
  }, [canvasInteractionVersion, folderPath, runCanvasAutosaveCheck, workspaceHistory.present]);

  // Canvases open in a split pane or floating view (not the active tab) get
  // the same autosave, each with its own timer.
  const autosaveAuxPaths = useMemo(
    () => (homeBoardPath && !auxCanvasPaths.includes(homeBoardPath) ? [...auxCanvasPaths, homeBoardPath] : auxCanvasPaths),
    [auxCanvasPaths, homeBoardPath],
  );
  const auxCanvasPresents = useMemo(
    () => autosaveAuxPaths.map((path) => workspacesByPath[path]?.present ?? null),
    [autosaveAuxPaths, workspacesByPath],
  );
  useEffect(() => {
    if (!folderPath) return undefined;
    const activeCanvasPath = activeCanvasPathRef.current;
    const timeouts = auxSaveTimeoutsRef.current;
    autosaveAuxPaths.forEach((path) => {
      if (!path || path === activeCanvasPath || !workspacesRef.current[path]) return;
      runCanvasAutosaveCheck(path, {
        clear: () => clearTimeout(timeouts[path]),
        set: (timeoutId) => { timeouts[path] = timeoutId; },
      });
    });
    return () => {
      autosaveAuxPaths.forEach((path) => clearTimeout(timeouts[path]));
    };
    // auxCanvasPresents stands in for "one of those canvases changed".
  }, [autosaveAuxPaths, auxCanvasPresents, canvasInteractionVersion, folderPath, runCanvasAutosaveCheck]);

  // Leaving the window (another app, the OS) saves at once instead of
  // waiting out the debounce. A drag or pan that the blur cuts short commits
  // first and is saved by the next autosave as usual.
  useEffect(() => {
    const handleWindowBlur = () => {
      void flushAllPendingCanvasSaves().catch(() => {});
    };

    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, [flushAllPendingCanvasSaves]);

  const value = useMemo(() => ({
    runInPageScope,
    runInCanvasScope,
    ensureCanvasLoaded,
    setAuxCanvasPaths,
    setHomeBoardPath,
    updateCanvasWorkspaceForPath,
    canvasWorkspaces: workspacesByPath,
    activeDome,
    booting,
    bootSyncPending,
    overrideSyncWait,
    canvasClipboard,
    canvasConflicts,
    resolveCanvasConflictKeepMine,
    resolveCanvasConflictUseTheirs,
    restoreCanvasVersion,
    createNewDome,
    createCanvasEntry,
    createFolderEntry,
    createNewCalendarCard,
    createNewChecklistCard,
    createNewCodeCard,
    createNewCounterCard,
    createNewWeatherCard,
    createNewDeadlineCard,
    createNewLinkCard,
    createNewCanvasTextCard,
    createNewPaperNoteCard,
    createNewProgressCard,
    createNewRackCard,
    createNewStickerCard,
    createNewTableCard,
    createNewTextBoxCard,
    createCanvasPage,
    deleteCanvasPage,
    reorderCanvasPages,
    renameCanvasPage,
    setCanvasPageIcon,
    createNewWorkspace,
    currentEditor,
    canRedo: workspaceHistory.future.length > 0,
    canUndo: workspaceHistory.past.length > 0,
    commitWorkspaceChange,
    commitWorkspaceChangeForPath,
    discardWorkspaceDraft,
    deleteExistingCard,
    deleteItemEntry,
    domes: domesState.recentDomes,
    error,
    flushAllPendingCanvasSaves,
    folderLoading,
    folderPath,
    homeData,
    isLoading,
    importFilesIntoFolder,
    exportCanvasShare,
    importCanvasShares,
    loadingLabel,
    navigateHomeFolder,
    openExistingWorkspace,
    openHomeItem,
    openTestingTilesCanvas,
    refreshDomes,
    refreshHomeData,
    removeDome,
    renameItemEntry,
    reorderExistingCards,
    replaceWorkspaceCards,
    rewriteCanvasFile,
    saveHomeUiState,
    revealDome,
    setError,
    setActiveCanvasPage,
    setCanvasClipboard,
    setCanvasInteractionState,
    setViewport,
    setWorkspaceView,
    showHome,
    backfillCanvasThumbnails,
    switchDome,
    toggleItemStarred,
    getCanvasClipboard,
    redoWorkspaceChange,
    undoWorkspaceChange,
    updateExistingCard,
    updateExistingCards,
    workspace,
    isCanvasLoading,
    loadingCanvasTiles: loadingCanvas?.tiles ?? null,
  }), [
    activeDome,
    booting,
    bootSyncPending,
    overrideSyncWait,
    canvasClipboard,
    canvasConflicts,
    resolveCanvasConflictKeepMine,
    resolveCanvasConflictUseTheirs,
    restoreCanvasVersion,
    createNewDome,
    createCanvasEntry,
    createFolderEntry,
    createNewCalendarCard,
    createNewChecklistCard,
    createNewCodeCard,
    createNewCounterCard,
    createNewWeatherCard,
    createNewDeadlineCard,
    createNewLinkCard,
    createNewCanvasTextCard,
    createNewPaperNoteCard,
    createNewProgressCard,
    createNewRackCard,
    createNewStickerCard,
    createNewTableCard,
    createNewTextBoxCard,
    createCanvasPage,
    deleteCanvasPage,
    reorderCanvasPages,
    renameCanvasPage,
    setCanvasPageIcon,
    createNewWorkspace,
    currentEditor,
    workspaceHistory.future.length,
    workspaceHistory.past.length,
    commitWorkspaceChange,
    commitWorkspaceChangeForPath,
    discardWorkspaceDraft,
    deleteExistingCard,
    deleteItemEntry,
    domesState.recentDomes,
    error,
    flushAllPendingCanvasSaves,
    folderLoading,
    folderPath,
    homeData,
    isLoading,
    importFilesIntoFolder,
    exportCanvasShare,
    importCanvasShares,
    loadingLabel,
    navigateHomeFolder,
    openExistingWorkspace,
    openHomeItem,
    openTestingTilesCanvas,
    refreshDomes,
    refreshHomeData,
    removeDome,
    renameItemEntry,
    reorderExistingCards,
    replaceWorkspaceCards,
    rewriteCanvasFile,
    runInPageScope,
    runInCanvasScope,
    ensureCanvasLoaded,
    setAuxCanvasPaths,
    setHomeBoardPath,
    updateCanvasWorkspaceForPath,
    workspacesByPath,
    saveHomeUiState,
    revealDome,
    setError,
    setActiveCanvasPage,
    setCanvasClipboard,
    setCanvasInteractionState,
    setViewport,
    setWorkspaceView,
    showHome,
    backfillCanvasThumbnails,
    switchDome,
    toggleItemStarred,
    getCanvasClipboard,
    redoWorkspaceChange,
    undoWorkspaceChange,
    updateExistingCard,
    updateExistingCards,
    workspace,
    isCanvasLoading,
    loadingCanvas,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
