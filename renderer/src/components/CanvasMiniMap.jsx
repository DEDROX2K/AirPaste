import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Map as MapIcon, Palette } from "./ui/icons";
import { ThemePickerPopover } from "./home/ThemePicker";

const MINIMAP_WIDTH = 180;
const MINIMAP_HEIGHT = 120;
const MINIMAP_PADDING = 16;
const WORLD_PADDING_MIN = 120;
const WORLD_PADDING_RATIO = 0.08;
const MIN_VIEWPORT_SIZE = 10;

function isFiniteRectTile(tile) {
  return Number.isFinite(tile?.x)
    && Number.isFinite(tile?.y)
    && Number.isFinite(tile?.width)
    && Number.isFinite(tile?.height);
}

function buildWorldBounds(tiles) {
  if (!tiles.length) {
    return null;
  }

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  tiles.forEach((tile) => {
    left = Math.min(left, tile.x);
    top = Math.min(top, tile.y);
    right = Math.max(right, tile.x + Math.max(1, tile.width));
    bottom = Math.max(bottom, tile.y + Math.max(1, tile.height));
  });

  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const paddingX = Math.max(WORLD_PADDING_MIN, width * WORLD_PADDING_RATIO);
  const paddingY = Math.max(WORLD_PADDING_MIN, height * WORLD_PADDING_RATIO);

  return {
    left: left - paddingX,
    top: top - paddingY,
    width: width + paddingX * 2,
    height: height + paddingY * 2,
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Theme, under the map button in the canvas's top-right stack (on Home it
// stays in the title bar).
function CanvasThemeButton() {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={`canvas-minimap__toggle canvas-minimap__theme${open ? " is-active" : ""}`}
        onClick={() => setOpen((current) => !current)}
        title="Theme"
        aria-label="Theme"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <Palette size={16} aria-hidden="true" />
      </button>
      <ThemePickerPopover anchorRef={anchorRef} open={open} onClose={close} placement="left" />
    </>
  );
}

export default function CanvasMiniMap({ canvas, tiles, hidden = false, showTheme = false }) {
  const panelRef = useRef(null);
  const draggingRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  const [viewport, setViewport] = useState(() => canvas.getViewportSnapshot());
  const [containerRect, setContainerRect] = useState(() => canvas.getContainerRectSnapshot());

  // Follow the camera only while the map is open: closed, every pan or
  // zoom frame re-rendered it and re-projected every tile for nothing.
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    setViewport(canvas.getViewportSnapshot());
    return canvas.subscribeViewportTransform((nextViewport) => {
      setViewport(nextViewport);
    });
  }, [canvas, isOpen]);

  useEffect(() => {
    const nextRect = canvas.getContainerRectSnapshot();
    setContainerRect((currentRect) => {
      if (
        currentRect?.width === nextRect?.width
        && currentRect?.height === nextRect?.height
        && currentRect?.left === nextRect?.left
        && currentRect?.top === nextRect?.top
      ) {
        return currentRect;
      }

      return nextRect;
    });
  }, [canvas, viewport]);

  useEffect(() => {
    function updateContainerRect() {
      setContainerRect(canvas.getContainerRectSnapshot());
    }

    updateContainerRect();
    window.addEventListener("resize", updateContainerRect);
    // Any scroll anywhere (inside a tile too) re-measured: only needed
    // while the map is showing.
    if (isOpen) {
      window.addEventListener("scroll", updateContainerRect, true);
    }

    return () => {
      window.removeEventListener("resize", updateContainerRect);
      window.removeEventListener("scroll", updateContainerRect, true);
    };
  }, [canvas, isOpen]);

  const tileRects = useMemo(() => tiles.filter(isFiniteRectTile), [tiles]);
  const worldBounds = useMemo(() => buildWorldBounds(tileRects), [tileRects]);

  const mapState = useMemo(() => {
    if (!worldBounds || !containerRect) {
      return null;
    }

    const innerWidth = MINIMAP_WIDTH - MINIMAP_PADDING * 2;
    const innerHeight = MINIMAP_HEIGHT - MINIMAP_PADDING * 2;
    const scale = Math.min(
      innerWidth / Math.max(1, worldBounds.width),
      innerHeight / Math.max(1, worldBounds.height),
    );
    const contentWidth = worldBounds.width * scale;
    const contentHeight = worldBounds.height * scale;
    const offsetX = (MINIMAP_WIDTH - contentWidth) / 2;
    const offsetY = (MINIMAP_HEIGHT - contentHeight) / 2;

    const projectX = (worldX) => offsetX + (worldX - worldBounds.left) * scale;
    const projectY = (worldY) => offsetY + (worldY - worldBounds.top) * scale;

    const visibleLeft = (-viewport.x) / viewport.zoom;
    const visibleTop = (-viewport.y) / viewport.zoom;
    const visibleWidth = containerRect.width / viewport.zoom;
    const visibleHeight = containerRect.height / viewport.zoom;

    return {
      tiles: tileRects.map((tile) => ({
        id: tile.id,
        x: projectX(tile.x),
        y: projectY(tile.y),
        width: Math.max(2, tile.width * scale),
        height: Math.max(2, tile.height * scale),
      })),
      viewportRect: {
        x: projectX(visibleLeft),
        y: projectY(visibleTop),
        width: Math.max(MIN_VIEWPORT_SIZE, visibleWidth * scale),
        height: Math.max(MIN_VIEWPORT_SIZE, visibleHeight * scale),
      },
      projectBack(clientX, clientY, panelRect) {
        const x = clamp(clientX - panelRect.left, 0, MINIMAP_WIDTH);
        const y = clamp(clientY - panelRect.top, 0, MINIMAP_HEIGHT);
        return {
          x: worldBounds.left + ((x - offsetX) / scale),
          y: worldBounds.top + ((y - offsetY) / scale),
        };
      },
    };
  }, [containerRect, tileRects, viewport, worldBounds]);

  const panToMinimapPoint = useCallback((clientX, clientY) => {
    if (!mapState || !panelRef.current) {
      return;
    }

    const panelRect = panelRef.current.getBoundingClientRect();
    const worldPoint = mapState.projectBack(clientX, clientY, panelRect);
    canvas.centerOnWorldPoint(worldPoint);
  }, [canvas, mapState]);

  const stopDragging = useCallback(() => {
    draggingRef.current = false;
  }, []);

  const handlePointerDown = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    panToMinimapPoint(event.clientX, event.clientY);
  }, [panToMinimapPoint]);

  const handlePointerMove = useCallback((event) => {
    if (!draggingRef.current) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    panToMinimapPoint(event.clientX, event.clientY);
  }, [panToMinimapPoint]);

  const handlePointerUp = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = false;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }, []);

  useEffect(() => {
    window.addEventListener("pointerup", stopDragging, true);
    window.addEventListener("pointercancel", stopDragging, true);
    window.addEventListener("blur", stopDragging);

    return () => {
      window.removeEventListener("pointerup", stopDragging, true);
      window.removeEventListener("pointercancel", stopDragging, true);
      window.removeEventListener("blur", stopDragging);
    };
  }, [stopDragging]);

  const showMap = !hidden && Boolean(mapState) && tileRects.length > 0;

  if (!showMap && !showTheme) {
    return null;
  }

  return (
    <div className="canvas-minimap">
      {showMap ? (
      <button
        type="button"
        className={`canvas-minimap__toggle${isOpen ? " is-active" : ""}`}
        onClick={() => setIsOpen((current) => !current)}
        aria-label={isOpen ? "Hide minimap" : "Show minimap"}
        title={isOpen ? "Hide minimap" : "Show minimap"}
      >
        <MapIcon size={16} aria-hidden="true" />
      </button>
      ) : null}
      {showTheme ? <CanvasThemeButton /> : null}
      {/* The performance toggle (CanvasPerformanceOverlay) portals in here. */}
      {showTheme ? <div className="canvas-minimap__perf-slot" data-perf-slot /> : null}
      {showMap && isOpen ? (
      <div
        ref={panelRef}
        aria-hidden="true"
        className="canvas-minimap__panel"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <svg
          className="canvas-minimap__svg"
          width={MINIMAP_WIDTH}
          height={MINIMAP_HEIGHT}
          viewBox={`0 0 ${MINIMAP_WIDTH} ${MINIMAP_HEIGHT}`}
          role="presentation"
        >
          {mapState.tiles.map((tile) => (
            <rect
              key={tile.id}
              className="canvas-minimap__tile"
              x={tile.x}
              y={tile.y}
              width={tile.width}
              height={tile.height}
              rx="2.5"
              ry="2.5"
            />
          ))}
          <rect
            className="canvas-minimap__viewport"
            x={mapState.viewportRect.x}
            y={mapState.viewportRect.y}
            width={mapState.viewportRect.width}
            height={mapState.viewportRect.height}
            rx="4"
            ry="4"
          />
        </svg>
      </div>
      ) : null}
    </div>
  );
}
