import { memo, useCallback, useEffect, useRef, useState } from "react";
import { desktop } from "../../lib/desktop";
import { useTileAppContext } from "../../context/TileAppContext";
import { useLiveTileGeometry } from "../../systems/interactions/useLiveTileGeometry";
import { useTileGesture } from "../../systems/interactions/useTileGesture";
import {
  clampVideoTileWidth,
  formatVideoTime,
  getVideoTileHeight,
  normalizeVideoAspectRatio,
} from "../../tiles/file/videoFile";
import { Fullscreen, Pause, Play, VolumeOff, VolumeOn } from "../ui/icons";
import TileShell from "./TileShell";
import "./VideoTile.css";

// An imported video file, played in place. At rest: the first frame and a
// play button. Clicking the play button (or a selected tile) plays; while
// playing, a slim bar at the bottom has play/pause, a scrubber, the time,
// mute and fullscreen. The tile takes the video's own proportions; corner
// handles resize it with those proportions kept.

const RESIZE_HANDLES = [
  { key: "nw", dirX: -1, dirY: -1 },
  { key: "ne", dirX: 1, dirY: -1 },
  { key: "sw", dirX: -1, dirY: 1 },
  { key: "se", dirX: 1, dirY: 1 },
  { key: "w", dirX: -1, dirY: 0 },
  { key: "e", dirX: 1, dirY: 0 },
];

// Controls own their presses: no tile drag, no selection change.
function stopPointer(event) {
  event.stopPropagation();
}

function VideoTile({
  card: committedCard,
  tileMeta: committedTileMeta,
  onBeginDrag,
  onContextMenu,
  onHoverChange,
  onFocusIn,
  onFocusOut,
  onPressStart,
  renderHint,
}) {
  const { card, tileMeta, updateLive, commitLive } = useLiveTileGeometry(committedCard, committedTileMeta);
  const { folderPath, setCanvasInteractionState, updateExistingCard } = useTileAppContext();
  const videoRef = useRef(null);
  const rootRef = useRef(null);
  const fillRef = useRef(null);
  const wasSelectedAtPressRef = useRef(false);
  const [src, setSrc] = useState("");
  const [isPlaying, setPlaying] = useState(false);
  const [hasStarted, setStarted] = useState(false);
  const [isMuted, setMuted] = useState(false);
  const [time, setTime] = useState({ current: 0, duration: 0 });
  const [loadError, setLoadError] = useState(false);
  const [isResizing, setResizing] = useState(false);
  const width = clampVideoTileWidth(card.width);
  const aspectRatio = normalizeVideoAspectRatio(card.videoAspectRatio);
  const fileName = card.title || card.file?.fileName || "Video";
  const relativePath = card.file?.relativePath ?? "";
  const isStaticPreview = renderHint?.isStaticPreview === true;
  const showHandles = tileMeta?.isSelected === true && !tileMeta?.isDragging && !isStaticPreview;

  // The file's app URL (airpaste-asset://), streamed from disk.
  useEffect(() => {
    let cancelled = false;
    setLoadError(false);

    if (!folderPath || !relativePath) {
      setSrc("");
      return undefined;
    }

    Promise.resolve(desktop.workspace.resolveAssetUrl(folderPath, relativePath, { previewTier: "original" }))
      .then((url) => {
        if (!cancelled) {
          setSrc(url || "");
          setLoadError(!url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [folderPath, relativePath]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;

    if (!video || loadError) {
      return;
    }

    if (video.paused || video.ended) {
      void video.play().catch(() => setLoadError(true));
    } else {
      video.pause();
    }
  }, [loadError]);

  const gesture = useTileGesture({
    card,
    onDragStart: onBeginDrag,
    onPressStart: (pressedCard, event) => {
      wasSelectedAtPressRef.current = tileMeta?.isSelected === true;
      return onPressStart?.(pressedCard, event);
    },
    // The first click selects; a click on the selected tile plays/pauses
    // (so a double-click on a resting tile starts it).
    onActivate: () => {
      if (wasSelectedAtPressRef.current && !isStaticPreview) {
        togglePlay();
      }
    },
  });

  // The progress fill follows the video every frame while it plays; React
  // state (the time label) only updates on timeupdate.
  useEffect(() => {
    if (!isPlaying) {
      return undefined;
    }

    let frame = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video && fillRef.current && video.duration > 0) {
        fillRef.current.style.transform = `scaleX(${video.currentTime / video.duration})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying]);

  const syncTime = () => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    setTime({ current: video.currentTime, duration: Number.isFinite(video.duration) ? video.duration : 0 });
    if (fillRef.current && video.duration > 0) {
      fillRef.current.style.transform = `scaleX(${video.currentTime / video.duration})`;
    }
  };

  // The tile takes the video's proportions once they're known.
  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    syncTime();

    if (!video?.videoWidth || !video.videoHeight || isStaticPreview) {
      return;
    }

    const nextRatio = normalizeVideoAspectRatio(video.videoWidth / video.videoHeight);
    if (nextRatio && (!aspectRatio || Math.abs(nextRatio - aspectRatio) > 0.005)) {
      updateExistingCard(card.id, {
        videoAspectRatio: nextRatio,
        height: getVideoTileHeight(width, nextRatio),
      });
    }
  };

  // Scrubbing: press on the track, drag to seek.
  const handleScrubPointerDown = (event) => {
    event.stopPropagation();
    event.preventDefault();
    const video = videoRef.current;
    const track = event.currentTarget;

    if (!video || !(video.duration > 0)) {
      return;
    }

    const seek = (clientX) => {
      const rect = track.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      video.currentTime = ratio * video.duration;
      syncTime();
    };

    track.setPointerCapture(event.pointerId);
    seek(event.clientX);
    const handleMove = (moveEvent) => seek(moveEvent.clientX);
    const handleUp = () => {
      track.removeEventListener("pointermove", handleMove);
      track.removeEventListener("pointerup", handleUp);
      track.removeEventListener("pointercancel", handleUp);
    };
    track.addEventListener("pointermove", handleMove);
    track.addEventListener("pointerup", handleUp);
    track.addEventListener("pointercancel", handleUp);
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (video) {
      video.muted = !video.muted;
      setMuted(video.muted);
    }
  };

  const openFullscreen = () => {
    void videoRef.current?.requestFullscreen?.().catch(() => {});
  };

  // Corner handles resize with the video's proportions kept.
  const handleResizePointerDown = (handle, event) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const height = getVideoTileHeight(width, aspectRatio);
    const zoom = Math.max(0.1, (rootRef.current?.getBoundingClientRect().width ?? width) / width);
    const start = { x: card.x, y: card.y, width, height, clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId };
    const ratio = start.height / start.width;
    setCanvasInteractionState?.(true);
    setResizing(true);

    const handleMove = (moveEvent) => {
      if (moveEvent.pointerId !== start.pointerId) {
        return;
      }

      const dx = (moveEvent.clientX - start.clientX) / zoom;
      const dy = (moveEvent.clientY - start.clientY) / zoom;
      const nextWidth = clampVideoTileWidth(start.width + ((handle.dirX * dx) + (handle.dirY * dy / ratio)) / (handle.dirY ? 2 : 1));
      const nextHeight = getVideoTileHeight(nextWidth, aspectRatio);
      updateLive({
        width: nextWidth,
        height: nextHeight,
        x: handle.dirX < 0 ? start.x - (nextWidth - start.width) : start.x,
        // A side handle keeps the tile centred vertically.
        y: handle.dirY < 0 ? start.y - (nextHeight - start.height)
          : handle.dirY === 0 ? Math.round(start.y - ((nextHeight - start.height) / 2)) : start.y,
      });
    };

    const finish = (finishEvent) => {
      if (finishEvent && finishEvent.pointerId !== undefined && finishEvent.pointerId !== start.pointerId) {
        return;
      }

      setResizing(false);
      commitLive();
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

  // A small tile gets smaller controls (canvas px, before zoom).
  const isCompact = width < 300;

  return (
    <TileShell
      card={card}
      tileMeta={tileMeta}
      className="card--video"
      renderHint={renderHint}
      onContextMenu={onContextMenu}
      onHoverChange={onHoverChange}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
    >
      <article
        ref={rootRef}
        className={[
          "video-tile",
          isPlaying ? "video-tile--playing" : "",
          hasStarted ? "video-tile--started" : "",
          isCompact ? "video-tile--compact" : "",
          isResizing ? "video-tile--resizing" : "",
        ].filter(Boolean).join(" ")}
        aria-label={`Video: ${fileName}`}
        {...gesture}
      >
        {src && !loadError ? (
          <video
            ref={videoRef}
            className="video-tile__video"
            // #t= shows the first frame as the poster without playing.
            src={`${src}#t=0.001`}
            preload="metadata"
            playsInline
            disablePictureInPicture
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={syncTime}
            onPlay={() => {
              setStarted(true);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
            onError={() => setLoadError(true)}
          />
        ) : null}

        {loadError ? (
          <div className="video-tile__error">
            <span>Can’t play this video</span>
            <small>{fileName}</small>
          </div>
        ) : null}

        {!isPlaying && !loadError && !isStaticPreview ? (
          <button
            type="button"
            className="video-tile__play"
            aria-label="Play"
            onPointerDown={stopPointer}
            onDoubleClick={stopPointer}
            onClick={togglePlay}
          >
            <Play size={34} />
          </button>
        ) : null}

        {!hasStarted && !loadError && time.duration > 0 ? (
          <span className="video-tile__badge">{formatVideoTime(time.duration)}</span>
        ) : null}

        {hasStarted && !loadError && !isStaticPreview ? (
          <div
            className="video-tile__bar"
            onPointerDown={stopPointer}
            onDoubleClick={stopPointer}
          >
            <button type="button" className="video-tile__button" aria-label={isPlaying ? "Pause" : "Play"} onClick={togglePlay}>
              {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <div
              className="video-tile__track"
              role="slider"
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={Math.round(time.duration)}
              aria-valuenow={Math.round(time.current)}
              onPointerDown={handleScrubPointerDown}
            >
              <span ref={fillRef} className="video-tile__fill" />
            </div>
            <span className="video-tile__time">
              {formatVideoTime(time.current)}
              {isCompact ? null : <> / {formatVideoTime(time.duration)}</>}
            </span>
            <button type="button" className="video-tile__button" aria-label={isMuted ? "Unmute" : "Mute"} onClick={toggleMute}>
              {isMuted ? <VolumeOff size={18} /> : <VolumeOn size={18} />}
            </button>
            {isCompact ? null : (
              <button type="button" className="video-tile__button" aria-label="Fullscreen" onClick={openFullscreen}>
                <Fullscreen size={18} />
              </button>
            )}
          </div>
        ) : null}

        {showHandles ? <span className="ap-resize-frame" aria-hidden="true" /> : null}
        {showHandles ? RESIZE_HANDLES.map((handle) => (
          <span
            key={handle.key}
            className={`video-tile__handle video-tile__handle--${handle.key} ap-resize-handle ap-resize-handle--${handle.key}`}
            aria-hidden="true"
            onPointerDown={(event) => handleResizePointerDown(handle, event)}
          />
        )) : null}
      </article>
    </TileShell>
  );
}

export default memo(VideoTile);
