import { Suspense, lazy, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Card from "./Card";
import { Canvas, DrawLine, Folder, FolderOpen, Gauge, Grid2X2, Highlighter, InkPen, Minus, PanHand, Plus, Pointer, Tether } from "./ui/icons";
import CanvasAddMenu from "./CanvasAddMenu";
import CanvasMiniMap from "./CanvasMiniMap";
import CanvasZoomMenu from "./CanvasZoomMenu";
import TileContextMenu from "./TileContextMenu";
import CanvasDensityZones from "./canvas/CanvasDensityZones";
import CanvasTetherLayer from "./canvas/CanvasTetherLayer";
import DrawingCanvas from "./canvas/DrawingCanvas";
import StackBundle from "./canvas/StackBundle";
import CurvedCanvas from "./canvas/CurvedCanvas";
import { clearActiveCurveTarget, curveKey, setActiveCurveTarget, useCurvedView } from "../lib/curvedView";
import "./canvas/CanvasTetherLayer.css";
import { useAppContext } from "../context/useAppContext";
import { useCanvasPane } from "../context/CanvasPaneContext";
import { moveTilesBetweenFiles, moveTilesBetweenPages, movePageTilesBy } from "../systems/canvas/splitView";
import { CanvasDragMotionContext } from "../context/CanvasDragMotionContext";
import { CanvasMotionContext } from "../context/CanvasMotionContext";
import { TileAppContext } from "../context/TileAppContext";
import { useLog } from "../hooks/useLog";
import { useStableCallback } from "../hooks/useStableCallback";
import { useToast } from "../hooks/useToast";
import { isPreviewDebugModeEnabled } from "../lib/testingTiles";
import { groupStacks, stackReleaseDuration } from "../systems/stack/tileStack";
import {
  CODE_CARD_TYPE,
  CANVAS_TEXT_CARD_TYPE,
  COUNTER_CARD_TYPE,
  DEADLINE_CARD_TYPE,
  PROGRESS_CARD_TYPE,
  canRefreshLinkPreviewCard,
  createCanvasSelectionClipboardPayload,
  getWorkspaceActivePage,
  isBookmarkLinkCard,
  isEditableElement,
  isTypingTarget,
  pasteCanvasSelectionClipboardPayload,
  removeCard,
  removeStructuredEntriesForTileIds,
  shouldRecoverLinkPreviewCard,
} from "../lib/workspace";
import { ChecklistCardsContext, useStableChecklistCards } from "../context/ChecklistCardsContext";
import { TEXT_BOX_LABEL_STYLE, getLastTextBoxStyle, normalizeTextBoxStyle, rememberTextBoxStyle } from "../lib/textBoxStyle";
import { GITHUB_REPO_CARD_TYPE } from "../tiles/github/model";
import { X_POST_CARD_TYPE, X_PROFILE_CARD_TYPE } from "../tiles/x/model";
import { getAdjacentStickyPosition, getFileCardCodeLanguageId, normalizeStickyStyle } from "../tiles/sticky/model";
import { OPEN_FILE_COLOR_EVENT } from "../tiles/file/defaultFileDesign";
import { isPdfFileCard } from "../tiles/file/pdfFile";
import { isVideoFileCard } from "../tiles/file/videoFile";
import { OPEN_RACK_STYLE_EVENT } from "../tiles/rack/model";
import {
  canAddLinkNote,
  getCloseLinkNotePatch,
  getLinkNoteVariant,
  getLinkNoteVariantPatch,
  getOpenLinkNotePatch,
  isLinkNoteOpen,
} from "../tiles/link/notedLink";
import TILE_TYPES from "../tiles/tileTypes";
import { copyTileImageToClipboard, tileHasCopyableImage } from "../lib/copyTileImage";
import PageIconPicker from "./PageIconPicker";
import { setCardColor, useCardColors } from "../lib/cardColors";
import {
  CANVAS_TEXT_FORMAT_PLAIN,
  CANVAS_TEXT_VARIANT_STICKY,
  QUICK_TEXT_MIN_WIDTH,
  getCanvasTextLineCount,
} from "../lib/canvasText";
import { getBoardContentBottom } from "../lib/homeBoard";
import { useCanvasSystem } from "../systems/canvas/useCanvasSystem";
import { useCanvasCommands } from "../systems/commands/useCanvasCommands";
import { useCanvasInteractionSystem } from "../systems/interactions/useCanvasInteractionSystem";
import { buildRadialMenuActions } from "../systems/interactions/radialMenuActions";
import { useCanvasDropImport } from "../systems/import/useCanvasDropImport";
import { useTileLayoutSystem } from "../systems/layout/useTileLayoutSystem";
import { rectsIntersect } from "../systems/layout/tileLayout";
import { useDrawingTool } from "../systems/drawing/useDrawingTool";
import {
  DRAWING_TOOL_MODE_HAND,
  DRAWING_TOOL_MODE_HIGHLIGHTER,
  DRAWING_TOOL_MODE_INK,
  DRAWING_TOOL_MODE_LINE,
  DRAWING_TOOL_MODE_SELECT,
  DRAWING_TOOL_MODE_TETHER,
  DRAWING_TOOL_MODE_TEXT,
  STROKE_TOOL_CONFIG,
} from "../systems/drawing/drawingTypes";
import { useTetherSystem } from "../systems/tether/useTetherSystem";
import { useTileFeel } from "../systems/feel/useTileFeel";
import {
  buildCanvasSnapUiStatePatch,
  DEFAULT_CANVAS_SNAP_SETTINGS,
  normalizeCanvasSnapSettings,
} from "../systems/snapping/canvasSnapSettings";
import { TILE_SNAP_GAP, getSnapRectsBounds, toSnapRect } from "../systems/snapping/tileMagnetSnapping";
import {
  AppButton,
  AppEmptyState,
} from "./ui/app";
import {
  readPointerMoveStats,
  recordBoardRender,
  recordDerivedMetric,
  setPerfMotionActive,
  setPerfSummary,
} from "../lib/perf";
import { recordStickerDebug } from "../lib/stickerDebug";
import { pickLoadingGif } from "../lib/loadingGif";
import { sweepTileShots, useTileShotCapture } from "../lib/tileShots";
import {
  buildTileRenderHint,
  resolveWorkspaceLodLevel,
  WORKSPACE_LOD_LEVEL,
} from "../systems/canvas/tileLod";

// The grid view is only for Tile view.
const GridWorkspaceView = lazy(() => import("./GridWorkspaceView"));

// Quick text's padding around its text: the caret lands on the click point.
const QUICK_TEXT_PADDING_X = 6;
const QUICK_TEXT_PADDING_Y = 4;
const SHOW_ZOOM_MENU = false;
// Opening a canvas with many tiles in view: each one first shows as a light
// placeholder at its spot, then the real tiles mount this many per frame,
// nearest the middle of the view first, instead of one long blank commit.
const TILE_MOUNT_BATCH = 18;
// How long after appearing a tile keeps its pop / fade-up class (a little
// longer than the animation, so a re-render mid-animation doesn't cut it).
const TILE_APPEAR_MS = 1000;

// Home's board (pane.homeBoard, see home/HomeBoard.jsx): a folder's icon and
// colour, rack style, and deleting a rack. Racks are made by dropping one
// folder on another, not from the menu; a canvas folder can't be deleted
// from here (Home puts one back for every canvas file).
const HOME_BOARD_CANVAS_ACTIONS = new Set(["snapping", "magnet-snapping"]);
const HOME_BOARD_TILE_ACTIONS = new Set(["folder-icon", "rack-style", "delete"]);

// Link-style tiles whose picture can be copied with "Copy image".
const COPYABLE_IMAGE_TILE_TYPES = new Set([
  TILE_TYPES.LINK,
  TILE_TYPES.AMAZON_PRODUCT,
  TILE_TYPES.GITHUB_REPO,
  TILE_TYPES.X_POST,
  TILE_TYPES.X_PROFILE,
]);

const LINK_PREVIEW_DEBUG_ACTIONS_ENABLED = (
  Boolean(import.meta.env.DEV)
  || String(import.meta.env.VITE_PREVIEW_DEBUG ?? "").trim() === "1"
  || (typeof window !== "undefined" && window.__AIRPASTE_PREVIEW_DEBUG === true)
);

const ARROW_NUDGE_STEP_SMALL = 1;
const ARROW_NUDGE_STEP_LARGE = 10;
const ARROW_NUDGE_DIRECTIONS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

function getStickerCanvasHoverState(canvasElement, clientX, clientY) {
  const canvasRect = canvasElement?.getBoundingClientRect?.() ?? null;
  const isInsideCanvas = Boolean(
    canvasRect
    && clientX >= canvasRect.left
    && clientX <= canvasRect.right
    && clientY >= canvasRect.top
    && clientY <= canvasRect.bottom
  );

  if (!isInsideCanvas) {
    return false;
  }

  if (typeof document === "undefined" || typeof document.elementFromPoint !== "function") {
    return true;
  }

  const targetElement = document.elementFromPoint(clientX, clientY);
  const isBlockedByStickerUi = Boolean(
    targetElement?.closest?.(".sticker-paper, .sticker-palette__toggle")
  );

  return !isBlockedByStickerUi;
}

function WorkspaceViewToggle({ mode, onChange }) {
  return (
    <div className="workspace-view-toggle" role="tablist" aria-label="Workspace view mode">
      <AppButton tone="unstyled"
        type="button"
        className={`workspace-view-toggle__button${mode === "flat" ? " workspace-view-toggle__button--active" : ""}`}
        onClick={() => onChange("flat")}
        aria-selected={mode === "flat"}
        role="tab"
        aria-label="Canvas view"
      >
        <Canvas className="workspace-view-toggle__icon" size={16} aria-hidden="true" />
      </AppButton>
      <AppButton tone="unstyled"
        type="button"
        className={`workspace-view-toggle__button${mode === "grid" ? " workspace-view-toggle__button--active" : ""}`}
        onClick={() => onChange("grid")}
        aria-selected={mode === "grid"}
        role="tab"
        aria-label="Tile view"
      >
        <Grid2X2 className="workspace-view-toggle__icon" size={16} aria-hidden="true" />
      </AppButton>
    </div>
  );
}

// Concave fillet that blends the dock's grey base into the canvas bottom edge.
function CanvasDockFlare({ mirrored = false }) {
  return (
    <svg
      className={`canvas-stage__flare${mirrored ? " canvas-stage__flare--l" : ""}`}
      viewBox="0 0 72 34"
      fill="none"
      aria-hidden="true"
    >
      <path d="M0 37.0684V0L2.98812 24.991C3.56412 29.8083 7.51493 33.5172 12.359 33.7881L71.0156 37.0684H0Z" />
    </svg>
  );
}

// Dock on the canvas bottom edge: flare, dock over a grey base, flare.
// The text tool's drag-out box, in world coordinates on the canvas content.
function writeQuickTextDraft(node, draft) {
  if (!node || !draft) return;
  node.style.left = `${Math.min(draft.start.x, draft.end.x)}px`;
  node.style.top = `${Math.min(draft.start.y, draft.end.y)}px`;
  node.style.width = `${Math.abs(draft.end.x - draft.start.x)}px`;
  node.style.height = `${Math.abs(draft.end.y - draft.start.y)}px`;
}

function CanvasDockFrame({ children, above = null }) {
  return (
    <div className="canvas-stage__fab">
      <CanvasDockFlare mirrored />
      <div className="canvas-stage__dock-col">
        {above}
        <div className="canvas-win-strip">{children}</div>
        <div className="canvas-stage__dock-base" aria-hidden="true" />
      </div>
      <CanvasDockFlare />
    </div>
  );
}

function WorkspaceTopbarTrail() {
  return <header className="workspace-trail" />;
}

function DrawingToolControls({
  activeTool,
  iconOnly = false,
  onToolChange,
}) {
  const isHandToolActive = activeTool === DRAWING_TOOL_MODE_HAND;
  const iconOnlyClassName = iconOnly ? " drawing-tool-controls--icon-only" : "";

  return (
    <div className={`drawing-tool-controls${iconOnlyClassName}`} role="group" aria-label="Canvas tools">
      <div className="drawing-tool-controls__mode" role="group" aria-label="Canvas tool mode">
        <AppButton tone="unstyled"
          type="button"
          className={`drawing-tool-controls__button${activeTool === DRAWING_TOOL_MODE_SELECT ? " drawing-tool-controls__button--active" : ""}`}
          onClick={() => onToolChange(DRAWING_TOOL_MODE_SELECT)}
          aria-label="Switch to Select tool"
          aria-pressed={activeTool === DRAWING_TOOL_MODE_SELECT}
          title="Select (V)"
        >
          <Pointer className="drawing-tool-controls__icon" size={16} aria-hidden="true" />
          {!iconOnly ? <span className="drawing-tool-controls__text">Select</span> : null}
        </AppButton>
        <AppButton tone="unstyled"
          type="button"
          className={`drawing-tool-controls__button${isHandToolActive ? " drawing-tool-controls__button--active" : ""}`}
          onClick={() => onToolChange(DRAWING_TOOL_MODE_HAND)}
          aria-label="Switch to hand tool"
          aria-pressed={isHandToolActive}
          title="Hand (H)"
        >
          <PanHand className="drawing-tool-controls__icon" size={16} aria-hidden="true" />
          {!iconOnly ? <span className="drawing-tool-controls__text">Hand</span> : null}
        </AppButton>
        <AppButton tone="unstyled"
          type="button"
          className={`drawing-tool-controls__button${activeTool === DRAWING_TOOL_MODE_TETHER ? " drawing-tool-controls__button--active" : ""}`}
          onClick={() => onToolChange(activeTool === DRAWING_TOOL_MODE_TETHER ? DRAWING_TOOL_MODE_SELECT : DRAWING_TOOL_MODE_TETHER)}
          aria-label="Switch to tether tool"
          aria-pressed={activeTool === DRAWING_TOOL_MODE_TETHER}
          title="Tether (L, or hold Alt)"
        >
          <Tether className="drawing-tool-controls__icon" size={16} aria-hidden="true" />
          {!iconOnly ? <span className="drawing-tool-controls__text">Tether</span> : null}
        </AppButton>
      </div>
    </div>
  );
}

const STROKE_TOOL_BUTTONS = [
  { mode: DRAWING_TOOL_MODE_LINE, label: "Line", shortcut: "Shift+L", Icon: DrawLine },
  { mode: DRAWING_TOOL_MODE_INK, label: "Ink pen", shortcut: "P", Icon: InkPen },
  { mode: DRAWING_TOOL_MODE_HIGHLIGHTER, label: "Highlighter", shortcut: "Shift+H", Icon: Highlighter },
];

// Line / Ink pen / Highlighter, as their own segment of the dock strip.
function StrokeToolControls({ activeTool, iconOnly = false, onToolChange }) {
  const iconOnlyClassName = iconOnly ? " drawing-tool-controls--icon-only" : "";

  return (
    <div className={`drawing-tool-controls${iconOnlyClassName}`} role="group" aria-label="Drawing tools">
      <div className="drawing-tool-controls__mode" role="group" aria-label="Drawing tool">
        {STROKE_TOOL_BUTTONS.map(({ mode, label, shortcut, Icon }) => {
          const isActive = activeTool === mode;
          return (
            <AppButton tone="unstyled"
              key={mode}
              type="button"
              className={`drawing-tool-controls__button${isActive ? " drawing-tool-controls__button--active" : ""}`}
              onClick={() => onToolChange(isActive ? DRAWING_TOOL_MODE_SELECT : mode)}
              aria-label={`Switch to ${label} tool`}
              aria-pressed={isActive}
              title={`${label} (${shortcut})`}
            >
              <Icon className="drawing-tool-controls__icon" size={16} aria-hidden="true" />
              {!iconOnly ? <span className="drawing-tool-controls__text">{label}</span> : null}
            </AppButton>
          );
        })}
      </div>
    </div>
  );
}

// Colour + size for the active drawing tool, or for the selected strokes.
// Floats just above the dock strip.
function StrokePropsBar({ target, onColor, onSize }) {
  const lastTargetRef = useRef(null);
  if (target) lastTargetRef.current = target;
  const shown = target ?? lastTargetRef.current;
  const config = shown?.tool ? STROKE_TOOL_CONFIG[shown.tool] : null;
  const label = !shown
    ? ""
    : !config
      ? "Mixed selection"
      : shown.kind === "selection" && shown.count > 1
        ? `${shown.count} strokes`
        : config.name;

  return (
    <div
      className={`canvas-draw-props${target ? " canvas-draw-props--open" : ""}`}
      role="toolbar"
      aria-label="Stroke properties"
      aria-hidden={target ? undefined : true}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="canvas-draw-props__group">
        <span className="canvas-draw-props__label">{label}</span>
        {config ? config.palette.map((color) => {
          const isActive = color.toLowerCase() === String(shown.color).toLowerCase();
          return (
            <button
              key={color}
              type="button"
              tabIndex={target ? 0 : -1}
              className={`canvas-draw-props__swatch${isActive ? " canvas-draw-props__swatch--active" : ""}`}
              style={{ "--swatch": color }}
              aria-label={`Colour ${color}`}
              aria-pressed={isActive}
              onClick={() => onColor(color)}
            >
              <i />
            </button>
          );
        }) : null}
      </div>
      {config ? (
        <div className="canvas-draw-props__group">
          {config.sizes.map((size, index) => {
            const isActive = size === shown.size;
            return (
              <button
                key={size}
                type="button"
                tabIndex={target ? 0 : -1}
                className={`canvas-draw-props__size${isActive ? " canvas-draw-props__size--active" : ""}`}
                style={{ "--bar": `${2 + index * 2}px` }}
                aria-label={`Size ${size}`}
                aria-pressed={isActive}
                onClick={() => onSize(index)}
              >
                <i />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

// Shared fallback so tiles without rack children keep a stable `childTiles`
// prop (a fresh `[]` per render defeats Card's memo for every tile).
const EMPTY_CHILD_TILES = [];
const PERF_HISTORY_LIMIT = 64;
const PERF_DOCK_STORAGE_KEY = "airpaste.perfDock";
const PERF_DOCK_ICON_SIZE = 44;
const PERF_DOCK_MARGIN = 8;
const PERF_DOCK_DEFAULT = Object.freeze({ expanded: false, right: 16, top: 76 });
const PERF_CLICK_SLOP_PX = 4;
// Keep in step with the warp animation in styles.css.
const PERF_WARP_MS = 180;
const PERF_CHART_WIDTH = 176;
const PERF_CHART_HEIGHT = 56;

// World-space margin kept around the view when culling tiles, so tiles are
// already there as they come into view. One margin, moving or not: it used
// to widen while the canvas moved and narrow at rest, and that mounted a
// whole ring of tiles as every gesture began and unmounted it as it ended
// -- the slowest frames of a pan or zoom (and, before the drag stopped
// counting as moving, of a drag and its drop).
function getCullingOverscan(zoom) {
  return Math.max(280, 440 / Math.max(0.2, zoom));
}

// The pan cursor layer is portalled, so React would bubble its events up to
// the board's own handlers; it only exists to show the cursor.
function stopPanCursorLayerEvent(event) {
  event.stopPropagation();
}

function roundMetric(value, digits = 1) {
  if (!Number.isFinite(value)) {
    return "0";
  }

  return Number(value).toFixed(digits);
}

function createChartPoints(values, maxValue) {
  if (!values.length) {
    return "";
  }

  const safeMaxValue = Math.max(1, maxValue);

  return values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * PERF_CHART_WIDTH;
      const y = PERF_CHART_HEIGHT - (Math.min(value, safeMaxValue) / safeMaxValue) * PERF_CHART_HEIGHT;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const input = document.createElement("textarea");
  input.value = text;
  input.setAttribute("readonly", "");
  input.style.position = "absolute";
  input.style.left = "-9999px";
  document.body.appendChild(input);
  input.select();

  try {
    document.execCommand("copy");
  } finally {
    document.body.removeChild(input);
  }
}

function buildPreviewDiagnosticsExport(card) {
  const diagnostics = card?.previewDiagnostics && typeof card.previewDiagnostics === "object"
    ? card.previewDiagnostics
    : {};

  const { ...rawFinalPersistedCardPayload } = card ?? {};
  const finalPersistedCardPayload = {
    ...rawFinalPersistedCardPayload,
    image: typeof rawFinalPersistedCardPayload.image === "string" && rawFinalPersistedCardPayload.image.startsWith("data:")
      ? `[data-url omitted: ${rawFinalPersistedCardPayload.image.length} chars]`
      : (rawFinalPersistedCardPayload.image || ""),
  };

  return {
    schemaVersion: 1,
    originalUrl: diagnostics.originalUrl || card?.url || "",
    canonicalUrl: diagnostics.canonicalUrl || card?.url || "",
    classification: diagnostics.classification || "",
    resolverKey: diagnostics.resolverKey || "",
    previewStatus: diagnostics.previewStatus || card?.status || "",
    finalPreviewStatus: diagnostics.finalPreviewStatus || diagnostics.previewStatus || card?.status || "",
    reason: diagnostics.reason || card?.previewError || "",
    rejectionReason: diagnostics.rejectionReason || "",
    urlNormalized: diagnostics.urlNormalized === true,
    metadataFetchStatus: diagnostics.metadataFetchStatus || "",
    openGraphStatus: diagnostics.openGraphStatus || "",
    thumbnailStatus: diagnostics.thumbnailStatus || "",
    embedAttempted: diagnostics.embedAttempted === true,
    embedBlocked: diagnostics.embedBlocked === true,
    embedBlockReason: diagnostics.embedBlockReason || "",
    cookieWallDetected: diagnostics.cookieWallDetected === true,
    loginWallDetected: diagnostics.loginWallDetected === true,
    captchaDetected: diagnostics.captchaDetected === true,
    fallbackUsed: diagnostics.fallbackUsed === true,
    fallbackReason: diagnostics.fallbackReason || "",
    errors: Array.isArray(diagnostics.errors) ? diagnostics.errors : [],
    warnings: Array.isArray(diagnostics.warnings) ? diagnostics.warnings : [],
    title: diagnostics.title || card?.title || "",
    description: diagnostics.description || card?.description || "",
    siteName: diagnostics.siteName || card?.siteName || "",
    contentType: diagnostics.contentType || card?.contentType || "",
    sourceType: diagnostics.sourceType || card?.sourceType || "",
    resolvedUrl: diagnostics.resolvedUrl || card?.resolvedUrl || card?.url || "",
    duration: Number.isFinite(diagnostics.duration) ? diagnostics.duration : (Number.isFinite(card?.duration) ? card.duration : null),
    author: diagnostics.author || card?.author || "",
    channelName: diagnostics.channelName || card?.channelName || "",
    candidateImageUrls: Array.isArray(diagnostics.candidateImageUrls) ? diagnostics.candidateImageUrls : [],
    chosenFinalImageUrl: diagnostics.chosenFinalImageUrl || "",
    allowScreenshotFallback: diagnostics.allowScreenshotFallback === true,
    screenshotFallbackUsed: diagnostics.screenshotFallbackUsed === true,
    documentSignals: diagnostics.documentSignals ?? {},
    responseMeta: diagnostics.responseMeta ?? {},
    resolverMetadata: diagnostics.resolverMetadata ?? {},
    trace: Array.isArray(diagnostics.trace) ? diagnostics.trace : [],
    finalPersistedCardPayload,
  };
}

function buildCodeTileDiagnosticsExport(card) {
  const code = String(card?.code ?? "");
  const lineCount = code.length > 0 ? code.split(/\r?\n/).length : 0;

  return {
    schemaVersion: 1,
    tileId: card?.id || "",
    type: card?.type || CODE_CARD_TYPE,
    title: card?.title || "",
    language: card?.language || "plain",
    codeLength: code.length,
    lineCount,
    wrap: card?.wrap !== false,
    showLineNumbers: card?.showLineNumbers !== false,
    finalPersistedCardPayload: {
      ...card,
      codePreview: code.slice(0, 240),
    },
  };
}

function buildPreviewCodexReport(card) {
  const diagnostics = buildPreviewDiagnosticsExport(card);

  return [
    "## AirPaste Link Tile Debug Report",
    "",
    "### URL",
    diagnostics.canonicalUrl || diagnostics.originalUrl || card?.url || "",
    "",
    "### Tile",
    `- Tile ID: ${card?.id || ""}`,
    `- Detected type: ${diagnostics.contentType || card?.contentType || "link"}`,
    `- Preview status: ${diagnostics.finalPreviewStatus || diagnostics.previewStatus || card?.status || ""}`,
    diagnostics.fallbackReason ? `- Fallback reason: ${diagnostics.fallbackReason}` : "- Fallback reason: ",
    "",
    "### Diagnostics",
    "```json",
    JSON.stringify(diagnostics, null, 2),
    "```",
    "",
    "### Console-Safe Errors/Warnings",
    "```json",
    JSON.stringify({
      errors: diagnostics.errors,
      warnings: diagnostics.warnings,
    }, null, 2),
    "```",
  ].join("\n");
}

function buildCodeTileCodexReport(card) {
  const diagnostics = buildCodeTileDiagnosticsExport(card);

  return [
    "## AirPaste Code Tile Debug Report",
    "",
    "### Tile",
    `- Tile ID: ${diagnostics.tileId}`,
    `- Type: ${diagnostics.type}`,
    `- Language: ${diagnostics.language}`,
    `- Code length: ${diagnostics.codeLength}`,
    `- Line count: ${diagnostics.lineCount}`,
    `- Wrap: ${diagnostics.wrap}`,
    `- Show line numbers: ${diagnostics.showLineNumbers}`,
    "",
    "### Diagnostics",
    "```json",
    JSON.stringify(diagnostics, null, 2),
    "```",
  ].join("\n");
}

function buildCounterTileDiagnosticsExport(card) {
  return {
    schemaVersion: 1,
    tileId: card?.id || "",
    type: card?.type || COUNTER_CARD_TYPE,
    title: card?.title || "",
    value: Number.isFinite(card?.value) ? Number(card.value) : 0,
    step: Number.isFinite(card?.step) ? Number(card.step) : 1,
    unit: typeof card?.unit === "string" ? card.unit : "",
    finalPersistedCardPayload: { ...card },
  };
}

function buildCounterTileCodexReport(card) {
  const diagnostics = buildCounterTileDiagnosticsExport(card);

  return [
    "## AirPaste Counter Tile Debug Report",
    "",
    "### Tile",
    `- Tile ID: ${diagnostics.tileId}`,
    `- Type: ${diagnostics.type}`,
    `- Title: ${diagnostics.title}`,
    `- Value: ${diagnostics.value}`,
    `- Step: ${diagnostics.step}`,
    `- Unit: ${diagnostics.unit}`,
    "",
    "### Diagnostics",
    "```json",
    JSON.stringify(diagnostics, null, 2),
    "```",
  ].join("\n");
}

function buildDeadlineTileDiagnosticsExport(card) {
  return {
    schemaVersion: 1,
    tileId: card?.id || "",
    type: card?.type || DEADLINE_CARD_TYPE,
    title: card?.title || "",
    targetAt: card?.targetAt || "",
    timezone: card?.timezone || "local",
    showSeconds: card?.showSeconds === true,
    finalPersistedCardPayload: { ...card },
  };
}

function buildDeadlineTileCodexReport(card) {
  const diagnostics = buildDeadlineTileDiagnosticsExport(card);

  return [
    "## AirPaste Deadline Tile Debug Report",
    "",
    "### Tile",
    `- Tile ID: ${diagnostics.tileId}`,
    `- Type: ${diagnostics.type}`,
    `- Title: ${diagnostics.title}`,
    `- Target at: ${diagnostics.targetAt}`,
    `- Timezone: ${diagnostics.timezone}`,
    `- Show seconds: ${diagnostics.showSeconds}`,
    "",
    "### Diagnostics",
    "```json",
    JSON.stringify(diagnostics, null, 2),
    "```",
  ].join("\n");
}

function buildProgressTileDiagnosticsExport(card) {
  return {
    schemaVersion: 1,
    tileId: card?.id || "",
    type: card?.type || PROGRESS_CARD_TYPE,
    title: card?.title || "",
    mode: card?.mode || "manual",
    value: Number.isFinite(card?.value) ? Number(card.value) : 0,
    max: Number.isFinite(card?.max) ? Number(card.max) : 100,
    linkedTileId: card?.linkedTileId || null,
    finalPersistedCardPayload: { ...card },
  };
}

function buildProgressTileCodexReport(card) {
  const diagnostics = buildProgressTileDiagnosticsExport(card);

  return [
    "## AirPaste Progress Tile Debug Report",
    "",
    "### Tile",
    `- Tile ID: ${diagnostics.tileId}`,
    `- Type: ${diagnostics.type}`,
    `- Title: ${diagnostics.title}`,
    `- Mode: ${diagnostics.mode}`,
    `- Value: ${diagnostics.value}`,
    `- Max: ${diagnostics.max}`,
    `- Linked tile ID: ${diagnostics.linkedTileId || ""}`,
    "",
    "### Diagnostics",
    "```json",
    JSON.stringify(diagnostics, null, 2),
    "```",
  ].join("\n");
}

function buildTextBoxTileDiagnosticsExport(card) {
  const text = String(card?.text ?? "");

  return {
    schemaVersion: 1,
    tileId: card?.id || "",
    type: card?.type || CANVAS_TEXT_CARD_TYPE,
    textLength: text.length,
    lineCount: getCanvasTextLineCount(text),
    source: card?.source || "local",
    variant: card?.variant || "default",
    titleMode: card?.titleMode || "derived",
    filePath: card?.file?.relativePath || "",
    finalPersistedCardPayload: { ...card },
  };
}

function buildTextBoxTileCodexReport(card) {
  const diagnostics = buildTextBoxTileDiagnosticsExport(card);

  return [
    "## AirPaste Canvas Text Tile Debug Report",
    "",
    "### Tile",
    `- Tile ID: ${diagnostics.tileId}`,
    `- Type: ${diagnostics.type}`,
    `- Text length: ${diagnostics.textLength}`,
    `- Line count: ${diagnostics.lineCount}`,
    `- Source: ${diagnostics.source}`,
    `- Variant: ${diagnostics.variant}`,
    `- Title mode: ${diagnostics.titleMode}`,
    `- File path: ${diagnostics.filePath}`,
    "",
    "### Diagnostics",
    "```json",
    JSON.stringify(diagnostics, null, 2),
    "```",
  ].join("\n");
}

function areStyleVarSetsEqual(left, right) {
  const leftKeys = Object.keys(left ?? {});
  const rightKeys = Object.keys(right ?? {});

  if (leftKeys.length !== rightKeys.length) {
    return false;
  }

  for (let index = 0; index < leftKeys.length; index += 1) {
    const key = leftKeys[index];
    if (left?.[key] !== right?.[key]) {
      return false;
    }
  }

  return true;
}

function areTileMetaEquivalent(left, right) {
  if (!left || !right) {
    return false;
  }

  return left.isDragging === right.isDragging
    && left.isSelected === right.isSelected
    && left.isMultiSelect === right.isMultiSelect
    && left.isFocused === right.isFocused
    && left.isHovered === right.isHovered
    && left.isMergeTarget === right.isMergeTarget
    && left.isGroupingTarget === right.isGroupingTarget
    && left.isGroupingArmed === right.isGroupingArmed
    && left.isFolderZoneTarget === right.isFolderZoneTarget
    && left.isRackDropTarget === right.isRackDropTarget
    && left.interactionState === right.interactionState
    && left.renderWidth === right.renderWidth
    && left.renderHeight === right.renderHeight
    && areStyleVarSetsEqual(left.styleVars, right.styleVars);
}

function areRenderHintsEqual(left, right) {
  if (!left || !right) {
    return false;
  }

  return left.lodLevel === right.lodLevel
    && left.previewTier === right.previewTier
    && left.renderState === right.renderState
    && left.simplify === right.simplify
    && left.imageEnabled === right.imageEnabled
    && left.showToolbar === right.showToolbar
    && left.showActions === right.showActions
    && left.disableImageReveal === right.disableImageReveal
    && left.usePreviewColorBlock === right.usePreviewColorBlock;
}

function isPrintableTextKey(event) {
  return (
    typeof event?.key === "string"
    && event.key.length === 1
    && !event.ctrlKey
    && !event.metaKey
    && !event.altKey
    && !event.isComposing
  );
}

function clampNumber(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

// Where the perf panel sits and whether it's open, remembered per machine.
function readPerfDock() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(PERF_DOCK_STORAGE_KEY) ?? "null");
    return {
      expanded: stored?.expanded === true,
      right: Number.isFinite(stored?.right) ? stored.right : PERF_DOCK_DEFAULT.right,
      top: Number.isFinite(stored?.top) ? stored.top : PERF_DOCK_DEFAULT.top,
    };
  } catch {
    return { ...PERF_DOCK_DEFAULT };
  }
}

function writePerfDock(dock) {
  try {
    window.localStorage.setItem(PERF_DOCK_STORAGE_KEY, JSON.stringify(dock));
  } catch {
    // Storage unavailable: the panel just won't remember its spot.
  }
}

function CanvasPerformanceOverlay({
  visibleTileCount,
  renderedTileCount,
  totalTileCount,
  activeDragLayers,
  domIslandCount,
  activeEmbedTileCount,
  isCanvasMoving,
  workspaceLodLevel,
  lodLevelCounts,
  previewTierCounts,
  onOpenTestingTilesCanvas,
}) {
  const { toast } = useToast();
  const overlayRef = useRef(null);
  const [dock, setDock] = useState(readPerfDock);
  // "open" / "closing" (warping back into the icon) / "closed".
  const [phase, setPhase] = useState(() => (dock.expanded ? "open" : "closed"));
  const [isDragging, setIsDragging] = useState(false);
  // The closed toggle lives under Theme in the minimap stack (CanvasMiniMap).
  const [titlebarSlot, setTitlebarSlot] = useState(null);
  const dragStateRef = useRef(null);
  const closeTimerRef = useRef(0);
  const [snapshot, setSnapshot] = useState({
    fps: 0,
    frameMs: 0,
    droppedFrames: 0,
    pointerAvgMs: 0,
    pointerMaxMs: 0,
    boardRenderCount: 0,
    boardMovingRenderCount: 0,
    latestCommitMs: 0,
    latestSaveMs: 0,
    latestSerializeMs: 0,
    textTileRenderCount: 0,
    textTileMovingRenderCount: 0,
    textTileMeasurePassCount: 0,
    textTileSizeWriteCount: 0,
    tileMovingRenderCount: 0,
    fpsHistory: [],
    frameMsHistory: [],
  });

  useEffect(() => {
    let rafId = 0;
    let lastFrameTime = performance.now();
    let sampleStartTime = lastFrameTime;
    let sampleFrameCount = 0;
    let sampleFrameMsTotal = 0;
    let sampleDroppedFrameCount = 0;

    function tick(now) {
      const frameMs = Math.max(0, now - lastFrameTime);
      lastFrameTime = now;
      sampleFrameCount += 1;
      sampleFrameMsTotal += frameMs;

      if (frameMs > 24) {
        sampleDroppedFrameCount += 1;
      }

      if (now - sampleStartTime >= 250) {
        const elapsedMs = Math.max(1, now - sampleStartTime);
        const fps = (sampleFrameCount * 1000) / elapsedMs;
        const averageFrameMs = sampleFrameMsTotal / Math.max(1, sampleFrameCount);
        const pointerStats = readPointerMoveStats();
        const perfStore = window.__AIRPASTE_PERF__ ?? null;
        const latestCommit = perfStore?.commits?.[perfStore.commits.length - 1] ?? null;
        const latestSave = perfStore?.saves?.lastSample ?? null;
        const textTiles = perfStore?.textTiles ?? null;

        setSnapshot((currentSnapshot) => ({
          fps,
          frameMs: averageFrameMs,
          droppedFrames: sampleDroppedFrameCount,
          pointerAvgMs: pointerStats?.avgMs ?? 0,
          pointerMaxMs: pointerStats?.maxMs ?? 0,
          boardRenderCount: perfStore?.boardRenders?.count ?? 0,
          boardMovingRenderCount: perfStore?.boardRenders?.movingCount ?? 0,
          latestCommitMs: latestCommit?.durationMs ?? 0,
          latestSaveMs: latestSave?.saveMs ?? 0,
          latestSerializeMs: latestSave?.serializeMs ?? 0,
          textTileRenderCount: textTiles?.renderCount ?? 0,
          textTileMovingRenderCount: textTiles?.movingRenderCount ?? 0,
          textTileMeasurePassCount: textTiles?.measurePassCount ?? 0,
          textTileSizeWriteCount: textTiles?.sizeWriteCount ?? 0,
          tileMovingRenderCount: perfStore?.tileRenders?.movingCount ?? 0,
          fpsHistory: [...currentSnapshot.fpsHistory, fps].slice(-PERF_HISTORY_LIMIT),
          frameMsHistory: [...currentSnapshot.frameMsHistory, averageFrameMs].slice(-PERF_HISTORY_LIMIT),
        }));

        sampleStartTime = now;
        sampleFrameCount = 0;
        sampleFrameMsTotal = 0;
        sampleDroppedFrameCount = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    }

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    writePerfDock(dock);
  }, [dock]);

  useEffect(() => () => window.clearTimeout(closeTimerRef.current), []);

  // The stack can mount after this (tiles arriving, panes opening), so look
  // the slot up again after every render; it only sets state when it changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const slot = document.querySelector("[data-perf-slot]");

    if (slot !== titlebarSlot) {
      setTitlebarSlot(slot);
    }
  });

  // Dragging works from the icon and the panel header. The anchor is the
  // top-right corner (right/top from the window edges), so the panel opens
  // out of the icon and the icon stays put when it closes.
  useEffect(() => {
    function handlePointerMove(event) {
      const drag = dragStateRef.current;
      if (!drag) {
        return;
      }

      const deltaX = event.clientX - drag.startX;
      const deltaY = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(deltaX, deltaY) < PERF_CLICK_SLOP_PX) {
        return;
      }

      drag.moved = true;
      setIsDragging(true);
      const rect = overlayRef.current?.getBoundingClientRect();
      const width = rect?.width ?? PERF_DOCK_ICON_SIZE;
      const height = rect?.height ?? PERF_DOCK_ICON_SIZE;
      setDock((current) => ({
        ...current,
        right: clampNumber(drag.startRight - deltaX, PERF_DOCK_MARGIN, window.innerWidth - width - PERF_DOCK_MARGIN),
        top: clampNumber(drag.startTop + deltaY, PERF_DOCK_MARGIN, window.innerHeight - height - PERF_DOCK_MARGIN),
      }));
    }

    function handlePointerUp() {
      const drag = dragStateRef.current;
      dragStateRef.current = null;
      setIsDragging(false);

      // A click (no drag) on the icon opens the panel.
      if (drag && !drag.moved && drag.source === "icon") {
        window.clearTimeout(closeTimerRef.current);
        setPhase("open");
        setDock((current) => ({ ...current, expanded: true }));
      }
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, []);

  const fpsCap = Math.max(60, Math.ceil(Math.max(60, ...snapshot.fpsHistory) / 10) * 10);
  const frameMsCap = Math.max(20, Math.ceil(Math.max(20, ...snapshot.frameMsHistory) / 5) * 5);
  const fpsPoints = createChartPoints(snapshot.fpsHistory, fpsCap);
  const frameMsPoints = createChartPoints(snapshot.frameMsHistory, frameMsCap);
  const perfSummaryText = useMemo(() => [
    `FPS: ${Math.round(snapshot.fps)}`,
    `Frame ms: ${roundMetric(snapshot.frameMs)} ms`,
    `Dropped: ${snapshot.droppedFrames}`,
    `Visible: ${visibleTileCount}/${totalTileCount}`,
    `Rendered: ${renderedTileCount}`,
    `Drag layers: ${activeDragLayers}`,
    `DOM islands: ${domIslandCount}`,
    `Live embeds: ${activeEmbedTileCount}`,
    `Pointer avg: ${roundMetric(snapshot.pointerAvgMs)} ms`,
    `Pointer max: ${roundMetric(snapshot.pointerMaxMs)} ms`,
    `Renders: ${snapshot.boardRenderCount}`,
    `Move renders: ${snapshot.boardMovingRenderCount}`,
    `Move tile renders: ${snapshot.tileMovingRenderCount}`,
    `Save: ${roundMetric(snapshot.latestSaveMs)} ms`,
    `Serialize: ${roundMetric(snapshot.latestSerializeMs)} ms`,
    `Commit: ${roundMetric(snapshot.latestCommitMs)} ms`,
    `Text renders: ${snapshot.textTileRenderCount}`,
    `Text move renders: ${snapshot.textTileMovingRenderCount}`,
    `Text measure passes: ${snapshot.textTileMeasurePassCount}`,
    `Text size writes: ${snapshot.textTileSizeWriteCount}`,
    `LOD mode: ${workspaceLodLevel === WORKSPACE_LOD_LEVEL.FAR ? "1 (far)" : "0 (normal)"}`,
    `LOD tiles: 0=${lodLevelCounts.lod0} 1=${lodLevelCounts.lod1}`,
    `Preview tiers: t${previewTierCounts.thumbnail} m${previewTierCounts.medium} h${previewTierCounts.high} o${previewTierCounts.original}`,
    `State: ${isCanvasMoving ? "moving" : "idle"}`,
  ].join("\n"), [
    activeDragLayers,
    activeEmbedTileCount,
    domIslandCount,
    isCanvasMoving,
    snapshot.boardRenderCount,
    snapshot.boardMovingRenderCount,
    snapshot.droppedFrames,
    snapshot.fps,
    snapshot.frameMs,
    snapshot.latestCommitMs,
    snapshot.textTileMeasurePassCount,
    snapshot.textTileMovingRenderCount,
    snapshot.textTileRenderCount,
    snapshot.textTileSizeWriteCount,
    snapshot.tileMovingRenderCount,
    snapshot.latestSaveMs,
    snapshot.latestSerializeMs,
    snapshot.pointerAvgMs,
    snapshot.pointerMaxMs,
    totalTileCount,
    renderedTileCount,
    workspaceLodLevel,
    lodLevelCounts.lod0,
    lodLevelCounts.lod1,
    previewTierCounts.high,
    previewTierCounts.medium,
    previewTierCounts.original,
    previewTierCounts.thumbnail,
    visibleTileCount,
  ]);
  const handleCopyPerf = useCallback(async () => {
    try {
      await copyTextToClipboard(perfSummaryText);
      toast("success", "Performance stats copied");
    } catch {
      toast("error", "Could not copy performance stats");
    }
  }, [perfSummaryText, toast]);

  const beginDrag = useCallback((event, source) => {
    if (event.button !== 0) {
      return;
    }

    if (source === "header" && event.target instanceof Element && event.target.closest("button")) {
      return;
    }

    event.preventDefault();
    dragStateRef.current = {
      source,
      startX: event.clientX,
      startY: event.clientY,
      startRight: dock.right,
      startTop: dock.top,
      moved: false,
    };
  }, [dock.right, dock.top]);

  const collapse = useCallback(() => {
    setPhase("closing");
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setPhase("closed");
      setDock((current) => ({ ...current, expanded: false }));
    }, PERF_WARP_MS);
  }, []);

  const fpsTone = snapshot.fps >= 55 ? "good" : snapshot.fps >= 30 ? "warn" : "bad";

  const openPanel = useCallback(() => {
    window.clearTimeout(closeTimerRef.current);
    setPhase("open");
    setDock((current) => ({ ...current, expanded: true }));
  }, []);

  // Closed, the toggle sits at the right end of the titlebar. Open, the panel
  // is portaled to <body> so nothing on the canvas can paint over it.
  if (phase === "closed" && titlebarSlot) {
    return createPortal(
      <button
        type="button"
        className={`canvas-minimap__toggle canvas-minimap__perf canvas-minimap__perf--${fpsTone}`}
        aria-label={`Performance: ${Math.round(snapshot.fps)} fps. Open panel`}
        title={`Performance: ${Math.round(snapshot.fps)} fps`}
        onClick={openPanel}
      >
        <Gauge size={16} aria-hidden="true" />
        <span className="canvas-minimap__perf-dot" aria-hidden="true" />
      </button>,
      titlebarSlot,
    );
  }

  return createPortal(
    <div
      ref={overlayRef}
      className={`canvas-perf-overlay canvas-perf-overlay--${phase}${isDragging ? " canvas-perf-overlay--dragging" : ""}`}
      aria-live="off"
      style={{ right: `${dock.right}px`, top: `${dock.top}px` }}
      // Keep canvas pan/select/deselect from seeing clicks on the panel.
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {phase === "closed" ? (
        <button
          type="button"
          className={`canvas-perf-overlay__dock canvas-perf-overlay__dock--${fpsTone}`}
          aria-label={`Performance: ${Math.round(snapshot.fps)} fps. Open panel`}
          title="Performance"
          onPointerDown={(event) => beginDrag(event, "icon")}
        >
          <Gauge size={24} aria-hidden="true" />
          <span className="canvas-perf-overlay__dock-fps">{Math.round(snapshot.fps)}</span>
        </button>
      ) : (
      <div className="canvas-perf-overlay__panel">
      <div
        className="canvas-perf-overlay__header"
        onPointerDown={(event) => beginDrag(event, "header")}
      >
        <span>PERF</span>
        <span className={`canvas-perf-overlay__state canvas-perf-overlay__state--${isCanvasMoving ? "moving" : "idle"}`}>
          {isCanvasMoving ? "moving" : "idle"}
        </span>
        <AppButton
          tone="unstyled"
          className="canvas-perf-overlay__minimize"
          type="button"
          aria-label="Minimize performance panel"
          title="Minimize"
          onClick={collapse}
        >
          <Minus size={12} aria-hidden="true" />
        </AppButton>
      </div>
      <div className="canvas-perf-overlay__header-actions">
        {onOpenTestingTilesCanvas ? (
          <AppButton
            tone="unstyled"
            className="canvas-perf-overlay__copy"
            type="button"
            onClick={() => { void onOpenTestingTilesCanvas(); }}
          >
            Dev
          </AppButton>
        ) : null}
        <AppButton tone="unstyled" className="canvas-perf-overlay__copy" type="button" onClick={() => window.dispatchEvent(new CustomEvent("airpaste:toggleDevConsole"))} title="Toggle developer console (Ctrl+`)">Console</AppButton>
        <AppButton tone="unstyled"
          className="canvas-perf-overlay__copy"
          type="button"
          onClick={() => { void handleCopyPerf(); }}
        >
          Copy
        </AppButton>
      </div>
      <svg
        className="canvas-perf-overlay__chart"
        width={PERF_CHART_WIDTH}
        height={PERF_CHART_HEIGHT}
        viewBox={`0 0 ${PERF_CHART_WIDTH} ${PERF_CHART_HEIGHT}`}
        role="img"
        aria-label="Canvas performance chart"
      >
        <line x1="0" y1={PERF_CHART_HEIGHT - 1} x2={PERF_CHART_WIDTH} y2={PERF_CHART_HEIGHT - 1} />
        {frameMsPoints ? (
          <polyline className="canvas-perf-overlay__line canvas-perf-overlay__line--frame" points={frameMsPoints} />
        ) : null}
        {fpsPoints ? (
          <polyline className="canvas-perf-overlay__line canvas-perf-overlay__line--fps" points={fpsPoints} />
        ) : null}
      </svg>
      <div className="canvas-perf-overlay__legend">
        <span className="canvas-perf-overlay__legend-item canvas-perf-overlay__legend-item--fps">fps</span>
        <span className="canvas-perf-overlay__legend-item canvas-perf-overlay__legend-item--frame">frame ms</span>
      </div>
      <div className="canvas-perf-overlay__stats">
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">FPS</span>
          <span className={`canvas-perf-overlay__value ${snapshot.fps >= 55 ? "canvas-perf-overlay__value--good" : snapshot.fps >= 30 ? "canvas-perf-overlay__value--warn" : "canvas-perf-overlay__value--bad"}`}>{Math.round(snapshot.fps)}</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Frame</span>
          <span className={`canvas-perf-overlay__value ${snapshot.frameMs <= 18 ? "canvas-perf-overlay__value--good" : snapshot.frameMs <= 33 ? "canvas-perf-overlay__value--warn" : "canvas-perf-overlay__value--bad"}`}>{roundMetric(snapshot.frameMs)} ms</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Dropped</span>
          <span className="canvas-perf-overlay__value">{snapshot.droppedFrames}</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Visible</span>
          <span className="canvas-perf-overlay__value">{visibleTileCount}/{totalTileCount}</span>
        </div>
        <div className="canvas-perf-overlay__divider" />
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Rendered</span>
          <span className="canvas-perf-overlay__value">{renderedTileCount}</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">DOM islands</span>
          <span className="canvas-perf-overlay__value">{domIslandCount}</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Live embeds</span>
          <span className="canvas-perf-overlay__value">{activeEmbedTileCount}</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Move renders</span>
          <span className="canvas-perf-overlay__value">{snapshot.boardMovingRenderCount}</span>
        </div>
        {import.meta.env.DEV ? (
          <div className="canvas-perf-overlay__row">
            <span className="canvas-perf-overlay__label">Move tile renders</span>
            <span className="canvas-perf-overlay__value">{snapshot.tileMovingRenderCount}</span>
          </div>
        ) : null}
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Text measures</span>
          <span className="canvas-perf-overlay__value">{snapshot.textTileMeasurePassCount}</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Text writes</span>
          <span className="canvas-perf-overlay__value">{snapshot.textTileSizeWriteCount}</span>
        </div>
        <div className="canvas-perf-overlay__divider" />
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Save</span>
          <span className="canvas-perf-overlay__value">{roundMetric(snapshot.latestSaveMs)} ms</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Serialize</span>
          <span className="canvas-perf-overlay__value">{roundMetric(snapshot.latestSerializeMs)} ms</span>
        </div>
        <div className="canvas-perf-overlay__row">
          <span className="canvas-perf-overlay__label">Preview tiers</span>
          <span className="canvas-perf-overlay__value">t{previewTierCounts.thumbnail}/m{previewTierCounts.medium}/h{previewTierCounts.high}/o{previewTierCounts.original}</span>
        </div>
      </div>
      </div>
      )}
    </div>,
    document.body,
  );
}

export default function CanvasWorkspaceView() {
  const [snapSettings, setSnapSettings] = useState(DEFAULT_CANVAS_SNAP_SETTINGS);
  const previousBoardSnapshotRef = useRef(null);
  const tileMetaCacheRef = useRef(new Map());
  const tileRenderHintCacheRef = useRef(new Map());
  const lodFrozenZoomRef = useRef(1);
  const lodFreezeActiveRef = useRef(false);
  const workspaceLodLevelRef = useRef(WORKSPACE_LOD_LEVEL.NORMAL);
  const {
    canRedo,
    canUndo,
    commitWorkspaceChange,
    currentEditor,
    discardWorkspaceDraft,
    folderPath,
    homeData,
    openTestingTilesCanvas,
    openExistingWorkspace,
    saveHomeUiState,
    setCanvasInteractionState,
    setViewport,
    setWorkspaceView,
    canvasClipboard,
    canvasWorkspaces,
    redoWorkspaceChange,
    undoWorkspaceChange,
    workspace,
    commitWorkspaceChangeForPath,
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
    setCanvasClipboard,
    updateExistingCard,
    updateExistingCards,
    isCanvasLoading = false,
    loadingCanvasTiles = null,
  } = useAppContext();
  const tileAppContext = useMemo(() => ({
    currentEditor,
    deleteExistingCard,
    folderPath,
    setCanvasInteractionState,
    updateExistingCard,
  }), [currentEditor, deleteExistingCard, folderPath, setCanvasInteractionState, updateExistingCard]);
  const checklistCards = useStableChecklistCards(workspace.cards);
  const { log } = useLog();
  const { toast } = useToast();
  const pane = useCanvasPane();
  const isActivePaneRef = useRef(pane.isActive);
  isActivePaneRef.current = pane.isActive;
  const [cullingTick, setCullingTick] = useState(0);
  const [textBoxEditorState, setTextBoxEditorState] = useState(null);
  const [stickerDragState, setStickerDragState] = useState(null);
  const stickerPreviewRef = useRef(null);
  const [stickerPlacementStates, setStickerPlacementStates] = useState([]);
  const [animatingStickerTileIds, setAnimatingStickerTileIds] = useState([]);
  const [canvasEntrySequence, setCanvasEntrySequence] = useState(0);
  // Switching pages plays the same staggered settle as leaving grid view.
  // Decided during render (not in an effect) so the new page's tiles mount
  // already hidden, instead of flashing in for a frame first; dropped again
  // once the stagger is done, so tiles culled back in later don't replay it.
  const [entryPageId, setEntryPageId] = useState(workspace.activePageId);
  const [pageEntryId, setPageEntryId] = useState(0);
  if (entryPageId !== workspace.activePageId) {
    setEntryPageId(workspace.activePageId);
    setPageEntryId((id) => id + 1);
  }
  useEffect(() => {
    if (!pageEntryId) {
      return undefined;
    }
    const timeoutId = window.setTimeout(() => setPageEntryId(0), 1100);
    return () => window.clearTimeout(timeoutId);
  }, [pageEntryId]);
  const showDeveloperQaActions = isPreviewDebugModeEnabled();
  const textBoxEditRequestIdRef = useRef(0);
  const stickerDragStateRef = useRef(null);
  const stickerPlacementStatesRef = useRef([]);
  const stickerPlacementCleanupTimeoutsRef = useRef(new Map());
  const stickerAnimationTimeoutsRef = useRef(new Map());
  const isStickerDragging = stickerDragState !== null;
  const workspaceView = workspace.view ?? { mode: "flat" };
  const isGridMode = workspaceView.mode === "grid";
  // Curved view (toggle next to Home in the top bar): canvas only.
  // Per page, and per split pane (each pane is its own page or file). The
  // active pane tells the top bar's switch which one it controls.
  const curvedViewKey = curveKey(currentEditor.filePath, workspace.activePageId);
  const isCurvedView = useCurvedView(curvedViewKey) && !isGridMode;
  useEffect(() => {
    if (!pane.isActive || !curvedViewKey) {
      return undefined;
    }
    setActiveCurveTarget(curvedViewKey);
    return () => clearActiveCurveTarget(curvedViewKey);
  }, [curvedViewKey, pane.isActive]);

  // Home's board scrolls only as far as its last row.
  const boardCardsRef = useRef(workspace.cards);
  boardCardsRef.current = workspace.cards;
  const getBoardScrollBottom = useCallback(() => getBoardContentBottom(boardCardsRef.current), []);
  const canvas = useCanvasSystem({
    viewport: workspace.viewport,
    onViewportChange: setViewport,
    scrollOnly: Boolean(pane.homeBoard),
    getScrollBottom: pane.homeBoard ? getBoardScrollBottom : null,
  });
  const cameraIsMoving = canvas.isPanning || canvas.isZooming;
  const drawingTool = useDrawingTool({
    drawings: workspace.drawings,
    commitWorkspaceChange,
    enabled: !isGridMode,
  });
  const canvasToolMode = drawingTool.activeTool;
  const selectedCanvasToolMode = drawingTool.selectedTool;
  const isLineToolActive = drawingTool.isStrokeToolActive;
  const isTextToolActive = drawingTool.isTextToolActive;
  const setCanvasToolMode = drawingTool.handleToolModeChange;
  const canvasToolModeRef = useRef(canvasToolMode);
  canvasToolModeRef.current = canvasToolMode;
  const clearDraftLine = drawingTool.handleEscape;
  const deleteSelectedDrawingObject = drawingTool.deleteSelectedObject;
  const commands = useCanvasCommands({
    folderPath,
    canvasFilePath: currentEditor.filePath,
    workspace,
    getViewportCenter: canvas.getViewportCenter,
    getPastePoint: canvas.getPastePoint,
    openFolderDialog: openExistingWorkspace,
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
  });
  const recordStickerPipelineStage = useCallback((stage, detail = {}, level = "info") => {
    const payload = {
      stage,
      ...detail,
    };
    recordStickerDebug("pipeline-stage", payload);
    log(level, `Sticker pipeline ${stage}`, payload);
  }, [log]);

  useEffect(() => {
    stickerPlacementStatesRef.current = stickerPlacementStates;
  }, [stickerPlacementStates]);

  useEffect(() => () => {
    stickerPlacementCleanupTimeoutsRef.current.forEach((timeoutId) => {
      window.clearTimeout(timeoutId);
    });
    stickerPlacementCleanupTimeoutsRef.current.clear();
    stickerAnimationTimeoutsRef.current.forEach((timeoutId) => {
      window.clearTimeout(timeoutId);
    });
    stickerAnimationTimeoutsRef.current.clear();
  }, []);

  const markStickerPlacementStage = useCallback((tileId, stage, detail = {}, level = "info") => {
    if (!tileId || !stage) {
      return false;
    }

    let shouldRecord = false;

    setStickerPlacementStates((currentStates) => currentStates.map((entry) => {
      if (entry.tileId !== tileId || entry.stages?.[stage] === true) {
        return entry;
      }

      shouldRecord = true;
      return {
        ...entry,
        stages: {
          ...entry.stages,
          [stage]: true,
        },
      };
    }));

    if (!shouldRecord) {
      return false;
    }

    const placementEntry = stickerPlacementStatesRef.current.find((entry) => entry.tileId === tileId) ?? null;
    recordStickerPipelineStage(stage, {
      tileId,
      stickerId: placementEntry?.stickerId ?? null,
      label: placementEntry?.label ?? "",
      ...detail,
    }, level);
    return true;
  }, [recordStickerPipelineStage]);

  const registerStickerPlacement = useCallback((tile, sticker, worldPoint) => {
    if (!tile?.id) {
      return;
    }

    const cleanupTimeoutId = stickerPlacementCleanupTimeoutsRef.current.get(tile.id);
    if (cleanupTimeoutId) {
      window.clearTimeout(cleanupTimeoutId);
    }

    setStickerPlacementStates((currentStates) => [
      ...currentStates.filter((entry) => entry.tileId !== tile.id),
      {
        tileId: tile.id,
        stickerId: sticker?.id ?? null,
        label: tile?.title ?? sticker?.label ?? "Sticker",
        createdAt: Date.now(),
        stages: {
          created: true,
          normalized: false,
          "in-layout": false,
          "render-layer": false,
          animated: false,
        },
      },
    ]);

    const timeoutId = window.setTimeout(() => {
      const latestEntry = stickerPlacementStatesRef.current.find((entry) => entry.tileId === tile.id) ?? null;

      if (latestEntry) {
        const missingStages = Object.entries(latestEntry.stages)
          .filter(([, completed]) => completed !== true)
          .map(([stageName]) => stageName);

        if (missingStages.length > 0) {
          recordStickerDebug("verification-failed", {
            tileId: tile.id,
            stickerId: latestEntry.stickerId,
            missingStages,
          });
          log("warn", "Sticker verification failed", {
            tileId: tile.id,
            stickerId: latestEntry.stickerId,
            missingStages,
          });
        }
      }

      setStickerPlacementStates((currentStates) => currentStates.filter((entry) => entry.tileId !== tile.id));
      stickerPlacementCleanupTimeoutsRef.current.delete(tile.id);
    }, 1800);

    stickerPlacementCleanupTimeoutsRef.current.set(tile.id, timeoutId);
    recordStickerPipelineStage("created", {
      tileId: tile.id,
      stickerId: sticker?.id ?? null,
      label: tile?.title ?? sticker?.label ?? "Sticker",
      worldX: Math.round(worldPoint?.x ?? tile.x ?? 0),
      worldY: Math.round(worldPoint?.y ?? tile.y ?? 0),
    });
  }, [log, recordStickerPipelineStage]);

  const dropImport = useCanvasDropImport({
    canvas,
    commands,
    folderPath,
    log,
    resolveDropPoint: (capturedPayload) => {
      if (isGridMode) {
        return canvas.getViewportCenter();
      }

      return canvas.clientToWorldPoint(capturedPayload.clientPoint.x, capturedPayload.clientPoint.y);
    },
    toast,
  });

  // Split screen: this pane is a drop target for the other pane's tile
  // drags, and its own drags can be dropped over there.
  const paneWorkspaceRef = useRef(workspace);
  paneWorkspaceRef.current = workspace;
  const paneFilePathRef = useRef(currentEditor.filePath);
  paneFilePathRef.current = currentEditor.filePath;
  const canvasWorkspacesRef = useRef(canvasWorkspaces);
  canvasWorkspacesRef.current = canvasWorkspaces;
  const { registerPane, findDropPane, setDropTargetPane, paneId } = pane;
  useEffect(() => {
    if (!registerPane) return undefined;
    return registerPane(paneId, {
      getPageId: () => paneWorkspaceRef.current.activePageId,
      getFilePath: () => paneFilePathRef.current,
      getElement: () => canvas.containerRef.current,
      clientToWorldPoint: canvas.clientToWorldPoint,
      getZoom: () => canvas.getViewportSnapshot?.()?.zoom ?? 1,
    });
  }, [canvas, canvas.clientToWorldPoint, canvas.containerRef, paneId, registerPane]);

  // Tiles dragged out of this pane can land in any other pane on screen
  // (split screen's other half, the floating view): same page, another
  // page of this file, or another file.
  const externalDrop = useMemo(() => {
    if (!findDropPane) return null;
    return {
      hitTest: (clientX, clientY) => findDropPane(clientX, clientY, paneId),
      preview: (target, info) => setDropTargetPane?.(target?.paneId ?? null, info),
      drop: (target, { tileIds, pointerWorldStart, clientX, clientY }) => {
        const dropWorld = target.clientToWorldPoint(clientX, clientY);
        const delta = {
          x: dropWorld.x - pointerWorldStart.x,
          y: dropWorld.y - pointerWorldStart.y,
        };
        const sourcePageId = paneWorkspaceRef.current.activePageId;
        const targetPageId = target.getPageId();
        if (!targetPageId) return false;

        const sourcePath = paneFilePathRef.current;
        const targetPath = target.getFilePath?.() ?? sourcePath;
        if (sourcePath && targetPath && targetPath !== sourcePath) {
          const sourceWorkspace = canvasWorkspacesRef.current?.[sourcePath]?.present;
          const targetWorkspace = canvasWorkspacesRef.current?.[targetPath]?.present;
          const result = moveTilesBetweenFiles(sourceWorkspace, targetWorkspace, {
            sourcePageId,
            targetPageId,
            tileIds,
            delta,
          });
          if (!result) return false;
          commitWorkspaceChangeForPath(targetPath, result.target);
          commitWorkspaceChangeForPath(sourcePath, result.source);
          return true;
        }

        commitWorkspaceChange((current) => moveTilesBetweenPages(
          sourcePageId === targetPageId
            ? movePageTilesBy(current, sourcePageId, tileIds, delta)
            : current,
          { sourcePageId, targetPageId, tileIds, delta },
        ));
        return true;
      },
    };
  }, [commitWorkspaceChange, commitWorkspaceChangeForPath, findDropPane, paneId, setDropTargetPane]);

  const interactions = useCanvasInteractionSystem({
    cards: workspace.cards,
    groups: workspace.groups,
    canvas,
    commands,
    interactionMode: drawingTool.activeTool,
    resetKey: folderPath,
    snapSettings,
    suppressHoverUpdates: cameraIsMoving || isLineToolActive,
    externalDrop,
  });
  // Strokes: a press on empty canvas (not a tile) may pick a stroke.
  const isCanvasBackgroundTarget = useCallback((target) => (
    target === canvas.containerRef.current
    || Boolean(target?.classList?.contains("canvas__content"))
    || Boolean(target?.classList?.contains("canvas__grid"))
  ), [canvas.containerRef]);
  const interactionsRef = useRef(interactions);
  interactionsRef.current = interactions;
  const clearTileSelectionForStrokes = useCallback(() => {
    const current = interactionsRef.current;
    if (current.selectedTileIds.length > 0 || current.selectedGroupIds.length > 0) {
      current.replaceSelection([]);
    }
  }, []);
  const resetTransientState = interactions.resetTransientState;

  useEffect(() => {
    stickerDragStateRef.current = stickerDragState;
  }, [stickerDragState]);

  useEffect(() => {
    if (!isStickerDragging) {
      return undefined;
    }

    const updateDragPosition = (event) => {
      const canvasElement = canvas.containerRef.current;
      const isOverCanvas = getStickerCanvasHoverState(
        canvasElement,
        event.clientX,
        event.clientY,
      );

      // The preview follows the pointer through its own style; the canvas
      // re-renders only when it crosses the canvas edge.
      const preview = stickerPreviewRef.current;
      if (preview) {
        preview.style.left = `${event.clientX}px`;
        preview.style.top = `${event.clientY}px`;
      }

      setStickerDragState((currentState) => (
        currentState && currentState.isOverCanvas !== isOverCanvas
          ? {
            ...currentState,
            pointerX: event.clientX,
            pointerY: event.clientY,
            isOverCanvas,
          }
          : currentState
      ));
    };

    const finishDrag = (event) => {
      const canvasElement = canvas.containerRef.current;
      const isOverCanvas = getStickerCanvasHoverState(
        canvasElement,
        event.clientX,
        event.clientY,
      );
      const activeStickerDragState = stickerDragStateRef.current;
      const canvasRect = canvasElement?.getBoundingClientRect?.() ?? null;
      const debugDetail = {
        stickerId: activeStickerDragState?.sticker?.id ?? null,
        clientX: event.clientX,
        clientY: event.clientY,
        isOverCanvas,
        canvasRect: canvasRect ? {
          left: Math.round(canvasRect.left),
          top: Math.round(canvasRect.top),
          right: Math.round(canvasRect.right),
          bottom: Math.round(canvasRect.bottom),
        } : null,
      };

      recordStickerDebug("drop-attempt", debugDetail);
      log("info", "Sticker drop attempt", debugDetail);

      if (isOverCanvas) {
        const worldPoint = canvas.clientToWorldPoint(event.clientX, event.clientY);
        if (!activeStickerDragState) {
          recordStickerDebug("drop-missing-drag-state", {
            clientX: event.clientX,
            clientY: event.clientY,
          });
          log("warn", "Sticker drop ended without an active drag state");
          setStickerDragState(null);
          return;
        }

        const createdTile = commands.createSticker({
          ...activeStickerDragState.sticker,
          width: activeStickerDragState.width,
          height: activeStickerDragState.height,
        }, worldPoint);

        const createdTileDetail = {
          stickerId: activeStickerDragState.sticker?.id ?? null,
          tileId: createdTile?.id ?? null,
          worldX: Math.round(worldPoint.x),
          worldY: Math.round(worldPoint.y),
          previewWidth: activeStickerDragState.previewWidth,
          previewHeight: activeStickerDragState.previewHeight,
          naturalWidth: activeStickerDragState.width,
          naturalHeight: activeStickerDragState.height,
        };

        recordStickerDebug("drop-created", createdTileDetail);
        log("success", "Sticker drop created tile", createdTileDetail);
        registerStickerPlacement(createdTile, activeStickerDragState.sticker, worldPoint);
      } else if (activeStickerDragState) {
        const rejectionDetail = {
          stickerId: activeStickerDragState.sticker?.id ?? null,
          clientX: event.clientX,
          clientY: event.clientY,
          reason: "release-outside-canvas",
        };
        recordStickerDebug("drop-rejected", rejectionDetail);
        log("warn", "Sticker drop rejected", rejectionDetail);
      }

      setStickerDragState(null);
    };

    const handlePointerUp = (event) => {
      finishDrag(event);
    };

    const handlePointerCancel = () => {
      setStickerDragState(null);
    };

    window.addEventListener("pointermove", updateDragPosition);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);

    return () => {
      window.removeEventListener("pointermove", updateDragPosition);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, [canvas, commands, isStickerDragging, log, registerStickerPlacement]);

  useEffect(() => {
    resetTransientState();
  }, [resetTransientState, workspaceView.mode]);

  useEffect(() => {
    setSnapSettings(normalizeCanvasSnapSettings(homeData?.uiState));
  }, [homeData?.uiState]);

  const buildCanvasClipboardPayload = useCallback((mode) => {
    if (interactions.selectedTileIds.length === 0) {
      return null;
    }

    const payload = createCanvasSelectionClipboardPayload(
      getWorkspaceActivePage(workspace),
      interactions.selectedTileIds,
    );

    if (!payload) {
      return null;
    }

    return {
      ...payload,
      mode,
      pasteCount: 0,
      sourceFilePath: currentEditor.filePath,
      sourcePageId: workspace.activePageId,
      sourceTileIds: [...interactions.selectedTileIds],
    };
  }, [currentEditor.filePath, interactions.selectedTileIds, workspace]);

  const copySelectedCanvasSelection = useCallback(() => {
    const payload = buildCanvasClipboardPayload("copy");

    if (!payload) {
      return false;
    }

    setCanvasClipboard(payload);

    log("info", "Copied selected canvas items", {
      tileCount: payload.tiles.length,
      edgeCount: payload.edges.length,
      groupCount: payload.groups.length,
    });
    toast("success", payload.tiles.length === 1 ? "1 item copied." : `${payload.tiles.length} items copied.`);
    return true;
  }, [buildCanvasClipboardPayload, log, setCanvasClipboard, toast]);

  const cutSelectedCanvasSelection = useCallback(() => {
    const payload = buildCanvasClipboardPayload("cut");

    if (!payload) {
      return false;
    }

    setCanvasClipboard(payload);

    log("info", "Cut selected canvas items", {
      tileCount: payload.tiles.length,
      edgeCount: payload.edges.length,
      groupCount: payload.groups.length,
    });
    toast("info", payload.tiles.length === 1 ? "1 item marked for cut." : `${payload.tiles.length} items marked for cut.`);
    return true;
  }, [buildCanvasClipboardPayload, log, setCanvasClipboard, toast]);

  const pasteCanvasSelection = useCallback((event = null) => {
    if (!canvasClipboard?.tiles?.length) {
      return false;
    }

    const nextPasteCount = Math.max(0, Number(canvasClipboard.pasteCount) || 0) + 1;
    // Pasted tiles land as a group at a random spot inside the middle of the
    // view (systems/canvas/pastePlacement.js), wherever they were copied or
    // cut from (another file's coordinates mean nothing here), so repeated
    // pastes scatter instead of stacking.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    canvasClipboard.tiles.forEach((tile) => {
      if (tile?.parentRackId && canvasClipboard.tiles.some((other) => other?.id === tile.parentRackId)) return;
      const x = Number(tile?.x);
      const y = Number(tile?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const w = Number.isFinite(Number(tile?.width)) ? Number(tile.width) : 0;
      const h = Number.isFinite(Number(tile?.height)) ? Number(tile.height) : 0;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
    });
    const hasBounds = Number.isFinite(minX);
    const center = hasBounds
      ? (canvas.getPastePoint?.({ width: maxX - minX, height: maxY - minY }) ?? canvas.getViewportCenter())
      : null;
    const pastedSelection = pasteCanvasSelectionClipboardPayload(canvasClipboard, {
      offsetX: hasBounds && Number.isFinite(center?.x) ? Math.round(center.x - (minX + maxX) / 2) : 24 * nextPasteCount,
      offsetY: hasBounds && Number.isFinite(center?.y) ? Math.round(center.y - (minY + maxY) / 2) : 24 * nextPasteCount,
    });

    if (!pastedSelection?.tiles?.length) {
      return false;
    }

    if (event?.preventDefault) {
      event.preventDefault();
    }

    const isCutPaste = canvasClipboard.mode === "cut";
    const sourceFileMatches = canvasClipboard.sourceFilePath === currentEditor.filePath;
    const sourceTileIds = Array.isArray(canvasClipboard.sourceTileIds) ? canvasClipboard.sourceTileIds : [];

    if (isCutPaste && !sourceFileMatches) {
      commitWorkspaceChangeForPath(canvasClipboard.sourceFilePath, (current) => ({
        ...current,
        pages: current.pages.map((page) => (
          page.id === canvasClipboard.sourcePageId
            ? {
              ...page,
              cards: sourceTileIds.reduce((nextCards, tileId) => removeCard(nextCards, tileId), page.cards),
              edges: removeStructuredEntriesForTileIds(page.edges, sourceTileIds),
              groups: removeStructuredEntriesForTileIds(page.groups, sourceTileIds),
            }
            : page
        )),
      }));
    }

    commitWorkspaceChange((current) => {
      const activePage = getWorkspaceActivePage(current);

      return {
        ...current,
        activePageId: activePage.id,
        pages: current.pages.map((page) => {
          const isSourcePage = isCutPaste
            && sourceFileMatches
            && page.id === canvasClipboard.sourcePageId;
          const basePage = isSourcePage
            ? {
              ...page,
              cards: sourceTileIds.reduce((nextCards, tileId) => removeCard(nextCards, tileId), page.cards),
              edges: removeStructuredEntriesForTileIds(page.edges, sourceTileIds),
              groups: removeStructuredEntriesForTileIds(page.groups, sourceTileIds),
            }
            : page;

          if (page.id !== activePage.id) {
            return basePage;
          }

          return {
            ...basePage,
            cards: [...basePage.cards, ...pastedSelection.tiles],
            edges: [...(Array.isArray(basePage.edges) ? basePage.edges : []), ...pastedSelection.edges],
            groups: [...(Array.isArray(basePage.groups) ? basePage.groups : []), ...pastedSelection.groups],
          };
        }),
      };
    });

    setCanvasClipboard(
      canvasClipboard.mode === "cut"
        ? null
        : {
          ...canvasClipboard,
          pasteCount: nextPasteCount,
        },
    );
    interactions.replaceSelection(pastedSelection.newTileIds);
    interactions.closeContextMenu();

    log("info", "Pasted canvas items into active page", {
      tileCount: pastedSelection.tiles.length,
      edgeCount: pastedSelection.edges.length,
      groupCount: pastedSelection.groups.length,
      pageId: workspace.activePageId,
      pasteCount: nextPasteCount,
      mode: canvasClipboard.mode ?? "copy",
    });
    toast("success", pastedSelection.tiles.length === 1 ? "1 item pasted." : `${pastedSelection.tiles.length} items pasted.`);
    return true;
  }, [
    canvas,
    canvasClipboard,
    commitWorkspaceChange,
    commitWorkspaceChangeForPath,
    currentEditor.filePath,
    interactions,
    log,
    setCanvasClipboard,
    toast,
    workspace.activePageId,
  ]);

  const handleWorkspacePaste = useCallback(async (event) => {
    if (!isActivePaneRef.current) {
      return;
    }

    if (isTypingTarget(event.target) || isTypingTarget(document.activeElement)) {
      return;
    }

    // Cut is a move operation. Its next paste must use the active canvas
    // payload even when the system clipboard still contains ordinary text.
    if (canvasClipboard?.mode === "cut" && pasteCanvasSelection(event)) {
      return;
    }

    const clipboardText = event.clipboardData?.getData("text/plain")?.trim() ?? "";
    const hasClipboardImage = Array.from(event.clipboardData?.items ?? [])
      .some((item) => item.type.startsWith("image/"));

    // System clipboard content takes priority over an older internal tile
    // copy, so links, images, and plain text paste as their own tile type.
    if (clipboardText || hasClipboardImage) {
      await commands.pasteFromClipboard(event);
      return;
    }

    if (pasteCanvasSelection(event)) {
      return;
    }

    await commands.pasteFromClipboard(event);
  }, [canvasClipboard?.mode, commands, pasteCanvasSelection]);

  useEffect(() => {
    document.addEventListener("paste", handleWorkspacePaste, true);
    return () => document.removeEventListener("paste", handleWorkspacePaste, true);
  }, [handleWorkspacePaste]);

  const cutSourceTileIdSet = useMemo(() => {
    if (
      canvasClipboard?.mode !== "cut"
      || canvasClipboard.sourceFilePath !== currentEditor.filePath
      || canvasClipboard.sourcePageId !== workspace.activePageId
    ) {
      return new Set();
    }

    return new Set(Array.isArray(canvasClipboard.sourceTileIds) ? canvasClipboard.sourceTileIds : []);
  }, [canvasClipboard, currentEditor.filePath, workspace.activePageId]);

  const filteredTiles = useMemo(() => {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    const nextFilteredTiles = workspace.cards;
    const end = typeof performance !== "undefined" ? performance.now() : Date.now();
    recordDerivedMetric("board:filteredTiles", end - start, {
      queryLength: 0,
      inputCount: workspace.cards.length,
      outputCount: nextFilteredTiles.length,
    });
    return nextFilteredTiles;
  }, [workspace.cards]);
  const tileById = useMemo(() => {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    const nextTileById = Object.fromEntries(workspace.cards.map((tile) => [tile.id, tile]));
    const end = typeof performance !== "undefined" ? performance.now() : Date.now();
    recordDerivedMetric("board:tileById", end - start, {
      tileCount: workspace.cards.length,
    });
    return nextTileById;
  }, [workspace.cards]);
  const selectedTextBoxTile = useMemo(() => {
    if (interactions.selectedTileIds.length !== 1) {
      return null;
    }

    const selectedTile = tileById[interactions.selectedTileIds[0]] ?? null;
    return selectedTile?.type === CANVAS_TEXT_CARD_TYPE ? selectedTile : null;
  }, [interactions.selectedTileIds, tileById]);
  const requestTextBoxEdit = useCallback((tileId, options = {}) => {
    if (canvasToolModeRef.current === DRAWING_TOOL_MODE_TEXT) {
      setCanvasToolMode(DRAWING_TOOL_MODE_SELECT);
    }
    textBoxEditRequestIdRef.current += 1;
    setTextBoxEditorState({
      tileId,
      requestId: textBoxEditRequestIdRef.current,
      replacementText: typeof options.replacementText === "string" ? options.replacementText : null,
      selectAll: options.selectAll === true,
    });
  }, [setCanvasToolMode]);
  // Stable: passed to every tile (see useStableCallback).
  const clearTextBoxEditState = useStableCallback((tileId = null, options = {}) => {
    setTextBoxEditorState((current) => {
      if (!current) {
        return null;
      }

      if (tileId && current.tileId !== tileId) {
        return current;
      }

      return null;
    });
    if (options.restoreCanvasFocus && canvas.containerRef.current) {
      requestAnimationFrame(() => {
        canvas.containerRef.current?.focus?.({ preventScroll: true });
      });
    }
  });
  // Quick text, Figma-style: a click puts an auto-width text with its caret
  // on the click point; a drag makes a fixed-width text as wide as the drag.
  // Either way it starts in the last-used style, ready to type, and the
  // (one-shot) text tool goes back to select.
  const createQuickText = useStableCallback((placement) => {
    const style = getLastTextBoxStyle();
    const lineHeight = style.fontSize * style.lineHeight;
    const isFixedWidth = Number.isFinite(placement.width);
    const textBox = commands.createTextCard(placement, {
      text: "",
      style,
      quiet: true,
      height: Math.ceil(lineHeight + (QUICK_TEXT_PADDING_Y * 2)),
      ...(isFixedWidth
        ? {
          x: placement.x - QUICK_TEXT_PADDING_X,
          y: placement.y - QUICK_TEXT_PADDING_Y,
          width: placement.width + (QUICK_TEXT_PADDING_X * 2),
          autoWidth: false,
        }
        : {
          x: placement.x - QUICK_TEXT_PADDING_X,
          y: placement.y - (lineHeight / 2) - QUICK_TEXT_PADDING_Y,
          width: QUICK_TEXT_MIN_WIDTH,
          autoWidth: true,
        }),
    });

    if (!textBox) {
      return false;
    }

    setCanvasToolMode(DRAWING_TOOL_MODE_SELECT);
    interactions.selectTile(textBox.id, { forceSingle: true });
    requestTextBoxEdit(textBox.id, { selectAll: false });
    return true;
  });
  // A label titles a group of tiles. With tiles selected it goes just above
  // them, its text lined up with their left edge; otherwise it lands in the
  // middle of the view. Either way it starts ready to type.
  const createLabel = useStableCallback(() => {
    const style = TEXT_BOX_LABEL_STYLE;
    const height = Math.ceil((style.fontSize * style.lineHeight) + (QUICK_TEXT_PADDING_Y * 2));
    const selectionBounds = getSnapRectsBounds(
      interactions.selectedTileIds
        .map((tileId) => tileById[tileId])
        .filter(Boolean)
        .map(toSnapRect),
    );
    const center = canvas.getViewportCenter();
    const position = selectionBounds
      ? { x: selectionBounds.left - QUICK_TEXT_PADDING_X, y: selectionBounds.top - height - TILE_SNAP_GAP }
      : { x: center.x - (QUICK_TEXT_MIN_WIDTH / 2), y: center.y - (height / 2) };
    const label = commands.createTextCard(center, {
      text: "",
      style,
      quiet: true,
      height,
      width: QUICK_TEXT_MIN_WIDTH,
      autoWidth: true,
      ...position,
    });

    if (!label) {
      return null;
    }

    setCanvasToolMode(DRAWING_TOOL_MODE_SELECT);
    interactions.selectTile(label.id, { forceSingle: true });
    requestTextBoxEdit(label.id, { selectAll: false });
    return label;
  });
  // Quick text from the Add menu starts ready to type, like the text tool
  // (the bare command left an empty, invisible text that wasn't editing).
  const createQuickTextAtCenter = useStableCallback(() => createQuickText(canvas.getViewportCenter()));
  const addMenuCommands = useMemo(
    () => ({ ...commands, createLabel, createTextCard: createQuickTextAtCenter }),
    [commands, createLabel, createQuickTextAtCenter],
  );
  const beginTextBoxCreation = useCallback((worldPoint) => createQuickText(worldPoint), [createQuickText]);
  // Text tool armed: press on empty canvas, then click (auto-width) or drag
  // out a box (fixed width; the marquee shows it). A drag under 4px, or
  // narrower than 24px, counts as a click.
  const beginQuickTextGesture = useStableCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    const startClient = { x: event.clientX, y: event.clientY };
    const start = canvas.clientToWorldPoint(event.clientX, event.clientY);
    let isDragging = false;

    // The box follows the pointer through direct style writes; state only
    // mounts and unmounts it, so the canvas renders twice per gesture.
    const handleMove = (moveEvent) => {
      if (moveEvent.pointerId !== pointerId) {
        return;
      }

      if (!isDragging && Math.hypot(moveEvent.clientX - startClient.x, moveEvent.clientY - startClient.y) > 4) {
        isDragging = true;
        setQuickTextDraft(true);
      }

      if (isDragging) {
        quickTextDraftRef.current = { start, end: canvas.clientToWorldPoint(moveEvent.clientX, moveEvent.clientY) };
        writeQuickTextDraft(quickTextDraftNodeRef.current, quickTextDraftRef.current);
      }
    };
    const cleanUp = () => {
      quickTextDraftRef.current = null;
      setQuickTextDraft(null);
      window.removeEventListener("pointermove", handleMove, true);
      window.removeEventListener("pointerup", handleUp, true);
      window.removeEventListener("pointercancel", handleCancel, true);
    };
    function handleUp(upEvent) {
      if (upEvent.pointerId !== pointerId) {
        return;
      }

      cleanUp();
      const end = canvas.clientToWorldPoint(upEvent.clientX, upEvent.clientY);

      if (isDragging && Math.abs(upEvent.clientX - startClient.x) >= QUICK_TEXT_MIN_WIDTH) {
        createQuickText({
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
        });
      } else {
        createQuickText(start);
      }
    }
    function handleCancel(cancelEvent) {
      if (cancelEvent.pointerId === pointerId) {
        cleanUp();
      }
    }

    window.addEventListener("pointermove", handleMove, true);
    window.addEventListener("pointerup", handleUp, true);
    window.addEventListener("pointercancel", handleCancel, true);
  });
  // A new sticky starts selected and ready to type into, like FigJam.
  const [quickTextDraft, setQuickTextDraft] = useState(null);
  const quickTextDraftRef = useRef(null);
  const quickTextDraftNodeRef = useRef(null);
  const setQuickTextDraftNode = useCallback((node) => {
    quickTextDraftNodeRef.current = node;
    writeQuickTextDraft(node, quickTextDraftRef.current);
  }, []);
  const beginStickyCreation = useStableCallback((worldPoint, options = {}, create = commands.createSticky) => {
    const sticky = create(worldPoint, options);

    if (!sticky) {
      return false;
    }

    interactions.selectTile(sticky.id, { forceSingle: true });
    requestTextBoxEdit(sticky.id, { selectAll: false });
    return true;
  });
  // A sticky's "+" buttons: the same size and colour, next to it.
  const createAdjacentSticky = useStableCallback((card, direction) => {
    const position = getAdjacentStickyPosition(card, direction);
    const { color, fontSize } = normalizeStickyStyle(card.sticky);

    beginStickyCreation(
      { x: position.x + (card.width / 2), y: position.y + (card.height / 2) },
      { width: card.width, height: card.height, sticky: { color, fontSize } },
    );
  });
  // The soft "note" sticky from the right-click menu: same flow, ready to type.
  const beginNoteStickyCreation = useStableCallback((worldPoint) => (
    beginStickyCreation(worldPoint, {}, commands.createNoteSticky)
  ));
  const beginChecklistCreation = useCallback((worldPoint) => {
    const checklist = commands.createChecklist(worldPoint);

    if (!checklist) {
      return false;
    }

    interactions.selectTile(checklist.id, { forceSingle: true });
    return true;
  }, [commands, interactions]);
  const beginPaperNoteCreation = useCallback((worldPoint) => {
    const paperNote = commands.createPaperNote(worldPoint);

    if (!paperNote) {
      return false;
    }

    interactions.selectTile(paperNote.id, { forceSingle: true });
    return true;
  }, [commands, interactions]);
  useEffect(() => {
    if (textBoxEditorState?.tileId && !tileById[textBoxEditorState.tileId]) {
      setTextBoxEditorState(null);
    }
  }, [textBoxEditorState, tileById]);
  const isCanvasMoving = cameraIsMoving || interactions.draggingTileIds.length > 0;
  const liveViewport = canvas.getViewportSnapshot();
  // What the last render culled to, read by the motion tick below.
  const culledTilesRef = useRef(null);

  useEffect(() => {
    if (isGridMode) {
      return undefined;
    }

    let rafId = 0;
    let lastSampleTime = 0;

    // Whether culling at the current viewport would show a different set
    // of tiles than the last render did. Only then is the board re-rendered:
    // a pan that keeps the same tiles in view costs no React work at all.
    const hasCulledSetChanged = () => {
      const culled = culledTilesRef.current;
      const rect = culled?.getVisibleWorldRect(getCullingOverscan(culled.getViewport().zoom));

      if (!culled || !rect) {
        return true;
      }

      let visibleCount = 0;

      for (const entry of culled.entries) {
        if (culled.draggingTileIdSet.has(entry.tile.id) || rectsIntersect(rect, entry.rect)) {
          if (!culled.visibleTileIdSet.has(entry.tile.id)) {
            return true;
          }

          visibleCount += 1;
        }
      }

      return visibleCount !== culled.visibleTileIdSet.size;
    };

    if (cameraIsMoving) {
      const tick = (now) => {
        if (now - lastSampleTime >= 120) {
          lastSampleTime = now;

          if (hasCulledSetChanged()) {
            setCullingTick((currentTick) => currentTick + 1);
          }
        }

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);
    } else if (hasCulledSetChanged()) {
      // The view stopped between two samples: catch the last stretch.
      setCullingTick((currentTick) => currentTick + 1);
    }

    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [cameraIsMoving, isGridMode]);

  useEffect(() => {
    setPerfMotionActive(isCanvasMoving);
  }, [isCanvasMoving]);

  useEffect(() => {
    setCanvasInteractionState?.(isCanvasMoving);
    return () => {
      setCanvasInteractionState?.(false);
    };
  }, [isCanvasMoving, setCanvasInteractionState]);

  const visibleWorldRect = useMemo(() => {
    // Home's board keeps every folder mounted: it only ever holds one per
    // canvas file, and culling them in and out as it scrolled made them
    // blink out and reload their contents.
    if (isGridMode || pane.homeBoard) {
      return null;
    }

    const overscan = getCullingOverscan(liveViewport.zoom);
    const cullingSampleOffset = cullingTick < 0 ? 1 : 0;

    return canvas.getVisibleWorldRect(overscan + cullingSampleOffset);
  }, [canvas, cullingTick, isGridMode, liveViewport.zoom, pane.homeBoard]);

  const layout = useTileLayoutSystem({
    tiles: filteredTiles,
    rackDropPreview: interactions.rackDropPreview,
    mergeDropPreview: interactions.mergeDropPreview,
    selectedTileIds: interactions.selectedTileIds,
    hoveredTileId: interactions.hoveredTileId,
    focusedTileId: interactions.focusedTileId,
    draggingTileIds: interactions.draggingTileIds,
    visibleWorldRect,
  });
  const visibleTileIdSet = useMemo(() => new Set(layout.rootTiles.map((tile) => tile.id)), [layout.rootTiles]);
  // Written after commit, not during render: a culling transition render
  // can be thrown away, and the tick must compare against what is on screen.
  useLayoutEffect(() => {
    culledTilesRef.current = {
      entries: layout.canvasEntries,
      visibleTileIdSet,
      draggingTileIdSet: layout.draggingTileIdSet,
      getVisibleWorldRect: canvas.getVisibleWorldRect,
      getViewport: canvas.getViewportSnapshot,
    };
  });
  // Tethers: tiles linked pair by pair float together on springs, then
  // settle; untethered tiles can be flicked (see useTetherSystem).
  const tetherSvgRef = useRef(null);
  const [isAltTetherHeld, setIsAltTetherHeld] = useState(false);
  const isTetherToolActive = canvasToolMode === DRAWING_TOOL_MODE_TETHER || isAltTetherHeld;
  // Stacked tiles sit still in their pile: they (and their links) are left
  // out of the tether simulation until ungrouped. The links aren't removed.
  const stackedTileIdSet = useMemo(
    () => new Set(workspace.cards.filter((card) => card.stack?.id).map((card) => card.id)),
    [workspace.cards],
  );
  // 3D stacks (StackBundle): which pile is selected, which piles were just
  // made (they fly in), and which are flying apart before they unstack.
  const [selectedStackId, setSelectedStackId] = useState(null);
  const [freshStackIds, setFreshStackIds] = useState(() => new Set());
  const [releasingStackIds, setReleasingStackIds] = useState(() => new Set());
  const releaseTimersRef = useRef([]);

  useEffect(() => () => releaseTimersRef.current.forEach((timer) => window.clearTimeout(timer)), []);

  const stackPiles = useMemo(
    () => (stackedTileIdSet.size === 0 ? new Map() : groupStacks(workspace.cards)),
    [stackedTileIdSet, workspace.cards],
  );

  const markStackFresh = useCallback((stackId) => {
    if (!stackId) return;
    setFreshStackIds((current) => new Set(current).add(stackId));
    setSelectedStackId(stackId);
  }, []);

  const clearStackFresh = useCallback((stackId) => {
    setFreshStackIds((current) => {
      if (!current.has(stackId)) return current;
      const next = new Set(current);
      next.delete(stackId);
      return next;
    });
  }, []);

  // The layers fly back to where each tile goes, then the tiles come back as
  // normal tiles in that same spot.
  const releaseStack = useCallback((stackId) => {
    const count = workspace.cards.filter((card) => card.stack?.id === stackId).length;

    if (count === 0) {
      return;
    }

    setReleasingStackIds((current) => new Set(current).add(stackId));
    setSelectedStackId((current) => (current === stackId ? null : current));
    const timer = window.setTimeout(() => {
      commands.unstackTiles(stackId);
      setReleasingStackIds((current) => {
        const next = new Set(current);
        next.delete(stackId);
        return next;
      });
    }, stackReleaseDuration(count));
    releaseTimersRef.current.push(timer);
  }, [commands, workspace.cards]);

  const moveStack = useCallback((stackId, dx, dy) => commands.moveStack(stackId, dx, dy), [commands]);
  const getStackZoom = useCallback(() => canvas.getViewportSnapshot?.()?.zoom ?? 1, [canvas]);
  const getBoardSize = useCallback(() => {
    const node = canvas.containerRef.current;
    return node ? { width: node.clientWidth, height: node.clientHeight } : { width: 0, height: 0 };
  }, [canvas.containerRef]);

  useEffect(() => {
    if (selectedStackId && !stackPiles.has(selectedStackId)) {
      setSelectedStackId(null);
    }
  }, [selectedStackId, stackPiles]);

  useEffect(() => {
    if (interactions.selectedTileIds.length > 0) {
      setSelectedStackId(null);
    }
  }, [interactions.selectedTileIds]);

  const tetherEntries = useMemo(
    () => (stackedTileIdSet.size === 0
      ? layout.canvasEntries
      : layout.canvasEntries.filter((entry) => !stackedTileIdSet.has(entry.tile.id))),
    [layout.canvasEntries, stackedTileIdSet],
  );
  const activeTethers = useMemo(
    () => (stackedTileIdSet.size === 0 || !Array.isArray(workspace.tethers)
      ? workspace.tethers
      : workspace.tethers.filter((link) => !stackedTileIdSet.has(link.a) && !stackedTileIdSet.has(link.b))),
    [stackedTileIdSet, workspace.tethers],
  );
  const tether = useTetherSystem({
    entries: tetherEntries,
    tethers: activeTethers,
    resetKey: `${folderPath}:${workspace.activePageId}`,
    draggingTileIds: interactions.draggingTileIds,
    dragMotion: interactions.dragMotion,
    contentRef: canvas.contentRef,
    svgRef: tetherSvgRef,
    clientToWorldPoint: canvas.clientToWorldPoint,
    getZoom: () => canvas.getViewportSnapshot?.()?.zoom ?? 1,
    onCreateTether: commands.createTether,
    onCutTether: commands.cutTether,
    onCommitPositions: commands.setTilePositions,
  });
  const cancelTetherGesture = tether.cancelGesture;
  // Subtle weight while tiles are dragged and when they land (visual only).
  useTileFeel({
    entries: layout.canvasEntries,
    draggingTileIds: interactions.draggingTileIds,
    dragMotion: interactions.dragMotion,
    grabPoint: interactions.dragGrabPoint,
    resetKey: `${folderPath}:${workspace.activePageId}`,
    contentRef: canvas.contentRef,
    getZoom: () => canvas.getViewportSnapshot?.()?.zoom ?? 1,
  });
  // Hovering a tethered tile turns its own lines violet (nothing dims).
  const tetherFocusTileId = useMemo(() => {
    const hoveredId = interactions.hoveredTileId;
    return hoveredId && (workspace.tethers ?? []).some((link) => link.a === hoveredId || link.b === hoveredId)
      ? hoveredId
      : null;
  }, [interactions.hoveredTileId, workspace.tethers]);

  // Holding Alt / Option is a momentary tether tool.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Alt" && !isTypingTarget(event.target)) {
        event.preventDefault();
        setIsAltTetherHeld(true);
      }
    };
    const handleKeyUp = (event) => {
      if (event.key === "Alt") {
        event.preventDefault();
        setIsAltTetherHeld(false);
      }
    };
    const handleBlur = () => setIsAltTetherHeld(false);

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);
  const viewportZoomForRender = useMemo(() => {
    if (isCanvasMoving) {
      if (!lodFreezeActiveRef.current) {
        lodFreezeActiveRef.current = true;
        lodFrozenZoomRef.current = liveViewport.zoom;
      }

      return lodFrozenZoomRef.current;
    }

    lodFreezeActiveRef.current = false;
    lodFrozenZoomRef.current = liveViewport.zoom;
    return liveViewport.zoom;
  }, [isCanvasMoving, liveViewport.zoom]);
  const workspaceLodLevel = useMemo(() => {
    if (isGridMode) {
      return WORKSPACE_LOD_LEVEL.NORMAL;
    }

    const visibleCount = layout.visibleTileCount ?? layout.rootTiles.length;
    return resolveWorkspaceLodLevel({
      viewportZoom: viewportZoomForRender,
      visibleTileCount: visibleCount,
      previousLevel: workspaceLodLevelRef.current,
    });
  }, [
    isGridMode,
    layout.rootTiles.length,
    layout.visibleTileCount,
    viewportZoomForRender,
  ]);

  useEffect(() => {
    workspaceLodLevelRef.current = workspaceLodLevel;
  }, [workspaceLodLevel]);

  const stableTileMetaById = useMemo(() => {
    const previousCache = tileMetaCacheRef.current;
    const nextCache = new Map();
    const nextTileMetaById = {};

    layout.rootTiles.forEach((tile) => {
      const nextMeta = layout.tileMetaById[tile.id];
      const previousMeta = previousCache.get(tile.id);
      const nextMetaWithClipboardState = nextMeta
        ? {
          ...nextMeta,
          isClipboardCutSource: cutSourceTileIdSet.has(tile.id),
          styleVars: {
            ...(nextMeta.styleVars ?? {}),
            "--tile-clipboard-opacity": cutSourceTileIdSet.has(tile.id) ? "0.5" : "1",
          },
        }
        : nextMeta;
      const stableMeta = previousMeta && areTileMetaEquivalent(previousMeta, nextMetaWithClipboardState)
        ? previousMeta
        : nextMetaWithClipboardState;

      nextCache.set(tile.id, stableMeta);
      nextTileMetaById[tile.id] = stableMeta;
    });

    tileMetaCacheRef.current = nextCache;
    return nextTileMetaById;
  }, [cutSourceTileIdSet, layout.rootTiles, layout.tileMetaById]);
  const tileRenderHintsById = useMemo(() => {
    const previousCache = tileRenderHintCacheRef.current;
    const nextCache = new Map();
    const nextHints = {};

    layout.rootTiles.forEach((tile) => {
      const previousHint = previousCache.get(tile.id) ?? null;
      const nextHint = buildTileRenderHint({
        lodLevel: workspaceLodLevel,
        forceFullFidelity: false,
        // Keep existing previews mounted while panning. Swapping render
        // modes mid-drag caused image flicker and full-canvas repaint
        // glitches on image-heavy workspaces.
        preferSpeed: false,
        viewportZoom: viewportZoomForRender,
      });
      const stableHint = previousHint && areRenderHintsEqual(previousHint, nextHint)
        ? previousHint
        : nextHint;

      nextCache.set(tile.id, stableHint);
      nextHints[tile.id] = stableHint;
    });

    tileRenderHintCacheRef.current = nextCache;
    return nextHints;
  }, [layout.rootTiles, viewportZoomForRender, workspaceLodLevel]);
  const previewTierCounts = useMemo(() => {
    return layout.rootTiles.reduce((counts, tile) => {
      const tier = tileRenderHintsById[tile.id]?.previewTier ?? "original";

      if (!Object.prototype.hasOwnProperty.call(counts, tier)) {
        counts[tier] = 0;
      }

      counts[tier] += 1;
      return counts;
    }, {
      thumbnail: 0,
      medium: 0,
      high: 0,
      original: 0,
    });
  }, [layout.rootTiles, tileRenderHintsById]);
  const lodLevelCounts = useMemo(() => (
    layout.rootTiles.reduce((counts, tile) => {
      const level = tileRenderHintsById[tile.id]?.lodLevel ?? WORKSPACE_LOD_LEVEL.NORMAL;

      if (level === WORKSPACE_LOD_LEVEL.FAR) {
        counts.lod1 += 1;
      } else {
        counts.lod0 += 1;
      }

      return counts;
    }, {
      lod0: 0,
      lod1: 0,
    })
  ), [layout.rootTiles, tileRenderHintsById]);
  const activeRenderTiles = layout.rootTiles;
  // Real screenshots of tiles for Home, taken while they sit still in view.
  useTileShotCapture({
    enabled: !pane.isSecondary && !isGridMode && !isCanvasLoading,
    folderPath,
    canvasFilePath: currentEditor.filePath,
    cards: activeRenderTiles,
    subscribeViewportTransform: canvas.subscribeViewportTransform,
  });
  // Progressive first mount (see TILE_MOUNT_BATCH). Only while the canvas is
  // first loading: once every tile in view has mounted, tiles created,
  // pasted or scrolled into view later mount straight away.
  const [isTileLoadPhase, setIsTileLoadPhase] = useState(true);
  const [mountedTileIds, setMountedTileIds] = useState(() => new Set());
  // Not on Home's board: its folders render straight away, no stand-ins.
  const isProgressiveTileMount = isTileLoadPhase && !pane.homeBoard && activeRenderTiles.length > TILE_MOUNT_BATCH;
  useEffect(() => {
    if (!isTileLoadPhase) {
      return undefined;
    }

    if (activeRenderTiles.length <= TILE_MOUNT_BATCH) {
      // Small canvas: everything mounted in the first render. Nothing in
      // view yet but tiles elsewhere: keep waiting for them to come in view.
      if (activeRenderTiles.length > 0 || workspace.cards.length === 0) {
        setIsTileLoadPhase(false);
      }
      return undefined;
    }

    const pending = activeRenderTiles.filter((tile) => !mountedTileIds.has(tile.id));
    if (pending.length === 0) {
      setIsTileLoadPhase(false);
      return undefined;
    }

    const frame = window.requestAnimationFrame(() => {
      const center = canvas.getViewportCenter();
      const distance = (tile) => (
        Math.hypot(tile.x + (tile.width ?? 0) / 2 - center.x, tile.y + (tile.height ?? 0) / 2 - center.y)
      );
      const next = [...pending].sort((a, b) => distance(a) - distance(b)).slice(0, TILE_MOUNT_BATCH);
      setMountedTileIds((current) => {
        const merged = new Set(current);
        next.forEach((tile) => merged.add(tile.id));
        return merged;
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeRenderTiles, canvas, isTileLoadPhase, mountedTileIds, workspace.cards.length]);
  // When each tile first appeared here, as a placeholder and as itself, so
  // a tile grows in with a pop when it's created or first comes into view,
  // and fades up when it replaces its loading placeholder -- but doesn't
  // replay when it re-mounts later (culled out and back, re-rendered).
  // Recorded after commit, never during render (StrictMode renders twice).
  // Switching page (or back from grid view) starts afresh, so the page's
  // tiles all pop in, staggered.
  const tileAppearKey = `${canvasEntrySequence}:${workspace.activePageId ?? ""}`;
  const tileAppearRef = useRef({ key: tileAppearKey, records: new Map() });
  const appearRecords = tileAppearRef.current.key === tileAppearKey ? tileAppearRef.current.records : null;
  const appearNow = performance.now();
  const getTileAppearClass = (tileId, showingPlaceholder) => {
    // A placeholder pops by itself (its fill); the wrapper stays still.
    if (showingPlaceholder) {
      return "";
    }
    const record = appearRecords?.get(tileId);
    const cameFromPlaceholder = record?.placeholderAt != null;
    if (record?.realAt != null && appearNow - record.realAt >= TILE_APPEAR_MS) {
      return "";
    }
    return cameFromPlaceholder ? " canvas__entry-item--reveal" : " canvas__entry-item--pop";
  };
  useLayoutEffect(() => {
    const now = performance.now();
    if (tileAppearRef.current.key !== tileAppearKey) {
      tileAppearRef.current = { key: tileAppearKey, records: new Map() };
    }
    const { records } = tileAppearRef.current;
    activeRenderTiles.forEach((tile) => {
      const record = records.get(tile.id) ?? {};
      if (isProgressiveTileMount && !mountedTileIds.has(tile.id)) {
        record.placeholderAt ??= now;
      } else {
        record.realAt ??= now;
      }
      records.set(tile.id, record);
    });
  });
  const promotedDomTileCount = activeRenderTiles.length;
  const activeEmbedTileCount = useMemo(() => (
    activeRenderTiles.filter((tile) => tile?.airpaste?.embed?.mode === "live" && typeof tile?.url === "string" && tile.url.trim().length > 0).length
  ), [activeRenderTiles]);
  const animatingStickerTileIdSet = useMemo(() => new Set(animatingStickerTileIds), [animatingStickerTileIds]);
  const presentWorkspaceCardsById = useMemo(() => new Map(
    workspace.cards.map((card) => [card.id, card]),
  ), [workspace.cards]);
  const decoratedTileMetaById = useMemo(() => {
    if (animatingStickerTileIdSet.size === 0) {
      return stableTileMetaById;
    }

    return Object.fromEntries(
      Object.entries(stableTileMetaById).map(([tileId, tileMeta]) => [
        tileId,
        animatingStickerTileIdSet.has(tileId)
          ? {
            ...tileMeta,
            isStickerPlacementAnimating: true,
          }
          : tileMeta,
      ]),
    );
  }, [animatingStickerTileIdSet, stableTileMetaById]);

  useEffect(() => {
    stickerPlacementStates.forEach((entry) => {
      const normalizedCard = presentWorkspaceCardsById.get(entry.tileId) ?? null;

      if (normalizedCard && entry.stages?.normalized !== true) {
        markStickerPlacementStage(entry.tileId, "normalized", {
          x: normalizedCard.x,
          y: normalizedCard.y,
          width: normalizedCard.width,
          height: normalizedCard.height,
        });
      }

      if (visibleTileIdSet.has(entry.tileId) && entry.stages?.["in-layout"] !== true) {
        markStickerPlacementStage(entry.tileId, "in-layout");
      }

      if (visibleTileIdSet.has(entry.tileId) && entry.stages?.["render-layer"] !== true) {
        const reachedRenderLayer = markStickerPlacementStage(entry.tileId, "render-layer", {
        });

        if (reachedRenderLayer && entry.stages?.animated !== true) {
          setAnimatingStickerTileIds((currentIds) => (
            currentIds.includes(entry.tileId) ? currentIds : [...currentIds, entry.tileId]
          ));
          markStickerPlacementStage(entry.tileId, "animated");

          const existingTimeoutId = stickerAnimationTimeoutsRef.current.get(entry.tileId);
          if (existingTimeoutId) {
            window.clearTimeout(existingTimeoutId);
          }

          const timeoutId = window.setTimeout(() => {
            setAnimatingStickerTileIds((currentIds) => currentIds.filter((tileId) => tileId !== entry.tileId));
            stickerAnimationTimeoutsRef.current.delete(entry.tileId);
          }, 520);

          stickerAnimationTimeoutsRef.current.set(entry.tileId, timeoutId);
        }
      }
    });
  }, [
    visibleTileIdSet,
    markStickerPlacementStage,
    presentWorkspaceCardsById,
    stickerPlacementStates,
  ]);

  useEffect(() => {
    if (
      interactions.draggingTileIds.length === 0
      || canvasClipboard?.mode !== "cut"
      || canvasClipboard.sourceFilePath !== currentEditor.filePath
      || canvasClipboard.sourcePageId !== workspace.activePageId
    ) {
      return;
    }

    if (interactions.draggingTileIds.some((tileId) => cutSourceTileIdSet.has(tileId))) {
      setCanvasClipboard(null);
    }
  }, [
    canvasClipboard,
    currentEditor.filePath,
    cutSourceTileIdSet,
    interactions.draggingTileIds,
    setCanvasClipboard,
    workspace.activePageId,
  ]);

  const zoomToFitAll = useCallback(() => {
    canvas.zoomToBounds(layout.allTilesBounds);
  }, [canvas, layout.allTilesBounds]);

  const zoomToFitSelection = useCallback(() => {
    canvas.zoomToBounds(layout.selectedTilesBounds);
  }, [canvas, layout.selectedTilesBounds]);

  // Keyboard nudging needs the same "no eased transform transition"
  // treatment pointer-dragging gets (via .card--dragging) -- otherwise the
  // card's normal 260ms settle animation eases a 1px/10px nudge into an
  // imperceptible crawl. Held for a beat after the last nudge so holding an
  // arrow key down (which repeats every nudge) doesn't flicker the class.
  const [isNudging, setIsNudging] = useState(false);
  const nudgeSettleTimeoutRef = useRef(0);

  const markNudgeActive = useCallback(() => {
    setIsNudging(true);

    if (nudgeSettleTimeoutRef.current) {
      window.clearTimeout(nudgeSettleTimeoutRef.current);
    }

    nudgeSettleTimeoutRef.current = window.setTimeout(() => {
      nudgeSettleTimeoutRef.current = 0;
      setIsNudging(false);
    }, 400);
  }, []);

  useEffect(() => () => {
    if (nudgeSettleTimeoutRef.current) {
      window.clearTimeout(nudgeSettleTimeoutRef.current);
    }
  }, []);

  const updateWorkspaceMode = useCallback((mode) => {
    if (mode !== "grid" && workspaceView.mode === "grid") {
      setCanvasEntrySequence((sequence) => sequence + 1);
    }

    setWorkspaceView((currentView) => {
      if (mode === "grid") {
        return { ...(currentView ?? {}), mode: "grid" };
      }

      return {
        ...(currentView ?? {}),
        mode: "flat",
      };
    });
  }, [setWorkspaceView, workspaceView.mode]);

  useEffect(() => {
    function handleKeyDown(event) {
      // Split screen: only the pane last pressed in takes shortcuts.
      if (!isActivePaneRef.current) {
        return;
      }

      const activeElement = document.activeElement;
      const typingTarget = isTypingTarget(event.target) || isTypingTarget(activeElement);
      const activeElementIsEditable = typingTarget;
      const activeElementIsCanvas = activeElement === canvas.containerRef.current;
      const canvasToolShortcutContext = activeElementIsCanvas
        || activeElement === document.body
        || activeElement === document.documentElement;
      const activeKey = event.key.toLowerCase();

      if (activeElementIsEditable) {
        return;
      }

      if (event.key === "Escape" && cancelTetherGesture()) {
        event.preventDefault();
        return;
      }

      if (event.key === "Escape" && canvasToolMode === DRAWING_TOOL_MODE_TETHER) {
        event.preventDefault();
        setCanvasToolMode(DRAWING_TOOL_MODE_SELECT);
        return;
      }

      if (event.key === "Escape" && canvasToolMode === DRAWING_TOOL_MODE_TEXT) {
        event.preventDefault();
        setCanvasToolMode(DRAWING_TOOL_MODE_SELECT);
        return;
      }

      if (event.key === "Escape") {
        if (selectedStackId) {
          event.preventDefault();
          setSelectedStackId(null);
          return;
        }

        if (clearDraftLine()) {
          event.preventDefault();
          return;
        }

        if (interactions.contextMenu) {
          event.preventDefault();
          interactions.closeContextMenu();
          return;
        }

        if (interactions.selectedTileIds.length > 0 || interactions.selectedGroupIds.length > 0) {
          event.preventDefault();
          interactions.replaceSelection([]);
          return;
        }
      }

      if (canvasToolShortcutContext && !isGridMode && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
        if (activeKey === "p" && !event.shiftKey) {
          event.preventDefault();
          interactions.replaceSelection([]);
          setCanvasToolMode(DRAWING_TOOL_MODE_INK);
          return;
        }

        if (activeKey === "h" && event.shiftKey) {
          event.preventDefault();
          interactions.replaceSelection([]);
          setCanvasToolMode(DRAWING_TOOL_MODE_HIGHLIGHTER);
          return;
        }

        // Shift+G: unstack the selected pile.
        if (activeKey === "g" && event.shiftKey && selectedStackId) {
          event.preventDefault();
          releaseStack(selectedStackId);
          return;
        }

        if (activeKey === "l" && event.shiftKey) {
          event.preventDefault();
          interactions.replaceSelection([]);
          setCanvasToolMode(DRAWING_TOOL_MODE_LINE);
          return;
        }
      }

      if (canvasToolShortcutContext && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
        if (activeKey === "v") {
          event.preventDefault();
          setCanvasToolMode(DRAWING_TOOL_MODE_SELECT);
          return;
        }

        if (activeKey === "h") {
          event.preventDefault();
          setCanvasToolMode(DRAWING_TOOL_MODE_HAND);
          return;
        }

        if (activeKey === "t") {
          event.preventDefault();
          interactions.replaceSelection([]);
          setCanvasToolMode(DRAWING_TOOL_MODE_TEXT);
          return;
        }

        if (activeKey === "l") {
          event.preventDefault();
          setCanvasToolMode(canvasToolMode === DRAWING_TOOL_MODE_TETHER ? DRAWING_TOOL_MODE_SELECT : DRAWING_TOOL_MODE_TETHER);
          return;
        }

        // G: pile the selected tiles into a stack (systems/stack/tileStack.js).
        if (activeKey === "g" && interactions.selectedTileIds.length > 1) {
          event.preventDefault();
          const stackId = commands.stackTiles(interactions.selectedTileIds);
          if (stackId) {
            interactions.replaceSelection([]);
            markStackFresh(stackId);
          }
          interactions.closeContextMenu();
          return;
        }

        if (activeKey === "c") {
          event.preventDefault();
          const checklist = commands.createChecklist();

          if (checklist) {
            interactions.selectTile(checklist.id, { forceSingle: true });
          }
          return;
        }
      }

      if (
        selectedTextBoxTile?.format === CANVAS_TEXT_FORMAT_PLAIN
        && selectedTextBoxTile.variant !== CANVAS_TEXT_VARIANT_STICKY
        && (event.ctrlKey || event.metaKey)
        && !event.altKey
        && (activeKey === "b" || activeKey === "i")
      ) {
        event.preventDefault();
        const currentStyle = normalizeTextBoxStyle(selectedTextBoxTile.style);
        const nextStyle = normalizeTextBoxStyle(activeKey === "b"
          ? { ...currentStyle, fontWeight: currentStyle.fontWeight >= 600 ? 400 : 700 }
          : { ...currentStyle, italic: !currentStyle.italic });
        rememberTextBoxStyle(nextStyle);
        updateExistingCard(selectedTextBoxTile.id, { style: nextStyle });
        return;
      }

      if (
        selectedTextBoxTile
        && canvasToolShortcutContext
        && activeElementIsCanvas
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !event.isComposing
        && !isCanvasMoving
        && !isLineToolActive
        && !interactions.contextMenu
        && !interactions.marqueeBox
      ) {
        if (event.key === "Enter") {
          event.preventDefault();
          requestTextBoxEdit(selectedTextBoxTile.id, { selectAll: false });
          return;
        }

        if (isPrintableTextKey(event) && !["v", "h", "t", "c"].includes(activeKey)) {
          event.preventDefault();
          requestTextBoxEdit(selectedTextBoxTile.id, {
            replacementText: event.key,
            selectAll: false,
          });
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "c") {
        if (interactions.selectedTileIds.length > 0) {
          event.preventDefault();
          copySelectedCanvasSelection();
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "x") {
        if (interactions.selectedTileIds.length > 0) {
          event.preventDefault();
          cutSelectedCanvasSelection();
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && activeKey === "d" && drawingTool.strokeSelection) {
        event.preventDefault();
        drawingTool.duplicateSelectedStrokes();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        interactions.replaceSelection(layout.rootTiles.filter((tile) => !tile.stack?.id).map((tile) => tile.id));
        return;
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "g") {
        if (interactions.selectedTileIds.length > 0) {
          event.preventDefault();
          commands.createFolderFromSelection(interactions.selectedTileIds, canvas.getViewportCenter());
          interactions.closeContextMenu();
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        if (event.shiftKey) {
          if (!canRedo) {
            return;
          }

          event.preventDefault();
          redoWorkspaceChange();
          interactions.closeContextMenu();
          return;
        }

        if (!canUndo) {
          return;
        }

        event.preventDefault();
        undoWorkspaceChange();
        interactions.closeContextMenu();
        return;
      }

      if ((event.key === "Delete" || event.key === "Backspace") && !activeElementIsEditable) {
        if (deleteSelectedDrawingObject()) {
          event.preventDefault();
          interactions.closeContextMenu();
          return;
        }

        if (interactions.selectedTileIds.length > 0) {
          event.preventDefault();
          commands.deleteTiles(interactions.selectedTileIds);
          interactions.closeContextMenu();
          return;
        }

        if (interactions.selectedGroupIds.length > 0) {
          event.preventDefault();
          commands.deleteGroups(interactions.selectedGroupIds);
          interactions.closeContextMenu();
          return;
        }
      }

      const arrowNudgeDirection = ARROW_NUDGE_DIRECTIONS[event.key];

      if (
        arrowNudgeDirection
        && !event.ctrlKey
        && !event.metaKey
        && !event.altKey
        && !isCanvasMoving
        && !interactions.contextMenu
      ) {
        const nudgeStep = event.shiftKey ? ARROW_NUDGE_STEP_LARGE : ARROW_NUDGE_STEP_SMALL;

        if (drawingTool.nudgeSelectedStrokes(arrowNudgeDirection.x * nudgeStep, arrowNudgeDirection.y * nudgeStep)) {
          event.preventDefault();
          return;
        }

        const nudged = interactions.nudgeSelection({
          x: arrowNudgeDirection.x * nudgeStep,
          y: arrowNudgeDirection.y * nudgeStep,
        });

        if (nudged) {
          markNudgeActive();
          event.preventDefault();
          return;
        }
      }

      if ((event.ctrlKey || event.metaKey) && (event.key === "=" || event.key === "+")) {
        event.preventDefault();
        canvas.zoomIn();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key === "-") {
        event.preventDefault();
        canvas.zoomOut();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && event.key === "0") {
        event.preventDefault();
        canvas.setZoom(1);
        return;
      }

      if (event.shiftKey && event.key === "1") {
        event.preventDefault();
        zoomToFitAll();
        return;
      }

      if (event.shiftKey && event.key === "2") {
        if (layout.selectedTilesBounds) {
          event.preventDefault();
          zoomToFitSelection();
        }
        return;
      }

      if (event.shiftKey && event.key === "0") {
        event.preventDefault();
        canvas.setZoom(1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    canvas,
    cancelTetherGesture,
    canvasToolMode,
    updateExistingCard,
    canRedo,
    canUndo,
    commands,
    interactions,
    clearDraftLine,
    copySelectedCanvasSelection,
    cutSelectedCanvasSelection,
    deleteSelectedDrawingObject,
    drawingTool,
    markStackFresh,
    releaseStack,
    selectedStackId,
    isGridMode,
    isLineToolActive,
    isTextToolActive,
    layout,
    markNudgeActive,
    setCanvasToolMode,
    isCanvasMoving,
    pasteCanvasSelection,
    requestTextBoxEdit,
    redoWorkspaceChange,
    selectedTextBoxTile,
    undoWorkspaceChange,
    zoomToFitAll,
    zoomToFitSelection,
  ]);

  const totalTileCount = workspace.cards.length;
  const visibleTileCount = layout.visibleTileCount ?? layout.rootTiles.length;
  const renderedTileCount = layout.rootTiles.length;
  const performanceMode = useMemo(() => ({
    simplifyDuringMotion: isCanvasMoving,
    workspaceLodLevel,
  }), [isCanvasMoving, workspaceLodLevel]);
  // What tiles receive: no motion flag, so starting or stopping a pan or drag
  // doesn't re-render every tile. Tiles that care read CanvasMotionContext.
  const tilePerformanceMode = useMemo(() => ({
    workspaceLodLevel,
  }), [workspaceLodLevel]);
  const boardSnapshot = useMemo(() => ({
    workspaceLodLevel,
    viewMode: workspaceView.mode,
    viewport: `${Math.round(liveViewport.x)}:${Math.round(liveViewport.y)}:${liveViewport.zoom.toFixed(2)}`,
    cardCount: workspace.cards.length,
    filteredTileCount: filteredTiles.length,
    visibleTileCount,
    renderedTileCount,
    domIslandCount: promotedDomTileCount,
    selectedCount: interactions.selectedTileIds.length,
    hoveredTileId: interactions.hoveredTileId,
    focusedTileId: interactions.focusedTileId,
    draggingCount: interactions.draggingTileIds.length,
    promotedDomTileCount,
    activeEmbedTileCount,
    rackPreview: interactions.rackDropPreview?.rackId ?? null,
    marqueeActive: Boolean(interactions.marqueeBox),
    isPanning: canvas.isPanning,
    isDropTarget: dropImport.isDropTarget,
    snapEnabled: snapSettings.enabled,
  }), [
    canvas.isPanning,
    dropImport.isDropTarget,
    filteredTiles.length,
    activeEmbedTileCount,
    interactions.draggingTileIds.length,
    interactions.focusedTileId,
    interactions.hoveredTileId,
    interactions.marqueeBox,
    interactions.rackDropPreview?.rackId,
    interactions.selectedTileIds.length,
    liveViewport.x,
    liveViewport.y,
    liveViewport.zoom,
    promotedDomTileCount,
    renderedTileCount,
    snapSettings.enabled,
    visibleTileCount,
    workspaceView.mode,
    workspaceLodLevel,
    workspace.cards.length,
  ]);

  useEffect(() => {
    const previousSnapshot = previousBoardSnapshotRef.current;
    const changedKeys = previousSnapshot
      ? Object.keys(boardSnapshot).filter((key) => previousSnapshot[key] !== boardSnapshot[key])
      : ["initial-render"];

    recordBoardRender(changedKeys, { isMoving: isCanvasMoving });
    previousBoardSnapshotRef.current = boardSnapshot;
  }, [boardSnapshot, isCanvasMoving]);

  useEffect(() => {
    setPerfSummary({
      visibleTileCount,
      renderedTileCount,
      totalTileCount,
      activeDragLayers: interactions.draggingTileIds.length,
      previewTierCounts,
      lodLevelCounts,
      perfMode: performanceMode,
      workspaceLodLevel,
      promotedDomTileCount,
      domIslandCount: promotedDomTileCount,
      activeEmbedTileCount,
    });
  }, [
    activeEmbedTileCount,
    interactions.draggingTileIds.length,
    lodLevelCounts,
    performanceMode,
    promotedDomTileCount,
    previewTierCounts,
    renderedTileCount,
    totalTileCount,
    visibleTileCount,
    workspaceLodLevel,
  ]);

  // Flips one snap setting -- `enabled` (grid) or `magnetEnabled` -- and
  // saves it with the home UI state.
  const toggleSnapSetting = useCallback((key, name) => {
    setSnapSettings((currentSettings) => {
      const nextSettings = {
        ...currentSettings,
        [key]: !currentSettings[key],
      };

      void saveHomeUiState(buildCanvasSnapUiStatePatch(nextSettings)).catch((error) => {
        const message = error?.message || "Unable to save the canvas snap setting.";
        log("error", "Canvas snap setting save failed", message);
        toast("error", message);
      });

      log("info", `${name} ${nextSettings[key] ? "enabled" : "disabled"}`, nextSettings);
      toast("info", `${name} ${nextSettings[key] ? "on" : "off"}.`);
      return nextSettings;
    });
  }, [log, saveHomeUiState, toast]);
  const toggleCanvasSnapping = useCallback(() => toggleSnapSetting("enabled", "Grid snap"), [toggleSnapSetting]);
  const toggleMagnetSnapping = useCallback(() => toggleSnapSetting("magnetEnabled", "Magnetic snap"), [toggleSnapSetting]);

  const radialMenu = interactions.contextMenu;
  const recoverablePreviewTiles = useMemo(
    () => workspace.cards.filter((card) => shouldRecoverLinkPreviewCard(card)),
    [workspace.cards],
  );
  const activeContextTile = radialMenu?.kind === "tile"
    ? (tileById[radialMenu.card?.id] ?? radialMenu.card ?? null)
    : null;
  const isCodeContextTile = activeContextTile?.type === CODE_CARD_TYPE;
  // A link/image tile that can take a note, and whether it has one open.
  const linkNoteContextState = activeContextTile && canAddLinkNote(activeContextTile)
    ? (isLinkNoteOpen(activeContextTile) ? "open" : "closed")
    : null;
  // An imported file in the default design (not a coding file).
  const isDefaultFileContextTile = activeContextTile?.type === TILE_TYPES.FILE
    && getFileCardCodeLanguageId(activeContextTile) === null
    && !isVideoFileCard(activeContextTile)
    && !isPdfFileCard(activeContextTile);
  const isCounterContextTile = activeContextTile?.type === COUNTER_CARD_TYPE;
  const isDeadlineContextTile = activeContextTile?.type === DEADLINE_CARD_TYPE;
  const isProgressContextTile = activeContextTile?.type === PROGRESS_CARD_TYPE;
  const isTextBoxContextTile = activeContextTile?.type === CANVAS_TEXT_CARD_TYPE;
  const isPlainTextBoxContextTile = isTextBoxContextTile
    && activeContextTile?.format === CANVAS_TEXT_FORMAT_PLAIN;
  const canShowRefreshPreviewAction = canRefreshLinkPreviewCard(activeContextTile)
    || isBookmarkLinkCard(activeContextTile);
  const contextMenuSelectionCount = radialMenu?.kind === "tile" ? (radialMenu?.selectionIds?.length ?? 0) : 0;
  const showTetherAction = contextMenuSelectionCount >= 2;
  const isActiveContextTileTethered = Boolean(
    activeContextTile?.id
    && (workspace.tethers ?? []).some((link) => link.a === activeContextTile.id || link.b === activeContextTile.id),
  );
  // The GitHub repo and X tiles have their own fixed design; no webclip.
  const canShowWebclipAction = isBookmarkLinkCard(activeContextTile)
    && activeContextTile?.type !== GITHUB_REPO_CARD_TYPE
    && activeContextTile?.type !== X_PROFILE_CARD_TYPE
    && activeContextTile?.type !== X_POST_CARD_TYPE
    && Boolean(activeContextTile?.url?.trim());
  const canCopyContextTileImage = radialMenu?.kind === "tile"
    && contextMenuSelectionCount <= 1
    && COPYABLE_IMAGE_TILE_TYPES.has(activeContextTile?.type)
    && tileHasCopyableImage(activeContextTile);
  const canCopyPreviewDiagnostics = LINK_PREVIEW_DEBUG_ACTIONS_ENABLED
    && (
      isBookmarkLinkCard(activeContextTile)
      || isCodeContextTile
      || isCounterContextTile
      || isDeadlineContextTile
      || isProgressContextTile
      || isTextBoxContextTile
    );
  const canCopyPreviewCodexReport = LINK_PREVIEW_DEBUG_ACTIONS_ENABLED
    && (
      isBookmarkLinkCard(activeContextTile)
      || isCodeContextTile
      || isCounterContextTile
      || isDeadlineContextTile
      || isProgressContextTile
      || isTextBoxContextTile
    );

  const handleRadialFolder = useCallback(() => {
    if (radialMenu?.kind === "group") {
      return false;
    }

    if (!radialMenu?.worldPoint) {
      return false;
    }

    const selectionIds = radialMenu.selectionIds ?? [];

    if (selectionIds.length > 0) {
      commands.createFolderFromSelection(selectionIds, radialMenu.worldPoint);
      return true;
    }

    commands.createFolderTile(radialMenu.worldPoint);
    return true;
  }, [commands, radialMenu]);

  // Right-click on a rack: its style panel.
  const contextRack = radialMenu?.kind === "tile"
    && contextMenuSelectionCount <= 1
    && activeContextTile?.type === "rack"
    ? activeContextTile
    : null;

  const handleOpenRackStyle = useCallback(() => {
    if (!contextRack) {
      return false;
    }

    interactions.selectTile(contextRack.id, { forceSingle: true });
    window.dispatchEvent(new CustomEvent(OPEN_RACK_STYLE_EVENT, { detail: { tileId: contextRack.id } }));
    return true;
  }, [contextRack, interactions]);

  const handleRadialRack = useCallback(() => {
    if (!radialMenu?.worldPoint) {
      return false;
    }

    commands.createRack(radialMenu.worldPoint);
    return true;
  }, [commands, radialMenu]);

  const handleRadialText = useCallback(() => {
    if (!radialMenu?.worldPoint) {
      return false;
    }

    return beginTextBoxCreation(radialMenu.worldPoint);
  }, [beginTextBoxCreation, radialMenu]);

  const handleRadialCreateStickyNote = useCallback(() => {
    if (!radialMenu?.worldPoint) {
      return false;
    }

    return beginNoteStickyCreation(radialMenu.worldPoint);
  }, [beginNoteStickyCreation, radialMenu]);

  const handleRadialCreateChecklist = useCallback(() => {
    if (!radialMenu?.worldPoint) {
      return false;
    }

    return beginChecklistCreation(radialMenu.worldPoint);
  }, [beginChecklistCreation, radialMenu]);

  const handleRadialCreatePaperNote = useCallback(() => {
    if (!radialMenu?.worldPoint) {
      return false;
    }

    return beginPaperNoteCreation(radialMenu.worldPoint);
  }, [beginPaperNoteCreation, radialMenu]);

  const handleRadialEditText = useCallback(() => {
    if (!isPlainTextBoxContextTile || !activeContextTile) {
      return false;
    }

    interactions.selectTile(activeContextTile.id, { forceSingle: true });
    requestTextBoxEdit(activeContextTile.id, { selectAll: false });
    return true;
  }, [activeContextTile, interactions, isPlainTextBoxContextTile, requestTextBoxEdit]);

  const handleRadialLinkNote = useCallback(() => {
    if (!linkNoteContextState || !activeContextTile) {
      return false;
    }

    const patch = linkNoteContextState === "open"
      ? getCloseLinkNotePatch(activeContextTile)
      : getOpenLinkNotePatch(activeContextTile);

    if (!patch) {
      return false;
    }

    interactions.selectTile(activeContextTile.id, { forceSingle: true });
    updateExistingCard(activeContextTile.id, patch);
    return true;
  }, [activeContextTile, interactions, linkNoteContextState, updateExistingCard]);

  // The merged group a right-clicked tile is in, or that it's the frame of.
  const mergeContextFrameId = activeContextTile
    ? (activeContextTile.type === TILE_TYPES.MERGE_NOTE ? activeContextTile.id : (activeContextTile.mergeId ?? null))
    : null;

  const handleRadialUnmerge = useCallback(() => {
    if (!mergeContextFrameId) {
      return false;
    }

    return commands.unmergeTiles(mergeContextFrameId);
  }, [commands, mergeContextFrameId]);

  // "Add short note" on a plain link, or long <-> short on a noted one.
  const handleRadialLinkNoteVariant = useCallback(() => {
    if (!linkNoteContextState || !activeContextTile) {
      return false;
    }

    const patch = linkNoteContextState === "open"
      ? getLinkNoteVariantPatch(
        activeContextTile,
        getLinkNoteVariant(activeContextTile) === "short" ? "long" : "short",
      )
      : getOpenLinkNotePatch(activeContextTile, "short");

    if (!patch) {
      return false;
    }

    interactions.selectTile(activeContextTile.id, { forceSingle: true });
    updateExistingCard(activeContextTile.id, patch);
    return true;
  }, [activeContextTile, interactions, linkNoteContextState, updateExistingCard]);

  // The colour panel lives on the tile (FileTile); it listens for this.
  const handleRadialFileColor = useCallback(() => {
    if (!isDefaultFileContextTile || !activeContextTile) {
      return false;
    }

    interactions.selectTile(activeContextTile.id, { forceSingle: true });
    window.dispatchEvent(new CustomEvent(OPEN_FILE_COLOR_EVENT, { detail: { tileId: activeContextTile.id } }));
    return true;
  }, [activeContextTile, interactions, isDefaultFileContextTile]);

  const handleRadialDelete = useCallback(() => {
    const selectionIds = radialMenu?.selectionIds ?? [];

    if (selectionIds.length === 0) {
      return false;
    }

    if (radialMenu?.kind === "group") {
      commands.deleteGroups(selectionIds);
      return true;
    }

    commands.deleteTiles(selectionIds);
    return true;
  }, [commands, radialMenu]);

  const handleRadialTether = useCallback(() => {
    const selectionIds = radialMenu?.selectionIds ?? [];
    if (selectionIds.length < 2) {
      return false;
    }

    commands.tetherSelectedTiles(selectionIds);
    return true;
  }, [commands, radialMenu]);

  const handleRadialStack = useCallback(() => {
    const selectionIds = radialMenu?.selectionIds ?? [];

    if (selectionIds.length < 2) {
      return false;
    }

    const stackId = commands.stackTiles(selectionIds);
    if (stackId) {
      interactions.replaceSelection([]);
      markStackFresh(stackId);
    }
    return true;
  }, [commands, interactions, markStackFresh, radialMenu]);

  const handleRadialUnstack = useCallback(() => {
    const stackId = activeContextTile?.stack?.id;

    if (!stackId) {
      return false;
    }

    releaseStack(stackId);
    return true;
  }, [activeContextTile, releaseStack]);

  const handleRadialUntether = useCallback(() => {
    if (!activeContextTile?.id) {
      return false;
    }

    commands.untetherTile(activeContextTile.id);
    return true;
  }, [activeContextTile, commands]);

  const handleRadialLink = useCallback(async () => {
    if (!radialMenu?.worldPoint) {
      return false;
    }

    const tile = await commands.createLinkFromClipboard(radialMenu.worldPoint);
    return Boolean(tile);
  }, [commands, radialMenu]);

  const handleRefreshFailedPreviews = useCallback(async () => {
    const refreshedCount = await commands.refreshRecoverableTilePreviews(recoverablePreviewTiles);
    return refreshedCount > 0;
  }, [commands, recoverablePreviewTiles]);

  // Moves the view tile to tile taking Home's screenshots of tiles that
  // haven't been seen (lib/tileShots.js sweepTileShots), then puts it back.
  // Esc stops it.
  const sweepCancelRef = useRef(false);
  const [sweepProgress, setSweepProgress] = useState(null);
  const handleUpdateHomePreviews = useCallback(async () => {
    if (sweepProgress) {
      return false;
    }

    sweepCancelRef.current = false;
    setSweepProgress({ done: 0, total: 0 });
    const onKey = (event) => {
      if (event.key === "Escape") sweepCancelRef.current = true;
    };
    window.addEventListener("keydown", onKey, true);
    try {
      const result = await sweepTileShots({
        folderPath,
        canvasFilePath: currentEditor.filePath,
        entries: layout.canvasEntries,
        canvas,
        onProgress: setSweepProgress,
        isCancelled: () => sweepCancelRef.current,
      });
      toast("success", result.total === 0
        ? "Home previews are up to date"
        : `Updated ${result.captured} of ${result.total} previews`);
    } finally {
      window.removeEventListener("keydown", onKey, true);
      setSweepProgress(null);
    }
    return true;
  }, [canvas, currentEditor.filePath, folderPath, layout.canvasEntries, sweepProgress, toast]);

  const handleRefreshTilePreview = useCallback(async () => {
    if (!activeContextTile) {
      return false;
    }

    return commands.refreshTilePreview(activeContextTile);
  }, [activeContextTile, commands]);

  const handleToggleWebclip = useCallback(async () => {
    if (!activeContextTile) {
      return false;
    }

    if (activeContextTile.previewMode === "webclip") {
      return commands.setLinkPreviewMode(activeContextTile, "standard");
    }

    if (activeContextTile.webclipImagePath) {
      return commands.setLinkPreviewMode(activeContextTile, "webclip");
    }

    return commands.captureTileWebclip(activeContextTile);
  }, [activeContextTile, commands]);

  // Read article: switch to the article sheet, extracting it the first time.
  const handleToggleArticle = useCallback(async () => {
    if (!activeContextTile) {
      return false;
    }

    if (activeContextTile.previewMode === "article") {
      return commands.setLinkPreviewMode(activeContextTile, "standard");
    }

    if (activeContextTile.article?.status === "ready" && activeContextTile.article.path) {
      return commands.setLinkPreviewMode(activeContextTile, "article");
    }

    return commands.captureTileArticle(activeContextTile);
  }, [activeContextTile, commands]);

  const handleCopyTileImage = useCallback(async () => {
    if (!activeContextTile) {
      return false;
    }

    try {
      await copyTileImageToClipboard(activeContextTile, folderPath);
      toast("success", "Image copied");
      return true;
    } catch (error) {
      log("error", "Copy image failed", error?.message || "Could not copy the image.");
      toast("error", error?.message || "Could not copy the image");
      return false;
    }
  }, [activeContextTile, folderPath, log, toast]);

  const handleCopyPreviewDiagnostics = useCallback(async () => {
    if (!canCopyPreviewDiagnostics || !activeContextTile) {
      return false;
    }

    try {
      const payload = isCodeContextTile
        ? buildCodeTileDiagnosticsExport(activeContextTile)
        : isCounterContextTile
          ? buildCounterTileDiagnosticsExport(activeContextTile)
          : isDeadlineContextTile
            ? buildDeadlineTileDiagnosticsExport(activeContextTile)
            : isProgressContextTile
              ? buildProgressTileDiagnosticsExport(activeContextTile)
              : isTextBoxContextTile
                ? buildTextBoxTileDiagnosticsExport(activeContextTile)
          : buildPreviewDiagnosticsExport(activeContextTile);
      await copyTextToClipboard(JSON.stringify(payload, null, 2));
      toast("success", "Preview diagnostics copied");
      return true;
    } catch (error) {
      log("error", "Copy preview diagnostics failed", error?.message || "Could not copy preview diagnostics.");
      toast("error", "Could not copy preview diagnostics");
      return false;
    }
  }, [activeContextTile, canCopyPreviewDiagnostics, isCodeContextTile, isCounterContextTile, isDeadlineContextTile, isProgressContextTile, isTextBoxContextTile, log, toast]);

  const handleCopyPreviewCodexReport = useCallback(async () => {
    if (!canCopyPreviewCodexReport || !activeContextTile) {
      return false;
    }

    try {
      const report = isCodeContextTile
        ? buildCodeTileCodexReport(activeContextTile)
        : isCounterContextTile
          ? buildCounterTileCodexReport(activeContextTile)
          : isDeadlineContextTile
            ? buildDeadlineTileCodexReport(activeContextTile)
            : isProgressContextTile
              ? buildProgressTileCodexReport(activeContextTile)
              : isTextBoxContextTile
                ? buildTextBoxTileCodexReport(activeContextTile)
          : buildPreviewCodexReport(activeContextTile);
      await copyTextToClipboard(report);
      toast("success", "Codex report copied");
      return true;
    } catch (error) {
      log("error", "Copy Codex report failed", error?.message || "Could not copy Codex report.");
      toast("error", "Could not copy Codex report");
      return false;
    }
  }, [activeContextTile, canCopyPreviewCodexReport, isCodeContextTile, isCounterContextTile, isDeadlineContextTile, isProgressContextTile, isTextBoxContextTile, log, toast]);

  const isHomeBoard = Boolean(pane.homeBoard);
  // Home's board: right-click a canvas folder > Folder icon opens the icon
  // grid beside that folder; a pick is saved on the folder tile.
  const [folderIconTileId, setFolderIconTileId] = useState(null);
  const folderIconAnchorRef = useRef(null);
  const handleOpenFolderIcon = useCallback(() => {
    const tileId = activeContextTile?.id;
    if (!tileId) return false;
    const container = canvas.containerRef.current;
    const wrapper = container?.querySelector(`[data-tether-tile="${CSS.escape(tileId)}"]`);
    folderIconAnchorRef.current = wrapper?.querySelector(".ap-fo__box") ?? wrapper ?? container ?? null;
    setFolderIconTileId(tileId);
    interactions.closeContextMenu();
    return true;
  }, [activeContextTile?.id, canvas.containerRef, interactions]);
  const folderIconTile = folderIconTileId ? tileById[folderIconTileId] ?? null : null;
  const cardColors = useCardColors();
  const contextMenuActions = useMemo(() => buildRadialMenuActions({
    menu: radialMenu,
    snapEnabled: snapSettings.enabled,
    magnetEnabled: snapSettings.magnetEnabled,
    deleteDisabled: (radialMenu?.selectionIds?.length ?? 0) === 0,
    failedPreviewRefreshCount: radialMenu?.kind === "canvas" ? recoverablePreviewTiles.length : 0,
    showSinglePreviewRefresh: radialMenu?.kind === "tile" && canShowRefreshPreviewAction,
    showWebclip: radialMenu?.kind === "tile" && canShowWebclipAction,
    isWebclipActive: activeContextTile?.previewMode === "webclip",
    webclipPending: activeContextTile?.webclipStatus === "capturing",
    isArticleActive: activeContextTile?.previewMode === "article",
    articlePending: activeContextTile?.article?.status === "capturing",
    showCopyPreviewDiagnostics: radialMenu?.kind === "tile" && canCopyPreviewDiagnostics,
    showCopyCodexReport: radialMenu?.kind === "tile" && canCopyPreviewCodexReport,
    showCopyImage: canCopyContextTileImage,
    showEditText: radialMenu?.kind === "tile" && isPlainTextBoxContextTile,
    showFileColor: radialMenu?.kind === "tile" && isDefaultFileContextTile,
    linkNoteState: radialMenu?.kind === "tile" ? linkNoteContextState : null,
    linkNoteVariant: getLinkNoteVariant(activeContextTile),
    mergeFrameId: radialMenu?.kind === "tile" ? mergeContextFrameId : null,
    singlePreviewRefreshDisabled: !canRefreshLinkPreviewCard(activeContextTile),
    showTether: radialMenu?.kind === "tile" && showTetherAction,
    tetherCount: contextMenuSelectionCount,
    showUntether: radialMenu?.kind === "tile" && isActiveContextTileTethered,
    showRackStyle: Boolean(contextRack),
    showHomePreviews: radialMenu?.kind === "canvas" && !isHomeBoard && Boolean(folderPath),
    showFolderIcon: radialMenu?.kind === "tile"
      && activeContextTile?.type === TILE_TYPES.CANVAS_FOLDER
      && contextMenuSelectionCount <= 1,
    stackState: radialMenu?.kind !== "tile"
      ? null
      : activeContextTile?.stack?.id
        ? "stacked"
        : contextMenuSelectionCount > 1
          ? "can-stack"
          : null,
    handlers: {
      onCopyCodexReport: handleCopyPreviewCodexReport,
      onCopyImage: handleCopyTileImage,
      onCopyPreviewDiagnostics: handleCopyPreviewDiagnostics,
      onRefreshFailedPreviews: handleRefreshFailedPreviews,
      onUpdateHomePreviews: handleUpdateHomePreviews,
      onRefreshPreview: handleRefreshTilePreview,
      onToggleWebclip: handleToggleWebclip,
      onToggleArticle: handleToggleArticle,
      onToggleSnapping: () => {
        toggleCanvasSnapping();
        return true;
      },
      onToggleMagnetSnapping: () => {
        toggleMagnetSnapping();
        return true;
      },
      onDeleteSelection: handleRadialDelete,
      onCreateFolder: handleRadialFolder,
      onCreateRack: handleRadialRack,
      onOpenRackStyle: handleOpenRackStyle,
      onOpenFolderIcon: handleOpenFolderIcon,
      onCreateLink: handleRadialLink,
      onCreateText: handleRadialText,
      onCreateStickyNote: handleRadialCreateStickyNote,
      onCreateChecklist: handleRadialCreateChecklist,
      onCreatePaperNote: handleRadialCreatePaperNote,
      onEditText: handleRadialEditText,
      onChangeFileColor: handleRadialFileColor,
      onToggleLinkNote: handleRadialLinkNote,
      onLinkNoteVariant: handleRadialLinkNoteVariant,
      onUnmerge: handleRadialUnmerge,
      onTether: handleRadialTether,
      onUntether: handleRadialUntether,
      onStack: handleRadialStack,
      onUnstack: handleRadialUnstack,
    },
  }), [
    handleRadialStack,
    handleRadialUnstack,
    handleRadialDelete,
    handleRadialFolder,
    handleRadialLink,
    handleRadialRack,
    handleOpenRackStyle,
    handleOpenFolderIcon,
    contextRack,
    handleRadialText,
    handleRadialCreateStickyNote,
    handleRadialCreateChecklist,
    handleRadialCreatePaperNote,
    handleRadialEditText,
    handleRadialFileColor,
    handleRadialLinkNote,
    handleRadialLinkNoteVariant,
    handleRadialUnmerge,
    mergeContextFrameId,
    handleRadialTether,
    handleRadialUntether,
    handleCopyPreviewCodexReport,
    handleCopyTileImage,
    canCopyContextTileImage,
    handleCopyPreviewDiagnostics,
    handleRefreshFailedPreviews,
    handleUpdateHomePreviews,
    folderPath,
    isHomeBoard,
    handleRefreshTilePreview,
    canCopyPreviewCodexReport,
    canCopyPreviewDiagnostics,
    canShowRefreshPreviewAction,
    canShowWebclipAction,
    handleToggleWebclip,
    handleToggleArticle,
    isDefaultFileContextTile,
    linkNoteContextState,
    isPlainTextBoxContextTile,
    activeContextTile,
    recoverablePreviewTiles.length,
    radialMenu,
    snapSettings.enabled,
    snapSettings.magnetEnabled,
    toggleCanvasSnapping,
    toggleMagnetSnapping,
    showTetherAction,
    contextMenuSelectionCount,
    isActiveContextTileTethered,
  ]);
  const homeBoardContextMenuActions = useMemo(() => {
    if (!isHomeBoard) return contextMenuActions;
    const allowed = radialMenu?.kind === "canvas" ? HOME_BOARD_CANVAS_ACTIONS : HOME_BOARD_TILE_ACTIONS;
    const onlyRacks = (radialMenu?.selectionIds ?? []).every((id) => tileById[id]?.type === TILE_TYPES.RACK);
    return contextMenuActions.filter((action) => (
      action && allowed.has(action.id) && (action.id !== "delete" || onlyRacks)
    ));
  }, [contextMenuActions, isHomeBoard, radialMenu, tileById]);

  // ── Grid View short-circuit ─────────────────────────────────────────────
  if (isGridMode) {
    return (
      <main className="canvas-stage canvas-stage--grid" data-airpaste-canvas-capture-root>

        {pane.compact ? null : (
          <>
            <CanvasDockFrame>
              <CanvasAddMenu commands={addMenuCommands} disabled={!folderPath} iconOnly />
              <WorkspaceViewToggle mode={workspaceView.mode} onChange={updateWorkspaceMode} />
            </CanvasDockFrame>
            <WorkspaceTopbarTrail />
          </>
        )}
        <TileAppContext.Provider value={tileAppContext}>
    <ChecklistCardsContext.Provider value={checklistCards}>
          <Suspense fallback={null}>
            <GridWorkspaceView
              dropImport={dropImport}
              tileFilter="all"
              isDropTarget={dropImport.isDropTarget}
              openTileLink={commands.openTileLink}
              updateTileFromMediaLoad={commands.updateTileFromMediaLoad}
              retryTilePreview={commands.retryTilePreview}
              onPaste={handleWorkspacePaste}
            />
          </Suspense>
            </ChecklistCardsContext.Provider>
    </TileAppContext.Provider>
      </main>
    );
  }

  // One tile's <Card>, used for loose tiles and for tiles inside a pile.
  const renderTileCard = (card) => (
    <Card
      card={card}
      tileMeta={decoratedTileMetaById[card.id]}
      viewportZoom={viewportZoomForRender}
      renderHint={tileRenderHintsById[card.id]}
      childTiles={layout.rackTileChildrenByRackId[card.id] ?? EMPTY_CHILD_TILES}
      rackState={layout.rackStateById[card.id] ?? null}
      performanceMode={tilePerformanceMode}
      onBeginDrag={interactions.beginTileDrag}
      onContextMenu={interactions.handleTileContextMenu}
      onHoverChange={interactions.handleTileHoverChange}
      onFocusIn={interactions.handleTileFocusIn}
      onFocusOut={interactions.handleTileFocusOut}
      onOpenLink={commands.openTileLink}
      onMediaLoad={commands.updateTileFromMediaLoad}
      onPressStart={interactions.handleTilePressStart}
      onPullFromRack={interactions.pullTileFromRack}
      onCreateAdjacentSticky={createAdjacentSticky}
      onRetry={commands.retryTilePreview}
      canvasToolMode={canvasToolMode}
      textBoxEditorState={textBoxEditorState?.tileId === card.id ? textBoxEditorState : null}
      onRequestTextBoxEdit={requestTextBoxEdit}
      onEndTextBoxEdit={clearTextBoxEditState}
    />
  );
  const selectStackFromPointer = (stackId) => {
    interactions.replaceSelection([]);
    interactions.closeContextMenu();
    setSelectedStackId(stackId);
  };

  return (
    <CanvasMotionContext.Provider value={isCanvasMoving}>
    <CanvasDragMotionContext.Provider value={interactions.dragMotion}>
    <TileAppContext.Provider value={tileAppContext}>
    <ChecklistCardsContext.Provider value={checklistCards}>
    <main className="canvas-stage">

      {sweepProgress ? createPortal(
        <div
          role="status"
          style={{
            position: "fixed", left: "50%", bottom: 28, transform: "translateX(-50%)", zIndex: 9999,
            padding: "8px 14px", borderRadius: 999, background: "rgba(24,24,27,0.92)", color: "#fff",
            font: "500 13px system-ui, sans-serif", pointerEvents: "none",
          }}
        >
          {sweepProgress.total > 0
            ? `Updating Home previews ${sweepProgress.done}/${sweepProgress.total} · Esc to stop`
            : "Updating Home previews…"}
        </div>,
        document.body,
      ) : null}

      {/* ── Right Tools Portal (zoom menu: hidden for now; zoom still works
          from the keyboard, wheel and pinch) ── */}
      {SHOW_ZOOM_MENU ? createPortal(
        <div className="canvas-toolbar-shell canvas-toolbar-shell--right">
          <CanvasZoomMenu
            zoom={viewportZoomForRender}
            canFitAll={Boolean(layout.allTilesBounds)}
            canFitSelection={Boolean(layout.selectedTilesBounds)}
            onZoomIn={canvas.zoomIn}
            onZoomOut={canvas.zoomOut}
            onZoomToFitAll={zoomToFitAll}
            onZoomToFitSelection={zoomToFitSelection}
            onSetZoom={canvas.setZoom}
          />
        </div>,
        document.getElementById("titlebar-right-slot") || document.body
      ) : null}

      {/* Dock: on the canvas bottom edge, centred (ShellLayers.css). */}
      {pane.compact ? null : (
        <CanvasDockFrame
          above={isGridMode ? null : (
            <StrokePropsBar
              target={drawingTool.propsTarget}
              onColor={drawingTool.setStrokeColor}
              onSize={drawingTool.setStrokeSizeIndex}
            />
          )}
        >
          <CanvasAddMenu commands={addMenuCommands} disabled={!folderPath} iconOnly />
          <WorkspaceViewToggle mode={workspaceView.mode} onChange={updateWorkspaceMode} />
          <DrawingToolControls
            activeTool={selectedCanvasToolMode}
            iconOnly
            onToolChange={setCanvasToolMode}
          />
          {isGridMode ? null : (
            <StrokeToolControls
              activeTool={selectedCanvasToolMode}
              iconOnly
              onToolChange={setCanvasToolMode}
            />
          )}
        </CanvasDockFrame>
      )}

      {/* ── Top bar ── */}
      {pane.compact ? null : <WorkspaceTopbarTrail />}

      {/* ── Canvas board ── */}
      <div
        ref={canvas.containerRef}
        id="canvas-board"
        data-airpaste-canvas-capture-root
        className={`canvas canvas--tool-${canvasToolMode}${isTetherToolActive ? " canvas--tether-tool" : ""}${interactions.marqueeBox ? " canvas--selecting" : ""}${dropImport.isDropTarget ? " canvas--drop-target" : ""}${isNudging ? " canvas--instant-move" : ""}`}
        tabIndex={-1}
        onDragEnter={isHomeBoard ? undefined : dropImport.handleDragEnter}
        onDragOver={isHomeBoard ? undefined : dropImport.handleDragOver}
        onDragLeave={isHomeBoard ? undefined : dropImport.handleDragLeave}
        onDrop={isHomeBoard ? undefined : (event) => { void dropImport.handleDrop(event); }}
        onPointerDownCapture={(event) => {
          if (event.button === 1) {
            interactions.handleCanvasPointerDown(event);
            return;
          }

          // Tether tool: press on a tile and drag to another tile.
          if (event.button === 0 && isTetherToolActive) {
            const tileId = event.target.closest?.("[data-tether-tile]")?.getAttribute("data-tether-tile") ?? null;

            if (tileId && tether.beginGesture(tileId, event)) {
              event.preventDefault();
              event.stopPropagation();
            }
          }
        }}
        onPointerDown={(event) => {
          const isCanvasBackground = event.target === event.currentTarget
            || event.target.classList?.contains("canvas__content")
            || event.target.classList?.contains("canvas__grid");

          if (textBoxEditorState?.tileId && isCanvasBackground && event.button === 0) {
            return;
          }

          if (isTextToolActive && isCanvasBackground && event.button === 0) {
            beginQuickTextGesture(event);
            return;
          }

          if (event.button === 0 && selectedStackId) {
            setSelectedStackId(null);
          }

          interactions.handleCanvasPointerDown(event);
        }}
        onDoubleClick={(event) => {
          // Double-click empty canvas: quick text with its caret under the
          // pointer, ready to type (the same as a click with the text tool).
          // Not on Home's board, which only holds canvas folders and racks.
          if (isHomeBoard) {
            return;
          }

          const isCanvasBackground = event.target === event.currentTarget
            || event.target.classList?.contains("canvas__content")
            || event.target.classList?.contains("canvas__grid");

          if (!isCanvasBackground || canvasToolMode !== DRAWING_TOOL_MODE_SELECT || textBoxEditorState?.tileId) {
            return;
          }

          event.preventDefault();
          createQuickText(canvas.clientToWorldPoint(event.clientX, event.clientY));
        }}
        onContextMenu={interactions.handleCanvasContextMenu}
        onClick={(event) => {
          // Don't pull focus back to the canvas while a text editor owns it:
          // a click in a tile's padding would otherwise blur the editor that
          // the same press just focused.
          if (!isEditableElement(event.target) && !isEditableElement(document.activeElement)) {
            event.currentTarget.focus({ preventScroll: true });
          }
        }}
        >
          <CanvasMiniMap canvas={canvas} tiles={filteredTiles} hidden={isGridMode} showTheme={!pane.isSecondary && !pane.compact && !isHomeBoard} />
          <>
            <div ref={canvas.gridRef} className="canvas__grid" />
            <DrawingCanvas
              engineRef={drawingTool.engineRef}
              strokes={drawingTool.drawings.objects}
              activeTool={drawingTool.activeTool}
              toolConfig={drawingTool.toolConfig}
              getViewportSnapshot={canvas.getViewportSnapshot}
              subscribeViewportTransform={canvas.subscribeViewportTransform}
              isBackgroundTarget={isCanvasBackgroundTarget}
              onCommit={drawingTool.handleCommit}
              onSelectionChange={drawingTool.setStrokeSelection}
              onRequestTool={setCanvasToolMode}
              onClearTileSelection={clearTileSelectionForStrokes}
              curved={isCurvedView}
            />
            {isCurvedView ? (
              <CurvedCanvas
                containerRef={canvas.containerRef}
                gridRef={canvas.gridRef}
                getViewportSnapshot={canvas.getViewportSnapshot}
                subscribeViewportTransform={canvas.subscribeViewportTransform}
                setPointUnwarp={canvas.setPointUnwarp}
                dragMotion={interactions.dragMotion}
              />
            ) : null}
            <div
              key={canvasEntrySequence}
              ref={canvas.contentRef}
              className={`canvas__content${canvasEntrySequence > 0 || pageEntryId > 0 ? " canvas__content--entering" : ""}`}
            >
              <CanvasDensityZones tiles={filteredTiles} />
              <CanvasTetherLayer
                svgRef={tetherSvgRef}
                tethers={activeTethers}
                hotLinkId={tether.hotLinkId}
                focusTileId={tetherFocusTileId}
                gesture={tether.gesture}
                onHotLinkChange={tether.setHotLinkId}
                onCutLink={tether.cutLink}
              />
              {activeRenderTiles.map((card, index) => {
                // Stacked tiles are drawn inside their pile (below).
                if (card.stack?.id) {
                  return null;
                }
                const showingPlaceholder = isProgressiveTileMount && !mountedTileIds.has(card.id);
                return (
                <div
                  key={card.id}
                  className={`canvas__entry-item${getTileAppearClass(card.id, showingPlaceholder)}`}
                  data-tether-tile={card.id}
                  data-warp-item=""
                  data-warp-x={card.x}
                  data-warp-y={card.y}
                  data-warp-w={card.width}
                  data-warp-h={card.height}
                  style={{
                    "--tile-z": layout.tileLayerById[card.id] ?? 1,
                    "--canvas-entry-delay": `${Math.min(index, 14) * 34}ms`,
                    // The pop grows from the tile's own centre.
                    "--pop-ox": `${card.x + (Number.isFinite(card.width) ? card.width : 0) / 2}px`,
                    "--pop-oy": `${card.y + (Number.isFinite(card.height) ? card.height : 0) / 2}px`,
                  }}
                >
                  {showingPlaceholder ? <CanvasLoadingTile tile={card} /> : renderTileCard(card)}
                </div>
                );
              })}
              {/* The file is still loading: a loading tile where each tile
                  was when this canvas last loaded or saved. */}
              {isCanvasLoading && loadingCanvasTiles ? loadingCanvasTiles.map((tile, index) => (
                <div
                  key={`loading-${tile.id}`}
                  className="canvas__entry-item"
                  style={{ "--tile-z": index + 1 }}
                >
                  <CanvasLoadingTile tile={tile} />
                </div>
              )) : null}
              {[...stackPiles.entries()].map(([stackId, pileCards]) => (
                <StackBundle
                  key={stackId}
                  stackId={stackId}
                  cards={pileCards}
                  zIndex={Math.max(1, ...pileCards.map((card) => layout.tileLayerById[card.id] ?? 1))}
                  fresh={freshStackIds.has(stackId)}
                  releasing={releasingStackIds.has(stackId)}
                  selected={selectedStackId === stackId}
                  renderCard={renderTileCard}
                  getZoom={getStackZoom}
                  getBoardSize={getBoardSize}
                  subscribeViewportTransform={canvas.subscribeViewportTransform}
                  onSelect={selectStackFromPointer}
                  onMove={moveStack}
                  onUnstack={releaseStack}
                  onContextMenu={interactions.handleTileContextMenu}
                  onFlyInDone={clearStackFresh}
                />
              ))}
              {quickTextDraft ? (
                <div className="quick-text-marquee" ref={setQuickTextDraftNode} />
              ) : null}
            </div>
          </>

        

        {interactions.marqueeBox ? (
          <div className="canvas__marquee" ref={interactions.marqueeRef} />
        ) : null}
        {/* Developer tool: dev builds (npm run dev) or VITE_PREVIEW_DEBUG
            only, never in the installed app. */}
        {showDeveloperQaActions && !pane.isSecondary ? (
        <CanvasPerformanceOverlay
          visibleTileCount={visibleTileCount}
          renderedTileCount={renderedTileCount}
          totalTileCount={totalTileCount}
          activeDragLayers={interactions.draggingTileIds.length}
          domIslandCount={promotedDomTileCount}
          activeEmbedTileCount={activeEmbedTileCount}
          isCanvasMoving={isCanvasMoving}
          workspaceLodLevel={workspaceLodLevel}
          lodLevelCounts={lodLevelCounts}
          previewTierCounts={previewTierCounts}
          onOpenTestingTilesCanvas={openTestingTilesCanvas}
        />
        ) : null}

        {/* Empty states */}
        {!folderPath ? (
          <section className="canvas__empty">
            <div className="canvas__empty-icon" aria-hidden="true">
              <Folder size={28} aria-hidden="true" />
            </div>
            <h2 className="canvas__empty-title">No workspace open</h2>
            <p className="canvas__empty-description">Open a local folder to start saving links and media.</p>
            <AppButton tone="unstyled" className="canvas__empty-action" type="button" onClick={commands.openWorkspaceFolder}>
              <FolderOpen size={16} aria-hidden="true" /> Open Folder
            </AppButton>
          </section>
        ) : !isCanvasLoading && totalTileCount === 0 && drawingTool.drawings.objects.length === 0 ? (
          <AppEmptyState
            title="Canvas is empty"
            description="Use the Add button in the bottom-right to create a rack. Paste a URL or image to import directly."
            icon={
              <Plus size={24} aria-hidden="true" />
            }
          />
        ) : null}
      </div>

      {folderIconTile ? (
        <PageIconPicker
          anchorRef={folderIconAnchorRef}
          value={folderIconTile.icon}
          colorValue={cardColors[folderIconTile.canvasKey] ?? null}
          onPickColor={(colorId) => setCardColor(folderIconTile.canvasKey, colorId)}
          onPick={(icon) => updateExistingCard(folderIconTile.id, { icon })}
          onClose={() => setFolderIconTileId(null)}
        />
      ) : null}
      <TileContextMenu
        menu={radialMenu}
        actions={homeBoardContextMenuActions}
        onClose={interactions.closeContextMenu}
      />
      {stickerDragState ? (
        <div
          ref={stickerPreviewRef}
          className={`sticker-drag-preview${stickerDragState.isOverCanvas ? " sticker-drag-preview--over-canvas" : ""}`}
          style={{
            left: `${stickerDragState.pointerX}px`,
            top: `${stickerDragState.pointerY}px`,
            width: `${stickerDragState.previewWidth ?? 96}px`,
            height: `${stickerDragState.previewHeight ?? 96}px`,
            "--sticker-drag-rotation": `${stickerDragState.rotation}deg`,
          }}
          aria-hidden="true"
        >
          <img
            className="sticker-drag-preview__image"
            src={stickerDragState.sticker.src}
            alt=""
            draggable={false}
          />
        </div>
      ) : null}
      {/* Closed-hand cursor while the view is drag-panned (middle button or
          hand tool): a full-window layer over everything, so it holds when
          the pointer crosses the dock or the pages panel, and beats every
          element's own cursor. It used to be a class on <body>, but cursor
          is inherited, so toggling it restyled the whole document (~16 ms at
          the start and end of every pan and drag, measured); this styles
          one node. The wheel is ignored mid-pan anyway, and the pan's own
          listeners are on window. A tile drag needs no layer: the dragged
          tile is under the pointer and carries the cursor itself
          (.card--dragging, cursors.css). */}
      {canvas.isPanning ? createPortal(
        <div
          className="canvas-pan-cursor-layer"
          aria-hidden="true"
          onPointerUp={stopPanCursorLayerEvent}
          onClick={stopPanCursorLayerEvent}
          onContextMenu={stopPanCursorLayerEvent}
        />,
        document.body,
      ) : null}
    </main>
        </ChecklistCardsContext.Provider>
    </TileAppContext.Provider>
    </CanvasDragMotionContext.Provider>
    </CanvasMotionContext.Provider>
  );
}


// The loading tile (one of the looping loading gifs, as a ring round an
// empty tile) drawn in a tile's place until the tile itself can mount:
// while the canvas file is loading, and during the progressive first mount.
const CanvasLoadingTile = memo(function CanvasLoadingTile({ tile }) {
  const [loadingGif] = useState(pickLoadingGif);
  return (
    <div
      className="canvas__tile-placeholder"
      aria-hidden="true"
      style={{
        width: `${Number.isFinite(tile.width) ? tile.width : 240}px`,
        height: `${Number.isFinite(tile.height) ? tile.height : 160}px`,
        transform: `translate3d(${tile.x}px, ${tile.y}px, 0)`,
      }}
    >
      <span className="canvas__tile-placeholder-fill card__image-reveal__placeholder" data-loading-gif={loadingGif} />
    </div>
  );
});
