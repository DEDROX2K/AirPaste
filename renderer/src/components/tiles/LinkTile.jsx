import { IMAGE_RESIZE_HANDLES, getImageResizeBox, getImageTileRatio } from "../../tiles/link/imageResize";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  canRefreshLinkPreviewCard,
  LINK_CONTENT_KIND_IMAGE,
  shouldRecoverLinkPreviewCard,
} from "../../lib/workspace";
import { useTileAppContext } from "../../context/TileAppContext";
import { desktop } from "../../lib/desktop";
import { useToast } from "../../hooks/useToast";
import { recordImageSample, recordPreviewTierSelection } from "../../lib/perf";
import {
  isPreviewDebugModeEnabled,
  isTestingTilesCanvasEditor,
} from "../../lib/testingTiles";
import TileShell from "./TileShell";
import TileImageReveal from "./TileImageReveal";
import FailedLinkPreview from "./FailedLinkPreview";
import { getFailedPreviewReason } from "../../tiles/link/failedPreview";
import { pickLoadingGif } from "../../lib/loadingGif";
import {
  formatVideoDuration,
  getVideoTileRecipe,
  resolveVideoAspectRatio,
} from "./videoTileRecipe";
import { useLiveTileGeometry } from "../../systems/interactions/useLiveTileGeometry";
import { useTileGesture } from "../../systems/interactions/useTileGesture";
import { getWebclipCropPatch, getWebclipFullHeight } from "../../tiles/link/webclipCrop";
import { useTilePreviewSource } from "../../systems/canvas/useTilePreviewSource";
import { Copy, ExternalLink, RefreshCw } from "../ui/icons";

function formatShortUrl(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return url;
  }
}

function isYouTubeUrl(url) {
  if (typeof url !== "string" || url.trim().length === 0) {
    return false;
  }

  try {
    const parsedUrl = new URL(url);
    const hostname = parsedUrl.hostname.toLowerCase();
    return (
      hostname === "youtu.be"
      || hostname === "youtube.com"
      || hostname.endsWith(".youtube.com")
      || hostname === "youtube-nocookie.com"
      || hostname.endsWith(".youtube-nocookie.com")
    );
  } catch {
    return false;
  }
}

function isTwitterLikeSource(card) {
  const sourceType = String(card?.sourceType || "").toLowerCase();
  const url = String(card?.url || "").toLowerCase();
  return sourceType === "twitter" || sourceType === "x" || url.includes("twitter.com/") || url.includes("x.com/");
}

function findPreviewDiagnosticReason(card) {
  const diagnostics = card?.previewDiagnostics;
  const resolverMetadata = diagnostics?.resolverMetadata;

  return [
    diagnostics?.fallbackReason,
    diagnostics?.embedBlockReason,
    diagnostics?.embedBlocked ? "embed-blocked" : "",
    diagnostics?.cookieWallDetected ? "cookie-wall" : "",
    diagnostics?.loginWallDetected ? "login-wall" : "",
    diagnostics?.captchaDetected ? "captcha" : "",
    resolverMetadata?.fallbackReason,
    resolverMetadata?.embedFailureReason,
    resolverMetadata?.iframeFailureReason,
    resolverMetadata?.blockedReason,
    diagnostics?.reason,
    diagnostics?.rejectionReason,
    card?.previewError,
  ]
    .find((value) => typeof value === "string" && value.trim().length > 0)
    ?.trim() ?? "";
}

function formatPreviewFallbackReason(card, hasImageError) {
  if (hasImageError) {
    return "The preview image failed to load.";
  }

  const diagnostics = card?.previewDiagnostics;
  const diagnosticReason = findPreviewDiagnosticReason(card);

  if (!diagnosticReason) {
    return "";
  }

  const normalizedReason = diagnosticReason.toLowerCase();

  if (
    diagnostics?.embedBlocked === true
    && (
      diagnostics?.embedBlockReason === "x-frame-options"
      || diagnostics?.embedBlockReason === "content-security-policy-frame-ancestors"
    )
  ) {
    return "This site blocks embedded previews.";
  }

  if (diagnostics?.cookieWallDetected === true) {
    return "This page is behind a cookie or consent screen.";
  }

  if (diagnostics?.loginWallDetected === true) {
    return "This preview is blocked behind sign-in.";
  }

  if (diagnostics?.captchaDetected === true) {
    return "This preview is blocked by site verification.";
  }

  if (
    normalizedReason.includes("x-frame")
    || normalizedReason.includes("frame-options")
    || normalizedReason.includes("iframe")
    || normalizedReason.includes("embedblocked")
    || normalizedReason.includes("embed blocked")
  ) {
    return "This site blocks embedded previews.";
  }

  if (
    normalizedReason.includes("cookie")
    || normalizedReason.includes("consent")
    || normalizedReason.includes("privacy notice")
  ) {
    return "This page is behind a cookie or consent screen.";
  }

  if (
    normalizedReason.includes("sign in")
    || normalizedReason.includes("login")
    || normalizedReason.includes("log in")
  ) {
    return "This preview is blocked behind sign-in.";
  }

  if (
    normalizedReason.includes("captcha")
    || normalizedReason.includes("verify you are human")
    || normalizedReason.includes("robot check")
  ) {
    return "This preview is blocked by site verification.";
  }

  if (normalizedReason === "blocked" || normalizedReason === "preview blocked") {
    return "This site blocks rich previews.";
  }

  return diagnosticReason;
}

function getPreviewDiagnosticBadges(card) {
  const diagnostics = card?.previewDiagnostics ?? {};
  const badges = [];

  if (diagnostics.finalPreviewStatus === "ready" && diagnostics.fallbackUsed !== true) {
    badges.push({ key: "success", label: "success", tone: "success" });
  }

  if (diagnostics.finalPreviewStatus === "fallback" || diagnostics.fallbackUsed === true || card?.status === "fallback") {
    badges.push({ key: "fallback", label: "fallback", tone: "fallback" });
  }

  if (diagnostics.embedBlocked === true) {
    badges.push({ key: "embed-blocked", label: "embed blocked", tone: "blocked" });
  }

  if (diagnostics.cookieWallDetected === true) {
    badges.push({ key: "cookie-wall", label: "cookie wall", tone: "warning" });
  }

  if (diagnostics.loginWallDetected === true) {
    badges.push({ key: "login-wall", label: "login wall", tone: "warning" });
  }

  if (diagnostics.captchaDetected === true) {
    badges.push({ key: "captcha", label: "captcha", tone: "danger" });
  }

  if (
    diagnostics.metadataFetchStatus === "network-error"
    || diagnostics.metadataFetchStatus === "http-error"
    || diagnostics.openGraphStatus === "error"
  ) {
    badges.push({ key: "metadata-failed", label: "metadata failed", tone: "danger" });
  }

  if (
    diagnostics.thumbnailStatus === "missing"
    || diagnostics.thumbnailStatus === "rejected"
    || diagnostics.thumbnailStatus === "blocked"
  ) {
    badges.push({ key: "thumbnail-missing", label: "thumbnail missing", tone: "neutral" });
  }

  return badges;
}

function hasTerminalPreviewState(card) {
  const diagnosticsStatus = typeof card?.previewDiagnostics?.finalPreviewStatus === "string"
    ? card.previewDiagnostics.finalPreviewStatus.trim().toLowerCase()
    : "";
  const status = typeof card?.status === "string" ? card.status.trim().toLowerCase() : "";
  const previewStatus = typeof card?.previewStatus === "string" ? card.previewStatus.trim().toLowerCase() : "";

  return ["ready", "fallback", "blocked", "error"].includes(status)
    || ["ready", "fallback", "blocked", "error"].includes(previewStatus)
    || ["ready", "fallback", "blocked", "error"].includes(diagnosticsStatus);
}

const VIDEO_PREVIEW_DEBUG_ENABLED = (
  String(import.meta.env.VITE_PREVIEW_DEBUG ?? "").trim() === "1"
  || (typeof window !== "undefined" && window.__AIRPASTE_PREVIEW_DEBUG === true)
);

function logVideoPreviewDebug(event, payload = {}) {
  if (!VIDEO_PREVIEW_DEBUG_ENABLED) {
    return;
  }

  console.debug(`[tile:video] ${event}`, payload);
}

function stopTileActionPointerEvent(event) {
  event.stopPropagation();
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

async function openTileLink({ card, onOpenLink, toast, fallbackMessage }) {
  try {
    await onOpenLink?.(card);
  } catch {
    toast("error", fallbackMessage);
  }
}

// The progressive blur over a cropped webclip's bottom edge: three strips
// over the bottom band, each drawing the page blurred more and faded in
// lower down (see .card__link-webclip-blur in styles.css). Plain `filter`
// blur -- never backdrop-filter inside a tile (it makes the whole canvas
// repaint on drag).
const WEBCLIP_BLUR_LAYERS = [1, 2, 3];
// How long the Open / Copy icons stay after the pointer leaves the tile.
const ACTION_ROW_LINGER_MS = 1600;

// A CSS url() for an image source, for the blur strips' background.
function toCssUrl(src) {
  return `url("${String(src).replace(/["\\]/g, "\\$&")}")`;
}

function LinkTile({
  card: committedCard,
  tileMeta: committedTileMeta,
  viewportZoom,
  onBeginDrag,
  onContextMenu,
  onHoverChange,
  onFocusIn,
  onFocusOut,
  onOpenLink,
  onPressStart,
  onMediaLoad,
  onRetry,
  renderHint,
}) {
  const { toast } = useToast();
  const { currentEditor, folderPath, setCanvasInteractionState } = useTileAppContext();
  // Cropping a webclip previews here and commits once on release.
  const { card, tileMeta, updateLive, commitLive } = useLiveTileGeometry(committedCard, committedTileMeta);
  const cropDragRef = useRef(null);
  const imageResizeRef = useRef(null);
  const [isImageResizing, setIsImageResizing] = useState(false);
  const [isCropping, setIsCropping] = useState(false);
  const [loadingGif] = useState(pickLoadingGif);
  const [hasImageError, setHasImageError] = useState(false);
  const [hasLoadedImage, setHasLoadedImage] = useState(false);
  const [loadedVideoAspectRatio, setLoadedVideoAspectRatio] = useState(null);
  const [videoImageIndex, setVideoImageIndex] = useState(0);
  const [webclipSrc, setWebclipSrc] = useState("");
  const isImageTile = card.contentKind === LINK_CONTENT_KIND_IMAGE;
  const isWebclipMode = !isImageTile && card.previewMode === "webclip" && Boolean(card.webclipImagePath);
  const isStickerTile = isImageTile && card.sourceType === "sticker";
  const isVideoCard = card.contentType === "video";
  const isMusicCard = card.previewKind === "music" && Boolean(card.image);
  const previewTier = renderHint?.previewTier ?? "original";
  const showDeveloperQaBadges = (
    isPreviewDebugModeEnabled()
    && isTestingTilesCanvasEditor(currentEditor)
    && !isImageTile
  );
  const previewDiagnosticBadges = useMemo(
    () => (showDeveloperQaBadges ? getPreviewDiagnosticBadges(card) : []),
    [card, showDeveloperQaBadges],
  );
  const videoRecipe = useMemo(() => getVideoTileRecipe(card.sourceType), [card.sourceType]);
  const videoDurationLabel = useMemo(() => formatVideoDuration(card.duration), [card.duration]);
  const isYouTubeVideoSource = card.sourceType === "youtube" || card.sourceType === "youtube-shorts";
  const isYouTubeVideoUrl = isYouTubeUrl(card.url);
  const isYouTubeLink = isYouTubeVideoSource || isYouTubeVideoUrl;
  const isTwitterLikeLink = isTwitterLikeSource(card);
  const isSimplifiedVideoLink = isVideoCard && (isYouTubeLink || isTwitterLikeLink);
  const videoAspectRatio = useMemo(
    () => resolveVideoAspectRatio(card, loadedVideoAspectRatio),
    [card, loadedVideoAspectRatio],
  );
  const { src: previewSource } = useTilePreviewSource({
    card,
    folderPath,
    previewTier,
    imageEnabled: renderHint?.imageEnabled !== false,
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio : 1,
  });
  const mediaSrc = isImageTile ? (previewSource || card.image) : previewSource;
  const videoCandidateUrls = useMemo(() => {
    if (!isVideoCard) {
      return [];
    }

    const diagnosticsCandidates = Array.isArray(card?.previewDiagnostics?.candidateImageUrls)
      ? card.previewDiagnostics.candidateImageUrls
      : [];
    const orderedCandidates = isYouTubeLink
      ? [...diagnosticsCandidates, card.image]
      : [card.image, ...diagnosticsCandidates];

    return [...new Set(
      orderedCandidates
        .filter((candidate) => typeof candidate === "string")
        .map((candidate) => candidate.trim())
        .filter((candidate) => candidate.length > 0),
    )];
  }, [card.image, card.previewDiagnostics?.candidateImageUrls, isVideoCard, isYouTubeLink]);
  const activeVideoImageSrc = isVideoCard
    ? (videoCandidateUrls[videoImageIndex] || mediaSrc)
    : mediaSrc;
  const shouldRenderImage = Boolean(activeVideoImageSrc) && !hasImageError && renderHint?.imageEnabled !== false;
  const isPreviewLoading = !isImageTile && card.status === "loading" && !hasTerminalPreviewState(card) && !shouldRenderImage;
  const isPreviewFallbackActive = !isImageTile && !shouldRenderImage && !isPreviewLoading;
  const shouldPreserveMediaAspect = shouldRenderImage
    && !isStickerTile
    && !isMusicCard
    && (isImageTile || isSimplifiedVideoLink || !isVideoCard);
  const shouldUseNaturalMediaLayout = shouldPreserveMediaAspect && !isImageTile;
  const previewFallbackReason = formatPreviewFallbackReason(card, hasImageError);
  const enableReveal = !isStickerTile && renderHint?.disableImageReveal !== true;
  const hasLinkUrl = typeof card.url === "string" && card.url.trim().length > 0;
  const linkTitle = card.title || formatShortUrl(card.url) || (isImageTile ? "Imported image" : "Untitled link");
  const linkDescription = typeof card.description === "string" ? card.description.trim() : "";
  const hasLinkDescription = linkDescription.length > 0;
  // Text over the tile: hovering shows the title; clicking (a single
  // selection) shows the title and the description. While a tile is being
  // dragged, and in a multi-selection, it shows neither. After a drag the
  // text stays away until the pointer leaves the tile or it is clicked
  // again, so dropping a tile doesn't pop its overlays back in.
  // Direct images never show a title: the image itself is the content.
  const isDragging = tileMeta?.isDragging === true;
  const isHovered = tileMeta?.isHovered === true;
  const isSingleSelected = (tileMeta?.isSelected === true || tileMeta?.interactionState === "selected")
    && tileMeta?.isMultiSelect !== true;
  const [isQuietAfterDrag, setIsQuietAfterDrag] = useState(false);

  if (isDragging && !isQuietAfterDrag) {
    setIsQuietAfterDrag(true);
  } else if (isQuietAfterDrag && !isDragging && !isHovered) {
    setIsQuietAfterDrag(false);
  }

  const isTextAllowed = !isDragging && !isQuietAfterDrag && tileMeta?.isMultiSelect !== true;
  const isTitleVisible = !isImageTile && !isPreviewFallbackActive;
  const isTitleShown = isTitleVisible && isTextAllowed && (isHovered || isSingleSelected);
  const isDescriptionVisible = isTextAllowed && isSingleSelected;
  const surfaceFrameClassName = [
    "card__surface-frame",
    "card__surface-frame--interactive",
    tileMeta?.isSelected ? "card__surface-frame--selected" : "",
    isStickerTile ? "card__surface-frame--sticker" : "",
    isMusicCard ? "card__surface-frame--music" : "",
    isPreviewFallbackActive ? "card__surface-frame--preview-fallback" : "",
    isVideoCard && !isSimplifiedVideoLink ? "card__surface-frame--video" : "",
    isVideoCard && !isSimplifiedVideoLink ? `card__surface-frame--video-${videoRecipe.key}` : "",
    tileMeta?.isMergeTarget ? "card__surface-frame--merge-target" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const surfaceGesture = useTileGesture({
    card,
    onDragStart: onBeginDrag,
    onPressStart: (...args) => {
      // A fresh click on a just-dropped tile brings its text back.
      setIsQuietAfterDrag(false);
      return onPressStart?.(...args);
    },
    onDoubleActivate: async () => {
      await openTileLink({
        card,
        onOpenLink,
        toast,
        fallbackMessage: "Could not open link",
      });
    },
  });

  // Webclip crop: the bottom handle drags the tile shorter (or back down to
  // the whole page). The image stays pinned to the top.
  const webclipFullHeight = isWebclipMode ? getWebclipFullHeight(card) : null;
  const isWebclipCropped = webclipFullHeight !== null && card.height < webclipFullHeight - 1;
  const showCropHandle = isWebclipMode
    && webclipFullHeight !== null
    && renderHint?.isStaticPreview !== true
    && ((isSingleSelected && !isDragging) || isCropping);

  const handleCropPointerDown = (event) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const zoom = Math.max(0.05, viewportZoom ?? 1);
    cropDragRef.current = {
      pointerId: event.pointerId,
      startClientY: event.clientY,
      startHeight: card.height,
      card,
    };
    setIsCropping(true);
    setCanvasInteractionState?.(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const handlePointerMove = (moveEvent) => {
      const state = cropDragRef.current;

      if (!state || state.pointerId !== moveEvent.pointerId) {
        return;
      }

      const deltaY = (moveEvent.clientY - state.startClientY) / zoom;
      const patch = getWebclipCropPatch(state.card, state.startHeight + deltaY);

      if (patch) {
        updateLive(patch);
      }
    };

    const finishCrop = (finishEvent) => {
      const state = cropDragRef.current;

      if (!state || (finishEvent?.pointerId !== undefined && state.pointerId !== finishEvent.pointerId)) {
        return;
      }

      cropDragRef.current = null;
      commitLive();
      setIsCropping(false);
      setCanvasInteractionState?.(false);
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("pointerup", finishCrop, true);
      window.removeEventListener("pointercancel", finishCrop, true);
      window.removeEventListener("blur", finishCrop);
    };

    window.addEventListener("pointermove", handlePointerMove, true);
    window.addEventListener("pointerup", finishCrop, true);
    window.addEventListener("pointercancel", finishCrop, true);
    window.addEventListener("blur", finishCrop);
  };

  // A pasted / dropped picture resizes from its frame handles, proportions
  // kept; the drag previews live and commits once on release.
  const showImageHandles = isImageTile
    && !isStickerTile
    && card.note?.open !== true
    && renderHint?.isStaticPreview !== true
    && ((isSingleSelected && !isDragging) || isImageResizing);

  const handleImageResizePointerDown = (handle, event) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const zoom = Math.max(0.05, viewportZoom ?? 1);
    const start = { x: card.x, y: card.y, width: card.width, height: card.height };
    const ratio = getImageTileRatio(card);
    imageResizeRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    setIsImageResizing(true);
    setCanvasInteractionState?.(true);

    const handleMove = (moveEvent) => {
      const state = imageResizeRef.current;

      if (!state || state.pointerId !== moveEvent.pointerId) {
        return;
      }

      updateLive(getImageResizeBox(
        start,
        handle,
        (moveEvent.clientX - state.clientX) / zoom,
        (moveEvent.clientY - state.clientY) / zoom,
        ratio,
      ));
    };

    const finish = (finishEvent) => {
      const state = imageResizeRef.current;

      if (!state || (finishEvent?.pointerId !== undefined && state.pointerId !== finishEvent.pointerId)) {
        return;
      }

      imageResizeRef.current = null;
      commitLive();
      setIsImageResizing(false);
      setCanvasInteractionState?.(false);
      window.removeEventListener("pointermove", handleMove, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
      window.removeEventListener("blur", finish);
    };

    window.addEventListener("pointermove", handleMove, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
    window.addEventListener("blur", finish);
  };

  const handleCopyLinkQuickAction = async () => {
    try {
      await copyTextToClipboard(card.url);
      toast("success", "Link copied");
    } catch {
      toast("error", "Could not copy link");
    }
  };

  useEffect(() => {
    setHasImageError(false);
    setHasLoadedImage(false);
    setLoadedVideoAspectRatio(null);
    setVideoImageIndex(0);
  }, [card.id, card.image, previewSource]);

  useEffect(() => {
    if (!card.webclipImagePath) {
      setWebclipSrc("");
      return undefined;
    }

    let cancelled = false;

    desktop.workspace.resolveAssetUrl(folderPath, card.webclipImagePath).then((resolvedUrl) => {
      if (!cancelled) {
        setWebclipSrc(resolvedUrl || "");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [card.webclipImagePath, folderPath]);

  useEffect(() => {
    if (!isVideoCard) {
      return;
    }

    logVideoPreviewDebug("candidates", {
      cardId: card.id,
      status: card.status,
      sourceType: card.sourceType,
      chosenIndex: videoImageIndex,
      candidateCount: videoCandidateUrls.length,
      candidates: videoCandidateUrls,
      diagnostics: card.previewDiagnostics?.trace?.slice(-4) ?? [],
    });
  }, [
    card.id,
    card.previewDiagnostics?.trace,
    card.sourceType,
    card.status,
    isVideoCard,
    videoCandidateUrls,
    videoImageIndex,
  ]);

  useEffect(() => {
    recordPreviewTierSelection(card.id, previewTier);
  }, [card.id, previewTier]);

  const handleMediaLoad = (event) => {
    setHasLoadedImage(true);

    const renderedWidth = event.currentTarget.clientWidth;
    const renderedHeight = event.currentTarget.clientHeight;
    const naturalWidth = event.currentTarget.naturalWidth;
    const naturalHeight = event.currentTarget.naturalHeight;
    const oversizeRatio = Math.max(
      naturalWidth / Math.max(1, renderedWidth || 1),
      naturalHeight / Math.max(1, renderedHeight || 1),
    );

    recordImageSample({
      cardId: card.id,
      cardType: card.type,
      naturalWidth,
      naturalHeight,
      renderedWidth,
      renderedHeight,
      oversizeRatio,
      src: activeVideoImageSrc,
    });

    if (isVideoCard && Number.isFinite(naturalWidth) && Number.isFinite(naturalHeight) && naturalWidth > 0 && naturalHeight > 0) {
      setLoadedVideoAspectRatio(naturalWidth / naturalHeight);
    }

    if (isVideoCard) {
      logVideoPreviewDebug("image-load", {
        cardId: card.id,
        imageIndex: videoImageIndex,
        src: activeVideoImageSrc,
        naturalWidth,
        naturalHeight,
      });
    }

    onMediaLoad?.(card, naturalWidth, naturalHeight);
  };

  const mediaMarkup = (
    <>
      {isStickerTile ? (
        <img
          className="card__image card__image--sticker"
          src={mediaSrc}
          alt={linkTitle}
          draggable={false}
          decoding="async"
          loading="eager"
          onLoad={handleMediaLoad}
        />
      ) : null}
      {isVideoCard && !isSimplifiedVideoLink ? (
        <div className={`card__video card__video--${videoRecipe.key}`}>
          <div className="card__video-media-region">
            <div
              className={`card__video-frame card__video-frame--${card.status}`}
              style={{ "--video-media-aspect": String(videoAspectRatio) }}
            >
              <div className="card__video-screen">
                {shouldRenderImage ? (
                  <TileImageReveal
                     className="card__image card__image--video"
                    src={activeVideoImageSrc}
                    alt={linkTitle}
                    enableReveal={enableReveal}
                    onError={() => {
                      logVideoPreviewDebug("image-error", {
                        cardId: card.id,
                        imageIndex: videoImageIndex,
                        currentSrc: activeVideoImageSrc,
                        hasLoadedImage,
                        candidateCount: videoCandidateUrls.length,
                      });
                      if (!hasLoadedImage && videoImageIndex < videoCandidateUrls.length - 1) {
                        setVideoImageIndex((currentIndex) => Math.min(currentIndex + 1, videoCandidateUrls.length - 1));
                        logVideoPreviewDebug("candidate-fallback", {
                          cardId: card.id,
                          fromIndex: videoImageIndex,
                          toIndex: Math.min(videoImageIndex + 1, videoCandidateUrls.length - 1),
                        });
                        return;
                      }

                      if (!hasLoadedImage) {
                        setHasImageError(true);
                        logVideoPreviewDebug("image-failed-terminal", {
                          cardId: card.id,
                          currentSrc: activeVideoImageSrc,
                          previewError: card.previewError,
                        });
                      }
                    }}
                    onLoad={handleMediaLoad}
                  />
                ) : isPreviewLoading ? (
                  <div className="card__video-loading" data-loading-gif={loadingGif} aria-hidden="true">
                    <div className="card__video-loading-bar card__video-loading-bar--one" />
                    <div className="card__video-loading-bar card__video-loading-bar--two" />
                    <div className="card__video-loading-bar card__video-loading-bar--three" />
                  </div>
                ) : (
                  <div className="card__video-placeholder">
                    <p className="card__video-placeholder-subtitle">
                      {previewFallbackReason || formatShortUrl(card.url) || videoRecipe.badge}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="card__video-meta">
            <div className="card__video-badge-row">
              <span className="card__video-badge">{videoRecipe.badge}</span>
              {videoDurationLabel ? <span className="card__video-duration">{videoDurationLabel}</span> : null}
            </div>
            <p className="card__video-subtitle">
              {card.channelName || card.author || card.siteName || formatShortUrl(card.url)}
            </p>
          </div>
        </div>
      ) : isMusicCard ? (
        <div className="card__record-shell">
          <div className="card__record-disc" aria-hidden="true" />
          <div className="card__record-sleeve">
            {shouldRenderImage ? (
              <TileImageReveal
                className="card__image card__image--music"
                src={mediaSrc}
                alt={linkTitle}
                enableReveal={enableReveal}
                onError={() => {
                  if (!hasLoadedImage) {
                    setHasImageError(true);
                  }
                }}
                onLoad={handleMediaLoad}
              />
            ) : (
              <div className="card__placeholder card__placeholder--simplified">
                <p className="card__placeholder-subtitle">
                  {previewFallbackReason || formatShortUrl(card.url)}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : shouldRenderImage && !isStickerTile ? (
        <TileImageReveal
          className={`card__image${shouldUseNaturalMediaLayout ? " card__image--natural" : ""}${shouldPreserveMediaAspect && !shouldUseNaturalMediaLayout ? " card__image--contain" : ""}${isStickerTile ? " card__image--sticker" : ""}`}
          wrapperClassName={shouldUseNaturalMediaLayout ? "card__image-reveal--natural" : ""}
          src={isSimplifiedVideoLink ? activeVideoImageSrc : mediaSrc}
          alt={linkTitle}
          enableReveal={enableReveal}
          onError={() => {
            if (!hasLoadedImage) {
              setHasImageError(true);
            }
          }}
          onLoad={handleMediaLoad}
        />
      ) : isPreviewLoading ? (
        <div className="card__link-loading" data-loading-gif={loadingGif} aria-hidden="true">
          <p className="card__link-loading-label">Preview loading</p>
        </div>
      ) : (
        <FailedLinkPreview
          url={card.url}
          reason={getFailedPreviewReason(card, {
            hasImageError,
            isOnline: typeof navigator === "undefined" || navigator.onLine !== false,
          })}
          onOpen={() => void openTileLink({
            card,
            onOpenLink,
            toast,
            fallbackMessage: "Could not open link",
          })}
        />
      )}
    </>
  );
  const canRetryPreview = !isImageTile && shouldRecoverLinkPreviewCard(card);
  // The Open / Copy icons stay up for a moment after the pointer leaves, so
  // the cursor can cross the gap to them without them vanishing.
  const isActionRowActive = tileMeta?.isSelected === true || tileMeta?.isHovered === true;
  const [isActionRowLingering, setActionRowLingering] = useState(false);
  useEffect(() => {
    if (isActionRowActive) {
      setActionRowLingering(true);
      return undefined;
    }

    const timer = window.setTimeout(() => setActionRowLingering(false), ACTION_ROW_LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [isActionRowActive]);
  // Only for one selected tile that has something to offer: in a
  // multi-selection every selected link tile used to render the bar (an
  // image tile's was empty), and the bars' blurs made Chrome rebuild huge
  // layers on every frame of a group drag, blanking parts of the window.
  const showActionRow = (tileMeta?.isSelected || tileMeta?.isHovered || isActionRowLingering)
    && tileMeta?.isMultiSelect !== true
    && !tileMeta?.isDragging
    && (hasLinkUrl || canRetryPreview);
  // Icon-only, floating above the tile's top-right corner (outside it).
  const actionStrip = showActionRow ? (
    <div
      className="card__quick-actions card__quick-actions--outside"
      data-canvas-text-action-root="true"
      onPointerDown={stopTileActionPointerEvent}
    >
      {hasLinkUrl ? (
        <>
          <button
            type="button"
            className="card__quick-action card__quick-action--icon"
            aria-label="Open link"
            title="Open"
            onClick={() => void openTileLink({
              card,
              onOpenLink,
              toast,
              fallbackMessage: "Could not open link",
            })}
          >
            <ExternalLink size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="card__quick-action card__quick-action--icon"
            aria-label="Copy link"
            title="Copy"
            onClick={() => void handleCopyLinkQuickAction()}
          >
            <Copy size={15} aria-hidden="true" />
          </button>
        </>
      ) : null}
      {canRetryPreview ? (
        <button
          type="button"
          className="card__quick-action card__quick-action--icon"
          aria-label="Retry preview"
          title="Retry"
          disabled={!canRefreshLinkPreviewCard(card)}
          onClick={() => onRetry?.(card)}
        >
          <RefreshCw size={15} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <TileShell
      card={card}
      renderHint={renderHint}
      tileMeta={{ ...tileMeta, isMusic: isMusicCard }}
      className={`${isMusicCard ? "card--music " : ""}${isStickerTile ? "card--sticker" : ""}`.trim()}
      actionStrip={actionStrip}
      toolbar={renderHint?.showToolbar === false || isStickerTile || previewDiagnosticBadges.length === 0 ? null : (
        <div className="card__toolbar" {...surfaceGesture}>
          {previewDiagnosticBadges.length > 0 ? (
            <div className="card__debug-badges" aria-label="Preview diagnostics badges">
              {previewDiagnosticBadges.map((badge) => (
                <span
                  key={`${card.id}-${badge.key}`}
                  className={`card__debug-badge card__debug-badge--${badge.tone}`}
                >
                  {badge.label}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )}
      onContextMenu={onContextMenu}
      onHoverChange={onHoverChange}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
    >
      <div className="card__content">
        <div className={surfaceFrameClassName} {...surfaceGesture}>
          {isWebclipMode ? (
            <div
              className={`card__surface card__surface--link card__surface--link-webclip${isWebclipCropped ? " card__surface--link-webclip-cropped" : ""}`}
              aria-label={linkTitle}
              style={webclipFullHeight !== null ? {
                "--webclip-full-height": `${webclipFullHeight}px`,
                "--webclip-crop-height": `${card.height}px`,
                ...(webclipSrc ? { "--webclip-src": toCssUrl(webclipSrc) } : null),
              } : undefined}
            >
              {webclipSrc ? (
                <img
                  className="card__link-webclip-image"
                  src={webclipSrc}
                  alt={linkTitle}
                  draggable={false}
                />
              ) : null}
              {webclipSrc && isWebclipCropped ? (
                <div className="card__link-webclip-blur" aria-hidden="true">
                  {WEBCLIP_BLUR_LAYERS.map((layer) => (
                    <div key={layer} className={`card__link-webclip-blur-layer card__link-webclip-blur-layer--${layer}`} />
                  ))}
                </div>
              ) : null}
              {webclipSrc ? null : (
                <div className="card__link-webclip-loading" aria-hidden="true">
                  <div className="card__link-loading-ring card__link-loading-ring--outer" />
                  <div className="card__link-loading-ring card__link-loading-ring--middle" />
                  <div className="card__link-loading-ring card__link-loading-ring--inner" />
                  <p className="card__link-loading-label">Loading webclip</p>
                </div>
              )}
            </div>
          ) : isImageTile ? (
            <div
              className={`card__surface card__surface--link${shouldUseNaturalMediaLayout ? " card__surface--link-natural" : ""}${shouldPreserveMediaAspect && !shouldUseNaturalMediaLayout ? " card__surface--link-transparent" : ""}${isMusicCard ? " card__surface--music" : ""}${isStickerTile ? " card__surface--sticker" : ""}`}
              aria-label={linkTitle}
            >
              {mediaMarkup}
            </div>
          ) : (
            <div
              className={`card__surface card__surface--link${shouldUseNaturalMediaLayout ? " card__surface--link-natural" : ""}${shouldPreserveMediaAspect && !shouldUseNaturalMediaLayout ? " card__surface--link-transparent" : ""}${isMusicCard ? " card__surface--music" : ""}${isVideoCard && !isSimplifiedVideoLink ? " card__surface--video" : ""}${isSimplifiedVideoLink ? " card__surface--link-plain" : ""}${isStickerTile ? " card__surface--sticker" : ""}${isPreviewFallbackActive ? " card__surface--preview-fallback" : ""}`}
              aria-label={linkTitle}
            >
              {mediaMarkup}
            </div>
          )}

          {showImageHandles ? <span className="ap-resize-frame" aria-hidden="true" /> : null}
          {showImageHandles ? IMAGE_RESIZE_HANDLES.map((handle) => (
            <span
              key={handle.key}
              className={`ap-resize-handle ap-resize-handle--${handle.key}`}
              aria-hidden="true"
              onPointerDown={(event) => handleImageResizePointerDown(handle, event)}
            />
          )) : null}

          {showCropHandle ? (
            <div
              className={`card__webclip-crop-handle${isCropping ? " card__webclip-crop-handle--active" : ""}`}
              role="separator"
              aria-orientation="horizontal"
              aria-label="Crop webclip"
              onPointerDown={handleCropPointerDown}
            />
          ) : null}

          {isTitleVisible ? (
            <div className="card__link-float-overlay" aria-hidden="true">
              <div className={`card__link-float-overlay__title ${isTitleShown ? "card__link-float-overlay__title--shown" : "card__link-float-overlay__title--hidden"}`}>{linkTitle}</div>
            </div>
          ) : null}

          {hasLinkDescription ? (
            <div
              className={`card__link-desc${isDescriptionVisible ? " card__link-desc--visible" : ""}`}
              aria-label={`Description for ${linkTitle}`}
              style={isDescriptionVisible ? {
                opacity: 1,
                visibility: "visible",
                transform: "translateY(0px)",
              } : undefined}
            >
              <p className="card__link-desc__text">{linkDescription}</p>
            </div>
          ) : null}
        </div>

        {!isImageTile && !isPreviewFallbackActive && shouldRecoverLinkPreviewCard(card) ? (
          <button
            className="card__retry"
            type="button"
            disabled={!canRefreshLinkPreviewCard(card)}
            onClick={() => onRetry(card)}
          >
            <RefreshCw size={14} aria-hidden="true" /> Retry preview
          </button>
        ) : null}
      </div>
    </TileShell>
  );
}

export default memo(LinkTile);
