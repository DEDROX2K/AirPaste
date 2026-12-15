import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTileAppContext } from "../../context/TileAppContext";
import { useLiveTileGeometry } from "../../systems/interactions/useLiveTileGeometry";
import { CANVAS_TEXT_TITLE_MODE_CUSTOM } from "../../lib/canvasText";
import { useTileGesture } from "../../systems/interactions/useTileGesture";
import {
  NOTE_STICKY_COLORS,
  NOTE_STICKY_FONT_SIZES,
  NOTE_STICKY_LINE_HEIGHT,
  STICKY_FONT_SIZE_LABELS,
  clampNoteStickyWidth,
  getNoteStickyColorHex,
  getNoteStickyMinHeight,
  getNoteStickyPadding,
  getStickyDisplayText,
  normalizeStickyStyle,
} from "../../tiles/sticky/model";
import { NoteTextEditor, NoteTextView } from "../noteText/NoteText";
import FloatingFormatToolbar from "./FloatingFormatToolbar";
import TileShell from "./TileShell";
import "./StickyRoundTile.css";

// The soft "note" sticky design: a flat colour, big squircle corners, the
// text reflowing inside it. Like a checklist, it has no fixed height: it
// grows and shrinks with its text, and the corner dots change its width.

const SIZE_OPTIONS = Object.entries(STICKY_FONT_SIZE_LABELS).map(([id, label]) => ({ id, label }));

const RESIZE_HANDLES = [
  { key: "nw", dirX: -1 },
  { key: "ne", dirX: 1 },
  { key: "sw", dirX: -1 },
  { key: "se", dirX: 1 },
];

function StickyRoundTile({
  card: committedCard,
  tileMeta: committedTileMeta,
  onBeginDrag,
  onContextMenu,
  onHoverChange,
  onFocusIn,
  onFocusOut,
  onPressStart,
  renderHint,
  textBoxEditorState,
  onRequestTextBoxEdit,
  onEndTextBoxEdit,
}) {
  // Resizing previews here and commits once (useLiveTileGeometry).
  const { card, tileMeta, updateLive, commitLive, liveRef } = useLiveTileGeometry(committedCard, committedTileMeta);
  const { setCanvasInteractionState, updateExistingCard } = useTileAppContext();
  const style = normalizeStickyStyle(card.sticky);
  const width = clampNoteStickyWidth(card.width);
  const padding = getNoteStickyPadding(width);
  const fontSize = NOTE_STICKY_FONT_SIZES[style.fontSize] ?? NOTE_STICKY_FONT_SIZES.m;
  const isEditing = textBoxEditorState?.tileId === card.id;
  const isStaticPreview = renderHint?.isStaticPreview === true;
  const [resizeLabel, setResizeLabel] = useState("");
  const isResizing = resizeLabel !== "";
  const rootRef = useRef(null);
  const textRef = useRef(null);
  // The editor is uncontrolled; this holds what's been typed this session.
  const draftRef = useRef(null);
  const exitedRef = useRef(false);
  const wasSelectedAtPressRef = useRef(false);
  const cardRef = useRef(card);
  cardRef.current = card;
  const displayText = getStickyDisplayText(card);
  const showChrome = tileMeta?.isSelected === true && !tileMeta?.isDragging && !isResizing && !isStaticPreview;
  const showToolbar = showChrome && tileMeta?.isMultiSelect !== true;

  const startEditing = useCallback(() => {
    onRequestTextBoxEdit?.(card.id, { selectAll: false });
  }, [card.id, onRequestTextBoxEdit]);

  const gesture = useTileGesture({
    card,
    canDrag: !isEditing,
    onDragStart: onBeginDrag,
    // Clicking a selected note (again) starts typing; the first click only
    // selects it.
    onPressStart: (pressedCard, event) => {
      wasSelectedAtPressRef.current = tileMeta?.isSelected === true;
      return onPressStart?.(pressedCard, event);
    },
    onActivate: () => {
      if (wasSelectedAtPressRef.current && !isEditing) {
        startEditing();
      }
    },
    onDoubleActivate: startEditing,
  });

  // Each edit session starts from the saved text (or the key that started it).
  useLayoutEffect(() => {
    if (isEditing) {
      draftRef.current = typeof textBoxEditorState?.replacementText === "string"
        ? textBoxEditorState.replacementText
        : displayText;
      exitedRef.current = false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, textBoxEditorState?.requestId]);

  useEffect(() => {
    if (!isEditing) {
      return undefined;
    }

    setCanvasInteractionState?.(true);
    return () => setCanvasInteractionState?.(false);
  }, [isEditing, setCanvasInteractionState]);

  // The note has no fixed height: it is as tall as its text. card.height is
  // what selection, hit-testing and layout use, so write the rendered height
  // back. offsetHeight is layout size, unaffected by zoom. A rack's static
  // preview is a copy at another size and must never write.
  useEffect(() => {
    const root = rootRef.current;

    if (!root || isStaticPreview || typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const observer = new ResizeObserver(() => {
      const current = cardRef.current;
      const currentStyle = normalizeStickyStyle(current.sticky);
      const measured = Math.max(
        getNoteStickyMinHeight(clampNoteStickyWidth(current.width), currentStyle.fontSize),
        Math.ceil(root.offsetHeight),
      );

      if (Math.abs(measured - (Number.isFinite(current.height) ? current.height : 0)) > 1) {
        // Mid-resize the height follows locally and is committed with the width.
        if (liveRef.current) {
          updateLive({ height: measured });
        } else {
          updateExistingCard(current.id, { height: measured });
        }
      }
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [isStaticPreview, liveRef, updateExistingCard, updateLive]);

  const updateStyle = useCallback((patch) => {
    updateExistingCard(card.id, { sticky: { ...normalizeStickyStyle(card.sticky), ...patch } });
  }, [card.id, card.sticky, updateExistingCard]);

  const commitText = () => {
    const nextText = (draftRef.current ?? displayText).replace(/\r\n/g, "\n").replace(/\n$/, "");

    // A title from an older sticky design folds into the text for good.
    if (nextText !== displayText || card.title) {
      updateExistingCard(card.id, { text: nextText, title: "", titleMode: CANVAS_TEXT_TITLE_MODE_CUSTOM });
    }
  };

  // Esc / Mod+Enter or clicking away: save and leave edit mode (once).
  const handleEditorExit = ({ reason }) => {
    if (exitedRef.current) {
      return;
    }
    exitedRef.current = true;
    commitText();
    onEndTextBoxEdit?.(card.id, { restoreCanvasFocus: reason === "escape" });
  };

  // While typing, a press in the text moves the caret instead of dragging.
  const handlePointerDown = (event) => {
    if (isEditing && textRef.current?.contains(event.target)) {
      event.stopPropagation();
      return;
    }

    gesture.onPointerDown(event);
  };

  // The corner dots change the width (the text reflows, the height follows).
  // A west dot shifts the note so its right edge stays put.
  const handleResizePointerDown = (handle, event) => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    const zoom = Math.max(0.1, (rootRef.current?.getBoundingClientRect().width ?? width) / width);
    const start = { x: card.x, width, clientX: event.clientX, pointerId: event.pointerId };
    setCanvasInteractionState?.(true);
    setResizeLabel(`${width}`);

    const handleMove = (moveEvent) => {
      if (moveEvent.pointerId !== start.pointerId) {
        return;
      }

      const nextWidth = clampNoteStickyWidth(start.width + (handle.dirX * (moveEvent.clientX - start.clientX)) / zoom);
      updateLive({
        width: nextWidth,
        x: handle.dirX < 0 ? start.x - (nextWidth - start.width) : start.x,
      });
      setResizeLabel(`${nextWidth}`);
    };

    const finish = (finishEvent) => {
      if (finishEvent && finishEvent.pointerId !== undefined && finishEvent.pointerId !== start.pointerId) {
        return;
      }

      setResizeLabel("");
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

  return (
    <TileShell
      card={card}
      tileMeta={tileMeta}
      className="card--round-sticky"
      renderHint={renderHint}
      tileState={isEditing ? "editing" : ""}
      onContextMenu={onContextMenu}
      onHoverChange={onHoverChange}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
    >
      <article
        ref={rootRef}
        className={[
          "round-sticky",
          isEditing ? "round-sticky--editing" : "",
          isResizing ? "round-sticky--resizing" : "",
        ].filter(Boolean).join(" ")}
        aria-label="Sticky note"
        data-align={style.align}
        data-bold={style.bold}
        data-italic={style.italic}
        data-strike={style.strike}
        style={{
          "--round-paper": getNoteStickyColorHex(style.color),
          "--round-pad": `${padding}px`,
          "--round-radius": `${Math.round(Math.max(26, Math.min(56, width * 0.1)))}px`,
          "--round-font-size": `${fontSize}px`,
          "--round-line-height": NOTE_STICKY_LINE_HEIGHT,
          "--round-min-height": `${getNoteStickyMinHeight(width, style.fontSize)}px`,
        }}
        {...gesture}
        onPointerDown={handlePointerDown}
      >
        <div ref={textRef} className="round-sticky__text" aria-label="Sticky note text">
          {isEditing ? (
            <NoteTextEditor
              key={textBoxEditorState?.requestId ?? "edit"}
              initialText={displayText}
              replacementText={textBoxEditorState?.replacementText}
              initialSelection={textBoxEditorState?.selectAll === true ? "all" : "end"}
              onChange={(nextText) => { draftRef.current = nextText; }}
              onExit={handleEditorExit}
            />
          ) : (
            <NoteTextView text={displayText} />
          )}
        </div>

        {showChrome ? RESIZE_HANDLES.map((handle) => (
          <span
            key={handle.key}
            className={`round-sticky__dot round-sticky__dot--${handle.key}`}
            aria-hidden="true"
            onPointerDown={(event) => handleResizePointerDown(handle, event)}
          />
        )) : null}

        {isResizing ? <div className="round-sticky__size-label">{resizeLabel}</div> : null}

        {showToolbar ? (
          <FloatingFormatToolbar
            label="Sticky note options"
            colors={NOTE_STICKY_COLORS}
            colorColumns={3}
            color={style.color}
            sizes={SIZE_OPTIONS}
            size={style.fontSize}
            align={style.align}
            bold={style.bold}
            italic={style.italic}
            strike={style.strike}
            onChange={({ size: nextSize, ...patch }) => updateStyle(nextSize ? { ...patch, fontSize: nextSize } : patch)}
          />
        ) : null}
      </article>
    </TileShell>
  );
}

export default memo(StickyRoundTile);
