import { memo, useEffect, useRef, useState } from "react";

import { desktop } from "../../lib/desktop";
import { useTileAppContext } from "../../context/TileAppContext";
import { useLiveTileGeometry } from "../../systems/interactions/useLiveTileGeometry";
import { useTileGesture } from "../../systems/interactions/useTileGesture";
import {
  clampPdfTileWidth,
  getPdfPageHeight,
  getPdfPageWidth,
  getPdfPreviewHeight,
  getPdfTileHeight,
  normalizePdfPageAspects,
} from "../../tiles/file/pdfFile";
import { CollapseLine, ExpandLine, HdLine, ImageDownLine } from "../ui/icons";
import { openPdf } from "./pdfDocument";
import PdfPageCanvas from "./PdfPageCanvas";
import TileShell from "./TileShell";
import "./PdfTile.css";

// An imported PDF. Minimized (the default): a white title pill with an Expand
// button over a grey frame holding the first page. Expanded: every page
// stacked in the frame, with a Minimize button in the pill and a second one
// hanging under the frame. Side handles change the width; the height follows
// from the pages (tiles/file/pdfFile.js).

const RESIZE_HANDLES = [
  { key: "w", dirX: -1 },
  { key: "e", dirX: 1 },
];

// Controls own their presses: no tile drag, no selection change.
function stopPointer(event) {
  event.stopPropagation();
}

function sameAspects(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function PdfTile({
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
  const rootRef = useRef(null);
  const [pdf, setPdf] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [isResizing, setResizing] = useState(false);
  // True for a moment after Expand / Minimize: the height glides then, but
  // follows the pointer exactly while resizing.
  const [isGliding, setGliding] = useState(false);
  const glideTimerRef = useRef(0);
  const width = clampPdfTileWidth(card.width);
  const pages = normalizePdfPageAspects(card.pdfPages);
  const isExpanded = card.pdfExpanded === true;
  const isHiRes = card.pdfHiRes === true;
  const fileName = card.title || card.file?.fileName || "PDF";
  const relativePath = card.file?.relativePath ?? "";
  const isStaticPreview = renderHint?.isStaticPreview === true;
  const showHandles = tileMeta?.isSelected === true && !tileMeta?.isDragging && !isStaticPreview;
  const pageWidth = getPdfPageWidth(width);
  const pageCount = pdf?.doc.numPages ?? pages.length;
  // Kept in a ref so the loader below needs no other dependency than the file.
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const cardIdRef = useRef(card.id);
  cardIdRef.current = card.id;
  const updateCardRef = useRef(updateExistingCard);
  updateCardRef.current = updateExistingCard;

  // Open the file (its app URL, read from disk) and, once its pages are
  // known, save their proportions so the tile is the right height, expanded
  // or not.
  useEffect(() => {
    let cancelled = false;
    let opened = null;
    setPdf(null);
    setLoadError(false);

    if (!folderPath || !relativePath) {
      return undefined;
    }

    (async () => {
      try {
        const url = await desktop.workspace.resolveAssetUrl(folderPath, relativePath, { previewTier: "original" });

        if (!url) {
          throw new Error("no url");
        }

        opened = await openPdf(url);

        if (cancelled) {
          opened.destroy();
          return;
        }

        setPdf(opened);

        const aspects = normalizePdfPageAspects(opened.aspects);
        if (!sameAspects(aspects, pagesRef.current) && !isStaticPreview) {
          updateCardRef.current(cardIdRef.current, { pdfPages: aspects });
        }
      } catch {
        if (!cancelled) {
          setLoadError(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      opened?.destroy();
    };
  }, [folderPath, relativePath, isStaticPreview]);

  const gesture = useTileGesture({
    card,
    onDragStart: onBeginDrag,
    onPressStart: (pressedCard, event) => onPressStart?.(pressedCard, event),
  });

  useEffect(() => () => window.clearTimeout(glideTimerRef.current), []);

  const toggleHiRes = () => {
    updateExistingCard(card.id, { pdfHiRes: !isHiRes });
  };

  const toggleExpanded = () => {
    const next = !isExpanded;
    setGliding(true);
    window.clearTimeout(glideTimerRef.current);
    glideTimerRef.current = window.setTimeout(() => setGliding(false), 520);
    updateExistingCard(card.id, {
      pdfExpanded: next,
      height: getPdfTileHeight(width, pages, next),
    });
  };

  // Side handles change the width; the height follows from the pages.
  const handleResizePointerDown = (handle, event) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const zoom = Math.max(0.1, (rootRef.current?.getBoundingClientRect().width ?? width) / width);
    const start = { x: card.x, width, clientX: event.clientX, pointerId: event.pointerId };
    setCanvasInteractionState?.(true);
    setResizing(true);

    const handleMove = (moveEvent) => {
      if (moveEvent.pointerId !== start.pointerId) {
        return;
      }

      const dx = (moveEvent.clientX - start.clientX) / zoom;
      const nextWidth = clampPdfTileWidth(start.width + (handle.dirX * dx));
      updateLive({
        width: nextWidth,
        height: getPdfTileHeight(nextWidth, pages, isExpanded),
        x: handle.dirX < 0 ? start.x - (nextWidth - start.width) : start.x,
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

  const toggleLabel = isExpanded ? "Minimize" : "Expand";
  const ToggleIcon = isExpanded ? CollapseLine : ExpandLine;
  const pageList = pages.length > 0 ? pages : Array.from({ length: Math.max(1, pageCount) }, () => 0);

  return (
    <TileShell
      card={card}
      tileMeta={tileMeta}
      className="card--pdf"
      renderHint={renderHint}
      onContextMenu={onContextMenu}
      onHoverChange={onHoverChange}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
    >
      <article
        ref={rootRef}
        className={[
          "pdf-tile",
          isExpanded ? "pdf-tile--expanded" : "",
          isResizing ? "pdf-tile--resizing" : "",
          isGliding && !isResizing ? "pdf-tile--gliding" : "",
        ].filter(Boolean).join(" ")}
        aria-label={`PDF: ${fileName}`}
        {...gesture}
      >
        <div className="pdf-tile__frame">
        <div className="pdf-tile__body">
          {loadError ? (
            <div className="pdf-tile__error" style={{ height: getPdfPreviewHeight(width, pages) }}>
              <span>Can’t open this PDF</span>
            </div>
          ) : isExpanded ? (
            <div className="pdf-tile__pages">
              {pageList.map((aspect, index) => (
                <div
                  key={index}
                  className="pdf-tile__sheet"
                  style={{ height: getPdfPageHeight(width, aspect) }}
                >
                  {pdf ? (
                    <PdfPageCanvas doc={pdf.doc} pageNumber={index + 1} cssWidth={pageWidth} hiRes={isHiRes} />
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="pdf-tile__sheet pdf-tile__sheet--preview" style={{ height: getPdfPreviewHeight(width, pages) }}>
              {pdf ? (
                <PdfPageCanvas doc={pdf.doc} pageNumber={1} cssWidth={pageWidth} fit="cover" />
              ) : null}
            </div>
          )}
        </div>
        </div>

        <header className="pdf-tile__header">
          <span className="pdf-tile__title" title={fileName}>{fileName}</span>
          {isStaticPreview ? null : (
            <span className="pdf-tile__actions">
          {isExpanded ? (
            <button
              type="button"
              className="pdf-tile__toggle pdf-tile__toggle--quality"
              aria-pressed={isHiRes}
              aria-label={isHiRes ? "Hi-res pages (switch to compressed)" : "Compressed pages (switch to hi-res)"}
              title={isHiRes ? "Hi-res — click for compressed" : "Compressed — click for hi-res"}
              onPointerDown={stopPointer}
              onDoubleClick={stopPointer}
              onClick={toggleHiRes}
            >
              {isHiRes ? <HdLine size={22} /> : <ImageDownLine size={22} />}
            </button>
          ) : null}
            <button
              type="button"
              className="pdf-tile__toggle"
              aria-expanded={isExpanded}
              aria-label={toggleLabel}
              title={toggleLabel}
              onPointerDown={stopPointer}
              onDoubleClick={stopPointer}
              onClick={toggleExpanded}
            >
              <ToggleIcon size={22} />
            </button>
            </span>
          )}
        </header>

        {isExpanded && !isStaticPreview ? (
          <button
            type="button"
            className="pdf-tile__toggle pdf-tile__toggle--dock"
            aria-label="Minimize"
            title="Minimize"
            onPointerDown={stopPointer}
            onDoubleClick={stopPointer}
            onClick={toggleExpanded}
          >
            <CollapseLine size={22} />
          </button>
        ) : null}

        {showHandles ? <span className="ap-resize-frame" aria-hidden="true" /> : null}
        {showHandles ? RESIZE_HANDLES.map((handle) => (
          <span
            key={handle.key}
            className={`ap-resize-handle ap-resize-handle--${handle.key}`}
            aria-hidden="true"
            onPointerDown={(event) => handleResizePointerDown(handle, event)}
          />
        )) : null}
      </article>
    </TileShell>
  );
}

export default memo(PdfTile);
