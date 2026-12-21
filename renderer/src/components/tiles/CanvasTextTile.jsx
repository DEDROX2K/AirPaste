import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTileAppContext } from "../../context/TileAppContext";
import { useLiveTileGeometry } from "../../systems/interactions/useLiveTileGeometry";
import {
  CANVAS_TEXT_FORMAT_MARKDOWN,
  CANVAS_TEXT_MIN_HEIGHT,
  CANVAS_TEXT_MIN_WIDTH,
  CANVAS_TEXT_SOURCE_FILE,
  CANVAS_TEXT_SOURCE_LOCAL,
  CANVAS_TEXT_VARIANT_STICKY,
  deriveCanvasTextDisplayModel,
} from "../../lib/canvasText";
import { desktop } from "../../lib/desktop";
import { getTextBoxFontFamily, normalizeTextBoxStyle } from "../../lib/textBoxStyle";
import { useTileGesture } from "../../systems/interactions/useTileGesture";
import { DRAWING_TOOL_MODE_SELECT } from "../../systems/drawing/drawingTypes";
import { NoteTextEditor, NoteTextView } from "../noteText/NoteText";
import TileShell from "./TileShell";
import { FileText, RefreshCw } from "../ui/icons";

function clamp(value, minValue, maxValue) {
  return Math.max(minValue, Math.min(maxValue, value));
}

// Width-only resize -- one handle per side, not four per corner; see the
// identical note by TEXT_BOX_RESIZE_HANDLES in TextBoxTile.jsx.
const RESIZE_HANDLE_KEYS = [
  { key: "left", side: "left" },
  { key: "right", side: "right" },
];

function stopInteractivePointer(event) {
  event.stopPropagation();
}

function defaultSourceStatus(source) {
  return source === CANVAS_TEXT_SOURCE_FILE
    ? { status: "loading", error: "" }
    : { status: "ready", error: "" };
}

function buildStickyPreviewSections(lines) {
  const normalizedLines = Array.isArray(lines)
    ? lines.filter((line) => typeof line === "string" && line.trim().length > 0)
    : [];

  return {
    detailBodyLines: normalizedLines.slice(0, 4),
    detailFooterLines: normalizedLines.slice(4, 6),
    compactLines: normalizedLines.slice(0, 3),
  };
}

function CanvasTextTile({
  card: committedCard,
  tileMeta: committedTileMeta,
  onBeginDrag,
  onContextMenu,
  onHoverChange,
  onFocusIn,
  onFocusOut,
  onPressStart,
  renderHint,
  viewportZoom,
  canvasToolMode,
  textBoxEditorState,
  onRequestTextBoxEdit,
  onEndTextBoxEdit,
}) {
  // Resizing previews here and commits once (useLiveTileGeometry).
  const { card, tileMeta, updateLive, commitLive, liveRef } = useLiveTileGeometry(committedCard, committedTileMeta);
  const { folderPath, setCanvasInteractionState, updateExistingCard } = useTileAppContext();
  const source = card.source === CANVAS_TEXT_SOURCE_FILE ? CANVAS_TEXT_SOURCE_FILE : CANVAS_TEXT_SOURCE_LOCAL;
  const variant = card.variant === CANVAS_TEXT_VARIANT_STICKY ? CANVAS_TEXT_VARIANT_STICKY : "default";
  const isSticky = variant === CANVAS_TEXT_VARIANT_STICKY;
  const isMarkdown = !isSticky && card.format === CANVAS_TEXT_FORMAT_MARKDOWN;
  const isPlainText = !isSticky && !isMarkdown;
  // Keyed off a stable string, not the card.style object reference -- see
  // the identical note in TextBoxTile.jsx.
  const styleKey = JSON.stringify(card.style ?? null);
  const plainTextStyle = useMemo(
    () => (isPlainText ? normalizeTextBoxStyle(card.style) : null),
    [isPlainText, styleKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const plainTextCssVars = useMemo(() => {
    if (!plainTextStyle) {
      return undefined;
    }

    const decorations = [
      plainTextStyle.underline ? "underline" : "",
      plainTextStyle.strike ? "line-through" : "",
    ].filter(Boolean).join(" ");

    return {
      fontFamily: getTextBoxFontFamily(plainTextStyle.preset),
      fontSize: `${plainTextStyle.fontSize}px`,
      fontWeight: plainTextStyle.fontWeight,
      fontStyle: plainTextStyle.italic ? "italic" : "normal",
      textDecoration: decorations.length > 0 ? decorations : "none",
      textAlign: plainTextStyle.align,
      color: plainTextStyle.color,
      lineHeight: plainTextStyle.lineHeight,
      letterSpacing: `${plainTextStyle.letterSpacing}px`,
    };
  }, [plainTextStyle]);
  const isSelectToolActive = canvasToolMode === DRAWING_TOOL_MODE_SELECT;
  const isEditing = textBoxEditorState?.tileId === card.id;
  const [draftText, setDraftText] = useState(card.text ?? "");
  const [sourceStatus, setSourceStatus] = useState(defaultSourceStatus(source));
  const measureRef = useRef(null);
  const resizeStateRef = useRef(null);
  const actionInFlightRef = useRef(false);
  const lastEditorSelectionRef = useRef({ anchor: null, head: null, scrollTop: 0 });
  const displayModel = useMemo(
    () => deriveCanvasTextDisplayModel(card, isEditing ? draftText : (card.text ?? "")),
    [card, draftText, isEditing],
  );
  const title = displayModel.title;
  const bodyMarkdown = displayModel.bodyMarkdown;
  const renderState = renderHint?.renderState ?? "detail";
  const stickyPreview = useMemo(
    () => buildStickyPreviewSections(displayModel.bodyLines),
    [displayModel.bodyLines],
  );
  const isCompactSticky = isSticky && renderState === "compact";
  const hasTitle = title.trim().length > 0;
  const hasBodyContent = bodyMarkdown.trim().length > 0;
  const markdownPreview = useMemo(() => <NoteTextView text={bodyMarkdown} />, [bodyMarkdown]);
  const footerLabel = useMemo(() => {
    if (!hasBodyContent) {
      return "TYPE HERE...";
    }

    if (isSticky) {
      return stickyPreview.detailFooterLines.join(" ");
    }

    if (source === CANVAS_TEXT_SOURCE_FILE) {
      return card.file?.relativePath || card.file?.fileName || "Markdown file";
    }

    return isSticky ? "LOCAL STICKY NOTE" : "LOCAL MARKDOWN NOTE";
  }, [card.file?.fileName, card.file?.relativePath, hasBodyContent, isSticky, source, stickyPreview.detailFooterLines]);
  const surfaceGesture = useTileGesture({
    card,
    canDrag: !isEditing && isSelectToolActive,
    onDoubleActivate: () => {
      onRequestTextBoxEdit?.(card.id, { selectAll: false });
    },
    onDragStart: onBeginDrag,
    onPressStart,
  });

  const refreshCardHeight = useCallback((measuredHeight = 0) => {
    const nextHeight = Math.max(
      CANVAS_TEXT_MIN_HEIGHT,
      Math.ceil(measureRef.current?.getBoundingClientRect?.().height || measuredHeight || 0) + 2,
    );

    if (Math.abs(nextHeight - (card.height ?? CANVAS_TEXT_MIN_HEIGHT)) > 1) {
      // Mid-resize the height follows locally and is committed with the width.
      if (liveRef.current) {
        updateLive({ height: nextHeight });
      } else {
        updateExistingCard(card.id, { height: nextHeight });
      }
    }
  }, [card.height, card.id, liveRef, updateExistingCard, updateLive]);

  const applySourcePayload = useCallback((fileRecord) => {
    if (!fileRecord) {
      return;
    }

    const nextPatch = {
      text: fileRecord.content,
      file: fileRecord,
    };

    if (
      fileRecord.content !== card.text
      || fileRecord.fileName !== card.file?.fileName
      || fileRecord.relativePath !== card.file?.relativePath
      || fileRecord.updatedAt !== card.file?.updatedAt
    ) {
      updateExistingCard(card.id, nextPatch);
    }

    setDraftText(fileRecord.content);
  }, [card.file?.fileName, card.file?.relativePath, card.file?.updatedAt, card.id, card.text, updateExistingCard]);

  const loadSourceFile = useCallback(async () => {
    if (source !== CANVAS_TEXT_SOURCE_FILE || !folderPath || !card.file?.relativePath) {
      return;
    }

    setSourceStatus({ status: "loading", error: "" });

    try {
      const fileRecord = await desktop.workspace.readMarkdownFile(
        folderPath,
        card.file.filePath || card.file.relativePath,
      );
      setSourceStatus({ status: "ready", error: "" });
      if (!isEditing) {
        applySourcePayload(fileRecord);
      }
    } catch (error) {
      setSourceStatus({
        status: "error",
        error: error?.message || "Unable to load this Markdown file.",
      });
    }
  }, [applySourcePayload, card.file?.filePath, card.file?.relativePath, folderPath, isEditing, source]);

  useEffect(() => {
    setDraftText(card.text ?? "");
  }, [card.text, isEditing]);

  useEffect(() => {
    setSourceStatus(defaultSourceStatus(source));
  }, [source, card.id]);

  useEffect(() => {
    if (source === CANVAS_TEXT_SOURCE_FILE && !isEditing) {
      void loadSourceFile();
    }
  }, [isEditing, loadSourceFile, source]);

  useEffect(() => {
    if (source !== CANVAS_TEXT_SOURCE_FILE || !card.file?.filePath) {
      return undefined;
    }

    void desktop.workspace.watchMarkdownFile(card.file.filePath).catch(() => {});
    const unsubscribe = desktop.workspace.onMarkdownFileChanged((payload) => {
      if (!payload?.filePath || payload.filePath !== card.file.filePath || isEditing) {
        return;
      }

      void loadSourceFile();
    });

    return () => {
      unsubscribe?.();
      void desktop.workspace.unwatchMarkdownFile(card.file.filePath).catch(() => {});
    };
  }, [card.file?.filePath, isEditing, loadSourceFile, source]);

  useEffect(() => {
    setCanvasInteractionState?.(isEditing);
    return () => {
      setCanvasInteractionState?.(false);
    };
  }, [isEditing, setCanvasInteractionState]);

  useLayoutEffect(() => {
    if (!measureRef.current || isEditing) {
      return;
    }

    refreshCardHeight();
  }, [card.text, card.width, isEditing, markdownPreview, plainTextCssVars, refreshCardHeight, title]);

  const exitEditMode = useCallback(async ({ restoreCanvasFocus = false } = {}) => {
    if (actionInFlightRef.current) {
      return;
    }

    actionInFlightRef.current = true;
    const nextText = draftText;

    try {
      if (source === CANVAS_TEXT_SOURCE_FILE && folderPath && card.file?.relativePath) {
        const fileRecord = await desktop.workspace.writeMarkdownFile(
          folderPath,
          card.file.filePath || card.file.relativePath,
          nextText,
        );
        applySourcePayload(fileRecord);
        setSourceStatus({ status: "ready", error: "" });
      } else if (nextText !== card.text) {
        updateExistingCard(card.id, { text: nextText });
      }
    } catch (error) {
      setSourceStatus({
        status: "error",
        error: error?.message || "Unable to save this Markdown note.",
      });
    } finally {
      actionInFlightRef.current = false;
      onEndTextBoxEdit?.(card.id, { restoreCanvasFocus });
    }
  }, [applySourcePayload, card.file?.filePath, card.file?.relativePath, card.id, card.text, draftText, folderPath, onEndTextBoxEdit, source, updateExistingCard]);

  // Each edit session starts from the saved text (or the key that started it).
  useEffect(() => {
    if (isEditing) {
      setDraftText(typeof textBoxEditorState?.replacementText === "string"
        ? textBoxEditorState.replacementText
        : (card.text ?? ""));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, textBoxEditorState?.requestId]);

  const editorInitialSelection = (() => {
    if (textBoxEditorState?.selectAll === true) {
      return "all";
    }
    const { anchor, head } = lastEditorSelectionRef.current;
    return Number.isInteger(anchor) && Number.isInteger(head) ? { anchor, head } : "end";
  })();

  const handleEditorChange = useCallback((nextText, editor) => {
    setDraftText(nextText);
    window.requestAnimationFrame(() => {
      refreshCardHeight(editor?.contentHeight ?? 0);
    });
  }, [refreshCardHeight]);

  const handleEditorReady = useCallback((editor) => {
    window.requestAnimationFrame(() => refreshCardHeight(editor.contentHeight));
  }, [refreshCardHeight]);

  // Esc / Mod+Enter, or focus leaving the editor (except to this tile's own
  // action buttons): save and leave edit mode.
  const handleEditorExit = ({ reason, relatedTarget }) => {
    if (reason === "escape") {
      void exitEditMode({ restoreCanvasFocus: true });
      return;
    }
    if (relatedTarget instanceof Element && relatedTarget.closest("[data-canvas-text-action-root='true']")) {
      return;
    }
    void exitEditMode();
  };

  const handleResizePointerDown = (side, event) => {
    if (!tileMeta?.isSelected || isEditing) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const zoom = Math.max(0.2, viewportZoom ?? 1);
    resizeStateRef.current = {
      side,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startX: card.x,
      startWidth: card.width,
    };
    setCanvasInteractionState?.(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const handlePointerMove = (moveEvent) => {
      const resizeState = resizeStateRef.current;

      if (!resizeState || resizeState.pointerId !== moveEvent.pointerId) {
        return;
      }

      const deltaX = (moveEvent.clientX - resizeState.startClientX) / zoom;
      const widthDelta = resizeState.side === "left" ? -deltaX : deltaX;
      const nextWidth = clamp(Math.round(resizeState.startWidth + widthDelta), CANVAS_TEXT_MIN_WIDTH, 1600);
      const nextX = resizeState.side === "left"
        ? Math.round(resizeState.startX + (resizeState.startWidth - nextWidth))
        : resizeState.startX;

      updateLive(resizeState.side === "left"
        ? { x: nextX, width: nextWidth }
        : { width: nextWidth });
    };

    const finishResize = (finishEvent) => {
      const resizeState = resizeStateRef.current;

      if (!resizeState || (finishEvent && resizeState.pointerId !== finishEvent.pointerId)) {
        return;
      }

      resizeStateRef.current = null;
      commitLive();
      setCanvasInteractionState?.(false);
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("pointerup", finishResize, true);
      window.removeEventListener("pointercancel", finishResize, true);
      window.removeEventListener("blur", finishResize);
    };

    window.addEventListener("pointermove", handlePointerMove, true);
    window.addEventListener("pointerup", finishResize, true);
    window.addEventListener("pointercancel", finishResize, true);
    window.addEventListener("blur", finishResize);
  };

  const handleOpenSource = async () => {
    if (!folderPath || !card.file?.relativePath) {
      return;
    }

    const item = await desktop.workspace.getItemForFilePath(folderPath, card.file.relativePath).catch(() => null);
    if (item?.filePath) {
      await desktop.workspace.openFile(item.filePath);
    }
  };

  const showResizeHandles = tileMeta?.isSelected && !isEditing;
  const surfaceFrameClassName = [
    "card__surface-frame",
    "card__surface-frame--interactive",
    "card__surface-frame--canvas-text",
    isPlainText ? "card__surface-frame--canvas-text-plain" : "",
    isMarkdown ? "card__surface-frame--canvas-text-markdown" : "",
    tileMeta?.isSelected ? "card__surface-frame--selected" : "",
    tileMeta?.isMergeTarget ? "card__surface-frame--merge-target" : "",
    isEditing ? "card__surface-frame--editing" : "",
  ].filter(Boolean).join(" ");

  return (
    <TileShell
      card={card}
      tileMeta={tileMeta}
      className="card--canvas-text"
      renderHint={renderHint}
      tileState={isEditing ? "editing" : ""}
      onContextMenu={onContextMenu}
      onHoverChange={onHoverChange}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
    >
      <div className="card__content">
        <div className={surfaceFrameClassName} {...surfaceGesture}>
          <section
            className={`card__surface card__surface--canvas-text${isSticky ? " card__surface--canvas-text-sticky" : ""}${isPlainText ? " card__surface--canvas-text-plain" : ""}${isMarkdown ? " card__surface--canvas-text-markdown" : ""}`}
            aria-label={isSticky ? "Sticky note" : isMarkdown ? "Markdown note" : "Text"}
          >
            <header className="card__canvas-text-header" data-canvas-text-action-root="true">
              {isCompactSticky ? (
                <div className="card__canvas-text-title card__canvas-text-title--compact-spacer" aria-hidden="true" />
              ) : (
                <div className={`card__canvas-text-title${hasTitle ? "" : " card__canvas-text-title--placeholder"}`}>
                  {hasTitle ? title : "ENTER TITLE HERE"}
                </div>
              )}
            </header>

            <div className="card__canvas-text-body-shell" onPointerDown={stopInteractivePointer}>
              {isEditing ? (
                <div className="card__canvas-text-editor" style={plainTextCssVars}>
                  <NoteTextEditor
                    key={textBoxEditorState?.requestId ?? "edit"}
                    initialText={card.text ?? ""}
                    replacementText={textBoxEditorState?.replacementText}
                    initialSelection={editorInitialSelection}
                    onChange={(nextText, editor) => {
                      const selection = editor?.getSelection();
                      if (selection) {
                        lastEditorSelectionRef.current = { ...selection, scrollTop: 0 };
                      }
                      handleEditorChange(nextText, editor);
                    }}
                    onReady={handleEditorReady}
                    onExit={handleEditorExit}
                  />
                </div>
              ) : sourceStatus.status === "error" ? (
                <div className="card__canvas-text-error">
                  <p>{sourceStatus.error}</p>
                  <div className="card__canvas-text-error-actions">
                    <button type="button" className="card__canvas-text-action" onClick={() => void loadSourceFile()}>
                      <RefreshCw size={13} aria-hidden="true" /> Retry
                    </button>
                    {source === CANVAS_TEXT_SOURCE_FILE ? (
                      <button type="button" className="card__canvas-text-action" onClick={handleOpenSource}>
                        <FileText size={13} aria-hidden="true" /> Open file
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : isSticky && isCompactSticky ? (
                <div className="card__canvas-text-compact-preview" aria-label={hasBodyContent ? "Sticky note summary" : "Empty sticky note"}>
                  {(stickyPreview.compactLines.length > 0 ? stickyPreview.compactLines : ["TYPE HERE...", "", ""]).map((line, index) => (
                    <div
                      key={`compact-line-${index}`}
                      className={`card__canvas-text-compact-line${line ? "" : " card__canvas-text-compact-line--empty"}`}
                    >
                      {line}
                    </div>
                  ))}
                </div>
              ) : isSticky ? (
                <div className="card__canvas-text-sticky-preview" aria-label={hasBodyContent ? "Sticky note preview" : "Empty sticky note"}>
                  {stickyPreview.detailBodyLines.length > 0 ? (
                    stickyPreview.detailBodyLines.map((line, index) => (
                      <p key={`sticky-line-${index}`} className="card__canvas-text-sticky-line">
                        {line}
                      </p>
                    ))
                  ) : (
                    <p className="card__canvas-text-empty">TYPE HERE...</p>
                  )}
                </div>
              ) : (
                <div
                  className={`card__canvas-text-preview${isSticky ? " card__canvas-text-preview--sticky" : ""}`}
                  style={plainTextCssVars}
                >
                  {hasBodyContent ? (
                    markdownPreview
                  ) : (
                    <p className="card__canvas-text-empty">{isPlainText ? "Type something" : "TYPE HERE..."}</p>
                  )}
                </div>
              )}
            </div>

            <footer className={`card__canvas-text-footer${hasBodyContent ? "" : " card__canvas-text-footer--placeholder"}`}>
              <div className={`card__canvas-text-footer-label${isCompactSticky ? " card__canvas-text-footer-label--compact" : ""}`}>
                {isCompactSticky ? "" : footerLabel}
              </div>
            </footer>

            <div ref={measureRef} className="card__canvas-text-measure" aria-hidden="true">
              <div className="card__canvas-text-header">
                <div className={`card__canvas-text-title${hasTitle ? "" : " card__canvas-text-title--placeholder"}`}>
                  {hasTitle ? title : "ENTER TITLE HERE"}
                </div>
              </div>
              <div className="card__canvas-text-body-shell">
                {isSticky ? (
                  <div className="card__canvas-text-sticky-preview">
                    {stickyPreview.detailBodyLines.length > 0 ? (
                      stickyPreview.detailBodyLines.map((line, index) => (
                        <p key={`measure-sticky-line-${index}`} className="card__canvas-text-sticky-line">
                          {line}
                        </p>
                      ))
                    ) : (
                      <p className="card__canvas-text-empty">TYPE HERE...</p>
                    )}
                  </div>
                ) : (
                  <div
                    className={`card__canvas-text-preview${isSticky ? " card__canvas-text-preview--sticky" : ""}`}
                    style={plainTextCssVars}
                  >
                    {hasBodyContent ? markdownPreview : <p>{isPlainText ? "Type something" : "TYPE HERE..."}</p>}
                  </div>
                )}
              </div>
              <div className={`card__canvas-text-footer${hasBodyContent ? "" : " card__canvas-text-footer--placeholder"}`}>
                <div className="card__canvas-text-footer-label">{footerLabel}</div>
              </div>
            </div>
          </section>
          {showResizeHandles ? (
            RESIZE_HANDLE_KEYS.map((handle) => (
              <button
                key={handle.key}
                type="button"
                className={`card__text-box-resize-handle card__text-box-resize-handle--${handle.key}`}
                aria-label={`Resize text card from ${handle.key}`}
                onPointerDown={(event) => handleResizePointerDown(handle.side, event)}
              />
            ))
          ) : null}
        </div>
      </div>
    </TileShell>
  );
}

export default memo(CanvasTextTile);
