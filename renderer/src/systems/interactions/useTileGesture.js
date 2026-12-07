import { useCallback, useRef } from "react";
import { rememberEditEntry, upgradeEditEntryToWord } from "./editEntryPoint";

// Distance the pointer must travel from the press point before a press
// turns into a drag -- exists purely to disambiguate "clicked" from
// "dragged" (a perfectly still click still has a pixel or two of jitter).
// Until this is crossed, onDragStart never fires, so the tile shows
// literally zero visual response to pointer movement; the previous value
// of 8px made that dead zone big enough to read as "the tile doesn't
// move for a moment, then snaps to the cursor" -- Figma/Obsidian-style
// canvases use something closer to this.
const DRAG_START_THRESHOLD = 3;
const DOUBLE_CLICK_MS = 500;
const DOUBLE_CLICK_SLOP = 6;

// A press or double-click inside live editable text (an input, a textarea,
// or contenteditable that is switched on) belongs to the text: the browser
// places the caret, selects a word or drag-selects. The tile must not
// preventDefault it, capture the pointer, start a drag, or re-request edit
// mode (that re-placed the caret and wiped the selection the browser had
// just made). Text that is not editable yet still goes to the tile --
// role="textbox" alone doesn't count (Quick text keeps that role at rest).
function isLiveTextTarget(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return Boolean(target.closest("input, textarea, select")) || target.isContentEditable;
}

export function useTileGesture({
  card,
  canDrag = true,
  onActivate,
  onDoubleActivate,
  onDragStart,
  onPressStart,
}) {
  const pressStateRef = useRef(null);
  // Last click release on this tile, to spot the second click of a
  // double-click: that click often starts editing and swaps the rendered
  // text for the editor, so the browser never fires dblclick.
  const lastReleaseRef = useRef(null);

  const clearPressState = useCallback((event) => {
    const pressState = pressStateRef.current;

    if (!pressState) {
      return null;
    }

    if (event && pressState.pointerId !== event.pointerId) {
      return null;
    }

    pressState.target?.releasePointerCapture?.(pressState.pointerId);
    pressStateRef.current = null;
    return pressState;
  }, []);

  const handlePointerDown = useCallback((event) => {
    if (event.button !== 0) {
      return;
    }

    if (isLiveTextTarget(event)) {
      event.stopPropagation();
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    pressStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      hasTriggeredDrag: false,
      suppressActivation: Boolean(onPressStart?.(card, event)),
      target: event.currentTarget,
    };

    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, [card, onPressStart]);

  const handlePointerMove = useCallback((event) => {
    const pressState = pressStateRef.current;

    if (
      !pressState
      || pressState.pointerId !== event.pointerId
      || pressState.hasTriggeredDrag
      || pressState.suppressActivation
      || !canDrag
    ) {
      return;
    }

    const deltaX = event.clientX - pressState.startX;
    const deltaY = event.clientY - pressState.startY;

    if (Math.hypot(deltaX, deltaY) < DRAG_START_THRESHOLD) {
      return;
    }

    pressState.hasTriggeredDrag = true;
    // The press point goes along so the drag can anchor to where the tile
    // was actually grabbed, not to where the pointer was once the dead zone
    // was crossed (that left the tile trailing the cursor by the dead zone).
    onDragStart?.(card, event, { clientX: pressState.startX, clientY: pressState.startY });
  }, [canDrag, card, onDragStart]);

  const handlePointerUp = useCallback((event) => {
    const pressState = clearPressState(event);

    if (!pressState) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (pressState.hasTriggeredDrag) {
      return;
    }

    if (!pressState.suppressActivation) {
      // If this click starts editing, the caret goes where it was clicked;
      // the second click of a double-click selects the word instead.
      const last = lastReleaseRef.current;
      const now = performance.now();
      const isSecondClick = Boolean(
        last
        && now - last.time < DOUBLE_CLICK_MS
        && Math.hypot(event.clientX - last.x, event.clientY - last.y) < DOUBLE_CLICK_SLOP,
      );
      lastReleaseRef.current = isSecondClick ? null : { time: now, x: event.clientX, y: event.clientY };
      rememberEditEntry(event, isSecondClick ? "word" : "caret");
      onActivate?.(card, event);
    }
  }, [card, clearPressState, onActivate]);

  const handlePointerCancel = useCallback((event) => {
    clearPressState(event);
  }, [clearPressState]);

  const handleDoubleClick = useCallback((event) => {
    if (!onDoubleActivate) {
      return;
    }

    if (isLiveTextTarget(event)) {
      event.stopPropagation();
      // Its second click may have just started editing: select the word.
      upgradeEditEntryToWord(event.target.closest?.(".card") ?? null);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    // The field that becomes editable selects the word that was clicked.
    rememberEditEntry(event);
    onDoubleActivate(card, event);
  }, [card, onDoubleActivate]);

  return {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: handlePointerUp,
    onPointerCancel: handlePointerCancel,
    onDoubleClick: onDoubleActivate ? handleDoubleClick : undefined,
  };
}
