import { useEffect, useMemo, useRef, useState } from "react";
import { AppButton } from "./ui/app";
import { Focus, Maximize, ZoomIn, ZoomOut } from "./ui/icons";
import {
  formatZoomPercentLabel,
  zoomPercentToScale,
  ZOOM_STOPS,
} from "../systems/canvas/canvasMath";

function normalizeZoomPercent(value) {
  const numericValue = Number.parseFloat(String(value).replace(/[^\d.]/g, ""));
  return zoomPercentToScale(numericValue);
}

export default function CanvasZoomMenu({
  zoom,
  canFitAll,
  canFitSelection,
  onZoomIn,
  onZoomOut,
  onZoomToFitAll,
  onZoomToFitSelection,
  onSetZoom,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [inputValue, setInputValue] = useState(formatZoomPercentLabel(zoom));
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const zoomLabel = useMemo(() => formatZoomPercentLabel(zoom), [zoom]);

  useEffect(() => {
    setInputValue(formatZoomPercentLabel(zoom));
  }, [zoom]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function handlePointerDown(event) {
      if (rootRef.current?.contains(event.target)) {
        return;
      }

      setIsOpen(false);
    }

    function handleEscape(event) {
      if (event.key !== "Escape") {
        return;
      }

      setIsOpen(false);
    }

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [isOpen]);

  function commitInputValue() {
    const nextZoom = normalizeZoomPercent(inputValue);

    if (nextZoom) {
      onSetZoom(nextZoom);
    }

    setInputValue(formatZoomPercentLabel(nextZoom ?? zoom));
  }

  function runMenuAction(action) {
    action?.();
    setIsOpen(false);
  }

  return (
    <div ref={rootRef} className="zoom-menu">
      <AppButton tone="unstyled"
        className={`zoom-menu__trigger${isOpen ? " zoom-menu__trigger--open" : ""}`}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((currentValue) => !currentValue)}
      >
        <span>{zoomLabel}</span>
        <span className="zoom-menu__caret" aria-hidden="true">⌄</span>
      </AppButton>

      {isOpen ? (
        <div className="zoom-menu__panel" role="menu" onPointerDown={(event) => event.stopPropagation()}>
          <div className="zoom-menu__section">
            <input
              ref={inputRef}
              className="zoom-menu__input"
              type="text"
              value={inputValue}
              aria-label="Zoom percentage"
              onChange={(event) => setInputValue(event.target.value)}
              onBlur={commitInputValue}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitInputValue();
                  setIsOpen(false);
                }
              }}
            />
          </div>

          <div className="zoom-menu__section">
            <AppButton tone="unstyled" className="zoom-menu__action" type="button" onClick={() => runMenuAction(onZoomIn)}>
              <ZoomIn className="zoom-menu__action-icon" size={16} aria-hidden="true" />
              <span className="zoom-menu__action-label">Zoom in</span>
              <kbd>Ctrl++</kbd>
            </AppButton>
            <AppButton tone="unstyled" className="zoom-menu__action" type="button" onClick={() => runMenuAction(onZoomOut)}>
              <ZoomOut className="zoom-menu__action-icon" size={16} aria-hidden="true" />
              <span className="zoom-menu__action-label">Zoom out</span>
              <kbd>Ctrl+-</kbd>
            </AppButton>
            <AppButton tone="unstyled" className="zoom-menu__action" type="button" onClick={() => runMenuAction(onZoomToFitAll)} disabled={!canFitAll}>
              <Maximize className="zoom-menu__action-icon" size={16} aria-hidden="true" />
              <span className="zoom-menu__action-label">Zoom to fit</span>
              <kbd>Shift+1</kbd>
            </AppButton>
            <AppButton tone="unstyled" className="zoom-menu__action" type="button" onClick={() => runMenuAction(onZoomToFitSelection)} disabled={!canFitSelection}>
              <Focus className="zoom-menu__action-icon" size={16} aria-hidden="true" />
              <span className="zoom-menu__action-label">Zoom to selection</span>
            </AppButton>
          </div>

          <div className="zoom-menu__section">
            {ZOOM_STOPS.map((stop) => {
              const percent = Math.round(stop * 100);

              return (
              <AppButton tone="unstyled"
                key={stop}
                className="zoom-menu__action"
                type="button"
                onClick={() => runMenuAction(() => onSetZoom(stop))}
              >
                <span>{`Zoom to ${percent}%`}</span>
                {percent === 100 ? <kbd>Ctrl+0</kbd> : <span />}
              </AppButton>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

